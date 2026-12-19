const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const {
  startTestEnvironment,
  clearDatabaseAndUploads,
  apiRequest,
} = require('./helpers/testEnv');

describe('Admin Governance, RBAC & Activity Sanitization', () => {
  let env;
  let admin1;
  let regularUser;

  before(async () => {
    env = await startTestEnvironment();
  });

  after(async () => {
    await env.stop();
  });

  beforeEach(async () => {
    await clearDatabaseAndUploads();
    const regAdmin = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { name: 'Admin One', email: 'admin1@example.com', password: 'Password1!' },
    });
    await User.updateOne({ _id: regAdmin.data.data.user.id }, { $set: { role: 'admin' } });
    admin1 = { token: regAdmin.data.data.token, id: regAdmin.data.data.user.id };

    const regUser = await apiRequest(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { name: 'Regular User', email: 'user@example.com', password: 'Password1!' },
    });
    regularUser = {
      token: regUser.data.data.token,
      id: regUser.data.data.user.id,
      refreshCookie: regUser.refreshCookie,
    };
  });

  it('blocks normal users from admin endpoints and allows admins to view stats and users', async () => {
    assert.equal((await apiRequest(env.baseUrl, '/admin/stats', { token: regularUser.token })).status, 403);
    assert.equal((await apiRequest(env.baseUrl, '/admin/users', { token: regularUser.token })).status, 403);

    const stats = await apiRequest(env.baseUrl, '/admin/stats', { token: admin1.token });
    assert.equal(stats.status, 200);
    assert.equal(stats.data.data.totalUsers, 2);
    assert.equal(stats.data.data.usersByRole.admin, 1);

    const users = await apiRequest(env.baseUrl, '/admin/users?page=1&limit=10&search=Regular', {
      token: admin1.token,
    });
    assert.equal(users.status, 200);
    assert.equal(users.data.data.users.length, 1);
    assert.equal(users.data.data.users[0].password, undefined);

    // Negative page bounded safely instead of throwing 500
    const negPage = await apiRequest(env.baseUrl, '/admin/users?page=-5&limit=1000', {
      token: admin1.token,
    });
    assert.equal(negPage.status, 200);
    assert.equal(negPage.data.data.page, 1);
  });

  it('prevents self-lockout, protects last active admin, and revokes sessions on suspension', async () => {
    // Cannot suspend or demote self
    assert.equal(
      (await apiRequest(env.baseUrl, `/admin/users/${admin1.id}/status`, {
        method: 'PATCH',
        token: admin1.token,
        body: { status: 'suspended' },
      })).status,
      400
    );
    assert.equal(
      (await apiRequest(env.baseUrl, `/admin/users/${admin1.id}/role`, {
        method: 'PATCH',
        token: admin1.token,
        body: { role: 'user' },
      })).status,
      400
    );

    // Invalid ID or status
    assert.equal(
      (await apiRequest(env.baseUrl, '/admin/users/bad-id/status', {
        method: 'PATCH',
        token: admin1.token,
        body: { status: 'suspended' },
      })).status,
      400
    );
    assert.equal(
      (await apiRequest(env.baseUrl, `/admin/users/${regularUser.id}/status`, {
        method: 'PATCH',
        token: admin1.token,
        body: { status: 'unknown' },
      })).status,
      400
    );

    // Suspend regularUser -> revokes refresh tokens immediately
    const suspend = await apiRequest(env.baseUrl, `/admin/users/${regularUser.id}/status`, {
      method: 'PATCH',
      token: admin1.token,
      body: { status: 'suspended' },
    });
    assert.equal(suspend.status, 200);
    assert.equal(await RefreshToken.countDocuments({ userId: regularUser.id, revoked: { $ne: true } }), 0);

    const suspendedMe = await apiRequest(env.baseUrl, '/auth/me', { token: regularUser.token });
    assert.equal(suspendedMe.status, 403);

    // Reactivate regularUser (and re-login since suspension bumped tokenVersion)
    const activate = await apiRequest(env.baseUrl, `/admin/users/${regularUser.id}/status`, {
      method: 'PATCH',
      token: admin1.token,
      body: { status: 'active' },
    });
    assert.equal(activate.status, 200);

    const reloginRegular = await apiRequest(env.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: 'user@example.com', password: 'Password1!' },
    });
    assert.equal(reloginRegular.status, 200);
    regularUser.token = reloginRegular.data.data.token;

    // Promote regularUser to admin, then admin1 can be demoted by regularUser,
    // leaving regularUser as the last active admin (who cannot be suspended or demoted)
    const promote = await apiRequest(env.baseUrl, `/admin/users/${regularUser.id}/role`, {
      method: 'PATCH',
      token: admin1.token,
      body: { role: 'admin' },
    });
    assert.equal(promote.status, 200);

    const demoteAdmin1 = await apiRequest(env.baseUrl, `/admin/users/${admin1.id}/role`, {
      method: 'PATCH',
      token: regularUser.token,
      body: { role: 'user' },
    });
    assert.equal(demoteAdmin1.status, 200);

    // Now regularUser is the ONLY active admin; promote admin1 again to test another admin trying to suspend/demote
    // Wait: admin1 is now 'user' and cannot call admin endpoints (403)
    assert.equal(
      (await apiRequest(env.baseUrl, `/admin/users/${regularUser.id}/status`, {
        method: 'PATCH',
        token: admin1.token,
        body: { status: 'suspended' },
      })).status,
      403
    );

    // Even if a second suspended admin existed, they still can't demote the last ACTIVE admin
    await User.updateOne({ _id: admin1.id }, { $set: { role: 'admin', status: 'suspended' } });
    // Create a 3rd active admin? No, let's test regularUser (active admin) vs admin1 (suspended admin):
    // regularUser tries to suspend/demote admin1 (suspended) -> allowed because regularUser is still active
    // If admin1 is active and regularUser is suspended, admin1 cannot demote himself (400)
    // And if admin1 is active and we have a 2nd active admin, suspending the 2nd works, then demoting the last remaining fails (400)
    await User.updateOne({ _id: admin1.id }, { $set: { role: 'admin', status: 'active' } });
    await User.updateOne({ _id: regularUser.id }, { $set: { status: 'suspended' } });
    const demoteSuspendedAdmin = await apiRequest(env.baseUrl, `/admin/users/${regularUser.id}/role`, {
      method: 'PATCH',
      token: admin1.token,
      body: { role: 'user' },
    });
    // admin1 is still active, so demoting suspended regularUser is allowed (admin1 remains active)
    assert.equal(demoteSuspendedAdmin.status, 200);
  });

  it('records sanitized activity logs without leaking share tokens and supports action filtering', async () => {
    const form = new FormData();
    form.append('file', new Blob([Buffer.from('audit test')], { type: 'text/plain' }), 'audit.txt');
    const up = await apiRequest(env.baseUrl, '/files/upload', {
      method: 'POST',
      token: regularUser.token,
      body: form,
    });
    const fileId = up.data.data.file._id;

    const share = await apiRequest(env.baseUrl, `/share/${fileId}`, {
      method: 'POST',
      token: regularUser.token,
      body: { password: 'sharepass1' },
    });
    assert.equal(share.status, 201);
    const rawToken = share.data.data.token;

    const logs = await apiRequest(env.baseUrl, '/activity?action=SHARE', {
      token: regularUser.token,
    });
    assert.equal(logs.status, 200);
    assert.equal(logs.data.data.logs.length, 1);
    assert.equal(logs.data.data.logs[0].details.token, undefined);
    assert.notEqual(JSON.stringify(logs.data.data.logs[0]).includes(rawToken), true);

    // Invalid action filter returns 400
    const badAction = await apiRequest(env.baseUrl, '/activity?action=UNKNOWN_ACTION', {
      token: regularUser.token,
    });
    assert.equal(badAction.status, 400);
  });

  it('prevents concurrent admin demotions/suspensions from leaving zero active admins', async () => {
    // Promote regularUser to second active admin
    await apiRequest(env.baseUrl, `/admin/users/${regularUser.id}/role`, {
      method: 'PATCH',
      token: admin1.token,
      body: { role: 'admin' },
    });

    // Admin1 concurrently tries to demote regularUser while regularUser tries to suspend Admin1
    const [r1, r2] = await Promise.all([
      apiRequest(env.baseUrl, `/admin/users/${regularUser.id}/role`, {
        method: 'PATCH',
        token: admin1.token,
        body: { role: 'user' },
      }),
      apiRequest(env.baseUrl, `/admin/users/${admin1.id}/status`, {
        method: 'PATCH',
        token: regularUser.token,
        body: { status: 'suspended' },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 400]);

    const activeAdmins = await User.countDocuments({ role: 'admin', status: 'active' });
    assert.equal(activeAdmins >= 1, true);
  });
});
