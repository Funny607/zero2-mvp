import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Zero2Dashboard from './Zero2Dashboard';

describe('ZERO2 integrated login entry point', () => {
  it('shows only the live login action before authentication', () => {
    render(<Zero2Dashboard />);

    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Login' })).toBeInTheDocument();

    expect(screen.queryByText(/open interactive demo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/connect to backend/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/live api/i)).not.toBeInTheDocument();
  });
});
