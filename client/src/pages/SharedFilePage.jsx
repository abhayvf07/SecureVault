import { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { shareAPI } from '../services/api';
import {
  Shield,
  Download,
  Lock,
  Clock,
  AlertTriangle,
  Loader2,
  ArrowLeft,
  Hash,
  Eye,
  EyeOff,
  RotateCw,
  ShieldOff,
} from 'lucide-react';
import toast from 'react-hot-toast';
import FileIcon from '../components/FileIcon';
import { getFileTypeMeta } from '../utils/fileTypeMeta';
import ThemeToggle from '../components/ThemeToggle';
import BackgroundPattern from '../components/BackgroundPattern';
import { SharedFileSkeleton } from '../components/SkeletonLoader';

/**
 * SharedFilePage
 * Public recipient page for accessing and downloading shared files.
 * Handles password prompts, expiry/revocation/download-limit states, and loading/network errors.
 */
const SharedFilePage = () => {
  const { token } = useParams();
  const [fileInfo, setFileInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [errorCode, setErrorCode] = useState(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [downloading, setDownloading] = useState(false);

  const fetchInfo = useCallback(
    async (signal) => {
      setLoading(true);
      setError(null);
      setErrorCode(null);

      try {
        const res = await shareAPI.getInfo(token, signal ? { signal } : {});
        setFileInfo(res.data.data);
      } catch (err) {
        if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') return;
        const status = err.response?.status;
        const message = err.response?.data?.message;
        if (!err.response) {
          setErrorCode('NETWORK');
          setError('Unable to reach SecureVault. Check your connection and try again.');
        } else {
          setErrorCode(status || 'INVALID');
          setError(message || 'This sharing link is invalid or no longer available.');
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [token]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchInfo(controller.signal);
    return () => controller.abort();
  }, [fetchInfo]);

  const handleDownload = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (downloading || !fileInfo) return;
    if (fileInfo.hasPassword && !password) return;

    setDownloading(true);
    setPasswordError('');
    try {
      await shareAPI.download(token, fileInfo.fileName, fileInfo.hasPassword ? password : null);
      toast.success('Download started!', { id: 'shared-download-ok' });

      if (fileInfo.downloadsRemaining !== null) {
        setFileInfo((prev) =>
          prev
            ? {
                ...prev,
                downloadsRemaining: Math.max(0, prev.downloadsRemaining - 1),
              }
            : prev
        );
      }
    } catch (err) {
      const status = err.response?.status;
      const message = err.response?.data?.message || 'Download failed';
      toast.error(message, { id: 'shared-download-err' });

      if (status === 401 && fileInfo.hasPassword) {
        setPasswordError(message);
      } else if (status === 410 || status === 404 || status === 403) {
        setErrorCode(status);
        setError(message);
      }
    } finally {
      setDownloading(false);
    }
  };

  const formatSize = (bytes) => {
    if (!bytes) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const getUnavailableTitle = () => {
    if (errorCode === 'NETWORK') return 'Connection Error';
    if (error && /revoked/i.test(error)) return 'Link Revoked';
    if (error && /expired/i.test(error)) return 'Link Expired';
    if (error && /limit/i.test(error)) return 'Download Limit Reached';
    return 'Link Unavailable';
  };

  const limitReached = fileInfo && fileInfo.downloadsRemaining === 0;
  const fileTypeLabel = fileInfo ? getFileTypeMeta(fileInfo.mimeType).label : 'File';

  return (
    <div className="min-h-screen bg-canvas text-ink relative flex flex-col overflow-x-hidden">
      <BackgroundPattern variant="sharing" />

      {/* Public top bar */}
      <header className="relative z-10 w-full max-w-4xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 flex items-center justify-between gap-3">
        <Link
          to="/login"
          className="inline-flex items-center gap-2.5 text-sm font-medium text-ink-secondary hover:text-ink transition-colors rounded-lg"
        >
          <div className="w-8 h-8 rounded-lg bg-primary-600 flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4 text-white" aria-hidden="true" />
          </div>
          <span className="font-bold text-ink">
            <span className="text-accent">Secure</span>Vault
          </span>
        </Link>

        <div className="flex items-center gap-2.5">
          <Link to="/login" className="btn-ghost text-xs sm:text-sm px-2.5 py-1.5">
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign in</span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-lg">
          <div className="surface-card p-6 sm:p-8 animate-scale-in" style={{ boxShadow: 'var(--shadow-lg)' }}>
            {loading ? (
              <div className="space-y-4">
                <div className="flex items-center justify-center gap-2.5 text-ink-secondary text-sm">
                  <Loader2 className="w-5 h-5 text-accent animate-spin" aria-hidden="true" />
                  <span>Loading shared file...</span>
                </div>
                <SharedFileSkeleton />
              </div>
            ) : error ? (
              <div className="flex flex-col items-center gap-4 py-6 text-center">
                <div className="w-14 h-14 rounded-2xl bg-red-500/12 border border-red-500/25 flex items-center justify-center">
                  {error && /revoked/i.test(error) ? (
                    <ShieldOff className="w-7 h-7 text-status-danger" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-7 h-7 text-status-danger" aria-hidden="true" />
                  )}
                </div>
                <div className="max-w-sm">
                  <h1 className="text-xl font-bold text-ink mb-1.5">{getUnavailableTitle()}</h1>
                  <p className="text-sm text-ink-secondary leading-relaxed">{error}</p>
                </div>
                <div className="flex items-center gap-2.5 pt-2">
                  {errorCode === 'NETWORK' && (
                    <button type="button" onClick={() => fetchInfo()} className="btn-secondary">
                      <RotateCw className="w-4 h-4" aria-hidden="true" />
                      Try again
                    </button>
                  )}
                  <Link to="/login" className="btn-primary">
                    Go to SecureVault
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={handleDownload} className="space-y-5">
                <div className="text-center">
                  <span className="badge-primary mb-2">Shared File</span>
                  <h1 className="text-xl sm:text-2xl font-bold text-ink">Ready to download</h1>
                  <p className="text-sm text-ink-secondary mt-1">
                    Review the file details and access restrictions below.
                  </p>
                </div>

                {/* File card */}
                <div className="surface-secondary p-4 sm:p-5">
                  <div className="flex items-center gap-4">
                    <FileIcon
                      mimeType={fileInfo.mimeType}
                      size={24}
                      withContainer
                      containerClassName="w-12 h-12"
                    />
                    <div className="flex-1 min-w-0">
                      <h2 className="text-base font-semibold text-ink truncate" title={fileInfo.fileName}>
                        {fileInfo.fileName}
                      </h2>
                      <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                        {fileTypeLabel} · {formatSize(fileInfo.fileSize)}
                      </p>
                    </div>
                  </div>

                  {(fileInfo.expiryDate || fileInfo.hasPassword || fileInfo.downloadsRemaining !== null) && (
                    <div className="flex flex-wrap gap-2 mt-4 pt-3.5 border-t border-border-subtle">
                      {fileInfo.expiryDate && (
                        <span className="badge-amber">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          Expires {new Date(fileInfo.expiryDate).toLocaleDateString()}
                        </span>
                      )}
                      {fileInfo.hasPassword && (
                        <span className="badge-primary">
                          <Lock className="w-3 h-3" aria-hidden="true" />
                          Password required
                        </span>
                      )}
                      {fileInfo.downloadsRemaining !== null && (
                        <span className={limitReached ? 'badge-red' : 'badge-green'}>
                          <Hash className="w-3 h-3" aria-hidden="true" />
                          {limitReached
                            ? 'Download limit reached'
                            : `${fileInfo.downloadsRemaining} download${fileInfo.downloadsRemaining !== 1 ? 's' : ''} left`}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {fileInfo.hasPassword && !limitReached && (
                  <div>
                    <label
                      htmlFor="share-password-input"
                      className="flex items-center gap-1.5 text-sm font-medium text-ink-secondary mb-1.5"
                    >
                      <Lock className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                      Access password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setPasswordError('');
                        }}
                        placeholder="Enter password to unlock download"
                        className={`input-field pr-11 ${passwordError ? 'border-status-danger' : ''}`}
                        aria-invalid={Boolean(passwordError)}
                        id="share-password-input"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 btn-ghost p-1.5"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {passwordError && (
                      <p className="text-xs text-status-danger mt-1.5" role="alert">
                        {passwordError}
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={downloading || (fileInfo.hasPassword && !password) || limitReached}
                  className="btn-primary w-full h-11 text-sm font-semibold"
                  id="download-shared-btn"
                >
                  {downloading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      Downloading...
                    </>
                  ) : limitReached ? (
                    'Download Limit Reached'
                  ) : (
                    <>
                      <Download className="w-4 h-4" aria-hidden="true" />
                      Download File
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

export default SharedFilePage;
