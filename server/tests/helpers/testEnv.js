const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const mongoose = require('mongoose');

const MONGOD_CANDIDATES = [
  process.env.MONGOD_PATH,
  'C:\\Program Files\\MongoDB\\Server\\8.2\\bin\\mongod.exe',
  'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe',
  'C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe',
  'mongod',
].filter(Boolean);

const PROTECTED_DB_NAMES = new Set(['admin', 'local', 'config', 'securevault', 'prod', 'production']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const findMongodBinary = () => {
  for (const candidate of MONGOD_CANDIDATES) {
    if (candidate === 'mongod' || fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
};

const getFreePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

const waitForPort = (port, host = '127.0.0.1', timeoutMs = 30000) =>
  new Promise((resolve, reject) => {
    const start = Date.now();
    const attempt = () => {
      const socket = net.createConnection({ port, host });
      socket.once('connect', () => {
        socket.end();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - start >= timeoutMs) {
          return reject(new Error(`Timed out waiting for MongoDB on port ${port}`));
        }
        setTimeout(attempt, 150);
      });
    };
    attempt();
  });

/**
 * Validate that TEST_MONGO_URI points to a local, disposable test database
 * and derive a uniquely named database per test run so real data can never be dropped.
 */
const sanitizeAndScopeTestMongoUri = (rawUri) => {
  let parsed;
  try {
    parsed = new URL(rawUri);
  } catch {
    throw new Error('TEST_MONGO_URI is not a valid URL');
  }

  if (parsed.protocol !== 'mongodb:') {
    throw new Error('Refusing unsafe TEST_MONGO_URI protocol (only mongodb:// is permitted for tests)');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!LOCAL_HOSTS.has(hostname) && process.env.ALLOW_REMOTE_TEST_DB !== 'true') {
    throw new Error(`Refusing non-local TEST_MONGO_URI host "${hostname}" without ALLOW_REMOTE_TEST_DB=true`);
  }

  const baseDbName = parsed.pathname.replace(/^\/+/, '').trim();
  if (!baseDbName || PROTECTED_DB_NAMES.has(baseDbName.toLowerCase())) {
    throw new Error(`Refusing protected or empty TEST_MONGO_URI database name "${baseDbName}"`);
  }

  if (!/test/i.test(baseDbName)) {
    throw new Error(`TEST_MONGO_URI database name "${baseDbName}" must contain "test" to ensure isolation`);
  }

  // Scope each test suite instance to its own disposable database name
  const uniqueSuffix = `${process.pid}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  parsed.pathname = `/${baseDbName}_${uniqueSuffix}`;
  return parsed.toString();
};

const startTestEnvironment = async ({ maxUserStorage = 1024 * 1024, maxFileSize = 512 * 1024 } = {}) => {
  let mongodProc = null;
  let dbDir = null;
  let mongoUri = process.env.TEST_MONGO_URI ? sanitizeAndScopeTestMongoUri(process.env.TEST_MONGO_URI) : '';

  if (!mongoUri) {
    const mongodBin = findMongodBinary();
    if (!mongodBin) {
      throw new Error('No TEST_MONGO_URI set and local mongod binary not found');
    }

    const mongoPort = await getFreePort();
    dbDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sv-test-db-'));

    mongodProc = spawn(mongodBin, ['--dbpath', dbDir, '--port', String(mongoPort), '--bind_ip', '127.0.0.1'], {
      stdio: 'ignore',
    });

    try {
      await waitForPort(mongoPort);
    } catch (err) {
      mongodProc.kill();
      await fs.promises.rm(dbDir, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
    mongoUri = `mongodb://127.0.0.1:${mongoPort}/securevault_test_${process.pid}_${Date.now()}`;
  }

  // Isolated per-suite temporary uploads folder — never touches server/uploads/
  const uploadsDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sv-test-uploads-'));

  process.env.NODE_ENV = 'test';
  process.env.MONGO_URI = mongoUri;
  process.env.UPLOADS_DIR = uploadsDir;
  process.env.JWT_SECRET = 'test_jwt_secret_key_for_automated_tests_only_32chars';
  process.env.JWT_ACCESS_EXPIRES_IN = '15m';
  process.env.JWT_REFRESH_EXPIRES_IN = '7d';
  process.env.CLIENT_URL = 'http://localhost:5173';
  process.env.MAX_FILE_SIZE = String(maxFileSize);
  process.env.MAX_USER_STORAGE = String(maxUserStorage);
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;

  try {
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  } catch (err) {
    if (mongodProc) mongodProc.kill();
    await fs.promises.rm(dbDir, { recursive: true, force: true }).catch(() => {});
    await fs.promises.rm(uploadsDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }

  let app;
  let server;
  try {
    const { createApp } = require('../../app');
    app = createApp();

    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
  } catch (err) {
    await mongoose.connection.close(false).catch(() => {});
    if (mongodProc) mongodProc.kill();
    await fs.promises.rm(dbDir, { recursive: true, force: true }).catch(() => {});
    await fs.promises.rm(uploadsDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const clearTempUploads = async () => {
    try {
      const entries = await fs.promises.readdir(uploadsDir);
      for (const entry of entries) {
        await fs.promises.rm(path.join(uploadsDir, entry), { recursive: true, force: true });
      }
    } catch {
      // ignore
    }
  };

  const stop = async () => {
    await new Promise((resolve) => server.close(resolve));

    const dbName = mongoose.connection.name || '';
    if (/test/i.test(dbName) && !PROTECTED_DB_NAMES.has(dbName.toLowerCase())) {
      await mongoose.connection.dropDatabase().catch(() => {});
    }
    await mongoose.connection.close(false).catch(() => {});

    if (mongodProc) {
      mongodProc.kill('SIGTERM');
      await new Promise((resolve) => {
        mongodProc.once('exit', resolve);
        setTimeout(resolve, 3000);
      });
    }
    if (dbDir) {
      await fs.promises.rm(dbDir, { recursive: true, force: true }).catch(() => {});
    }
    await fs.promises.rm(uploadsDir, { recursive: true, force: true }).catch(() => {});
    delete process.env.UPLOADS_DIR;
  };

  return { baseUrl, mongoose, stop, uploadsDir, clearTempUploads };
};

const clearDatabaseAndUploads = async (env) => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
  if (env && typeof env.clearTempUploads === 'function') {
    await env.clearTempUploads();
    return;
  }
  const activeUploadsDir = process.env.UPLOADS_DIR;
  if (!activeUploadsDir || !path.basename(activeUploadsDir).startsWith('sv-test-uploads-')) {
    return;
  }
  try {
    const entries = await fs.promises.readdir(activeUploadsDir);
    for (const entry of entries) {
      await fs.promises.rm(path.join(activeUploadsDir, entry), { recursive: true, force: true });
    }
  } catch {
    // ignore
  }
};

const extractCookie = (res, name = 'refreshToken') => {
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean);

  for (const cookieStr of setCookies) {
    const match = new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(cookieStr);
    if (match) return match[1];
  }
  return null;
};

const apiRequest = async (baseUrl, pathSuffix, { method = 'GET', body, token, cookie, headers = {} } = {}) => {
  const reqHeaders = { ...headers };
  let reqBody = body;

  if (token) {
    reqHeaders.Authorization = `Bearer ${token}`;
  }
  if (cookie) {
    reqHeaders.Cookie = `refreshToken=${cookie}`;
  }
  if (body && !(body instanceof FormData) && typeof body === 'object') {
    reqHeaders['Content-Type'] = 'application/json';
    reqBody = JSON.stringify(body);
  }

  const res = await fetch(`${baseUrl}${pathSuffix}`, {
    method,
    headers: reqHeaders,
    body: reqBody,
  });

  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = Buffer.from(await res.arrayBuffer());
  }

  return {
    status: res.status,
    headers: res.headers,
    data,
    refreshCookie: extractCookie(res, 'refreshToken'),
  };
};

// Minimal valid 1x1 PNG buffer
const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484d52000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

// Minimal valid PDF buffer
const VALID_PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

module.exports = {
  startTestEnvironment,
  clearDatabaseAndUploads,
  sanitizeAndScopeTestMongoUri,
  apiRequest,
  extractCookie,
  VALID_PNG_BYTES,
  VALID_PDF_BYTES,
};
