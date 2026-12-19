const mongoose = require('mongoose');
const Folder = require('../models/Folder');
const File = require('../models/File');
const { logUserActivity } = require('../services/activityService');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

/**
 * Execute an operation inside a MongoDB transaction when running on a replica set,
 * falling back cleanly on standalone MongoDB instances (e.g., local dev).
 */
const runWithOptionalTransaction = async (fn) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    const isStandaloneError =
      err.code === 20 ||
      err.codeName === 'IllegalOperation' ||
      /Transaction numbers are only allowed on a replica set/i.test(err.message);

    if (isStandaloneError) {
      return await fn(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

// @desc    Create a new folder
// @route   POST /api/folders
// @access  Private
const createFolder = asyncHandler(async (req, res) => {
  const { name } = req.body;
  const trimmedName = name.trim();

  const existing = await Folder.findOne({
    userId: req.user._id,
    name: trimmedName,
  }).lean();

  if (existing) {
    throw new AppError('A folder with this name already exists', 409, 'FOLDER_EXISTS');
  }

  const folder = await Folder.create({
    name: trimmedName,
    userId: req.user._id,
  });

  await logUserActivity({
    userId: req.user._id,
    action: 'CREATE_FOLDER',
    resourceType: 'folder',
    resourceId: folder._id,
    resourceName: folder.name,
    ipAddress: req.ip,
  });

  res.status(201).json({
    success: true,
    message: 'Folder created successfully',
    data: { folder },
  });
});

// @desc    Get all folders for the user (single aggregation pipeline, no N+1)
// @route   GET /api/folders
// @access  Private
const getFolders = asyncHandler(async (req, res) => {
  const userId = new mongoose.Types.ObjectId(req.user._id);

  const foldersWithCount = await Folder.aggregate([
    { $match: { userId } },
    {
      $lookup: {
        from: 'files',
        let: { folderId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$folderId', '$$folderId'] },
                  { $eq: ['$userId', userId] },
                  { $ne: ['$isDeleting', true] },
                ],
              },
            },
          },
          { $count: 'count' },
        ],
        as: 'fileStats',
      },
    },
    {
      $addFields: {
        fileCount: { $ifNull: [{ $arrayElemAt: ['$fileStats.count', 0] }, 0] },
      },
    },
    { $project: { fileStats: 0 } },
    { $sort: { createdAt: -1 } },
  ]);

  res.status(200).json({
    success: true,
    count: foldersWithCount.length,
    data: { folders: foldersWithCount },
  });
});

// @desc    Delete a folder (and move its files to root)
// @route   DELETE /api/folders/:id
// @access  Private
const deleteFolder = asyncHandler(async (req, res) => {
  const existing = await Folder.findById(req.params.id).select('_id userId name').lean();

  if (!existing) {
    throw new AppError('Folder not found', 404, 'FOLDER_NOT_FOUND');
  }

  if (existing.userId.toString() !== req.user._id.toString()) {
    throw new AppError('Not authorized to delete this folder', 403, 'FORBIDDEN');
  }

  const deletedFolder = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const folder = await Folder.findOneAndDelete(
      { _id: existing._id, userId: req.user._id },
      opts
    );

    if (!folder) {
      throw new AppError('Folder not found', 404, 'FOLDER_NOT_FOUND');
    }

    await File.updateMany(
      { folderId: folder._id, userId: req.user._id },
      { $set: { folderId: null } },
      opts
    );

    return folder;
  });

  await logUserActivity({
    userId: req.user._id,
    action: 'DELETE_FOLDER',
    resourceType: 'folder',
    resourceId: deletedFolder._id,
    resourceName: deletedFolder.name,
    ipAddress: req.ip,
  });

  res.status(200).json({
    success: true,
    message: 'Folder deleted. Files moved to root.',
  });
});

module.exports = { createFolder, getFolders, deleteFolder };
