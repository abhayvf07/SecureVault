const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getConfig } = require('../config/env');

/**
 * Authentication Middleware
 *
 * Verifies Bearer JWT access tokens, validates user existence,
 * checks account status (active vs suspended/disabled), and verifies
 * tokenVersion so password changes and suspensions invalidate active tokens.
 */
const protect = async (req, res, next) => {
  try {
    let token;

    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith('Bearer ')
    ) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized — no token provided',
        code: 'NO_TOKEN',
      });
    }

    const config = getConfig();
    const decoded = jwt.verify(token, config.jwtSecret);

    const user = await User.findById(decoded.id).select('-password');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized — user no longer exists',
        code: 'USER_NOT_FOUND',
      });
    }

    if (user.status === 'suspended' || user.status === 'disabled') {
      return res.status(403).json({
        success: false,
        message: `Not authorized — account is ${user.status}`,
        code: user.status === 'disabled' ? 'ACCOUNT_DISABLED' : 'ACCOUNT_SUSPENDED',
      });
    }

    const currentVersion = user.tokenVersion ?? 0;
    const tokenVersion = decoded.tokenVersion ?? 0;
    if (tokenVersion !== currentVersion) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized — session has been revoked',
        code: 'SESSION_REVOKED',
      });
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: 'Not authorized — invalid token',
        code: 'INVALID_TOKEN',
      });
    }
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Not authorized — token expired',
        code: 'TOKEN_EXPIRED',
      });
    }

    return res.status(401).json({
      success: false,
      message: 'Not authorized',
      code: 'AUTH_FAILED',
    });
  }
};

/**
 * Admin Authorization Middleware
 */
const requireAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      message: 'Admin access required',
      code: 'ADMIN_REQUIRED',
    });
  }
  next();
};

module.exports = { protect, requireAdmin };
