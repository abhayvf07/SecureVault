const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const {
  startTestEnvironment,
  clearDatabaseAndUploads,
  apiRequest,
} = require('./helpers/testEnv');

describe('Authentication & Session Security', () => {
  let env;

  before(async () => {
    env = await startTestEnvironment();
  });

  after(async () => {
    await env.stop();
  });

  beforeEach(async () => {
    await clearDatabaseAndUploads();
  });

  const validUser = {
    name: 'Alice Tester',
    email: 'alice@example.com',
    password: 'Password1!',
  };

  it('registers a user, rejects duplicate email, and rejects invalid inputs', async () => {
    const reg = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: validUser,
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.success, true);
    assert.ok(reg.data.data.token);
    assert.ok(reg.refreshCookie);

    const dup = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: validUser,
    });
    assert.equal(dup.status, 409);

    const weak = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { name: 'A', email: 'bad', password: 'weak' },
    });
    assert.equal(weak.status, 400);

    // Reject passwords exceeding bcrypt's 72-byte limit
    const over72 = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: {
        name: 'Bob Tester',
        email: 'bob@example.com',
        password: 'A1!' + 'a'.repeat(70),
      },
    });
    assert.equal(over72.status, 400);
  });

  it('logs in, rejects wrong password, and enforces access token checks', async () => {
    await apiRequest(env.baseUrl, '/auth/register', { method: 'POST', body: validUser });

    const badPass = await apiRequest(env.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: validUser.email, password: 'WrongPassword1!' },
    });
    assert.equal(badPass.status, 401);

    const login = await apiRequest(env.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: validUser.email, password: validUser.password },
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.data.token);
    assert.ok(login.refreshCookie);

    // Missing access token
    const noTok = await apiRequest(env.baseUrl, '/auth/me');
    assert.equal(noTok.status, 401);

    // Invalid access token
    const badTok = await apiRequest(env.baseUrl, '/auth/me', { token: 'invalid.jwt.token' });
    assert.equal(badTok.status, 401);

    // Expired access token
    const me = await apiRequest(env.baseUrl, '/auth/me', { token: login.data.data.token });
    assert.equal(me.status, 200);
    const expiredJwt = jwt.sign(
      { id: me.data.data.user.id, tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: -10 }
    );
    const expRes = await apiRequest(env.baseUrl, '/auth/me', { token: expiredJwt });
    assert.equal(expRes.status, 401);
    assert.equal(expRes.data.code, 'TOKEN_EXPIRED');
  });

  it('rotates refresh tokens, detects replay outside grace window, and handles concurrent refresh', async () => {
    const reg = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: validUser,
    });
    const cookie1 = reg.refreshCookie;

    // Valid rotation
    const refresh1 = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: cookie1,
    });
    assert.equal(refresh1.status, 200);
    const cookie2 = refresh1.refreshCookie;
    assert.ok(cookie2);
    assert.notEqual(cookie2, cookie1);

    // Concurrent refresh within grace window returns 409 without killing the family
    const concurrent = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: cookie1,
    });
    assert.equal(concurrent.status, 409);
    assert.equal(concurrent.data.code, 'CONCURRENT_REFRESH');

    // Legitimate successor cookie2 still works
    const refresh2 = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: cookie2,
    });
    assert.equal(refresh2.status, 200);
    const cookie3 = refresh2.refreshCookie;

    // Simulate replay of cookie1 outside grace window (>3s)
    const crypto = require('crypto');
    const hash1 = crypto.createHash('sha256').update(cookie1).digest('hex');
    await RefreshToken.collection.updateOne(
      { tokenHash: hash1 },
      { $set: { updatedAt: new Date(Date.now() - 10000) } }
    );

    const replay = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: cookie1,
    });
    assert.equal(replay.status, 401);
    assert.equal(replay.data.code, 'TOKEN_REUSE_DETECTED');

    // Entire family invalidated — cookie3 is now rejected too
    const afterReplay = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: cookie3,
    });
    assert.equal(afterReplay.status, 401);
  });

  it('rejects expired refresh tokens without treating them as replay', async () => {
    const reg = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: validUser,
    });
    const crypto = require('crypto');
    const hash = crypto.createHash('sha256').update(reg.refreshCookie).digest('hex');
    await RefreshToken.collection.updateOne(
      { tokenHash: hash },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );

    const res = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: reg.refreshCookie,
    });
    assert.equal(res.status, 401);
    assert.equal(res.data.code, 'REFRESH_TOKEN_EXPIRED');
  });

  it('rolls back token consumption if replacement-token creation fails', async () => {
    const reg = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: validUser,
    });

    const originalCreate = RefreshToken.create.bind(RefreshToken);
    RefreshToken.create = async () => {
      throw new Error('Simulated transient DB failure');
    };

    try {
      const failRes = await apiRequest(env.baseUrl, '/auth/refresh', {
        method: 'POST',
        cookie: reg.refreshCookie,
      });
      assert.equal(failRes.status, 500);
    } finally {
      RefreshToken.create = originalCreate;
    }

    // Retry with the same cookie should succeed because used was rolled back
    const retryRes = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: reg.refreshCookie,
    });
    assert.equal(retryRes.status, 200);
  });

  it('invalidates sessions on logout and revokes old access/refresh tokens on password change', async () => {
    const reg = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: validUser,
    });
    const oldAccessToken = reg.data.data.token;
    const oldRefreshCookie = reg.refreshCookie;

    // Change password
    const cp = await apiRequest(env.baseUrl, '/auth/change-password', {
      method: 'PUT',
      token: oldAccessToken,
      body: { currentPassword: validUser.password, newPassword: 'NewPassword2@' },
    });
    assert.equal(cp.status, 200);
    const newAccessToken = cp.data.data.token;
    const newRefreshCookie = cp.refreshCookie;

    // Old access token is immediately revoked via tokenVersion
    const oldMe = await apiRequest(env.baseUrl, '/auth/me', { token: oldAccessToken });
    assert.equal(oldMe.status, 401);
    assert.equal(oldMe.data.code, 'SESSION_REVOKED');

    // Old refresh cookie is deleted
    const oldRefresh = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: oldRefreshCookie,
    });
    assert.equal(oldRefresh.status, 401);

    // New access token works
    const newMe = await apiRequest(env.baseUrl, '/auth/me', { token: newAccessToken });
    assert.equal(newMe.status, 200);

    // Logout invalidates the current refresh family
    const lo = await apiRequest(env.baseUrl, '/auth/logout', {
      method: 'POST',
      cookie: newRefreshCookie,
    });
    assert.equal(lo.status, 200);

    const afterLogout = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: newRefreshCookie,
    });
    assert.equal(afterLogout.status, 401);
  });

  it('blocks suspended and disabled users from login, refresh, and protected routes', async () => {
    const reg = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: validUser,
    });

    await User.updateOne({ email: validUser.email }, { $set: { status: 'suspended' } });

    const loginSuspended = await apiRequest(env.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: validUser.email, password: validUser.password },
    });
    assert.equal(loginSuspended.status, 403);
    assert.equal(loginSuspended.data.code, 'ACCOUNT_SUSPENDED');

    const refreshSuspended = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: reg.refreshCookie,
    });
    assert.equal(refreshSuspended.status, 403);

    const meSuspended = await apiRequest(env.baseUrl, '/auth/me', {
      token: reg.data.data.token,
    });
    assert.equal(meSuspended.status, 403);

    // Disabled user
    await User.updateOne({ email: validUser.email }, { $set: { status: 'disabled' } });
    const loginDisabled = await apiRequest(env.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: validUser.email, password: validUser.password },
    });
    assert.equal(loginDisabled.status, 403);
    assert.equal(loginDisabled.data.code, 'ACCOUNT_DISABLED');
  });

  it('rejects cross-origin cookie refresh/logout via CSRF origin check', async () => {
    const reg = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: validUser,
    });

    const badOrigin = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: reg.refreshCookie,
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(badOrigin.status, 403);
    assert.ok(['CORS_DENIED', 'CSRF_ORIGIN_DENIED'].includes(badOrigin.data.code));

    const badReferer = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: reg.refreshCookie,
      headers: { Referer: 'https://evil.example.com/attack' },
    });
    assert.equal(badReferer.status, 403);
    assert.equal(badReferer.data.code, 'CSRF_ORIGIN_DENIED');
  });

  it('prevents refresh-token family resurrection across overlapping refresh, logout, password-change, and replay revocation', async () => {
    const reg = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: validUser,
    });
    const refreshCookie = reg.refreshCookie;
    const accessToken = reg.data.data.token;

    // 1. Overlapping refresh + logout on same session
    const [refRes, outRes] = await Promise.all([
      apiRequest(env.baseUrl, '/auth/refresh', { method: 'POST', cookie: refreshCookie }),
      apiRequest(env.baseUrl, '/auth/logout', { method: 'POST', cookie: refreshCookie }),
    ]);
    assert.equal(outRes.status, 200);
    // Even if refresh returned 200 slightly before logout ran, its issued token was revoked and cannot refresh again
    const candidateCookie = refRes.refreshCookie || refreshCookie;
    const afterLogout = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: candidateCookie,
    });
    assert.equal(afterLogout.status, 401);

    // 2. Overlapping refresh + password-change: old session cookie cannot survive password change
    const login2 = await apiRequest(env.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: validUser.email, password: validUser.password },
    });
    const [ref2, cpRes] = await Promise.all([
      apiRequest(env.baseUrl, '/auth/refresh', { method: 'POST', cookie: login2.refreshCookie }),
      apiRequest(env.baseUrl, '/auth/change-password', {
        method: 'PUT',
        token: login2.data.data.token,
        body: { currentPassword: validUser.password, newPassword: 'NewPassword2@' },
      }),
    ]);
    assert.equal(cpRes.status, 200);
    if (ref2.status === 200 && ref2.refreshCookie) {
      const staleAfterCp = await apiRequest(env.baseUrl, '/auth/refresh', {
        method: 'POST',
        cookie: ref2.refreshCookie,
      });
      assert.equal(staleAfterCp.status, 401);
    }

    // 3. Direct family-revocation guard during RefreshToken.create (simulated interleaving)
    const login3 = await apiRequest(env.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: validUser.email, password: 'NewPassword2@' },
    });
    const crypto = require('crypto');
    const hash3 = crypto.createHash('sha256').update(login3.refreshCookie).digest('hex');
    const doc3 = await RefreshToken.findOne({ tokenHash: hash3 }).lean();

    const origCreate = RefreshToken.create.bind(RefreshToken);
    let intercepted = false;
    RefreshToken.create = async (payload) => {
      if (!intercepted && payload.family === doc3.family) {
        intercepted = true;
        // Simulate concurrent replay/logout revoking the family mid-flight
        await RefreshToken.updateMany({ family: doc3.family }, { $set: { revoked: true, used: true } });
      }
      return origCreate(payload);
    };

    try {
      const resDuringRevoke = await apiRequest(env.baseUrl, '/auth/refresh', {
        method: 'POST',
        cookie: login3.refreshCookie,
      });
      assert.equal(resDuringRevoke.status, 401);
      assert.equal(resDuringRevoke.data.code, 'SESSION_REVOKED');
      // Verify no active unrevoked token exists in that family
      const activeInFamily = await RefreshToken.countDocuments({
        family: doc3.family,
        revoked: { $ne: true },
      });
      assert.equal(activeInFamily, 0);
    } finally {
      RefreshToken.create = origCreate;
    }

    // Unused variable guard
    assert.ok(accessToken);
  });

  it('preserves login and refresh-token rotation for legacy user documents missing tokenVersion', async () => {
    const bcrypt = require('bcryptjs');
    const hashedPassword = await bcrypt.hash('LegacyPass1!', 10);

    // Insert raw legacy document without tokenVersion, storageUsed, or storageInitialized fields
    const legacyEmail = 'legacy@example.com';
    const insertRes = await User.collection.insertOne({
      name: 'Legacy User',
      email: legacyEmail,
      password: hashedPassword,
      role: 'user',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    assert.ok(insertRes.insertedId);

    const loginRes = await apiRequest(env.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: legacyEmail, password: 'LegacyPass1!' },
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.data.data.token);
    assert.ok(loginRes.refreshCookie);

    const meRes = await apiRequest(env.baseUrl, '/auth/me', {
      token: loginRes.data.data.token,
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.data.user.email, legacyEmail);

    const refreshRes = await apiRequest(env.baseUrl, '/auth/refresh', {
      method: 'POST',
      cookie: loginRes.refreshCookie,
    });
    assert.equal(refreshRes.status, 200);
    assert.ok(refreshRes.data.data.token);
    assert.ok(refreshRes.refreshCookie);
  });
});
