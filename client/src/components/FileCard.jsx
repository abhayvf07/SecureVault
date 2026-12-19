import { useState, useRef, useEffect, useCallback, useId } from 'react';
import {
  Download,
  Trash2,
  Edit3,
  Share2,
  MoreVertical,
  Check,
  X,
  Copy,
  Clock,
  Lock,
  Hash,
  Eye,
  Move,
  FolderInput,
  Home,
  ShieldOff,
  Loader2,
  Folder,
  Link2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import FileIcon from './FileIcon';
import { getFileTypeMeta } from '../utils/fileTypeMeta';
import ConfirmModal from './ConfirmModal';
import ContextMenu from './ContextMenu';
import PreviewModal from './PreviewModal';
import Modal from './Modal';
import { filesAPI, shareAPI } from '../services/api';

/**
 * FileCard
 * Theme-aware file item card with preview, context menu, inline rename,
 * folder move/copy, deletion confirmation, and sharing link management modal.
 */
const FileCard = ({ file, folders = [], onFileChange, showFolderBadge = false }) => {
  const shareTitleId = useId();
  const [isRenaming, setIsRenaming] = useState(false);
  const [newName, setNewName] = useState(file.originalName);
  const [isSubmittingRename, setIsSubmittingRename] = useState(false);

  const [showShareModal, setShowShareModal] = useState(false);
  const [shareOptions, setShareOptions] = useState({
    expiryHours: '',
    password: '',
    downloadLimit: '',
  });
  const [shareResult, setShareResult] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [activeLinks, setActiveLinks] = useState([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [revokingId, setRevokingId] = useState(null);
  const [isSharing, setIsSharing] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);
  const moreButtonRef = useRef(null);

  const loadShareLinks = useCallback(async () => {
    setLoadingLinks(true);
    try {
      const res = await shareAPI.getFileLinks(file._id);
      setActiveLinks(res.data.data?.links || []);
    } catch {
      setActiveLinks([]);
    } finally {
      setLoadingLinks(false);
    }
  }, [file._id]);

  useEffect(() => {
    if (!showShareModal) return;
    setCopiedId(null);
    loadShareLinks();
  }, [showShareModal, loadShareLinks]);

  const formatSize = (bytes) => {
    if (!bytes) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDate = (dateStr) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffHours = (now - date) / (1000 * 60 * 60);

    if (diffHours < 1) return 'Just now';
    if (diffHours < 24) return `${Math.floor(diffHours)}h ago`;
    if (diffHours < 48) return 'Yesterday';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const handleDownload = async () => {
    try {
      await filesAPI.download(file._id, file.originalName);
      toast.success('Download started', { id: 'download-started' });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Download failed', { id: 'download-err' });
    }
  };

  const handleDelete = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await filesAPI.delete(file._id);
      toast.success('File deleted', { id: 'file-deleted' });
      setShowDeleteConfirm(false);
      onFileChange();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Delete failed', { id: 'file-delete-err' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRename = async () => {
    if (isSubmittingRename) return;
    const trimmed = newName.trim();
    if (!trimmed || trimmed === file.originalName) {
      setIsRenaming(false);
      return;
    }
    setIsSubmittingRename(true);
    try {
      await filesAPI.rename(file._id, trimmed);
      toast.success('File renamed', { id: 'file-renamed' });
      onFileChange();
      setIsRenaming(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Rename failed', { id: 'file-rename-err' });
    } finally {
      setIsSubmittingRename(false);
    }
  };

  const handleShare = async (e) => {
    e?.preventDefault();
    if (isSharing) return;
    setIsSharing(true);
    try {
      const options = {};
      if (shareOptions.expiryHours) options.expiryHours = Number(shareOptions.expiryHours);
      if (shareOptions.password) options.password = shareOptions.password;
      if (shareOptions.downloadLimit) options.downloadLimit = Number(shareOptions.downloadLimit);

      const res = await shareAPI.create(file._id, options);
      setShareResult(res.data.data);
      setShareOptions({ expiryHours: '', password: '', downloadLimit: '' });
      toast.success('Share link created!', { id: 'share-created' });
      loadShareLinks();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create share link', { id: 'share-create-err' });
    } finally {
      setIsSharing(false);
    }
  };

  const handleRevokeLink = async (linkId) => {
    if (revokingId) return;
    setRevokingId(linkId);
    try {
      await shareAPI.revoke(linkId);
      setActiveLinks((prev) => prev.filter((l) => l.id !== linkId));
      if (shareResult?.id === linkId) {
        setShareResult(null);
      }
      toast.success('Share link revoked', { id: 'share-revoked' });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to revoke share link', { id: 'share-revoke-err' });
    } finally {
      setRevokingId(null);
    }
  };

  const handleMove = async (folderId) => {
    try {
      await filesAPI.move(file._id, folderId);
      toast.success('File moved', { id: 'file-moved' });
      onFileChange();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Move failed', { id: 'file-move-err' });
    }
  };

  const handleCopy = async (folderId) => {
    try {
      await filesAPI.copy(file._id, folderId);
      toast.success('File copied', { id: 'file-copied' });
      onFileChange();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Copy failed', { id: 'file-copy-err' });
    }
  };

  const copyShareLink = async (url, key = 'result') => {
    const targetUrl = url || shareResult?.shareUrl;
    if (!targetUrl) return;
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopiedId(key);
      toast.success('Link copied to clipboard!', { id: 'copy-share-link' });
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      toast.error('Failed to copy link', { id: 'copy-share-err' });
    }
  };

  const handleContextMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  const handleMoreClick = (e) => {
    e.stopPropagation();
    const rect = moreButtonRef.current.getBoundingClientRect();
    setContextMenu({ x: rect.right - 210, y: rect.bottom + 6 });
  };

  const handleDoubleClick = (e) => {
    if (isRenaming) return;
    if (e.target.closest('button') || e.target.closest('input')) return;
    setShowPreview(true);
  };

  const currentFolderId =
    typeof file.folderId === 'object' && file.folderId !== null ? file.folderId._id : file.folderId;
  const folderName =
    typeof file.folderId === 'object' && file.folderId !== null
      ? file.folderId.name
      : folders.find((f) => f._id === currentFolderId)?.name;

  const { label: fileTypeLabel } = getFileTypeMeta(file.mimeType);

  const buildFolderSubmenu = (action) => {
    const items = [
      {
        label: 'All Files (Root)',
        icon: Home,
        active: !currentFolderId,
        onClick: () => action(null),
      },
    ];

    if (folders.length > 0) {
      items.push({ divider: true });
      folders.forEach((folder) => {
        items.push({
          label: folder.name,
          icon: FolderInput,
          active: currentFolderId === folder._id,
          onClick: () => action(folder._id),
        });
      });
    }

    return items;
  };

  const contextMenuItems = [
    {
      label: 'Preview',
      icon: Eye,
      onClick: () => setShowPreview(true),
    },
    {
      label: 'Download',
      icon: Download,
      onClick: handleDownload,
    },
    { divider: true },
    {
      label: 'Move to...',
      icon: Move,
      submenu: buildFolderSubmenu(handleMove),
    },
    {
      label: 'Copy to...',
      icon: Copy,
      submenu: buildFolderSubmenu(handleCopy),
    },
    { divider: true },
    {
      label: 'Rename',
      icon: Edit3,
      onClick: () => {
        setIsRenaming(true);
        setNewName(file.originalName);
      },
    },
    {
      label: 'Share',
      icon: Share2,
      onClick: () => {
        setShowShareModal(true);
        setShareResult(null);
      },
    },
    { divider: true },
    {
      label: 'Delete',
      icon: Trash2,
      danger: true,
      onClick: () => setShowDeleteConfirm(true),
    },
  ];

  const getLinkStatus = (link) => {
    if (link.isRevoked) return { label: 'Revoked', className: 'badge-red' };
    if (link.expiryDate && new Date(link.expiryDate) <= new Date()) {
      return { label: 'Expired', className: 'badge-amber' };
    }
    if (link.downloadLimit !== null && link.downloadCount >= link.downloadLimit) {
      return { label: 'Limit reached', className: 'badge-amber' };
    }
    return { label: 'Active', className: 'badge-green' };
  };

  return (
    <>
      <article
        className="surface-card-hover p-3.5 sm:p-4 animate-fade-in select-none"
        onContextMenu={handleContextMenu}
        onDoubleClick={handleDoubleClick}
      >
        <div className="flex items-center gap-3.5">
          <FileIcon
            mimeType={file.mimeType}
            size={20}
            withContainer
            containerClassName="w-10 h-10"
          />

          <div className="flex-1 min-w-0">
            {isRenaming ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleRename();
                    if (e.key === 'Escape') setIsRenaming(false);
                  }}
                  maxLength={255}
                  className="input-field text-sm py-1.5"
                  aria-label="New file name"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={handleRename}
                  disabled={isSubmittingRename}
                  className="btn-icon text-status-success"
                  aria-label="Save file name"
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsRenaming(false)}
                  disabled={isSubmittingRename}
                  className="btn-icon text-status-danger"
                  aria-label="Cancel rename"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <h3 className="text-sm font-semibold text-ink truncate" title={file.originalName}>
                {file.originalName}
              </h3>
            )}

            <div className="flex items-center gap-2 mt-1 flex-wrap text-xs text-ink-muted">
              <span className="font-medium text-ink-secondary">{fileTypeLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{formatSize(file.size)}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDate(file.createdAt)}</span>
              {showFolderBadge && folderName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-secondary border border-border-subtle text-ink-secondary max-w-[140px] truncate">
                    <Folder className="w-3 h-3 shrink-0 text-accent" aria-hidden="true" />
                    <span className="truncate">{folderName}</span>
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowPreview(true)}
              className="btn-icon hidden sm:inline-flex"
              title="Preview file"
              aria-label={`Preview ${file.originalName}`}
            >
              <Eye className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowShareModal(true);
                setShareResult(null);
              }}
              className="btn-icon hidden sm:inline-flex"
              title="Share file"
              aria-label={`Share ${file.originalName}`}
            >
              <Share2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              ref={moreButtonRef}
              type="button"
              onClick={handleMoreClick}
              className="btn-icon"
              title="More actions"
              aria-label={`Actions for ${file.originalName}`}
              aria-haspopup="menu"
            >
              <MoreVertical className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </article>

      {contextMenu && (
        <ContextMenu
          position={contextMenu}
          items={contextMenuItems}
          onClose={() => setContextMenu(null)}
        />
      )}

      {showPreview && <PreviewModal file={file} onClose={() => setShowPreview(false)} />}

      <Modal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
        maxWidth="max-w-lg"
        labelledBy={shareTitleId}
        className="p-6 overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-3 mb-4 pb-4 border-b border-border">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft border border-accent-border flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4 text-accent" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 id={shareTitleId} className="text-base font-semibold text-ink">
                Share File
              </h3>
              <p className="text-xs text-ink-muted">Configure optional access restrictions</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowShareModal(false)}
            className="btn-icon shrink-0"
            aria-label="Close share dialog"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Selected file summary */}
        <div className="surface-secondary p-3 flex items-center gap-3 mb-5">
          <FileIcon mimeType={file.mimeType} size={18} withContainer containerClassName="w-9 h-9" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-ink truncate" title={file.originalName}>
              {file.originalName}
            </p>
            <p className="text-xs text-ink-muted">
              {fileTypeLabel} · {formatSize(file.size)}
            </p>
          </div>
        </div>

        {!shareResult ? (
          <form onSubmit={handleShare} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary mb-1.5">
                  <Clock className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                  Expiration (hours, optional)
                </label>
                <input
                  type="number"
                  placeholder="No expiry"
                  value={shareOptions.expiryHours}
                  onChange={(e) => setShareOptions({ ...shareOptions, expiryHours: e.target.value })}
                  className="input-field text-sm"
                  min="1"
                  max="8760"
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary mb-1.5">
                  <Hash className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                  Download limit (optional)
                </label>
                <input
                  type="number"
                  placeholder="Unlimited"
                  value={shareOptions.downloadLimit}
                  onChange={(e) => setShareOptions({ ...shareOptions, downloadLimit: e.target.value })}
                  className="input-field text-sm"
                  min="1"
                  max="10000"
                />
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary mb-1.5">
                <Lock className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                Password protection (optional)
              </label>
              <input
                type="password"
                name="shareLinkPassword"
                autoComplete="new-password"
                placeholder="Leave blank for open link (min 4 chars if set)"
                value={shareOptions.password}
                onChange={(e) => setShareOptions({ ...shareOptions, password: e.target.value })}
                className="input-field text-sm"
                maxLength={72}
              />
            </div>

            <button
              type="submit"
              disabled={isSharing}
              className="btn-primary w-full mt-1"
              id="create-share-btn"
            >
              {isSharing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Creating Link...
                </>
              ) : (
                <>
                  <Share2 className="w-4 h-4" aria-hidden="true" />
                  Create Share Link
                </>
              )}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-accent-border bg-accent-soft p-3.5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-xs font-semibold text-accent uppercase tracking-wider">
                  Generated Share URL
                </p>
                {copiedId === 'result' && (
                  <span className="text-xs font-medium text-status-success">Copied!</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareResult.shareUrl}
                  aria-label="Generated sharing URL"
                  onFocus={(e) => e.target.select()}
                  className="input-field py-2 text-xs font-mono text-ink select-all"
                />
                <button
                  type="button"
                  onClick={() => copyShareLink(shareResult.shareUrl, 'result')}
                  className="btn-primary h-9 px-3 shrink-0"
                  title="Copy URL"
                  aria-label="Copy share link"
                >
                  {copiedId === 'result' ? (
                    <Check className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Copy className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {(shareResult.expiryDate || shareResult.hasPassword || shareResult.downloadLimit) && (
              <div className="flex flex-wrap gap-2">
                {shareResult.expiryDate && (
                  <span className="badge-amber">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    Expires {new Date(shareResult.expiryDate).toLocaleString()}
                  </span>
                )}
                {shareResult.hasPassword && (
                  <span className="badge-primary">
                    <Lock className="w-3 h-3" aria-hidden="true" /> Password protected
                  </span>
                )}
                {shareResult.downloadLimit && (
                  <span className="badge-green">
                    <Hash className="w-3 h-3" aria-hidden="true" /> {shareResult.downloadLimit} download limit
                  </span>
                )}
              </div>
            )}

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setShareResult(null)}
                className="btn-secondary flex-1"
              >
                Create Another
              </button>
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                className="btn-primary flex-1"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* Existing Share Links */}
        <div className="mt-6 pt-4 border-t border-border">
          <div className="flex items-center justify-between mb-2.5">
            <h4 className="text-xs font-semibold text-ink-secondary uppercase tracking-wider">
              Existing Share Links
            </h4>
            <span className="text-xs text-ink-muted">{activeLinks.length}</span>
          </div>

          {loadingLinks ? (
            <div className="flex items-center gap-2 text-xs text-ink-muted py-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              Loading links...
            </div>
          ) : activeLinks.length === 0 ? (
            <p className="text-xs text-ink-muted py-2">No active share links for this file.</p>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto pr-0.5">
              {activeLinks.map((link) => {
                const status = getLinkStatus(link);
                return (
                  <div
                    key={link.id}
                    className="surface-secondary px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={status.className}>{status.label}</span>
                        {link.hasPassword && (
                          <span className="badge-neutral">
                            <Lock className="w-2.5 h-2.5" aria-hidden="true" /> Password
                          </span>
                        )}
                      </div>
                      <p className="text-ink-secondary truncate">
                        {link.downloadLimit !== null
                          ? `${link.downloadCount} / ${link.downloadLimit} downloads`
                          : `${link.downloadCount} downloads`}
                        {link.expiryDate
                          ? ` · Expires ${new Date(link.expiryDate).toLocaleDateString()}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyShareLink(link.shareUrl, link.id)}
                        className="btn-icon w-8 h-8"
                        title="Copy share URL"
                        aria-label="Copy share URL"
                      >
                        {copiedId === link.id ? (
                          <Check className="w-3.5 h-3.5 text-status-success" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeLink(link.id)}
                        disabled={revokingId === link.id}
                        className="btn-icon w-8 h-8 text-status-danger hover:bg-red-500/10"
                        title="Revoke share link"
                        aria-label="Revoke share link"
                      >
                        {revokingId === link.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        isOpen={showDeleteConfirm}
        title="Delete File"
        message={`Are you sure you want to delete "${file.originalName}"? This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setShowDeleteConfirm(false)}
        loading={isDeleting}
      />
    </>
  );
};

export default FileCard;
