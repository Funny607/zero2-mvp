import { useQuery } from '@tanstack/react-query';
import { Database, FolderCheck, RefreshCw, ServerCog } from 'lucide-react';
import { ApiError, apiRequest } from '../api/client';
import type { SystemHealth } from '../api/types';
import { Card, ErrorState, LoadingState, PageHeader, StatusBadge, humanize } from '../components/ui';

export function SystemPage() {
  const health = useQuery({
    queryKey: ['system-health'],
    queryFn: async () => {
      try {
        return await apiRequest<SystemHealth>('/health/system');
      } catch (error) {
        if (error instanceof ApiError && error.status === 503 && isSystemHealth(error.details)) {
          return error.details;
        }
        throw error;
      }
    },
    refetchInterval: 15_000,
    retry: false,
  });
  return (
    <div className="page">
      <PageHeader
        eyebrow="Runtime status"
        title="System health"
        description="Live operational state for the API dependencies and background worker."
        actions={<button className="button button--secondary" onClick={() => void health.refetch()}><RefreshCw size={17} /> Refresh</button>}
      />
      {health.isLoading ? <LoadingState label="Checking system health" /> : null}
      {health.error ? <ErrorState error={health.error} onRetry={() => void health.refetch()} title="System is degraded or unavailable" /> : null}
      {health.data ? (
        <>
          <Card className="health-overview"><div><span className="eyebrow">Overall state</span><h2>{humanize(health.data.status)}</h2></div><StatusBadge status={health.data.status === 'operational' ? 'GREEN' : 'RED'} /></Card>
          <section className="health-grid">
            <HealthCard icon={Database} label="PostgreSQL" state={health.data.database} />
            <HealthCard icon={FolderCheck} label="Upload storage" state={health.data.storage} />
            <HealthCard icon={ServerCog} label="Background worker" state={health.data.worker} detail={`${health.data.activeWorkers} active worker${health.data.activeWorkers === 1 ? '' : 's'}`} />
          </section>
        </>
      ) : null}
    </div>
  );
}

function isSystemHealth(value: unknown): value is SystemHealth {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SystemHealth>;
  return (
    candidate.status === 'degraded' &&
    typeof candidate.database === 'string' &&
    typeof candidate.storage === 'string' &&
    typeof candidate.worker === 'string' &&
    typeof candidate.activeWorkers === 'number'
  );
}

function HealthCard({ icon: Icon, label, state, detail }: { icon: typeof Database; label: string; state: string; detail?: string }) {
  const healthy = ['reachable', 'writable', 'operational'].includes(state);
  return <Card className="health-card"><Icon size={24} /><div><span>{label}</span><strong>{humanize(state)}</strong>{detail ? <small>{detail}</small> : null}</div><StatusBadge status={healthy ? 'GREEN' : 'RED'} /></Card>;
}
