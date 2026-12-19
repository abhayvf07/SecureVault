const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { getConfig } = require('../config/env');

/**
 * Generate a short-lived JWT access token.
 * Includes tokenVersion so password changes and account suspensions
 * invalidate previously issued access tokens.
 *
 * @param {string} userId - The MongoDB ObjectId of the user
 * @param {number} tokenVersion - Current user session/token version
 * @returns {string} Signed JWT access token
 */
const generateAccessToken = (userId, tokenVersion = 0) => {
  const config = getConfig();
  return jwt.sign(
    { id: userId, tokenVersion },
    config.jwtSecret,
    { expiresIn: config.accessExpiresIn }
  );
};

/**
 * Generate a long-lived refresh token.
 * Uses crypto.randomBytes for 256-bit unpredictable token generation.
 *
 * @returns {string} Random hex string (64 chars)
 */
const generateRefreshToken = () => {
  return crypto.randomBytes(32).toString('hex');
};

module.exports = {
  generateAccessToken,
  generateRefreshToken,
};
