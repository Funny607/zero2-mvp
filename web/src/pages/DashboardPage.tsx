import { useQuery } from '@tanstack/react-query';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client';
import type { AnalyticsSummary, DashboardSummary } from '../api/types';
import {
  Card,
  ErrorState,
  LoadingState,
  PageHeader,
  formatDateTime,
  humanize,
} from '../components/ui';
import { useAuth } from '../auth/AuthProvider';

const statusOrder = ['OVERDUE', 'MISSING', 'PENDING', 'COMPLETE', 'NOT_APPLICABLE'] as const;

export function DashboardPage() {
  const { hasPermission } = useAuth();
  const summary = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => apiRequest<DashboardSummary>('/dashboard/summary'),
  });
  const analytics = useQuery({
    queryKey: ['analytics-summary'],
    queryFn: () => apiRequest<AnalyticsSummary>('/analytics/summary'),
  });
  const sites = useQuery({
    queryKey: ['analytics-sites'],
    queryFn: () => apiRequest<Array<{ site: string; count: number }>>('/analytics/by-site'),
  });

  const refresh = () => {
    void summary.refetch();
    void analytics.refetch();
    void sites.refetch();
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Current project view"
        title="Dashboard"
        description="Monitor subject progress, overdue work and the latest successful data ingestion."
        actions={
          <button type="button" className="button button--secondary" onClick={refresh}>
            <RefreshCw size={17} /> Refresh
          </button>
        }
      />
      {summary.isLoading ? <LoadingState label="Loading dashboard" /> : null}
      {summary.error ? <ErrorState error={summary.error} onRetry={refresh} /> : null}
      {summary.data ? (
        <>
          <section className="metric-grid" aria-label="Subject status summary">
            <MetricCard label="Total subjects" value={summary.data.totalSubjects} to="/subjects" tone="neutral" />
            <MetricCard label="Overdue" value={summary.data.overdue} to="/subjects?status=OVERDUE" tone="red" />
            <MetricCard label="Missing" value={summary.data.missing} to="/subjects?status=MISSING" tone="amber" />
            <MetricCard label="Pending" value={summary.data.pending} to="/subjects?status=PENDING" tone="blue" />
            <MetricCard label="Complete" value={summary.data.complete} to="/subjects?status=COMPLETE" tone="green" />
          </section>
          <div className="dashboard-grid">
            <Card>
              <div className="card-heading">
                <div>
                  <h2>Status distribution</h2>
                  <p>Current Stage 1 overall status across visible subjects.</p>
                </div>
              </div>
              {analytics.isLoading ? <LoadingState label="Loading status distribution" /> : null}
              {analytics.error ? <ErrorState error={analytics.error} onRetry={() => void analytics.refetch()} /> : null}
              {analytics.data ? (
                <div className="distribution-list">
                  {statusOrder.map((status) => {
                    const count =
                      analytics.data.statuses.find((item) => item.overallStatus === status)?._count
                        .overallStatus ?? 0;
                    const percent = analytics.data.total ? (count / analytics.data.total) * 100 : 0;
                    return (
                      <Link key={status} to={`/subjects?status=${status}`} className="distribution-row">
                        <span>{humanize(status)}</span>
                        <div className="distribution-track">
                          <div
                            className={`distribution-fill distribution-fill--${status.toLowerCase()}`}
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                        <strong>{count}</strong>
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </Card>
            <Card>
              <div className="card-heading">
                <div>
                  <h2>Subjects by site</h2>
                  <p>Largest active sites in the current dataset.</p>
                </div>
              </div>
              {sites.isLoading ? <LoadingState label="Loading sites" /> : null}
              {sites.error ? <ErrorState error={sites.error} onRetry={() => void sites.refetch()} /> : null}
              {sites.data ? (
                <div className="site-list">
                  {[...sites.data]
                    .sort((a, b) => b.count - a.count)
                    .slice(0, 8)
                    .map((site) => (
                      <Link key={site.site} to={`/subjects?site=${encodeURIComponent(site.site)}`}>
                        <span>{site.site}</span>
                        <strong>{site.count}</strong>
                        <ArrowRight size={16} aria-hidden="true" />
                      </Link>
                    ))}
                </div>
              ) : null}
            </Card>
          </div>
          <Card className="sync-card">
            <div>
              <span className="eyebrow">Data freshness</span>
              <h2>Latest successful ingestion</h2>
            </div>
            <strong>{formatDateTime(summary.data.lastSyncAt)}</strong>
            {hasPermission('import:manage') ? (
              <Link to="/imports" className="button button--ghost">
                View imports <ArrowRight size={16} />
              </Link>
            ) : null}
          </Card>
        </>
      ) : null}
    </div>
  );
}

function MetricCard({
  label,
  value,
  to,
  tone,
}: {
  label: string;
  value: number;
  to: string;
  tone: 'neutral' | 'red' | 'amber' | 'blue' | 'green';
}) {
  return (
    <Link to={to} className={`metric-card metric-card--${tone}`}>
      <span>{label}</span>
      <strong>{value.toLocaleString('en-AU')}</strong>
      <small>Open subject list</small>
    </Link>
  );
}
