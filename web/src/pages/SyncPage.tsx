import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest, queryString } from '../api/client';
import type {
  ClinicalOneSyncConfiguration,
  ClinicalOneSyncRun,
  ClinicalOneSyncStatus,
  Pagination,
} from '../api/types';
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
  ProgressBar,
  StatusBadge,
  formatDateTime,
  humanize,
} from '../components/ui';

type RunsResponse = { data: ClinicalOneSyncRun[]; pagination: Pagination };

const activeStatuses = new Set(['PENDING', 'RUNNING', 'RETRY_WAIT']);

const readinessMessages: Record<string, string> = {
  API_SOURCE_NOT_ENABLED: 'The real API feature gate is disabled.',
  API_GATE_CONFIGURATION_INVALID: 'The API feature gate configuration is invalid.',
  MAPPING_NOT_PUBLISHED: 'The selected Stage 1 mapping is not published.',
  MAPPING_ACTIVATION_BLOCKED: 'The mapping still has customer confirmation blockers.',
  MAPPING_STUDY_MISMATCH: 'The mapping does not match the configured study.',
  MAPPING_MODE_MISMATCH: 'The mapping does not match the configured study mode.',
  MAPPING_NOT_REGISTERED: 'The selected mapping file is not registered.',
  CLIENT_CONTEXT_MISMATCH: 'The API client study or mode does not match this profile.',
  CLIENT_CONFIGURATION_INVALID: 'The API client configuration is incomplete or invalid.',
  FIXTURE_SOURCE_DISABLED: 'Synthetic fixtures are disabled in production.',
};

export function createReprocessPayload(windowStart: string, windowEnd: string) {
  const start = new Date(windowStart);
  const end = new Date(windowEnd);
  if (
    !windowStart ||
    !windowEnd ||
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start >= end
  ) {
    throw new Error('Start time must be earlier than end time.');
  }
  return {
    execution: 'REPROCESS' as const,
    windowStart: start.toISOString(),
    windowEnd: end.toISOString(),
  };
}

function localDateTime(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function SyncPage() {
  const [page, setPage] = useState(1);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [reprocessOpen, setReprocessOpen] = useState(false);
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const status = useQuery({
    queryKey: ['clinical-one-sync-status'],
    queryFn: () =>
      apiRequest<ClinicalOneSyncStatus>('/sync/clinical-one/status'),
    refetchInterval: (query) =>
      query.state.data?.activeRun ? 3_000 : 15_000,
  });
  const runs = useQuery({
    queryKey: ['clinical-one-sync-runs', page],
    queryFn: () =>
      apiRequest<RunsResponse>(
        `/sync/clinical-one/runs${queryString({ page, pageSize: 20 })}`,
      ),
    refetchInterval: (query) =>
      query.state.data?.data.some((run) => activeStatuses.has(run.job.status))
        ? 3_000
        : false,
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['clinical-one-sync-status'] }),
      queryClient.invalidateQueries({ queryKey: ['clinical-one-sync-runs'] }),
      queryClient.invalidateQueries({ queryKey: ['jobs'] }),
    ]);
  };

  const incremental = useMutation({
    mutationFn: () =>
      apiRequest('/sync/clinical-one/runs', {
        method: 'POST',
        body: JSON.stringify({ execution: 'INCREMENTAL' }),
      }),
    onSuccess: async () => {
      notify('Incremental Clinical One sync queued.', 'success');
      await refresh();
    },
    onError: (error) =>
      notify(error instanceof Error ? error.message : 'Unable to queue sync.', 'error'),
  });

  const runnable = status.data?.readiness.runnable === true;
  const busy = Boolean(status.data?.activeRun);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Read-only EDC integration"
        title="Clinical One sync"
        description="Control incremental synchronization, inspect durable runs, and manage the automatic schedule without exposing credentials."
        actions={
          <div className="button-row">
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setReprocessOpen(true)}
              disabled={!runnable || busy}
            >
              <RotateCcw size={17} /> Reprocess window
            </button>
            <button
              type="button"
              className="button button--primary"
              onClick={() => incremental.mutate()}
              disabled={!runnable || busy || incremental.isPending}
            >
              <Play size={17} />
              {incremental.isPending ? 'Queuing…' : 'Run incremental sync'}
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => void refresh()}
            >
              <RefreshCw size={17} /> Refresh
            </button>
          </div>
        }
      />

      {status.isLoading ? <LoadingState label="Loading synchronization state" /> : null}
      {status.error ? (
        <ErrorState
          error={status.error}
          onRetry={() => void status.refetch()}
          title="Unable to load Clinical One status"
        />
      ) : null}
      {status.data ? (
        <>
          <Card className="sync-control-banner">
            <div className="sync-control-banner__icon">
              <ShieldCheck size={24} aria-hidden="true" />
            </div>
            <div>
              <span className="eyebrow">Activation state</span>
              <h2>{status.data.readiness.runnable ? 'Ready to synchronize' : 'Fail-closed'}</h2>
              <p>
                {status.data.configuration.source === 'FIXTURE'
                  ? 'Synthetic fixture mode is active; no real Clinical One data or credentials are used.'
                  : 'API access requires both the runtime gate and an approved published mapping.'}
              </p>
            </div>
            <StatusBadge status={status.data.readiness.runnable ? 'GREEN' : 'RED'} />
          </Card>

          {!status.data.readiness.runnable ? (
            <div className="inline-alert inline-alert--warning sync-readiness-alert">
              <div>
                <strong>Synchronization is blocked safely</strong>
                <ul>
                  {status.data.readiness.reasons.map((reason) => (
                    <li key={reason}>{readinessMessages[reason] ?? humanize(reason)}</li>
                  ))}
                  {status.data.readiness.activationBlockers.map((blocker) => (
                    <li key={blocker}>Mapping blocker: {humanize(blocker)}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          <section className="sync-overview-grid">
            <Card>
              <div className="card-heading">
                <div>
                  <span className="eyebrow">Profile</span>
                  <h2>Source configuration</h2>
                </div>
                <StatusBadge status={status.data.configuration.source} />
              </div>
              <DefinitionList
                items={[
                  { label: 'Study mode', value: humanize(status.data.configuration.mode) },
                  { label: 'Mapping', value: status.data.configuration.mappingVersion },
                  { label: 'Mapping state', value: status.data.readiness.mappingStatus ?? '—' },
                  {
                    label: 'API feature gate',
                    value: status.data.readiness.apiGateEnabled ? 'Enabled' : 'Disabled',
                  },
                ]}
              />
            </Card>

            <Card>
              <div className="card-heading">
                <div>
                  <span className="eyebrow">Cursor</span>
                  <h2>Incremental checkpoint</h2>
                </div>
                <StatusBadge status={status.data.cursor?.leaseActive ? 'AMBER' : 'GREEN'} />
              </div>
              <DefinitionList
                items={[
                  {
                    label: 'Last successful window',
                    value: formatDateTime(status.data.cursor?.lastSuccessfulWindowEnd),
                  },
                  {
                    label: 'Lease',
                    value: status.data.cursor?.leaseActive ? 'Active' : 'Available',
                  },
                  {
                    label: 'Latest successful run',
                    value: status.data.latestSuccessfulRun?.id ?? '—',
                  },
                  {
                    label: 'Completed',
                    value: formatDateTime(status.data.latestSuccessfulRun?.finishedAt),
                  },
                ]}
              />
            </Card>

            <Card>
              <div className="card-heading">
                <div>
                  <span className="eyebrow">Automation</span>
                  <h2>Sync schedule</h2>
                </div>
                <StatusBadge
                  status={status.data.configuration.schedule.enabled ? 'GREEN' : 'GREY'}
                />
              </div>
              <DefinitionList
                items={[
                  {
                    label: 'State',
                    value: status.data.configuration.schedule.enabled ? 'Enabled' : 'Disabled',
                  },
                  {
                    label: 'Interval',
                    value: `${status.data.configuration.schedule.intervalMinutes} minutes`,
                  },
                  {
                    label: 'Next run',
                    value: formatDateTime(status.data.configuration.schedule.nextRunAt),
                  },
                  {
                    label: 'Last scheduler error',
                    value: status.data.configuration.schedule.lastErrorCode ?? 'None',
                  },
                ]}
              />
              <button
                type="button"
                className="button button--secondary sync-card-action"
                onClick={() => setScheduleOpen(true)}
              >
                <CalendarClock size={17} /> Configure schedule
              </button>
            </Card>
          </section>

          {status.data.activeRun ? <ActiveRunCard run={status.data.activeRun} /> : null}
        </>
      ) : null}

      {runs.isLoading ? <LoadingState label="Loading synchronization history" /> : null}
      {runs.error ? <ErrorState error={runs.error} onRetry={() => void runs.refetch()} /> : null}
      {runs.data?.data.length === 0 ? (
        <EmptyState
          title="No Clinical One sync runs yet"
          description="Queue an incremental run when the profile is ready."
        />
      ) : null}
      {runs.data?.data.length ? (
        <section className="table-card sync-runs-table">
          <div className="table-card__header">
            <div>
              <h2>Synchronization history</h2>
              <p>{runs.data.pagination.total} durable runs</p>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Execution</th>
                  <th>Trigger</th>
                  <th>Status</th>
                  <th>Subjects</th>
                  <th>Snapshots</th>
                  <th>Window end</th>
                  <th>Error</th>
                </tr>
              </thead>
              <tbody>
                {runs.data.data.map((run) => (
                  <tr key={run.id}>
                    <td>
                      <Link to={`/jobs?job=${run.jobId}`}>{run.id.slice(0, 12)}</Link>
                      <small>{run.mappingVersion}</small>
                    </td>
                    <td>{humanize(run.execution)}</td>
                    <td>{humanize(run.trigger)}</td>
                    <td><StatusBadge status={run.job.status} /></td>
                    <td>{run.processedSubjects} / {run.discoveredSubjects}</td>
                    <td>{run.changedSnapshots} changed · {run.unchangedSnapshots} unchanged</td>
                    <td>{formatDateTime(run.windowEnd)}</td>
                    <td>{run.lastErrorCode ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControl pagination={runs.data.pagination} onPageChange={setPage} />
        </section>
      ) : null}

      {scheduleOpen && status.data ? (
        <ScheduleModal
          configuration={status.data.configuration}
          canEnable={status.data.readiness.runnable}
          onClose={() => setScheduleOpen(false)}
          onSaved={async () => {
            setScheduleOpen(false);
            await refresh();
          }}
        />
      ) : null}
      {reprocessOpen ? (
        <ReprocessModal
          onClose={() => setReprocessOpen(false)}
          onQueued={async () => {
            setReprocessOpen(false);
            await refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function ActiveRunCard({ run }: { run: ClinicalOneSyncRun }) {
  return (
    <Card className="active-sync-card">
      <div className="card-heading">
        <div>
          <span className="eyebrow">Active run</span>
          <h2>{humanize(run.execution)} synchronization</h2>
          <p>{run.id}</p>
        </div>
        <StatusBadge status={run.job.status} />
      </div>
      <ProgressBar value={run.job.progressProcessed} max={run.job.progressTotal} />
      <DefinitionList
        items={[
          { label: 'Window start', value: formatDateTime(run.windowStart) },
          { label: 'Window end', value: formatDateTime(run.windowEnd) },
          { label: 'Processed', value: `${run.processedSubjects} subjects` },
          { label: 'Failed', value: run.failedSubjects },
        ]}
      />
    </Card>
  );
}

function ScheduleModal({
  configuration,
  canEnable,
  onClose,
  onSaved,
}: {
  configuration: ClinicalOneSyncConfiguration;
  canEnable: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { notify } = useToast();
  const [enabled, setEnabled] = useState(configuration.schedule.enabled);
  const [intervalMinutes, setIntervalMinutes] = useState(
    configuration.schedule.intervalMinutes,
  );
  const [overlapSeconds, setOverlapSeconds] = useState(
    configuration.schedule.overlapSeconds,
  );
  const [initialLookbackMinutes, setInitialLookbackMinutes] = useState(
    configuration.schedule.initialLookbackMinutes,
  );
  const mutation = useMutation({
    mutationFn: () =>
      apiRequest('/sync/clinical-one/schedule', {
        method: 'PATCH',
        body: JSON.stringify({
          enabled,
          intervalMinutes,
          overlapSeconds,
          initialLookbackMinutes,
        }),
      }),
    onSuccess: async () => {
      notify('Clinical One schedule updated.', 'success');
      await onSaved();
    },
    onError: (error) =>
      notify(error instanceof Error ? error.message : 'Schedule update failed.', 'error'),
  });

  return (
    <Modal title="Configure automatic synchronization" onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate();
        }}
      >
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={enabled}
            disabled={!canEnable && !configuration.schedule.enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          Enable automatic synchronization
        </label>
        {!canEnable ? (
          <div className="inline-alert inline-alert--warning">
            The schedule can remain disabled, but it cannot be enabled until the profile is ready.
          </div>
        ) : null}
        <div className="form-grid">
          <label>
            Interval (minutes)
            <input
              type="number"
              min={1}
              max={1440}
              value={intervalMinutes}
              onChange={(event) => setIntervalMinutes(Number(event.target.value))}
            />
          </label>
          <label>
            Cursor overlap (seconds)
            <input
              type="number"
              min={0}
              max={600}
              value={overlapSeconds}
              onChange={(event) => setOverlapSeconds(Number(event.target.value))}
            />
          </label>
          <label className="form-grid__wide">
            Initial lookback (minutes)
            <input
              type="number"
              min={1}
              max={44640}
              value={initialLookbackMinutes}
              onChange={(event) => setInitialLookbackMinutes(Number(event.target.value))}
            />
          </label>
        </div>
        <div className="button-row">
          <button type="button" className="button button--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button button--primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : 'Save schedule'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ReprocessModal({
  onClose,
  onQueued,
}: {
  onClose: () => void;
  onQueued: () => Promise<void>;
}) {
  const { notify } = useToast();
  const defaults = useMemo(() => {
    const end = new Date();
    return {
      start: localDateTime(new Date(end.getTime() - 60 * 60_000)),
      end: localDateTime(end),
    };
  }, []);
  const [windowStart, setWindowStart] = useState(defaults.start);
  const [windowEnd, setWindowEnd] = useState(defaults.end);
  const mutation = useMutation({
    mutationFn: () => {
      const payload = createReprocessPayload(windowStart, windowEnd);
      return apiRequest('/sync/clinical-one/runs', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async () => {
      notify('Clinical One reprocess run queued.', 'success');
      await onQueued();
    },
    onError: (error) =>
      notify(error instanceof Error ? error.message : 'Reprocess request failed.', 'error'),
  });

  return (
    <Modal title="Reprocess Clinical One window" onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate();
        }}
      >
        <div className="inline-alert">
          Reprocessing reloads the selected source window under the current mapping and never moves the incremental cursor.
        </div>
        <div className="form-grid">
          <label>
            Window start
            <input
              type="datetime-local"
              value={windowStart}
              onChange={(event) => setWindowStart(event.target.value)}
              required
            />
          </label>
          <label>
            Window end
            <input
              type="datetime-local"
              value={windowEnd}
              onChange={(event) => setWindowEnd(event.target.value)}
              required
            />
          </label>
        </div>
        <div className="button-row">
          <button type="button" className="button button--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button button--primary" disabled={mutation.isPending}>
            <RotateCcw size={16} />
            {mutation.isPending ? 'Queuing…' : 'Queue reprocess'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
