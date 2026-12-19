const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const File = require('../models/File');
const SharedLink = require('../models/SharedLink');
const logger = require('../utils/logger');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const uploadService = require('../services/uploadService');
const quotaService = require('../services/quotaService');
const { streamRemoteFile } = require('../utils/streamRemoteFile');
const { logUserActivity } = require('../services/activityService');
const { setSafeDownloadHeaders } = require('../utils/fileSerializer');
const { getConfig } = require('../config/env');

// @desc    Create a shareable link for a user-owned file
// @route   POST /api/share/:fileId
// @access  Private
const createShareLink = asyncHandler(async (req, res) => {
  const file = await File.findById(req.params.fileId);

  if (!file) {
    throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
  }

  if (file.userId.toString() !== req.user._id.toString()) {
    throw new AppError('Not authorized to share this file', 403, 'FORBIDDEN');
  }

  const { expiryHours, password, downloadLimit } = req.body;

  const linkData = {
    fileId: file._id,
    token: uuidv4(),
    createdBy: req.user._id,
    password: password || null,
  };

  if (expiryHours) {
    linkData.expiryDate = new Date(Date.now() + expiryHours * 60 * 60 * 1000);
  }

  if (downloadLimit) {
    linkData.downloadLimit = downloadLimit;
  }

  const sharedLink = await SharedLink.create(linkData);

  await logUserActivity({
    userId: req.user._id,
    action: 'SHARE',
    resourceType: 'file',
    resourceId: file._id,
    resourceName: file.originalName,
    ipAddress: req.ip,
    details: {
      linkId: sharedLink._id,
      hasExpiry: Boolean(expiryHours),
      hasPassword: Boolean(password),
      downloadLimit: downloadLimit || 'unlimited',
    },
  });

  const config = getConfig();
  const shareUrl = `${config.primaryClientUrl}/shared/${sharedLink.token}`;

  res.status(201).json({
    success: true,
    message: 'Share link created successfully',
    data: {
      id: sharedLink._id,
      shareUrl,
      token: sharedLink.token,
      expiryDate: sharedLink.expiryDate,
      hasPassword: Boolean(password),
      downloadLimit: sharedLink.downloadLimit,
    },
  });
});

// @desc    List active share links created by the owner for a file
// @route   GET /api/share/file/:fileId
// @access  Private
const getFileShareLinks = asyncHandler(async (req, res) => {
  const file = await File.findById(req.params.fileId).select('userId').lean();
  if (!file) {
    throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
  }

  if (file.userId.toString() !== req.user._id.toString()) {
    throw new AppError('Not authorized to view share links for this file', 403, 'FORBIDDEN');
  }

  const links = await SharedLink.find({
    fileId: file._id,
    createdBy: req.user._id,
    isRevoked: { $ne: true },
  })
    .select('_id token expiryDate downloadLimit downloadCount password createdAt')
    .sort({ createdAt: -1 })
    .lean();

  const config = getConfig();
  const formatted = links.map((link) => ({
    id: link._id,
    shareUrl: `${config.primaryClientUrl}/shared/${link.token}`,
    expiryDate: link.expiryDate,
    downloadLimit: link.downloadLimit,
    downloadCount: link.downloadCount,
    hasPassword: Boolean(link.password),
    createdAt: link.createdAt,
  }));

  res.status(200).json({
    success: true,
    data: { links: formatted },
  });
});

// @desc    Revoke a share link (owner only)
// @route   PATCH /api/share/:linkId/revoke (also DELETE /api/share/:linkId)
// @access  Private
const revokeShareLink = asyncHandler(async (req, res) => {
  const link = await SharedLink.findById(req.params.linkId).populate('fileId', 'originalName');

  if (!link) {
    throw new AppError('Shared link not found', 404, 'SHARE_NOT_FOUND');
  }

  if (link.createdBy.toString() !== req.user._id.toString()) {
    throw new AppError('Not authorized to revoke this shared link', 403, 'FORBIDDEN');
  }

  if (!link.isRevoked) {
    link.isRevoked = true;
    link.revokedAt = new Date();
    await link.save();

    await logUserActivity({
      userId: req.user._id,
      action: 'REVOKE_SHARE',
      resourceType: 'file',
      resourceId: link.fileId?._id || link.fileId,
      resourceName: link.fileId?.originalName || 'Shared file',
      ipAddress: req.ip,
      details: { linkId: link._id },
    });
  }

  res.status(200).json({
    success: true,
    message: 'Share link revoked successfully',
  });
});

// @desc    Get public metadata for a shared file link
// @route   GET /api/share/:token/info
// @access  Public
const getSharedFileInfo = asyncHandler(async (req, res) => {
  const sharedLink = await SharedLink.findOne({ token: req.params.token })
    .populate({ path: 'fileId', select: 'originalName size mimeType isDeleting' })
    .populate({ path: 'createdBy', select: 'status' });

  if (!sharedLink) {
    throw new AppError('Shared link not found or invalid', 404, 'SHARE_NOT_FOUND');
  }

  if (!sharedLink.fileId || sharedLink.fileId.isDeleting) {
    throw new AppError('The file associated with this link no longer exists', 404, 'FILE_NOT_FOUND');
  }

  if (!sharedLink.createdBy || sharedLink.createdBy.status !== 'active') {
    throw new AppError('This shared link is currently unavailable', 403, 'SHARE_OWNER_UNAVAILABLE');
  }

  const validity = sharedLink.isValid();
  if (!validity.valid) {
    throw new AppError(validity.reason, 410, 'SHARE_UNAVAILABLE');
  }

  res.status(200).json({
    success: true,
    data: {
      fileName: sharedLink.fileId.originalName,
      fileSize: sharedLink.fileId.size,
      mimeType: sharedLink.fileId.mimeType,
      hasPassword: Boolean(sharedLink.password),
      expiryDate: sharedLink.expiryDate,
      downloadsRemaining: sharedLink.downloadLimit !== null
        ? Math.max(0, sharedLink.downloadLimit - sharedLink.downloadCount)
        : null,
    },
  });
});

// @desc    Download a shared file (enforces password, owner status, expiry, and atomic download limit)
// @route   POST /api/share/:token/download
// @access  Public
const accessSharedFile = asyncHandler(async (req, res) => {
  const sharedLink = await SharedLink.findOne({ token: req.params.token })
    .populate('fileId')
    .populate({ path: 'createdBy', select: 'status' });

  if (!sharedLink) {
    throw new AppError('Shared link not found or invalid', 404, 'SHARE_NOT_FOUND');
  }

  if (!sharedLink.fileId || sharedLink.fileId.isDeleting) {
    throw new AppError('The file associated with this link no longer exists', 404, 'FILE_NOT_FOUND');
  }

  if (!sharedLink.createdBy || sharedLink.createdBy.status !== 'active') {
    throw new AppError('This shared link is currently unavailable', 403, 'SHARE_OWNER_UNAVAILABLE');
  }

  const validity = sharedLink.isValid();
  if (!validity.valid) {
    throw new AppError(validity.reason, 410, 'SHARE_UNAVAILABLE');
  }

  // Verify password before consuming download allowance
  if (sharedLink.password) {
    const password = req.body?.password;

    if (!password) {
      throw new AppError(
        'This shared file is password protected. Please enter the password.',
        401,
        'SHARE_PASSWORD_REQUIRED'
      );
    }

    const isMatch = await sharedLink.comparePassword(password);
    if (!isMatch) {
      throw new AppError('Incorrect password', 401, 'INVALID_SHARE_PASSWORD');
    }
  }

  const file = sharedLink.fileId;

  // Verify physical availability before consuming an atomic download slot
  let localFilePath = null;
  let remoteUrl = null;
  if (file.storageType === 'cloudinary') {
    remoteUrl = uploadService.getCloudinaryDownloadUrl(file);
    if (!remoteUrl) {
      throw new AppError('File no longer exists on server', 404, 'FILE_NOT_FOUND');
    }
  } else {
    localFilePath = uploadService.resolveLocalFilePath(file.filePath);
    try {
      await fs.promises.access(localFilePath, fs.constants.R_OK);
    } catch {
      throw new AppError('File no longer exists on server', 404, 'FILE_NOT_FOUND');
    }
  }

  // Atomically reserve 1 download attempt (prevents concurrent limit bypass)
  const updatedLink = await SharedLink.incrementDownloadIfValid(sharedLink._id);
  if (!updatedLink) {
    throw new AppError('Link has expired, been revoked, or download limit reached', 410, 'SHARE_UNAVAILABLE');
  }

  // Guarded single-shot rollback ONLY if transfer fails before response headers are sent
  let allowanceRolledBack = false;
  const rollbackDownloadOnce = async () => {
    if (!allowanceRolledBack && !res.headersSent) {
      allowanceRolledBack = true;
      await SharedLink.updateOne(
        { _id: updatedLink._id, downloadCount: { $gt: 0 } },
        { $inc: { downloadCount: -1 } }
      ).catch(() => {});
    }
  };

  const locked = await quotaService.acquireDownloadLock(file._id);
  if (!locked) {
    await rollbackDownloadOnce();
    throw new AppError('File is currently being deleted', 409, 'FILE_DELETING');
  }
  let releasePromise = null;
  const releaseLock = () => {
    if (!releasePromise) {
      releasePromise = quotaService.releaseDownloadLock(file._id);
    }
    return releasePromise;
  };
  res.on('finish', releaseLock);
  res.on('close', releaseLock);

  logger.activity('anonymous', 'DOWNLOAD', file.originalName, {
    via: 'shared-link',
    linkId: sharedLink._id,
  });

  if (remoteUrl) {
    try {
      await streamRemoteFile(remoteUrl, res, file.originalName, file.mimeType);
      await releaseLock();
      return;
    } catch (err) {
      await releaseLock();
      await rollbackDownloadOnce();
      throw err;
    }
  }

  setSafeDownloadHeaders(res, file.originalName, file.mimeType);
  const stat = await fs.promises.stat(localFilePath);
  res.setHeader('Content-Length', stat.size);

  await new Promise((resolve, reject) => {
    const readStream = fs.createReadStream(localFilePath);
    readStream.on('error', async (err) => {
      await releaseLock();
      if (res.headersSent) {
        res.destroy(err);
        resolve();
      } else {
        await rollbackDownloadOnce();
        reject(new AppError('Failed to read shared file', 500, 'LOCAL_READ_ERROR'));
      }
    });
    res.on('finish', () => {
      releaseLock().finally(resolve);
    });
    res.on('close', () => {
      readStream.destroy();
      releaseLock().finally(resolve);
    });
    readStream.pipe(res);
  });
});

module.exports = {
  createShareLink,
  getFileShareLinks,
  revokeShareLink,
  getSharedFileInfo,
  accessSharedFile,
};
