const mongoose = require('mongoose');
const ActivityLog = require('../models/ActivityLog');
const File = require('../models/File');
const { asyncHandler, AppError } = require('../middleware/errorHandler');
const { getConfig } = require('../config/env');

const VALID_ACTIONS = new Set([
  'UPLOAD',
  'DOWNLOAD',
  'DELETE',
  'RENAME',
  'MOVE',
  'COPY',
  'SHARE',
  'REVOKE_SHARE',
  'LOGIN',
  'REGISTER',
  'CREATE_FOLDER',
  'DELETE_FOLDER',
  'SUSPEND_USER',
  'ACTIVATE_USER',
  'PROMOTE_ADMIN',
  'DEMOTE_ADMIN',
  'CHANGE_PASSWORD',
]);

// @desc    Get paginated activity logs for the authenticated user
// @route   GET /api/activity?page=1&limit=20&action=UPLOAD
// @access  Private
const getActivityLogs = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const query = { userId: req.user._id };

  if (req.query.action !== undefined && req.query.action !== '') {
    if (typeof req.query.action !== 'string') {
      throw new AppError('Invalid action filter', 400, 'INVALID_ACTION_FILTER');
    }
    const normalizedAction = req.query.action.trim().toUpperCase();
    if (!VALID_ACTIONS.has(normalizedAction)) {
      throw new AppError('Unsupported activity action filter', 400, 'INVALID_ACTION_FILTER');
    }
    query.action = normalizedAction;
  }

  const [total, logs] = await Promise.all([
    ActivityLog.countDocuments(query),
    ActivityLog.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const totalPages = Math.ceil(total / limit);

  res.status(200).json({
    success: true,
    count: logs.length,
    data: {
      logs,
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

// @desc    Get storage analytics for the authenticated user
// @route   GET /api/activity/analytics
// @access  Private
const getAnalytics = asyncHandler(async (req, res) => {
  const userId = new mongoose.Types.ObjectId(req.user._id);
  const config = getConfig();

  const [
    storageStats,
    filesByType,
    recentActivity,
    uploadTrend,
  ] = await Promise.all([
    File.aggregate([
      { $match: { userId, isDeleting: { $ne: true } } },
      {
        $group: {
          _id: null,
          totalSize: { $sum: '$size' },
          totalFiles: { $sum: 1 },
        },
      },
    ]),

    File.aggregate([
      { $match: { userId, isDeleting: { $ne: true } } },
      {
        $addFields: {
          category: {
            $switch: {
              branches: [
                { case: { $regexMatch: { input: '$mimeType', regex: '^image/' } }, then: 'Images' },
                { case: { $eq: ['$mimeType', 'application/pdf'] }, then: 'PDFs' },
                {
                  case: {
                    $in: [
                      '$mimeType',
                      [
                        'application/msword',
                        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                        'text/plain',
                      ],
                    ],
                  },
                  then: 'Documents',
                },
              ],
              default: 'Other',
            },
          },
        },
      },
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
          size: { $sum: '$size' },
        },
      },
      { $sort: { count: -1 } },
    ]),

    ActivityLog.find({ userId })
      .sort({ createdAt: -1, _id: -1 })
      .limit(5)
      .lean(),

    ActivityLog.aggregate([
      {
        $match: {
          userId,
          action: 'UPLOAD',
          createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const stats = storageStats[0] || { totalSize: 0, totalFiles: 0 };

  res.status(200).json({
    success: true,
    data: {
      storage: {
        totalSize: stats.totalSize,
        totalFiles: stats.totalFiles,
        quota: config.maxUserStorage,
      },
      filesByType,
      recentActivity,
      uploadTrend,
    },
  });
});

module.exports = { getActivityLogs, getAnalytics };
