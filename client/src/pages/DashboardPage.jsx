import { useState, useEffect, useCallback, useRef } from 'react';
import Navbar from '../components/Navbar';
import FolderList from '../components/FolderList';
import UploadZone from '../components/UploadZone';
import FileCard from '../components/FileCard';
import AnalyticsPanel from '../components/AnalyticsPanel';
import BackgroundPattern from '../components/BackgroundPattern';
import api, { filesAPI, foldersAPI } from '../services/api';
import {
  FileX,
  Filter,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  FolderOpen,
  SearchX,
  AlertTriangle,
  RotateCw,
  Upload,
} from 'lucide-react';
import { FileListSkeleton } from '../components/SkeletonLoader';
import toast from 'react-hot-toast';

/**
 * DashboardPage
 * Primary cloud storage workspace with folder navigation, storage analytics,
 * upload dropzone, file search/sort/filter toolbar, file cards, and pagination.
 */
const DashboardPage = () => {
  const [files, setFiles] = useState([]);
  const [folders, setFolders] = useState([]);
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [sortBy, setSortBy] = useState('date_desc');
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [filesError, setFilesError] = useState('');
  const [loadingFolders, setLoadingFolders] = useState(true);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({});
  const [maxFileSize, setMaxFileSize] = useState(null);
  const [maxUserStorage, setMaxUserStorage] = useState(null);
  const [analyticsKey, setAnalyticsKey] = useState(0);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const filesRequestSeqRef = useRef(0);
  const filesAbortRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const fetchConfig = async () => {
      try {
        const res = await api.get('/health', { signal: controller.signal });
        setMaxFileSize(res.data.data?.maxFileSize ?? null);
        setMaxUserStorage(res.data.data?.maxUserStorage ?? null);
      } catch {
        // Fall back to default limits when offline or canceled
      }
    };
    fetchConfig();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchFolders = useCallback(async (signal) => {
    setLoadingFolders(true);
    try {
      const res = await foldersAPI.getAll(signal ? { signal } : {});
      const nextFolders = res.data.data.folders;
      setFolders(nextFolders);
      setSelectedFolder((current) => {
        if (current && !nextFolders.some((f) => f._id === current)) {
          return null;
        }
        return current;
      });
    } catch (err) {
      if (err.name !== 'CanceledError' && err.code !== 'ERR_CANCELED') {
        toast.error('Failed to load folders', { id: 'folders-load-err' });
      }
    } finally {
      setLoadingFolders(false);
    }
  }, []);

  const fetchFiles = useCallback(async () => {
    if (filesAbortRef.current) {
      filesAbortRef.current.abort();
    }
    const controller = new AbortController();
    filesAbortRef.current = controller;
    const seq = ++filesRequestSeqRef.current;

    setLoadingFiles(true);
    setFilesError('');
    try {
      const params = { page, limit: 12, sort: sortBy };
      if (selectedFolder) params.folderId = selectedFolder;
      if (debouncedSearch) params.search = debouncedSearch;
      if (typeFilter) params.type = typeFilter;

      const res = await filesAPI.getAll(params, { signal: controller.signal });
      if (seq !== filesRequestSeqRef.current) return;

      setFiles(res.data.data.files);
      setPagination(res.data.data.pagination || {});
    } catch (err) {
      if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') return;
      if (seq === filesRequestSeqRef.current) {
        const msg = err.response?.data?.message || 'Failed to load files';
        setFilesError(msg);
        toast.error(msg, { id: 'files-load-err' });
      }
    } finally {
      if (seq === filesRequestSeqRef.current) {
        setLoadingFiles(false);
      }
    }
  }, [selectedFolder, debouncedSearch, typeFilter, sortBy, page]);

  const handleFileMutation = useCallback(() => {
    fetchFiles();
    fetchFolders();
    setAnalyticsKey((k) => k + 1);
  }, [fetchFiles, fetchFolders]);

  const handleFoldersChange = useCallback(() => {
    fetchFolders();
    fetchFiles();
    setAnalyticsKey((k) => k + 1);
  }, [fetchFolders, fetchFiles]);

  const handleSelectFolder = useCallback((folderId) => {
    setSelectedFolder(folderId);
    setPage(1);
  }, []);

  const handleTypeFilterChange = useCallback((nextType) => {
    setTypeFilter(nextType);
    setPage(1);
  }, []);

  const handleSortChange = useCallback((nextSort) => {
    setSortBy(nextSort);
    setPage(1);
  }, []);

  const clearFilters = () => {
    setSearchQuery('');
    setDebouncedSearch('');
    setTypeFilter('');
    setPage(1);
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchFolders(controller.signal);
    return () => controller.abort();
  }, [fetchFolders]);

  useEffect(() => {
    fetchFiles();
    return () => {
      if (filesAbortRef.current) {
        filesAbortRef.current.abort();
      }
    };
  }, [fetchFiles]);

  const typeFilters = [
    { value: '', label: 'All' },
    { value: 'image', label: 'Images' },
    { value: 'pdf', label: 'PDFs' },
    { value: 'document', label: 'Docs' },
  ];

  const sortOptions = [
    { value: 'date_desc', label: 'Newest First' },
    { value: 'date_asc', label: 'Oldest First' },
    { value: 'name_asc', label: 'Name (A-Z)' },
    { value: 'name_desc', label: 'Name (Z-A)' },
    { value: 'size_desc', label: 'Size (Largest)' },
    { value: 'size_asc', label: 'Size (Smallest)' },
  ];

  const currentFolderObj = selectedFolder
    ? folders.find((f) => f._id === selectedFolder)
    : null;
  const activeScopeName = currentFolderObj?.name || 'All Files';
  const hasActiveFilters = Boolean(debouncedSearch || typeFilter);
  const totalCount = pagination.total ?? files.length;

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Navbar searchQuery={searchQuery} onSearchChange={setSearchQuery} showSearch={true} />

      <div className="flex flex-1 min-h-0">
        {/* Desktop Folder Sidebar */}
        <FolderList
          folders={folders}
          selectedFolder={selectedFolder}
          onSelectFolder={handleSelectFolder}
          onFoldersChange={handleFoldersChange}
          loading={loadingFolders}
        />

        {/* Mobile Folder Drawer */}
        {mobileSidebarOpen && (
          <FolderList
            folders={folders}
            selectedFolder={selectedFolder}
            onSelectFolder={handleSelectFolder}
            onFoldersChange={handleFoldersChange}
            loading={loadingFolders}
            isMobileOpen={true}
            onMobileClose={() => setMobileSidebarOpen(false)}
          />
        )}

        {/* Main Workspace */}
        <main className="relative flex-1 min-w-0 overflow-y-auto">
          {!loadingFiles && files.length === 0 && <BackgroundPattern variant="dashboard" />}

          <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
            {/* Workspace Heading & Mobile Folder Selector */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-ink truncate">
                    {selectedFolder ? activeScopeName : 'My Vault'}
                  </h1>
                  {selectedFolder && (
                    <button
                      type="button"
                      onClick={() => handleSelectFolder(null)}
                      className="badge-neutral hover:border-accent-border hover:text-accent cursor-pointer transition-colors"
                    >
                      All Files
                    </button>
                  )}
                </div>
                <p className="text-sm text-ink-secondary mt-0.5">
                  {selectedFolder
                    ? `Viewing files inside "${activeScopeName}".`
                    : 'Upload, organize, and securely share your files.'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                className="btn-secondary md:hidden w-fit shrink-0"
                id="mobile-sidebar-btn"
              >
                <FolderOpen className="w-4 h-4 text-accent" aria-hidden="true" />
                <span className="truncate max-w-[160px]">{activeScopeName}</span>
              </button>
            </div>

            {/* Storage & Activity Analytics */}
            <AnalyticsPanel refreshKey={analyticsKey} maxStorage={maxUserStorage} />

            {/* File Upload Area */}
            <UploadZone
              folderId={selectedFolder}
              onUploadComplete={handleFileMutation}
              maxFileSize={maxFileSize}
            />

            {/* Files Section Header & Controls */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between mt-7 mb-4 gap-3 pb-3 border-b border-border">
              <div className="flex items-baseline gap-2.5 min-w-0">
                <h2 className="text-base sm:text-lg font-semibold text-ink truncate">
                  {activeScopeName}
                </h2>
                <span className="text-xs font-medium text-ink-muted shrink-0">
                  {loadingFiles
                    ? 'Loading...'
                    : `${totalCount} file${totalCount !== 1 ? 's' : ''}`}
                </span>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                {/* Sort Selector */}
                <div className="flex items-center gap-1.5">
                  <ArrowUpDown className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                  <select
                    value={sortBy}
                    onChange={(e) => handleSortChange(e.target.value)}
                    className="input-field py-1.5 px-2.5 text-xs sm:text-sm w-auto cursor-pointer"
                    id="sort-select"
                    aria-label="Sort files"
                  >
                    {sortOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Category Filter Pills */}
                <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter by file type">
                  <Filter className="w-4 h-4 text-ink-muted shrink-0 hidden sm:inline" aria-hidden="true" />
                  {typeFilters.map((filter) => {
                    const isSelected = typeFilter === filter.value;
                    return (
                      <button
                        key={filter.value || 'all'}
                        type="button"
                        onClick={() => handleTypeFilterChange(filter.value)}
                        aria-pressed={isSelected}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors duration-150 ${
                          isSelected
                            ? 'bg-accent-soft text-accent border-accent-border'
                            : 'bg-surface border-border text-ink-secondary hover:bg-surface-hover hover:text-ink'
                        }`}
                      >
                        {filter.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* File Listing / Error / Empty States */}
            {loadingFiles ? (
              <FileListSkeleton count={4} />
            ) : filesError ? (
              <div className="surface-card p-10 text-center flex flex-col items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-red-500/12 border border-red-500/25 flex items-center justify-center">
                  <AlertTriangle className="w-6 h-6 text-status-danger" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-ink">Unable to load files</h3>
                  <p className="text-sm text-ink-secondary mt-1">{filesError}</p>
                </div>
                <button type="button" onClick={fetchFiles} className="btn-secondary mt-1">
                  <RotateCw className="w-4 h-4" aria-hidden="true" />
                  Try again
                </button>
              </div>
            ) : files.length === 0 ? (
              hasActiveFilters ? (
                <div className="surface-card p-10 sm:p-12 text-center flex flex-col items-center gap-3">
                  <div className="w-14 h-14 rounded-2xl bg-surface-secondary border border-border flex items-center justify-center">
                    <SearchX className="w-7 h-7 text-ink-muted" aria-hidden="true" />
                  </div>
                  <div className="max-w-sm">
                    <h3 className="text-base font-semibold text-ink">No matching files</h3>
                    <p className="text-sm text-ink-secondary mt-1">
                      {debouncedSearch
                        ? `No files matched "${debouncedSearch}"${typeFilter ? ` in ${typeFilter}s` : ''}.`
                        : 'No files matched your active filter in this view.'}
                    </p>
                  </div>
                  <button type="button" onClick={clearFilters} className="btn-secondary mt-1">
                    Clear filters
                  </button>
                </div>
              ) : (
                <div className="surface-card p-10 sm:p-12 text-center flex flex-col items-center gap-3">
                  <div className="w-14 h-14 rounded-2xl bg-accent-soft border border-accent-border flex items-center justify-center">
                    <FileX className="w-7 h-7 text-accent" aria-hidden="true" />
                  </div>
                  <div className="max-w-sm">
                    <h3 className="text-base font-semibold text-ink">
                      {selectedFolder ? `"${activeScopeName}" is empty` : 'No uploaded files yet'}
                    </h3>
                    <p className="text-sm text-ink-secondary mt-1">
                      {selectedFolder
                        ? 'Upload files directly into this folder or move existing files here.'
                        : 'Drag and drop files into the upload area above or choose a file from your device.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => document.getElementById('file-input')?.click()}
                    className="btn-primary mt-1"
                  >
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    Upload your first file
                  </button>
                </div>
              )
            ) : (
              <>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                  {files.map((file) => (
                    <FileCard
                      key={file._id}
                      file={file}
                      folders={folders}
                      onFileChange={handleFileMutation}
                      showFolderBadge={selectedFolder === null}
                    />
                  ))}
                </div>

                {pagination.totalPages > 1 && (
                  <div className="flex items-center justify-center gap-3 mt-6" id="files-pagination">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={!pagination.hasPrevPage}
                      className="btn-secondary h-9 px-3"
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                      <span className="hidden sm:inline">Previous</span>
                    </button>
                    <span className="text-sm text-ink-secondary px-2">
                      Page <span className="text-ink font-semibold">{pagination.page}</span> of{' '}
                      <span className="text-ink font-semibold">{pagination.totalPages}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setPage((p) => p + 1)}
                      disabled={!pagination.hasNextPage}
                      className="btn-secondary h-9 px-3"
                      aria-label="Next page"
                    >
                      <span className="hidden sm:inline">Next</span>
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};

export default DashboardPage;
