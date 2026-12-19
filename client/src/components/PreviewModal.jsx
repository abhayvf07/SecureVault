import { useState, useEffect, useId, useCallback } from 'react';
import { X, Download, Loader2, FileX, RotateCw } from 'lucide-react';
import { filesAPI } from '../services/api';
import FileIcon from './FileIcon';
import Modal from './Modal';
import toast from 'react-hot-toast';

const formatFileSize = (bytes) => {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/**
 * PreviewModal
 * Accessible document viewer for images (including SVGs safely inside <img>), PDFs, and plain text.
 */
const PreviewModal = ({ file, onClose }) => {
  const titleId = useId();
  const [blobUrl, setBlobUrl] = useState(null);
  const [textContent, setTextContent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const isImage = file.mimeType?.startsWith('image/');
  const isPdf = file.mimeType === 'application/pdf';
  const isText = file.mimeType === 'text/plain';
  const canPreview = isImage || isPdf || isText;

  useEffect(() => {
    if (!canPreview) {
      setLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    let createdObjectUrl = null;
    let cancelled = false;

    const loadPreview = async () => {
      try {
        setLoading(true);
        setError(null);
        setTextContent(null);
        setBlobUrl(null);

        const blob = await filesAPI.getBlob(file._id, { signal: controller.signal });
        if (cancelled) return;

        if (isText) {
          const text = await blob.text();
          if (!cancelled) setTextContent(text);
        } else {
          const safeBlob = new Blob([blob], { type: file.mimeType || blob.type });
          createdObjectUrl = URL.createObjectURL(safeBlob);
          if (!cancelled) {
            setBlobUrl(createdObjectUrl);
          } else {
            URL.revokeObjectURL(createdObjectUrl);
          }
        }
      } catch (err) {
        if (!cancelled && err.name !== 'CanceledError' && err.code !== 'ERR_CANCELED') {
          setError('Failed to load file preview');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadPreview();

    return () => {
      cancelled = true;
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [file._id, file.mimeType, canPreview, isText, reloadKey]);

  const handleDownload = useCallback(async () => {
    try {
      await filesAPI.download(file._id, file.originalName);
      toast.success('Download started', { id: 'download-started' });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Download failed', { id: 'download-error' });
    }
  }, [file._id, file.originalName]);

  const renderPreview = () => {
    if (loading) {
      return (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <Loader2 className="w-8 h-8 text-accent animate-spin" aria-hidden="true" />
          <p className="text-sm text-ink-secondary">Loading preview...</p>
        </div>
      );
    }

    if (error) {
      return (
        <div className="flex flex-col items-center justify-center py-16 px-4 gap-3 text-center">
          <div className="w-12 h-12 rounded-2xl bg-red-500/12 border border-red-500/25 flex items-center justify-center">
            <FileX className="w-6 h-6 text-status-danger" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-ink">{error}</p>
          <div className="flex items-center gap-2.5 mt-2 flex-wrap justify-center">
            <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="btn-secondary">
              <RotateCw className="w-4 h-4" aria-hidden="true" />
              Retry
            </button>
            <button type="button" onClick={handleDownload} className="btn-primary">
              <Download className="w-4 h-4" aria-hidden="true" />
              Download Instead
            </button>
          </div>
        </div>
      );
    }

    if (isImage && blobUrl) {
      return (
        <div className="flex items-center justify-center max-h-[70vh] overflow-auto p-4 rounded-xl bg-surface-secondary border border-border-subtle">
          <img
            src={blobUrl}
            alt={file.originalName}
            className="max-w-full max-h-[64vh] object-contain rounded-lg"
          />
        </div>
      );
    }

    if (isPdf && blobUrl) {
      return (
        <iframe
          src={blobUrl}
          title={file.originalName}
          className="w-full h-[70vh] rounded-xl border border-border bg-white"
        />
      );
    }

    if (isText && textContent !== null) {
      return (
        <div className="max-h-[70vh] overflow-auto p-4 sm:p-5 bg-surface-secondary rounded-xl border border-border">
          <pre className="text-xs sm:text-sm text-ink whitespace-pre-wrap break-words font-mono leading-relaxed">
            {textContent}
          </pre>
        </div>
      );
    }

    return (
      <div className="flex flex-col items-center justify-center py-16 px-4 gap-4 text-center">
        <FileIcon mimeType={file.mimeType} size={30} withContainer containerClassName="w-16 h-16" />
        <div>
          <p className="text-base font-semibold text-ink mb-1">Preview not available</p>
          <p className="text-sm text-ink-secondary">
            Files of type <span className="font-mono text-xs">{file.mimeType}</span> cannot be previewed directly.
          </p>
        </div>
        <button type="button" onClick={handleDownload} className="btn-primary mt-1">
          <Download className="w-4 h-4" aria-hidden="true" />
          Download File
        </button>
      </div>
    );
  };

  return (
    <Modal isOpen={true} onClose={onClose} maxWidth="max-w-4xl" labelledBy={titleId}>
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border">
        <div className="flex items-center gap-3 min-w-0">
          <FileIcon mimeType={file.mimeType} size={18} withContainer containerClassName="w-9 h-9" />
          <div className="min-w-0">
            <h3 id={titleId} className="text-sm font-semibold text-ink truncate" title={file.originalName}>
              {file.originalName}
            </h3>
            <p className="text-xs text-ink-muted truncate">
              {file.mimeType}
              {file.size ? ` · ${formatFileSize(file.size)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownload}
            className="btn-secondary h-9 px-3 text-xs"
            title="Download file"
            aria-label={`Download ${file.originalName}`}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Download</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn-icon"
            title="Close preview"
            aria-label="Close preview"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-5">{renderPreview()}</div>
    </Modal>
  );
};

export default PreviewModal;
