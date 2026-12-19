const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const SharedLink = require('../models/SharedLink');
const User = require('../models/User');
const File = require('../models/File');
const {
  startTestEnvironment,
  clearDatabaseAndUploads,
  apiRequest,
} = require('./helpers/testEnv');

describe('Sharing Links, Atomic Limits, Revocation & Rate Limits', () => {
  let env;
  let userA;
  let userB;
  let fileA;

  before(async () => {
    env = await startTestEnvironment();
  });

  after(async () => {
    await env.stop();
  });

  beforeEach(async () => {
    await clearDatabaseAndUploads();
    const regA = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { name: 'Alice', email: 'alice@example.com', password: 'Password1!' },
    });
    const regB = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { name: 'Bob', email: 'bob@example.com', password: 'Password1!' },
    });
    userA = { token: regA.data.data.token, id: regA.data.data.user.id };
    userB = { token: regB.data.data.token, id: regB.data.data.user.id };

    const form = new FormData();
    form.append('file', new Blob([Buffer.from('shared content')], { type: 'text/plain' }), 'shared.txt');
    const up = await apiRequest(env.baseUrl, '/files/upload', {
      method: 'POST',
      token: userA.token,
      body: form,
    });
    fileA = up.data.data.file;
  });

  it('creates share links only for owners, sanitizes info, and enforces passwords', async () => {
    const unauth = await apiRequest(env.baseUrl, `/share/${fileA._id}`, {
      method: 'POST',
      token: userB.token,
      body: {},
    });
    assert.equal(unauth.status, 403);

    const create = await apiRequest(env.baseUrl, `/share/${fileA._id}`, {
      method: 'POST',
      token: userA.token,
      body: { password: 'secret123', downloadLimit: 3, expiryHours: 24 },
    });
    assert.equal(create.status, 201);
    const { token } = create.data.data;

    const info = await apiRequest(env.baseUrl, `/share/${token}/info`);
    assert.equal(info.status, 200);
    assert.equal(info.data.data.fileName, 'shared.txt');
    assert.equal(info.data.data.hasPassword, true);
    assert.equal(info.data.data.downloadsRemaining, 3);
    assert.equal(info.data.data.filePath, undefined);
    assert.equal(info.data.data.password, undefined);

    // Wrong password
    const badPass = await apiRequest(env.baseUrl, `/share/${token}/download`, {
      method: 'POST',
      body: { password: 'wrong' },
    });
    assert.equal(badPass.status, 401);

    // Valid password
    const okDl = await apiRequest(env.baseUrl, `/share/${token}/download`, {
      method: 'POST',
      body: { password: 'secret123' },
    });
    assert.equal(okDl.status, 200);
    assert.equal(okDl.data.toString('utf8'), 'shared content');
  });

  it('enforces atomic download limits under concurrent requests and rejects expired/revoked/deleted links', async () => {
    const create = await apiRequest(env.baseUrl, `/share/${fileA._id}`, {
      method: 'POST',
      token: userA.token,
      body: { downloadLimit: 2 },
    });
    const { token } = create.data.data;

    // 5 concurrent downloads with limit=2 -> exactly 2 succeed, 3 get 410
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        apiRequest(env.baseUrl, `/share/${token}/download`, { method: 'POST', body: {} })
      )
    );
    const okCount = results.filter((r) => r.status === 200).length;
    const exhaustedCount = results.filter((r) => r.status === 410).length;
    assert.equal(okCount, 2);
    assert.equal(exhaustedCount, 3);

    // New link for revocation test
    const create2 = await apiRequest(env.baseUrl, `/share/${fileA._id}`, {
      method: 'POST',
      token: userA.token,
      body: {},
    });
    const link2Id = create2.data.data.id;
    const token2 = create2.data.data.token;

    // User B cannot revoke User A's link
    const unauthRevoke = await apiRequest(env.baseUrl, `/share/${link2Id}/revoke`, {
      method: 'PATCH',
      token: userB.token,
    });
    assert.equal(unauthRevoke.status, 403);

    // User A revokes link
    const revoke = await apiRequest(env.baseUrl, `/share/${link2Id}/revoke`, {
      method: 'PATCH',
      token: userA.token,
    });
    assert.equal(revoke.status, 200);

    // Revoked link fails on info & download (underlying file remains intact)
    assert.equal((await apiRequest(env.baseUrl, `/share/${token2}/info`)).status, 410);
    assert.equal((await apiRequest(env.baseUrl, `/share/${token2}/download`, { method: 'POST', body: {} })).status, 410);
    assert.ok(await File.findById(fileA._id));

    // Expired link check
    const create3 = await apiRequest(env.baseUrl, `/share/${fileA._id}`, {
      method: 'POST',
      token: userA.token,
      body: { expiryHours: 1 },
    });
    await SharedLink.updateOne(
      { _id: create3.data.data.id },
      { $set: { expiryDate: new Date(Date.now() - 1000) } }
    );
    assert.equal((await apiRequest(env.baseUrl, `/share/${create3.data.data.token}/info`)).status, 410);

    // Suspended owner blocks shared link access
    const create4 = await apiRequest(env.baseUrl, `/share/${fileA._id}`, {
      method: 'POST',
      token: userA.token,
      body: {},
    });
    await User.updateOne({ _id: userA.id }, { $set: { status: 'suspended' } });
    assert.equal((await apiRequest(env.baseUrl, `/share/${create4.data.data.token}/info`)).status, 403);
    assert.equal((await apiRequest(env.baseUrl, `/share/${create4.data.data.token}/download`, { method: 'POST', body: {} })).status, 403);

    // Reactivate owner, delete file -> link returns 404
    await User.updateOne({ _id: userA.id }, { $set: { status: 'active' } });
    await apiRequest(env.baseUrl, `/files/${fileA._id}`, { method: 'DELETE', token: userA.token });
    assert.equal((await apiRequest(env.baseUrl, `/share/${create4.data.data.token}/info`)).status, 404);
  });

  it('does not consume download allowance when physical file is missing and enforces rate limit on share downloads', async () => {
    const create = await apiRequest(env.baseUrl, `/share/${fileA._id}`, {
      method: 'POST',
      token: userA.token,
      body: { password: 'secret123', downloadLimit: 1 },
    });
    const { id: linkId, token } = create.data.data;

    // Remove physical file from isolated temp uploads dir to simulate missing storage file
    const dbFile = await File.findById(fileA._id).lean();
    await fs.promises.unlink(path.join(env.uploadsDir, path.basename(dbFile.filePath)));

    const missingDl = await apiRequest(env.baseUrl, `/share/${token}/download`, {
      method: 'POST',
      body: { password: 'secret123' },
    });
    assert.equal(missingDl.status, 404);

    // Download count should still be 0
    const linkDoc = await SharedLink.findById(linkId).lean();
    assert.equal(linkDoc.downloadCount, 0);

    // Verify dedicated share-password rate limiter triggers 429
    let got429 = false;
    for (let i = 0; i < 18; i++) {
      const attempt = await apiRequest(env.baseUrl, `/share/${token}/download`, {
        method: 'POST',
        body: { password: 'wrong' },
        headers: { 'x-test-rate-limit': '1' },
      });
      if (attempt.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true);
  });
});
