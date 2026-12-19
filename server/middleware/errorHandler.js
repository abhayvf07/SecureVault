const logger = require('../utils/logger');

/**
 * Custom AppError class for throwing operational errors with status codes and machine codes.
 */
class AppError extends Error {
  constructor(message, statusCode, code = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Centralized Error Handler Middleware
 */
const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  const isProd = process.env.NODE_ENV === 'production';

  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';
  let code = err.code || null;

  // Malformed JSON request body
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    statusCode = 400;
    message = 'Invalid JSON payload';
    code = 'INVALID_JSON';
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    statusCode = 400;
    const messages = Object.values(err.errors || {}).map((e) => e.message);
    message = messages.join('. ') || 'Validation error';
    code = 'VALIDATION_ERROR';
  }

  // Mongoose duplicate key error
  if (err.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyValue || {})[0] || 'Resource';
    message = `${field.charAt(0).toUpperCase() + field.slice(1)} already exists`;
    code = 'DUPLICATE_KEY';
  }

  // Mongoose cast error (invalid ObjectId)
  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path || 'identifier'}`;
    code = 'INVALID_ID';
  }

  // Sanitize unexpected internal errors in production
  const isUnexpected = !err.isOperational && statusCode >= 500;
  if (isProd && isUnexpected) {
    message = 'Internal Server Error';
    code = 'INTERNAL_ERROR';
  } else if (!code && statusCode >= 500) {
    code = 'INTERNAL_ERROR';
  }

  logger.error(`${err.message || 'Unhandled error'}`, {
    method: req.method,
    url: req.originalUrl,
    ip: req.ip,
    statusCode,
    ...(code && { code }),
    ...(!isProd && err.stack ? { stack: err.stack } : {}),
  });

  const response = {
    success: false,
    message,
    ...(code && { code }),
  };

  if (process.env.NODE_ENV === 'development') {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
};

/**
 * Async handler wrapper — eliminates try-catch boilerplate in controllers.
 */
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

module.exports = { errorHandler, AppError, asyncHandler };
