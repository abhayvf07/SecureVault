const { parseDurationMs } = require('../utils/timeParser');

const DEFAULT_MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MiB
const DEFAULT_MAX_USER_STORAGE = 100 * 1024 * 1024; // 100 MiB (matches .env.example & AnalyticsPanel)
const DEFAULT_PORT = 5000;
const DEFAULT_ACCESS_EXPIRES_IN = '15m';
const DEFAULT_REFRESH_EXPIRES_IN = '7d';
const DEFAULT_CLIENT_URL = 'http://localhost:5173';

const parsePositiveInt = (rawValue, fallback, name) => {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return fallback;
  }
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Environment variable ${name} must be a positive integer`);
  }
  return parsed;
};

const normalizeOrigin = (origin) => {
  const trimmed = origin.trim().replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Invalid origin protocol in CLIENT_URL: ${trimmed}`);
  }
  return parsed.origin;
};

const parseAllowedOrigins = (rawClientUrl, nodeEnv) => {
  const value = rawClientUrl && rawClientUrl.trim() ? rawClientUrl : DEFAULT_CLIENT_URL;
  if (value.includes('*')) {
    throw new Error('CLIENT_URL cannot contain wildcard (*) when credentials are enabled');
  }
  const origins = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map(normalizeOrigin);

  if (origins.length === 0) {
    if (nodeEnv === 'production') {
      throw new Error('CLIENT_URL must specify at least one valid origin in production');
    }
    return [DEFAULT_CLIENT_URL];
  }
  return Array.from(new Set(origins));
};

const parseTrustProxy = (rawValue, nodeEnv) => {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return nodeEnv === 'production' ? 1 : false;
  }
  const normalized = String(rawValue).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false' || normalized === '0') return false;
  const num = Number(normalized);
  if (Number.isInteger(num) && num >= 0) return num;
  throw new Error('TRUST_PROXY must be true, false, or a non-negative integer');
};

const parseCookieSameSite = (rawValue, nodeEnv) => {
  if (!rawValue || !rawValue.trim()) {
    return nodeEnv === 'production' ? 'strict' : 'lax';
  }
  const normalized = rawValue.trim().toLowerCase();
  if (!['strict', 'lax', 'none'].includes(normalized)) {
    throw new Error('COOKIE_SAME_SITE must be one of: strict, lax, none');
  }
  return normalized;
};

const validateEnv = (env = process.env) => {
  const nodeEnv = env.NODE_ENV || 'development';
  const errors = [];

  if (!env.MONGO_URI || !String(env.MONGO_URI).trim()) {
    errors.push('MONGO_URI is required');
  }

  if (!env.JWT_SECRET || !String(env.JWT_SECRET).trim()) {
    errors.push('JWT_SECRET is required');
  } else if (nodeEnv === 'production' && String(env.JWT_SECRET).trim().length < 32) {
    errors.push('JWT_SECRET must be at least 32 characters in production');
  }

  if (nodeEnv === 'production' && (!env.CLIENT_URL || !String(env.CLIENT_URL).trim())) {
    errors.push('CLIENT_URL is required in production');
  }

  const cloudinaryFields = [
    env.CLOUDINARY_CLOUD_NAME,
    env.CLOUDINARY_API_KEY,
    env.CLOUDINARY_API_SECRET,
  ].map((v) => Boolean(v && String(v).trim()));

  const configuredCount = cloudinaryFields.filter(Boolean).length;
  if (configuredCount > 0 && configuredCount < 3) {
    errors.push(
      'Partial Cloudinary configuration detected: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET must all be set together or all left empty'
    );
  }

  if (errors.length > 0) {
    throw new Error(errors.join('; '));
  }

  const port = parsePositiveInt(env.PORT, DEFAULT_PORT, 'PORT');
  if (port > 65535) {
    throw new Error('PORT must be <= 65535');
  }

  const accessExpiresIn = (env.JWT_ACCESS_EXPIRES_IN || DEFAULT_ACCESS_EXPIRES_IN).trim();
  const refreshExpiresIn = (env.JWT_REFRESH_EXPIRES_IN || DEFAULT_REFRESH_EXPIRES_IN).trim();

  if (!parseDurationMs(accessExpiresIn, 0)) {
    throw new Error('JWT_ACCESS_EXPIRES_IN must be a valid duration (e.g. 15m, 1h)');
  }
  const refreshExpiresMs = parseDurationMs(refreshExpiresIn, 0);
  if (!refreshExpiresMs) {
    throw new Error('JWT_REFRESH_EXPIRES_IN must be a valid duration (e.g. 7d, 24h)');
  }

  const maxFileSize = parsePositiveInt(env.MAX_FILE_SIZE, DEFAULT_MAX_FILE_SIZE, 'MAX_FILE_SIZE');
  const maxUserStorage = parsePositiveInt(env.MAX_USER_STORAGE, DEFAULT_MAX_USER_STORAGE, 'MAX_USER_STORAGE');
  const allowedOrigins = parseAllowedOrigins(env.CLIENT_URL, nodeEnv);
  const trustProxy = parseTrustProxy(env.TRUST_PROXY, nodeEnv);
  const cookieSameSite = parseCookieSameSite(env.COOKIE_SAME_SITE, nodeEnv);
  const cookieSecure = nodeEnv === 'production' || cookieSameSite === 'none';

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    isTest: nodeEnv === 'test',
    port,
    mongoUri: env.MONGO_URI.trim(),
    jwtSecret: env.JWT_SECRET,
    accessExpiresIn,
    refreshExpiresIn,
    refreshExpiresMs,
    maxFileSize,
    maxUserStorage,
    allowedOrigins,
    primaryClientUrl: allowedOrigins[0],
    trustProxy,
    cookieSameSite,
    cookieSecure,
    cloudinaryConfigured: configuredCount === 3,
    allowLocalFallback: String(env.CLOUDINARY_LOCAL_FALLBACK || '').toLowerCase() === 'true',
  };
};

const getConfig = () => validateEnv(process.env);

module.exports = {
  DEFAULT_MAX_FILE_SIZE,
  DEFAULT_MAX_USER_STORAGE,
  DEFAULT_PORT,
  validateEnv,
  getConfig,
};
