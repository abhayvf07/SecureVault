const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const File = require('../models/File');
const {
  startTestEnvironment,
  clearDatabaseAndUploads,
  apiRequest,
} = require('./helpers/testEnv');

describe('Folder Operations & Ownership', () => {
  let env;
  let userA;
  let userB;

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
  });

  it('creates folders, prevents duplicates (including concurrent), and validates folder names', async () => {
    const invalid = await apiRequest(env.baseUrl, '/folders', {
      method: 'POST',
      token: userA.token,
      body: { name: 'bad/name' },
    });
    assert.equal(invalid.status, 400);

    const created = await apiRequest(env.baseUrl, '/folders', {
      method: 'POST',
      token: userA.token,
      body: { name: 'Projects' },
    });
    assert.equal(created.status, 201);

    const dup = await apiRequest(env.baseUrl, '/folders', {
      method: 'POST',
      token: userA.token,
      body: { name: 'Projects' },
    });
    assert.equal(dup.status, 409);

    // Concurrent duplicate creation: only 1 succeeds
    const concurrent = await Promise.all([
      apiRequest(env.baseUrl, '/folders', { method: 'POST', token: userA.token, body: { name: 'ConcurrentDir' } }),
      apiRequest(env.baseUrl, '/folders', { method: 'POST', token: userA.token, body: { name: 'ConcurrentDir' } }),
    ]);
    const statuses = concurrent.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409]);
  });

  it('computes accurate per-user folder counts, isolates cross-user data, and moves files to root on delete', async () => {
    const f1 = await apiRequest(env.baseUrl, '/folders', {
      method: 'POST',
      token: userA.token,
      body: { name: 'Work' },
    });
    const f2 = await apiRequest(env.baseUrl, '/folders', {
      method: 'POST',
      token: userA.token,
      body: { name: 'EmptyFolder' },
    });
    const workId = f1.data.data.folder._id;
    const emptyId = f2.data.data.folder._id;

    const form = new FormData();
    form.append('file', new Blob([Buffer.from('work notes')], { type: 'text/plain' }), 'notes.txt');
    form.append('folderId', workId);
    const up = await apiRequest(env.baseUrl, '/files/upload', {
      method: 'POST',
      token: userA.token,
      body: form,
    });
    assert.equal(up.status, 201);

    const listRes = await apiRequest(env.baseUrl, '/folders', { token: userA.token });
    assert.equal(listRes.status, 200);
    const byId = Object.fromEntries(listRes.data.data.folders.map((f) => [f._id, f]));
    assert.equal(byId[workId].fileCount, 1);
    assert.equal(byId[emptyId].fileCount, 0);

    // User B cannot delete User A's folder
    const unauthDel = await apiRequest(env.baseUrl, `/folders/${workId}`, {
      method: 'DELETE',
      token: userB.token,
    });
    assert.equal(unauthDel.status, 403);

    // User A deletes folder -> file moves to root (folderId: null)
    const del = await apiRequest(env.baseUrl, `/folders/${workId}`, {
      method: 'DELETE',
      token: userA.token,
    });
    assert.equal(del.status, 200);

    const movedFile = await File.findById(up.data.data.file._id).lean();
    assert.equal(movedFile.folderId, null);
  });

  it('prevents stale folder references when upload or move overlaps with folder deletion', async () => {
    const f = await apiRequest(env.baseUrl, '/folders', {
      method: 'POST',
      token: userA.token,
      body: { name: 'RaceFolder' },
    });
    const folderId = f.data.data.folder._id;

    // Existing file in root to move into RaceFolder concurrently with deletion
    const rootForm = new FormData();
    rootForm.append('file', new Blob([Buffer.from('root file')], { type: 'text/plain' }), 'root.txt');
    const rootUp = await apiRequest(env.baseUrl, '/files/upload', {
      method: 'POST',
      token: userA.token,
      body: rootForm,
    });
    const rootFileId = rootUp.data.data.file._id;

    const upForm = new FormData();
    upForm.append('file', new Blob([Buffer.from('entering file')], { type: 'text/plain' }), 'entering.txt');
    upForm.append('folderId', folderId);

    const [delRes, upRes, moveRes] = await Promise.all([
      apiRequest(env.baseUrl, `/folders/${folderId}`, { method: 'DELETE', token: userA.token }),
      apiRequest(env.baseUrl, '/files/upload', { method: 'POST', token: userA.token, body: upForm }),
      apiRequest(env.baseUrl, `/files/${rootFileId}/move`, {
        method: 'PUT',
        token: userA.token,
        body: { folderId },
      }),
    ]);

    assert.equal(delRes.status, 200);
    assert.ok([201, 404].includes(upRes.status));
    assert.ok([200, 404].includes(moveRes.status));

    // Invariant: after delete completes, ZERO files may reference the deleted folderId
    const orphaned = await File.countDocuments({ folderId });
    assert.equal(orphaned, 0);
  });
});
