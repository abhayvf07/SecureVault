const User = require('../models/User');
const File = require('../models/File');
const RefreshToken = require('../models/RefreshToken');
const { logUserActivity } = require('../services/activityService');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const { escapeRegex } = require('../utils/escapeRegex');

// Serialize in-process admin role/status mutations so concurrent demote/suspend
// requests cannot race past last-active-admin protection. Also paired with a
// post-update invariant check & rollback as a multi-process safety net.
let adminMutationTail = Promise.resolve();
const withAdminMutationLock = (fn) => {
  const run = adminMutationTail.then(fn, fn);
  adminMutationTail = run.catch(() => {});
  return run;
};

// @desc    Get all users (paginated, searchable)
// @route   GET /api/admin/users
// @access  Admin
const getAllUsers = asyncHandler(async (req, res) => {
  const rawSearch = req.query.search;
  if (rawSearch !== undefined && typeof rawSearch !== 'string') {
    throw new AppError('Invalid search parameter', 400, 'INVALID_SEARCH');
  }
  const search = typeof rawSearch === 'string' ? rawSearch.trim() : '';
  if (search.length > 100) {
    throw new AppError('Search query cannot exceed 100 characters', 400, 'INVALID_SEARCH');
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const query = search
    ? {
        $or: [
          { name: { $regex: escapeRegex(search), $options: 'i' } },
          { email: { $regex: escapeRegex(search), $options: 'i' } },
        ],
      }
    : {};

  const [users, total] = await Promise.all([
    User.find(query)
      .select('_id name email role status createdAt updatedAt')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(query),
  ]);

  if (users.length > 0) {
    const userIds = users.map((u) => u._id);
    const fileStats = await File.aggregate([
      { $match: { userId: { $in: userIds }, isDeleting: { $ne: true } } },
      {
        $group: {
          _id: '$userId',
          fileCount: { $sum: 1 },
          storageUsed: { $sum: '$size' },
        },
      },
    ]);

    const statsMap = {};
    fileStats.forEach((s) => { statsMap[s._id.toString()] = s; });

    users.forEach((user) => {
      const stats = statsMap[user._id.toString()];
      user.fileCount = stats?.fileCount || 0;
      user.storageUsed = stats?.storageUsed || 0;
    });
  }

  res.status(200).json({
    success: true,
    data: {
      users,
      total,
      page,
      pages: Math.ceil(total / limit),
    },
  });
});

// @desc    Update user account status (suspend / activate / disable)
// @route   PATCH /api/admin/users/:id/status
// @access  Admin
const updateUserStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;

  if (req.params.id === req.user._id.toString()) {
    throw new AppError("You can't change your own account status", 400, 'SELF_TARGET_BLOCKED');
  }

  const user = await withAdminMutationLock(async () => {
    const target = await User.findById(req.params.id).select('_id role status email');
    if (!target) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    const removesActiveAdmin = status !== 'active' && target.role === 'admin' && target.status === 'active';
    if (removesActiveAdmin) {
      const otherActiveAdmins = await User.countDocuments({
        role: 'admin',
        status: 'active',
        _id: { $ne: target._id },
      });
      if (otherActiveAdmins === 0) {
        throw new AppError('Cannot suspend or disable the last active admin', 400, 'LAST_ADMIN_PROTECTION');
      }
    }

    const updateOps = { $set: { status } };
    if (status !== 'active') {
      updateOps.$inc = { tokenVersion: 1 };
    }

    const updated = await User.findOneAndUpdate(
      { _id: target._id, role: target.role, status: target.status },
      updateOps,
      { new: true }
    ).select('_id name email role status createdAt updatedAt');

    if (!updated) {
      throw new AppError('Concurrent user state modification detected. Please retry.', 409, 'ADMIN_CONFLICT');
    }

    // Post-update invariant check across processes
    if (removesActiveAdmin) {
      const remainingActiveAdmins = await User.countDocuments({ role: 'admin', status: 'active' });
      if (remainingActiveAdmins === 0) {
        await User.updateOne({ _id: target._id }, { $set: { status: target.status } });
        throw new AppError('Cannot suspend or disable the last active admin', 400, 'LAST_ADMIN_PROTECTION');
      }
    }

    return updated;
  });

  if (status !== 'active') {
    await RefreshToken.updateMany(
      { userId: user._id },
      { $set: { revoked: true, used: true } }
    );
  }

  await logUserActivity({
    userId: req.user._id,
    action: status === 'active' ? 'ACTIVATE_USER' : 'SUSPEND_USER',
    resourceType: 'user',
    resourceId: user._id,
    resourceName: user.email,
    details: { newStatus: status },
    ipAddress: req.ip,
  });

  res.status(200).json({
    success: true,
    message: `User ${status}`,
    data: { user },
  });
});

// @desc    Update user role (promote / demote)
// @route   PATCH /api/admin/users/:id/role
// @access  Admin
const updateUserRole = asyncHandler(async (req, res) => {
  const { role } = req.body;

  if (req.params.id === req.user._id.toString()) {
    throw new AppError("You can't change your own role", 400, 'SELF_TARGET_BLOCKED');
  }

  const user = await withAdminMutationLock(async () => {
    const target = await User.findById(req.params.id).select('_id role status email');
    if (!target) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    const removesActiveAdmin = role === 'user' && target.role === 'admin' && target.status === 'active';
    if (role === 'user' && target.role === 'admin') {
      const otherActiveAdmins = await User.countDocuments({
        role: 'admin',
        status: 'active',
        _id: { $ne: target._id },
      });
      if (otherActiveAdmins === 0) {
        throw new AppError('Cannot demote the last active admin', 400, 'LAST_ADMIN_PROTECTION');
      }
    }

    const updated = await User.findOneAndUpdate(
      { _id: target._id, role: target.role, status: target.status },
      { $set: { role } },
      { new: true }
    ).select('_id name email role status createdAt updatedAt');

    if (!updated) {
      throw new AppError('Concurrent user role modification detected. Please retry.', 409, 'ADMIN_CONFLICT');
    }

    if (removesActiveAdmin) {
      const remainingActiveAdmins = await User.countDocuments({ role: 'admin', status: 'active' });
      if (remainingActiveAdmins === 0) {
        await User.updateOne({ _id: target._id }, { $set: { role: target.role } });
        throw new AppError('Cannot demote the last active admin', 400, 'LAST_ADMIN_PROTECTION');
      }
    }

    return updated;
  });

  await logUserActivity({
    userId: req.user._id,
    action: role === 'admin' ? 'PROMOTE_ADMIN' : 'DEMOTE_ADMIN',
    resourceType: 'user',
    resourceId: user._id,
    resourceName: user.email,
    ipAddress: req.ip,
  });

  res.status(200).json({
    success: true,
    message: `User role set to ${role}`,
    data: { user },
  });
});

// @desc    Get platform-wide stats for admin dashboard
// @route   GET /api/admin/stats
// @access  Admin
const getAdminStats = asyncHandler(async (req, res) => {
  const [totalUsers, totalFiles, totalStorage, statusCounts, roleCounts] = await Promise.all([
    User.countDocuments(),
    File.countDocuments({ isDeleting: { $ne: true } }),
    File.aggregate([
      { $match: { isDeleting: { $ne: true } } },
      { $group: { _id: null, total: { $sum: '$size' } } },
    ]),
    User.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
  ]);

  const statusMap = {};
  statusCounts.forEach((s) => { statusMap[s._id] = s.count; });

  const roleMap = {};
  roleCounts.forEach((r) => { roleMap[r._id] = r.count; });

  res.status(200).json({
    success: true,
    data: {
      totalUsers,
      totalFiles,
      totalStorage: totalStorage[0]?.total || 0,
      usersByStatus: statusMap,
      usersByRole: roleMap,
    },
  });
});

module.exports = {
  getAllUsers,
  updateUserStatus,
  updateUserRole,
  getAdminStats,
};
