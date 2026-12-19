const mongoose = require('mongoose');

/**
 * ActivityLog Model
 * Tracks user actions for auditing and monitoring.
 * Records who did what, when, and to which resource.
 *
 * Action types: UPLOAD, DOWNLOAD, DELETE, RENAME, SHARE, LOGIN, REGISTER
 */
const activityLogSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    action: {
      type: String,
      required: true,
      enum: [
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
      ],
    },
    resourceType: {
      type: String,
      enum: ['file', 'folder', 'user'],
      default: 'file',
    },
    resourceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    resourceName: {
      type: String,
      default: null,
    },
    details: {
      type: mongoose.Schema.Types.Mixed, // Flexible JSON for extra info
      default: {},
    },
    ipAddress: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for querying recent activity and action-filtered timelines/trends
activityLogSchema.index({ userId: 1, createdAt: -1 });
activityLogSchema.index({ userId: 1, action: 1, createdAt: -1 });

module.exports = mongoose.model('ActivityLog', activityLogSchema);
