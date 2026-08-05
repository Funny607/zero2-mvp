import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, RefreshCw, RotateCcw } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest, queryString } from '../api/client';
import type { BackgroundJob, JobStatus, Pagination } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';
import {
  DefinitionList,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
  PaginationControl,
  ProgressBar,
  StatusBadge,
  formatDateTime,
} from '../components/ui';

type JobsResponse = { data: BackgroundJob[]; pagination: Pagination };
const activeStatuses = new Set<JobStatus>(['PENDING', 'RUNNING', 'RETRY_WAIT']);

function jobTypeLabel(type: BackgroundJob['type']) {
  if (type === 'IMPORT_CSV') return 'CSV import';
  if (type === 'C1_INCREMENTAL_SYNC') return 'Clinical One sync';
  return 'Status recalculation';
}

export function JobsPage() {
  const { hasPermission } = useAuth();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(params.get('job'));
  const page = Number(params.get('page') ?? 1);
  const status = params.get('status') ?? '';
  const type = params.get('type') ?? '';
  const jobs = useQuery({
    queryKey: ['jobs', status, type, page],
    queryFn: () => apiRequest<JobsResponse>(`/jobs${queryString({ status, type, page, pageSize: 25 })}`),
    enabled: hasPermission('import:manage'),
    refetchInterval: (query) => query.state.data?.data.some((job) => activeStatuses.has(job.status)) ? 5000 : false,
  });

  useEffect(() => setSelected(params.get('job')), [params]);

  if (!hasPermission('import:manage')) {
    return <div className="page"><PageHeader title="Background jobs" /><ErrorState error={new Error('Your role is not authorised to manage background jobs.')} title="Access restricted" /></div>;
  }

  const update = (key: string, value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setParams(next);
  };
  const open = (id: string) => { const next = new URLSearchParams(params); next.set('job', id); setParams(next); };
  const close = () => { const next = new URLSearchParams(params); next.delete('job'); setParams(next, { replace: true }); };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Durable processing"
        title="Background jobs"
        description="Review persisted progress, attempts, failures and retry state."
        actions={<div className="button-row">{hasPermission('status:manage') ? <RecalculateButton /> : null}<button className="button button--secondary" onClick={() => void jobs.refetch()}><RefreshCw size={17} /> Refresh</button></div>}
      />
      <section className="filter-panel filter-panel--compact">
        <label>Status<select value={status} onChange={(event) => update('status', event.target.value)}><option value="">All statuses</option>{['PENDING','RUNNING','RETRY_WAIT','SUCCESS','PARTIAL_SUCCESS','FAILED','CANCELLED'].map((value) => <option key={value} value={value}>{value.replace(/_/g, ' ')}</option>)}</select></label>
        <label>Job type<select value={type} onChange={(event) => update('type', event.target.value)}><option value="">All job types</option><option value="IMPORT_CSV">CSV import</option><option value="RECALCULATE_STATUS">Status recalculation</option><option value="C1_INCREMENTAL_SYNC">Clinical One sync</option></select></label>
      </section>
      {jobs.isLoading ? <LoadingState label="Loading background jobs" /> : null}
      {jobs.error ? <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} /> : null}
      {jobs.data?.data.length === 0 ? <EmptyState title="No jobs match these filters" description="Change the status or job type filter and try again." /> : null}
      {jobs.data?.data.length ? (
        <section className="table-card">
          <div className="table-card__header"><div><h2>Job history</h2><p>{jobs.data.pagination.total} persisted jobs</p></div></div>
          <div className="table-scroll"><table><thead><tr><th>Job</th><th>Type</th><th>Status</th><th>Progress</th><th>Attempts</th><th>Created</th></tr></thead><tbody>
            {jobs.data.data.map((job) => <tr key={job.id}><td><button className="table-link-button" onClick={() => open(job.id)}>{job.importBatch?.fileName ?? job.id.slice(0, 12)}</button><small>{job.id}</small></td><td>{jobTypeLabel(job.type)}</td><td><StatusBadge status={job.status} /></td><td><ProgressBar value={job.progressProcessed} max={job.progressTotal} /></td><td>{job.attemptCount} / {job.maxAttempts}</td><td>{formatDateTime(job.createdAt)}</td></tr>)}
          </tbody></table></div>
          <PaginationControl pagination={jobs.data.pagination} onPageChange={(next) => update('page', String(next))} />
        </section>
      ) : null}
      {selected ? <JobModal jobId={selected} onClose={close} /> : null}
    </div>
  );
}

function JobModal({ jobId, onClose }: { jobId: string; onClose: () => void }) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const job = useQuery({ queryKey: ['job', jobId], queryFn: () => apiRequest<BackgroundJob>(`/jobs/${jobId}`), refetchInterval: (query) => activeStatuses.has(query.state.data?.status as JobStatus) ? 3000 : false });
  const retry = useMutation({ mutationFn: () => apiRequest(`/jobs/${jobId}/retry`, { method: 'POST', body: JSON.stringify({}) }), onSuccess: async () => { notify('Job queued for retry.', 'success'); await queryClient.invalidateQueries({ queryKey: ['jobs'] }); await job.refetch(); }, onError: (error) => notify(error instanceof Error ? error.message : 'Retry failed.', 'error') });
  return (
    <Modal title="Background job details" onClose={onClose}>
      {job.isLoading ? <LoadingState label="Loading job" /> : null}
      {job.error ? <ErrorState error={job.error} onRetry={() => void job.refetch()} /> : null}
      {job.data ? <div className="stack"><div className="section-toolbar"><div><h3>{jobTypeLabel(job.data.type)}</h3><p>{job.data.id}</p></div><StatusBadge status={job.data.status} /></div><ProgressBar value={job.data.progressProcessed} max={job.data.progressTotal} /><DefinitionList items={[{ label: 'Processed', value: `${job.data.progressProcessed} of ${job.data.progressTotal}` },{ label: 'Failed', value: job.data.progressFailed },{ label: 'Attempts', value: `${job.data.attemptCount} of ${job.data.maxAttempts}` },{ label: 'Created', value: formatDateTime(job.data.createdAt) },{ label: 'Started', value: formatDateTime(job.data.startedAt) },{ label: 'Heartbeat', value: formatDateTime(job.data.heartbeatAt) },{ label: 'Finished', value: formatDateTime(job.data.finishedAt) }]} />{job.data.lastError ? <div className="inline-alert inline-alert--error"><strong>Last error</strong><p>{job.data.lastError}</p></div> : null}{job.data.attempts?.length ? <section className="nested-section"><h3>Attempt history</h3><div className="table-scroll"><table><thead><tr><th>Attempt</th><th>Status</th><th>Worker</th><th>Started</th><th>Error</th></tr></thead><tbody>{job.data.attempts.map((attempt) => <tr key={attempt.id}><td>{attempt.attemptNumber}</td><td><StatusBadge status={attempt.status} /></td><td>{attempt.workerId}</td><td>{formatDateTime(attempt.startedAt)}</td><td>{attempt.errorMessage ?? '—'}</td></tr>)}</tbody></table></div></section> : null}{job.data.status === 'FAILED' || job.data.status === 'CANCELLED' ? <button className="button button--primary" onClick={() => retry.mutate()} disabled={retry.isPending}><RotateCcw size={16} /> {retry.isPending ? 'Queuing…' : 'Retry job'}</button> : null}</div> : null}
    </Modal>
  );
}

function RecalculateButton() {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const mutation = useMutation({ mutationFn: () => apiRequest('/jobs/recalculate-status', { method: 'POST', body: JSON.stringify({ stageKey: 'stage1' }) }), onSuccess: async () => { notify('Stage 1 status recalculation queued.', 'success'); await queryClient.invalidateQueries({ queryKey: ['jobs'] }); }, onError: (error) => notify(error instanceof Error ? error.message : 'Unable to queue recalculation.', 'error') });
  return <button className="button button--secondary" onClick={() => mutation.mutate()} disabled={mutation.isPending}><CalendarClock size={17} /> {mutation.isPending ? 'Queuing…' : 'Recalculate Stage 1'}</button>;
}
