/**
 * File Response Sanitization & Download Header Helpers
 */

const PUBLIC_FILE_FIELDS = [
  '_id',
  'userId',
  'originalName',
  'size',
  'mimeType',
  'folderId',
  'createdAt',
  'updatedAt',
];

/**
 * Strip internal storage paths, Cloudinary identifiers, lock flags,
 * and unused encryption metadata from File documents before sending to clients.
 *
 * @param {object} fileDoc - Mongoose document or lean object
 * @returns {object|null} Sanitized file metadata
 */
const sanitizeFileForResponse = (fileDoc) => {
  if (!fileDoc) return null;
  const plain = typeof fileDoc.toObject === 'function' ? fileDoc.toObject() : fileDoc;
  const sanitized = {};
  for (const field of PUBLIC_FILE_FIELDS) {
    if (plain[field] !== undefined) {
      sanitized[field] = plain[field];
    }
  }
  return sanitized;
};

/**
 * Build a safe RFC 5987 Content-Disposition header value without header injection.
 *
 * @param {string} filename
 * @returns {string}
 */
const buildContentDisposition = (filename = 'download') => {
  const cleaned = String(filename)
    .replace(/[\r\n\x00-\x1f\x7f]/g, '_')
    .replace(/[/\\]/g, '_')
    .trim() || 'download';

  const asciiFallback = cleaned
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\;]/g, '_');

  const encoded = encodeURIComponent(cleaned).replace(
    /['()*!]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );

  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
};

/**
 * Apply security headers on file download / stream responses.
 *
 * @param {import('express').Response} res
 * @param {string} filename
 * @param {string} [mimeType]
 */
const setSafeDownloadHeaders = (res, filename, mimeType = 'application/octet-stream') => {
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', buildContentDisposition(filename));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
};

module.exports = {
  PUBLIC_FILE_FIELDS,
  sanitizeFileForResponse,
  buildContentDisposition,
  setSafeDownloadHeaders,
};
