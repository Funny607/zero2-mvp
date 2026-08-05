import { useEffect, useState, type ComponentType } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Activity,
  BriefcaseBusiness,
  ClipboardList,
  FileCog,
  Gauge,
  LogOut,
  Menu,
  ShieldCheck,
  RefreshCcwDot,
  UploadCloud,
  Users,
  X,
  type LucideProps,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import type { Permission } from '../api/types';
import { humanize } from './ui';

type NavItem = {
  to: string;
  label: string;
  icon: ComponentType<LucideProps>;
  permission?: Permission;
  end?: boolean;
};

const navigation: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: Gauge, permission: 'subject:read', end: true },
  { to: '/subjects', label: 'Subjects', icon: Users, permission: 'subject:read' },
  { to: '/imports', label: 'Imports', icon: UploadCloud, permission: 'import:manage' },
  { to: '/jobs', label: 'Background jobs', icon: BriefcaseBusiness, permission: 'import:manage' },
  { to: '/sync', label: 'Clinical One sync', icon: RefreshCcwDot, permission: 'sync:manage' },
  { to: '/configurations', label: 'Configuration', icon: FileCog, permission: 'config:read' },
  { to: '/audit', label: 'Audit', icon: ClipboardList, permission: 'audit:read' },
  { to: '/system', label: 'System health', icon: Activity },
];

export function AppShell() {
  const { user, logout, hasPermission } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <button
        className="tablet-menu"
        type="button"
        aria-label="Open navigation"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Menu size={22} />
        <span>Menu</span>
      </button>
      {open ? <div className="sidebar-backdrop" onClick={() => setOpen(false)} /> : null}
      <aside className={`sidebar ${open ? 'sidebar--open' : ''}`} aria-label="Primary navigation">
        <header className="sidebar__brand">
          <div className="brand-mark" aria-hidden="true">
            Z2
          </div>
          <div>
            <strong>ZERO2</strong>
            <span>Monitoring dashboard</span>
          </div>
          <button
            type="button"
            className="sidebar__close icon-button"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
          >
            <X size={20} />
          </button>
        </header>
        <nav className="sidebar__nav">
          {navigation
            .filter((item) => !item.permission || hasPermission(item.permission))
            .map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `nav-item ${isActive ? 'nav-item--active' : ''}`}
                >
                  <Icon size={19} aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
        </nav>
        <div className="sidebar__security">
          <ShieldCheck size={18} aria-hidden="true" />
          <span>Permission-controlled clinical workspace</span>
        </div>
        <footer className="sidebar__user">
          <div className="avatar" aria-hidden="true">
            {user?.name?.charAt(0).toUpperCase() ?? 'U'}
          </div>
          <div>
            <strong>{user?.name}</strong>
            <span>{user ? humanize(user.role) : ''}</span>
          </div>
          <button type="button" className="icon-button" aria-label="Sign out" onClick={logout}>
            <LogOut size={18} />
          </button>
        </footer>
      </aside>
      <main id="main-content" className="main-content" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
