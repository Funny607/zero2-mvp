import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, EyeOff, FileText, Pencil, RefreshCw } from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { apiRequest, queryString } from '../api/client';
import type {
  AuditSensitiveDetails,
  AuditSummary,
  Report,
  ReportListResponse,
  SubjectDetail,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { SensitiveDetails } from '../components/SensitiveDetails';
import { useToast } from '../components/Toast';
import {
  Card,
  DefinitionList,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
  PaginationControl,
  StatusBadge,
  formatDate,
  formatDateTime,
  formatValue,
} from '../components/ui';

type TabKey = 'overview' | 'stage1' | 'reports' | 'audit';
const subjectTabs: Array<[TabKey, string]> = [
  ['overview', 'Overview'],
  ['stage1', 'Stage 1'],
  ['reports', 'ZERO Reports'],
  ['audit', 'Audit history'],
];

export function SubjectDetailPage() {
  const { subjectId = '' } = useParams();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [action, setAction] = useState<'nsc' | 'due-date' | 'visibility' | null>(null);
  const { hasPermission } = useAuth();
  const requestedTab = params.get('tab');
  const visibleTabs = subjectTabs.filter(([key]) => key !== 'reports' || hasPermission('report:read'));
  const activeTab = visibleTabs.some(([key]) => key === requestedTab)
    ? requestedTab as TabKey
    : 'overview';
  const backTo = (location.state as { from?: string } | null)?.from ?? '/subjects';
  const detail = useQuery({
    queryKey: ['subject', subjectId],
    queryFn: () => apiRequest<SubjectDetail>(`/subjects/${subjectId}`),
    enabled: Boolean(subjectId),
  });

  const setTab = (tab: TabKey) => {
    const next = new URLSearchParams(params);
    next.set('tab', tab);
    setParams(next, { replace: true, state: location.state });
  };

  if (detail.isLoading) return <div className="page"><LoadingState label="Loading subject" /></div>;
  if (detail.error) return <div className="page"><ErrorState error={detail.error} onRetry={() => void detail.refetch()} /></div>;
  if (!detail.data) return null;

  const { subject, statusSummary } = detail.data;
  const title = subject.subjectNumber || subject.zeroId || 'Subject detail';
  return (
    <div className="page">
      <Link className="back-link" to={backTo}><ArrowLeft size={16} /> Back to subjects</Link>
      <PageHeader
        eyebrow={`${subject.siteCode ?? subject.site ?? 'Unknown site'} · Subject`}
        title={title}
        description={`Last updated ${formatDateTime(subject.updatedAt)}`}
        actions={
          <div className="header-statuses">
            <StatusBadge status={statusSummary.overallStatus} />
            <StatusBadge status={statusSummary.trafficLight} />
          </div>
        }
      />
      <nav className="tabs" role="tablist" aria-label="Subject detail sections">
        {visibleTabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            className={activeTab === key ? 'tab tab--active' : 'tab'}
            onClick={() => setTab(key as TabKey)}
          >
            {label}
          </button>
        ))}
      </nav>
      <section role="tabpanel" className="tab-panel">
        {activeTab === 'overview' ? (
          <OverviewTab detail={detail.data} editable={hasPermission('subject:write')} onAction={setAction} />
        ) : null}
        {activeTab === 'stage1' ? <StageOneTab detail={detail.data} /> : null}
        {activeTab === 'reports' ? <ReportsTab subjectId={subjectId} /> : null}
        {activeTab === 'audit' ? <SubjectAuditTab subjectId={subjectId} /> : null}
      </section>
      {action ? (
        <SubjectActionModal
          action={action}
          subjectId={subjectId}
          subject={subject}
          onClose={() => setAction(null)}
        />
      ) : null}
    </div>
  );
}

function OverviewTab({
  detail,
  editable,
  onAction,
}: {
  detail: SubjectDetail;
  editable: boolean;
  onAction: (action: 'nsc' | 'due-date' | 'visibility') => void;
}) {
  const { subject, statusSummary } = detail;
  return (
    <div className="detail-grid">
      <Card>
        <div className="card-heading">
          <div><h2>Subject information</h2><p>Current projected identifiers and monitoring dates.</p></div>
        </div>
        <DefinitionList
          items={[
            { label: 'ZERO ID', value: subject.zeroId ?? subject.subjectNumber ?? '—' },
            { label: 'Clinical One ID', value: subject.c1SubjectId ?? '—' },
            { label: 'Screening number', value: subject.screeningNumber ?? '—' },
            { label: 'Site', value: subject.siteName ? `${subject.siteCode ?? subject.site} · ${subject.siteName}` : subject.siteCode ?? subject.site ?? '—' },
            { label: 'Registration date', value: formatDate(subject.registrationDate) },
            { label: 'NSC assignment', value: subject.nscAssignment ?? subject.nsc ?? 'Not assigned' },
            { label: 'Central review due', value: formatDate(subject.centralReviewDueDate ?? statusSummary.dueDate) },
            { label: 'Visibility', value: subject.isHidden ? 'Hidden from standard lists' : 'Visible' },
          ]}
        />
        {editable ? (
          <div className="card-actions">
            <button className="button button--secondary" onClick={() => onAction('nsc')}><Pencil size={16} /> Update NSC</button>
            <button className="button button--secondary" onClick={() => onAction('due-date')}><Pencil size={16} /> Override due date</button>
            <button className="button button--secondary" onClick={() => onAction('visibility')}><EyeOff size={16} /> {subject.isHidden ? 'Restore subject' : 'Hide subject'}</button>
          </div>
        ) : (
          <p className="read-only-note">Your role has read-only access to subject information.</p>
        )}
      </Card>
      <Card>
        <div className="card-heading">
          <div><h2>Monitoring status</h2><p>Required field outcomes in the active Stage 1 rule version.</p></div>
          <StatusBadge status={statusSummary.overallStatus} />
        </div>
        <div className="count-grid">
          <div><strong>{statusSummary.overdueCount}</strong><span>Overdue</span></div>
          <div><strong>{statusSummary.missingCount}</strong><span>Missing</span></div>
          <div><strong>{statusSummary.pendingCount}</strong><span>Pending</span></div>
          <div><strong>{statusSummary.completeCount}</strong><span>Complete</span></div>
          <div><strong>{statusSummary.notApplicableCount}</strong><span>Not applicable</span></div>
          <div><strong>{statusSummary.requiredCount}</strong><span>Required</span></div>
        </div>
        <dl className="definition-list definition-list--compact">
          <div><dt>Status calculated</dt><dd>{formatDateTime(subject.statusCalculatedAt)}</dd></div>
          <div><dt>Last synced</dt><dd>{formatDateTime(subject.lastSyncedAt)}</dd></div>
        </dl>
      </Card>
    </div>
  );
}

function StageOneTab({ detail }: { detail: SubjectDetail }) {
  if (!detail.fields.length) {
    return <EmptyState title="No Stage 1 fields" description="The current subject has no projected Stage 1 field values." />;
  }
  return (
    <section className="table-card">
      <div className="table-card__header">
        <div><h2>Stage 1 projected fields</h2><p>Clinical One values are read-only. Approved dashboard fields are marked by their origin.</p></div>
      </div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>Field</th><th>Value</th><th>Origin</th><th>Status</th><th>Source updated</th></tr></thead>
          <tbody>
            {detail.fields.map((field) => (
              <tr key={field.key ?? field.fieldKey}>
                <td><strong>{field.label ?? field.key ?? field.fieldKey}</strong><small>{field.key ?? field.fieldKey}</small></td>
                <td>{formatValue(field.value)}</td>
                <td><span className="tag">{field.origin}</span></td>
                <td><StatusBadge status={field.status ?? field.fieldStatus} /></td>
                <td>{formatDateTime(field.sourceUpdatedAt ?? field.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReportsTab({ subjectId }: { subjectId: string }) {
  const { hasPermission } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [reportType, setReportType] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [selectedReport, setSelectedReport] = useState<string | null>(null);
  const reports = useQuery({
    queryKey: ['subject-reports', subjectId, reportType, status, page],
    queryFn: () => apiRequest<ReportListResponse>(`/subjects/${subjectId}/reports${queryString({ reportType, status, page, pageSize: 25 })}`),
  });
  const reportDetail = useQuery({
    queryKey: ['report', selectedReport],
    queryFn: () => apiRequest<{ clinicalFieldsReadOnly: true; report: Report }>(`/reports/${selectedReport}`),
    enabled: Boolean(selectedReport),
  });
  const rebuild = useMutation({
    mutationFn: () => apiRequest(`/subjects/${subjectId}/reports/rebuild`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: async () => {
      notify('ZERO Reports projection rebuilt.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['subject-reports', subjectId] });
    },
    onError: (error) => notify(error instanceof Error ? error.message : 'Rebuild failed.', 'error'),
  });

  return (
    <div className="stack">
      <div className="section-toolbar">
        <div><h2>ZERO Reports</h2><p>Read-only report instances projected from retained Clinical One events.</p></div>
        {hasPermission('report:manage') ? (
          <button className="button button--secondary" onClick={() => rebuild.mutate()} disabled={rebuild.isPending}>
            <RefreshCw size={16} /> {rebuild.isPending ? 'Rebuilding…' : 'Rebuild projection'}
          </button>
        ) : null}
      </div>
      <div className="filter-panel filter-panel--compact">
        <label>Report type<input value={reportType} onChange={(event) => { setReportType(event.target.value); setPage(1); }} placeholder="Search report type" /></label>
        <label>Status<select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All statuses</option><option value="PENDING">Pending</option><option value="COMPLETE">Complete</option><option value="MISSING">Missing</option><option value="OVERDUE">Overdue</option><option value="NOT_APPLICABLE">Not applicable</option></select></label>
      </div>
      {reports.isLoading ? <LoadingState label="Loading reports" /> : null}
      {reports.error ? <ErrorState error={reports.error} onRetry={() => void reports.refetch()} /> : null}
      {reports.data?.emptyState === 'NOT_APPLICABLE' ? <EmptyState title="No ZERO Reports" description="No report tracking data is currently applicable to this subject." /> : null}
      {reports.data && reports.data.data.length === 0 && !reports.data.emptyState ? <EmptyState title="No reports match these filters" description="Clear the report type or status filter and try again." /> : null}
      {reports.data && reports.data.data.length > 0 ? (
        <section className="table-card">
          <div className="table-scroll"><table><thead><tr><th>Report</th><th>Issue date</th><th>Sent to site</th><th>Follow-up</th><th>Status</th><th>Revision</th></tr></thead><tbody>
            {reports.data.data.map((report) => (
              <tr key={report.id}>
                <td><button className="table-link-button" onClick={() => setSelectedReport(report.id)}><FileText size={16} /> {report.reportType}</button><small>Instance {report.repeatInstance}</small></td>
                <td>{formatDate(report.issueDate)}</td><td>{formatDate(report.sentToSiteDate)}</td><td>{report.pendingFollowUp ? 'Required' : 'No'}</td><td><StatusBadge status={report.overallStatus} /></td><td>{report.revision}</td>
              </tr>
            ))}
          </tbody></table></div>
          <PaginationControl pagination={reports.data.pagination} onPageChange={setPage} />
        </section>
      ) : null}
      {selectedReport ? (
        <Modal title="Report details" onClose={() => setSelectedReport(null)}>
          {reportDetail.isLoading ? <LoadingState label="Loading report" /> : null}
          {reportDetail.error ? <ErrorState error={reportDetail.error} onRetry={() => void reportDetail.refetch()} /> : null}
          {reportDetail.data ? (
            <div className="stack">
              <div className="inline-alert">Clinical report fields are read-only.</div>
              <DefinitionList items={[{ label: 'Report type', value: reportDetail.data.report.reportType }, { label: 'Issue date', value: formatDate(reportDetail.data.report.issueDate) }, { label: 'Status', value: <StatusBadge status={reportDetail.data.report.overallStatus} /> }, { label: 'Rule version', value: reportDetail.data.report.ruleVersion }]} />
              <div className="table-scroll"><table><thead><tr><th>Field</th><th>Value</th><th>Status</th></tr></thead><tbody>{reportDetail.data.report.fields.map((field) => <tr key={field.key}><td>{field.label}<small>{field.key}</small></td><td>{formatValue(field.value)}</td><td><StatusBadge status={field.status} /></td></tr>)}</tbody></table></div>
            </div>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}

function SubjectAuditTab({ subjectId }: { subjectId: string }) {
  const { hasPermission } = useAuth();
  const entries = useQuery({ queryKey: ['subject-audit', subjectId], queryFn: () => apiRequest<AuditSummary[]>(`/subjects/${subjectId}/audit`) });
  if (entries.isLoading) return <LoadingState label="Loading audit history" />;
  if (entries.error) return <ErrorState error={entries.error} onRetry={() => void entries.refetch()} />;
  if (!entries.data?.length) return <EmptyState title="No subject audit history" description="No dashboard changes have been recorded for this subject." />;
  return (
    <section className="table-card">
      <div className="table-card__header"><div><h2>Subject audit history</h2><p>Snapshots remain redacted until an authorised user deliberately reveals them.</p></div></div>
      <div className="audit-list">
        {entries.data.map((entry) => (
          <article key={entry.id} className="audit-entry">
            <div className="audit-entry__summary"><div><strong>{entry.action.replace(/_/g, ' ')}</strong><span>{entry.entityType} · {formatDateTime(entry.createdAt)}</span></div>{entry.reason ? <p>{entry.reason}</p> : null}</div>
            <SensitiveDetails available={entry.sensitiveDetails.available} authorised={hasPermission('audit:read')} load={() => apiRequest<AuditSensitiveDetails>(`/audit/${entry.id}/sensitive-details`)} label="View audit snapshots" />
          </article>
        ))}
      </div>
    </section>
  );
}

function SubjectActionModal({
  action,
  subjectId,
  subject,
  onClose,
}: {
  action: 'nsc' | 'due-date' | 'visibility';
  subjectId: string;
  subject: SubjectDetail['subject'];
  onClose: () => void;
}) {
  const [value, setValue] = useState(
    action === 'nsc' ? subject.nscAssignment ?? subject.nsc ?? '' : action === 'due-date' ? (subject.centralReviewDueDate?.slice(0, 10) ?? '') : '',
  );
  const [reason, setReason] = useState('');
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const mutation = useMutation({
    mutationFn: () => {
      if (action === 'nsc') return apiRequest(`/subjects/${subjectId}/manual-fields`, { method: 'PATCH', body: JSON.stringify({ fields: [{ key: 'nsc', value: value || null }], reason: reason || undefined }) });
      if (action === 'due-date') return apiRequest(`/subjects/${subjectId}/field-overrides`, { method: 'POST', body: JSON.stringify({ fieldKey: 'central_review_due_date', value, reason }) });
      return apiRequest(`/subjects/${subjectId}/hidden`, { method: 'PATCH', body: JSON.stringify({ isHidden: !subject.isHidden, reason }) });
    },
    onSuccess: async () => {
      notify(action === 'visibility' ? 'Subject visibility updated.' : 'Subject monitoring field updated.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['subject', subjectId] });
      await queryClient.invalidateQueries({ queryKey: ['subjects'] });
      onClose();
    },
    onError: (error) => notify(error instanceof Error ? error.message : 'Update failed.', 'error'),
  });
  const title = action === 'nsc' ? 'Update NSC assignment' : action === 'due-date' ? 'Override central review due date' : subject.isHidden ? 'Restore subject' : 'Hide subject';
  const submit = (event: FormEvent) => { event.preventDefault(); mutation.mutate(); };
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="button button--ghost" onClick={onClose}>Cancel</button><button className="button button--primary" type="submit" form="subject-action-form" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Save change'}</button></>}>
      <form id="subject-action-form" className="form-stack" onSubmit={submit}>
        {action === 'nsc' ? <label>NSC assignment<input value={value} onChange={(event) => setValue(event.target.value)} maxLength={200} placeholder="Leave blank to clear" /></label> : null}
        {action === 'due-date' ? <label>New due date<input type="date" value={value} onChange={(event) => setValue(event.target.value)} required /></label> : null}
        {action === 'visibility' ? <div className="inline-alert inline-alert--warning">{subject.isHidden ? 'This subject will return to standard lists.' : 'This subject will be excluded from standard lists and dashboard totals.'}</div> : null}
        <label>Reason{action === 'nsc' ? ' (optional)' : ''}<textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={2000} required={action !== 'nsc'} rows={4} /></label>
      </form>
    </Modal>
  );
}
