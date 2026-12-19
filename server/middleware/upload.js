const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { getConfig } = require('../config/env');
const { removeTempFile, getUploadsDir } = require('../services/uploadService');

/**
 * File Upload Middleware (Multer + Deep Validation)
 *
 * Security controls:
 * - Filename length and unsafe-character validation
 * - Blocked executable/script extensions + strict MIME-to-extension allowlist
 * - Configurable max file size (via MAX_FILE_SIZE)
 * - Non-empty file enforcement
 * - Magic-byte signature verification (`file-type`)
 * - Full-file strict UTF-8 + control-byte validation for text/CSV
 * - Full-file SVG active-content rejection (note: SVGs are also served with
 *   attachment + sandbox CSP headers and previewed only via <img>)
 * - Guaranteed temporary-file cleanup on any validation failure
 */

const MIME_TO_EXTENSIONS = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
  'image/svg+xml': ['.svg'],
  'application/pdf': ['.pdf'],
  'application/msword': ['.doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.ms-excel': ['.xls', '.csv'], // Windows browsers sometimes report .csv as application/vnd.ms-excel
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.ms-powerpoint': ['.ppt'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
  'text/plain': ['.txt'],
  'text/csv': ['.csv'],
  'application/zip': ['.zip'],
  'application/x-rar-compressed': ['.rar'],
};

const ALLOWED_MIME_TYPES = Object.keys(MIME_TO_EXTENSIONS);

const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.msi', '.com', '.scr',
  '.pif', '.vbs', '.js', '.mjs', '.cjs', '.json', '.wsf',
  '.ps1', '.dll', '.html', '.htm', '.xhtml', '.php', '.jsp',
  '.asp', '.aspx', '.hta', '.jar', '.apk', '.py', '.rb',
]);

const MAX_SVG_BYTES = 2 * 1024 * 1024; // 2 MiB upper bound for SVG inspection

const validateOriginalFilename = (originalName) => {
  if (!originalName || typeof originalName !== 'string') {
    return 'Invalid filename';
  }
  if (originalName.length > 255) {
    return 'Filename cannot exceed 255 characters';
  }
  if (/[/\\\x00-\x1f\x7f]/.test(originalName) || originalName.includes('..')) {
    return 'Filename contains unsafe or disallowed characters';
  }
  const base = path.basename(originalName).trim();
  if (!base || base === '.' || base === '..') {
    return 'Invalid filename';
  }
  return null;
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadsDir = getUploadsDir();
    fs.mkdir(uploadsDir, { recursive: true }, (err) => {
      if (err) return cb(err);
      cb(null, uploadsDir);
    });
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueName = `${uuidv4()}${ext}`;
    cb(null, uniqueName);
  },
});

const fileFilter = (req, file, cb) => {
  const filenameError = validateOriginalFilename(file.originalname);
  if (filenameError) {
    return cb(new Error(filenameError), false);
  }

  const ext = path.extname(file.originalname).toLowerCase();
  if (!ext) {
    return cb(new Error('File must have a valid extension'), false);
  }

  if (BLOCKED_EXTENSIONS.has(ext)) {
    return cb(new Error(`File type "${ext}" is not allowed for security reasons`), false);
  }

  if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    return cb(
      new Error(`File type "${file.mimetype}" is not supported. Allowed: images, PDFs, Office documents, text/CSV, ZIP/RAR`),
      false
    );
  }

  const allowedExtsForMime = MIME_TO_EXTENSIONS[file.mimetype] || [];
  if (!allowedExtsForMime.includes(ext)) {
    return cb(
      new Error(`File extension "${ext}" does not match declared type "${file.mimetype}"`),
      false
    );
  }

  cb(null, true);
};

const hasDisallowedBinaryControlBytes = (buffer) => {
  for (let i = 0; i < buffer.length; i++) {
    const byte = buffer[i];
    if (byte === 0x00) return true;
    // Allow TAB (0x09), LF (0x0A), CR (0x0D); reject other C0 controls (0x01-0x08, 0x0B, 0x0C, 0x0E-0x1F)
    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) {
      return true;
    }
  }
  return false;
};

/**
 * Stream and validate the ENTIRE text file for valid UTF-8 encoding and absence
 * of binary control characters.
 */
const validateFullUtf8TextFile = (filePath) => {
  return new Promise((resolve) => {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const stream = fs.createReadStream(filePath, { highWaterMark: 64 * 1024 });
    let finished = false;

    const done = (result) => {
      if (!finished) {
        finished = true;
        resolve(result);
      }
    };

    stream.on('data', (chunk) => {
      if (hasDisallowedBinaryControlBytes(chunk)) {
        stream.destroy();
        return done({
          valid: false,
          reason: 'File contains binary content or invalid control bytes for a text file',
        });
      }

      try {
        decoder.decode(chunk, { stream: true });
      } catch {
        stream.destroy();
        return done({
          valid: false,
          reason: 'Text file is not valid UTF-8 encoded text',
        });
      }
    });

    stream.on('end', () => {
      try {
        decoder.decode();
        done({ valid: true });
      } catch {
        done({
          valid: false,
          reason: 'Text file contains an incomplete UTF-8 character sequence',
        });
      }
    });

    stream.on('error', (err) => {
      done({
        valid: false,
        reason: `Could not validate text file content: ${err.message}`,
      });
    });
  });
};

/**
 * Inspect the complete SVG document (bounded by MAX_SVG_BYTES) for XSS/XXE vectors.
 */
const validateSvgContent = async (filePath, fileSize) => {
  if (fileSize > MAX_SVG_BYTES) {
    return {
      valid: false,
      reason: 'SVG file exceeds maximum allowed inspection size (2MB)',
    };
  }

  let buffer;
  try {
    buffer = await fs.promises.readFile(filePath);
  } catch (err) {
    return { valid: false, reason: `Could not read SVG file: ${err.message}` };
  }

  if (hasDisallowedBinaryControlBytes(buffer)) {
    return { valid: false, reason: 'SVG file contains invalid binary control bytes' };
  }

  let rawText;
  try {
    rawText = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return { valid: false, reason: 'SVG file is not valid UTF-8' };
  }

  // Decode simple numeric HTML/XML entities before pattern checks to catch obfuscated URIs
  const normalized = rawText
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]+);?/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });

  const dangerousPatterns = [
    /<!doctype\b/i,
    /<!entity\b/i,
    /<\s*script\b/i,
    /<\s*iframe\b/i,
    /<\s*embed\b/i,
    /<\s*object\b/i,
    /<\s*applet\b/i,
    /<\s*foreignobject\b/i,
    /<\s*meta\b/i,
    /<\s*link\b/i,
    /<\s*handler\b/i,
    /<\s*listener\b/i,
    /[\s"'`/<]on[a-z]+\s*=/i,
    /javascript\s*:/i,
    /vbscript\s*:/i,
    /data\s*:\s*(?:text\/html|image\/svg\+xml|application\/)/i,
    /<\s*style\b[\s\S]*(?:@import|expression\s*\(|javascript\s*:)/i,
    /(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/|data:)/i,
    /attributeName\s*=\s*["']\s*(?:on\w+|href|xlink:href)\s*["']/i,
  ];

  for (const pattern of dangerousPatterns) {
    if (pattern.test(rawText) || pattern.test(normalized)) {
      return {
        valid: false,
        reason: 'SVG contains potentially dangerous active or external content and was rejected',
      };
    }
  }

  if (!/<svg\b[^>]*>/i.test(rawText) || !/<\/\s*svg\s*>/i.test(rawText)) {
    return {
      valid: false,
      reason: 'File does not appear to be a well-formed SVG document',
    };
  }

  return { valid: true, actualType: 'image/svg+xml' };
};

const validateTextBasedFile = async (filePath, declaredMimeType, originalName, fileSize) => {
  const ext = path.extname(originalName).toLowerCase();
  const isCsvDeclaredAsExcel = declaredMimeType === 'application/vnd.ms-excel' && ext === '.csv';
  const isPlainTextOrCsv = declaredMimeType === 'text/plain' || declaredMimeType === 'text/csv' || isCsvDeclaredAsExcel;
  const isSvg = declaredMimeType === 'image/svg+xml' && ext === '.svg';

  if (!isPlainTextOrCsv && !isSvg) {
    return {
      valid: false,
      reason: `Could not verify file content for declared type (${declaredMimeType})`,
    };
  }

  if (isSvg) {
    return validateSvgContent(filePath, fileSize);
  }

  const textResult = await validateFullUtf8TextFile(filePath);
  if (!textResult.valid) {
    return textResult;
  }

  return { valid: true, actualType: declaredMimeType };
};

const validateFileMagicBytes = async (filePath, declaredMimeType, originalName, fileSize) => {
  if (!fileSize || fileSize <= 0) {
    return {
      valid: false,
      reason: 'Empty files cannot be uploaded',
      actualType: null,
    };
  }

  try {
    const { fileTypeFromFile } = await import('file-type');
    const fileType = await fileTypeFromFile(filePath);

    if (!fileType) {
      return await validateTextBasedFile(filePath, declaredMimeType, originalName, fileSize);
    }

    if (fileType.mime === declaredMimeType) {
      return { valid: true, actualType: fileType.mime };
    }

    const ext = path.extname(originalName).toLowerCase();
    // Legacy MS Office binary format (.doc, .xls, .ppt) reports application/x-cfb
    if (
      fileType.mime === 'application/x-cfb' &&
      (
        (declaredMimeType === 'application/msword' && ext === '.doc') ||
        (declaredMimeType === 'application/vnd.ms-excel' && ext === '.xls') ||
        (declaredMimeType === 'application/vnd.ms-powerpoint' && ext === '.ppt')
      )
    ) {
      return { valid: true, actualType: declaredMimeType };
    }

    return {
      valid: false,
      reason: `File content (${fileType.mime}) does not match declared type (${declaredMimeType})`,
      actualType: fileType.mime,
    };
  } catch (err) {
    if (err.code === 'ERR_MODULE_NOT_FOUND' || err.message?.includes('import')) {
      return {
        valid: false,
        reason: 'Server configuration error: Could not load the file verification module.',
        actualType: null,
      };
    }

    return {
      valid: false,
      reason: `Could not verify file content: ${err.message}`,
      actualType: null,
    };
  }
};

const uploadMiddleware = (req, res, next) => {
  let maxFileSize;
  try {
    maxFileSize = getConfig().maxFileSize;
  } catch {
    maxFileSize = 5 * 1024 * 1024;
  }

  const singleUpload = multer({
    storage,
    fileFilter,
    limits: {
      fileSize: maxFileSize,
      files: 1,
    },
  }).single('file');

  singleUpload(req, res, async (err) => {
    if (err instanceof multer.MulterError) {
      if (req.file?.path) {
        await removeTempFile(req.file.path);
      }
      if (err.code === 'LIMIT_FILE_SIZE') {
        const maxSizeMB = (maxFileSize / (1024 * 1024)).toFixed(0);
        return res.status(400).json({
          success: false,
          message: `File too large. Maximum size is ${maxSizeMB}MB`,
          code: 'FILE_TOO_LARGE',
        });
      }
      return res.status(400).json({
        success: false,
        message: `Upload error: ${err.message}`,
        code: 'UPLOAD_ERROR',
      });
    }

    if (err) {
      if (req.file?.path) {
        await removeTempFile(req.file.path);
      }
      return res.status(400).json({
        success: false,
        message: err.message,
        code: 'INVALID_FILE',
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file provided. Please select a file to upload',
        code: 'NO_FILE',
      });
    }

    const validation = await validateFileMagicBytes(
      req.file.path,
      req.file.mimetype,
      req.file.originalname,
      req.file.size
    );

    if (!validation.valid) {
      await removeTempFile(req.file.path);
      return res.status(400).json({
        success: false,
        message: validation.reason,
        code: 'INVALID_FILE_CONTENT',
      });
    }

    next();
  });
};

module.exports = uploadMiddleware;
module.exports.validateFileMagicBytes = validateFileMagicBytes;
module.exports.validateOriginalFilename = validateOriginalFilename;
module.exports.ALLOWED_MIME_TYPES = ALLOWED_MIME_TYPES;
module.exports.BLOCKED_EXTENSIONS = BLOCKED_EXTENSIONS;
module.exports.MIME_TO_EXTENSIONS = MIME_TO_EXTENSIONS;
