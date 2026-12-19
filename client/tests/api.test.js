import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser window shim for Node test environment
const eventTarget = new EventTarget();
globalThis.window = {
  location: { pathname: '/dashboard', href: 'http://localhost:5173/dashboard' },
  addEventListener: eventTarget.addEventListener.bind(eventTarget),
  removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
  dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget),
  URL: {
    createObjectURL: () => 'blob:mock-url',
    revokeObjectURL: () => {},
  },
};

const { default: api, setApiToken, getApiToken, setTokenUpdater, shareAPI } = await import('../src/services/api.js');

const makeAxiosError = (config, status, data, headers = { 'content-type': 'application/json' }) => {
  const err = new Error(`Request failed with status code ${status}`);
  err.config = config;
  err.response = { status, data, headers, config };
  err.isAxiosError = true;
  return err;
};

describe('Frontend Axios API Client & Token Refresh Interceptor', () => {
  beforeEach(() => {
    setApiToken(null);
    setTokenUpdater(null);
  });

  it('manages in-memory token store and notifies updater callback', () => {
    const updates = [];
    setTokenUpdater((tok) => updates.push(tok));

    setApiToken('tok-1');
    assert.equal(getApiToken(), 'tok-1');
    setApiToken('tok-1'); // duplicate does not re-notify
    setApiToken(null);
    assert.deepEqual(updates, ['tok-1', null]);
  });

  it('does NOT trigger token refresh or logout on public /share/ 401 errors and parses blob error JSON', async () => {
    let refreshCalled = 0;
    let logoutDispatched = 0;
    const onLogout = () => { logoutDispatched += 1; };
    window.addEventListener('sv_logout', onLogout);

    api.defaults.adapter = async (config) => {
      if (config.url?.includes('/auth/refresh')) {
        refreshCalled += 1;
      }
      if (config.url?.includes('/share/tok123/download')) {
        const blob = new Blob([JSON.stringify({ success: false, message: 'Incorrect password' })], {
          type: 'application/json',
        });
        throw makeAxiosError(config, 401, blob);
      }
      return { status: 200, data: {}, headers: {}, config };
    };

    try {
      await assert.rejects(
        () => shareAPI.download('tok123', 'secret.txt', 'wrong'),
        (err) => err.response?.status === 401 && err.response?.data?.message === 'Incorrect password'
      );
      assert.equal(refreshCalled, 0);
      assert.equal(logoutDispatched, 0);
    } finally {
      window.removeEventListener('sv_logout', onLogout);
    }
  });

  it('does NOT trigger token refresh on /auth/login 401 errors', async () => {
    let refreshCalled = 0;
    api.defaults.adapter = async (config) => {
      if (config.url?.includes('/auth/refresh')) {
        refreshCalled += 1;
      }
      throw makeAxiosError(config, 401, { success: false, message: 'Invalid email or password' });
    };

    await assert.rejects(() => api.post('/auth/login', { email: 'a@b.com', password: 'bad' }));
    assert.equal(refreshCalled, 0);
  });

  it('refreshes expired access token once across concurrent 401 requests and retries all queued requests', async () => {
    setApiToken('expired-token');
    let refreshCalls = 0;

    api.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return {
          status: 200,
          data: { success: true, data: { token: 'fresh-token' } },
          headers: {},
          config,
        };
      }

      if (config.headers.Authorization === 'Bearer expired-token') {
        throw makeAxiosError(config, 401, { success: false, message: 'Token expired' });
      }

      if (config.headers.Authorization === 'Bearer fresh-token') {
        return {
          status: 200,
          data: { success: true, url: config.url },
          headers: {},
          config,
        };
      }

      throw makeAxiosError(config, 401, { success: false });
    };

    const [r1, r2, r3] = await Promise.all([
      api.get('/files'),
      api.get('/folders'),
      api.get('/activity/analytics'),
    ]);

    assert.equal(refreshCalls, 1);
    assert.equal(getApiToken(), 'fresh-token');
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 200);
  });

  it('retries 409 CONCURRENT_REFRESH once and succeeds', async () => {
    setApiToken('expired-token');
    let refreshCalls = 0;

    api.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        refreshCalls += 1;
        if (refreshCalls === 1) {
          throw makeAxiosError(config, 409, { success: false, code: 'CONCURRENT_REFRESH' });
        }
        return {
          status: 200,
          data: { success: true, data: { token: 'recovered-token' } },
          headers: {},
          config,
        };
      }

      if (config.headers.Authorization === 'Bearer expired-token') {
        throw makeAxiosError(config, 401, { success: false });
      }
      return { status: 200, data: { ok: true }, headers: {}, config };
    };

    const res = await api.get('/files');
    assert.equal(res.status, 200);
    assert.equal(refreshCalls, 2);
    assert.equal(getApiToken(), 'recovered-token');
  });

  it('clears token and emits sv_logout when refresh fails or account is suspended', async () => {
    setApiToken('valid-token');
    let logoutCount = 0;
    const onLogout = () => { logoutCount += 1; };
    window.addEventListener('sv_logout', onLogout);

    try {
      api.defaults.adapter = async (config) => {
        if (config.url === '/auth/refresh') {
          throw makeAxiosError(config, 401, { success: false, message: 'Invalid refresh token' });
        }
        throw makeAxiosError(config, 401, { success: false, message: 'Expired' });
      };

      await assert.rejects(() => api.get('/files'));
      assert.equal(getApiToken(), null);
      assert.equal(logoutCount, 1);

      // Suspended account 403 triggers logout without refresh
      setApiToken('valid-token-2');
      api.defaults.adapter = async (config) => {
        throw makeAxiosError(config, 403, { success: false, code: 'ACCOUNT_SUSPENDED' });
      };
      await assert.rejects(() => api.get('/files'));
      assert.equal(getApiToken(), null);
      assert.equal(logoutCount, 2);
    } finally {
      window.removeEventListener('sv_logout', onLogout);
    }
  });
});
