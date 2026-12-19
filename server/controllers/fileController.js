const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const File = require('../models/File');
const Folder = require('../models/Folder');
const SharedLink = require('../models/SharedLink');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const { isValidObjectId } = require('../middleware/validate');
const uploadService = require('../services/uploadService');
const quotaService = require('../services/quotaService');
const { streamRemoteFile } = require('../utils/streamRemoteFile');
const { logUserActivity } = require('../services/activityService');
const { escapeRegex } = require('../utils/escapeRegex');
const { sanitizeFileForResponse, setSafeDownloadHeaders } = require('../utils/fileSerializer');
const { getConfig } = require('../config/env');
const logger = require('../utils/logger');

const VALID_FILE_TYPES = new Set(['image', 'pdf', 'document']);
const VALID_SORT_OPTIONS = {
  name_asc: { originalName: 1, _id: -1 },
  name_desc: { originalName: -1, _id: -1 },
  date_asc: { createdAt: 1, _id: -1 },
  date_desc: { createdAt: -1, _id: -1 },
  size_asc: { size: 1, _id: -1 },
  size_desc: { size: -1, _id: -1 },
};

const verifyOwnedFolder = async (folderId, userId) => {
  if (!folderId) return null;
  if (typeof folderId !== 'string' || !isValidObjectId(folderId)) {
    throw new AppError('Invalid folder identifier', 400, 'INVALID_FOLDER_ID');
  }
  const folder = await Folder.findOne({ _id: folderId, userId }).select('_id').lean();
  if (!folder) {
    throw new AppError('Target folder not found', 404, 'FOLDER_NOT_FOUND');
  }
  return folder._id;
};

const generateUniqueCopyName = async (userId, folderId, baseOriginalName) => {
  const escaped = escapeRegex(baseOriginalName);
  const existingDocs = await File.find({
    userId,
    folderId,
    isDeleting: { $ne: true },
    originalName: { $regex: `^${escaped} \\((?:copy|\\d+)\\)$` },
  })
    .select('originalName')
    .lean();

  const existingNames = new Set(existingDocs.map((d) => d.originalName));
  const initialCopyName = `${baseOriginalName} (copy)`;
  if (!existingNames.has(initialCopyName)) {
    return initialCopyName;
  }

  let suffix = 2;
  while (existingNames.has(`${baseOriginalName} (${suffix})`)) {
    suffix++;
  }
  return `${baseOriginalName} (${suffix})`;
};

/**
 * Shared rollback helper for failed upload/copy operations.
 * Keeps cleanup errors observable via logger and marks un-deleted artifacts with
 * recovery states so startup/interrupted deletion recovery can finish cleanup.
 */
const cleanupFailedWrite = async ({
  userId,
  tempFilePath = null,
  createdDoc = null,
  storedFile = null,
  reservationId = null,
  committed = false,
  operation = 'write',
}) => {
  if (tempFilePath && !createdDoc) {
    try {
      await uploadService.removeTempFile(tempFilePath);
    } catch (tempErr) {
      logger.error(`Rollback temp cleanup failed during ${operation} for user ${userId}: ${tempErr.message}`);
    }
  }

  if (committed) {
    return;
  }

  let storageDeleted = !storedFile;
  if (storedFile) {
    try {
      await uploadService.deleteFile({
        filePath: storedFile.url,
        storageType: storedFile.storageType,
        publicId: storedFile.publicId,
        cloudinaryResourceType: storedFile.cloudinaryResourceType,
        cloudinaryDeliveryType: storedFile.cloudinaryDeliveryType,
      });
      storageDeleted = true;
    } catch (storageErr) {
      logger.error(`Rollback physical cleanup failed during ${operation} for user ${userId}: ${storageErr.message}`);
    }
  }

  if (createdDoc) {
    if (storageDeleted) {
      try {
        await File.findOneAndDelete({ _id: createdDoc._id, userId });
      } catch (metaErr) {
        logger.error(
          `Rollback metadata deletion failed for file ${createdDoc._id}; marking for recovery: ${metaErr.message}`
        );
        await File.updateOne(
          { _id: createdDoc._id, userId },
          { $set: { isDeleting: true, deletionStage: 'storage_deleted', deletingStartedAt: new Date(0) } }
        ).catch((markErr) => {
          logger.error(`Failed to mark file ${createdDoc._id} for metadata recovery: ${markErr.message}`);
        });
      }
    } else {
      // Preserve metadata pointer and mark stale 'claimed' so recovery retries physical + DB deletion
      await File.updateOne(
        { _id: createdDoc._id, userId },
        { $set: { isDeleting: true, deletionStage: 'claimed', deletingStartedAt: new Date(0) } }
      ).catch((markErr) => {
        logger.error(`Failed to mark orphan file ${createdDoc._id} for recovery: ${markErr.message}`);
      });
    }
  }

  if (reservationId) {
    try {
      await quotaService.releaseReservation(userId, reservationId);
    } catch (resErr) {
      logger.error(
        `Rollback reservation release failed for reservation ${reservationId} (user ${userId}): ${resErr.message}`
      );
    }
  }
};

// @desc    Upload a file
// @route   POST /api/files/upload
// @access  Private
const uploadFile = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new AppError('No file uploaded. Please select a file.', 400, 'NO_FILE');
  }

  const rawFolderId = req.body?.folderId;
  const normalizedFolderId =
    rawFolderId && rawFolderId !== 'null' && rawFolderId !== 'root' ? rawFolderId : null;

  let reservationId = null;
  let storedUpload = null;
  let createdFile = null;
  let committed = false;
  const config = getConfig();

  try {
    const validFolderId = await verifyOwnedFolder(normalizedFolderId, req.user._id);

    const reservation = await quotaService.reserveStorage(
      req.user._id,
      req.file.size,
      config.maxUserStorage
    );
    reservationId = reservation.reservationId;

    storedUpload = await uploadService.uploadToCloud(req.file.path);

    const file = await File.create({
      userId: req.user._id,
      fileName: req.file.filename,
      originalName: req.file.originalname,
      filePath: storedUpload.url,
      size: req.file.size,
      mimeType: req.file.mimetype,
      folderId: validFolderId,
      storageType: storedUpload.storageType,
      publicId: storedUpload.publicId || null,
      cloudinaryResourceType: storedUpload.cloudinaryResourceType || null,
      cloudinaryDeliveryType: storedUpload.cloudinaryDeliveryType || null,
      cloudinaryFormat: storedUpload.cloudinaryFormat || null,
      storageCommitted: false,
      reservationId,
    });
    createdFile = file;

    // Guard against concurrent folder deletion between initial check and File.create
    if (validFolderId) {
      const folderStillExists = await Folder.exists({ _id: validFolderId, userId: req.user._id });
      if (!folderStillExists) {
        await File.updateOne(
          { _id: file._id, folderId: validFolderId },
          { $set: { folderId: null } }
        );
        file.folderId = null;
      }
    }

    committed = await quotaService.commitReservation(
      req.user._id,
      reservationId,
      req.file.size,
      config.maxUserStorage,
      file._id
    );
    if (!committed) {
      throw new AppError(
        'Storage reservation expired or could not be committed. Please retry upload.',
        409,
        'RESERVATION_COMMIT_FAILED'
      );
    }
    file.storageCommitted = true;
    reservationId = null;

    await logUserActivity({
      userId: req.user._id,
      action: 'UPLOAD',
      resourceType: 'file',
      resourceId: file._id,
      resourceName: file.originalName,
      ipAddress: req.ip,
      details: { size: file.size, mimeType: file.mimeType },
    });

    res.status(201).json({
      success: true,
      message: 'File uploaded successfully',
      data: { file: sanitizeFileForResponse(file) },
    });
  } catch (err) {
    await cleanupFailedWrite({
      userId: req.user._id,
      tempFilePath: req.file?.path,
      createdDoc: createdFile,
      storedFile: storedUpload,
      reservationId,
      committed,
      operation: 'upload',
    });

    throw err;
  }
});

// @desc    Get all user files (with pagination, folder filter, search, type filter)
// @route   GET /api/files
// @access  Private
const getFiles = asyncHandler(async (req, res) => {
  const { folderId, search, type, sort } = req.query;

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const query = {
    userId: req.user._id,
    isDeleting: { $ne: true },
    storageCommitted: { $ne: false },
  };

  if (folderId === 'root' || folderId === 'null') {
    query.folderId = null;
  } else if (folderId !== undefined && folderId !== '') {
    if (typeof folderId !== 'string' || !isValidObjectId(folderId)) {
      throw new AppError('Invalid folder identifier', 400, 'INVALID_FOLDER_ID');
    }
    query.folderId = folderId;
  }

  if (search !== undefined && search !== '') {
    if (typeof search !== 'string' || search.length > 100) {
      throw new AppError('Search query must be a string up to 100 characters', 400, 'INVALID_SEARCH');
    }
    query.originalName = { $regex: escapeRegex(search.trim()), $options: 'i' };
  }

  if (type !== undefined && type !== '') {
    if (typeof type !== 'string' || !VALID_FILE_TYPES.has(type)) {
      throw new AppError('Invalid file type filter', 400, 'INVALID_TYPE_FILTER');
    }
    switch (type) {
      case 'image':
        query.mimeType = { $regex: '^image/' };
        break;
      case 'pdf':
        query.mimeType = 'application/pdf';
        break;
      case 'document':
        query.mimeType = {
          $in: [
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'text/plain',
          ],
        };
        break;
      default:
        break;
    }
  }

  const sortOptions =
    typeof sort === 'string' && VALID_SORT_OPTIONS[sort]
      ? VALID_SORT_OPTIONS[sort]
      : { createdAt: -1, _id: -1 };

  const [total, files] = await Promise.all([
    File.countDocuments(query),
    File.find(query)
      .select('_id userId originalName size mimeType folderId createdAt updatedAt')
      .sort(sortOptions)
      .skip(skip)
      .limit(limit)
      .populate('folderId', 'name')
      .lean(),
  ]);

  const totalPages = Math.ceil(total / limit);

  res.status(200).json({
    success: true,
    count: files.length,
    data: {
      files,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    },
  });
});

// @desc    Delete a file (atomically claimed to prevent concurrent delete/download races)
// @route   DELETE /api/files/:id
// @access  Private
const deleteFile = asyncHandler(async (req, res) => {
  const { claimed, reason } = await quotaService.claimFileForDeletion(req.params.id, req.user._id);

  if (!claimed) {
    if (reason === 'NOT_FOUND') {
      throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
    }
    if (reason === 'FORBIDDEN') {
      throw new AppError('Not authorized to delete this file', 403, 'FORBIDDEN');
    }
    if (reason === 'DELETING') {
      throw new AppError('File deletion is already in progress.', 409, 'FILE_DELETING');
    }
    throw new AppError(
      'File is currently being downloaded and cannot be deleted. Please try again later.',
      409,
      'FILE_LOCKED'
    );
  }

  if (claimed.deletionStage !== 'storage_deleted') {
    try {
      await uploadService.deleteFile(claimed);
      await quotaService.markDeletionStorageDeleted(claimed._id);
    } catch (err) {
      await quotaService.releaseDeletionClaim(claimed._id);
      throw err;
    }
  }

  await quotaService.finalizeClaimedDeletion(claimed);

  await logUserActivity({
    userId: req.user._id,
    action: 'DELETE',
    resourceType: 'file',
    resourceId: claimed._id,
    resourceName: claimed.originalName,
    ipAddress: req.ip,
  });

  res.status(200).json({
    success: true,
    message: 'File deleted successfully',
  });
});

// @desc    Rename a file
// @route   PUT /api/files/:id/rename
// @access  Private
const renameFile = asyncHandler(async (req, res) => {
  const { newName } = req.body;
  const file = await File.findById(req.params.id);

  if (!file || file.isDeleting || file.storageCommitted === false) {
    throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
  }

  if (file.userId.toString() !== req.user._id.toString()) {
    throw new AppError('Not authorized to rename this file', 403, 'FORBIDDEN');
  }

  const oldName = file.originalName;
  const updated = await File.findOneAndUpdate(
    { _id: file._id, userId: req.user._id, isDeleting: { $ne: true } },
    { $set: { originalName: newName } },
    { new: true }
  );

  if (!updated) {
    throw new AppError('File is no longer available', 409, 'FILE_DELETING');
  }

  await logUserActivity({
    userId: req.user._id,
    action: 'RENAME',
    resourceType: 'file',
    resourceId: updated._id,
    resourceName: newName,
    ipAddress: req.ip,
    details: { oldName, newName },
  });

  res.status(200).json({
    success: true,
    message: 'File renamed successfully',
    data: { file: sanitizeFileForResponse(updated) },
  });
});

// @desc    Download a file
// @route   GET /api/files/download/:id
// @access  Private
const downloadFile = asyncHandler(async (req, res) => {
  const file = await File.findById(req.params.id);

  if (!file || file.isDeleting || file.storageCommitted === false) {
    throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
  }

  if (file.userId.toString() !== req.user._id.toString()) {
    throw new AppError('Not authorized to download this file', 403, 'FORBIDDEN');
  }

  let localFilePath = null;
  let remoteUrl = null;

  if (file.storageType === 'cloudinary') {
    remoteUrl = uploadService.getCloudinaryDownloadUrl(file);
    if (!remoteUrl) {
      throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
    }
  } else {
    localFilePath = uploadService.resolveLocalFilePath(file.filePath);
    try {
      await fs.promises.access(localFilePath, fs.constants.R_OK);
    } catch {
      throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
    }
  }

  const locked = await quotaService.acquireDownloadLock(file._id);
  if (!locked) {
    throw new AppError('File is currently being deleted and cannot be downloaded', 409, 'FILE_DELETING');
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

  await logUserActivity({
    userId: req.user._id,
    action: 'DOWNLOAD',
    resourceType: 'file',
    resourceId: file._id,
    resourceName: file.originalName,
    ipAddress: req.ip,
  });

  if (remoteUrl) {
    try {
      await streamRemoteFile(remoteUrl, res, file.originalName, file.mimeType);
      await releaseLock();
      return;
    } catch (err) {
      await releaseLock();
      throw err;
    }
  }

  setSafeDownloadHeaders(res, file.originalName, file.mimeType);
  const stat = await fs.promises.stat(localFilePath);
  res.setHeader('Content-Length', stat.size);

  await new Promise((resolve, reject) => {
    const readStream = fs.createReadStream(localFilePath);
    readStream.on('error', (err) => {
      releaseLock().finally(() => {
        if (res.headersSent) {
          res.destroy(err);
          resolve();
        } else {
          reject(new AppError('Failed to read file from storage', 500, 'LOCAL_READ_ERROR'));
        }
      });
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

// @desc    Move a file to a different folder
// @route   PUT /api/files/:id/move
// @access  Private
const moveFile = asyncHandler(async (req, res) => {
  const { folderId } = req.body;
  const file = await File.findById(req.params.id);

  if (!file || file.isDeleting || file.storageCommitted === false) {
    throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
  }

  if (file.userId.toString() !== req.user._id.toString()) {
    throw new AppError('Not authorized to move this file', 403, 'FORBIDDEN');
  }

  const validTargetFolderId = folderId ? await verifyOwnedFolder(folderId, req.user._id) : null;
  const oldFolderId = file.folderId;

  const updated = await File.findOneAndUpdate(
    { _id: file._id, userId: req.user._id, isDeleting: { $ne: true } },
    { $set: { folderId: validTargetFolderId } },
    { new: true }
  );

  if (!updated) {
    throw new AppError('File is no longer available', 409, 'FILE_DELETING');
  }

  // Guard against concurrent folder deletion during moveFile
  if (validTargetFolderId) {
    const folderStillExists = await Folder.exists({ _id: validTargetFolderId, userId: req.user._id });
    if (!folderStillExists) {
      let fallbackFolderId = null;
      if (oldFolderId) {
        const oldStillExists = await Folder.exists({ _id: oldFolderId, userId: req.user._id });
        fallbackFolderId = oldStillExists ? oldFolderId : null;
      }
      await File.updateOne(
        { _id: updated._id, folderId: validTargetFolderId },
        { $set: { folderId: fallbackFolderId } }
      );
      throw new AppError('Target folder not found', 404, 'FOLDER_NOT_FOUND');
    }
  }

  await logUserActivity({
    userId: req.user._id,
    action: 'MOVE',
    resourceType: 'file',
    resourceId: updated._id,
    resourceName: updated.originalName,
    ipAddress: req.ip,
    details: { fromFolderId: oldFolderId, toFolderId: updated.folderId },
  });

  res.status(200).json({
    success: true,
    message: 'File moved successfully',
    data: { file: sanitizeFileForResponse(updated) },
  });
});

// @desc    Copy a file (physical duplication + new DB record)
// @route   POST /api/files/:id/copy
// @access  Private
const copyFile = asyncHandler(async (req, res) => {
  const { folderId } = req.body;
  const sourceFile = await File.findById(req.params.id);

  if (!sourceFile || sourceFile.isDeleting || sourceFile.storageCommitted === false) {
    throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
  }

  if (sourceFile.userId.toString() !== req.user._id.toString()) {
    throw new AppError('Not authorized to copy this file', 403, 'FORBIDDEN');
  }

  const requestedFolderId = folderId !== undefined ? (folderId || null) : sourceFile.folderId;
  const targetFolderId = requestedFolderId
    ? await verifyOwnedFolder(String(requestedFolderId), req.user._id)
    : null;

  const config = getConfig();
  let reservationId = null;
  let copiedStorage = null;
  let copiedDoc = null;
  let committed = false;

  try {
    const reservation = await quotaService.reserveStorage(
      req.user._id,
      sourceFile.size,
      config.maxUserStorage
    );
    reservationId = reservation.reservationId;

    const copyName = await generateUniqueCopyName(req.user._id, targetFolderId, sourceFile.originalName);
    const newFileName = uuidv4() + path.extname(sourceFile.originalName);

    copiedStorage = await uploadService.copyStoredFile(sourceFile, newFileName);

    const copiedFile = await File.create({
      userId: req.user._id,
      fileName: newFileName,
      originalName: copyName,
      filePath: copiedStorage.url,
      size: sourceFile.size,
      mimeType: sourceFile.mimeType,
      folderId: targetFolderId,
      storageType: copiedStorage.storageType,
      publicId: copiedStorage.publicId || null,
      cloudinaryResourceType: copiedStorage.cloudinaryResourceType || null,
      cloudinaryDeliveryType: copiedStorage.cloudinaryDeliveryType || null,
      cloudinaryFormat: copiedStorage.cloudinaryFormat || null,
      storageCommitted: false,
      reservationId,
    });
    copiedDoc = copiedFile;

    if (targetFolderId) {
      const folderStillExists = await Folder.exists({ _id: targetFolderId, userId: req.user._id });
      if (!folderStillExists) {
        await File.updateOne(
          { _id: copiedFile._id, folderId: targetFolderId },
          { $set: { folderId: null } }
        );
        copiedFile.folderId = null;
      }
    }

    committed = await quotaService.commitReservation(
      req.user._id,
      reservationId,
      sourceFile.size,
      config.maxUserStorage,
      copiedFile._id
    );
    if (!committed) {
      throw new AppError(
        'Storage reservation expired or could not be committed. Please retry copy.',
        409,
        'RESERVATION_COMMIT_FAILED'
      );
    }
    copiedFile.storageCommitted = true;
    reservationId = null;

    await logUserActivity({
      userId: req.user._id,
      action: 'COPY',
      resourceType: 'file',
      resourceId: copiedFile._id,
      resourceName: copiedFile.originalName,
      ipAddress: req.ip,
      details: { sourceFileId: sourceFile._id, sourceName: sourceFile.originalName },
    });

    res.status(201).json({
      success: true,
      message: 'File copied successfully',
      data: { file: sanitizeFileForResponse(copiedFile) },
    });
  } catch (err) {
    await cleanupFailedWrite({
      userId: req.user._id,
      createdDoc: copiedDoc,
      storedFile: copiedStorage,
      reservationId,
      committed,
      operation: 'copy',
    });

    throw err;
  }
});

module.exports = { uploadFile, getFiles, deleteFile, renameFile, downloadFile, moveFile, copyFile };
