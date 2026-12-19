import { useState, useEffect } from 'react';
import { activityAPI } from '../services/api';
import {
  HardDrive,
  FileText,
  Image,
  File,
  TrendingUp,
  Upload,
  Download,
  Trash2,
  Edit3,
  Share2,
  LogIn,
  UserPlus,
  Move,
  Copy,
  FolderPlus,
  FolderMinus,
  KeyRound,
  ShieldOff,
  FileSpreadsheet,
  Presentation,
  FileArchive,
} from 'lucide-react';
import { AnalyticsSkeleton } from './SkeletonLoader';

const DEFAULT_QUOTA_BYTES = 100 * 1024 * 1024; // 100 MiB fallback

const formatSize = (bytes) => {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const getCategoryIcon = (category) => {
  switch (category) {
    case 'Images':
      return <Image className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />;
    case 'PDFs':
      return <FileText className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />;
    case 'Documents':
      return <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />;
    case 'Spreadsheets':
      return <FileSpreadsheet className="w-4 h-4 text-green-600 dark:text-green-400 shrink-0" aria-hidden="true" />;
    case 'Presentations':
      return <Presentation className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" aria-hidden="true" />;
    case 'Archives':
      return <FileArchive className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />;
    default:
      return <File className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />;
  }
};

const getActionConfig = (action) => {
  const configs = {
    UPLOAD: { Icon: Upload, label: 'Uploaded', color: 'text-emerald-600 dark:text-emerald-400' },
    DOWNLOAD: { Icon: Download, label: 'Downloaded', color: 'text-blue-600 dark:text-blue-400' },
    DELETE: { Icon: Trash2, label: 'Deleted', color: 'text-red-600 dark:text-red-400' },
    RENAME: { Icon: Edit3, label: 'Renamed', color: 'text-amber-600 dark:text-amber-400' },
    MOVE: { Icon: Move, label: 'Moved', color: 'text-primary-600 dark:text-primary-400' },
    COPY: { Icon: Copy, label: 'Copied', color: 'text-violet-600 dark:text-violet-400' },
    SHARE: { Icon: Share2, label: 'Shared', color: 'text-cyan-600 dark:text-cyan-400' },
    REVOKE_SHARE: { Icon: ShieldOff, label: 'Revoked share', color: 'text-rose-600 dark:text-rose-400' },
    CREATE_FOLDER: { Icon: FolderPlus, label: 'Created folder', color: 'text-emerald-600 dark:text-emerald-400' },
    DELETE_FOLDER: { Icon: FolderMinus, label: 'Deleted folder', color: 'text-red-600 dark:text-red-400' },
    CHANGE_PASSWORD: { Icon: KeyRound, label: 'Changed password', color: 'text-amber-600 dark:text-amber-400' },
    LOGIN: { Icon: LogIn, label: 'Logged in', color: 'text-ink-secondary' },
    REGISTER: { Icon: UserPlus, label: 'Registered', color: 'text-primary-600 dark:text-primary-400' },
  };
  return configs[action] || { Icon: File, label: action, color: 'text-ink-secondary' };
};

const timeAgo = (dateStr) => {
  const diff = Math.max(0, Date.now() - new Date(dateStr).getTime());
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
};

/**
 * AnalyticsPanel
 * Dashboard overview cards showing storage allowance usage, file distribution, and recent activity.
 */
const AnalyticsPanel = ({ refreshKey, maxStorage }) => {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();

    const fetchAnalytics = async () => {
      try {
        setLoading(true);
        const res = await activityAPI.getAnalytics({ signal: controller.signal });
        setAnalytics(res.data.data);
      } catch (err) {
        if (err.name !== 'CanceledError' && err.code !== 'ERR_CANCELED') {
          // Non-fatal: dashboard continues operating without analytics
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchAnalytics();
    return () => controller.abort();
  }, [refreshKey]);

  if (loading) {
    return <AnalyticsSkeleton />;
  }

  if (!analytics) return null;

  const effectiveQuota = analytics.storage.quota || maxStorage || DEFAULT_QUOTA_BYTES;
  const rawPercent = effectiveQuota > 0 ? (analytics.storage.totalSize / effectiveQuota) * 100 : 0;
  const storagePercent = Math.min(100, rawPercent);

  const progressColorClass =
    storagePercent >= 95
      ? 'bg-red-600 dark:bg-red-500'
      : storagePercent >= 75
        ? 'bg-amber-600 dark:bg-amber-400'
        : 'bg-primary-600 dark:bg-primary-400';

  const statusBadgeClass =
    storagePercent >= 95
      ? 'badge-red'
      : storagePercent >= 75
        ? 'badge-amber'
        : 'badge-primary';

  return (
    <section
      aria-label="Storage and activity overview"
      className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6 animate-fade-in"
      id="analytics-panel"
    >
      {/* Storage Usage Card */}
      <div className="surface-card p-5 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-accent-soft border border-accent-border flex items-center justify-center">
                <HardDrive className="w-4 h-4 text-accent" aria-hidden="true" />
              </div>
              <h2 className="text-sm font-medium text-ink-secondary">Storage Used</h2>
            </div>
            <span className={statusBadgeClass}>{Math.round(storagePercent)}%</span>
          </div>

          <p className="text-2xl font-bold text-ink tracking-tight">
            {formatSize(analytics.storage.totalSize)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {analytics.storage.totalFiles} file{analytics.storage.totalFiles !== 1 ? 's' : ''} of{' '}
            {formatSize(effectiveQuota)} allowance
          </p>
        </div>

        <div className="mt-4">
          <div
            role="progressbar"
            aria-valuenow={Math.round(storagePercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Storage quota used"
            className="w-full h-2 bg-surface-secondary rounded-full overflow-hidden border border-border-subtle"
          >
            <div
              className={`h-full rounded-full transition-all duration-500 ${progressColorClass}`}
              style={{ width: `${analytics.storage.totalSize > 0 ? Math.max(3, storagePercent) : 0}%` }}
            />
          </div>
        </div>
      </div>

      {/* File Types Card */}
      <div className="surface-card p-5">
        <div className="flex items-center gap-2.5 mb-3.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/12 border border-emerald-500/20 flex items-center justify-center">
            <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-medium text-ink-secondary">File Types</h2>
        </div>

        {analytics.filesByType.length > 0 ? (
          <div className="space-y-2.5">
            {analytics.filesByType.map((cat) => (
              <div key={cat._id} className="flex items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-2 min-w-0">
                  {getCategoryIcon(cat._id)}
                  <span className="text-ink truncate">{cat._id}</span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="text-xs text-ink-muted">{formatSize(cat.size)}</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-surface-secondary text-ink">
                    {cat.count}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-4 text-xs text-ink-muted">
            No file distribution yet. Upload files to see category totals.
          </div>
        )}
      </div>

      {/* Recent Activity Card */}
      <div className="surface-card p-5">
        <div className="flex items-center gap-2.5 mb-3.5">
          <div className="w-8 h-8 rounded-lg bg-amber-500/12 border border-amber-500/20 flex items-center justify-center">
            <TrendingUp className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-medium text-ink-secondary">Recent Activity</h2>
        </div>

        {analytics.recentActivity.length > 0 ? (
          <div className="space-y-2.5">
            {analytics.recentActivity.slice(0, 4).map((log) => {
              const cfg = getActionConfig(log.action);
              const { Icon } = cfg;
              return (
                <div key={log._id} className="flex items-center gap-2.5 text-xs">
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${cfg.color}`} aria-hidden="true" />
                  <p className="flex-1 min-w-0 text-ink truncate" title={log.resourceName || cfg.label}>
                    <span className="font-medium">{cfg.label}</span>
                    {log.resourceName ? (
                      <span className="text-ink-secondary"> · {log.resourceName}</span>
                    ) : null}
                  </p>
                  <span className="text-ink-muted whitespace-nowrap shrink-0">
                    {timeAgo(log.createdAt)}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-4 text-xs text-ink-muted">
            No recent activity recorded yet.
          </div>
        )}
      </div>
    </section>
  );
};

export default AnalyticsPanel;
