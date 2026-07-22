import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SensitiveDetails } from './SensitiveDetails';

describe('SensitiveDetails', () => {
  it('does not load protected data until the authorised user reveals it', async () => {
    const load = vi.fn().mockResolvedValue({ rawRow: { subject: 'SENSITIVE-001' } });
    render(<SensitiveDetails available authorised load={load} />);

    expect(load).not.toHaveBeenCalled();
    expect(screen.queryByText(/SENSITIVE-001/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /view sensitive details/i }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/SENSITIVE-001/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /hide and clear/i }));
    expect(screen.queryByText(/SENSITIVE-001/)).not.toBeInTheDocument();
  });

  it('does not render a reveal control for an unauthorised user', () => {
    const load = vi.fn();
    render(<SensitiveDetails available authorised={false} load={load} />);

    expect(screen.getByText('Restricted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /view sensitive details/i })).not.toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
  });
});
