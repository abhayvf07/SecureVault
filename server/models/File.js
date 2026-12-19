const mongoose = require("mongoose");

/**
 * File Model
 * Stores metadata for uploaded files. Actual files live on disk in /uploads.
 * Each file belongs to a user and optionally to a folder.
 */
const fileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    fileName: {
      type: String,
      required: true,
      unique: true, // UUID-generated, guaranteed unique
    },
    originalName: {
      type: String,
      required: true,
    },
    filePath: {
      type: String,
      required: true,
    },
    size: {
      type: Number,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    folderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Folder",
      default: null, // null = root level (no folder)
    },
    storageType: {
      type: String,
      enum: ["local", "cloudinary"],
      default: "local",
    },
    publicId: {
      type: String,
      default: null,
    },
    cloudinaryResourceType: {
      type: String,
      enum: ["image", "raw", "video", null],
      default: null,
    },
    cloudinaryDeliveryType: {
      type: String,
      enum: ["upload", "private", "authenticated", null],
      default: null,
    },
    cloudinaryFormat: {
      type: String,
      default: null,
    },
    isDownloading: {
      type: Boolean,
      default: false,
    },
    activeDownloads: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastDownloadStartedAt: {
      type: Date,
      default: null,
    },
    isDeleting: {
      type: Boolean,
      default: false,
    },
    deletionStage: {
      type: String,
      enum: ["claimed", "storage_deleted", null],
      default: null,
    },
    deletingStartedAt: {
      type: Date,
      default: null,
    },
    storageCommitted: {
      type: Boolean,
      default: true,
    },
    reservationId: {
      type: String,
      default: null,
    },
    // Reserved fields for legacy schema compatibility (encryption-at-rest is not active)
    encryptionIV: {
      type: String,
      default: null,
    },
    encryptionAuthTag: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

// Compound index for user's all-files listing sorted by newest and analytics aggregation
fileSchema.index({ userId: 1, createdAt: -1 });

// Compound index for efficient folder-filtered file queries sorted by newest
fileSchema.index({ userId: 1, folderId: 1, createdAt: -1 });

// Standalone index on folderId — needed for the $lookup aggregation in getFolders.
fileSchema.index({ folderId: 1 });

module.exports = mongoose.model("File", fileSchema);
