import { useState } from 'react';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { ErrorState, LoadingState } from './ui';

export function SensitiveDetails({
  available,
  authorised,
  load,
  label = 'View sensitive details',
}: {
  available: boolean;
  authorised: boolean;
  load: () => Promise<unknown>;
  label?: string;
}) {
  const [details, setDetails] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!available) return <span className="muted">No snapshot recorded</span>;
  if (!authorised) {
    return (
      <span className="sensitive-locked">
        <LockKeyhole size={15} aria-hidden="true" /> Restricted
      </span>
    );
  }

  const reveal = async () => {
    setLoading(true);
    setError(null);
    try {
      setDetails(await load());
    } catch (caught) {
      setError(caught);
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <LoadingState label="Loading protected details" />;
  if (error) return <ErrorState error={error} onRetry={reveal} title="Protected details unavailable" />;
  if (details !== null) {
    return (
      <div className="sensitive-details">
        <div className="sensitive-details__warning">
          <LockKeyhole size={16} aria-hidden="true" />
          Authorised clinical project data. Access has been recorded.
        </div>
        <pre>{JSON.stringify(details, null, 2)}</pre>
        <button
          type="button"
          className="button button--secondary"
          onClick={() => setDetails(null)}
        >
          <EyeOff size={16} /> Hide and clear
        </button>
      </div>
    );
  }

  return (
    <button type="button" className="button button--secondary" onClick={reveal}>
      <Eye size={16} /> {label}
    </button>
  );
}
