const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const File = require('../models/File');
const SharedLink = require('../models/SharedLink');
const uploadService = require('./uploadService');
const { AppError } = require('../middleware/errorHandler');
const logger = require('../utils/logger');

const STALE_LOCK_MS = 10 * 60 * 1000; // 10 minutes
const RESERVATION_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_COMMITTED_OPS_RETAINED = 200;
const MAX_RECONCILE_ATTEMPTS = 5;

// Serialize per-user reconciliation in-process; storageVersion provides cross-process optimistic locking
const userStorageLocks = new Map();
const withUserStorageLock = (userId, fn) => {
  const key = String(userId);
  const prev = userStorageLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tracked = next.catch(() => {}).finally(() => {
    if (userStorageLocks.get(key) === tracked) {
      userStorageLocks.delete(key);
    }
  });
  userStorageLocks.set(key, tracked);
  return next;
};

const versionFilter = (expectedVersion) => {
  if (expectedVersion === 0) {
    return {
      $or: [
        { storageVersion: 0 },
        { storageVersion: { $exists: false } },
        { storageVersion: null },
      ],
    };
  }
  return { storageVersion: expectedVersion };
};

/**
 * Sum only files whose storage has been committed (or legacy records without storageCommitted).
 * Pending files still in-flight before commitReservation are excluded unless their reservationId
 * is already present in User.committedOps, preventing both double-counting and transient under-counting.
 */
const getUserActualUsageBytes = async (userId, committedOpIds = []) => {
  const objectId = new mongoose.Types.ObjectId(userId);
  const committedIds = committedOpIds.filter(Boolean);

  const matchStage =
    committedIds.length > 0
      ? {
          userId: objectId,
          $or: [
            { storageCommitted: { $ne: false } },
            { storageCommitted: false, reservationId: { $in: committedIds } },
          ],
        }
      : {
          userId: objectId,
          storageCommitted: { $ne: false },
        };

  const agg = await File.aggregate([
    { $match: matchStage },
    { $group: { _id: null, totalSize: { $sum: '$size' } } },
  ]);
  return agg[0]?.totalSize || 0;
};

const pruneExpiredReservations = async (userId) => {
  const now = new Date();
  await User.updateOne(
    { _id: userId, 'storageReservations.expiresAt': { $lte: now } },
    { $pull: { storageReservations: { expiresAt: { $lte: now } } } }
  );
};

const markFileStorageCommitted = async (fileId, reservationId) => {
  if (!fileId) return;
  await File.updateOne(
    { _id: fileId, reservationId, storageCommitted: false },
    { $set: { storageCommitted: true } }
  ).catch((err) => {
    logger.warn(`Failed to mark file ${fileId} storageCommitted=true: ${err.message}`);
  });
};

/**
 * Concurrency-safe reconciliation of a user's recorded storageUsed against committed File documents.
 * Uses optimistic concurrency control (storageVersion) + retry so concurrent commits/deletes
 * are never overwritten by a stale aggregation snapshot, and clears pending release markers for
 * already-deleted files so their bytes cannot be subtracted a second time.
 */
const reconcileUserStorage = async (userId) => {
  return withUserStorageLock(userId, async () => {
    for (let attempt = 0; attempt < MAX_RECONCILE_ATTEMPTS; attempt++) {
      await pruneExpiredReservations(userId);

      const snapshot = await User.findById(userId)
        .select('storageVersion committedOps pendingStorageReleases')
        .lean();
      if (!snapshot) {
        throw new AppError('User not found', 404, 'USER_NOT_FOUND');
      }

      const expectedVersion = snapshot.storageVersion ?? 0;
      const committedIds = (snapshot.committedOps || []).map((op) => op.id).filter(Boolean);
      const actualBytes = await getUserActualUsageBytes(userId, committedIds);

      // Heal any File whose commit already landed in committedOps before File.storageCommitted flipped
      if (committedIds.length > 0) {
        await File.updateMany(
          { userId, storageCommitted: false, reservationId: { $in: committedIds } },
          { $set: { storageCommitted: true } }
        ).catch((err) => {
          logger.warn(`Failed to heal storageCommitted flag for user ${userId}: ${err.message}`);
        });
      }

      // Any pendingStorageReleases whose File document no longer exists are already excluded from actualBytes
      let obsoletePendingFileIds = [];
      const pendingReleases = snapshot.pendingStorageReleases || [];
      if (pendingReleases.length > 0) {
        const candidateIds = pendingReleases
          .map((p) => p.fileId)
          .filter((id) => mongoose.Types.ObjectId.isValid(id));
        const existingDocs = candidateIds.length > 0
          ? await File.find({ _id: { $in: candidateIds } }).select('_id').lean()
          : [];
        const existingSet = new Set(existingDocs.map((d) => String(d._id)));
        obsoletePendingFileIds = pendingReleases
          .map((p) => p.fileId)
          .filter((id) => !existingSet.has(String(id)));
      }

      const updateOps = {
        $set: { storageUsed: actualBytes, storageInitialized: true },
        $inc: { storageVersion: 1 },
      };
      if (obsoletePendingFileIds.length > 0) {
        updateOps.$pull = {
          pendingStorageReleases: { fileId: { $in: obsoletePendingFileIds } },
        };
      }

      const updated = await User.findOneAndUpdate(
        { _id: userId, ...versionFilter(expectedVersion) },
        updateOps,
        { new: true }
      )
        .select('storageUsed storageVersion storageInitialized storageReservations status')
        .lean();

      if (updated) {
        return updated;
      }
    }

    throw new AppError(
      'Concurrent storage updates prevented reconciliation; please retry',
      409,
      'STORAGE_RECONCILE_CONFLICT'
    );
  });
};

/**
 * Lazily initialize User.storageUsed from committed File documents for existing accounts.
 */
const ensureUserStorageInitialized = async (userId) => {
  const user = await User.findById(userId)
    .select('storageUsed storageVersion storageInitialized storageReservations committedOps status')
    .lean();
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  if (user.storageInitialized) {
    return user;
  }

  const committedIds = (user.committedOps || []).map((op) => op.id).filter(Boolean);
  const actualBytes = await getUserActualUsageBytes(userId, committedIds);
  await User.updateOne(
    { _id: userId, storageInitialized: { $ne: true } },
    {
      $set: { storageUsed: actualBytes, storageInitialized: true },
      $inc: { storageVersion: 1 },
    }
  );

  return User.findById(userId)
    .select('storageUsed storageVersion storageInitialized storageReservations status')
    .lean();
};

const getActiveReservedBytes = (user) => {
  const now = Date.now();
  return (user?.storageReservations || [])
    .filter((r) => new Date(r.expiresAt).getTime() > now)
    .reduce((sum, r) => sum + (r.bytes || 0), 0);
};

/**
 * Atomically push an expiring storage reservation onto User.storageReservations
 * if committed storageUsed + active reservations + bytesToAdd <= maxUserStorage.
 */
const reserveStorage = async (userId, bytesToAdd, maxUserStorage) => {
  if (!Number.isFinite(bytesToAdd) || bytesToAdd < 0) {
    throw new AppError('Invalid file size for storage reservation', 400, 'INVALID_FILE_SIZE');
  }

  const initializedUser = await ensureUserStorageInitialized(userId);
  if (initializedUser.status !== 'active') {
    throw new AppError('Not authorized — account is suspended or disabled', 403, 'ACCOUNT_UNAVAILABLE');
  }

  await pruneExpiredReservations(userId);

  const reservationId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + RESERVATION_TTL_MS);

  const updated = await User.findOneAndUpdate(
    {
      _id: userId,
      status: 'active',
      $expr: {
        $lte: [
          {
            $add: [
              { $ifNull: ['$storageUsed', 0] },
              { $sum: { $ifNull: ['$storageReservations.bytes', []] } },
              bytesToAdd,
            ],
          },
          maxUserStorage,
        ],
      },
    },
    {
      $push: {
        storageReservations: {
          id: reservationId,
          bytes: bytesToAdd,
          expiresAt,
        },
      },
    },
    { new: true }
  )
    .select('storageUsed storageReservations status')
    .lean();

  if (!updated) {
    const latest = await User.findById(userId)
      .select('storageUsed storageReservations status')
      .lean();
    if (!latest || latest.status !== 'active') {
      throw new AppError('Not authorized — account is suspended or disabled', 403, 'ACCOUNT_UNAVAILABLE');
    }
    const effectiveUsed = (latest.storageUsed || 0) + getActiveReservedBytes(latest);
    const maxMB = (maxUserStorage / (1024 * 1024)).toFixed(0);
    const usedMB = (effectiveUsed / (1024 * 1024)).toFixed(1);
    throw new AppError(
      `Storage quota exceeded. You've used ${usedMB}MB of ${maxMB}MB. Delete some files to free up space.`,
      413,
      'QUOTA_EXCEEDED'
    );
  }

  return {
    reservationId,
    reservedBytes: bytesToAdd,
    storageUsed: updated.storageUsed,
  };
};

/**
 * Idempotently convert a pending reservation into committed storageUsed once File metadata is created.
 * Records the durable commitment id (reservationId) in User.committedOps and flips File.storageCommitted = true
 * so neither reconciliation nor retried fallback commitments can double-count the same operation.
 */
const commitReservation = async (userId, reservationId, bytes, maxUserStorage = null, fileId = null) => {
  if (!reservationId) return false;

  const committedOpEntry = { id: reservationId, committedAt: new Date() };

  const committed = await User.findOneAndUpdate(
    {
      _id: userId,
      'storageReservations.id': reservationId,
      'committedOps.id': { $ne: reservationId },
    },
    {
      $pull: { storageReservations: { id: reservationId } },
      $push: {
        committedOps: {
          $each: [committedOpEntry],
          $slice: -MAX_COMMITTED_OPS_RETAINED,
        },
      },
      $inc: { storageUsed: bytes, storageVersion: 1 },
    },
    { new: true }
  ).select('_id');

  if (committed) {
    await markFileStorageCommitted(fileId, reservationId);
    return true;
  }

  // Idempotency check: if this operation was already committed, do not increment again
  const alreadyCommitted = await User.exists({ _id: userId, 'committedOps.id': reservationId });
  if (alreadyCommitted) {
    await markFileStorageCommitted(fileId, reservationId);
    return false;
  }

  // Fallback: if reservation expired during a slow transfer and quota still fits, commit atomically
  // guarded by committedOps.id !== reservationId so duplicate calls cannot double-account.
  if (Number.isFinite(maxUserStorage) && maxUserStorage > 0) {
    await pruneExpiredReservations(userId);
    const fallbackCommitted = await User.findOneAndUpdate(
      {
        _id: userId,
        status: 'active',
        'committedOps.id': { $ne: reservationId },
        $expr: {
          $lte: [
            {
              $add: [
                { $ifNull: ['$storageUsed', 0] },
                { $sum: { $ifNull: ['$storageReservations.bytes', []] } },
                bytes,
              ],
            },
            maxUserStorage,
          ],
        },
      },
      {
        $push: {
          committedOps: {
            $each: [committedOpEntry],
            $slice: -MAX_COMMITTED_OPS_RETAINED,
          },
        },
        $inc: { storageUsed: bytes, storageVersion: 1 },
      },
      { new: true }
    ).select('_id');

    if (fallbackCommitted) {
      await markFileStorageCommitted(fileId, reservationId);
      return true;
    }

    const racedCommit = await User.exists({ _id: userId, 'committedOps.id': reservationId });
    if (racedCommit) {
      await markFileStorageCommitted(fileId, reservationId);
      return false;
    }
  }

  return false;
};

/**
 * Idempotently release a pending reservation on failure without modifying storageUsed.
 */
const releaseReservation = async (userId, reservationId) => {
  if (!reservationId) return;
  await User.updateOne(
    { _id: userId, 'storageReservations.id': reservationId },
    { $pull: { storageReservations: { id: reservationId } } }
  );
};

/**
 * Record a durable pending deletion release marker on User BEFORE removing the File metadata.
 * Ensures a crash between File deletion and quota release remains recoverable.
 */
const recordPendingStorageRelease = async (userId, fileId, bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return;
  const fileIdStr = String(fileId);
  await User.updateOne(
    { _id: userId, 'pendingStorageReleases.fileId': { $ne: fileIdStr } },
    {
      $push: {
        pendingStorageReleases: {
          fileId: fileIdStr,
          bytes,
          createdAt: new Date(),
        },
      },
    }
  );
};

/**
 * Idempotently consume a durable pending release marker and decrement User.storageUsed.
 * Reconciles safely if User storage is uninitialized or below bytes.
 */
const consumePendingStorageRelease = async (userId, fileId, bytesToRelease) => {
  const fileIdStr = String(fileId);
  if (!Number.isFinite(bytesToRelease) || bytesToRelease <= 0) {
    const pulled = await User.updateOne(
      { _id: userId, 'pendingStorageReleases.fileId': fileIdStr },
      { $pull: { pendingStorageReleases: { fileId: fileIdStr } } }
    );
    return pulled.modifiedCount > 0;
  }

  const decremented = await User.findOneAndUpdate(
    {
      _id: userId,
      'pendingStorageReleases.fileId': fileIdStr,
      storageInitialized: true,
      storageUsed: { $gte: bytesToRelease },
    },
    {
      $pull: { pendingStorageReleases: { fileId: fileIdStr } },
      $inc: { storageUsed: -bytesToRelease, storageVersion: 1 },
    },
    { new: true }
  ).select('_id');

  if (decremented) {
    return true;
  }

  const hasMarker = await User.exists({ _id: userId, 'pendingStorageReleases.fileId': fileIdStr });
  if (!hasMarker) {
    return false;
  }

  // Storage was uninitialized or out of sync: reconcile safely (which also pulls obsolete markers)
  await reconcileUserStorage(userId);
  return true;
};

/**
 * Release storage bytes for a confirmed deleted File document.
 * Never resets storageUsed to 0 arbitrarily; reconciles safely via storageVersion
 * if any accounting discrepancy is detected.
 */
const releaseDeletedFileStorage = async (userId, bytesToRelease) => {
  if (!Number.isFinite(bytesToRelease) || bytesToRelease <= 0) {
    return;
  }

  const decremented = await User.findOneAndUpdate(
    { _id: userId, storageInitialized: true, storageUsed: { $gte: bytesToRelease } },
    { $inc: { storageUsed: -bytesToRelease, storageVersion: 1 } },
    { new: true }
  ).select('_id');

  if (decremented) {
    return;
  }

  await reconcileUserStorage(userId);
};

/**
 * Atomically claim a file for deletion so neither concurrent delete requests
 * nor concurrent download requests can overlap with physical/DB removal.
 */
const claimFileForDeletion = async (fileId, userId) => {
  const staleCutoff = new Date(Date.now() - STALE_LOCK_MS);

  const claimed = await File.findOneAndUpdate(
    {
      _id: fileId,
      userId,
      $and: [
        {
          $or: [
            { isDeleting: { $ne: true } },
            { deletingStartedAt: { $lt: staleCutoff } },
            { deletingStartedAt: null },
          ],
        },
        {
          $or: [
            { activeDownloads: { $lte: 0 }, isDownloading: { $ne: true } },
            { activeDownloads: { $exists: false }, isDownloading: { $ne: true } },
            { lastDownloadStartedAt: { $lt: staleCutoff } },
            { lastDownloadStartedAt: null, updatedAt: { $lt: staleCutoff } },
          ],
        },
      ],
    },
    {
      $set: {
        isDeleting: true,
        deletingStartedAt: new Date(),
        activeDownloads: 0,
        isDownloading: false,
      },
    },
    { new: true }
  );

  if (claimed) {
    if (!claimed.deletionStage) {
      claimed.deletionStage = 'claimed';
      await File.updateOne(
        { _id: claimed._id, deletionStage: null },
        { $set: { deletionStage: 'claimed' } }
      );
    }
    return { claimed };
  }

  const current = await File.findById(fileId).select('userId isDeleting activeDownloads isDownloading').lean();
  if (!current) {
    return { claimed: null, reason: 'NOT_FOUND' };
  }
  if (current.userId.toString() !== userId.toString()) {
    return { claimed: null, reason: 'FORBIDDEN' };
  }
  if (current.isDeleting) {
    return { claimed: null, reason: 'DELETING' };
  }
  return { claimed: null, reason: 'DOWNLOADING' };
};

const markDeletionStorageDeleted = async (fileId) => {
  await File.updateOne(
    { _id: fileId, isDeleting: true },
    { $set: { deletionStage: 'storage_deleted' } }
  );
};

const releaseDeletionClaim = async (fileId) => {
  await File.updateOne(
    { _id: fileId, isDeleting: true, deletionStage: { $ne: 'storage_deleted' } },
    { $set: { isDeleting: false, deletionStage: null, deletingStartedAt: null } }
  ).catch((err) => {
    logger.error(`Failed to release deletion claim for file ${fileId}: ${err.message}`);
  });
};

/**
 * Complete DB cleanup (shared links, durable release marker, File metadata, and quota release)
 * for a claimed deletion whose physical storage has already been deleted.
 */
const finalizeClaimedDeletion = async (fileDoc) => {
  await SharedLink.deleteMany({ fileId: fileDoc._id });

  const wasCommitted = fileDoc.storageCommitted !== false;
  if (wasCommitted && fileDoc.size > 0) {
    await recordPendingStorageRelease(fileDoc.userId, fileDoc._id, fileDoc.size);
  }

  const deletedDoc = await File.findOneAndDelete({
    _id: fileDoc._id,
    userId: fileDoc.userId,
    isDeleting: true,
  });

  if (deletedDoc) {
    if (deletedDoc.storageCommitted !== false && deletedDoc.size > 0) {
      await consumePendingStorageRelease(fileDoc.userId, deletedDoc._id, deletedDoc.size);
    } else if (deletedDoc.reservationId) {
      await releaseReservation(fileDoc.userId, deletedDoc.reservationId).catch((err) => {
        logger.error(
          `Failed to release uncommitted reservation ${deletedDoc.reservationId} during deletion cleanup: ${err.message}`
        );
      });
    }
  }

  return deletedDoc;
};

/**
 * Recover interrupted file deletions:
 * 1) Interrupted File records (deletionStage === 'claimed' or 'storage_deleted').
 * 2) Orphaned durable pendingStorageReleases on User where File metadata was already
 *    deleted before quota release could complete.
 */
const recoverInterruptedDeletions = async ({ staleOnly = true } = {}) => {
  const staleCutoff = new Date(Date.now() - STALE_LOCK_MS);
  const query = staleOnly
    ? {
        isDeleting: true,
        $or: [
          { deletingStartedAt: { $lt: staleCutoff } },
          { deletingStartedAt: null, updatedAt: { $lt: staleCutoff } },
        ],
      }
    : { isDeleting: true };

  const interrupted = await File.find(query);
  let recoveredCount = 0;

  for (const doc of interrupted) {
    try {
      if (doc.deletionStage !== 'storage_deleted') {
        await uploadService.deleteFile(doc);
        await markDeletionStorageDeleted(doc._id);
      }
      const deleted = await finalizeClaimedDeletion(doc);
      if (deleted) {
        recoveredCount += 1;
      }
    } catch (err) {
      logger.warn(`Deferred interrupted deletion recovery for file ${doc._id}: ${err.message}`);
    }
  }

  const usersWithPendingReleases = await User.find({
    'pendingStorageReleases.0': { $exists: true },
  })
    .select('_id pendingStorageReleases')
    .lean();

  for (const u of usersWithPendingReleases) {
    for (const entry of u.pendingStorageReleases || []) {
      const entryTime = entry.createdAt ? new Date(entry.createdAt).getTime() : 0;
      const isStale = !staleOnly || entryTime < staleCutoff.getTime();
      if (!isStale) continue;

      try {
        const stillExists = mongoose.Types.ObjectId.isValid(entry.fileId)
          ? await File.exists({ _id: entry.fileId })
          : false;
        if (stillExists) {
          continue;
        }

        const consumed = await consumePendingStorageRelease(u._id, entry.fileId, entry.bytes);
        if (consumed) {
          recoveredCount += 1;
        }
      } catch (err) {
        logger.warn(
          `Deferred pending deletion quota recovery for user ${u._id}, file ${entry.fileId}: ${err.message}`
        );
      }
    }
  }

  return recoveredCount;
};

/**
 * Atomically increment active download reference count ONLY if the file is not
 * currently claimed for deletion.
 */
const acquireDownloadLock = async (fileId) => {
  const acquired = await File.findOneAndUpdate(
    { _id: fileId, isDeleting: { $ne: true } },
    {
      $inc: { activeDownloads: 1 },
      $set: { isDownloading: true, lastDownloadStartedAt: new Date() },
    },
    { new: true }
  ).select('_id');

  return Boolean(acquired);
};

/**
 * Atomically decrement active download reference count (clamped at 0).
 */
const releaseDownloadLock = async (fileId) => {
  try {
    const updated = await File.findOneAndUpdate(
      { _id: fileId, activeDownloads: { $gt: 0 } },
      { $inc: { activeDownloads: -1 } },
      { new: true }
    ).select('activeDownloads');

    if (!updated || updated.activeDownloads <= 0) {
      await File.updateOne(
        { _id: fileId, activeDownloads: { $lte: 0 } },
        { $set: { activeDownloads: 0, isDownloading: false } }
      );
    }
  } catch (err) {
    logger.error(`Failed to release download lock for file ${fileId}: ${err.message}`);
  }
};

module.exports = {
  STALE_LOCK_MS,
  RESERVATION_TTL_MS,
  getUserActualUsageBytes,
  reconcileUserStorage,
  ensureUserStorageInitialized,
  reserveStorage,
  commitReservation,
  releaseReservation,
  recordPendingStorageRelease,
  consumePendingStorageRelease,
  releaseDeletedFileStorage,
  claimFileForDeletion,
  markDeletionStorageDeleted,
  releaseDeletionClaim,
  finalizeClaimedDeletion,
  recoverInterruptedDeletions,
  acquireDownloadLock,
  releaseDownloadLock,
};
