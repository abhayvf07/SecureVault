import { useState, useRef, useCallback, useEffect } from 'react';
import { CloudUpload, X, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { filesAPI } from '../services/api';

const DEFAULT_MAX_SIZE = 5 * 1024 * 1024; // 5 MiB fallback
const ACCEPTED_TYPES = 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.webp,.svg';
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.msi', '.com', '.scr',
  '.pif', '.vbs', '.js', '.mjs', '.cjs', '.json', '.wsf',
  '.ps1', '.dll', '.html', '.htm', '.xhtml', '.php', '.jsp',
  '.asp', '.aspx', '.hta', '.jar', '.apk', '.py', '.rb',
]);

const formatFileSize = (bytes) => {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/**
 * UploadZone
 * Compact drag-and-drop + keyboard-accessible upload area with real per-file progress.
 */
const UploadZone = ({ folderId, onUploadComplete, maxFileSize }) => {
  const [isDragging, setIsDragging] = useState(false);
  const [uploads, setUploads] = useState([]);
  const fileInputRef = useRef(null);
  const clearTimerRef = useRef(null);

  const effectiveMax = maxFileSize || DEFAULT_MAX_SIZE;
  const maxSizeMB = (effectiveMax / (1024 * 1024)).toFixed(effectiveMax % (1024 * 1024) === 0 ? 0 : 1);
  const isUploading = uploads.some((u) => u.status === 'uploading');

  useEffect(() => {
    return () => {
      if (clearTimerRef.current) {
        clearTimeout(clearTimerRef.current);
      }
    };
  }, []);

  const uploadFile = useCallback(
    async (file, uploadId) => {
      if (file.size === 0) {
        setUploads((prev) =>
          prev.map((u) => (u.id === uploadId ? { ...u, status: 'error', error: 'Empty files cannot be uploaded' } : u))
        );
        return;
      }

      if (file.size > effectiveMax) {
        setUploads((prev) =>
          prev.map((u) => (u.id === uploadId ? { ...u, status: 'error', error: `Exceeds ${maxSizeMB} MB limit` } : u))
        );
        return;
      }

      const parts = file.name.split('.');
      const ext = parts.length > 1 ? '.' + parts.pop().toLowerCase() : '';
      if (!ext || BLOCKED_EXTENSIONS.has(ext)) {
        setUploads((prev) =>
          prev.map((u) =>
            u.id === uploadId
              ? { ...u, status: 'error', error: ext ? `"${ext}" files are not allowed` : 'File extension required' }
              : u
          )
        );
        return;
      }

      try {
        const formData = new FormData();
        formData.append('file', file);
        if (folderId) {
          formData.append('folderId', folderId);
        }

        await filesAPI.upload(formData, {
          onUploadProgress: (progressEvent) => {
            if (!progressEvent.total) return;
            const percent = Math.min(100, Math.round((progressEvent.loaded / progressEvent.total) * 100));
            setUploads((prev) =>
              prev.map((u) => (u.id === uploadId ? { ...u, progress: percent, hasProgress: true } : u))
            );
          },
        });

        setUploads((prev) =>
          prev.map((u) => (u.id === uploadId ? { ...u, status: 'done', progress: 100 } : u))
        );
      } catch (err) {
        const errorMsg = err.response?.data?.message || 'Upload failed';
        setUploads((prev) =>
          prev.map((u) => (u.id === uploadId ? { ...u, status: 'error', error: errorMsg } : u))
        );
      }
    },
    [folderId, effectiveMax, maxSizeMB]
  );

  const processFiles = useCallback(
    async (fileList) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      if (clearTimerRef.current) {
        clearTimeout(clearTimerRef.current);
      }

      const newUploads = files.map((file, idx) => ({
        id: `${Date.now()}-${idx}`,
        name: file.name,
        size: file.size,
        progress: 0,
        hasProgress: false,
        status: 'uploading',
        error: null,
      }));

      setUploads((prev) => [...prev, ...newUploads]);

      for (let i = 0; i < files.length; i++) {
        await uploadFile(files[i], newUploads[i].id);
      }

      onUploadComplete();

      clearTimerRef.current = setTimeout(() => {
        setUploads((prev) => prev.filter((u) => u.status !== 'done'));
      }, 3000);
    },
    [uploadFile, onUploadComplete]
  );

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);

      const files = e.dataTransfer.files;
      if (files.length > 0 && !isUploading) {
        processFiles(files);
      }
    },
    [processFiles, isUploading]
  );

  const handleFileSelect = (e) => {
    const files = e.target.files;
    if (files.length > 0) {
      processFiles(files);
    }
    e.target.value = '';
  };

  const removeUploadEntry = (id) => {
    setUploads((prev) => prev.filter((u) => u.id !== id));
  };

  const openFilePicker = () => {
    if (!isUploading) {
      fileInputRef.current?.click();
    }
  };

  return (
    <section aria-label="File upload">
      <div
        role="button"
        tabIndex={isUploading ? -1 : 0}
        aria-disabled={isUploading}
        aria-label="Upload files: drop files here or press Enter to browse your device"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={openFilePicker}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openFilePicker();
          }
        }}
        className={`relative rounded-2xl border-2 border-dashed px-5 py-6 text-center cursor-pointer transition-colors duration-150 group ${
          isDragging
            ? 'border-primary-500 bg-accent-soft'
            : 'border-border bg-surface hover:border-primary-500/60 hover:bg-surface-hover/60'
        } ${isUploading ? 'pointer-events-none opacity-75' : ''}`}
        id="upload-zone"
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_TYPES}
          onChange={handleFileSelect}
          className="hidden"
          id="file-input"
        />

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 text-center sm:text-left">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors duration-150 ${
              isDragging
                ? 'bg-primary-600 text-white'
                : 'bg-accent-soft border border-accent-border text-accent group-hover:bg-primary-600 group-hover:text-white'
            }`}
          >
            <CloudUpload className="w-5 h-5" aria-hidden="true" />
          </div>

          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">
              {isDragging ? 'Release to upload your files' : 'Drop your files here'}{' '}
              {!isDragging && (
                <span className="font-normal text-ink-secondary">
                  or <span className="text-accent font-medium underline-offset-2 group-hover:underline">click to browse your device</span>
                </span>
              )}
            </p>
            <p className="text-xs text-ink-muted mt-1">
              Supports Images, PDF, Word, Excel, PowerPoint, TXT, CSV, ZIP, RAR — up to {maxSizeMB} MB per file
            </p>
          </div>
        </div>
      </div>

      {uploads.length > 0 && (
        <div className="mt-3 space-y-2 animate-slide-down" aria-live="polite">
          {uploads.map((upload) => (
            <div
              key={upload.id}
              className={`surface-card p-3 flex items-center gap-3 animate-fade-in ${
                upload.status === 'error' ? 'border-red-500/35' : ''
              }`}
            >
              {upload.status === 'uploading' && (
                <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" aria-hidden="true" />
              )}
              {upload.status === 'done' && (
                <CheckCircle2 className="w-4 h-4 text-status-success shrink-0" aria-hidden="true" />
              )}
              {upload.status === 'error' && (
                <AlertCircle className="w-4 h-4 text-status-danger shrink-0" aria-hidden="true" />
              )}

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-ink truncate" title={upload.name}>
                    {upload.name}
                  </p>
                  <span className="text-xs text-ink-muted shrink-0">
                    {formatFileSize(upload.size)}
                  </span>
                </div>

                {upload.status === 'uploading' && (
                  <div className="w-full h-1.5 rounded-full bg-surface-secondary overflow-hidden mt-2">
                    <div
                      className="h-full bg-primary-600 transition-all duration-150 rounded-full"
                      style={{ width: `${upload.hasProgress ? upload.progress : 15}%` }}
                    />
                  </div>
                )}
                {upload.status === 'done' && (
                  <p className="text-xs text-status-success mt-0.5">Uploaded</p>
                )}
                {upload.status === 'error' && (
                  <p className="text-xs text-status-danger mt-0.5 break-words">{upload.error}</p>
                )}
              </div>

              {upload.status === 'uploading' && upload.hasProgress && (
                <span className="text-xs font-medium text-ink-secondary shrink-0 tabular-nums">
                  {upload.progress}%
                </span>
              )}

              {upload.status !== 'uploading' && (
                <button
                  type="button"
                  onClick={() => removeUploadEntry(upload.id)}
                  className="btn-ghost p-1 shrink-0"
                  aria-label={`Dismiss ${upload.name}`}
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default UploadZone;
