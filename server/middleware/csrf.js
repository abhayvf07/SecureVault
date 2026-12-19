const { getConfig } = require('../config/env');

/**
 * CSRF protection for cookie-authenticated endpoints (/api/auth/refresh, /api/auth/logout).
 * When a browser sends an Origin or Referer header, verify it matches an allowed origin.
 * Combined with SameSite cookies and CORS credentials allowlist, this blocks cross-site
 * state-changing requests.
 */
const verifyCookieOrigin = (req, res, next) => {
  const { allowedOrigins, isProduction } = getConfig();
  const originHeader = req.get('origin');
  const refererHeader = req.get('referer');

  if (originHeader) {
    let normalizedOrigin;
    try {
      normalizedOrigin = new URL(originHeader).origin;
    } catch {
      return res.status(403).json({
        success: false,
        message: 'Forbidden — invalid request origin',
        code: 'CSRF_ORIGIN_INVALID',
      });
    }

    if (!allowedOrigins.includes(normalizedOrigin)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden — origin not allowed',
        code: 'CSRF_ORIGIN_DENIED',
      });
    }
    return next();
  }

  if (refererHeader) {
    let normalizedRefererOrigin;
    try {
      normalizedRefererOrigin = new URL(refererHeader).origin;
    } catch {
      return res.status(403).json({
        success: false,
        message: 'Forbidden — invalid referer',
        code: 'CSRF_REFERER_INVALID',
      });
    }

    if (!allowedOrigins.includes(normalizedRefererOrigin)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden — referer not allowed',
        code: 'CSRF_ORIGIN_DENIED',
      });
    }
    return next();
  }

  // When cross-site cookies (SameSite=None) are enabled in production, require Origin/Referer
  const config = getConfig();
  if (isProduction && config.cookieSameSite === 'none' && req.cookies?.refreshToken) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden — missing Origin header',
      code: 'CSRF_ORIGIN_REQUIRED',
    });
  }

  return next();
};

module.exports = { verifyCookieOrigin };
