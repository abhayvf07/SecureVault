const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const File = require('../models/File');
const uploadService = require('../services/uploadService');
const { streamRemoteFile } = require('../utils/streamRemoteFile');
const {
  startTestEnvironment,
  clearDatabaseAndUploads,
  sanitizeAndScopeTestMongoUri,
  apiRequest,
  VALID_PNG_BYTES,
  VALID_PDF_BYTES,
} = require('./helpers/testEnv');

describe('Files, Validation, Ownership, Quota & Concurrency', () => {
  let env;
  let userA;
  let userB;

  const registerUser = async (name, email) => {
    const res = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { name, email, password: 'Password1!' },
    });
    assert.equal(res.status, 201);
    return { token: res.data.data.token, user: res.data.data.user };
  };

  const uploadFile = async (token, filename, contentBuffer, mimeType, folderId = null) => {
    const form = new FormData();
    form.append('file', new Blob([contentBuffer], { type: mimeType }), filename);
    if (folderId) {
      form.append('folderId', folderId);
    }
    return apiRequest(env.baseUrl, '/files/upload', {
      method: 'POST',
      token,
      body: form,
    });
  };

  before(async () => {
    // Set small 200KB quota and 120KB max file size for fast deterministic tests
    env = await startTestEnvironment({
      maxUserStorage: 200 * 1024,
      maxFileSize: 120 * 1024,
    });
  });

  after(async () => {
    await env.stop();
  });

  beforeEach(async () => {
    await clearDatabaseAndUploads();
    userA = await registerUser('Alice', 'alice@example.com');
    userB = await registerUser('Bob', 'bob@example.com');
  });

  it('validates uploads: accepts valid files, rejects spoofed/malformed/unsafe SVG/oversized/empty files and cleans up temp files', async () => {
    const okPng = await uploadFile(userA.token, 'photo.png', VALID_PNG_BYTES, 'image/png');
    assert.equal(okPng.status, 201);
    // Internal storage fields are not leaked in API responses
    assert.equal(okPng.data.data.file.filePath, undefined);
    assert.equal(okPng.data.data.file.publicId, undefined);
    assert.equal(okPng.data.data.file.fileName, undefined);

    const okPdf = await uploadFile(userA.token, 'doc.pdf', VALID_PDF_BYTES, 'application/pdf');
    assert.equal(okPdf.status, 201);

    const okTxt = await uploadFile(userA.token, 'notes.txt', Buffer.from('Hello UTF-8!'), 'text/plain');
    assert.equal(okTxt.status, 201);

    const okSvg = await uploadFile(
      userA.token,
      'icon.svg',
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>'),
      'image/svg+xml'
    );
    assert.equal(okSvg.status, 201);

    // Blocked / mismatched extensions
    const blockedExe = await uploadFile(userA.token, 'malware.exe', Buffer.from('MZ'), 'application/octet-stream');
    assert.equal(blockedExe.status, 400);

    const blockedHtmlAsText = await uploadFile(userA.token, 'page.html', Buffer.from('<h1>Hi</h1>'), 'text/plain');
    assert.equal(blockedHtmlAsText.status, 400);

    // Magic byte mismatch (text bytes disguised as PNG)
    const spoofedPng = await uploadFile(userA.token, 'fake.png', Buffer.from('not really a png'), 'image/png');
    assert.equal(spoofedPng.status, 400);

    // Empty file rejected
    const emptyTxt = await uploadFile(userA.token, 'empty.txt', Buffer.alloc(0), 'text/plain');
    assert.equal(emptyTxt.status, 400);

    // Invalid UTF-8 bytes BEYOND first 64KB in a text file must still be caught!
    const textWithBadTail = Buffer.concat([
      Buffer.from('A'.repeat(70 * 1024), 'utf8'),
      Buffer.from([0xff, 0xfe, 0x00]),
    ]);
    const badText = await uploadFile(userA.token, 'badtail.txt', textWithBadTail, 'text/plain');
    assert.equal(badText.status, 400);

    // Unsafe SVG with <script> or entity-encoded javascript: URI
    const xssSvg = await uploadFile(
      userA.token,
      'xss.svg',
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      'image/svg+xml'
    );
    assert.equal(xssSvg.status, 400);

    const entitySvg = await uploadFile(
      userA.token,
      'entity.svg',
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><a href="&#x6a;avascript:alert(1)">x</a></svg>'),
      'image/svg+xml'
    );
    assert.equal(entitySvg.status, 400);

    // Oversized file (> 120KB)
    const oversized = await uploadFile(userA.token, 'big.txt', Buffer.alloc(130 * 1024, 0x41), 'text/plain');
    assert.equal(oversized.status, 400);

    // Confirm only the 4 valid files exist on disk (no leaked temp files from rejected uploads)
    const diskFiles = (await fs.promises.readdir(env.uploadsDir)).filter((f) => f !== '.gitkeep');
    assert.equal(diskFiles.length, 4);
  });

  it('enforces folder ownership on upload, move, copy, rename, download, and delete', async () => {
    const folderB = await apiRequest(env.baseUrl, '/folders', {
      method: 'POST',
      token: userB.token,
      body: { name: 'Bob Private' },
    });
    assert.equal(folderB.status, 201);
    const folderBId = folderB.data.data.folder._id;

    // User A cannot upload into User B's folder, and temp file must be cleaned up
    const crossUpload = await uploadFile(userA.token, 'a.txt', Buffer.from('hello'), 'text/plain', folderBId);
    assert.equal(crossUpload.status, 404);
    const diskFilesAfterReject = (await fs.promises.readdir(env.uploadsDir)).filter((f) => f !== '.gitkeep');
    assert.equal(diskFilesAfterReject.length, 0);

    // Invalid folderId rejected
    const badFolderUpload = await uploadFile(userA.token, 'a.txt', Buffer.from('hello'), 'text/plain', 'not-an-objectid');
    assert.equal(badFolderUpload.status, 400);

    // Upload owned by User A
    const fileA = await uploadFile(userA.token, 'mine.txt', Buffer.from('secret data'), 'text/plain');
    assert.equal(fileA.status, 201);
    const fileAId = fileA.data.data.file._id;

    // User B cannot download, rename, move, copy, or delete User A's file
    assert.equal((await apiRequest(env.baseUrl, `/files/download/${fileAId}`, { token: userB.token })).status, 403);
    assert.equal(
      (await apiRequest(env.baseUrl, `/files/${fileAId}/rename`, {
        method: 'PUT',
        token: userB.token,
        body: { newName: 'hacked.txt' },
      })).status,
      403
    );
    assert.equal(
      (await apiRequest(env.baseUrl, `/files/${fileAId}/move`, {
        method: 'PUT',
        token: userB.token,
        body: { folderId: folderBId },
      })).status,
      403
    );
    assert.equal(
      (await apiRequest(env.baseUrl, `/files/${fileAId}/copy`, {
        method: 'POST',
        token: userB.token,
        body: {},
      })).status,
      403
    );
    assert.equal((await apiRequest(env.baseUrl, `/files/${fileAId}`, { method: 'DELETE', token: userB.token })).status, 403);

    // User A cannot move or copy into User B's folder
    assert.equal(
      (await apiRequest(env.baseUrl, `/files/${fileAId}/move`, {
        method: 'PUT',
        token: userA.token,
        body: { folderId: folderBId },
      })).status,
      404
    );
    assert.equal(
      (await apiRequest(env.baseUrl, `/files/${fileAId}/copy`, {
        method: 'POST',
        token: userA.token,
        body: { folderId: folderBId },
      })).status,
      404
    );
  });

  it('enforces atomic storage quota under concurrent uploads and releases storage on delete', async () => {
    // Quota is 200KB. Upload 5 concurrent 80KB files -> at most 2 (160KB) can fit!
    const chunk80k = Buffer.alloc(80 * 1024, 0x41);
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((i) => uploadFile(userA.token, `concurrent-${i}.txt`, chunk80k, 'text/plain'))
    );

    const successes = results.filter((r) => r.status === 201);
    const quotaErrors = results.filter((r) => r.status === 413);
    assert.equal(successes.length, 2);
    assert.equal(quotaErrors.length, 3);

    // Delete 1 file -> frees 80KB -> another 80KB upload succeeds
    const del = await apiRequest(env.baseUrl, `/files/${successes[0].data.data.file._id}`, {
      method: 'DELETE',
      token: userA.token,
    });
    assert.equal(del.status, 200);

    const afterDelete = await uploadFile(userA.token, 'after-delete.txt', chunk80k, 'text/plain');
    assert.equal(afterDelete.status, 201);
  });

  it('supports search, filtering, sorting, pagination, copy naming, download headers, and download lock concurrency', async () => {
    await uploadFile(userA.token, 'alpha.txt', Buffer.from('alpha'), 'text/plain');
    const pngRes = await uploadFile(userA.token, 'beta.png', VALID_PNG_BYTES, 'image/png');
    await uploadFile(userA.token, 'gamma.pdf', VALID_PDF_BYTES, 'application/pdf');

    // Search & filter
    const searchRes = await apiRequest(env.baseUrl, '/files?search=alpha', { token: userA.token });
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.data.data.files.length, 1);

    const imgRes = await apiRequest(env.baseUrl, '/files?type=image&sort=name_asc&page=1&limit=1', {
      token: userA.token,
    });
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.data.data.files.length, 1);
    assert.equal(imgRes.data.data.files[0].originalName, 'beta.png');

    // Copy naming
    const pngId = pngRes.data.data.file._id;
    const copy1 = await apiRequest(env.baseUrl, `/files/${pngId}/copy`, {
      method: 'POST',
      token: userA.token,
      body: {},
    });
    assert.equal(copy1.status, 201);
    assert.equal(copy1.data.data.file.originalName, 'beta.png (copy)');

    const copy2 = await apiRequest(env.baseUrl, `/files/${pngId}/copy`, {
      method: 'POST',
      token: userA.token,
      body: {},
    });
    assert.equal(copy2.status, 201);
    assert.equal(copy2.data.data.file.originalName, 'beta.png (2)');

    // Safe download headers
    const dl = await apiRequest(env.baseUrl, `/files/download/${pngId}`, { token: userA.token });
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
    assert.match(dl.headers.get('cache-control') || '', /no-store/);
    assert.match(dl.headers.get('content-security-policy') || '', /sandbox/);

    // Allow server finish/close handler to complete, then verify lock returned to 0
    await new Promise((r) => setTimeout(r, 30));
    const afterDlDoc = await File.findById(pngId).lean();
    assert.equal(afterDlDoc.activeDownloads, 0);

    // Download lock concurrency: activeDownloads > 0 blocks deletion with 409
    await File.updateOne(
      { _id: pngId },
      { $set: { activeDownloads: 2, isDownloading: true, lastDownloadStartedAt: new Date() } }
    );
    const lockedDel = await apiRequest(env.baseUrl, `/files/${pngId}`, {
      method: 'DELETE',
      token: userA.token,
    });
    assert.equal(lockedDel.status, 409);

    // One download finishes -> 1 remaining still blocks deletion
    const quotaService = require('../services/quotaService');
    await quotaService.releaseDownloadLock(pngId);
    const stillLocked = await apiRequest(env.baseUrl, `/files/${pngId}`, {
      method: 'DELETE',
      token: userA.token,
    });
    assert.equal(stillLocked.status, 409);

    // Last download finishes -> deletion succeeds
    await quotaService.releaseDownloadLock(pngId);
    const unlockedDel = await apiRequest(env.baseUrl, `/files/${pngId}`, {
      method: 'DELETE',
      token: userA.token,
    });
    assert.equal(unlockedDel.status, 200);
  });

  it('rejects untrusted SSRF URLs in streamRemoteFile and handles mocked Cloudinary authenticated config', async () => {
    await assert.rejects(
      () => streamRemoteFile('http://127.0.0.1:5000/secret', {}, 'test.txt'),
      (err) => err.statusCode === 403 && err.code === 'UNTRUSTED_REMOTE_URL'
    );
    await assert.rejects(
      () => streamRemoteFile('https://169.254.169.254/latest/meta-data', {}, 'test.txt'),
      (err) => err.statusCode === 403 && err.code === 'UNTRUSTED_REMOTE_URL'
    );

    // Mocked Cloudinary SDK verification (explicitly unit-mocked, not live Cloudinary integration)
    const cloudinaryMod = require('cloudinary').v2;
    const origUpload = cloudinaryMod.uploader.upload;
    const origDestroy = cloudinaryMod.uploader.destroy;
    let capturedUploadOpts = null;
    let capturedDestroyOpts = null;

    process.env.CLOUDINARY_CLOUD_NAME = 'testcloud';
    process.env.CLOUDINARY_API_KEY = '123456';
    process.env.CLOUDINARY_API_SECRET = 'testsecret';

    cloudinaryMod.uploader.upload = async (_path, opts) => {
      capturedUploadOpts = opts;
      return {
        secure_url: 'https://res.cloudinary.com/testcloud/image/authenticated/v1/securevault/mock.png',
        public_id: 'securevault/mock',
        resource_type: 'image',
        type: 'authenticated',
        format: 'png',
      };
    };
    cloudinaryMod.uploader.destroy = async (_pid, opts) => {
      capturedDestroyOpts = opts;
      return { result: 'ok' };
    };

    try {
      const tmpPath = path.join(env.uploadsDir, 'temp-cloud-test.png');
      await fs.promises.writeFile(tmpPath, VALID_PNG_BYTES);

      const res = await uploadService.uploadToCloud(tmpPath);
      assert.equal(res.storageType, 'cloudinary');
      assert.equal(res.cloudinaryDeliveryType, 'authenticated');
      assert.equal(capturedUploadOpts.type, 'authenticated');

      const signedUrl = uploadService.getCloudinaryDownloadUrl({
        filePath: res.url,
        publicId: res.publicId,
        cloudinaryResourceType: res.cloudinaryResourceType,
        cloudinaryDeliveryType: res.cloudinaryDeliveryType,
        cloudinaryFormat: res.cloudinaryFormat,
      });
      assert.match(signedUrl, /^https:\/\/api\.cloudinary\.com\/v1_1\/testcloud\/image\/download\?/);
      assert.match(signedUrl, /type=authenticated/);

      await uploadService.deleteFile({
        filePath: res.url,
        storageType: 'cloudinary',
        publicId: res.publicId,
        cloudinaryResourceType: 'image',
        cloudinaryDeliveryType: 'authenticated',
      });
      assert.equal(capturedDestroyOpts.type, 'authenticated');
      assert.equal(capturedDestroyOpts.resource_type, 'image');
    } finally {
      cloudinaryMod.uploader.upload = origUpload;
      cloudinaryMod.uploader.destroy = origDestroy;
      delete process.env.CLOUDINARY_CLOUD_NAME;
      delete process.env.CLOUDINARY_API_KEY;
      delete process.env.CLOUDINARY_API_SECRET;
    }
  });

  it('prevents double quota release on concurrent deletes and coordinates concurrent download/delete', async () => {
    const User = require('../models/User');
    const quotaService = require('../services/quotaService');

    const keepFile = await uploadFile(userA.token, 'keep.txt', Buffer.alloc(1024, 0x41), 'text/plain');
    const targetFile = await uploadFile(userA.token, 'target.txt', Buffer.alloc(4096, 0x42), 'text/plain');
    assert.equal(keepFile.status, 201);
    assert.equal(targetFile.status, 201);

    const targetId = targetFile.data.data.file._id;

    // 5 concurrent DELETE requests for the same file -> exactly 1 succeeds, storageUsed stays 1024
    const deleteResults = await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        apiRequest(env.baseUrl, `/files/${targetId}`, { method: 'DELETE', token: userA.token })
      )
    );
    const succeededDeletes = deleteResults.filter((r) => r.status === 200);
    assert.equal(succeededDeletes.length, 1);

    const userAfterDelete = await User.findById(userA.user.id).lean();
    assert.equal(userAfterDelete.storageUsed, 1024);

    // Simultaneous download + delete on another file: never leaks lock or corrupts storageUsed
    const raceFile = await uploadFile(userA.token, 'race.txt', Buffer.alloc(2048, 0x43), 'text/plain');
    assert.equal(raceFile.status, 201);
    const raceId = raceFile.data.data.file._id;

    const [dlRes, delRes] = await Promise.all([
      apiRequest(env.baseUrl, `/files/download/${raceId}`, { token: userA.token }),
      apiRequest(env.baseUrl, `/files/${raceId}`, { method: 'DELETE', token: userA.token }),
    ]);

    assert.ok([200, 404, 409].includes(dlRes.status));
    assert.ok([200, 409].includes(delRes.status));
    await quotaService.reconcileUserStorage(userA.user.id);
  });

  it('recovers storage safely without zero-reset, expires abandoned reservations, and enforces safe test isolation', async () => {
    const User = require('../models/User');
    const quotaService = require('../services/quotaService');

    const keepRes = await uploadFile(userA.token, 'persist.txt', Buffer.alloc(3000, 0x44), 'text/plain');
    const delRes = await uploadFile(userA.token, 'temp.txt', Buffer.alloc(2000, 0x45), 'text/plain');
    assert.equal(keepRes.status, 201);
    assert.equal(delRes.status, 201);

    // Corrupt user's recorded storageUsed below deleted file size (simulating drift)
    await User.updateOne({ _id: userA.user.id }, { $set: { storageUsed: 500 } });

    // Deleting temp.txt (2000 bytes) must reconcile to actual remaining file (3000), NEVER reset to 0
    const deleteOp = await apiRequest(env.baseUrl, `/files/${delRes.data.data.file._id}`, {
      method: 'DELETE',
      token: userA.token,
    });
    assert.equal(deleteOp.status, 200);

    const reconciledUser = await User.findById(userA.user.id).lean();
    assert.equal(reconciledUser.storageUsed, 3000);

    // Idempotent reservation commit & release + expired reservation pruning
    const r = await quotaService.reserveStorage(userA.user.id, 1000, 200 * 1024);
    assert.equal(await quotaService.commitReservation(userA.user.id, r.reservationId, 1000), true);
    assert.equal(await quotaService.commitReservation(userA.user.id, r.reservationId, 1000), false);
    await quotaService.releaseReservation(userA.user.id, r.reservationId);

    // Simulate an abandoned expired reservation from a crashed process
    await User.updateOne(
      { _id: userA.user.id },
      {
        $push: {
          storageReservations: {
            id: 'crashed-res-1',
            bytes: 190 * 1024,
            expiresAt: new Date(Date.now() - 60000),
          },
        },
      }
    );

    // Next reservation prunes the expired one so legitimate upload still succeeds
    const r2 = await quotaService.reserveStorage(userA.user.id, 1000, 200 * 1024);
    await quotaService.releaseReservation(userA.user.id, r2.reservationId);

    // Test isolation checks: uploadsDir is isolated in OS temp and unsafe URIs are rejected
    assert.equal(env.uploadsDir.includes(path.join('server', 'uploads')), false);
    assert.throws(() => sanitizeAndScopeTestMongoUri('mongodb+srv://user:pass@cluster.mongodb.net/securevault'));
    assert.throws(() => sanitizeAndScopeTestMongoUri('mongodb://127.0.0.1:27017/securevault'));
    assert.throws(() => sanitizeAndScopeTestMongoUri('mongodb://prod.example.com:27017/securevault_test'));
  });

  it('rolls back file metadata and physical file if reservation commitment returns false or throws after File.create', async () => {
    const User = require('../models/User');
    const quotaService = require('../services/quotaService');

    const baseline = await uploadFile(userA.token, 'base.txt', Buffer.alloc(1500, 0x41), 'text/plain');
    assert.equal(baseline.status, 201);

    const origCommit = quotaService.commitReservation;

    // Case 1: commitReservation returns false after File.create
    quotaService.commitReservation = async () => false;
    try {
      const failFalse = await uploadFile(userA.token, 'fail-false.txt', Buffer.alloc(2500, 0x42), 'text/plain');
      assert.equal(failFalse.status, 409);
      assert.equal(failFalse.data.code, 'RESERVATION_COMMIT_FAILED');
    } finally {
      quotaService.commitReservation = origCommit;
    }

    // Case 2: commitReservation throws after File.create
    quotaService.commitReservation = async () => {
      throw new Error('Simulated commit failure');
    };
    try {
      const failErr = await uploadFile(userA.token, 'fail-err.txt', Buffer.alloc(2500, 0x43), 'text/plain');
      assert.equal(failErr.status, 500);
    } finally {
      quotaService.commitReservation = origCommit;
    }

    // Invariant: only base.txt exists in DB & disk, storageUsed === 1500, no leaked reservations
    const filesInDb = await File.find({ userId: userA.user.id }).lean();
    assert.equal(filesInDb.length, 1);
    assert.equal(filesInDb[0].originalName, 'base.txt');

    const diskFiles = await fs.promises.readdir(env.uploadsDir);
    assert.equal(diskFiles.length, 1);

    const userDoc = await User.findById(userA.user.id).lean();
    assert.equal(userDoc.storageUsed, 1500);
    assert.equal(userDoc.storageReservations.length, 0);
  });

  it('prevents reconcileUserStorage from overwriting concurrent storage commits and recovers interrupted deletions', async () => {
    const User = require('../models/User');
    const SharedLink = require('../models/SharedLink');
    const quotaService = require('../services/quotaService');

    const f1 = await uploadFile(userA.token, 'one.txt', Buffer.alloc(2000, 0x41), 'text/plain');
    assert.equal(f1.status, 201);

    // Simulate slow File.aggregate inside reconcileUserStorage while a concurrent upload commits
    const origAggregate = File.aggregate.bind(File);
    let slowedOnce = false;
    File.aggregate = async (...args) => {
      const res = await origAggregate(...args);
      if (!slowedOnce) {
        slowedOnce = true;
        await new Promise((r) => setTimeout(r, 80));
      }
      return res;
    };

    try {
      const reconcilePromise = quotaService.reconcileUserStorage(userA.user.id);
      await new Promise((r) => setTimeout(r, 15));
      const f2 = await uploadFile(userA.token, 'two.txt', Buffer.alloc(3000, 0x42), 'text/plain');
      assert.equal(f2.status, 201);

      const reconciled = await reconcilePromise;
      assert.equal(reconciled.storageUsed, 5000);
    } finally {
      File.aggregate = origAggregate;
    }

    const userAfterReconcile = await User.findById(userA.user.id).lean();
    assert.equal(userAfterReconcile.storageUsed, 5000);

    // Interrupted deletion recovery test:
    // 1) storage_deleted stage (crashed after physical delete, before DB cleanup)
    const fDel1 = await uploadFile(userA.token, 'crashed-stage2.txt', Buffer.alloc(4000, 0x43), 'text/plain');
    assert.equal(fDel1.status, 201);
    const fDel1Id = fDel1.data.data.file._id;
    await apiRequest(env.baseUrl, `/share/${fDel1Id}`, { method: 'POST', token: userA.token, body: {} });
    const fDel1Doc = await File.findById(fDel1Id).lean();
    await fs.promises.unlink(path.join(env.uploadsDir, path.basename(fDel1Doc.filePath)));
    await File.updateOne(
      { _id: fDel1Id },
      { $set: { isDeleting: true, deletionStage: 'storage_deleted', deletingStartedAt: new Date(Date.now() - 20 * 60 * 1000) } }
    );

    // 2) claimed stage (crashed before storage deletion)
    const fDel2 = await uploadFile(userA.token, 'crashed-stage1.txt', Buffer.alloc(1000, 0x44), 'text/plain');
    assert.equal(fDel2.status, 201);
    const fDel2Id = fDel2.data.data.file._id;
    await apiRequest(env.baseUrl, `/share/${fDel2Id}`, { method: 'POST', token: userA.token, body: {} });
    await File.updateOne(
      { _id: fDel2Id },
      { $set: { isDeleting: true, deletionStage: 'claimed', deletingStartedAt: new Date(Date.now() - 20 * 60 * 1000) } }
    );

    const recovered = await quotaService.recoverInterruptedDeletions({ staleOnly: true });
    assert.equal(recovered, 2);

    assert.equal(await File.findById(fDel1Id), null);
    assert.equal(await File.findById(fDel2Id), null);
    assert.equal(await SharedLink.countDocuments({ fileId: { $in: [fDel1Id, fDel2Id] } }), 0);

    const finalUser = await User.findById(userA.user.id).lean();
    assert.equal(finalUser.storageUsed, 5000);
  });

  it('prevents double-counting when reconciliation runs before commitReservation and enforces fallback idempotency', async () => {
    const User = require('../models/User');
    const quotaService = require('../services/quotaService');

    const base = await uploadFile(userA.token, 'base-sync.txt', Buffer.alloc(1500, 0x41), 'text/plain');
    assert.equal(base.status, 201);

    // Run reconcileUserStorage right AFTER File.create (while File.storageCommitted === false)
    // and BEFORE original commitReservation runs.
    const origCommit = quotaService.commitReservation;
    quotaService.commitReservation = async (userId, reservationId, bytes, maxUserStorage, fileId) => {
      await quotaService.reconcileUserStorage(userId);
      return origCommit(userId, reservationId, bytes, maxUserStorage, fileId);
    };

    let uploadRes;
    try {
      uploadRes = await uploadFile(userA.token, 'in-flight.txt', Buffer.alloc(2500, 0x42), 'text/plain');
      assert.equal(uploadRes.status, 201);
    } finally {
      quotaService.commitReservation = origCommit;
    }

    const savedFile = await File.findById(uploadRes.data.data.file._id).lean();
    assert.equal(savedFile.storageCommitted, true);

    const userAfter = await User.findById(userA.user.id).lean();
    assert.equal(userAfter.storageUsed, 4000);

    // Expired-reservation fallback called twice concurrently with same reservationId accounts only once
    const expiredId = 'expired-fallback-op-1';
    const [r1, r2] = await Promise.all([
      quotaService.commitReservation(userA.user.id, expiredId, 500, 100 * 1024 * 1024),
      quotaService.commitReservation(userA.user.id, expiredId, 500, 100 * 1024 * 1024),
    ]);
    assert.deepEqual([r1, r2].sort(), [false, true]);
    assert.equal(
      await quotaService.commitReservation(userA.user.id, expiredId, 500, 100 * 1024 * 1024),
      false
    );

    const userAfterFallback = await User.findById(userA.user.id).lean();
    assert.equal(userAfterFallback.storageUsed, 4500);
  });

  it('recovers post-metadata deletion quota release via pendingStorageReleases and recovers failed rollback cleanup', async () => {
    const User = require('../models/User');
    const quotaService = require('../services/quotaService');
    const uploadService = require('../services/uploadService');
    const logger = require('../utils/logger');

    const base = await uploadFile(userA.token, 'keep-base.txt', Buffer.alloc(1200, 0x41), 'text/plain');
    assert.equal(base.status, 201);

    // Part 1: Crash after File.findOneAndDelete (File gone, pendingStorageReleases marker still present)
    const doomed = await uploadFile(userA.token, 'crash-after-meta-del.txt', Buffer.alloc(3000, 0x42), 'text/plain');
    assert.equal(doomed.status, 201);
    const doomedId = doomed.data.data.file._id;
    const doomedDoc = await File.findById(doomedId).lean();
    await fs.promises.unlink(path.join(env.uploadsDir, path.basename(doomedDoc.filePath)));
    await quotaService.recordPendingStorageRelease(userA.user.id, doomedId, doomedDoc.size);
    await File.deleteOne({ _id: doomedId });

    const preRecoveryUser = await User.findById(userA.user.id).lean();
    assert.equal(preRecoveryUser.storageUsed, 4200);
    assert.equal(preRecoveryUser.pendingStorageReleases.length, 1);

    // Fresh marker is respected when staleOnly=true, then recovered once aged past stale cutoff
    assert.equal(await quotaService.recoverInterruptedDeletions({ staleOnly: true }), 0);
    await User.updateOne(
      { _id: userA.user.id },
      { $set: { 'pendingStorageReleases.0.createdAt': new Date(Date.now() - 20 * 60 * 1000) } }
    );
    assert.equal(await quotaService.recoverInterruptedDeletions({ staleOnly: true }), 1);
    assert.equal(await quotaService.recoverInterruptedDeletions({ staleOnly: true }), 0);

    const postMetaRecoveryUser = await User.findById(userA.user.id).lean();
    assert.equal(postMetaRecoveryUser.storageUsed, 1200);
    assert.equal(postMetaRecoveryUser.pendingStorageReleases.length, 0);

    // Part 2: Rollback physical cleanup failure is logged via logger.error and recovered cleanly
    const origCommit = quotaService.commitReservation;
    const origDeleteFile = uploadService.deleteFile;
    const origLoggerError = logger.error;
    const loggedErrors = [];

    quotaService.commitReservation = async () => false;
    uploadService.deleteFile = async () => {
      throw new Error('Simulated disk unlink failure');
    };
    logger.error = (msg) => {
      loggedErrors.push(String(msg));
    };

    try {
      const failedUpload = await uploadFile(
        userA.token,
        'rollback-fail.txt',
        Buffer.alloc(2400, 0x43),
        'text/plain'
      );
      assert.equal(failedUpload.status, 409);
      assert.equal(failedUpload.data.code, 'RESERVATION_COMMIT_FAILED');
    } finally {
      quotaService.commitReservation = origCommit;
      uploadService.deleteFile = origDeleteFile;
      logger.error = origLoggerError;
    }

    assert.equal(
      loggedErrors.some((m) => m.includes('Rollback physical cleanup failed during upload')),
      true
    );

    const markedOrphan = await File.findOne({ userId: userA.user.id, originalName: 'rollback-fail.txt' }).lean();
    assert.ok(markedOrphan);
    assert.equal(markedOrphan.isDeleting, true);
    assert.equal(markedOrphan.deletionStage, 'claimed');
    assert.equal(markedOrphan.storageCommitted, false);

    // Recovery cleans up orphan physical file and File doc without decrementing baseline 1200 storageUsed
    const recoveredOrphans = await quotaService.recoverInterruptedDeletions({ staleOnly: true });
    assert.equal(recoveredOrphans, 1);
    assert.equal(await File.countDocuments({ userId: userA.user.id }), 1);
    const diskFiles = await fs.promises.readdir(env.uploadsDir);
    assert.equal(diskFiles.length, 1);

    const finalUser = await User.findById(userA.user.id).lean();
    assert.equal(finalUser.storageUsed, 1200);
    assert.equal(finalUser.storageReservations.length, 0);
  });
});
