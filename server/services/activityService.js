const ActivityLog = require('../models/ActivityLog');
const logger = require('../utils/logger');

const SENSITIVE_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'token',
  'refreshtoken',
  'accesstoken',
  'secret',
  'filepath',
  'publicid',
]);

const sanitizeDetails = (details) => {
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    return undefined;
  }
  const clean = {};
  for (const [key, value] of Object.entries(details)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      continue;
    }
    clean[key] = value;
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
};

/**
 * Log user activity in the database and write to system logger.
 * Best-effort: database logging errors are logged without failing the primary operation.
 */
exports.logUserActivity = async ({ userId, action, resourceType, resourceId, resourceName, ipAddress, details }) => {
  const safeDetails = sanitizeDetails(details);

  try {
    await ActivityLog.create({
      userId,
      action,
      resourceType,
      resourceId,
      resourceName,
      ipAddress,
      ...(safeDetails && { details: safeDetails }),
    });

    if (resourceType === 'file') {
      logger.activity(userId, action, resourceName, safeDetails);
    }
  } catch (err) {
    logger.error(`Activity logging failed: ${err.message}`);
  }
};
