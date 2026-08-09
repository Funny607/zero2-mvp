import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ApiManagedUser, ApiUser, ApiUserRole } from './api/new-ui-types';

const roles: ApiUserRole[] = [
  'ADMIN',
  'DATA_MANAGER',
  'NCC_MONITOR',
  'AUDITOR',
  'READ_ONLY',
];

function humanize(value: string) {
  return value.toLowerCase().replaceAll('_', ' ').replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

function PasswordPolicy() {
  return <p className="form-hint">Use 12–128 characters with uppercase, lowercase, number and symbol characters.</p>;
}

function AccountModal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer: ReactNode }) {
  const dialog = useRef<HTMLElement>(null);
  const previousFocus = useRef<HTMLElement | null>(
    typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null,
  );
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialog.current) return;
      const focusable = [...dialog.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )].filter((item) => !item.hasAttribute('disabled') && item.offsetParent !== null);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus.current?.focus();
    };
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section ref={dialog} className="modal" role="dialog" aria-modal="true" aria-labelledby="account-modal-title" tabIndex={-1}><header className="modal__header"><h2 id="account-modal-title">{title}</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></header><div className="modal__body">{children}</div><footer className="modal__footer">{footer}</footer></section></div>;
}

export function ChangePasswordRequiredPage({ user, onChangePassword, onLogout }: { user: ApiUser; onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>; onLogout: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await onChangePassword(currentPassword, newPassword);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Password change failed.');
    } finally {
      setSubmitting(false);
    }
  };
  return <main className="login-page"><section className="login-intro"><p className="eyebrow">ZERO2 account security</p><h1>Set a private password before opening the workspace.</h1><p>Your administrator issued a temporary local password. Complete this one-time change to activate normal access.</p><div className="login-intro__security"><ShieldCheck size={20} /><span>Existing sessions are revoked when a password changes</span></div></section><section className="login-card"><div><p className="eyebrow">Password change required</p><h2>{user.name || user.email}</h2><p>The temporary password is never stored in browser persistence or returned by the API.</p></div><form className="form-stack" onSubmit={submit}><label>Temporary password<input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required autoFocus /></label><label>New password<input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required minLength={12} maxLength={128} /></label><label>Confirm new password<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required minLength={12} maxLength={128} /></label><PasswordPolicy />{error ? <div className="inline-alert inline-alert--error" role="alert"><AlertTriangle size={18} /><div><strong>Unable to change password</strong><p>{error}</p></div></div> : null}<button type="submit" className="button button--primary button--large" disabled={submitting}>{submitting ? 'Changing password…' : 'Change password'}</button><button type="button" className="button button--ghost" onClick={onLogout}>Sign out</button></form></section></main>;
}

type UserAdministrationActions = {
  create: (body: { email: string; name: string; role: ApiUserRole; initialPassword: string }) => Promise<void>;
  update: (id: string, body: { name: string; role: ApiUserRole }) => Promise<void>;
  setActive: (user: ApiManagedUser, active: boolean) => Promise<void>;
  resetPassword: (id: string, temporaryPassword: string) => Promise<void>;
  refresh: () => Promise<void>;
};

export function UserAdministrationPage({ users, currentUser, busy, actions }: { users: ApiManagedUser[]; currentUser: ApiUser; busy: boolean; actions: UserAdministrationActions }) {
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<ApiUserRole | ''>('');
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE' | ''>('');
  const [dialog, setDialog] = useState<{ kind: 'create' } | { kind: 'edit' | 'reset'; user: ApiManagedUser } | null>(null);
  const filtered = useMemo(() => users.filter((user) => {
    const needle = query.trim().toLowerCase();
    return (!needle || `${user.name} ${user.email}`.toLowerCase().includes(needle))
      && (!role || user.role === role)
      && (!status || user.isActive === (status === 'ACTIVE'));
  }), [users, query, role, status]);
  const activeCount = users.filter((user) => user.isActive).length;
  const forcedChangeCount = users.filter((user) => user.mustChangePassword).length;

  return <div className="page"><header className="page-header"><div><div className="eyebrow">Local access governance</div><h1>User administration</h1><p>Create and maintain local ZERO2 accounts without SSO or permanent deletion.</p></div><div className="page-header__actions"><button type="button" className="button button--secondary" onClick={() => void actions.refresh()} disabled={busy}><RefreshCw size={17} /> Refresh</button><button type="button" className="button button--primary" onClick={() => setDialog({ kind: 'create' })}><Plus size={17} /> Create user</button></div></header><section className="proposal-metric-grid user-metric-grid" aria-label="User account summary"><div className="metric-card metric-card--neutral"><span>Total accounts</span><strong>{users.length}</strong><small>Local database accounts</small></div><div className="metric-card metric-card--green"><span>Active accounts</span><strong>{activeCount}</strong><small>Eligible to authenticate</small></div><div className="metric-card metric-card--amber"><span>Password change required</span><strong>{forcedChangeCount}</strong><small>Temporary-password accounts</small></div><div className="metric-card metric-card--blue"><span>Administrators</span><strong>{users.filter((user) => user.isActive && user.role === 'ADMIN').length}</strong><small>Last administrator protected</small></div></section><div className="inline-alert"><ShieldCheck size={18} /><div><strong>Protected local lifecycle</strong><p>Passwords are hashed and omitted from every response and audit snapshot. Role, password and active-state changes revoke existing sessions.</p></div></div><section className="filter-panel filter-panel--compact user-filter-panel"><label className="search-field">Search accounts<div><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or email" /></div></label><label>Role<select value={role} onChange={(event) => setRole(event.target.value as ApiUserRole | '')}><option value="">All roles</option>{roles.map((item) => <option key={item} value={item}>{humanize(item)}</option>)}</select></label><label>Status<select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}><option value="">All states</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label></section><section className="table-card"><div className="table-card__header"><div><h2>Local accounts</h2><p>{filtered.length} visible account{filtered.length === 1 ? '' : 's'} · no password material displayed</p></div></div><div className="table-scroll"><table><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Password state</th><th>Updated</th><th>Actions</th></tr></thead><tbody>{filtered.map((managedUser) => <tr key={managedUser.id} className={managedUser.isActive ? '' : 'row--muted'}><td><strong>{managedUser.name}{managedUser.id === currentUser.id ? ' (you)' : ''}</strong><small>{managedUser.email}</small></td><td>{humanize(managedUser.role)}</td><td><span className={`status-badge status-badge--${managedUser.isActive ? 'active' : 'retired'}`}>{managedUser.isActive ? 'Active' : 'Inactive'}</span></td><td>{managedUser.mustChangePassword ? <span className="status-badge status-badge--amber">Change required</span> : <span className="status-badge status-badge--complete">Current</span>}</td><td>{new Date(managedUser.updatedAt).toLocaleString()}</td><td><div className="table-actions"><button type="button" className="icon-button" aria-label={`Edit ${managedUser.name}`} title="Edit user" onClick={() => setDialog({ kind: 'edit', user: managedUser })}><Pencil size={16} /></button><button type="button" className="icon-button" aria-label={`Reset password for ${managedUser.name}`} title={managedUser.id === currentUser.id ? 'Use your account password-change screen' : 'Reset password'} disabled={managedUser.id === currentUser.id} onClick={() => setDialog({ kind: 'reset', user: managedUser })}><KeyRound size={16} /></button><button type="button" className={`icon-button ${managedUser.isActive ? 'icon-button--danger' : ''}`} aria-label={`${managedUser.isActive ? 'Deactivate' : 'Activate'} ${managedUser.name}`} title={managedUser.isActive ? 'Deactivate user' : 'Activate user'} disabled={managedUser.id === currentUser.id} onClick={() => void actions.setActive(managedUser, !managedUser.isActive)}>{managedUser.isActive ? <PowerOff size={16} /> : <Power size={16} />}</button></div></td></tr>)}</tbody></table></div>{filtered.length === 0 ? <div className="empty-table-state">No accounts match the current filters.</div> : null}</section>{dialog?.kind === 'create' ? <CreateUserModal onClose={() => setDialog(null)} onCreate={async (body) => { await actions.create(body); setDialog(null); }} /> : null}{dialog?.kind === 'edit' ? <EditUserModal user={dialog.user} onClose={() => setDialog(null)} onSave={async (body) => { await actions.update(dialog.user.id, body); setDialog(null); }} /> : null}{dialog?.kind === 'reset' ? <ResetPasswordModal user={dialog.user} onClose={() => setDialog(null)} onReset={async (password) => { await actions.resetPassword(dialog.user.id, password); setDialog(null); }} /> : null}</div>;
}

function CreateUserModal({ onClose, onCreate }: { onClose: () => void; onCreate: UserAdministrationActions['create'] }) {
  const [email, setEmail] = useState(''); const [name, setName] = useState(''); const [role, setRole] = useState<ApiUserRole>('READ_ONLY'); const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState(''); const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => { event.preventDefault(); setError(null); if (password !== confirm) { setError('The temporary passwords do not match.'); return; } setSaving(true); try { await onCreate({ email: email.trim(), name: name.trim(), role, initialPassword: password }); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Account creation failed.'); } finally { setSaving(false); } };
  return <AccountModal title="Create local user" onClose={onClose} footer={<><button type="button" className="button button--ghost" onClick={onClose}>Cancel</button><button type="submit" form="create-user-form" className="button button--primary" disabled={saving}>{saving ? 'Creating…' : 'Create user'}</button></>}><form id="create-user-form" className="form-stack" onSubmit={submit}><label>Name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required autoFocus /></label><label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={320} required /></label><label>Role<select value={role} onChange={(event) => setRole(event.target.value as ApiUserRole)}>{roles.map((item) => <option key={item} value={item}>{humanize(item)}</option>)}</select></label><label>Temporary password<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} maxLength={128} required /></label><label>Confirm temporary password<input type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} minLength={12} maxLength={128} required /></label><PasswordPolicy /><div className="inline-alert"><KeyRound size={18} /><div><strong>One-time setup</strong><p>The new user must replace this password before accessing clinical workspaces.</p></div></div>{error ? <div className="inline-alert inline-alert--error" role="alert"><AlertTriangle size={18} /><div><strong>Unable to create user</strong><p>{error}</p></div></div> : null}</form></AccountModal>;
}

function EditUserModal({ user, onClose, onSave }: { user: ApiManagedUser; onClose: () => void; onSave: UserAdministrationActions['update'] extends (id: string, body: infer B) => Promise<void> ? (body: B) => Promise<void> : never }) {
  const [name, setName] = useState(user.name); const [role, setRole] = useState<ApiUserRole>(user.role); const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => { event.preventDefault(); setSaving(true); setError(null); try { await onSave({ name: name.trim(), role }); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Account update failed.'); } finally { setSaving(false); } };
  return <AccountModal title="Edit local user" onClose={onClose} footer={<><button type="button" className="button button--ghost" onClick={onClose}>Cancel</button><button type="submit" form="edit-user-form" className="button button--primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button></>}><form id="edit-user-form" className="form-stack" onSubmit={submit}><label>Email<input value={user.email} disabled /></label><label>Name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required autoFocus /></label><label>Role<select value={role} onChange={(event) => setRole(event.target.value as ApiUserRole)}>{roles.map((item) => <option key={item} value={item}>{humanize(item)}</option>)}</select></label><div className="inline-alert"><ShieldCheck size={18} /><div><strong>Immediate permission update</strong><p>Changing the role revokes all existing sessions for this account. The final active administrator cannot be demoted.</p></div></div>{error ? <div className="inline-alert inline-alert--error" role="alert"><AlertTriangle size={18} /><div><strong>Unable to update user</strong><p>{error}</p></div></div> : null}</form></AccountModal>;
}

function ResetPasswordModal({ user, onClose, onReset }: { user: ApiManagedUser; onClose: () => void; onReset: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState(''); const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => { event.preventDefault(); setError(null); if (password !== confirm) { setError('The temporary passwords do not match.'); return; } setSaving(true); try { await onReset(password); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Password reset failed.'); } finally { setSaving(false); } };
  return <AccountModal title="Reset local password" onClose={onClose} footer={<><button type="button" className="button button--ghost" onClick={onClose}>Cancel</button><button type="submit" form="reset-user-password-form" className="button button--primary" disabled={saving}>{saving ? 'Resetting…' : 'Reset password'}</button></>}><form id="reset-user-password-form" className="form-stack" onSubmit={submit}><div className="inline-alert inline-alert--warning"><AlertTriangle size={18} /><div><strong>Existing sessions will end</strong><p>{user.name} must use the temporary password once and replace it before returning to the workspace.</p></div></div><label>Temporary password<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} maxLength={128} required autoFocus /></label><label>Confirm temporary password<input type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} minLength={12} maxLength={128} required /></label><PasswordPolicy />{error ? <div className="inline-alert inline-alert--error" role="alert"><AlertTriangle size={18} /><div><strong>Unable to reset password</strong><p>{error}</p></div></div> : null}</form></AccountModal>;
}
