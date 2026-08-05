import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { AppShell } from './components/AppShell';
import { ErrorState, LoadingState, PageHeader } from './components/ui';
import { useAuth } from './auth/AuthProvider';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { SubjectsPage } from './pages/SubjectsPage';
import { SubjectDetailPage } from './pages/SubjectDetailPage';
import { ImportsPage } from './pages/ImportsPage';
import { JobsPage } from './pages/JobsPage';
import { ConfigurationsPage } from './pages/ConfigurationsPage';
import { AuditPage } from './pages/AuditPage';
import { SystemPage } from './pages/SystemPage';
import { SyncPage } from './pages/SyncPage';
import { NotFoundPage } from './pages/NotFoundPage';
import type { Permission } from './api/types';

function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="full-page-state"><LoadingState label="Restoring session" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return <AppShell />;
}

function RequirePermission({
  permission,
  children,
}: {
  permission: Permission;
  children: ReactNode;
}) {
  const { hasPermission } = useAuth();
  if (hasPermission(permission)) return children;
  return (
    <div className="page">
      <PageHeader
        eyebrow="Permission-controlled workspace"
        title="Access restricted"
        description="This page is not available to your current role."
      />
      <ErrorState
        title="Permission required"
        error={new Error(`Your account does not have the ${permission} permission.`)}
      />
    </div>
  );
}

export function App() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route index element={<RequirePermission permission="subject:read"><DashboardPage /></RequirePermission>} />
        <Route path="subjects" element={<RequirePermission permission="subject:read"><SubjectsPage /></RequirePermission>} />
        <Route path="subjects/:subjectId" element={<RequirePermission permission="subject:read"><SubjectDetailPage /></RequirePermission>} />
        <Route path="imports" element={<RequirePermission permission="import:manage"><ImportsPage /></RequirePermission>} />
        <Route path="jobs" element={<RequirePermission permission="import:manage"><JobsPage /></RequirePermission>} />
        <Route path="sync" element={<RequirePermission permission="sync:manage"><SyncPage /></RequirePermission>} />
        <Route path="configurations" element={<RequirePermission permission="config:read"><ConfigurationsPage /></RequirePermission>} />
        <Route path="audit" element={<RequirePermission permission="audit:read"><AuditPage /></RequirePermission>} />
        <Route path="system" element={<SystemPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
