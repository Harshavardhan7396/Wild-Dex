import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { NotFoundPage } from '../components/common/NotFoundPage';
import { formatRelativeTime } from '../services/communityService';
import {
  AdminReportItem,
  AdminStats,
  ReportStatusFilter,
  checkIsAdmin,
  fetchAdminReports,
  fetchAdminStats,
  formatReportTargetType,
  resolveAdminReport,
} from '../services/adminService';
import { AdminPhotoOfTheDayTab } from '../components/admin/AdminPhotoOfTheDayTab';

type AdminSectionTab = 'moderation' | 'photo_of_the_day';

const STATUS_TABS: Array<{ id: ReportStatusFilter; label: string }> = [
  { id: 'open', label: 'Open' },
  { id: 'actioned', label: 'Handled' },
  { id: 'dismissed', label: 'Dismissed' },
];

const ReportPhoto: React.FC<{ url: string; alt: string }> = ({ url, alt }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!url || failed) return null;

  return (
    <div className="rounded-2xl overflow-hidden bg-surface-container border border-outline-variant/25 max-h-64">
      <img
        src={url}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full max-h-64 object-cover"
      />
    </div>
  );
};

export const AdminPage: React.FC = () => {
  const { currentUser } = useAuth();

  // Gate: verify is_admin before making any other admin calls
  const [adminStatus, setAdminStatus] = useState<'checking' | 'allowed' | 'denied'>(
    'checking'
  );

  // Section tab
  const [adminSection, setAdminSection] = useState<AdminSectionTab>('moderation');

  // Stats state
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  // Reports list state
  const [activeTab, setActiveTab] = useState<ReportStatusFilter>('open');
  const [reports, setReports] = useState<AdminReportItem[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  // Action & dialog state
  const [notesByReport, setNotesByReport] = useState<Record<string, string>>({});
  const [busyReportIds, setBusyReportIds] = useState<Record<string, boolean>>({});
  const [actionErrorsByReport, setActionErrorsByReport] = useState<
    Record<string, string>
  >({});

  const [deleteDialogReport, setDeleteDialogReport] =
    useState<AdminReportItem | null>(null);
  const [deleteDialogError, setDeleteDialogError] = useState<string | null>(null);

  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Step 1: Check is_admin on load
  useEffect(() => {
    let active = true;

    async function verifyAccess() {
      setAdminStatus('checking');
      setStats(null);
      setReports([]);
      try {
        const allowed = await checkIsAdmin();
        if (!active) return;
        setAdminStatus(allowed ? 'allowed' : 'denied');
      } catch {
        if (!active) return;
        setAdminStatus('denied');
      }
    }

    verifyAccess();
    return () => {
      active = false;
    };
  }, [currentUser?.id]);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError(null);
    try {
      const data = await fetchAdminStats();
      setStats(data);
    } catch (err: unknown) {
      setStatsError(
        err instanceof Error ? err.message : 'Could not load stats.'
      );
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const loadReports = useCallback(async (status: ReportStatusFilter) => {
    setReportsLoading(true);
    setReportsError(null);
    setLoadMoreError(null);
    try {
      const res = await fetchAdminReports({ status, offset: 0 });
      setReports(res.reports);
      setHasMore(res.hasMore);
    } catch (err: unknown) {
      setReports([]);
      setHasMore(false);
      setReportsError(
        err instanceof Error ? err.message : 'Could not load reports.'
      );
    } finally {
      setReportsLoading(false);
    }
  }, []);

  // Only make other admin calls after is_admin is verified true
  useEffect(() => {
    if (adminStatus !== 'allowed') return;
    loadStats();
  }, [adminStatus, loadStats]);

  useEffect(() => {
    if (adminStatus !== 'allowed') return;
    loadReports(activeTab);
  }, [adminStatus, activeTab, loadReports]);

  useEffect(() => {
    if (!deleteDialogReport) return;
    const isBusy = Boolean(busyReportIds[deleteDialogReport.reportId]);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        setDeleteDialogReport(null);
        setDeleteDialogError(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [deleteDialogReport, busyReportIds]);

  const handleLoadMore = async () => {
    if (adminStatus !== 'allowed' || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await fetchAdminReports({
        status: activeTab,
        offset: reports.length,
      });
      setReports((prev) => {
        const seen = new Set(prev.map((r) => r.reportId));
        const next = res.reports.filter((r) => !seen.has(r.reportId));
        return [...prev, ...next];
      });
      setHasMore(res.hasMore);
    } catch (err: unknown) {
      setLoadMoreError(
        err instanceof Error ? err.message : 'Could not load more reports.'
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const handleDismiss = async (report: AdminReportItem) => {
    if (busyReportIds[report.reportId]) return;
    const note = notesByReport[report.reportId] || '';

    setBusyReportIds((prev) => ({ ...prev, [report.reportId]: true }));
    setActionErrorsByReport((prev) => {
      const next = { ...prev };
      delete next[report.reportId];
      return next;
    });

    try {
      await resolveAdminReport({
        reportId: report.reportId,
        action: 'dismiss',
        note,
      });
      setReports((prev) => prev.filter((r) => r.reportId !== report.reportId));
      setToast('Report dismissed.');
      loadStats();
    } catch (err: unknown) {
      setActionErrorsByReport((prev) => ({
        ...prev,
        [report.reportId]:
          err instanceof Error ? err.message : 'Could not dismiss report.',
      }));
    } finally {
      setBusyReportIds((prev) => {
        const next = { ...prev };
        delete next[report.reportId];
        return next;
      });
    }
  };

  const handleConfirmDeleteContent = async () => {
    if (!deleteDialogReport) return;
    const targetId = deleteDialogReport.reportId;
    if (busyReportIds[targetId]) return;

    const note = notesByReport[targetId] || '';
    setBusyReportIds((prev) => ({ ...prev, [targetId]: true }));
    setDeleteDialogError(null);

    try {
      await resolveAdminReport({
        reportId: targetId,
        action: 'delete_content',
        note,
      });
      setReports((prev) => prev.filter((r) => r.reportId !== targetId));
      setDeleteDialogReport(null);
      setToast('Content removed and report handled.');
      loadStats();
    } catch (err: unknown) {
      setDeleteDialogError(
        err instanceof Error ? err.message : 'Could not remove content.'
      );
    } finally {
      setBusyReportIds((prev) => {
        const next = { ...prev };
        delete next[targetId];
        return next;
      });
    }
  };

  // Show minimal spinner while checking is_admin (no other calls made)
  if (adminStatus === 'checking') {
    return (
      <div className="w-full max-w-4xl mx-auto px-3 sm:px-margin py-8 space-y-4 animate-pulse">
        <div className="h-7 w-40 rounded bg-surface-container-high" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-20 rounded-2xl bg-surface-container-high" />
          ))}
        </div>
        <div className="h-32 rounded-3xl bg-surface-container-high" />
      </div>
    );
  }

  // Same Page not found screen as unknown routes when is_admin is false or failed
  if (adminStatus === 'denied') {
    return <NotFoundPage />;
  }

  const statCards = stats
    ? [
        { label: 'Open reports', value: stats.openReports, highlight: stats.openReports > 0 },
        { label: 'Reports (7d)', value: stats.reportsLast7Days, highlight: false },
        { label: 'People', value: stats.users, highlight: false },
        { label: 'Sightings', value: stats.collectionItems, highlight: false },
        { label: 'Posts', value: stats.communityPosts, highlight: false },
        { label: 'Questions', value: stats.questions, highlight: false },
        { label: 'Group posts', value: stats.groupPosts, highlight: false },
      ]
    : [];

  return (
    <div className="flex flex-col w-full min-w-0 max-w-4xl mx-auto px-3 sm:px-margin pb-12 pt-2 space-y-4">
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-inverse-surface text-inverse-on-surface text-xs font-semibold shadow-lg">
          {toast}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-headline-sm sm:font-headline-md text-primary font-bold">
            Moderation
          </h1>
          <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant">
            Review reports and keep the community safe.
          </p>
        </div>
      </div>

      {/* Admin Section Tabs */}
      <div
        role="tablist"
        aria-label="Admin sections"
        className="flex flex-wrap sm:flex-nowrap bg-surface-container-low p-1 rounded-2xl sm:rounded-full gap-1 border border-outline-variant/20"
      >
        <button
          type="button"
          role="tab"
          aria-selected={adminSection === 'moderation'}
          onClick={() => setAdminSection('moderation')}
          className={`flex-1 min-w-[120px] min-h-[40px] py-1.5 px-3 rounded-full font-label-md text-xs sm:text-sm transition-all ${
            adminSection === 'moderation'
              ? 'bg-surface-container-lowest text-primary font-bold shadow-sm'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          Reports
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={adminSection === 'photo_of_the_day'}
          onClick={() => setAdminSection('photo_of_the_day')}
          className={`flex-1 min-w-[140px] min-h-[40px] py-1.5 px-3 rounded-full font-label-md text-xs sm:text-sm transition-all ${
            adminSection === 'photo_of_the_day'
              ? 'bg-surface-container-lowest text-primary font-bold shadow-sm'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          Photo of the Day
        </button>
      </div>

      {adminSection === 'photo_of_the_day' ? (
        <AdminPhotoOfTheDayTab onToast={setToast} />
      ) : (
        <>
          {/* Stats Cards */}
          <section aria-label="Moderation stats">
        {statsLoading && !stats ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 animate-pulse">
            {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
              <div
                key={idx}
                className="h-20 rounded-2xl bg-surface-container-low border border-outline-variant/20 p-3 space-y-2"
              >
                <div className="h-5 w-10 rounded bg-surface-container-high" />
                <div className="h-3 w-16 rounded bg-surface-container-high" />
              </div>
            ))}
          </div>
        ) : statsError ? (
          <div className="p-4 rounded-2xl bg-error-container/25 border border-error/35 flex flex-wrap items-center justify-between gap-2.5">
            <p className="font-body-sm text-xs sm:text-sm text-error font-medium">
              {statsError}
            </p>
            <button
              type="button"
              onClick={loadStats}
              className="px-4 py-1.5 min-h-[40px] rounded-full bg-error text-on-error font-label-md text-xs font-semibold shrink-0"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {statCards.map((card) => (
              <div
                key={card.label}
                className={`p-3 rounded-2xl border shadow-sm flex flex-col justify-between min-w-0 ${
                  card.highlight
                    ? 'bg-error-container/25 border-error/35'
                    : 'bg-surface-container-lowest border-outline-variant/25'
                }`}
              >
                <span
                  className={`font-headline-sm text-lg sm:text-xl font-bold tabular-nums ${
                    card.highlight ? 'text-error' : 'text-primary'
                  }`}
                >
                  {card.value}
                </span>
                <span className="font-label-sm text-[11px] text-on-surface-variant font-medium truncate mt-0.5">
                  {card.label}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Status Tabs */}
      <div
        role="tablist"
        aria-label="Report status"
        className="flex flex-wrap sm:flex-nowrap bg-surface-container-low p-1 rounded-2xl sm:rounded-full gap-1 border border-outline-variant/20"
      >
        {STATUS_TABS.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 min-w-[90px] min-h-[40px] py-1.5 px-3 rounded-full font-label-md text-xs sm:text-sm transition-all ${
                isSelected
                  ? 'bg-surface-container-lowest text-primary font-bold shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Reports Loading Skeleton */}
      {reportsLoading && (
        <div className="space-y-3 animate-pulse" aria-label="Loading reports">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="p-4 sm:p-5 rounded-3xl bg-surface-container-lowest border border-outline-variant/20 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="h-5 w-28 rounded-full bg-surface-container-high" />
                <div className="h-3.5 w-16 rounded bg-surface-container-high" />
              </div>
              <div className="h-4 w-2/3 rounded bg-surface-container-high" />
              <div className="h-16 w-full rounded-2xl bg-surface-container-high" />
            </div>
          ))}
        </div>
      )}

      {/* Reports Error with Retry */}
      {!reportsLoading && reportsError && (
        <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
          <span
            className="material-symbols-outlined text-[30px] text-error"
            aria-hidden="true"
          >
            error_outline
          </span>
          <p className="font-body-md text-sm text-on-surface font-medium max-w-md">
            {reportsError}
          </p>
          <button
            type="button"
            onClick={() => loadReports(activeTab)}
            className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold shadow-sm"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!reportsLoading && !reportsError && reports.length === 0 && (
        <div className="p-8 rounded-3xl bg-surface-container-low border border-outline-variant/25 text-center space-y-2">
          <div className="w-12 h-12 rounded-full bg-secondary-container/50 text-primary mx-auto flex items-center justify-center">
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
              verified_user
            </span>
          </div>
          <p className="font-headline-sm text-base text-on-surface font-bold">
            No reports. All clear!
          </p>
        </div>
      )}

      {/* Reports List */}
      {!reportsLoading && !reportsError && reports.length > 0 && (
        <div className="space-y-3">
          {reports.map((report) => {
            const isBusy = Boolean(busyReportIds[report.reportId]);
            const actionError = actionErrorsByReport[report.reportId];
            const noteVal = notesByReport[report.reportId] ?? '';
            const canDeleteContent =
              report.targetType !== 'user' && report.targetType !== 'other';
            const timeLabel = formatRelativeTime(report.createdAt);

            return (
              <article
                key={report.reportId}
                className="p-4 sm:p-5 rounded-3xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-3 min-w-0"
              >
                {/* Card Top Meta */}
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <span className="px-2.5 py-1 rounded-full bg-secondary-container/55 text-on-secondary-container font-label-sm text-xs font-semibold">
                    {formatReportTargetType(report.targetType)}
                  </span>
                  {timeLabel && (
                    <span
                      title={report.createdAt}
                      className="text-xs text-on-surface-variant font-medium"
                    >
                      {timeLabel}
                    </span>
                  )}
                </div>

                {/* Reason, Reporter & Target Author */}
                <div className="space-y-1 min-w-0">
                  <p className="font-label-md text-sm sm:text-base font-bold text-on-surface break-words">
                    Reason: {report.reason || 'Reported content'}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant">
                    <span>
                      Reported by{' '}
                      <strong className="text-on-surface font-semibold">
                        {report.reporter || 'Someone'}
                      </strong>
                    </span>

                    {report.targetAuthor && (
                      <span>
                        Author:{' '}
                        <Link
                          to={`/u/${encodeURIComponent(report.targetAuthor)}`}
                          className="text-primary font-semibold hover:underline"
                        >
                          @{report.targetAuthor}
                        </Link>
                      </span>
                    )}
                  </div>
                </div>

                {/* Preview Text (for messages, show only this message text and never other chat messages) */}
                {report.targetPreview && (
                  <div className="p-3 rounded-2xl bg-surface-container-low border border-outline-variant/20 space-y-1">
                    {report.targetType === 'message' && (
                      <p className="text-[11px] font-semibold text-on-surface-variant">
                        Reported message text
                      </p>
                    )}
                    <p className="font-body-sm text-xs sm:text-sm text-on-surface whitespace-pre-wrap break-words leading-relaxed">
                      {report.targetPreview}
                    </p>
                  </div>
                )}

                {/* Photo (from public 'posts' or 'asks' bucket; skipped if it fails to load) */}
                {report.targetPhotoUrl && (
                  <ReportPhoto
                    url={report.targetPhotoUrl}
                    alt={`Reported ${formatReportTargetType(report.targetType)}`}
                  />
                )}

                {/* Open Report Actions */}
                {activeTab === 'open' && (
                  <div className="pt-2 border-t border-outline-variant/20 space-y-2.5">
                    <div className="space-y-1">
                      <label
                        htmlFor={`report-note-${report.reportId}`}
                        className="sr-only"
                      >
                        Optional note
                      </label>
                      <input
                        id={`report-note-${report.reportId}`}
                        type="text"
                        maxLength={300}
                        disabled={isBusy}
                        value={noteVal}
                        onChange={(e) =>
                          setNotesByReport((prev) => ({
                            ...prev,
                            [report.reportId]: e.target.value,
                          }))
                        }
                        placeholder="Optional note..."
                        className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-surface-container-low border border-outline-variant/30 text-xs sm:text-sm text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary disabled:opacity-60"
                      />
                    </div>

                    {actionError && (
                      <div
                        role="alert"
                        className="p-2.5 rounded-xl bg-error-container/30 border border-error/35 flex flex-wrap items-center justify-between gap-2 text-xs text-on-error-container"
                      >
                        <span>{actionError}</span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDismiss(report)}
                          className="px-3 py-1 rounded-full bg-surface text-primary font-semibold border border-outline-variant/40 shrink-0"
                        >
                          Retry
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDismiss(report)}
                        className="px-4 py-2 min-h-[44px] rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50"
                      >
                        {isBusy ? 'Working...' : 'Dismiss'}
                      </button>

                      {canDeleteContent && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setDeleteDialogError(null);
                            setDeleteDialogReport(report);
                          }}
                          className="px-4 py-2 min-h-[44px] rounded-full bg-error text-on-error font-label-md text-xs sm:text-sm font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-50"
                        >
                          Delete content
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}

          {loadMoreError && (
            <div className="p-3.5 rounded-2xl bg-error-container/25 border border-error/30 flex items-center justify-between gap-2 text-xs">
              <span className="text-on-surface font-medium">{loadMoreError}</span>
              <button
                type="button"
                onClick={handleLoadMore}
                className="px-4 py-1.5 min-h-[36px] rounded-full bg-primary text-on-primary font-semibold shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={handleLoadMore}
                className="px-6 py-2.5 min-h-[44px] rounded-full bg-surface-container-low hover:bg-surface-container border border-outline-variant/35 text-on-surface text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {loadingMore ? 'Loading...' : 'Load more'}
              </button>
            </div>
          )}
        </div>
      )}
        </>
      )}

      {/* Delete Content Confirmation Modal */}
      {deleteDialogReport && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-content-title"
          onClick={() => {
            if (!busyReportIds[deleteDialogReport.reportId]) {
              setDeleteDialogReport(null);
              setDeleteDialogError(null);
            }
          }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-surface p-6 shadow-2xl border border-outline-variant/30 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h2
                id="admin-delete-content-title"
                className="font-headline-sm text-lg text-on-surface font-bold"
              >
                Delete content?
              </h2>
              <p className="font-body-sm text-sm text-on-surface-variant leading-relaxed">
                This removes it for everyone and cannot be undone.
              </p>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="admin-delete-note"
                className="font-label-sm text-xs text-on-surface-variant font-medium"
              >
                Note (optional)
              </label>
              <input
                id="admin-delete-note"
                type="text"
                maxLength={300}
                disabled={Boolean(busyReportIds[deleteDialogReport.reportId])}
                value={notesByReport[deleteDialogReport.reportId] ?? ''}
                onChange={(e) =>
                  setNotesByReport((prev) => ({
                    ...prev,
                    [deleteDialogReport.reportId]: e.target.value,
                  }))
                }
                placeholder="Reason or note..."
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/35 text-sm text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary disabled:opacity-60"
              />
            </div>

            {deleteDialogError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-error-container/30 border border-error/30 text-xs text-on-error-container font-medium flex items-center justify-between gap-2"
              >
                <span className="min-w-0 flex-1 break-words">{deleteDialogError}</span>
                <button
                  type="button"
                  disabled={Boolean(busyReportIds[deleteDialogReport.reportId])}
                  onClick={handleConfirmDeleteContent}
                  className="px-2.5 py-1 rounded-full bg-surface text-primary font-semibold border border-outline-variant/40 shrink-0"
                >
                  Retry
                </button>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={Boolean(busyReportIds[deleteDialogReport.reportId])}
                onClick={() => {
                  setDeleteDialogReport(null);
                  setDeleteDialogError(null);
                }}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-sm font-semibold transition-colors disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyReportIds[deleteDialogReport.reportId])}
                onClick={handleConfirmDeleteContent}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-full bg-error text-on-error font-label-md text-sm font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-60"
              >
                {busyReportIds[deleteDialogReport.reportId]
                  ? 'Deleting...'
                  : 'Delete content'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
