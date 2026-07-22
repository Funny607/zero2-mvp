import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileWarning, RefreshCw, UploadCloud } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client';
import type {
  ImportBatch,
  ImportErrorSensitiveDetails,
  ImportErrorSummary,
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
  ProgressBar,
  StatusBadge,
  formatDateTime,
} from '../components/ui';

const activeStatuses = new Set(['PENDING', 'RUNNING', 'RETRY_WAIT']);

export function ImportsPage() {
  const { hasPermission } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [selectedBatch, setSelectedBatch] = useState<string | null>(null);
  const batches = useQuery({
    queryKey: ['import-batches'],
    queryFn: () => apiRequest<ImportBatch[]>('/import/batches'),
    enabled: hasPermission('import:manage'),
    refetchInterval: (query) =>
      query.state.data?.some((batch) => activeStatuses.has(batch.status)) ? 5000 : false,
  });
  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Select a Clinical One CSV file first.');
      if (!file.name.toLowerCase().endsWith('.csv')) throw new Error('Only CSV files are supported.');
      if (file.size > 100 * 1024 * 1024) throw new Error('The file exceeds the 100 MiB limit.');
      const form = new FormData();
      form.append('file', file);
      return apiRequest<ImportBatch>('/import/baseline', { method: 'POST', body: form });
    },
    onSuccess: async (batch) => {
      notify('Import accepted and queued for background processing.', 'success');
      setFile(null);
      if (fileInput.current) fileInput.current.value = '';
      setSelectedBatch(batch.id);
      await queryClient.invalidateQueries({ queryKey: ['import-batches'] });
    },
    onError: (error) => notify(error instanceof Error ? error.message : 'Upload failed.', 'error'),
  });

  if (!hasPermission('import:manage')) {
    return <div className="page"><PageHeader title="Imports" description="Clinical One data ingestion." /><ErrorState error={new Error('Your role is not authorised to manage imports.')} title="Access restricted" /></div>;
  }

  const submit = (event: FormEvent) => { event.preventDefault(); upload.mutate(); };
  return (
    <div className="page">
      <PageHeader
        eyebrow="Data operations"
        title="Imports"
        description="Submit Clinical One Subject Data CSV files and monitor durable background processing."
        actions={<button className="button button--secondary" onClick={() => void batches.refetch()}><RefreshCw size={17} /> Refresh</button>}
      />
      <Card>
        <div className="card-heading"><div><h2>Upload Subject Data</h2><p>The export must contain a discoverable Subject Number header. Study Design metadata is not accepted here.</p></div></div>
        <form className="upload-form" onSubmit={submit}>
          <label className="drop-zone">
            <UploadCloud size={28} aria-hidden="true" />
            <strong>{file ? file.name : 'Choose a Clinical One CSV file'}</strong>
            <span>{file ? `${formatBytes(file.size)} selected` : 'CSV only · maximum 100 MiB'}</span>
            <input ref={fileInput} type="file" accept=".csv,text/csv" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </label>
          <button className="button button--primary" type="submit" disabled={!file || upload.isPending}>{upload.isPending ? 'Submitting…' : 'Submit import'}</button>
        </form>
      </Card>
      {batches.isLoading ? <LoadingState label="Loading import history" /> : null}
      {batches.error ? <ErrorState error={batches.error} onRetry={() => void batches.refetch()} /> : null}
      {batches.data?.length === 0 ? <EmptyState title="No imports yet" description="Select a Clinical One CSV above to create the first durable import job." /> : null}
      {batches.data?.length ? (
        <section className="table-card">
          <div className="table-card__header"><div><h2>Import history</h2><p>The newest 50 import batches are shown.</p></div></div>
          <div className="table-scroll"><table><thead><tr><th>File</th><th>Status</th><th>Rows</th><th>Failed</th><th>Progress</th><th>Started</th></tr></thead><tbody>
            {batches.data.map((batch) => {
              const processed = batch.job?.progressProcessed ?? batch.insertedRows + batch.updatedRows + batch.failedRows;
              const total = batch.job?.progressTotal ?? batch.totalRows;
              return (
                <tr key={batch.id}>
                  <td><button className="table-link-button" onClick={() => setSelectedBatch(batch.id)}>{batch.fileName}</button><small>{batch.id.slice(0, 8)}</small></td>
                  <td><StatusBadge status={batch.status} /></td>
                  <td>{batch.totalRows.toLocaleString('en-AU')}</td>
                  <td>{batch.failedRows ? <span className="text-error">{batch.failedRows}</span> : '0'}</td>
                  <td><ProgressBar value={processed} max={total} /></td>
                  <td>{formatDateTime(batch.startedAt)}</td>
                </tr>
              );
            })}
          </tbody></table></div>
        </section>
      ) : null}
      {selectedBatch ? <ImportBatchModal batchId={selectedBatch} onClose={() => setSelectedBatch(null)} /> : null}
    </div>
  );
}

function ImportBatchModal({ batchId, onClose }: { batchId: string; onClose: () => void }) {
  const [showErrors, setShowErrors] = useState(false);
  const batch = useQuery({
    queryKey: ['import-batch', batchId],
    queryFn: () => apiRequest<ImportBatch>(`/import/batches/${batchId}`),
    refetchInterval: (query) => activeStatuses.has(query.state.data?.status ?? '') ? 3000 : false,
  });
  const errors = useQuery({
    queryKey: ['import-errors', batchId],
    queryFn: () => apiRequest<ImportErrorSummary[]>(`/import/batches/${batchId}/errors`),
    enabled: showErrors,
  });
  return (
    <Modal title="Import batch details" onClose={onClose}>
      {batch.isLoading ? <LoadingState label="Loading import batch" /> : null}
      {batch.error ? <ErrorState error={batch.error} onRetry={() => void batch.refetch()} /> : null}
      {batch.data ? (
        <div className="stack">
          <div className="section-toolbar"><div><h3>{batch.data.fileName}</h3><p>Batch {batch.data.id}</p></div><StatusBadge status={batch.data.status} /></div>
          <DefinitionList items={[
            { label: 'Total rows', value: batch.data.totalRows.toLocaleString('en-AU') },
            { label: 'Inserted rows', value: batch.data.insertedRows.toLocaleString('en-AU') },
            { label: 'Updated rows', value: batch.data.updatedRows.toLocaleString('en-AU') },
            { label: 'Failed rows', value: batch.data.failedRows.toLocaleString('en-AU') },
            { label: 'Started', value: formatDateTime(batch.data.startedAt) },
            { label: 'Finished', value: formatDateTime(batch.data.finishedAt) },
          ]} />
          {batch.data.jobId ? <Link className="button button--secondary" to={`/jobs?job=${batch.data.jobId}`} onClick={onClose}>Open background job</Link> : null}
          {batch.data.failedRows > 0 ? (
            <section className="nested-section">
              <div className="section-toolbar"><div><h3>Import errors</h3><p>Raw source rows remain redacted until individually revealed.</p></div>{!showErrors ? <button className="button button--secondary" onClick={() => setShowErrors(true)}><FileWarning size={16} /> Load error summaries</button> : null}</div>
              {errors.isLoading ? <LoadingState label="Loading error summaries" /> : null}
              {errors.error ? <ErrorState error={errors.error} onRetry={() => void errors.refetch()} /> : null}
              {errors.data?.map((error) => (
                <article className="audit-entry" key={error.id}>
                  <div className="audit-entry__summary"><div><strong>Row {error.rowNumber}</strong><span>{formatDateTime(error.createdAt)}</span></div><p>{error.errorMessage}</p></div>
                  <SensitiveDetails available={error.sensitiveDetails.available} authorised load={() => apiRequest<ImportErrorSensitiveDetails>(`/import/batches/${batchId}/errors/${error.id}/sensitive-details`)} label="Reveal source row" />
                </article>
              ))}
            </section>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}
