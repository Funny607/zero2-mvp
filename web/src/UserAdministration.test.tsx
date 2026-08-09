import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UserAdministrationPage } from './UserAdministration';

const users = [{
  id: 'admin-1',
  email: 'admin@example.test',
  name: 'Administrator',
  role: 'ADMIN' as const,
  isActive: true,
  mustChangePassword: false,
  createdAt: '2026-08-09T00:00:00.000Z',
  updatedAt: '2026-08-09T00:00:00.000Z',
}, {
  id: 'reader-1',
  email: 'reader@example.test',
  name: 'Reader',
  role: 'READ_ONLY' as const,
  isActive: false,
  mustChangePassword: true,
  createdAt: '2026-08-09T00:00:00.000Z',
  updatedAt: '2026-08-09T00:00:00.000Z',
}];

describe('UserAdministrationPage', () => {
  it('shows only safe account state and protects self-deactivation and self-reset controls', () => {
    const actions = {
      create: vi.fn(), update: vi.fn(), setActive: vi.fn(), resetPassword: vi.fn(), refresh: vi.fn(),
    };
    render(<UserAdministrationPage
      users={users}
      currentUser={{ id: 'admin-1', email: 'admin@example.test', name: 'Administrator', role: 'ADMIN', permissions: ['user:manage'], mustChangePassword: false }}
      busy={false}
      actions={actions}
    />);
    expect(screen.getByRole('heading', { name: 'User administration' })).toBeInTheDocument();
    expect(screen.getByText('Change required')).toBeInTheDocument();
    expect(screen.queryByText(/passwordHash|tokenVersion/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deactivate Administrator' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset password for Administrator' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Activate Reader' }));
    expect(actions.setActive).toHaveBeenCalledWith(users[1], true);
  });

  it('sets initial dialog focus, closes with Escape, and restores the trigger', () => {
    const actions = {
      create: vi.fn(), update: vi.fn(), setActive: vi.fn(), resetPassword: vi.fn(), refresh: vi.fn(),
    };
    render(<UserAdministrationPage
      users={users}
      currentUser={{ id: 'admin-1', email: 'admin@example.test', name: 'Administrator', role: 'ADMIN', permissions: ['user:manage'], mustChangePassword: false }}
      busy={false}
      actions={actions}
    />);
    const trigger = screen.getByRole('button', { name: 'Create user' });
    trigger.focus();
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Create local user' })).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Create local user' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
