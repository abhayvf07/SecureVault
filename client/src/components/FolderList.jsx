import { useState } from 'react';
import { Folder, FolderPlus, Trash2, Home, X, Plus, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { foldersAPI } from '../services/api';
import ConfirmModal from './ConfirmModal';
import { FolderSkeleton } from './SkeletonLoader';

/**
 * FolderList
 * Workspace sidebar for navigating, creating, and deleting flat folders.
 * Supports desktop sidebar and mobile overlay drawer.
 */
const FolderList = ({
  folders,
  selectedFolder,
  onSelectFolder,
  onFoldersChange,
  loading,
  isMobileOpen = false,
  onMobileClose,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const handleCreateFolder = async (e) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;

    setCreating(true);
    try {
      await foldersAPI.create(trimmed);
      toast.success('Folder created!', { id: 'folder-created' });
      setNewFolderName('');
      setShowCreate(false);
      onFoldersChange();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create folder', { id: 'folder-create-err' });
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteFolder = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await foldersAPI.delete(deleteTarget._id);
      toast.success('Folder deleted', { id: 'folder-deleted' });
      if (selectedFolder === deleteTarget._id) {
        onSelectFolder(null);
      }
      setDeleteTarget(null);
      onFoldersChange();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete folder', { id: 'folder-del-err' });
    } finally {
      setDeleting(false);
    }
  };

  const handleFolderSelect = (folderId) => {
    onSelectFolder(folderId);
    if (onMobileClose) onMobileClose();
  };

  const totalFolderFiles = folders.reduce((sum, f) => sum + (f.fileCount || 0), 0);

  const sidebarContent = (
    <>
      <div className="flex items-center justify-between mb-4 pb-3 border-b border-border">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-accent-soft border border-accent-border flex items-center justify-center">
            <Folder className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
          </div>
          <h2 className="text-xs font-semibold text-ink-secondary uppercase tracking-wider">
            Folders
          </h2>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className={`w-7 h-7 rounded-lg flex items-center justify-center border transition-colors duration-150 ${
              showCreate
                ? 'bg-red-500/10 text-status-danger border-red-500/25 hover:bg-red-500/20'
                : 'bg-accent-soft text-accent border-accent-border hover:bg-primary-600 hover:text-white'
            }`}
            title={showCreate ? 'Cancel new folder' : 'New Folder'}
            aria-label={showCreate ? 'Cancel new folder' : 'Create new folder'}
            aria-expanded={showCreate}
            id="new-folder-btn"
          >
            {showCreate ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          </button>

          {isMobileOpen && onMobileClose && (
            <button
              type="button"
              onClick={onMobileClose}
              className="btn-icon w-7 h-7 md:hidden"
              aria-label="Close folders sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {showCreate && (
        <form onSubmit={handleCreateFolder} className="mb-3.5 animate-slide-down">
          <label htmlFor="folder-name-input" className="sr-only">
            Folder name
          </label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name"
              className="input-field text-sm py-2"
              maxLength={64}
              autoFocus
              id="folder-name-input"
            />
            <button
              type="submit"
              disabled={creating || !newFolderName.trim()}
              className="btn-primary h-[38px] px-3 whitespace-nowrap shrink-0"
              id="create-folder-submit"
            >
              {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Add'}
            </button>
          </div>
        </form>
      )}

      <nav className="flex-1 overflow-y-auto space-y-1 pr-0.5" aria-label="Folders">
        <button
          type="button"
          onClick={() => handleFolderSelect(null)}
          aria-current={selectedFolder === null ? 'page' : undefined}
          className={`relative w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm transition-colors duration-150 ${
            selectedFolder === null
              ? 'bg-accent-soft text-accent border border-accent-border font-semibold'
              : 'text-ink-secondary hover:bg-surface-hover hover:text-ink border border-transparent font-medium'
          }`}
          id="all-files-btn"
        >
          {selectedFolder === null && (
            <span
              aria-hidden="true"
              className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-primary-500"
            />
          )}
          <Home className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate flex-1 text-left">All Files</span>
          {folders.length > 0 && totalFolderFiles > 0 && (
            <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-surface-secondary text-ink-muted">
              {folders.length}
            </span>
          )}
        </button>

        {loading ? (
          <FolderSkeleton />
        ) : (
          folders.map((folder) => {
            const isSelected = selectedFolder === folder._id;
            return (
              <div
                key={folder._id}
                className={`relative flex items-center gap-1 rounded-lg border transition-colors duration-150 group ${
                  isSelected
                    ? 'bg-accent-soft border-accent-border'
                    : 'border-transparent hover:bg-surface-hover'
                }`}
              >
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-primary-500"
                  />
                )}
                <button
                  type="button"
                  onClick={() => handleFolderSelect(folder._id)}
                  aria-current={isSelected ? 'page' : undefined}
                  className={`flex-1 min-w-0 flex items-center gap-2 pl-3 pr-1 py-2.5 text-sm text-left rounded-lg ${
                    isSelected ? 'text-accent font-semibold' : 'text-ink-secondary group-hover:text-ink font-medium'
                  }`}
                  title={folder.name}
                >
                  <Folder
                    className={`w-4 h-4 shrink-0 ${
                      isSelected ? 'text-accent' : 'text-ink-muted group-hover:text-ink-secondary'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate flex-1">{folder.name}</span>
                  <span
                    className={`text-xs px-1.5 py-0.5 rounded-md shrink-0 ${
                      isSelected
                        ? 'bg-primary-500/20 text-accent font-medium'
                        : 'bg-surface-secondary text-ink-muted'
                    }`}
                  >
                    {folder.fileCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteTarget(folder);
                  }}
                  className="mr-1 p-1 rounded-md text-ink-muted hover:text-status-danger hover:bg-red-500/10 transition-all md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100 shrink-0"
                  title={`Delete folder ${folder.name}`}
                  aria-label={`Delete folder ${folder.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })
        )}

        {!loading && folders.length === 0 && (
          <div className="py-8 px-3 text-center">
            <div className="w-11 h-11 rounded-xl bg-surface-secondary border border-border-subtle flex items-center justify-center mx-auto mb-2.5">
              <FolderPlus className="w-5 h-5 text-ink-muted" aria-hidden="true" />
            </div>
            <p className="text-ink-secondary text-xs font-medium mb-1">No folders yet</p>
            <p className="text-ink-muted text-xs">
              Click <span className="text-accent font-semibold">+</span> above to organize files
            </p>
          </div>
        )}
      </nav>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Folder"
        message={`Delete "${deleteTarget?.name}"? Files inside will be moved back to All Files.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={handleDeleteFolder}
        onCancel={() => setDeleteTarget(null)}
        loading={deleting}
      />
    </>
  );

  if (isMobileOpen) {
    return (
      <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Folders drawer">
        <div
          className="absolute inset-0 modal-backdrop animate-fade-in"
          onClick={onMobileClose}
        />
        <aside
          className="absolute top-0 left-0 w-72 max-w-[85vw] h-full bg-sidebar border-r border-border p-4 flex flex-col animate-slide-right z-10"
          style={{ boxShadow: 'var(--shadow-lg)' }}
        >
          {sidebarContent}
        </aside>
      </div>
    );
  }

  return (
    <aside className="w-64 lg:w-72 shrink-0 bg-sidebar border-r border-border p-4 flex-col hidden md:flex">
      {sidebarContent}
    </aside>
  );
};

export default FolderList;
