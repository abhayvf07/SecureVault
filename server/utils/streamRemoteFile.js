const https = require('https');
const { URL } = require('url');
const { AppError } = require('../middleware/errorHandler');
const { setSafeDownloadHeaders } = require('./fileSerializer');

const ALLOWED_REMOTE_HOSTS = new Set([
  'res.cloudinary.com',
  'api.cloudinary.com',
]);

const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 30000;

const isAllowedCloudinaryUrl = (urlString) => {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (ALLOWED_REMOTE_HOSTS.has(host) || host.endsWith('.cloudinary.com')) {
    return parsed;
  }

  return null;
};

/**
 * Stream a remote Cloudinary file through the backend response without buffering
 * the entire file in memory. Enforces HTTPS and Cloudinary-only hosts to prevent SSRF.
 */
const streamRemoteFile = (fileUrl, res, filename = 'download', expectedMimeType = null, redirectCount = 0) => {
  if (!fileUrl) {
    return Promise.reject(new AppError('Invalid remote file URL', 400, 'INVALID_REMOTE_URL'));
  }

  const parsedUrl = isAllowedCloudinaryUrl(fileUrl);
  if (!parsedUrl) {
    return Promise.reject(new AppError('Untrusted remote storage URL', 403, 'UNTRUSTED_REMOTE_URL'));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let upstreamReq = null;

    const finishResolve = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    const finishReject = (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };

    const handleClientClose = () => {
      if (upstreamReq && !upstreamReq.destroyed) {
        upstreamReq.destroy();
      }
      finishResolve();
    };

    res.once('close', handleClientClose);

    upstreamReq = https.get(parsedUrl, (remoteRes) => {
      // Handle redirects safely within the Cloudinary allowlist
      if (remoteRes.statusCode >= 300 && remoteRes.statusCode < 400 && remoteRes.headers.location) {
        remoteRes.resume();
        res.removeListener('close', handleClientClose);

        if (redirectCount >= MAX_REDIRECTS) {
          return finishReject(new AppError('Too many redirects from remote storage', 502, 'REMOTE_REDIRECT_LIMIT'));
        }

        let nextUrl;
        try {
          nextUrl = new URL(remoteRes.headers.location, parsedUrl).toString();
        } catch {
          return finishReject(new AppError('Invalid redirect from remote storage', 502, 'REMOTE_BAD_REDIRECT'));
        }

        return streamRemoteFile(nextUrl, res, filename, expectedMimeType, redirectCount + 1)
          .then(finishResolve)
          .catch(finishReject);
      }

      if (remoteRes.statusCode >= 400) {
        remoteRes.resume();
        res.removeListener('close', handleClientClose);
        const status = remoteRes.statusCode === 404 ? 404 : 502;
        return finishReject(
          new AppError(
            status === 404 ? 'File not found in cloud storage' : 'Failed to retrieve file from cloud storage',
            status,
            status === 404 ? 'REMOTE_FILE_NOT_FOUND' : 'REMOTE_STORAGE_ERROR'
          )
        );
      }

      const contentType = expectedMimeType || remoteRes.headers['content-type'] || 'application/octet-stream';
      setSafeDownloadHeaders(res, filename, contentType);
      if (remoteRes.headers['content-length']) {
        res.setHeader('Content-Length', remoteRes.headers['content-length']);
      }

      remoteRes.on('error', (err) => {
        res.removeListener('close', handleClientClose);
        if (res.headersSent) {
          res.destroy(err);
          finishResolve();
        } else {
          finishReject(new AppError('Stream interrupted from cloud storage', 502, 'REMOTE_STREAM_ERROR'));
        }
      });

      remoteRes.on('end', () => {
        res.removeListener('close', handleClientClose);
        finishResolve();
      });

      remoteRes.pipe(res);
    });

    upstreamReq.setTimeout(REQUEST_TIMEOUT_MS, () => {
      upstreamReq.destroy(new AppError('Remote storage request timed out', 504, 'REMOTE_TIMEOUT'));
    });

    upstreamReq.on('error', (err) => {
      res.removeListener('close', handleClientClose);
      if (res.headersSent) {
        res.destroy(err);
        finishResolve();
      } else if (err instanceof AppError) {
        finishReject(err);
      } else {
        finishReject(new AppError('Failed to connect to cloud storage', 502, 'REMOTE_CONNECTION_ERROR'));
      }
    });
  });
};

module.exports = { streamRemoteFile, isAllowedCloudinaryUrl };
