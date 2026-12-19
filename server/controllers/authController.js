const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const crypto = require('crypto');
const { generateAccessToken, generateRefreshToken } = require('../utils/generateToken');
const logger = require('../utils/logger');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const { logUserActivity } = require('../services/activityService');
const { getConfig } = require('../config/env');

const CONCURRENT_REFRESH_GRACE_MS = 3000;

const hashToken = (token) => {
  return crypto.createHash('sha256').update(token).digest('hex');
};

const getRefreshCookieOptions = (config) => ({
  httpOnly: true,
  secure: config.cookieSecure,
  sameSite: config.cookieSameSite,
  path: '/',
});

const issueRefreshToken = async (userId, res, family = null, tokenVersion = 0) => {
  const config = getConfig();
  const refreshToken = generateRefreshToken();
  const expiresAt = new Date(Date.now() + config.refreshExpiresMs);
  const tokenFamily = family || crypto.randomUUID();

  // Pre-check: never issue into an already-revoked family
  if (family) {
    const familyRevoked = await RefreshToken.exists({ family, revoked: true });
    if (familyRevoked) {
      throw new AppError('Session has been revoked. Please log in again.', 401, 'SESSION_REVOKED');
    }
  }

  const created = await RefreshToken.create({
    userId,
    tokenHash: hashToken(refreshToken),
    family: tokenFamily,
    tokenVersion,
    expiresAt,
  });

  // Backward-compatible tokenVersion query: legacy user records created before
  // tokenVersion was added may not physically have the field in MongoDB.
  const tokenVersionFilter =
    tokenVersion === 0
      ? { $or: [{ tokenVersion: 0 }, { tokenVersion: { $exists: false } }, { tokenVersion: null }] }
      : { tokenVersion };

  // Post-create verification: prevent family resurrection or stale-session issuance
  // if a concurrent logout, replay-revocation, password-change, or suspension occurred
  // while RefreshToken.create was in flight.
  const [familyRevokedAfter, activeUser] = await Promise.all([
    RefreshToken.exists({ family: tokenFamily, revoked: true }),
    User.findOne({ _id: userId, status: 'active', ...tokenVersionFilter }).select('_id').lean(),
  ]);

  if (familyRevokedAfter || !activeUser) {
    await RefreshToken.deleteOne({ _id: created._id }).catch(() => {});
    throw new AppError('Session has been revoked. Please log in again.', 401, 'SESSION_REVOKED');
  }

  // Also confirm the newly created token itself wasn't just marked revoked by a concurrent updateMany
  const stillValid = await RefreshToken.exists({ _id: created._id, revoked: { $ne: true } });
  if (!stillValid) {
    throw new AppError('Session has been revoked. Please log in again.', 401, 'SESSION_REVOKED');
  }

  res.cookie('refreshToken', refreshToken, {
    ...getRefreshCookieOptions(config),
    maxAge: config.refreshExpiresMs,
  });

  return refreshToken;
};

// @desc    Register a new user
// @route   POST /api/auth/register
// @access  Public
const register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  if (typeof email !== 'string') {
    throw new AppError('Invalid email format', 400, 'INVALID_EMAIL');
  }

  const existingUser = await User.findOne({ email: email.toLowerCase() });
  if (existingUser) {
    throw new AppError('User with this email already exists', 409, 'EMAIL_EXISTS');
  }

  const user = await User.create({ name, email, password });

  const tokenVersion = user.tokenVersion ?? 0;
  const accessToken = generateAccessToken(user._id, tokenVersion);
  await issueRefreshToken(user._id, res, null, tokenVersion);

  await logUserActivity({
    userId: user._id,
    action: 'REGISTER',
    resourceType: 'user',
    resourceId: user._id,
    resourceName: user.email,
    ipAddress: req.ip,
  });

  logger.success(`New user registered: ${user.email}`);

  res.status(201).json({
    success: true,
    message: 'Registration successful',
    data: {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      token: accessToken,
    },
  });
});

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (typeof email !== 'string') {
    throw new AppError('Invalid email format', 400, 'INVALID_EMAIL');
  }

  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
  if (!user) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  const isMatch = await user.matchPassword(password);
  if (!isMatch) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  if (user.status === 'suspended' || user.status === 'disabled') {
    throw new AppError(
      `Your account is ${user.status}. Please contact an administrator.`,
      403,
      user.status === 'disabled' ? 'ACCOUNT_DISABLED' : 'ACCOUNT_SUSPENDED'
    );
  }

  const tokenVersion = user.tokenVersion ?? 0;
  const accessToken = generateAccessToken(user._id, tokenVersion);
  await issueRefreshToken(user._id, res, null, tokenVersion);

  await logUserActivity({
    userId: user._id,
    action: 'LOGIN',
    resourceType: 'user',
    resourceId: user._id,
    resourceName: user.email,
    ipAddress: req.ip,
  });

  logger.success(`User logged in: ${user.email}`);

  res.status(200).json({
    success: true,
    message: 'Login successful',
    data: {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      token: accessToken,
    },
  });
});

// @desc    Refresh access token using refresh token cookie
// @route   POST /api/auth/refresh
// @access  Public (uses httpOnly cookie)
const refreshAccessToken = asyncHandler(async (req, res) => {
  const config = getConfig();
  const { refreshToken } = req.cookies;

  if (!refreshToken || typeof refreshToken !== 'string') {
    throw new AppError('No refresh token provided', 401, 'NO_REFRESH_TOKEN');
  }

  const tokenHash = hashToken(refreshToken);
  const now = new Date();

  const storedToken = await RefreshToken.findOneAndUpdate(
    {
      tokenHash,
      used: false,
      revoked: { $ne: true },
      expiresAt: { $gt: now },
    },
    { $set: { used: true } }
  );

  if (!storedToken) {
    const existingToken = await RefreshToken.findOne({ tokenHash });
    if (existingToken) {
      if (existingToken.revoked) {
        res.clearCookie('refreshToken', getRefreshCookieOptions(config));
        throw new AppError('Session has been revoked. Please log in again.', 401, 'SESSION_REVOKED');
      }

      if (!existingToken.used && existingToken.expiresAt <= now) {
        await RefreshToken.deleteOne({ _id: existingToken._id });
        res.clearCookie('refreshToken', getRefreshCookieOptions(config));
        throw new AppError('Refresh token expired. Please log in again.', 401, 'REFRESH_TOKEN_EXPIRED');
      }

      if (existingToken.used) {
        const timeSinceUpdate = Date.now() - new Date(existingToken.updatedAt).getTime();
        if (timeSinceUpdate < CONCURRENT_REFRESH_GRACE_MS) {
          logger.warn(`Concurrent refresh detected within grace window for user ${existingToken.userId}`);
          throw new AppError('Concurrent refresh in progress. Please retry.', 409, 'CONCURRENT_REFRESH');
        }

        logger.warn(
          `Refresh token reuse detected for user ${existingToken.userId}, ` +
          `family ${existingToken.family}. Revoking entire token family.`
        );
        await RefreshToken.updateMany(
          { family: existingToken.family },
          { $set: { revoked: true, used: true } }
        );
        res.clearCookie('refreshToken', getRefreshCookieOptions(config));
        throw new AppError(
          'Session compromised — all sessions in this chain have been invalidated. Please log in again.',
          401,
          'TOKEN_REUSE_DETECTED'
        );
      }
    }

    res.clearCookie('refreshToken', getRefreshCookieOptions(config));
    throw new AppError('Invalid refresh token', 401, 'INVALID_REFRESH_TOKEN');
  }

  const user = await User.findById(storedToken.userId).select('status tokenVersion');
  if (!user) {
    await RefreshToken.updateMany(
      { family: storedToken.family },
      { $set: { revoked: true, used: true } }
    );
    res.clearCookie('refreshToken', getRefreshCookieOptions(config));
    throw new AppError('Not authorized — user no longer exists', 401, 'USER_NOT_FOUND');
  }

  if (user.status === 'suspended' || user.status === 'disabled') {
    await RefreshToken.updateMany(
      { userId: user._id },
      { $set: { revoked: true, used: true } }
    );
    res.clearCookie('refreshToken', getRefreshCookieOptions(config));
    throw new AppError(
      `Account is ${user.status}. Please contact an administrator.`,
      403,
      user.status === 'disabled' ? 'ACCOUNT_DISABLED' : 'ACCOUNT_SUSPENDED'
    );
  }

  const currentVersion = user.tokenVersion ?? 0;
  const tokenVersion = storedToken.tokenVersion ?? 0;
  if (tokenVersion !== currentVersion) {
    await RefreshToken.updateMany(
      { family: storedToken.family },
      { $set: { revoked: true, used: true } }
    );
    res.clearCookie('refreshToken', getRefreshCookieOptions(config));
    throw new AppError('Session has been revoked. Please log in again.', 401, 'SESSION_REVOKED');
  }

  try {
    await issueRefreshToken(user._id, res, storedToken.family, currentVersion);
  } catch (err) {
    if (err.code === 'SESSION_REVOKED') {
      res.clearCookie('refreshToken', getRefreshCookieOptions(config));
      throw err;
    }
    // Roll back consumption on transient DB failure only if family wasn't revoked
    await RefreshToken.updateOne(
      { _id: storedToken._id, used: true, revoked: { $ne: true } },
      { $set: { used: false } }
    ).catch(() => {});
    throw err;
  }

  const newAccessToken = generateAccessToken(user._id, currentVersion);

  res.status(200).json({
    success: true,
    message: 'Token refreshed',
    data: {
      token: newAccessToken,
    },
  });
});

// @desc    Logout user (revoke entire refresh token family)
// @route   POST /api/auth/logout
// @access  Public
const logout = asyncHandler(async (req, res) => {
  const config = getConfig();
  const { refreshToken } = req.cookies;

  if (refreshToken && typeof refreshToken === 'string') {
    const tokenDoc = await RefreshToken.findOneAndUpdate(
      { tokenHash: hashToken(refreshToken) },
      { $set: { revoked: true, used: true } },
      { new: true }
    );
    if (tokenDoc?.family) {
      await RefreshToken.updateMany(
        { family: tokenDoc.family },
        { $set: { revoked: true, used: true } }
      );
    }
  }

  res.clearCookie('refreshToken', getRefreshCookieOptions(config));

  res.status(200).json({
    success: true,
    message: 'Logged out successfully',
  });
});

// @desc    Get current user profile
// @route   GET /api/auth/me
// @access  Private
const getMe = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    data: {
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
      },
    },
  });
});

// @desc    Change password (logged-in user)
// @route   PUT /api/auth/change-password
// @access  Private
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  const user = await User.findById(req.user._id).select('+password');
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  const isMatch = await user.matchPassword(currentPassword);
  if (!isMatch) {
    throw new AppError('Current password is incorrect', 401, 'INVALID_CURRENT_PASSWORD');
  }

  const isSame = await user.matchPassword(newPassword);
  if (isSame) {
    throw new AppError('New password must be different from current password', 400, 'SAME_PASSWORD');
  }

  user.password = newPassword;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  await user.save();

  // Revoke all existing refresh token families for this user
  await RefreshToken.updateMany(
    { userId: user._id },
    { $set: { revoked: true, used: true } }
  );

  const accessToken = generateAccessToken(user._id, user.tokenVersion);
  await issueRefreshToken(user._id, res, null, user.tokenVersion);

  await logUserActivity({
    userId: user._id,
    action: 'CHANGE_PASSWORD',
    resourceType: 'user',
    resourceId: user._id,
    resourceName: user.email,
    ipAddress: req.ip,
  });

  logger.success(`Password changed for: ${user.email}`);

  res.status(200).json({
    success: true,
    message: 'Password changed successfully',
    data: {
      token: accessToken,
    },
  });
});

module.exports = {
  register,
  login,
  refreshAccessToken,
  logout,
  getMe,
  changePassword,
  issueRefreshToken,
};
