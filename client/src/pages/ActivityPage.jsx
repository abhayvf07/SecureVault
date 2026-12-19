import { useState, useEffect, useCallback } from 'react';
import { activityAPI } from '../services/api';
import Navbar from '../components/Navbar';
import BackgroundPattern from '../components/BackgroundPattern';
import { ActivitySkeleton } from '../components/SkeletonLoader';
import toast from 'react-hot-toast';
import {
  Upload,
  Download,
  Trash2,
  Edit3,
  Share2,
  LogIn,
  UserPlus,
  File,
  ChevronLeft,
  ChevronRight,
  Filter,
  Activity,
  Move,
  Copy,
  FolderPlus,
  FolderMinus,
  KeyRound,
  ShieldOff,
  AlertTriangle,
  RotateCw,
} from 'lucide-react';

/**
 * ActivityPage
 * Account activity history timeline with action filtering, pagination, and theme-aware styling.
 */
const ActivityPage = () => {
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [page, setPage] = useState(1);

  const actionTypes = [
    { value: '', label: 'All', icon: null },
    { value: 'UPLOAD', label: 'Uploads', icon: Upload },
    { value: 'DOWNLOAD', label: 'Downloads', icon: Download },
    { value: 'DELETE', label: 'Deletes', icon: Trash2 },
    { value: 'RENAME', label: 'Renames', icon: Edit3 },
    { value: 'MOVE', label: 'Moves', icon: Move },
    { value: 'COPY', label: 'Copies', icon: Copy },
    { value: 'SHARE', label: 'Shares', icon: Share2 },
    { value: 'LOGIN', label: 'Logins', icon: LogIn },
  ];

  const fetchLogs = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      try {
        const params = { page, limit: 20 };
        if (actionFilter) params.action = actionFilter;

        const res = await activityAPI.getLogs(params, signal ? { signal } : {});
        setLogs(res.data.data.logs);
        setPagination(res.data.data.pagination);
      } catch (err) {
        if (err.name !== 'CanceledError' && err.code !== 'ERR_CANCELED') {
          const msg = err.response?.data?.message || 'Failed to load activity history';
          setError(msg);
          toast.error(msg, { id: 'activity-load-err' });
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [page, actionFilter]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchLogs(controller.signal);
    return () => controller.abort();
  }, [fetchLogs]);

  const handleFilterChange = (nextAction) => {
    setActionFilter(nextAction);
    setPage(1);
  };

  const getActionConfig = (action) => {
    const configs = {
      UPLOAD: {
        Icon: Upload,
        color: 'text-emerald-600 dark:text-emerald-400',
        bg: 'bg-emerald-500/12 border border-emerald-500/20',
        badge: 'badge-green',
        label: 'Uploaded',
      },
      DOWNLOAD: {
        Icon: Download,
        color: 'text-blue-600 dark:text-blue-400',
        bg: 'bg-blue-500/12 border border-blue-500/20',
        badge: 'badge-info',
        label: 'Downloaded',
      },
      DELETE: {
        Icon: Trash2,
        color: 'text-red-600 dark:text-red-400',
        bg: 'bg-red-500/12 border border-red-500/20',
        badge: 'badge-red',
        label: 'Deleted',
      },
      RENAME: {
        Icon: Edit3,
        color: 'text-amber-600 dark:text-amber-400',
        bg: 'bg-amber-500/12 border border-amber-500/20',
        badge: 'badge-amber',
        label: 'Renamed',
      },
      MOVE: {
        Icon: Move,
        color: 'text-primary-600 dark:text-primary-400',
        bg: 'bg-accent-soft border border-accent-border',
        badge: 'badge-primary',
        label: 'Moved',
      },
      COPY: {
        Icon: Copy,
        color: 'text-violet-600 dark:text-violet-400',
        bg: 'bg-violet-500/12 border border-violet-500/20',
        badge: 'badge-primary',
        label: 'Copied',
      },
      SHARE: {
        Icon: Share2,
        color: 'text-cyan-600 dark:text-cyan-400',
        bg: 'bg-cyan-500/12 border border-cyan-500/20',
        badge: 'badge-info',
        label: 'Shared',
      },
      REVOKE_SHARE: {
        Icon: ShieldOff,
        color: 'text-rose-600 dark:text-rose-400',
        bg: 'bg-rose-500/12 border border-rose-500/20',
        badge: 'badge-red',
        label: 'Revoked share',
      },
      CREATE_FOLDER: {
        Icon: FolderPlus,
        color: 'text-emerald-600 dark:text-emerald-400',
        bg: 'bg-emerald-500/12 border border-emerald-500/20',
        badge: 'badge-green',
        label: 'Created folder',
      },
      DELETE_FOLDER: {
        Icon: FolderMinus,
        color: 'text-red-600 dark:text-red-400',
        bg: 'bg-red-500/12 border border-red-500/20',
        badge: 'badge-red',
        label: 'Deleted folder',
      },
      CHANGE_PASSWORD: {
        Icon: KeyRound,
        color: 'text-amber-600 dark:text-amber-400',
        bg: 'bg-amber-500/12 border border-amber-500/20',
        badge: 'badge-amber',
        label: 'Changed password',
      },
      LOGIN: {
        Icon: LogIn,
        color: 'text-ink-secondary',
        bg: 'bg-surface-secondary border border-border',
        badge: 'badge-neutral',
        label: 'Logged in',
      },
      REGISTER: {
        Icon: UserPlus,
        color: 'text-primary-600 dark:text-primary-400',
        bg: 'bg-accent-soft border border-accent-border',
        badge: 'badge-primary',
        label: 'Registered',
      },
    };
    return (
      configs[action] || {
        Icon: File,
        color: 'text-ink-secondary',
        bg: 'bg-surface-secondary border border-border',
        badge: 'badge-neutral',
        label: action,
      }
    );
  };

  const formatTime = (dateStr) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Navbar searchQuery="" onSearchChange={() => {}} showSearch={false} />

      <div className="relative flex-1">
        <BackgroundPattern variant="activity" edgeOnly className="hidden lg:block" />

        <main className="relative z-10 max-w-4xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8">
          {/* Page Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-accent-soft border border-accent-border flex items-center justify-center shrink-0">
                <Activity className="w-5 h-5 text-accent" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-ink">
                  Activity History
                </h1>
                <p className="text-sm text-ink-secondary">
                  Review recent file operations, sharing events, and account sign-ins.
                </p>
              </div>
            </div>

            {!loading && pagination.total !== undefined && (
              <span className="badge-neutral self-start sm:self-center">
                {pagination.total} event{pagination.total !== 1 ? 's' : ''}
              </span>
            )}
          </div>

          {/* Filter Pills */}
          <div
            className="flex items-center gap-1.5 mb-6 flex-wrap"
            role="group"
            aria-label="Filter activity by action type"
          >
            <Filter className="w-4 h-4 text-ink-muted mr-1 shrink-0" aria-hidden="true" />
            {actionTypes.map((type) => {
              const isSelected = actionFilter === type.value;
              return (
                <button
                  key={type.value || 'all'}
                  type="button"
                  onClick={() => handleFilterChange(type.value)}
                  aria-pressed={isSelected}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors duration-150 inline-flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-accent-soft text-accent border-accent-border'
                      : 'bg-surface border-border text-ink-secondary hover:bg-surface-hover hover:text-ink'
                  }`}
                >
                  {type.icon && <type.icon className="w-3.5 h-3.5" aria-hidden="true" />}
                  <span>{type.label}</span>
                </button>
              );
            })}
          </div>

          {/* Feed Content */}
          {loading ? (
            <ActivitySkeleton count={6} />
          ) : error ? (
            <div className="surface-card p-10 text-center flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-red-500/12 border border-red-500/25 flex items-center justify-center">
                <AlertTriangle className="w-6 h-6 text-status-danger" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">Unable to load activity</h2>
                <p className="text-sm text-ink-secondary mt-1">{error}</p>
              </div>
              <button type="button" onClick={() => fetchLogs()} className="btn-secondary mt-1">
                <RotateCw className="w-4 h-4" aria-hidden="true" />
                Try again
              </button>
            </div>
          ) : logs.length === 0 ? (
            <div className="surface-card p-12 text-center flex flex-col items-center gap-3">
              <div className="w-14 h-14 rounded-2xl bg-surface-secondary border border-border flex items-center justify-center">
                <Activity className="w-7 h-7 text-ink-muted" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">No activity found</h2>
                <p className="text-sm text-ink-secondary mt-1">
                  {actionFilter
                    ? `No ${actionFilter.toLowerCase()} events have been recorded yet.`
                    : 'Your file uploads, downloads, and account activity will appear here.'}
                </p>
              </div>
              {actionFilter && (
                <button
                  type="button"
                  onClick={() => handleFilterChange('')}
                  className="btn-secondary mt-1"
                >
                  Show all activity
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="surface-card divide-y divide-border overflow-hidden">
                {logs.map((log) => {
                  const config = getActionConfig(log.action);
                  const { Icon } = config;
                  return (
                    <div
                      key={log._id}
                      className="p-4 hover:bg-surface-hover/55 transition-colors duration-150 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4"
                    >
                      <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
                        <div className={`w-9 h-9 rounded-xl ${config.bg} flex items-center justify-center shrink-0`}>
                          <Icon className={`w-4 h-4 ${config.color}`} aria-hidden="true" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={config.badge}>{config.label}</span>
                            {log.resourceName && (
                              <span
                                className="text-sm font-medium text-ink truncate max-w-full"
                                title={log.resourceName}
                              >
                                {log.resourceName}
                              </span>
                            )}
                          </div>
                          {log.details?.oldName && (
                            <p className="text-xs text-ink-muted mt-1 break-words">
                              {log.details.oldName} → {log.details.newName}
                            </p>
                          )}
                        </div>
                      </div>

                      <time
                        dateTime={log.createdAt}
                        className="text-xs text-ink-muted whitespace-nowrap shrink-0 pl-12 sm:pl-0"
                      >
                        {formatTime(log.createdAt)}
                      </time>
                    </div>
                  );
                })}
              </div>

              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-center gap-3 mt-6" id="activity-pagination">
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
        </main>
      </div>
    </div>
  );
};

export default ActivityPage;
