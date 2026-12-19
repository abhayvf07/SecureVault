import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, '..');

describe('Frontend Route Guards, Theme System & Page Rendering', () => {
  let vite;
  let AuthContext;
  let ThemeProvider;
  let ThemeToggle;
  let ProtectedRoute;
  let AdminRoute;
  let LoginPage;
  let SharedFilePage;
  let DashboardPage;
  let ActivityPage;
  let AdminDashboardPage;
  let Navbar;
  let ConfirmModal;
  let UploadZone;
  let themeUtils;

  before(async () => {
    vite = await createServer({
      root: clientRoot,
      server: { middlewareMode: true, ws: false },
      appType: 'custom',
      logLevel: 'silent',
    });

    ({ AuthContext } = await vite.ssrLoadModule('/src/context/useAuth.js'));
    ({ ThemeProvider } = await vite.ssrLoadModule('/src/context/ThemeContext.jsx'));
    ({ default: ThemeToggle } = await vite.ssrLoadModule('/src/components/ThemeToggle.jsx'));
    ({ default: ProtectedRoute } = await vite.ssrLoadModule('/src/components/ProtectedRoute.jsx'));
    ({ default: AdminRoute } = await vite.ssrLoadModule('/src/components/AdminRoute.jsx'));
    ({ default: LoginPage } = await vite.ssrLoadModule('/src/pages/LoginPage.jsx'));
    ({ default: SharedFilePage } = await vite.ssrLoadModule('/src/pages/SharedFilePage.jsx'));
    ({ default: DashboardPage } = await vite.ssrLoadModule('/src/pages/DashboardPage.jsx'));
    ({ default: ActivityPage } = await vite.ssrLoadModule('/src/pages/ActivityPage.jsx'));
    ({ default: AdminDashboardPage } = await vite.ssrLoadModule('/src/pages/AdminDashboardPage.jsx'));
    ({ default: Navbar } = await vite.ssrLoadModule('/src/components/Navbar.jsx'));
    ({ default: ConfirmModal } = await vite.ssrLoadModule('/src/components/ConfirmModal.jsx'));
    ({ default: UploadZone } = await vite.ssrLoadModule('/src/components/UploadZone.jsx'));
    themeUtils = await vite.ssrLoadModule('/src/utils/theme.js');
  });

  after(async () => {
    if (vite) await vite.close();
  });

  it('ProtectedRoute shows loading state, blocks unauthenticated users, and renders authenticated content', () => {
    const loadingHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { loading: true, isAuthenticated: false, user: null } },
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(ProtectedRoute, null, React.createElement('div', null, 'Secret Dashboard'))
        )
      )
    );
    assert.match(loadingHtml, /Loading\.\.\./);
    assert.doesNotMatch(loadingHtml, /Secret Dashboard/);

    const unauthHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { loading: false, isAuthenticated: false, user: null } },
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/dashboard'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/dashboard',
              element: React.createElement(ProtectedRoute, null, React.createElement('div', null, 'Secret Dashboard')),
            }),
            React.createElement(Route, {
              path: '/login',
              element: React.createElement('div', null, 'Login Redirect Target'),
            })
          )
        )
      )
    );
    assert.doesNotMatch(unauthHtml, /Secret Dashboard/);

    const authedHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { loading: false, isAuthenticated: true, user: { id: '1', role: 'user' } } },
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(ProtectedRoute, null, React.createElement('div', null, 'Secret Dashboard'))
        )
      )
    );
    assert.match(authedHtml, /Secret Dashboard/);
  });

  it('AdminRoute allows only admin users and blocks standard users', () => {
    const standardHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { loading: false, isAuthenticated: true, user: { id: '1', role: 'user' } } },
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/admin'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/admin',
              element: React.createElement(AdminRoute, null, React.createElement('div', null, 'Admin Panel')),
            }),
            React.createElement(Route, {
              path: '/dashboard',
              element: React.createElement('div', null, 'Dashboard Redirect'),
            })
          )
        )
      )
    );
    assert.doesNotMatch(standardHtml, /Admin Panel/);

    const adminHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { loading: false, isAuthenticated: true, user: { id: '1', role: 'admin' } } },
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(AdminRoute, null, React.createElement('div', null, 'Admin Panel'))
        )
      )
    );
    assert.match(adminHtml, /Admin Panel/);
  });

  it('LoginPage and SharedFilePage render expected UI elements and ThemeToggle on public routes', () => {
    const loginHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { initialTheme: 'light' },
        React.createElement(
          AuthContext.Provider,
          { value: { login: async () => {}, register: async () => {} } },
          React.createElement(MemoryRouter, null, React.createElement(LoginPage))
        )
      )
    );
    assert.match(loginHtml, /Welcome back/);
    assert.match(loginHtml, /Sign in/);
    assert.match(loginHtml, /theme-toggle-btn/);
    assert.match(loginHtml, /Switch to dark mode/);

    const sharedHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { initialTheme: 'dark' },
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/shared/sample-token'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: '/shared/:token', element: React.createElement(SharedFilePage) })
          )
        )
      )
    );
    assert.match(sharedHtml, /Loading shared file/);
    assert.match(sharedHtml, /theme-toggle-btn/);
    assert.match(sharedHtml, /Switch to light mode/);
  });

  it('initializes theme from localStorage or OS preference and applies DOM attributes cleanly', () => {
    const prevWindow = globalThis.window;
    const prevDoc = globalThis.document;
    const storage = new Map();
    let lightPreference = true;
    const classSet = new Set();
    let themeMeta = 'dark-initial';

    globalThis.window = {
      localStorage: {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, v),
      },
      matchMedia: (q) => ({
        matches: q.includes('light') ? lightPreference : false,
      }),
    };
    globalThis.document = {
      documentElement: {
        dataset: {},
        style: {},
        classList: {
          toggle: (name, force) => {
            if (force) classSet.add(name);
            else classSet.delete(name);
          },
        },
      },
      querySelector: () => ({
        setAttribute: (_name, val) => {
          themeMeta = val;
        },
      }),
    };

    try {
      // First visit respects OS preference
      assert.equal(themeUtils.getInitialTheme(), 'light');
      lightPreference = false;
      assert.equal(themeUtils.getInitialTheme(), 'dark');

      // Explicit preference overrides OS preference
      storage.set(themeUtils.THEME_STORAGE_KEY, 'light');
      assert.equal(themeUtils.getInitialTheme(), 'light');

      themeUtils.applyThemeToDocument('light');
      assert.equal(globalThis.document.documentElement.dataset.theme, 'light');
      assert.equal(classSet.has('dark'), false);
      assert.equal(themeMeta, '#F5F7FB');

      themeUtils.applyThemeToDocument('dark');
      assert.equal(globalThis.document.documentElement.dataset.theme, 'dark');
      assert.equal(classSet.has('dark'), true);
      assert.equal(themeMeta, '#0B1120');
    } finally {
      globalThis.window = prevWindow;
      globalThis.document = prevDoc;
    }
  });

  it('ThemeToggle reflects active ThemeProvider state with accessible labels', () => {
    const darkToggle = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { initialTheme: 'dark' },
        React.createElement(ThemeToggle, { showLabel: true })
      )
    );
    assert.match(darkToggle, /Switch to light mode/);
    assert.match(darkToggle, /aria-pressed="true"/);

    const lightToggle = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { initialTheme: 'light' },
        React.createElement(ThemeToggle, { showLabel: true })
      )
    );
    assert.match(lightToggle, /Switch to dark mode/);
    assert.match(lightToggle, /aria-pressed="false"/);
  });

  it('Navbar, DashboardPage, ActivityPage, AdminDashboardPage, UploadZone, and ConfirmModal render accessible structure', () => {
    const adminAuth = {
      loading: false,
      isAuthenticated: true,
      user: { id: 'admin-1', name: 'Test Admin', email: 'admin@example.com', role: 'admin' },
      logout: async () => {},
    };

    const navbarHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { initialTheme: 'light' },
        React.createElement(
          AuthContext.Provider,
          { value: adminAuth },
          React.createElement(
            MemoryRouter,
            { initialEntries: ['/dashboard'] },
            React.createElement(Navbar, { searchQuery: '', onSearchChange: () => {}, showSearch: true })
          )
        )
      )
    );
    assert.match(navbarHtml, /id="app-navbar"/);
    assert.match(navbarHtml, /id="theme-toggle-btn"/);
    assert.match(navbarHtml, /id="search-input"/);
    assert.match(navbarHtml, /Admin/);

    const dashHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { initialTheme: 'light' },
        React.createElement(
          AuthContext.Provider,
          { value: adminAuth },
          React.createElement(MemoryRouter, { initialEntries: ['/dashboard'] }, React.createElement(DashboardPage))
        )
      )
    );
    assert.match(dashHtml, /My Vault/);
    assert.match(dashHtml, /id="upload-zone"/);

    const activityHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { initialTheme: 'dark' },
        React.createElement(
          AuthContext.Provider,
          { value: adminAuth },
          React.createElement(MemoryRouter, { initialEntries: ['/activity'] }, React.createElement(ActivityPage))
        )
      )
    );
    assert.match(activityHtml, /Activity History/);

    const adminHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { initialTheme: 'light' },
        React.createElement(
          AuthContext.Provider,
          { value: adminAuth },
          React.createElement(MemoryRouter, { initialEntries: ['/admin'] }, React.createElement(AdminDashboardPage))
        )
      )
    );
    assert.match(adminHtml, /Admin Dashboard/);
    assert.match(adminHtml, /User Management/);

    const uploadHtml = renderToStaticMarkup(
      React.createElement(UploadZone, { folderId: null, onUploadComplete: () => {}, maxFileSize: 5 * 1024 * 1024 })
    );
    assert.match(uploadHtml, /Drop your files here/);
    assert.match(uploadHtml, /up to 5 MB per file/);

    const modalHtml = renderToStaticMarkup(
      React.createElement(ConfirmModal, {
        isOpen: true,
        title: 'Delete Item',
        message: 'Confirm action',
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    assert.match(modalHtml, /role="dialog"/);
    assert.match(modalHtml, /aria-modal="true"/);
  });

  it('configures global Toaster notifications at top-left in App.jsx', async () => {
    const appSource = await fs.readFile(path.join(clientRoot, 'src/App.jsx'), 'utf8');
    assert.match(appSource, /position="top-left"/);
    assert.doesNotMatch(appSource, /position="top-right"/);
  });
});
