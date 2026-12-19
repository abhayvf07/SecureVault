import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/useAuth';
import { adminAPI } from '../services/api';
import Navbar from '../components/Navbar';
import ConfirmModal from '../components/ConfirmModal';
import BackgroundPattern from '../components/BackgroundPattern';
import { AdminUsersSkeleton } from '../components/SkeletonLoader';
import {
  Users,
  HardDrive,
  Shield,
  ShieldOff,
  ChevronLeft,
  ChevronRight,
  Search,
  Loader2,
  Crown,
  Ban,
  CheckCircle2,
  Files,
  X,
  AlertTriangle,
  RotateCw,
} from 'lucide-react';
import toast from 'react-hot-toast';

const formatBytes = (bytes) => {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

const StatsPanel = ({ stats, loading }) => {
  const cards = [
    {
      label: 'Total Users',
      value: stats.totalUsers ?? '—',
      icon: Users,
      iconClass: 'text-primary-600 dark:text-primary-400',
      containerClass: 'bg-accent-soft border border-accent-border',
    },
    {
      label: 'Total Files',
      value: stats.totalFiles ?? '—',
      icon: Files,
      iconClass: 'text-emerald-600 dark:text-emerald-400',
      containerClass: 'bg-emerald-500/12 border border-emerald-500/20',
    },
    {
      label: 'Storage Used',
      value: stats.totalStorage != null ? formatBytes(stats.totalStorage) : '—',
      icon: HardDrive,
      iconClass: 'text-amber-600 dark:text-amber-400',
      containerClass: 'bg-amber-500/12 border border-amber-500/20',
    },
    {
      label: 'Administrators',
      value: stats.usersByRole?.admin ?? 0,
      icon: Crown,
      iconClass: 'text-blue-600 dark:text-blue-400',
      containerClass: 'bg-blue-500/12 border border-blue-500/20',
    },
  ];

  return (
    <section
      aria-label="Platform statistics"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-7"
    >
      {cards.map((card) => (
        <div key={card.label} className="surface-card p-5 animate-fade-in">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink-secondary">{card.label}</p>
              <p className="text-2xl font-bold text-ink tracking-tight mt-1">
                {loading ? (
                  <span className="skeleton-shimmer inline-block w-14 h-7 rounded" aria-hidden="true" />
                ) : (
                  card.value
                )}
              </p>
            </div>
            <div className={`w-10 h-10 rounded-xl ${card.containerClass} flex items-center justify-center shrink-0`}>
              <card.icon className={`w-5 h-5 ${card.iconClass}`} aria-hidden="true" />
            </div>
          </div>
        </div>
      ))}
    </section>
  );
};

const StatusBadge = ({ status }) => {
  const config = {
    active: { label: 'Active', className: 'badge-green', dot: 'bg-emerald-500' },
    suspended: { label: 'Suspended', className: 'badge-amber', dot: 'bg-amber-500' },
    disabled: { label: 'Disabled', className: 'badge-red', dot: 'bg-red-500' },
  };
  const c = config[status] || config.active;
  return (
    <span className={c.className}>
      <span className={`w-1.5 h-1.5 rounded-full ${c.dot}`} aria-hidden="true" />
      {c.label}
    </span>
  );
};

const RoleBadge = ({ role }) => {
  if (role === 'admin') {
    return (
      <span className="badge-primary">
        <Crown className="w-3 h-3" aria-hidden="true" />
        Admin
      </span>
    );
  }
  return <span className="badge-neutral">User</span>;
};

const UserManagement = ({ currentUserId, onUsersMutated }) => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [actionLoading, setActionLoading] = useState(null);
  const [pendingConfirm, setPendingConfirm] = useState(null);
  const abortRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchUsers = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    try {
      const res = await adminAPI.getUsers(
        { search: debouncedSearch, page, limit: 15 },
        { signal: controller.signal }
      );
      setUsers(res.data.data.users);
      setTotalPages(Math.max(1, res.data.data.pages || 1));
    } catch (err) {
      if (err.name !== 'CanceledError' && err.code !== 'ERR_CANCELED') {
        const msg = err.response?.data?.message || 'Failed to load users';
        setError(msg);
        toast.error(msg, { id: 'admin-users-err' });
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [debouncedSearch, page]);

  useEffect(() => {
    fetchUsers();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [fetchUsers]);

  const executeStatusChange = async (userId, newStatus) => {
    if (actionLoading) return;
    setActionLoading(userId);
    try {
      const res = await adminAPI.updateUserStatus(userId, newStatus);
      const updatedUser = res.data.data?.user;
      if (updatedUser) {
        setUsers((prev) =>
          prev.map((u) => (u._id === userId ? { ...u, status: updatedUser.status } : u))
        );
      } else {
        await fetchUsers();
      }
      toast.success(`User ${newStatus}`, { id: 'admin-status-ok' });
      onUsersMutated?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update status', { id: 'admin-status-err' });
    } finally {
      setActionLoading(null);
      setPendingConfirm(null);
    }
  };

  const executeRoleChange = async (userId, newRole) => {
    if (actionLoading) return;
    setActionLoading(userId);
    try {
      const res = await adminAPI.updateUserRole(userId, newRole);
      const updatedUser = res.data.data?.user;
      if (updatedUser) {
        setUsers((prev) =>
          prev.map((u) => (u._id === userId ? { ...u, role: updatedUser.role } : u))
        );
      } else {
        await fetchUsers();
      }
      toast.success(`User role set to ${newRole}`, { id: 'admin-role-ok' });
      onUsersMutated?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update role', { id: 'admin-role-err' });
    } finally {
      setActionLoading(null);
      setPendingConfirm(null);
    }
  };

  const handleStatusClick = (user, newStatus) => {
    if (newStatus === 'suspended' || newStatus === 'disabled') {
      setPendingConfirm({
        type: 'status',
        userId: user._id,
        value: newStatus,
        title: newStatus === 'disabled' ? 'Disable User Account' : 'Suspend User Account',
        message: `Are you sure you want to set "${user.email}" to ${newStatus}? Active sessions will be revoked immediately.`,
        confirmLabel: newStatus === 'disabled' ? 'Disable' : 'Suspend',
        variant: 'warning',
      });
      return;
    }
    executeStatusChange(user._id, newStatus);
  };

  const handleRoleClick = (user, newRole) => {
    if (newRole === 'user') {
      setPendingConfirm({
        type: 'role',
        userId: user._id,
        value: newRole,
        title: 'Demote Administrator',
        message: `Are you sure you want to remove administrator privileges from "${user.email}"?`,
        confirmLabel: 'Demote',
        variant: 'danger',
      });
      return;
    }
    executeRoleChange(user._id, newRole);
  };

  return (
    <section aria-label="User management">
      <div className="relative mb-4">
        <Search
          className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="search"
          placeholder="Search users by name or email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          maxLength={100}
          className="input-field pl-10 pr-9 py-2.5 text-sm"
          id="admin-user-search"
          aria-label="Search users by name or email"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 btn-ghost p-1"
            aria-label="Clear user search"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {loading ? (
        <AdminUsersSkeleton count={4} />
      ) : error ? (
        <div className="surface-card p-10 text-center flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-red-500/12 border border-red-500/25 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-status-danger" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-ink">Unable to load users</h3>
            <p className="text-sm text-ink-secondary mt-1">{error}</p>
          </div>
          <button type="button" onClick={fetchUsers} className="btn-secondary mt-1">
            <RotateCw className="w-4 h-4" aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : users.length === 0 ? (
        <div className="surface-card p-12 text-center flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-surface-secondary border border-border flex items-center justify-center">
            <Users className="w-6 h-6 text-ink-muted" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-ink">No matching users</h3>
            <p className="text-sm text-ink-secondary mt-1">
              {debouncedSearch
                ? `No user accounts matched "${debouncedSearch}".`
                : 'No users found in the system.'}
            </p>
          </div>
          {debouncedSearch && (
            <button type="button" onClick={() => setSearch('')} className="btn-secondary mt-1">
              Clear search
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="space-y-2.5">
            {users.map((user) => {
              const isSelf = user._id === currentUserId;
              const isActioning = actionLoading === user._id;

              return (
                <div
                  key={user._id}
                  className={`surface-card p-4 transition-colors duration-150 ${
                    isSelf ? 'border-accent-border' : ''
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-sm font-bold ${
                          user.role === 'admin'
                            ? 'bg-primary-600 text-white'
                            : 'bg-surface-secondary text-ink border border-border'
                        }`}
                        aria-hidden="true"
                      >
                        {user.name?.charAt(0).toUpperCase() || 'U'}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-ink truncate" title={user.name}>
                            {user.name}
                            {isSelf && (
                              <span className="text-accent text-xs font-medium ml-1.5">(you)</span>
                            )}
                          </p>
                          <RoleBadge role={user.role} />
                          <StatusBadge status={user.status} />
                        </div>

                        <p className="text-xs text-ink-secondary truncate mt-0.5" title={user.email}>
                          {user.email}
                        </p>

                        <div className="flex items-center gap-2.5 mt-1.5 flex-wrap text-xs text-ink-muted">
                          <span>
                            Joined{' '}
                            {new Date(user.createdAt).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Files className="w-3 h-3" aria-hidden="true" />
                            {user.fileCount ?? 0} file{(user.fileCount ?? 0) !== 1 ? 's' : ''}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <HardDrive className="w-3 h-3" aria-hidden="true" />
                            {formatBytes(user.storageUsed ?? 0)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {isSelf ? (
                      <span className="text-xs text-ink-muted italic shrink-0">
                        Self-account protected
                      </span>
                    ) : (
                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        {isActioning ? (
                          <Loader2 className="w-4 h-4 text-accent animate-spin" aria-label="Updating user" />
                        ) : (
                          <>
                            {user.status === 'active' ? (
                              <button
                                type="button"
                                onClick={() => handleStatusClick(user, 'suspended')}
                                disabled={Boolean(actionLoading)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-status-warning bg-amber-500/10 border border-amber-500/25 hover:bg-amber-500/20 transition-colors disabled:opacity-50"
                                title="Suspend user"
                              >
                                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                Suspend
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleStatusClick(user, 'active')}
                                disabled={Boolean(actionLoading)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-status-success bg-emerald-500/10 border border-emerald-500/25 hover:bg-emerald-500/20 transition-colors disabled:opacity-50"
                                title="Activate user"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Activate
                              </button>
                            )}

                            {user.role === 'admin' ? (
                              <button
                                type="button"
                                onClick={() => handleRoleClick(user, 'user')}
                                disabled={Boolean(actionLoading)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-status-danger bg-red-500/10 border border-red-500/25 hover:bg-red-500/20 transition-colors disabled:opacity-50"
                                title="Demote to user"
                              >
                                <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                                Demote
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleRoleClick(user, 'admin')}
                                disabled={Boolean(actionLoading)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-accent bg-accent-soft border border-accent-border hover:bg-primary-600 hover:text-white transition-colors disabled:opacity-50"
                                title="Promote to administrator"
                              >
                                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                                Promote
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 mt-6" id="admin-users-pagination">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="btn-secondary h-9 px-3"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Previous</span>
              </button>
              <span className="text-sm text-ink-secondary px-2">
                Page <span className="text-ink font-semibold">{page}</span> of{' '}
                <span className="text-ink font-semibold">{totalPages}</span>
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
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

      <ConfirmModal
        isOpen={Boolean(pendingConfirm)}
        title={pendingConfirm?.title}
        message={pendingConfirm?.message}
        confirmLabel={pendingConfirm?.confirmLabel}
        variant={pendingConfirm?.variant}
        loading={Boolean(actionLoading)}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (!pendingConfirm) return;
          if (pendingConfirm.type === 'status') {
            executeStatusChange(pendingConfirm.userId, pendingConfirm.value);
          } else {
            executeRoleChange(pendingConfirm.userId, pendingConfirm.value);
          }
        }}
      />
    </section>
  );
};

const AdminDashboardPage = () => {
  const { user } = useAuth();
  const [stats, setStats] = useState({});
  const [statsLoading, setStatsLoading] = useState(true);

  const fetchStats = useCallback(async (signal) => {
    setStatsLoading(true);
    try {
      const res = await adminAPI.getStats(signal ? { signal } : {});
      setStats(res.data.data);
    } catch {
      // Stats are optional — user management continues operating
    } finally {
      if (!signal?.aborted) {
        setStatsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchStats(controller.signal);
    return () => controller.abort();
  }, [fetchStats]);

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Navbar searchQuery="" onSearchChange={() => {}} showSearch={false} />

      <div className="relative flex-1">
        <BackgroundPattern variant="activity" edgeOnly className="hidden lg:block" />

        <main className="relative z-10 max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8">
          <div className="flex items-center gap-3.5 mb-6">
            <div className="w-11 h-11 rounded-xl bg-accent-soft border border-accent-border flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5 text-accent" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-ink">
                Admin Dashboard
              </h1>
              <p className="text-sm text-ink-secondary">
                Monitor platform totals and manage user access and roles.
              </p>
            </div>
          </div>

          <StatsPanel stats={stats} loading={statsLoading} />

          <div className="mb-3.5">
            <h2 className="text-xs font-semibold text-ink-secondary uppercase tracking-wider flex items-center gap-2">
              <Users className="w-4 h-4 text-accent" aria-hidden="true" />
              User Management
            </h2>
          </div>

          <UserManagement currentUserId={user?.id} onUsersMutated={() => fetchStats()} />
        </main>
      </div>
    </div>
  );
};

export default AdminDashboardPage;
