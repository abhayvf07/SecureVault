const express = require('express');
const mongoose = require('mongoose');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const { errorHandler, AppError } = require('./middleware/errorHandler');
const { getConfig } = require('./config/env');

const authRoutes = require('./routes/authRoutes');
const fileRoutes = require('./routes/fileRoutes');
const folderRoutes = require('./routes/folderRoutes');
const shareRoutes = require('./routes/shareRoutes');
const activityRoutes = require('./routes/activityRoutes');
const adminRoutes = require('./routes/adminRoutes');

const createApp = () => {
  const config = getConfig();
  const app = express();

  app.set('trust proxy', config.trustProxy);

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests without Origin (e.g., curl, server-to-server, same-origin)
        if (!origin) return callback(null, true);
        let normalizedOrigin;
        try {
          normalizedOrigin = new URL(origin).origin;
        } catch {
          return callback(new AppError('Not allowed by CORS', 403, 'CORS_DENIED'));
        }
        if (config.allowedOrigins.includes(normalizedOrigin)) {
          return callback(null, true);
        }
        return callback(new AppError('Not allowed by CORS', 403, 'CORS_DENIED'));
      },
      credentials: true,
    })
  );

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  const shouldSkipRateLimit = (req) => config.isTest && req.headers['x-test-rate-limit'] !== '1';

  const makeLimiter = ({ windowMs, max, message }) =>
    rateLimit({
      windowMs,
      max,
      keyGenerator: (req) => req.ip,
      standardHeaders: true,
      legacyHeaders: false,
      skip: shouldSkipRateLimit,
      message: { success: false, message, code: 'RATE_LIMITED' },
    });

  // Note: express-rate-limit uses an in-memory store per process.
  // Multi-instance deployments behind a load balancer require sticky sessions
  // or a shared rate-limit store if strict global limits are required.
  const apiLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 200,
    message: 'Too many requests. Please try again later.',
  });

  const authLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many authentication attempts. Please try again after 15 minutes.',
  });

  const refreshLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: 'Too many token refresh requests. Please try again later.',
  });

  const sharePasswordLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Too many download attempts for this shared link. Please try again later.',
  });

  const uploadLimiter = makeLimiter({
    windowMs: 60 * 1000,
    max: 15,
    message: 'Too many upload or copy requests. Please wait a moment before trying again.',
  });

  app.use('/api/', apiLimiter);
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', authLimiter);
  app.use('/api/auth/refresh', refreshLimiter);
  app.use('/api/share/:token/download', sharePasswordLimiter);
  app.use('/api/files/upload', uploadLimiter);
  app.use('/api/files/:id/copy', uploadLimiter);

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api/auth', authRoutes);
  app.use('/api/files', fileRoutes);
  app.use('/api/folders', folderRoutes);
  app.use('/api/share', shareRoutes);
  app.use('/api/activity', activityRoutes);
  app.use('/api/admin', adminRoutes);

  app.get('/api/health', (req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    const statusCode = dbReady ? 200 : 503;

    res.status(statusCode).json({
      success: dbReady,
      message: dbReady ? 'SecureVault API is running' : 'Database connection is unavailable',
      data: {
        status: dbReady ? 'ready' : 'degraded',
        database: dbReady ? 'connected' : 'disconnected',
        maxFileSize: config.maxFileSize,
        maxUserStorage: config.maxUserStorage,
      },
    });
  });

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      message: `Route ${req.originalUrl} not found`,
      code: 'NOT_FOUND',
    });
  });

  app.use(errorHandler);

  return app;
};

module.exports = createApp();
module.exports.createApp = createApp;
