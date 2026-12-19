# SecureVault (FileVault)

A full-stack cloud file storage and sharing platform built on the **MERN** stack (MongoDB, Express.js, React, Node.js) with Tailwind CSS v4. Designed with a security-first backend and a clean Dark/Light SaaS interface, SecureVault supports JWT access tokens kept strictly in memory, `httpOnly` refresh-token rotation with family reuse detection, multi-layer file validation (extension, MIME, magic-byte, UTF-8, and SVG inspection), private authenticated Cloudinary or local disk storage, atomic per-user storage quotas with durable recovery, reference-counted download locking, owner-revocable share links, activity auditing, storage analytics, and Role-Based Access Control (RBAC).

---

## Table of Contents

- [Why I Built This](#why-i-built-this)
- [Key Things I Built Into This](#key-things-i-built-into-this)
- [Features](#features)
  - [Authentication & Session Security](#authentication--session-security)
  - [File Management & Validation](#file-management--validation)
  - [Folders, Search & Organization](#folders-search--organization)
  - [Link Sharing & Revocation](#link-sharing--revocation)
  - [Activity Auditing & Storage Analytics](#activity-auditing--storage-analytics)
  - [UI/UX & Theme System](#uiux--theme-system)
  - [Admin Governance & Privacy Safeguards](#admin-governance--privacy-safeguards)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [System Design & Architecture](#system-design--architecture)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [API Overview](#api-overview)
- [Database Models](#database-models)
- [Security Features](#security-features)
- [Storage Accounting, Concurrency & Recovery Architecture](#storage-accounting-concurrency--recovery-architecture)
- [Automated Testing, CI & Scripts](#automated-testing-ci--scripts)
- [Common Problems and Fixes](#common-problems-and-fixes)
- [Screenshots](#screenshots)
- [Implemented & Future Improvements](#implemented--future-improvements)
- [Contributing](#contributing)
- [Author](#author)

---

## Why I Built This

Cloud storage applications often look straightforward on the surface — upload a file, list it, and generate a share URL — until you start handling real engineering edge cases: spoofed MIME types, malicious SVGs, stolen refresh cookies, concurrent delete-vs-download races, quota drift during failed uploads or server restarts, and private cloud URLs leaking directly to anyone with the link.

Building SecureVault pushed me far beyond CRUD endpoints into production-minded backend reliability and frontend craft: memory-only JWT handling with silent refresh queuing, binary magic-byte inspection, authenticated Cloudinary streaming, crash-recoverable MongoDB quota accounting, accessibility-first modals and keyboard navigation, and a cohesive Dark/Light theme system backed by automated integration and frontend tests.

---

## Key Things I Built Into This

- JWT access-token authentication stored in React memory only, paired with SHA-256 hashed `httpOnly` refresh-token rotation, family reuse detection, and a 3-second concurrent refresh grace window
- Multi-layer file ingestion pipeline blocking dangerous extensions, verifying magic bytes (`file-type`), validating full UTF-8 text/CSV files, and scanning SVGs against XSS payloads
- Dual storage facade supporting path-traversal-guarded local disk storage or Cloudinary `type: 'authenticated'` private delivery streamed through signed backend URLs
- Crash-recoverable per-user storage quota engine using expiring reservations, durable `committedOps` idempotency, `storageCommitted` coordination, and `pendingStorageReleases` markers with optimistic version reconciliation
- Atomic file deletion lifecycle (`claimed` -> `storage_deleted` -> metadata cleanup -> quota release) paired with reference-counted `activeDownloads` locking and startup recovery
- Owner-controlled sharing links with optional bcrypt password protection, expiration timestamps, atomic `downloadLimit` counters, and instant revocation
- Complete Light & Dark UI design system in React 19 + Tailwind CSS 4 with OS preference detection, anti-FOUC initialization, subtle SVG background patterns, accessible dialogs, and navbar-aware top-left notifications
- Automated Node test suites (`server` integration suite against isolated `mongod` + `client` SSR/API suites) running cleanly in GitHub Actions CI

---

## Features

### Authentication & Session Security

- Register and log in with Zod-validated inputs and bcrypt password hashing (12 salt rounds for users, 10 rounds for share passwords)
- Strict account complexity enforcement (8–72 characters: uppercase, lowercase, number, and special character)
- Short-lived JWT access tokens (`15m` default) stored strictly in React memory (`AuthContext` + `api.js`), never in `localStorage` or `sessionStorage`
- Long-lived refresh tokens (256-bit random values, SHA-256 hashed in `RefreshToken`, delivered via `httpOnly` cookies) with single-use rotation, reuse detection revoking entire families, and `3s` concurrent multi-tab grace window (`409 CONCURRENT_REFRESH`)
- `tokenVersion` enforcement on both access protection and refresh issuance (including backward-compatible handling for legacy records missing `tokenVersion`)
- Origin/Referer CSRF verification on cookie-authenticated routes (`/api/auth/refresh`, `/api/auth/logout`)
- Axios response interceptor queuing concurrent `401` calls behind a single refresh request, with immediate logout redirect when suspended or disabled mid-session

### File Management & Validation

- Multi-file drag-and-drop and click-to-browse uploads with real Axios upload progress percentages
- Rejects zero-byte files, oversized files (configurable `MAX_FILE_SIZE`, default `5 MiB`), invalid paths/control characters, missing extensions, and 28 blocked executable/script extensions
- Strict 16-MIME-type allowlist with extension matching, `file-type` magic-byte inspection, full-stream UTF-8 validation (`text/plain`, `text/csv`), and SVG active-content filtering
- In-app preview viewer supporting images (including SVGs rendered inside `<img>` tags), PDFs (`<iframe>`), and plain text (`<pre>`) with automatic object-URL revocation
- Inline rename, move across folders, copy (duplicating storage with quota enforcement), download, and delete
- Strict API serialization removing internal `filePath`, `publicId`, and UUID disk filenames from JSON responses, plus safe `Content-Disposition`, `nosniff`, and sandboxed `Content-Security-Policy` headers on downloads

### Folders, Search & Organization

- Single-level folder creation, sidebar navigation, deletion (moves contained files cleanly back to root), and touch/keyboard accessible controls
- Single MongoDB aggregation (`$lookup` sub-pipeline with `$count`) computing per-folder file counts without loading file document arrays
- Debounced filename search (`300ms`), file category filters (`All`, `Images`, `PDFs`, `Docs`), sort controls (date, name A–Z/Z–A, size), and server-driven pagination

### Link Sharing & Revocation

- Generate unique UUID v4 public share links (`POST /api/share/:fileId`)
- Optional access controls: expiration in hours (`1–8760`), bcrypt password (`4–72` chars), and maximum download limit (`1–10000`)
- View active links per file, copy generated share URLs, and revoke links immediately (`PATCH /api/share/:linkId/revoke`)
- Dedicated public recipient page (`/shared/:token`) showing file metadata, active restrictions, password prompt with show/hide toggle, and specific invalid/expired/revoked/limit-reached feedback
- Dedicated rate limiter (`15 req / 15m`) on password-protected shared downloads

### Activity Auditing & Storage Analytics

- Full account activity feed (`/activity`) recording 17 operational actions (`UPLOAD`, `DOWNLOAD`, `DELETE`, `RENAME`, `MOVE`, `COPY`, `SHARE`, `REVOKE_SHARE`, folder changes, password changes, login/register, and admin status/role actions)
- Automatic sensitive-key redaction in `ActivityLog` details (never stores raw passwords, tokens, `filePath`, or `publicId`)
- Filterable activity timeline with action badges, category icons, and pagination
- Dashboard analytics widget displaying real-time storage usage against backend-configured quota (`MAX_USER_STORAGE`), threshold status colors (`< 75%` indigo, `75–94%` amber, `>= 95%` red), MIME type breakdown, and recent actions

### UI/UX & Theme System

- Complete Light and Dark theme system via `ThemeContext` + semantic CSS variables in `index.css`
- Respects OS color-scheme preference on first visit, persists explicit selections in `localStorage['securevault-theme']`, and prevents FOUC with an inline pre-paint script in `index.html`
- Accessible `ThemeToggle` available across authenticated navbar, login/registration pages, mobile drawer, and public `/shared/:token` routes
- Lightweight local SVG background patterns (`auth`, `dashboard`, `sharing`, `activity`) rendered with subtle masked opacity and `aria-hidden="true"`
- Top-left popup toast notifications dynamically positioned below the sticky navbar via `ResizeObserver`
- Focus-trapping `Modal` primitive (`role="dialog"`, `aria-modal="true"`, Escape handling, scroll lock, trigger focus return) and `prefers-reduced-motion` support

### Admin Governance & Privacy Safeguards

- Platform overview stats (`Total Users`, `Total Files`, `Storage Used`, `Admins`) and paginated user search
- Suspend, activate, promote, or demote accounts with confirmation dialogs
- Self-targeting protection and `LAST_ADMIN_PROTECTION` preventing the final active administrator from being demoted or suspended
- Automatic session & refresh-token revocation upon suspension/disablement
- **Strict user privacy:** administrators cannot list, preview, download, or delete user files

---

## Tech Stack

### Frontend (`client/`)

| Technology          | Version  | Purpose                                                  |
| ------------------- | -------- | -------------------------------------------------------- |
| React & React DOM   | ^19.2.4  | UI components, routing, and context state                |
| Vite                | ^8.0.1   | Dev server, production bundler, and SSR test loader      |
| Tailwind CSS        | ^4.2.2   | Styling + `@tailwindcss/vite` & `@theme inline` tokens   |
| React Router DOM    | ^7.13.2  | Client-side routing and `ProtectedRoute` / `AdminRoute`  |
| Axios               | ^1.14.0  | HTTP client, scoped `401` refresh queue, blob parsing    |
| Lucide React        | ^1.7.0   | Consistent outline SVG iconography                       |
| React Hot Toast     | ^2.6.0   | Top-left navbar-aware toast notifications                |
| ESLint              | ^9.39.4  | Flat ESLint rules for React hooks & refresh hygiene      |

### Backend (`server/`)

| Technology         | Version  | Purpose                                                        |
| ------------------ | -------- | -------------------------------------------------------------- |
| Node.js            | >=18.0.0 | Server runtime (CI tested on Node 20; native `node --test`)    |
| Express.js         | ^4.21.0  | REST API framework                                             |
| Mongoose           | ^8.6.0   | MongoDB ODM, aggregations, atomic updates & indexes            |
| jsonwebtoken       | ^9.0.2   | Signed JWT access tokens                                       |
| bcryptjs           | ^2.4.3   | Password hashing for user credentials and share links          |
| Zod                | ^3.23.8  | Strict schema validation & mass-assignment stripping           |
| Multer             | ^2.0.0   | Multipart upload streaming to temp storage                     |
| file-type          | ^19.0.0  | Magic-byte binary signature inspection                         |
| Cloudinary         | ^2.10.0  | Optional private (`type: 'authenticated'`) cloud storage SDK   |
| Helmet             | ^7.1.0   | HTTP security headers                                          |
| express-rate-limit | ^7.4.0   | Per-endpoint IP rate limiting                                  |
| cors               | ^2.8.6   | Origin allowlist with credentials support                      |
| cookie-parser      | ^1.4.6   | `httpOnly` cookie parsing                                      |
| uuid               | ^9.0.0   | Random UUID v4 disk filenames and share tokens                 |
| dotenv             | ^16.4.5  | Environment variable loading                                   |

---

## Project Structure

```text
SecureVault/
├── .github/workflows/
│   └── ci.yml                          # GitHub Actions CI (MongoDB 7, backend tests, ESLint, frontend tests & build)
├── .gitignore                          # Excludes node_modules, .env files, uploads/*, dist/, logs, caches, *.zip
├── README.md                           # Project documentation
├── Screenshots/                        # Updated Dark, Light, Modal, Public & Mobile screenshots
│   ├── activity-dark.png
│   ├── activity-light.png
│   ├── admin-dashboard-dark.png
│   ├── admin-dashboard-light.png
│   ├── dashboard-dark.png
│   ├── dashboard-light.png
│   ├── mobile-dashboard.png
│   ├── mobile-navigation.png
│   ├── share-modal-dark.png
│   ├── share-modal-light.png
│   ├── shared-file-dark.png
│   ├── shared-file-light.png
│   ├── sign-in-dark.png
│   ├── sign-in-light.png
│   ├── sign-up-dark.png
│   └── sign-up-light.png
│
├── client/                             # React 19 + Vite + Tailwind CSS v4 frontend
│   ├── public/
│   │   └── favicon.svg
│   ├── src/
│   │   ├── assets/backgrounds/         # Lightweight local decorative SVG patterns
│   │   │   ├── activity-network-pattern.svg
│   │   │   ├── auth-storage-pattern.svg
│   │   │   ├── dashboard-file-pattern.svg
│   │   │   └── secure-sharing-pattern.svg
│   │   ├── components/
│   │   │   ├── AdminRoute.jsx          # Admin role route guard
│   │   │   ├── AnalyticsPanel.jsx      # Storage quota bar, MIME category breakdown & recent activity
│   │   │   ├── BackgroundPattern.jsx   # Theme-aware aria-hidden SVG pattern backdrop
│   │   │   ├── ChangePasswordModal.jsx # Accessible password update modal with strength checklist
│   │   │   ├── ConfirmModal.jsx        # Accessible confirmation dialog for destructive/admin actions
│   │   │   ├── ContextMenu.jsx         # Floating file menu with edge clamping and Move/Copy submenus
│   │   │   ├── FileCard.jsx            # File card, inline rename, preview trigger & Share modal
│   │   │   ├── FileIcon.jsx            # Category icon & tinted container component
│   │   │   ├── FolderList.jsx          # Desktop sidebar & mobile drawer for flat folders
│   │   │   ├── Modal.jsx               # Accessible dialog wrapper (focus trap, Escape, scroll lock)
│   │   │   ├── Navbar.jsx              # Sticky header with nav, search, ThemeToggle, user menu & drawer
│   │   │   ├── PreviewModal.jsx        # In-app image, PDF, and plain-text preview viewer
│   │   │   ├── ProtectedRoute.jsx      # Authentication route guard
│   │   │   ├── SkeletonLoader.jsx      # Theme-aware shimmer skeletons across all views
│   │   │   └── UploadZone.jsx          # Drag-and-drop & keyboard-accessible upload area
│   │   ├── context/
│   │   │   ├── AuthContext.jsx         # Memory-only token state, silent restore & sv_logout sync
│   │   │   ├── ThemeContext.jsx        # Dark/Light state & OS preference synchronization
│   │   │   ├── useAuth.js
│   │   │   └── useTheme.js
│   │   ├── pages/
│   │   │   ├── ActivityPage.jsx        # Filterable account audit timeline
│   │   │   ├── AdminDashboardPage.jsx  # Platform stats & user moderation panel
│   │   │   ├── DashboardPage.jsx       # Main workspace combining folders, analytics, upload & files
│   │   │   ├── LoginPage.jsx           # Two-column Sign In / Create Account view
│   │   │   └── SharedFilePage.jsx      # Public download page for shared links
│   │   ├── services/
│   │   │   └── api.js                  # Axios instance, refresh queue & API helpers
│   │   ├── utils/
│   │   │   ├── fileTypeMeta.js         # Shared MIME category icon & color mapping
│   │   │   └── theme.js                # Storage key, initial theme detection & DOM sync
│   │   ├── App.jsx                     # Providers, routes & top-left NotificationToaster
│   │   ├── index.css                   # Centralized Dark/Light tokens, primitives & animations
│   │   └── main.jsx
│   ├── tests/
│   │   ├── api.test.js                 # Refresh queue, CONCURRENT_REFRESH retry, share 401 & blob tests
│   │   └── components.test.js          # Route guards, theme initialization/toggle & page SSR checks
│   ├── .env.example
│   ├── eslint.config.js
│   ├── index.html                      # Title, meta description, favicon & pre-paint theme script
│   ├── package.json
│   └── vite.config.js
│
└── server/                             # Node.js + Express + Mongoose backend
    ├── config/
    │   └── env.js                      # Centralized startup & runtime environment validation
    ├── controllers/
    │   ├── activityController.js
    │   ├── adminController.js
    │   ├── authController.js
    │   ├── fileController.js
    │   ├── folderController.js
    │   └── shareController.js
    ├── middleware/
    │   ├── auth.js                     # JWT, account status & tokenVersion protection + requireAdmin
    │   ├── csrf.js                     # Origin/Referer CSRF verification for cookie routes
    │   ├── errorHandler.js             # Sanitized centralized error handler with codes
    │   ├── upload.js                   # Multer + filename, extension, MIME, magic-byte, UTF-8 & SVG checks
    │   └── validate.js                 # Zod schema & ObjectId parameter validators
    ├── models/
    │   ├── ActivityLog.js
    │   ├── File.js
    │   ├── Folder.js
    │   ├── RefreshToken.js
    │   ├── SharedLink.js
    │   └── User.js
    ├── routes/
    │   ├── activityRoutes.js
    │   ├── adminRoutes.js
    │   ├── authRoutes.js
    │   ├── fileRoutes.js
    │   ├── folderRoutes.js
    │   └── shareRoutes.js
    ├── scripts/
    │   ├── createAdmin.js              # CLI-only initial administrator promotion
    │   └── migrateCloudinaryAuth.js    # Safe dry-run/apply legacy Cloudinary asset migration
    ├── services/
    │   ├── activityService.js          # Sanitized best-effort activity logger
    │   ├── quotaService.js             # Reservations, durable commits/releases, locks & crash recovery
    │   └── uploadService.js            # Local disk & authenticated Cloudinary facade
    ├── tests/
    │   ├── helpers/testEnv.js          # Isolated temp mongod & os.tmpdir() uploads harness
    │   ├── admin.test.js
    │   ├── auth.test.js
    │   ├── files.test.js
    │   ├── folders.test.js
    │   └── share.test.js
    ├── uploads/
    │   └── .gitkeep                    # Ephemeral local storage directory (contents gitignored)
    ├── utils/
    │   ├── escapeRegex.js
    │   ├── fileSerializer.js           # Strips internal storage metadata & sets download headers
    │   ├── generateToken.js
    │   ├── logger.js
    │   ├── streamRemoteFile.js         # HTTPS + Cloudinary-only host streaming proxy
    │   └── timeParser.js
    ├── .env.example
    ├── app.js                          # Express app factory, CORS, Helmet, limiters & routes
    ├── package.json
    └── server.js                       # Env checks, DB connect, startup recovery & graceful shutdown
```

---

## System Design & Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│                         CLIENT (React 19 + Vite)                         │
│                                                                          │
│   AuthContext (in-memory JWT) ←→ Axios (queued refresh & blob errors)    │
│   ThemeContext (Dark/Light tokens + pre-paint init + localStorage sync)  │
│   Routes: /login, /dashboard, /activity, /admin, /shared/:token          │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │ HTTPS / REST + httpOnly Cookie
┌────────────────────────────────────▼─────────────────────────────────────┐
│                          SERVER (Express.js API)                         │
│                                                                          │
│   Pipeline: CORS → Helmet → Rate Limiters → JSON/Cookie Parser           │
│             → CSRF Origin Check → Zod Validation → JWT/RBAC Auth         │
│             → Upload Validation (Multer + file-type + UTF-8/SVG scan)    │
│                                                                          │
│   Controllers → QuotaService / UploadService / ActivityService           │
└──────────────┬───────────────────────────────────────┬───────────────────┘
               │                                       │
    ┌──────────▼──────────┐                 ┌──────────▼──────────────┐
    │   MongoDB (6 Models)│                 │     Storage Backend     │
    │   Metadata, Tokens, │                 │  Local Disk (/uploads)  │
    │   Quotas & Recovery │                 │  or Cloudinary (auth)   │
    └─────────────────────┘                 └─────────────────────────┘
```

- **Frontend Workspace Layer:** `AuthContext` restores sessions silently on startup via `POST /api/auth/refresh` and listens for `sv_logout` events across interceptors. `ThemeContext` coordinates `[data-theme]` tokens cleanly across public and protected pages without altering credential storage.
- **Security & Validation Middleware:** Every request passes Helmet headers, strict CORS allowlists, endpoint rate limiters, Zod schema parsing, `protect` (`status: 'active'` + `tokenVersion`), and `verifyCookieOrigin` on cookie-auth routes. Uploaded files undergo synchronous filename, extension, MIME, binary signature, UTF-8, and SVG active-content verification before any permanent storage call.
- **Storage Abstraction (`uploadService.js`):** Supports zero-config local disk storage (`server/uploads/` with canonical path checks) or optional Cloudinary storage using `type: 'authenticated'`. Authenticated downloads generate short-lived signed download URLs on demand and stream bytes server-side through `streamRemoteFile.js` without exposing internal asset URLs.
- **Accounting & Deletion Recovery (`quotaService.js`):** Reservations, durable commitments, download locks, deletion staging, and post-metadata quota markers coordinate storage consistency inside MongoDB without requiring external queues or Redis.

---

## Getting Started

### Prerequisites

- **Node.js** `>=18.0.0` (recommended: Node `20+`)
- **MongoDB** (local MongoDB Community Server or MongoDB Atlas)
- **Cloudinary** account (optional — only needed if storing files in the cloud instead of local disk)

### 1. Clone the repository

```bash
git clone https://github.com/abhayvf07/SecureVault.git
cd SecureVault
```

### 2. Backend setup

```bash
cd server
npm ci
cp .env.example .env
```

Edit `server/.env` with your local `MONGO_URI`, strong 32+ character `JWT_SECRET`, and `CLIENT_URL=http://localhost:5173`.

Start the backend server:

```bash
npm run dev     # development (nodemon)
npm start       # production
```

The API listens on `http://localhost:5000` (`http://localhost:5000/api/health`).

### 3. Frontend setup

```bash
cd ../client
npm ci
cp .env.example .env
```

Ensure `client/.env` contains:

```env
VITE_API_URL=http://localhost:5000/api
```

Start the frontend:

```bash
npm run dev      # development — http://localhost:5173
npm run build    # production bundle → client/dist/
npm run preview  # preview the production build locally
```

### 4. Promote an initial Admin (optional)

Register a normal account through the UI first, then promote it from the CLI:

```bash
cd server
node scripts/createAdmin.js your@email.com
```

---

## Environment Variables

### `server/.env`

| Variable                   | Required | Default                   | Description                                                                        |
| -------------------------- | -------- | ------------------------- | ---------------------------------------------------------------------------------- |
| `PORT`                     | No       | `5000`                    | HTTP server port                                                                   |
| `NODE_ENV`                 | No       | `development`             | `development`, `production`, or `test`                                             |
| `MONGO_URI`                | Yes      | `mongodb://127.0.0.1:27017/securevault` (dev) | MongoDB connection string (`MONGO_URI` required in production)         |
| `JWT_SECRET`               | Yes      | —                         | Signing secret (32+ chars required in production)                                  |
| `JWT_ACCESS_EXPIRES_IN`    | No       | `15m`                     | Access token lifetime                                                              |
| `JWT_REFRESH_EXPIRES_IN`   | No       | `7d`                      | Refresh token & cookie lifetime                                                    |
| `MAX_FILE_SIZE`            | No       | `5242880`                 | Max file upload size in bytes (`5 MiB` default)                                    |
| `MAX_USER_STORAGE`         | No       | `104857600`               | Per-user storage quota in bytes (`100 MiB` default)                                |
| `CLIENT_URL`               | Prod Yes | `http://localhost:5173`   | Comma-separated allowed frontend origin(s) for CORS & CSRF checks (no `*`)         |
| `COOKIE_SAME_SITE`         | No       | `strict` (prod) / `lax` (dev) | Cookie `SameSite` policy (`none` required for cross-site HTTPS hosting)        |
| `TRUST_PROXY`              | No       | `1` (prod) / `false` (dev)| Express `trust proxy` setting behind reverse proxies                               |
| `CLOUDINARY_CLOUD_NAME`    | No       | —                         | Cloudinary cloud name (must set all 3 `CLOUDINARY_*` vars together or leave empty) |
| `CLOUDINARY_API_KEY`       | No       | —                         | Cloudinary API key                                                                 |
| `CLOUDINARY_API_SECRET`    | No       | —                         | Cloudinary API secret                                                              |
| `CLOUDINARY_LOCAL_FALLBACK`| No       | `false`                   | Explicit fallback to local disk if Cloudinary fails (`false` recommended)          |

### `client/.env`

| Variable       | Required | Default                     | Description          |
| -------------- | -------- | --------------------------- | -------------------- |
| `VITE_API_URL` | Yes      | `http://localhost:5000/api` | Backend REST API URL |

---

## API Overview

### Health (`/api/health`)

| Method | Endpoint      | Access | Description                                                      |
| ------ | ------------- | ------ | ---------------------------------------------------------------- |
| GET    | `/api/health` | Public | DB readiness (`200`/`503`), `maxFileSize`, and `maxUserStorage`  |

### Auth (`/api/auth`)

| Method | Endpoint                    | Access        | Description                                              |
| ------ | --------------------------- | ------------- | -------------------------------------------------------- |
| POST   | `/api/auth/register`        | Public        | Register account (password complexity & 72-byte check)   |
| POST   | `/api/auth/login`           | Public        | Login and issue access token + refresh cookie            |
| POST   | `/api/auth/refresh`         | Cookie + CSRF | Rotate refresh token & issue fresh access token          |
| POST   | `/api/auth/logout`          | Cookie + CSRF | Revoke refresh token family & clear cookie               |
| GET    | `/api/auth/me`              | Protected     | Return authenticated user profile                        |
| PUT    | `/api/auth/change-password` | Protected     | Verify current password, bump `tokenVersion` & re-issue  |

### Files (`/api/files`)

| Method | Endpoint                  | Access    | Description                                                            |
| ------ | ------------------------- | --------- | ---------------------------------------------------------------------- |
| POST   | `/api/files/upload`       | Protected | Multipart upload (`file`, optional owned `folderId`)                   |
| GET    | `/api/files`              | Protected | Paginated list (`?page`, `?limit` max 50, `?folderId`, `?search`, `?type`, `?sort`) |
| GET    | `/api/files/download/:id` | Protected | Download with `activeDownloads` lock & safe headers                    |
| PUT    | `/api/files/:id/rename`   | Protected | Rename owned file (`{ newName }`)                                      |
| PUT    | `/api/files/:id/move`     | Protected | Move owned file (`{ folderId: string \| null }`)                       |
| POST   | `/api/files/:id/copy`     | Protected | Duplicate physical file & metadata (`{ folderId? }`)                   |
| DELETE | `/api/files/:id`          | Protected | Staged atomic deletion (blocked `409` if `activeDownloads > 0`)        |

### Folders (`/api/folders`)

| Method | Endpoint           | Access    | Description                                         |
| ------ | ------------------ | --------- | --------------------------------------------------- |
| POST   | `/api/folders`     | Protected | Create flat folder (`{ name }`)                     |
| GET    | `/api/folders`     | Protected | List user folders with aggregated `fileCount`       |
| DELETE | `/api/folders/:id` | Protected | Delete folder and relocate contained files to root  |

### Share (`/api/share`)

| Method | Endpoint                 | Access    | Description                                                  |
| ------ | ------------------------ | --------- | ------------------------------------------------------------ |
| POST   | `/api/share/:fileId`     | Protected | Create share link (`expiryHours?`, `password?`, `downloadLimit?`) |
| GET    | `/api/share/file/:fileId`| Protected | List owner's active share links for a file                   |
| PATCH  | `/api/share/:linkId/revoke` | Protected | Revoke share link (`DELETE /api/share/:linkId` alias)     |
| GET    | `/api/share/:token/info` | Public    | Fetch sanitized shared-file metadata & access flags          |
| POST   | `/api/share/:token/download` | Public | Download shared file (`{ password? }`) with atomic limit    |

### Activity (`/api/activity`) & Admin (`/api/admin`)

| Method | Endpoint                       | Access    | Description                                          |
| ------ | ------------------------------ | --------- | ---------------------------------------------------- |
| GET    | `/api/activity`                | Protected | Paginated activity logs (`?page`, `?limit`, `?action`) |
| GET    | `/api/activity/analytics`      | Protected | Storage totals, quota, MIME categories, 7-day trend  |
| GET    | `/api/admin/stats`             | Admin     | Platform user, file, and storage totals              |
| GET    | `/api/admin/users`             | Admin     | Paginated user search (`?page`, `?limit`, `?search`) |
| PATCH  | `/api/admin/users/:id/status`  | Admin     | Update `active`/`suspended`/`disabled` & revoke auth |
| PATCH  | `/api/admin/users/:id/role`    | Admin     | Update `user`/`admin` with last-admin protection     |

### Rate Limits

| Scope             | Limit       | Applies To                           |
| ----------------- | ----------- | ------------------------------------ |
| Auth attempts     | 10 / 15 min | `/api/auth/login`, `/api/auth/register` |
| Token refresh     | 60 / 15 min | `/api/auth/refresh`                  |
| Share downloads   | 15 / 15 min | `/api/share/:token/download`         |
| File upload/copy  | 15 / 1 min  | `/api/files/upload`, `/api/files/:id/copy` |
| General API       | 200 / 15 min| All `/api/` endpoints                |

---

## Database Models

### User

| Field                    | Type    | Default    | Details                                                   |
| ------------------------ | ------- | ---------- | --------------------------------------------------------- |
| `name`                   | String  | —          | Required, trimmed, max 50 chars                           |
| `email`                  | String  | —          | Required, unique, lowercase regex validated               |
| `password`               | String  | —          | Required, `select: false`, bcrypt hashed (12 rounds)      |
| `role`                   | String  | `"user"`   | enum: `user`, `admin`                                     |
| `status`                 | String  | `"active"` | enum: `active`, `suspended`, `disabled`                   |
| `tokenVersion`           | Number  | `0`        | Incremented on password change / suspension / disablement |
| `storageUsed`            | Number  | `0`        | Committed used storage in bytes (`min: 0`)                |
| `storageVersion`         | Number  | `0`        | Optimistic concurrency lock counter for reconciliation    |
| `storageInitialized`     | Boolean | `false`    | Marks lazy quota migration from actual `File` docs        |
| `storageReservations`    | Array   | `[]`       | Active expiring `{ id, bytes, expiresAt }` reservations   |
| `committedOps`           | Array   | `[]`       | Bounded `{ id, committedAt }` log (`$slice: -200`)        |
| `pendingStorageReleases` | Array   | `[]`       | Durable `{ fileId, bytes, createdAt }` deletion markers   |

**Indexes:** `{ email: 1 }` (**unique**), `{ createdAt: -1 }`, `{ role: 1, status: 1 }`

### RefreshToken

| Field          | Type     | Default | Details                                               |
| -------------- | -------- | ------- | ----------------------------------------------------- |
| `userId`       | ObjectId | —       | ref: `User` (indexed)                                 |
| `tokenHash`    | String   | —       | Unique SHA-256 hash of refresh token                  |
| `family`       | String   | —       | Session family UUID (indexed)                         |
| `used`         | Boolean  | `false` | Flipped atomically on rotation                        |
| `revoked`      | Boolean  | `false` | Invalidates active token or family                    |
| `tokenVersion` | Number   | `0`     | Checked against `User.tokenVersion` to prevent resurrection |
| `expiresAt`    | Date     | —       | Auto-cleaned via MongoDB TTL index                    |

**Indexes:** `{ tokenHash: 1 }` (**unique**), `{ userId: 1 }`, `{ family: 1 }`, `{ expiresAt: 1 }` (`expireAfterSeconds: 0` TTL)

### File

| Field                               | Type     | Default     | Details                                                       |
| ----------------------------------- | -------- | ----------- | ------------------------------------------------------------- |
| `userId`                            | ObjectId | —           | ref: `User`                                                   |
| `fileName`                          | String   | —           | Unique UUID filename                                          |
| `originalName` / `filePath` / `mimeType` | String | —        | Display filename, local/Cloudinary path, validated MIME       |
| `size`                              | Number   | —           | File size in bytes                                            |
| `folderId`                          | ObjectId | `null`      | ref: `Folder` (`null` = root)                                 |
| `storageType`                       | String   | `"local"`   | enum: `local`, `cloudinary`                                   |
| `publicId` / `cloudinary*`          | String   | `null`      | Private Cloudinary identifiers (`authenticated` delivery)     |
| `activeDownloads` / `isDownloading` | Num/Bool | `0` / `false`| Reference-counted download lock & `lastDownloadStartedAt`     |
| `isDeleting` / `deletionStage`      | Bool/Str | `false` / `null` | `null` \| `"claimed"` \| `"storage_deleted"` + `deletingStartedAt` |
| `storageCommitted` / `reservationId`| Bool/Str | `true` / `null` | Coordinates in-flight uploads/copies with reconciliation  |

**Indexes:** `{ fileName: 1 }` (**unique**), `{ userId: 1, createdAt: -1 }`, `{ userId: 1, folderId: 1, createdAt: -1 }`, `{ folderId: 1 }`

### Folder

| Field    | Type     | Details                              |
| -------- | -------- | ------------------------------------ |
| `name`   | String   | Required, trimmed, max 100 chars     |
| `userId` | ObjectId | ref: `User` (flat single-level only) |

**Indexes:** `{ userId: 1, name: 1 }` (**unique**), `{ userId: 1, createdAt: -1 }`

### SharedLink

| Field            | Type     | Default | Details                                        |
| ---------------- | -------- | ------- | ---------------------------------------------- |
| `fileId`         | ObjectId | —       | ref: `File`                                    |
| `token`          | String   | —       | Unique UUID v4 share token                     |
| `expiryDate`     | Date     | `null`  | Optional expiration timestamp                  |
| `password`       | String   | `null`  | Optional bcrypt hash (10 rounds)               |
| `downloadLimit`  | Number   | `null`  | Optional transfer cap (`downloadCount` counter)|
| `isRevoked`      | Boolean  | `false` | Owner revocation flag (`revokedAt` timestamp)  |
| `createdBy`      | ObjectId | —       | ref: `User`                                    |

**Indexes:** `{ token: 1 }` (**unique**), `{ fileId: 1 }`, `{ createdBy: 1, fileId: 1 }`

### ActivityLog

| Field          | Type     | Details                                                        |
| -------------- | -------- | -------------------------------------------------------------- |
| `userId`       | ObjectId | ref: `User`                                                    |
| `action`       | String   | 17-action enum (`UPLOAD`, `DOWNLOAD`, `DELETE`, `SHARE`, etc.) |
| `resourceType` | String   | `file`, `folder`, or `user`                                    |
| `resourceId`   | ObjectId | Target document ID                                             |
| `resourceName` | String   | Human-readable filename/folder/email                           |
| `details`      | Mixed    | Sanitized metadata object                                      |
| `ipAddress`    | String   | Client IP address                                              |

**Indexes:** `{ userId: 1, createdAt: -1 }`, `{ userId: 1, action: 1, createdAt: -1 }`

---

## Security Features

- **Memory-Only JWT Access Tokens:** Access tokens stay in React memory only and are never saved to `localStorage`/`sessionStorage`.
- **Token Rotation & Anti-Resurrection:** `RefreshToken` tracks `family`, SHA-256 `tokenHash`, `used`, `revoked`, and `tokenVersion`. Post-creation verification in `issueRefreshToken` deletes any replacement token minted concurrently with logout, replay detection, password change, or suspension.
- **Multi-Layer Upload Sanitization:** Rejects 28 dangerous extensions, validates 16 allowed MIME types against extensions, inspects magic bytes (`file-type`), decodes full text/CSV streams strictly as UTF-8, and rejects active SVG payloads (`<script>`, event handlers, external refs, `<!DOCTYPE`, `<!ENTITY`, `<foreignObject>`, `<iframe>`, etc.).
- **Authenticated Cloudinary Delivery:** Stored files use `type: 'authenticated'` so direct unauthenticated CDN access fails with `401`, and downloads stream through SSRF-hardened HTTPS Cloudinary allowlisting (`streamRemoteFile.js`).
- **Download Header Sandboxing:** Serves files as `attachment` (RFC 5987 safe filenames), `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store, no-cache, must-revalidate`, and `Content-Security-Policy: default-src 'none'; sandbox`.
- **Safe Error Serialization & Environment Guards:** `errorHandler` hides stack traces in production; `validateEnv` enforces strong JWT secrets and explicit origin allowlists (`CLIENT_URL`, never `*`) in production.

> **Scope Notes:** Magic-byte and SVG pattern validation mitigates spoofing and common SVG XSS vectors, but is not a replacement for dedicated antivirus scanning. Application-level file encryption at rest is **not** implemented (`encryptionIV` and `encryptionAuthTag` remain unused schema compatibility fields).

---

## Storage Accounting, Concurrency & Recovery Architecture

1. **Atomic Expiring Reservations & Durable Commitment IDs:**
   `uploadFile` and `copyFile` atomically reserve bytes (`15m` TTL) via `$expr` quota enforcement on `User.storageReservations`, create the `File` record with `storageCommitted: false` and `reservationId`, and then call `commitReservation(userId, reservationId, bytes, maxUserStorage, fileId)`. Both the primary commit and expired-reservation fallback atomically push `{ id: reservationId, committedAt }` onto `User.committedOps` guarded by `'committedOps.id': { $ne: reservationId }`, making duplicate or concurrent fallback commits idempotent.

2. **Reconciliation Coordinated with Pending Writes:**
   `reconcileUserStorage(userId)` serializes per-user checks via `withUserStorageLock` and optimistic concurrency retries on `User.storageVersion` (up to `MAX_RECONCILE_ATTEMPTS = 5`). `getUserActualUsageBytes` counts committed files (`storageCommitted !== false`) plus any in-flight file whose `reservationId` already appears in `User.committedOps`, while skipping uncommitted in-flight files and clearing obsolete `pendingStorageReleases` whose `File` no longer exists.

3. **Observable & Recoverable Rollback Cleanup:**
   On failed uploads or copies, `cleanupFailedWrite` deletes physical storage first, logs any cleanup failure via `logger.error` rather than silently swallowing errors, and marks undeleted artifacts `{ isDeleting: true, deletionStage: 'claimed' | 'storage_deleted', deletingStartedAt: new Date(0) }` so `recoverInterruptedDeletions` finishes cleanup cleanly without subtracting uncommitted bytes.

4. **Staged File Deletion & Post-Metadata Quota Recovery:**
   `claimFileForDeletion` atomically claims `isDeleting: true` only when `activeDownloads === 0`. Physical deletion advances `deletionStage` from `'claimed'` to `'storage_deleted'`. Before deleting metadata, `finalizeClaimedDeletion` records a durable `{ fileId, bytes, createdAt }` marker in `User.pendingStorageReleases`, deletes `SharedLink` and `File` metadata, and idempotently consumes the marker (`consumePendingStorageRelease`). On startup and recovery sweeps, `recoverInterruptedDeletions({ staleOnly: true })` completes both stale interrupted `File` deletions and stale orphaned `pendingStorageReleases` entries whose `File` document is already gone.

---

## Automated Testing, CI & Scripts

### Running Tests, Lint, and Build

```bash
# Backend integration suite (isolated ephemeral mongod + os.tmpdir() uploads dir)
cd server
npm test

# Frontend ESLint, unit/SSR suites, and production Vite build
cd ../client
npm run lint
npm test
npm run build
```

> **Test Safety:** `server/tests/helpers/testEnv.js` spawns an isolated temporary `mongod` instance paired with an `os.tmpdir()` uploads directory and strictly validates `TEST_MONGO_URI` (local hosts only, database name must include `test`). It never modifies `server/uploads/` or non-test databases.

### GitHub Actions CI & Utilities

- **CI Pipeline ([.github/workflows/ci.yml](.github/workflows/ci.yml)):** Runs on every push and pull request to `main`/`master` on Node 20, verifying `node --check` entrypoints, backend integration tests against MongoDB 7, frontend ESLint, frontend tests, and production Vite build.
- **Admin Promotion (`server/scripts/createAdmin.js`):** Promotes an existing user account from CLI.
- **Cloudinary Asset Migration (`server/scripts/migrateCloudinaryAuth.js`):** Inspects or converts legacy public `upload` assets to `authenticated` (`--dry-run` by default, `--apply` to mutate).
- **Rate Limiting Note:** `express-rate-limit` uses an in-memory store per Node process; multi-instance horizontal deployments require sticky sessions or an external shared store.

---

## Common Problems and Fixes

| Problem                    | Possible Reason                                  | Fix                                                                        |
| -------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------- |
| MongoDB connection failed  | Invalid `MONGO_URI` or MongoDB not running       | Start MongoDB locally or verify your Atlas connection string               |
| Server exits on startup    | Missing/weak `JWT_SECRET` or invalid `CLIENT_URL`| Set a 32+ char `JWT_SECRET` and exact frontend origins in `CLIENT_URL`     |
| CORS or cookie errors      | Origin mismatch or `SameSite` across domains     | Set `CLIENT_URL` to frontend origin; use `COOKIE_SAME_SITE=none` over HTTPS|
| Cloudinary upload fails    | Partial/invalid `CLOUDINARY_*` credentials       | Set all 3 `CLOUDINARY_*` vars or leave all 3 empty to use local disk       |
| Frontend can't reach API   | Wrong `VITE_API_URL`                             | Set `VITE_API_URL=http://localhost:5000/api` (include `/api`)              |
| Upload rejected (`400`)    | Blocked extension, empty file, or MIME mismatch  | Check supported allowlist formats and `MAX_FILE_SIZE` limit                |
| Rate limit errors (`429`)  | Repeated auth, upload, or share download calls   | Wait for the window reset (`1m` upload, `15m` auth/share/API)              |

---

## Screenshots

### Dashboard (Light & Dark)

Main file workspace featuring folder navigation, storage usage bar, MIME category summary, recent activity, drag-and-drop uploads, file cards, search, filters, and sorting.
<img width="1440" height="900" alt="Dashboard Light" src="Screenshots/dashboard-light.png" />
<img width="1440" height="900" alt="Dashboard Dark" src="Screenshots/dashboard-dark.png" />

### Sign In (Light & Dark)

Split-screen authentication entry view with truthful capability overview, theme switcher, and password visibility control.
<img width="1440" height="900" alt="Sign In Light" src="Screenshots/sign-in-light.png" />
<img width="1440" height="900" alt="Sign In Dark" src="Screenshots/sign-in-dark.png" />

### Sign Up (Light & Dark)

Registration form with live password-complexity checklist matching backend Zod validation.
<img width="1440" height="900" alt="Sign Up Light" src="Screenshots/sign-up-light.png" />
<img width="1440" height="900" alt="Sign Up Dark" src="Screenshots/sign-up-dark.png" />

### File Sharing Modal (Light & Dark)

Link creation dialog with optional expiration, password protection, download limit, and active share link status/revocation list.
<img width="1440" height="900" alt="Share Modal Light" src="Screenshots/share-modal-light.png" />
<img width="1440" height="900" alt="Share Modal Dark" src="Screenshots/share-modal-dark.png" />

### Public Shared File Page (Light & Dark)

Recipient download interface displaying file details, access restrictions, password unlock, and theme toggle.
<img width="1440" height="900" alt="Shared File Light" src="Screenshots/shared-file-light.png" />
<img width="1440" height="900" alt="Shared File Dark" src="Screenshots/shared-file-dark.png" />

### Activity History (Light & Dark)

Filterable account timeline showing action badges, file/folder targets, and timestamps.
<img width="1440" height="900" alt="Activity History Light" src="Screenshots/activity-light.png" />
<img width="1440" height="900" alt="Activity History Dark" src="Screenshots/activity-dark.png" />

### Admin Dashboard (Light & Dark)

Platform overview counters and user management controls (search, suspend/activate, promote/demote).
<img width="1440" height="900" alt="Admin Dashboard Light" src="Screenshots/admin-dashboard-light.png" />
<img width="1440" height="900" alt="Admin Dashboard Dark" src="Screenshots/admin-dashboard-dark.png" />

### Mobile Dashboard & Navigation

Responsive mobile workspace and slide-out navigation drawer with quick appearance toggle.
<img width="375" height="812" alt="Mobile Dashboard" src="Screenshots/mobile-dashboard.png" />
<img width="375" height="812" alt="Mobile Navigation" src="Screenshots/mobile-navigation.png" />

---

## Implemented & Future Improvements

- [x] **Refresh-token rotation & anti-resurrection** — SHA-256 token hashing, family reuse detection, 3s concurrent refresh grace window, `tokenVersion` checks, and legacy version-0 compatibility.
- [x] **Multi-layer upload & preview security** — Extension blocklist, 16-MIME allowlist, `file-type` magic bytes, full-stream UTF-8 & SVG validation, authenticated Cloudinary proxy streaming, and sandboxed download headers.
- [x] **Crash-safe quota & deletion recovery** — Atomic reservations, `committedOps` idempotency, `storageCommitted` tracking, staged deletion claim/recovery, durable `pendingStorageReleases`, and observable rollback cleanup.
- [x] **Dark & Light theme design system** — Semantic CSS tokens, OS preference initialization, accessible modals/menus, top-left navbar-aware toasts, and responsive desktop/tablet/mobile layouts.
- [x] **Automated CI verification** — Isolated backend integration tests (`31` tests) and frontend ESLint, unit/SSR tests (`13` tests), and Vite build checks.

### Potential Future Enhancements

- [ ] Shared Redis-backed rate-limit store for multi-instance deployments
- [ ] Optional nested folder hierarchy (e.g., `parentId` adjacency list)
- [ ] Optional dedicated antivirus/malware scanning hook during file ingestion
- [ ] Streaming upload progress telemetry & chunked resumable uploads for large media

---

## Contributing

Contributions are welcome. For larger changes, please open an issue first to discuss the proposed change and keep existing API contracts, security checks, and automated tests intact.

---

## Author

**Abhay Fulsavange**
GitHub: [https://github.com/abhayvf07](https://github.com/abhayvf07)

If you found this project useful or interesting, giving it a star on GitHub is always appreciated!
