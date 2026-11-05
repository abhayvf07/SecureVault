# SecureVault — Secure File Storage & Sharing Platform

SecureVault is an enterprise-grade, full-stack cloud storage and file-sharing service built on the **MERN** architecture (MongoDB, Express, React, Node.js) with Tailwind CSS v4. Inspired by Google Drive, SecureVault incorporates defense-in-depth security principles: memory-only JWT access tokens, cryptographically secure `httpOnly` refresh token rotation with family reuse detection, server-side magic-byte inspection and SVG script scanning, per-user storage quotas, download-concurrency locking, atomic download counters, and strict Role-Based Access Control (RBAC).

---

## Table of Contents

- [Visual Tour](#visual-tour)
- [Architecture & Data Flow](#architecture--data-flow)
- [Tech Stack & Dependencies](#tech-stack--dependencies)
- [File & Directory Structure](#file--directory-structure)
- [Core Workflows & Implementation Details](#core-workflows--implementation-details)
  - [1. Authentication & Token Lifecycle](#1-authentication--token-lifecycle)
  - [2. File Ingestion & Security Validation](#2-file-ingestion--security-validation)
  - [3. Storage Abstraction (Local Disk vs Cloudinary)](#3-storage-abstraction-local-disk-vs-cloudinary)
  - [4. File Operations (Download Locking, Duplicate, Move, Rename)](#4-file-operations-download-locking-duplicate-move-rename)
  - [5. Secure Link Sharing](#5-secure-link-sharing)
  - [6. Folder System & MongoDB Aggregation](#6-folder-system--mongodb-aggregation)
  - [7. Admin Governance & Privacy Safeguards](#7-admin-governance--privacy-safeguards)
  - [8. Audit Logging & Real-time Analytics](#8-audit-logging--real-time-analytics)
- [API Reference](#api-reference)
- [Database Models & Indexes](#database-models--indexes)
- [Environment Variables](#environment-variables)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Backend Setup](#backend-setup)
  - [Bootstrap Initial Admin via CLI](#bootstrap-initial-admin-via-cli)
  - [Frontend Setup](#frontend-setup)
- [Security Matrix & Threat Mitigations](#security-matrix--threat-mitigations)
- [Production Deployment](#production-deployment)
- [Roadmap & Future Enhancements](#roadmap--future-enhancements)

---

## Visual Tour

### Dashboard
*Central dashboard displaying folder organization, file listings, storage usage indicator, dynamic search, category filtering, and sorting.*
<img width="1920" height="923" alt="Dashboard" src="Screenshots/Dashboard.png" />

---

### Sign In & Authentication
*Sign-in view with automated silent session recovery via httpOnly refresh cookies.*
<img width="1920" height="923" alt="Sign In" src="Screenshots/Sign In.png" />

---

### Sign Up & Account Creation
*Registration view enforcing strong password complexity rules via Zod schemas.*
<img width="1920" height="923" alt="Sign Up" src="Screenshots/Sign Up.png" />

---

### File Sharing Modal
*Link generation dialog supporting optional bcrypt password protection, expiry durations, and maximum download limits.*
<img width="1920" height="923" alt="Share" src="Screenshots/Share.png" />

---

### Activity Tracking & Audit Trail
*Activity feed capturing all operational events (uploads, moves, copies, deletions, shares, and logins).*
<img width="1920" height="923" alt="Activity" src="Screenshots/Activity.png" />

---

### Admin Dashboard
*Platform governance interface showing platform-wide metrics, user state toggling, and role elevation.*
<img width="1920" height="923" alt="Admin Dashboard" src="Screenshots/Admin%20Dashboard.png" />

---

## Architecture & Data Flow

```mermaid
flowchart TD
    Client["Client: React 19 + Vite + Tailwind v4"]
    ReverseProxy["Reverse Proxy / Port Manager (5000-5020)"]
    ExpressApp["Express.js Server (Helmet, CORS, Rate Limiters)"]
    
    subgraph MiddlewareChain ["Middleware Pipeline"]
        CORS["CORS & Credentials"]
        RateLimit["Rate Limiters (Global, Auth, Upload)"]
        Parser["JSON / URL / Cookie Parser"]
        AuthMid["protect & requireAdmin"]
        UploadMid["Multer + Magic Byte & SVG Validator"]
    end

    subgraph ServiceLayer ["Service Layer"]
        UploadService["UploadService (Local / Cloudinary Facade)"]
        ActivityService["ActivityService (Safe Logger)"]
    end

    subgraph DatabaseLayer ["MongoDB & Cloudinary"]
        MDB[("MongoDB (Mongoose ODM)")]
        CloudinaryCDN[("Cloudinary Cloud Storage")]
        LocalStorage[("Local Disk /uploads")]
    end

    Client -->|Axios withCredentials: true| ReverseProxy
    ReverseProxy --> ExpressApp
    ExpressApp --> MiddlewareChain
    MiddlewareChain --> ServiceLayer
    ServiceLayer --> DatabaseLayer
```

---

## Tech Stack & Dependencies

### Frontend (`client/`)
| Library / Technology | Version | Purpose |
| :--- | :--- | :--- |
| **React** | `^19.2.4` | UI framework with Concurrent Mode & hooks |
| **React DOM** | `^19.2.4` | DOM bindings for React |
| **Vite** | `^8.0.1` | Next-generation frontend bundler and HMR server |
| **React Router DOM** | `^7.13.2` | Client-side routing, protected navigation, URL query handling |
| **Tailwind CSS** | `^4.2.2` | Utility-first styling with `@tailwindcss/vite` modern CSS compiler |
| **Axios** | `^1.14.0` | HTTP client with automatic Authorization headers & 401 token refresh queue |
| **Lucide React** | `^1.7.0` | Modern SVG iconography across file cards, navigation, and modals |
| **React Hot Toast** | `^2.6.0` | Non-blocking visual notification system |

### Backend (`server/`)
| Library / Technology | Version | Purpose |
| :--- | :--- | :--- |
| **Node.js** | `>=18.0.0` | Runtime environment (ESM dynamic imports + CommonJS support) |
| **Express.js** | `^4.21.0` | Minimalist HTTP web framework |
| **MongoDB & Mongoose** | `^8.6.0` | Object Data Modeling (ODM) with aggregation pipelines and compound indexes |
| **JSONWebToken** | `^9.0.2` | Stateless signed access token generation & cryptographic verification |
| **bcryptjs** | `^2.4.3` | Password hashing (12 salt rounds for users, 10 rounds for shared links) |
| **Multer** | `^2.0.0` | `multipart/form-data` file ingestion stream handler |
| **file-type** | `^19.0.0` | Magic-byte file validation to detect MIME-type spoofing |
| **Zod** | `^3.23.8` | Declarative schema validation for request payloads |
| **Helmet** | `^7.1.0` | Security headers (Content-Security-Policy, Cross-Origin policies) |
| **express-rate-limit** | `^7.4.0` | IP-based request throttling across global, auth, and upload routes |
| **cookie-parser** | `^1.4.6` | HTTP cookie extraction for protected refresh token parsing |
| **Cloudinary** | `^2.10.0` | Cloud media management SDK for CDN uploads and streaming |
| **uuid** | `^9.0.0` | Collision-proof unique filename & sharing token generation |
| **cors** | `^2.8.6` | Cross-Origin Resource Sharing whitelist configuration |
| **dotenv** | `^16.4.5` | Environment variable loader |
| **nodemon** | `^3.1.4` | Development live-reload utility |

---

## File & Directory Structure

```
SecureVault/
├── .gitignore                          # Git exclusions (uploads, logs, node_modules, envs)
├── README.md                           # Comprehensive documentation & reference
├── PROJECT_HANDBOOK.md                 # Project development handbook
├── Screenshots/                        # Platform preview images
│   ├── Activity.png
│   ├── Admin Dashboard.png
│   ├── Dashboard.png
│   ├── Share.png
│   ├── Sign In.png
│   └── Sign Up.png
│
├── client/                             # Frontend Application (React 19 + Vite)
│   ├── .env                            # Client environment variables (local)
│   ├── .env.example                    # Template for client environment
│   ├── eslint.config.js                # ESLint flat config
│   ├── index.html                      # HTML entry template
│   ├── package.json                    # Client dependencies & scripts
│   ├── vite.config.js                  # Vite configuration with React & Tailwind plugins
│   └── src/
│       ├── main.jsx                    # React entrypoint mounting StrictMode
│       ├── App.jsx                     # Route declarations, Toast provider, AuthProvider
│       ├── index.css                   # Tailwind v4 directives, custom theme, animations
│       ├── context/
│       │   ├── AuthContext.jsx         # In-memory token management, session verify, login/logout
│       │   └── useAuth.js              # Custom hook consumer for AuthContext
│       ├── services/
│       │   └── api.js                  # Axios client, 401 retry queue, namespaced API calls
│       ├── pages/
│       │   ├── LoginPage.jsx           # Tabbed Sign In / Sign Up form with validation
│       │   ├── DashboardPage.jsx       # File grid/list, breadcrumbs, search, filters, pagination
│       │   ├── ActivityPage.jsx        # Audit log timeline & filter controls
│       │   ├── AdminDashboardPage.jsx  # Platform metrics, user status & role management
│       │   └── SharedFilePage.jsx      # Public download portal for password/expiry links
│       └── components/
│           ├── AdminRoute.jsx          # Protected route guard verifying user.role === 'admin'
│           ├── AnalyticsPanel.jsx      # Storage usage charts & category breakdowns
│           ├── ChangePasswordModal.jsx # User self-service password update dialog
│           ├── ConfirmModal.jsx        # Destructive action confirmation modal
│           ├── ContextMenu.jsx         # Custom right-click menu for file actions
│           ├── FileCard.jsx            # Interactive file card with preview & menu triggers
│           ├── FileIcon.jsx            # MIME-type aware dynamic icon component
│           ├── FolderList.jsx          # Folder row with file count badges and creation input
│           ├── Navbar.jsx              # Navigation header with storage stats & user controls
│           ├── PreviewModal.jsx        # In-browser preview for images, PDFs, and text
│           ├── ProtectedRoute.jsx      # Route guard requiring valid session
│           ├── SkeletonLoader.jsx      # Shimmer loading placeholders
│           └── UploadZone.jsx          # Drag-and-drop file upload container with progress
│
└── server/                             # Backend Application (Node.js + Express + Mongoose)
    ├── .env                            # Server environment variables (local)
    ├── .env.example                    # Template for backend environment
    ├── package.json                    # Backend dependencies, scripts & engine config
    ├── server.js                       # Server entrypoint, port hunter (5000-5020), DB bootstrap
    ├── app.js                          # Express configuration, security middleware, route registration
    ├── controllers/
    │   ├── activityController.js       # Activity log retrieval & multi-facet analytics pipeline
    │   ├── adminController.js          # User moderation, role promotion, platform statistics
    │   ├── authController.js           # Registration, login, token family rotation, password changes
    │   ├── fileController.js           # File CRUD, copy, move, download lock, quota enforcement
    │   ├── folderController.js         # Folder CRUD, aggregation lookup for file counts
    │   └── shareController.js          # Shared link creation, atomic download decrement
    ├── middleware/
    │   ├── auth.js                     # protect (JWT verification) & requireAdmin guards
    │   ├── errorHandler.js             # Centralized error handler & AppError operational wrapper
    │   ├── upload.js                   # Multer storage, magic byte inspection & SVG sanitization
    │   └── validate.js                 # Zod validation middleware factory and schemas
    ├── models/
    │   ├── ActivityLog.js              # User & admin audit trail records
    │   ├── File.js                     # File metadata, storage pointers, lock flags
    │   ├── Folder.js                   # Folder organizational schema with unique name index
    │   ├── RefreshToken.js             # SHA-256 hashed refresh tokens with family tracking & TTL
    │   ├── SharedLink.js               # UUID-based share URLs with bcrypt passwords & limits
    │   └── User.js                     # User entity with bcrypt pre-save hashing & role fields
    ├── routes/
    │   ├── activityRoutes.js           # /api/activity endpoints
    │   ├── adminRoutes.js              # /api/admin endpoints
    │   ├── authRoutes.js               # /api/auth endpoints
    │   ├── fileRoutes.js               # /api/files endpoints
    │   ├── folderRoutes.js             # /api/folders endpoints
    │   └── shareRoutes.js              # /api/share endpoints
    ├── scripts/
    │   └── createAdmin.js              # Zero-attack-surface CLI script to promote first admin
    ├── services/
    │   ├── activityService.js          # Safe non-blocking activity logger
    │   └── uploadService.js            # Storage facade (local disk vs Cloudinary CDN)
    ├── utils/
    │   ├── encryption.js               # AES-256-GCM encryption & decryption utility (V2.0)
    │   ├── escapeRegex.js              # ReDoS mitigation utility for string queries
    │   ├── generateToken.js            # Access token (JWT) & refresh token (crypto) generators
    │   ├── logger.js                   # ANSI color-coded console logger with activity tagging
    │   ├── streamRemoteFile.js         # Streaming proxy for remote Cloudinary downloads
    │   └── timeParser.js               # Duration parser (e.g., '15m', '7d') to milliseconds
    └── uploads/                        # Local file repository (`.gitkeep` preserved)
```

---

## Core Workflows & Implementation Details

### 1. Authentication & Token Lifecycle

SecureVault implements an enterprise authentication flow designed to prevent both Cross-Site Scripting (XSS) and Cross-Site Request Forgery (CSRF) exploits:

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Client as React Client (AuthContext)
    participant Server as Express Server (authController)
    participant DB as MongoDB (RefreshToken)

    User->>Client: Enters credentials (email, password)
    Client->>Server: POST /api/auth/login
    Server->>Server: Validate password via bcrypt.compare (12 rounds)
    Server->>DB: Store SHA-256 hashed refresh token with family UUID
    Server-->>Client: Returns Access Token in JSON body + Refresh Token in httpOnly Cookie
    Client->>Client: Stores Access Token in React memory state (NEVER localStorage)
    
    Note over Client, Server: Access token expires after 15 minutes
    
    Client->>Server: GET /api/files (Token expired -> 401)
    Client->>Server: POST /api/auth/refresh (Sends httpOnly cookie automatically)
    Server->>DB: Atomic findOneAndUpdate({ tokenHash, used: false })
    alt Token was already used (Reuse Detected)
        Server->>DB: Invalidate ALL tokens in family (Session Hijack Prevention)
        Server-->>Client: 401 Unauthorized ("Session compromised")
        Client->>Client: Trigger logout & redirect to /login
    else Token is valid
        Server->>DB: Mark old token used: true, create new token in same family
        Server-->>Client: New Access Token (JSON) + New Refresh Token (httpOnly Cookie)
        Client->>Server: Replays original queued request with new Access Token
    end
```

- **In-Memory Access Tokens**: The short-lived JWT access token (`15m`) is stored exclusively in React memory (`AuthContext`). It is never stored in `localStorage` or `sessionStorage`, eliminating token theft via malicious XSS scripts.
- **`httpOnly` Refresh Cookie**: The long-lived refresh token (`7d`) is saved inside an `httpOnly`, `sameSite: strict` (production) cookie inaccessible to JavaScript.
- **SHA-256 Storage**: Raw refresh tokens are never persisted in the database; only their cryptographic SHA-256 hashes are stored.
- **Token Family & Rotation**: When a refresh token is exchanged, it is marked as `used: true`, and a new token is minted within the same `family`.
- **Automatic Reuse Detection**: If a compromised or stolen refresh token is used a second time, the server identifies the duplicate exchange and immediately purges the entire token family, invalidating all related sessions.
- **Concurrent Request Grace Window**: To accommodate React 19 `StrictMode` double-invocation and fast parallel requests, a 10-second grace window prevents false-positive family invalidations on concurrent refreshes.

---

### 2. File Ingestion & Security Validation

Files submitted to `POST /api/files/upload` undergo a multi-layered inspection pipeline before touching persistent storage:

```
[HTTP Request]
       │
       ▼
[express-rate-limit] ──► 10 uploads per minute per IP
       │
       ▼
[Multer Storage] ──────► Saves temp file with UUID + sanitized extension in /uploads
       │
       ▼
[Extension Blocklist] ─► Rejects .exe, .bat, .cmd, .sh, .msi, .com, .scr, .vbs, .js, .dll
       │
       ▼
[MIME Whitelist] ──────► Allows standard images, PDFs, office docs, CSVs, plain text
       │
       ▼
[Magic Byte Check] ────► Reads actual binary headers using `file-type`
       │                (Stops renamed executables like "virus.exe" -> "photo.jpg")
       ▼
[Text & SVG AST Scan] ─► For text files: checks for null bytes (disguised binaries)
       │                For SVGs: checks for <script>, on* event handlers, javascript:, iframes
       ▼
[Storage Quota Check] ─► Aggregates existing user file sizes; verifies against MAX_USER_STORAGE
       │
       ▼
[Persistent Storage] ──► Local disk storage OR Cloudinary upload based on environment config
       │
       ▼
[MongoDB File Record] ─► Saves metadata, size, mimeType, folder association
```

---

### 3. Storage Abstraction (Local Disk vs Cloudinary)

SecureVault abstracts file persistence through `server/services/uploadService.js`. Switching between local disk storage and cloud storage requires zero application code changes:

- **Local Storage (Default)**:
  - Stored inside `server/uploads/`.
  - Renamed using UUIDs (`uuidv4() + ext`) to guarantee collision-free directories.
  - Local paths are stored relatively (`uploads/filename.ext`) for easy server migration and path portability.
  - Path traversal protections resolve paths against `path.resolve(__dirname, '..', 'uploads')` to prevent directory traversal exploits.
- **Cloudinary CDN (Optional)**:
  - Enabled automatically when `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are provided in `.env`.
  - Files are uploaded to the `securevault` cloud folder.
  - Temp files on local disk are deleted immediately following cloud confirmation.
  - Downloads are streamed through the backend via `streamRemoteFile.js` with `Content-Disposition: attachment` headers, ensuring secure delivery.

---

### 4. File Operations

#### Download Concurrency & Deletion Locking
To prevent race conditions where a user deletes a file while another user is downloading or streaming it:
1. `downloadFile` sets `isDownloading: true` on the file document.
2. The HTTP response registers listeners for both `finish` and `close` events, clearing `isDownloading: false` upon completion.
3. If `deleteFile` is invoked while `isDownloading: true`, the request is rejected with `409 Conflict`.
4. If a server crashes during a stream, locks older than 10 minutes (`STALE_LOCK_MS`) are automatically broken, and `server.js` clears any orphaned locks upon startup.

#### Physical File Duplication (Copy)
When a user copies a file via `POST /api/files/:id/copy`:
1. Storage quotas are checked to ensure sufficient space.
2. Names are assigned dynamically, following Google Drive conventions: `filename (copy)`, `filename (2)`, `filename (3)`.
3. For local storage, byte-level duplication is performed via `fs.copyFileSync` into a new UUID target.
4. For Cloudinary storage, the remote file is duplicated server-side via the Cloudinary API.
5. A new `File` record is saved, maintaining folder integrity.

#### File Movement (Move)
Files can be organized into user-owned folders or returned to the root level (`folderId: null`) via `PUT /api/files/:id/move`, verifying target folder ownership before applying the update.

---

### 5. Secure Link Sharing

SecureVault supports secure, link-based file sharing through `SharedLink`:
- **Unique Tokens**: Links use crypto-random UUIDs (`/shared/:token`).
- **Optional Bcrypt Passwords**: Link passwords are hashed using `bcrypt` (10 salt rounds). Plaintext passwords are never saved.
- **Configurable Expiration**: Links support custom expiration windows in hours (`expiryDate`).
- **Atomic Download Counter**: Downloads decrement available limits using an atomic MongoDB operation:
  ```javascript
  await SharedLink.findOneAndUpdate(
    {
      _id: linkId,
      $and: [
        { $or: [{ downloadLimit: null }, { $expr: { $lt: ['$downloadCount', '$downloadLimit'] } }] },
        { $or: [{ expiryDate: null }, { expiryDate: { $gt: new Date() } }] }
      ]
    },
    { $inc: { downloadCount: 1 } },
    { new: true }
  );
  ```
  This eliminates race conditions during concurrent link downloads.
- **POST-Only Downloads**: Downloading shared files requires `POST /api/share/:token/download`, ensuring passwords cannot be intercepted via URL logs or browser history.

---

### 6. Folder System & MongoDB Aggregation

Folders use a flat structure with unique names per user (`userId + name`). 

To eliminate the **N+1 query problem** (which previously caused 50+ roundtrips for 50 folders), `getFolders` computes file counts using a single MongoDB aggregation pipeline:

```javascript
const foldersWithCount = await Folder.aggregate([
  { $match: { userId: req.user._id } },
  {
    $lookup: {
      from: 'files',
      localField: '_id',
      foreignField: 'folderId',
      as: 'files',
    },
  },
  { $addFields: { fileCount: { $size: '$files' } } },
  { $project: { files: 0 } },
  { $sort: { createdAt: -1 } },
]);
```

When a folder is deleted, associated files are automatically moved to the root level (`folderId = null`), preventing accidental file loss.

---

### 7. Admin Governance & Privacy Safeguards

The Admin portal (`/admin`) provides platform oversight while maintaining strict privacy boundaries:
- **Zero File Access**: Admins cannot view, download, or delete user files via the API, maintaining end-to-end user privacy.
- **Self-Lockout Prevention**:
  - Admins cannot suspend or disable their own account.
  - Admins cannot demote their own role.
  - The last remaining admin on the platform cannot be demoted.
- **CLI Bootstrap**: The initial administrator is promoted exclusively via the command line (`node scripts/createAdmin.js your@email.com`), avoiding insecure default credentials or public signup flags.
- **Audit Logging**: Every administrative action (suspensions, activations, promotions, demotions) generates a permanent entry in `ActivityLog`.

---

### 8. Audit Logging & Real-time Analytics

Every critical action is logged to the `ActivityLog` collection:
`UPLOAD`, `DOWNLOAD`, `DELETE`, `RENAME`, `MOVE`, `COPY`, `SHARE`, `LOGIN`, `REGISTER`, `CREATE_FOLDER`, `DELETE_FOLDER`, `SUSPEND_USER`, `ACTIVATE_USER`, `PROMOTE_ADMIN`, `DEMOTE_ADMIN`, `CHANGE_PASSWORD`.

- **Safe Execution**: Database logging is wrapped in a non-blocking try-catch; database logging failures will not disrupt the user's primary file operation.
- **Analytics Aggregations**: The `/api/activity/analytics` endpoint runs four parallel aggregation pipelines:
  1. Total storage used and total file count.
  2. File distribution grouped by MIME category (Images, PDFs, Documents, Other).
  3. Last 5 activities with timestamps and actor details.
  4. 7-day upload volume trend grouped by date string (`YYYY-MM-DD`).

---

## API Reference

### Authentication (`/api/auth`)

| Method | Endpoint | Access | Rate Limit | Description | Request Body / Schema |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | 5 req / 15m | Registers new user account | `{ name, email, password }` (Zod: 8+ chars, upper, lower, number, special) |
| `POST` | `/api/auth/login` | Public | 5 req / 15m | Authenticates user | `{ email, password }` |
| `POST` | `/api/auth/refresh` | Public | 100 req / 15m | Exchanges refresh cookie for new JWT | None (Reads `refreshToken` httpOnly cookie) |
| `POST` | `/api/auth/logout` | Public | 100 req / 15m | Invalidates refresh token & clears cookie | None |
| `GET` | `/api/auth/me` | Protected | 100 req / 15m | Returns profile of authenticated user | Headers: `Authorization: Bearer <token>` |
| `PUT` | `/api/auth/change-password` | Protected | 100 req / 15m | Changes password & revokes existing sessions | `{ currentPassword, newPassword }` |

---

### File Management (`/api/files`)

| Method | Endpoint | Access | Query Parameters | Description |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/files/upload` | Protected | None | Uploads file (10 req/min limit). Form field: `file`, optional: `folderId` |
| `GET` | `/api/files` | Protected | `page` (default: 1), `limit` (default: 20, max: 50), `folderId` (`root` or ID), `search` (name regex), `type` (`image`, `pdf`, `document`), `sort` (`name_asc`, `name_desc`, `date_asc`, `date_desc`, `size_asc`, `size_desc`) | Retrieves paginated file list with total pages & metadata |
| `GET` | `/api/files/download/:id` | Protected | None | Streams file download with download-lock protection |
| `PUT` | `/api/files/:id/rename` | Protected | None | Renames file: `{ newName }` |
| `PUT` | `/api/files/:id/move` | Protected | None | Moves file to new folder: `{ folderId: string \| null }` |
| `POST` | `/api/files/:id/copy` | Protected | None | Duplicates file: `{ folderId?: string \| null }` |
| `DELETE`| `/api/files/:id` | Protected | None | Permanently deletes file & cleans up storage + shared links |

---

### Folder Operations (`/api/folders`)

| Method | Endpoint | Access | Description | Request Payload |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/folders` | Protected | Creates new folder | `{ name: string }` (1-100 chars) |
| `GET` | `/api/folders` | Protected | Lists all user folders with aggregated `fileCount` | None |
| `DELETE`| `/api/folders/:id` | Protected | Deletes folder; resets associated files to root | None |

---

### File Sharing (`/api/share`)

| Method | Endpoint | Access | Description | Payload / Parameters |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/share/:fileId` | Protected | Creates shareable link with optional security | `{ expiryHours?: number, password?: string, downloadLimit?: number }` |
| `GET` | `/api/share/:token/info` | Public | Returns file metadata, expiry, password requirement | None |
| `POST` | `/api/share/:token/download`| Public | Downloads shared file with optional password verification | `{ password?: string }` |

---

### Activity & Analytics (`/api/activity`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/activity` | Protected | Paginated audit trail. Filters: `?page=1&limit=20&action=UPLOAD` |
| `GET` | `/api/activity/analytics` | Protected | Aggregated analytics: total storage, file distribution by type, upload trends |

---

### Platform Administration (`/api/admin`)

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/stats` | Admin Only | Platform statistics: total users, total files, storage consumed, user breakdowns |
| `GET` | `/api/admin/users` | Admin Only | Paginated user management list with search: `?page=1&limit=20&search=xyz` |
| `PATCH`| `/api/admin/users/:id/status`| Admin Only | Updates user status: `{ status: "active" \| "suspended" \| "disabled" }` |
| `PATCH`| `/api/admin/users/:id/role` | Admin Only | Promotes/demotes user: `{ role: "user" \| "admin" }` |

---

### System Diagnostics

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Service health check returning uptime and current `maxFileSize` setting |

---

## Database Models & Indexes

```mermaid
erDiagram
    User ||--o{ File : owns
    User ||--o{ Folder : owns
    User ||--o{ RefreshToken : issues
    User ||--o{ ActivityLog : generates
    User ||--o{ SharedLink : creates
    Folder ||--o{ File : contains
    File ||--o{ SharedLink : targets

    User {
        ObjectId _id PK
        string name
        string email UK
        string password
        string role "user | admin"
        string status "active | suspended | disabled"
        datetime createdAt
        datetime updatedAt
    }

    File {
        ObjectId _id PK
        ObjectId userId FK
        string fileName UK
        string originalName
        string filePath
        number size
        string mimeType
        ObjectId folderId FK
        string storageType "local | cloudinary"
        string publicId
        boolean isDownloading
        string encryptionIV
        string encryptionAuthTag
        datetime createdAt
    }

    Folder {
        ObjectId _id PK
        string name
        ObjectId userId FK
        datetime createdAt
    }

    SharedLink {
        ObjectId _id PK
        ObjectId fileId FK
        string token UK
        datetime expiryDate
        string password
        number downloadLimit
        number downloadCount
        ObjectId createdBy FK
        datetime createdAt
    }

    RefreshToken {
        ObjectId _id PK
        ObjectId userId FK
        string tokenHash UK
        string family
        boolean used
        datetime expiresAt "TTL index"
    }

    ActivityLog {
        ObjectId _id PK
        ObjectId userId FK
        string action
        string resourceType "file | folder | user"
        ObjectId resourceId
        string resourceName
        mixed details
        string ipAddress
        datetime createdAt
    }
```

### Key Database Indexes

- **User**:
  - `{ email: 1 }` (Unique)
- **File**:
  - `{ userId: 1, folderId: 1 }` (Compound index for fast folder filtering)
  - `{ folderId: 1 }` (Required for `$lookup` join operations in folder aggregations)
  - `{ fileName: 1 }` (Unique UUID filename)
- **Folder**:
  - `{ userId: 1, name: 1 }` (Unique: prevents duplicate folder names per user)
- **RefreshToken**:
  - `{ tokenHash: 1 }` (Unique: fast hash lookups)
  - `{ family: 1 }` (Fast invalidation of token chains during reuse events)
  - `{ expiresAt: 1 }` (`expireAfterSeconds: 0`: Native MongoDB TTL automatic cleanup)
- **SharedLink**:
  - `{ token: 1 }` (Unique: fast public link routing)
- **ActivityLog**:
  - `{ userId: 1, createdAt: -1 }` (Optimized for user timeline queries)

---

## Environment Variables

### Backend Configuration (`server/.env`)

```env
# ─── Server Configuration ───
PORT=5000
NODE_ENV=development

# ─── MongoDB Database Connection ───
MONGO_URI=mongodb+srv://<username>:<password>@cluster.mongodb.net/securevault?retryWrites=true&w=majority

# ─── JWT Authentication ───
# Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
JWT_SECRET=your_32_byte_secure_hex_jwt_secret
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# ─── Storage & Quota Limits (Bytes) ───
# 5242880 = 5MB file upload limit
MAX_FILE_SIZE=5242880

# 104857600 = 100MB per-user storage quota (Code fallback: 500MB if unset)
MAX_USER_STORAGE=104857600

# ─── Frontend Client Origin (CORS) ───
CLIENT_URL=http://localhost:5173

# ─── Cloudinary Storage (Optional — Leave blank for local disk storage) ───
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=

# ─── File Encryption at Rest (Optional V2.0 Flag) ───
# FILE_ENCRYPTION_KEY=
```

### Frontend Configuration (`client/.env`)

```env
# ─── API Target ───
VITE_API_URL=http://localhost:5000/api
```

---

## Getting Started

### Prerequisites

- **Node.js**: `v18.0.0` or higher (`node -v`)
- **npm**: `v9.0.0` or higher
- **MongoDB**: Local MongoDB instance or MongoDB Atlas cluster connection string

---

### Backend Setup

1. **Navigate to the server directory**:
   ```bash
   cd server
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   *Edit `.env` and configure `MONGO_URI` and `JWT_SECRET`.*

4. **Start the development server**:
   ```bash
   npm run dev
   ```
   *The backend starts on `http://localhost:5000`. If port 5000 is occupied, the dynamic port manager will test up to 20 incremental ports (`5001-5020`).*

---

### Bootstrap Initial Admin via CLI

To maintain zero HTTP attack surface, the first administrator must be promoted via the CLI:

1. Register an account using the frontend or `POST /api/auth/register`.
2. Run the admin bootstrapping script:
   ```bash
   cd server
   node scripts/createAdmin.js your-email@example.com
   ```
3. The user is immediately promoted to `role: "admin"`. The user can now access the `/admin` portal in the web interface and promote additional administrators as needed.

---

### Frontend Setup

1. **Navigate to the client directory**:
   ```bash
   cd ../client
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure environment variables (Optional)**:
   ```bash
   cp .env.example .env
   ```

4. **Start the Vite development server**:
   ```bash
   npm run dev
   ```
   *The application will be accessible at `http://localhost:5173`.*

---

## Security Matrix & Threat Mitigations

| Threat Vector | Mitigation Strategy | Implementation Details |
| :--- | :--- | :--- |
| **XSS Token Theft** | Memory-Only Token Storage | Access tokens are kept in React memory; refresh tokens are stored in `httpOnly`, `sameSite` cookies inaccessible to JavaScript. |
| **Stolen Refresh Token Reuse** | Token Family Invalidation | When a rotated token is re-submitted, the entire family is deleted immediately, revoking all active sessions. |
| **MIME Spoofing Attacks** | Magic Byte Binary Inspection | Uses `file-type` to inspect binary signatures, preventing `.exe` payloads disguised as `.jpg`. |
| **Stored XSS via SVG** | AST & Event Handler Scanning | Inspects SVGs for `<script>`, `onload`, `onclick`, `javascript:`, `<object>`, and `<iframe>` before saving. |
| **Executable Script Uploads** | Extension Blocklist | Direct rejection of `.exe`, `.bat`, `.cmd`, `.sh`, `.msi`, `.dll`, `.vbs`, `.js`, etc. |
| **Path Traversal Attacks** | Canonical Path Resolution | Local operations enforce `resolvedPath.startsWith(uploadsDir + path.sep)`. |
| **Brute-Force Attacks** | Tiered Rate Limiting | Strict limiting (5 requests/15 mins) on `/api/auth/login` and `/api/auth/register`. |
| **IDOR (Unauthorized Access)** | Ownership Verification | Every file, folder, and download operation verifies `file.userId === req.user._id`. |
| **ReDoS (Regex Denial of Service)** | String Sanitization | All user queries pass through `escapeRegex()` before `$regex` database operations. |
| **Download Race Conditions** | Mutex Concurrency Flag | `isDownloading: true` prevents file deletion during an active download stream. |
| **Shared Link Over-downloading** | Atomic Decrement Operations | Atomic `$inc` and `$expr` conditions prevent race conditions during concurrent link downloads. |
| **Database Injection** | Strict Schema Validation | Request bodies are validated using Zod schemas before reaching controller logic. |

---

## Production Deployment

### 1. Backend (Render / Railway / VPS)
- Set `NODE_ENV=production`.
- Set `CLIENT_URL` to your production frontend domain (e.g., `https://vault.yourdomain.com`).
- Ensure `JWT_SECRET` is generated using a cryptographically secure 256-bit random key.
- Provide a production MongoDB Atlas replica set connection string.
- Provide Cloudinary credentials if persistent cloud storage is preferred over local disk storage.

### 2. Frontend (Vercel / Netlify / Cloudflare Pages)
- Set `VITE_API_URL` to your production API URL (e.g., `https://api.vault.yourdomain.com/api`).
- Run the production build command:
  ```bash
  npm run build
  ```
- Configure Single Page Application (SPA) rewrite rules to route all paths to `index.html`.

---

## Roadmap & Future Enhancements

- [x] In-memory JWT access token & `httpOnly` refresh token rotation.
- [x] Token reuse detection with 10-second concurrency grace window.
- [x] Deep magic-byte inspection and SVG script sanitization.
- [x] Download concurrency locking to prevent delete race conditions.
- [x] MongoDB aggregation pipeline for folder file counts (eliminated N+1 queries).
- [x] Flat folder organization with duplicate name prevention.
- [x] File operations: move, duplicate/copy, rename, and delete.
- [x] Atomic download counters for shared links.
- [x] Role-Based Access Control (RBAC) with self-lockout safeguards.
- [ ] Direct-to-S3 signed URL uploads to bypass server memory buffering on large files.
- [ ] End-to-end client-side encryption (Web Crypto API) before transmission.
- [ ] Automated background orphan-file reconciliation worker between disk and MongoDB.
- [ ] Nested folder hierarchy (adjacency list pattern with `parentId`).
- [ ] Real-time download notifications via WebSockets.
