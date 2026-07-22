import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { apiRequest, queryString } from '../api/client';
import type { AuditSensitiveDetails, AuditSummary } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { SensitiveDetails } from '../components/SensitiveDetails';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  formatDateTime,
  humanize,
} from '../components/ui';

export function AuditPage() {
  const { hasPermission } = useAuth();
  const [take, setTake] = useState(100);
  const entries = useQuery({
    queryKey: ['audit', take],
    queryFn: () => apiRequest<AuditSummary[]>(`/audit${queryString({ take })}`),
    enabled: hasPermission('audit:read'),
  });

  if (!hasPermission('audit:read')) {
    return <div className="page"><PageHeader title="Audit" /><ErrorState error={new Error('Your role is not authorised to access the global audit history.')} title="Access restricted" /></div>;
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Controlled history"
        title="Audit"
        description="Review dashboard actions. Before and after snapshots remain protected until deliberately revealed."
        actions={<button className="button button--secondary" onClick={() => void entries.refetch()}><RefreshCw size={17} /> Refresh</button>}
      />
      <div className="inline-alert"><ShieldCheck size={18} /><span>Every sensitive snapshot reveal is permission-checked and written back to the audit history.</span></div>
      <section className="filter-panel filter-panel--compact">
        <label>Entries to show<select value={take} onChange={(event) => setTake(Number(event.target.value))}><option value="50">50</option><option value="100">100</option><option value="250">250</option><option value="500">500</option></select></label>
      </section>
      {entries.isLoading ? <LoadingState label="Loading audit history" /> : null}
      {entries.error ? <ErrorState error={entries.error} onRetry={() => void entries.refetch()} /> : null}
      {entries.data?.length === 0 ? <EmptyState title="No audit history" description="No controlled dashboard actions have been recorded." /> : null}
      {entries.data?.length ? (
        <section className="table-card">
          <div className="table-card__header"><div><h2>Recent audit entries</h2><p>{entries.data.length} newest entries</p></div></div>
          <div className="audit-list">
            {entries.data.map((entry) => (
              <article key={entry.id} className="audit-entry">
                <div className="audit-entry__summary">
                  <div><strong>{humanize(entry.action)}</strong><span>{entry.entityType}{entry.entityId ? ` · ${entry.entityId}` : ''}</span></div>
                  <dl><div><dt>Created</dt><dd>{formatDateTime(entry.createdAt)}</dd></div><div><dt>Actor ID</dt><dd>{entry.actorUserId ?? 'System'}</dd></div><div><dt>Subject ID</dt><dd>{entry.subjectId ?? '—'}</dd></div></dl>
                  {entry.reason ? <p>{entry.reason}</p> : null}
                </div>
                <SensitiveDetails available={entry.sensitiveDetails.available} authorised load={() => apiRequest<AuditSensitiveDetails>(`/audit/${entry.id}/sensitive-details`)} label="View audit snapshots" />
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
