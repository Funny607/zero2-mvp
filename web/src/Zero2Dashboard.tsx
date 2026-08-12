"use client";

import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  Circle,
  CircleDashed,
  CircleX,
  ClipboardCheck,
  ClipboardList,
  CopyPlus,
  Database,
  Download,
  EyeOff,
  FileCog,
  FileJson,
  FileText,
  FileWarning,
  FolderOpen,
  Gauge,
  Info,
  Link2,
  KeyRound,
  ListFilter,
  LockKeyhole,
  LogOut,
  Menu,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type SetStateAction,
} from 'react';
import {
  clinicalDomainDefinitions,
  clinicalMonitoringFields,
  clinicalSections,
  type BackgroundJob,
  type ClinicalField,
  type DomainKey,
  type ImportBatch,
  type OverallStatus,
  type Subject,
} from './data';
import {
  activeFilterVersion,
  nextFilterChecksum,
  type FilterDefinition,
  type FilterOperator,
  type FilterProfile,
  type FilterSourceKind,
  type FilterValueType,
} from './filterConfig';
import { ApiError, api, getAccessToken, setAccessToken } from './api/new-ui-client';
import {
  CLINICAL_ONE_SCHEDULE_INTERVALS,
  clinicalOneAwaitingCredentials,
  clinicalOneRuntimeState,
} from './api/clinical-one-capabilities';
import {
  businessDateKey,
  configurationProfileFromApi,
  domainForField,
  fieldsFromApi,
  formatDateTime,
  importBatchFromApi,
  jobFromApi,
  savedFiltersFromSidebar,
  shiftCalendarDate,
  STAGE1_BUSINESS_TIME_ZONE,
  subjectFromApi,
} from './api/adapters';
import type {
  ApiAuditEntry,
  ApiAuditDetail,
  ApiC1Run,
  ApiC1Status,
  ApiDashboardSummary,
  ApiHealth,
  ApiLogFolder,
  ApiClinicalOneCredentialStatus,
  ApiManagedUser,
  ApiOperationalStatus,
  ApiReportList,
  ApiSavedFilter,
  ApiSavedCriterion,
  ApiStage1Contract,
  ApiSubjectDetail,
  ApiSubjectSensitiveField,
  ApiSubjectSensitiveProfile,
  ApiUser,
} from './api/new-ui-types';
import { ChangePasswordRequiredPage, UserAdministrationPage } from './UserAdministration';

type View = 'dashboard' | 'clinical' | 'subjects' | 'filters' | 'provenance' | 'sync' | 'imports' | 'jobs' | 'configuration' | 'users' | 'audit' | 'system' | 'subject';
type SubjectTab = 'identity' | 'monitoring' | 'reports' | 'provenance' | 'audit';
type DueFilter = '' | 'OVERDUE' | 'NEXT_7_DAYS' | 'LATER';
type SubjectFilterSeed = {
  query?: string;
  status?: OverallStatus | '';
  site?: string;
  due?: DueFilter;
  domain?: DomainKey | '';
  nsc?: 'UNASSIGNED' | '';
  newThisWeek?: boolean;
  profileKey?: string;
  configuredValues?: Record<string, string>;
  savedFilterId?: string;
};
type ConfiguredSubjectResult = {
  profileKey: string;
  criteriaKey: string;
  filters: ApiSavedCriterion[];
  data: Subject[];
};
type SavedSubjectResult = {
  savedFilterId: string;
  data: Subject[];
};

const statusOrder: OverallStatus[] = ['OVERDUE', 'MISSING', 'PENDING', 'COMPLETE', 'NOT_APPLICABLE'];
const statusIcons: Record<OverallStatus, LucideIcon> = {
  COMPLETE: CheckCircle2,
  PENDING: CircleDashed,
  MISSING: AlertTriangle,
  OVERDUE: CircleX,
  NOT_APPLICABLE: Circle,
};

function humanize(value: string) {
  return value
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

function syncIsRunnable(status?: ApiC1Status | null) {
  return status?.readiness?.runnable ?? status?.readiness?.ready ?? false;
}

function syncReadinessReasons(status?: ApiC1Status | null) {
  const readiness = status?.readiness;
  return [...new Set([...(readiness?.activationBlockers ?? []), ...(readiness?.reasons ?? []), ...(readiness?.codes ?? [])])];
}

function StatusBadge({ status, compact = false }: { status: OverallStatus | string; compact?: boolean }) {
  const Icon = statusIcons[status as OverallStatus] ?? Circle;
  const statusClass = status.toLowerCase().replaceAll(' ', '-');
  return (
    <span className={`status-badge status-badge--${statusClass} ${compact ? 'status-badge--compact' : ''}`}>
      <Icon size={compact ? 12 : 14} aria-hidden="true" />
      {compact ? humanize(status).replace('Not Applicable', 'N/A') : humanize(status)}
    </span>
  );
}

function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="page-header__actions">{actions}</div> : null}
    </header>
  );
}

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="progress" aria-label={`${value}% complete`}>
      <div className="progress__bar" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      <span>{value}%</span>
    </div>
  );
}

function LoginPage({ onSignIn, notice }: { onSignIn: (email: string, password: string) => Promise<void>; notice?: string | null }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onSignIn(email, password);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <main className="login-page">
      <section className="login-intro" aria-label="ZERO2 dashboard introduction">
        <p className="eyebrow">ZERO2 Monitoring Dashboard</p>
        <h1>Central review monitoring in one controlled workspace.</h1>
        <p>Review registration, consent, cohort, samples, supporting documents and central-review readiness using mapped Clinical One data.</p>
        <div className="login-intro__security"><LockKeyhole size={20} /><span>Organisation-managed access with role-based permissions</span></div>
      </section>
      <section className="login-card" aria-labelledby="sign-in-title">
        <div><p className="eyebrow">Secure access</p><h2 id="sign-in-title">Login</h2><p>Use your organisation account to continue.</p></div>
        <form onSubmit={submit} className="form-stack">
          {notice ? <div className="inline-alert" role="status"><CheckCircle2 size={18} /><div><strong>Account updated</strong><p>{notice}</p></div></div> : null}
          <label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required autoFocus /></label>
          <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></label>
          {error ? <div className="inline-alert inline-alert--error" role="alert"><AlertTriangle size={18} /><div><strong>Unable to sign in</strong><p>{error}</p></div></div> : null}
          <button type="submit" className="button button--primary button--large" disabled={submitting}>{submitting ? 'Logging in…' : 'Login'}</button>
        </form>
      </section>
    </main>
  );
}

function SessionRestorePage() {
  return <main className="login-page" aria-busy="true"><section className="login-intro"><p className="eyebrow">ZERO2 Monitoring Dashboard</p><h1>Restoring your secure workspace.</h1><p>The existing browser session is being verified with the backend.</p></section><section className="login-card"><div><p className="eyebrow">Secure access</p><h2>Checking session…</h2><p>No clinical data is displayed until the token and current role are verified.</p></div></section></main>;
}

type NavigationItem = { key: Exclude<View, 'subject'>; label: string; icon: LucideIcon };

export function canAccessView(view: View, permissions: ApiUser['permissions']) {
  if (view === 'dashboard' || view === 'system') return true;
  if (['clinical', 'subjects', 'subject', 'provenance'].includes(view)) return permissions.includes('subject:read');
  if (view === 'filters' || view === 'configuration') return permissions.includes('config:read');
  if (view === 'sync') return permissions.includes('sync:read');
  if (view === 'imports' || view === 'jobs') return permissions.includes('import:manage');
  if (view === 'users') return permissions.includes('user:manage');
  if (view === 'audit') return permissions.includes('audit:read');
  return false;
}

const clinicalNavigation: NavigationItem[] = [
  { key: 'clinical', label: 'Overview', icon: Database },
  { key: 'subjects', label: 'Subjects', icon: Users },
  { key: 'filters', label: 'Filters', icon: ListFilter },
  { key: 'provenance', label: 'Field provenance', icon: Link2 },
  { key: 'sync', label: 'Synchronisation', icon: RefreshCw },
];

const operationsNavigation: NavigationItem[] = [
  { key: 'imports', label: 'Imports', icon: UploadCloud },
  { key: 'jobs', label: 'Background jobs', icon: BriefcaseBusiness },
  { key: 'configuration', label: 'Configuration', icon: FileCog },
  { key: 'users', label: 'User administration', icon: Users },
  { key: 'audit', label: 'Audit', icon: ClipboardList },
  { key: 'system', label: 'System health', icon: Activity },
];

function NavigationButton({ item, active, onSelect }: { item: NavigationItem; active: boolean; onSelect: () => void }) {
  const Icon = item.icon;
  return <button type="button" aria-current={active ? 'page' : undefined} className={`nav-item nav-item--nested ${active ? 'nav-item--active' : ''}`} onClick={onSelect}><Icon size={18} /><span>{item.label}</span></button>;
}

function AppShell({ view, subjectParent, user, busy, onNavigate, onLogout, children }: { view: View; subjectParent: 'subjects' | 'clinical'; user: ApiUser; busy: boolean; onNavigate: (view: Exclude<View, 'subject'>) => void; onLogout: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const activeView = view === 'subject' ? subjectParent : view;
  const allowed = (item: NavigationItem) => canAccessView(item.key, user.permissions);
  const initials = (user.name || user.email).split(/\s|@/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <button className="tablet-menu" type="button" aria-label="Open navigation" aria-expanded={open} onClick={() => setOpen(true)}><Menu size={22} /><span>Menu</span></button>
      {open ? <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setOpen(false)} /> : null}
      <aside className={`sidebar ${open ? 'sidebar--open' : ''}`} aria-label="Primary navigation">
        <header className="sidebar__brand sidebar__brand--text-only">
          <div className="sidebar__brand-copy"><strong>ZERO2</strong><span>Monitoring dashboard</span></div>
          <button type="button" className="sidebar__close icon-button" aria-label="Close navigation" onClick={() => setOpen(false)}><X size={20} /></button>
        </header>
        <nav className="sidebar__nav">
          <button type="button" aria-current={activeView === 'dashboard' ? 'page' : undefined} className={`nav-item nav-item--root ${activeView === 'dashboard' ? 'nav-item--active' : ''}`} onClick={() => { onNavigate('dashboard'); setOpen(false); }}><Gauge size={19} /><span>Dashboard</span></button>
          <section className="nav-section nav-section--clinical" aria-labelledby="clinical-one-nav-label">
            <div id="clinical-one-nav-label" className="nav-section__label"><Database size={14} /><span>Clinical One</span></div>
            <div className="nav-section__items">
              {clinicalNavigation.filter(allowed).map((item) => <NavigationButton key={item.key} item={item} active={activeView === item.key} onSelect={() => { onNavigate(item.key); setOpen(false); }} />)}
            </div>
          </section>
          <section className="nav-section" aria-labelledby="operations-nav-label">
            <div id="operations-nav-label" className="nav-section__label"><span>Operations</span></div>
            <div className="nav-section__items">
              {operationsNavigation.filter(allowed).map((item) => <NavigationButton key={item.key} item={item} active={activeView === item.key} onSelect={() => { onNavigate(item.key); setOpen(false); }} />)}
            </div>
          </section>
        </nav>
        <div className="sidebar__security"><ShieldCheck size={18} /><span>{busy ? 'Refreshing protected workspace…' : 'Live backend · permission controlled'}</span></div>
        <footer className="sidebar__user">
          <div className="avatar" aria-hidden="true">{initials || 'Z'}</div>
          <div><strong>{user.name || user.email}</strong><span>{humanize(user.role)}</span></div>
          <button type="button" className="icon-button" aria-label="Sign out" onClick={onLogout}><LogOut size={18} /></button>
        </footer>
      </aside>
      <main id="main-content" className="main-content" tabIndex={-1}>{children}</main>
    </div>
  );
}

function MetricCard({ label, value, caption, tone, onClick }: { label: string; value: number; caption: string; tone: 'neutral' | 'red' | 'amber' | 'blue' | 'green'; onClick: () => void }) {
  return <button type="button" className={`metric-card metric-card--${tone}`} onClick={onClick}><span>{label}</span><strong>{value}</strong><small>{caption}</small></button>;
}

function DashboardPage({ subjects, summary, canViewSync, onOpenSubjects, onOpenSubject, onOpenSync, onRefresh }: { subjects: Subject[]; summary?: ApiDashboardSummary | null; canViewSync: boolean; onOpenSubjects: (seed?: SubjectFilterSeed) => void; onOpenSubject: (subject: Subject) => void; onOpenSync: () => void; onRefresh: () => void }) {
  const overdue = subjects.filter((subject) => subject.overallStatus === 'OVERDUE');
  const newSubjects = subjects.filter((subject) => subject.isNewThisWeek);
  const pendingReview = subjects.filter((subject) => subject.centralReviewSent !== true);
  const attention = subjects.filter((subject) => subject.overallStatus !== 'COMPLETE').sort((a, b) => a.daysToDue - b.daysToDue).slice(0, 6);
  const domainIssues = clinicalDomainDefinitions.map((domain) => ({
    ...domain,
    issueCount: subjects.filter((subject) => !['COMPLETE', 'NOT_APPLICABLE'].includes(subject.domainStatus[domain.key])).length,
  })).sort((a, b) => b.issueCount - a.issueCount);
  const siteStats = [...new Set(subjects.map((subject) => subject.siteCode))].map((site) => {
    const siteSubjects = subjects.filter((subject) => subject.siteCode === site);
    const complete = siteSubjects.filter((subject) => subject.overallStatus === 'COMPLETE').length;
    return { site, total: siteSubjects.length, complete, percent: siteSubjects.length ? Math.round((complete / siteSubjects.length) * 100) : 0 };
  }).sort((a, b) => b.percent - a.percent);
  return (
    <div className="page">
      <PageHeader eyebrow="Central review monitoring" title="Dashboard" description="Prioritise subjects, see clinical-domain bottlenecks and confirm Clinical One data freshness." actions={<button type="button" className="button button--secondary" onClick={onRefresh}><RefreshCw size={17} /> Refresh</button>} />
      <section className="proposal-metric-grid" aria-label="Central review workload summary">
        <MetricCard label="Total subjects" value={summary?.totalSubjects ?? subjects.length} caption="Open monitoring matrix" tone="neutral" onClick={() => onOpenSubjects()} />
        <MetricCard label="New this week" value={newSubjects.length} caption="Review newly registered subjects" tone="blue" onClick={() => onOpenSubjects({ newThisWeek: true })} />
        <MetricCard label="Pending central review" value={pendingReview.length} caption="Not yet sent for review" tone="amber" onClick={() => onOpenSubjects({ domain: 'centralReview' })} />
        <MetricCard label="Overdue workload" value={summary?.overdue ?? overdue.length} caption="Past calculated due date" tone="red" onClick={() => onOpenSubjects({ due: 'OVERDUE' })} />
      </section>

      <Card className="data-freshness-banner">
        <div className="data-freshness-banner__icon"><Database size={21} /></div>
        <div><span className="eyebrow">Data freshness</span><h2>Latest Clinical One sync: {summary?.latestClinicalOneSyncAt ? formatDateTime(summary.latestClinicalOneSyncAt) : 'Not yet recorded'}</h2><p>Latest CSV import: {summary?.latestCsvImportAt ? formatDateTime(summary.latestCsvImportAt) : 'Not yet recorded'} · {summary ? `${summary.totalSubjects} visible subjects` : 'Dashboard summary unavailable'}</p></div>
        <div className="button-row"><StatusBadge status={summary?.latestDataRefreshAt ? 'Operational' : 'Unavailable'} />{canViewSync ? <button type="button" className="button button--ghost" onClick={onOpenSync}>View sync activity <ArrowRight size={16} /></button> : null}</div>
      </Card>

      <div className="dashboard-clinical-grid">
        <Card>
          <div className="card-heading"><div><h2>Clinical monitoring bottlenecks</h2><p>Subjects with pending, missing or overdue work in each tracker domain.</p></div></div>
          <div className="domain-bottleneck-list">
            {domainIssues.map((domain) => <button type="button" key={domain.key} onClick={() => onOpenSubjects({ domain: domain.key })}><span><strong>{domain.shortLabel}</strong><small>{domain.description}</small></span><div className="distribution-track"><div className="distribution-fill distribution-fill--missing" style={{ width: `${subjects.length ? (domain.issueCount / subjects.length) * 100 : 0}%` }} /></div><b>{domain.issueCount}</b><ArrowRight size={15} /></button>)}
          </div>
        </Card>
        <Card>
          <div className="card-heading"><div><h2>Completion by site</h2><p>Subjects whose required central-review monitoring is complete.</p></div></div>
          {summary && summary.siteMappingComplete === false ? <div className="inline-alert inline-alert--warning"><AlertTriangle size={18} /><div><strong>Site mapping is incomplete</strong><p>{summary.subjectsWithUnknownSite ?? 0} subject(s) are shown as Unknown until an approved Clinical One site map is available.</p></div></div> : null}
          <div className="site-completion-list">
            {siteStats.map((site) => <button type="button" key={site.site} onClick={() => onOpenSubjects({ site: site.site })}><span><strong>{site.site}</strong><small>{site.complete} of {site.total} complete</small></span><ProgressBar value={site.percent} /></button>)}
          </div>
        </Card>
      </div>

      <section className="table-card dashboard-attention" aria-labelledby="attention-title">
        <div className="table-card__header"><div><h2 id="attention-title">Priority central-review queue</h2><p>Ordered by calculated due date, with the next clinical action made explicit.</p></div><button type="button" className="button button--ghost" onClick={() => onOpenSubjects()}>Open all subjects <ArrowRight size={16} /></button></div>
        <div className="table-scroll"><table><thead><tr><th>Subject</th><th>Site</th><th>Next action</th><th>Review due</th><th>Progress</th><th>Overall status</th></tr></thead><tbody>{attention.map((subject) => <tr key={subject.id}><td><button type="button" className="table-primary-link table-button" onClick={() => onOpenSubject(subject)}>{subject.subjectNumber}</button><small>{subject.clinicalOneId}</small></td><td>{subject.siteCode}</td><td><strong>{subject.nextAction}</strong></td><td>{subject.centralReviewDueDate}<small>{dueCaption(subject)}</small></td><td><ProgressBar value={subject.completionPercent} /></td><td><StatusBadge status={subject.overallStatus} /></td></tr>)}</tbody></table></div>
      </section>
    </div>
  );
}

function dueCaption(subject: Subject) {
  if (subject.overallStatus === 'COMPLETE') return 'Monitoring complete';
  if (subject.daysToDue < 0) return `${Math.abs(subject.daysToDue)} days overdue`;
  if (subject.daysToDue === 0) return 'Due today';
  return `Due in ${subject.daysToDue} days`;
}

function ClinicalOnePage({ subjects, contract, c1Status, canViewSync, onOpenSubjects, onOpenProvenance, onOpenSync, onOpenSubject }: { subjects: Subject[]; contract?: ApiStage1Contract | null; c1Status?: ApiC1Status | null; canViewSync: boolean; onOpenSubjects: (seed?: SubjectFilterSeed) => void; onOpenProvenance: () => void; onOpenSync: () => void; onOpenSubject: (subject: Subject) => void }) {
  const outstanding = subjects.filter((subject) => subject.centralReviewSent !== true);
  const overdue = subjects.filter((subject) => subject.overallStatus === 'OVERDUE');
  const unassigned = subjects.filter((subject) => !subject.nsc);
  const domainIssues = clinicalDomainDefinitions.map((domain) => ({
    ...domain,
    issueCount: subjects.filter((subject) => !['COMPLETE', 'NOT_APPLICABLE'].includes(subject.domainStatus[domain.key])).length,
  }));
  const recentlyUpdated = [...subjects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  const approvalStatus = contract?.approvalStatus ?? 'UNAVAILABLE';
  const mappingStatus = c1Status?.readiness?.mappingStatus ?? 'UNAVAILABLE';
  const runtimeState = clinicalOneRuntimeState(c1Status);
  const awaitingCredentials = clinicalOneAwaitingCredentials(c1Status);
  const integrationStatus = runtimeState === 'READY'
    ? 'Clinical One Ready'
    : awaitingCredentials
      ? 'Awaiting Clinical One credentials'
    : runtimeState === 'SAFELY_DISABLED'
      ? 'SAFELY_DISABLED'
      : runtimeState === 'UNAVAILABLE'
        ? 'Unavailable'
        : 'Blocked';

  return <div className="page">
    <PageHeader eyebrow="Clinical data workspace" title="Clinical One" description="Review mapped clinical data, central-review readiness, field provenance and synchronisation from one dedicated area." actions={<div className="button-row"><StatusBadge status={integrationStatus} />{canViewSync ? <button type="button" className="button button--primary" onClick={onOpenSync}><RefreshCw size={17} /> Open synchronisation</button> : null}</div>} />
    <Card className="clinical-one-hero-card">
      <div className="clinical-one-hero-card__identity"><div className="clinical-one-hero-card__icon"><Database size={24} /></div><div><span className="eyebrow">Source of truth</span><h2>Oracle Clinical One</h2><p>Subject, visit, form, question and verification data is mapped into ZERO2 as read-only monitoring outcomes under the {humanize(approvalStatus).toLowerCase()} Stage 1 contract.</p></div></div>
      <div className="clinical-data-flow" aria-label="Clinical One data flow"><span>Clinical One</span><ArrowRight size={17} /><span>{humanize(mappingStatus)} mapping</span><ArrowRight size={17} /><span>ZERO2 monitoring</span></div>
    </Card>
    <section className="clinical-one-metric-grid" aria-label="Clinical One summary">
      <MetricCard label="Mapped subjects" value={subjects.length} caption="Open subject monitoring" tone="neutral" onClick={() => onOpenSubjects()} />
      <MetricCard label="Pending central review" value={outstanding.length} caption="Open matching subjects" tone="amber" onClick={() => onOpenSubjects({ domain: 'centralReview' })} />
      <MetricCard label="Overdue" value={overdue.length} caption="Open overdue subjects" tone="red" onClick={() => onOpenSubjects({ due: 'OVERDUE' })} />
      <MetricCard label="Unassigned NSC" value={unassigned.length} caption="Only dashboard-owned field" tone="blue" onClick={() => onOpenSubjects({ nsc: 'UNASSIGNED' })} />
    </section>
    <div className="clinical-one-content-grid">
      <Card>
        <div className="card-heading"><div><h2>Clinical monitoring domains</h2><p>Open subjects requiring action in a specific part of the central-review tracker.</p></div></div>
        <div className="clinical-domain-grid">
          {domainIssues.map((domain) => <button type="button" key={domain.key} onClick={() => onOpenSubjects({ domain: domain.key })}><div><strong>{domain.label}</strong><span>{domain.description}</span></div><b>{domain.issueCount}</b><small>need review</small><ArrowRight size={15} /></button>)}
        </div>
      </Card>
      <Card>
        <div className="card-heading"><div><h2>Clinical data controls</h2><p>Current ownership and privacy rules.</p></div></div>
        <div className="clinical-control-list">
          <div><LockKeyhole size={18} /><span><strong>Read-only Clinical One values</strong><small>Clinical values, comments and review status cannot be edited here.</small></span></div>
          <div><Pencil size={18} /><span><strong>NSC assignment only</strong><small>The only dashboard-owned clinical monitoring value.</small></span></div>
          <div><CalendarClock size={18} /><span><strong>Calculated due date</strong><small>Registration date plus 14 calendar days, with no override.</small></span></div>
          <div><EyeOff size={18} /><span><strong>Blinded contact and location data</strong><small>Only recorded/not-recorded presence is displayed.</small></span></div>
        </div>
        <div className="card-actions"><button type="button" className="button button--secondary" onClick={onOpenProvenance}><Link2 size={16} /> View all field sources</button></div>
      </Card>
    </div>
    <section className="table-card section-gap"><div className="table-card__header"><div><h2>Recently updated clinical records</h2><p>Latest mapped subject changes received from Clinical One.</p></div><button type="button" className="button button--ghost" onClick={() => onOpenSubjects()}>Open all subjects <ArrowRight size={16} /></button></div><div className="table-scroll"><table><thead><tr><th>Subject</th><th>Site</th><th>Clinical status</th><th>Central review</th><th>Next action</th><th>Source updated</th></tr></thead><tbody>{recentlyUpdated.map((subject) => <tr key={subject.id}><td><button type="button" className="table-primary-link table-button" onClick={() => onOpenSubject(subject)}>{subject.subjectNumber}</button><small>{subject.clinicalOneId}</small></td><td>{subject.siteCode}</td><td><StatusBadge status={subject.overallStatus} compact /></td><td>{subject.centralReviewStatus}</td><td>{subject.nextAction}</td><td>{subject.updatedAt}</td></tr>)}</tbody></table></div></section>
  </div>;
}

function FieldProvenancePage({ subjects, contract }: { subjects: Subject[]; contract?: ApiStage1Contract | null }) {
  const sampleFields = subjects[0] ? clinicalMonitoringFields(subjects[0]) : [];
  const metadataByKey = new Map(sampleFields.map((field) => [field.key, field]));
  const fields: ClinicalField[] = (contract?.fields ?? []).map((definition) => {
    const metadata = metadataByKey.get(definition.key);
    const sourceType = definition.sourceType.toUpperCase();
    const origin: ClinicalField['origin'] = sourceType === 'MANUAL' ? 'Dashboard' : sourceType === 'DERIVED' ? 'Calculated' : 'Clinical One';
    return {
      key: definition.key,
      domain: metadata?.domain ?? domainForField(definition.key),
      label: definition.label,
      value: '',
      origin,
      status: 'NOT_APPLICABLE',
      sourcePath: metadata?.sourcePath ?? 'Backend Stage 1 contract',
      sourceUpdatedAt: '',
      rule: metadata?.rule ?? `Completion rule: ${humanize(definition.completionRule)}`,
      blinded: metadata?.blinded ?? ['patient_state_recorded', 'patient_postcode_recorded', 'current_oncologist_recorded', 'oncologist_email_recorded'].includes(definition.key),
    };
  });
  const totalCount = fields.length;
  const dashboardCount = fields.filter((field) => field.origin === 'Dashboard').length;
  const dueRuleCount = fields.some((field) => field.key === 'central_review_due_date') ? 1 : 0;
  const mappedCount = Math.max(totalCount - dashboardCount - dueRuleCount, 0);
  const approvalStatus = contract?.approvalStatus ?? 'UNAVAILABLE';
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState<DomainKey | ''>('');
  const [origin, setOrigin] = useState<ClinicalField['origin'] | ''>('');
  const domainLabels = Object.fromEntries(clinicalDomainDefinitions.map((item) => [item.key, item.label])) as Record<DomainKey, string>;
  const filtered = fields.filter((field) => `${field.label} ${field.key} ${field.sourcePath} ${field.rule ?? ''}`.toLowerCase().includes(query.toLowerCase()) && (!domain || field.domain === domain) && (!origin || field.origin === origin));
  return <div className="page page--wide">
    <PageHeader eyebrow="Clinical One" title="Field provenance" description={`The ${humanize(approvalStatus).toLowerCase()} central-review contract: clinical domain, ownership, source location, selection rule and privacy treatment.`} />
    <section className="mapping-summary-grid"><Card><span>Clinical One and derived</span><strong>{mappedCount}</strong><small>Mapped source outcomes</small></Card><Card><span>Dashboard owned</span><strong>{dashboardCount}</strong><small>NSC assignment only</small></Card><Card><span>Calculated due rule</span><strong>{dueRuleCount}</strong><small>Registration + 14 days</small></Card><Card><span>Total monitoring outcomes</span><strong>{totalCount}</strong><small>Current central-review scope</small></Card></section>
    <div className="inline-alert field-catalogue-note"><Info size={18} /><div><strong>{humanize(approvalStatus)} Stage 1 contract</strong><p>{contract?.approvalNote || 'The backend contract is unavailable. No field catalogue is assumed.'} Patient state, postcode and contact values remain blinded; source data is read-only.</p></div></div>
    <section className="filter-panel provenance-filter-panel"><label className="search-field">Search field catalogue<div><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Field, key, source form or rule" /></div></label><label>Clinical domain<select value={domain} onChange={(event) => setDomain(event.target.value as DomainKey | '')}><option value="">All domains</option>{clinicalDomainDefinitions.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label><label>Owner<select value={origin} onChange={(event) => setOrigin(event.target.value as ClinicalField['origin'] | '')}><option value="">All owners</option><option value="Clinical One">Clinical One</option><option value="Calculated">Calculated</option><option value="Dashboard">Dashboard</option></select></label></section>
    <section className="table-card"><div className="table-card__header"><div><h2>{humanize(approvalStatus)} field catalogue</h2><p>{filtered.length} of {totalCount} monitoring outcomes</p></div></div><div className="table-scroll"><table className="field-catalogue-table"><thead><tr><th>Clinical domain</th><th>Monitoring field</th><th>Owner</th><th>Clinical One source or calculation</th><th>Selection / derivation rule</th><th>Privacy</th></tr></thead><tbody>{filtered.map((field) => <tr key={field.key}><td>{domainLabels[field.domain]}</td><td><strong>{field.label}</strong><small>{field.key}</small></td><td><span className={`origin-chip origin-chip--${field.origin.toLowerCase().replaceAll(' ', '-')}`}>{field.origin}</span></td><td>{field.sourcePath}</td><td>{field.rule ?? 'Direct mapped value'}</td><td>{field.blinded ? <span className="blinded-label"><EyeOff size={14} /> Presence only</span> : 'Standard mapped value'}</td></tr>)}</tbody></table></div></section>
  </div>;
}

export function ClinicalSyncPage({ jobs, status, contract, runs, canTrigger, canViewJobs, canManageSchedule, onSync, onRetry, onReprocess, onOpenJobs, onRefresh, onSchedule }: { jobs: BackgroundJob[]; status?: ApiC1Status | null; contract?: ApiStage1Contract | null; runs?: ApiC1Run[]; canTrigger: boolean; canViewJobs: boolean; canManageSchedule: boolean; onSync: (execution: 'FULL' | 'INCREMENTAL') => void; onRetry: (id: string) => void; onReprocess: (id: string) => void; onOpenJobs: () => void; onRefresh: () => void; onSchedule: (enabled: boolean, intervalMinutes: number) => void }) {
  const syncJobs = jobs.filter((job) => job.type === 'C1_INCREMENTAL_SYNC');
  const configuration = status?.configuration;
  const schedule = configuration?.schedule ?? status?.schedule;
  const [interval, setInterval] = useState(String(schedule?.intervalMinutes ?? 60));
  const scheduleEnabled = schedule?.enabled ?? false;
  const latest = status?.latestSuccessfulRun ?? status?.latestRun;
  const cursorValue = status?.cursor?.lastSuccessfulWindowEnd ?? status?.cursor?.value;
  const source = configuration?.source ?? status?.source;
  const mode = configuration?.mode ?? status?.mode;
  const mappingVersion = configuration?.mappingVersion ?? status?.selectedMappingVersion;
  const boundedDemoScope = configuration?.demonstrationScope?.active === true;
  const runnable = syncIsRunnable(status);
  const runtimeState = clinicalOneRuntimeState(status);
  const awaitingCredentials = clinicalOneAwaitingCredentials(status);
  const safelyDisabled = runtimeState === 'SAFELY_DISABLED';
  const readinessReasons = syncReadinessReasons(status);
  const subjectsChecked = latest?.processedSubjects ?? latest?.subjectsProcessed ?? 0;
  const mappedValuesUpdated = latest?.changedSnapshots ?? 0;
  const newSubjectsDetected = latest?.discoveredSubjects ?? 0;
  const contractFields = contract?.fields ?? [];
  const dashboardOwnedCount = contractFields.filter((field) => field.sourceType === 'MANUAL').length;
  const dueRuleCount = contractFields.some((field) => field.key === 'central_review_due_date') ? 1 : 0;
  const mappedFieldCount = Math.max(contractFields.length - dashboardOwnedCount - dueRuleCount, 0);
  return <div className="page">
    <PageHeader eyebrow="Clinical One" title="Synchronisation" description="Monitor the one-way Clinical One data refresh, new-subject detection and mapped-value processing." actions={<button type="button" className="button button--secondary" onClick={onRefresh}><RefreshCw size={17} /> Refresh status</button>} />
    <Card className="sync-command-card">
      <div className="sync-command-card__heading"><div className="sync-command-card__icon"><RefreshCw size={22} /></div><div><span className="eyebrow">Automatic data refresh</span><h2>Clinical One synchronisation</h2><p>{status ? `${source ?? 'Configured'} source · ${mode ?? 'TEST'} mode · mapping ${mappingVersion ?? 'not selected'}` : 'Sync status has not been loaded.'}</p></div><StatusBadge status={runnable ? 'Clinical One Ready' : awaitingCredentials ? 'Awaiting Clinical One credentials' : safelyDisabled ? 'SAFELY_DISABLED' : runtimeState === 'UNAVAILABLE' ? 'Unavailable' : 'Blocked'} /></div>
      {safelyDisabled ? <div className="inline-alert sync-readiness-alert"><ShieldCheck size={18} /><div><strong>Clinical One API is currently disabled</strong><p>Existing ZERO2 data and completed sync history remain available. Operator controls stay visible to authorised users but remain inactive until backend readiness is restored.</p>{readinessReasons.length ? <details><summary>Current backend readiness details</summary><ul>{readinessReasons.map((reason) => <li key={reason}>{humanize(reason)}</li>)}</ul></details> : null}</div></div> : null}
      {awaitingCredentials ? <div className="inline-alert sync-readiness-alert" role="status"><KeyRound size={18} /><div><strong>Awaiting Clinical One credentials</strong><p>An administrator can add the Clinical One client ID and secret on the Configuration page. Readiness is checked again automatically without restarting the API or Worker.</p></div></div> : null}
      {runtimeState === 'BLOCKED' && !awaitingCredentials ? <div className="inline-alert inline-alert--error sync-readiness-alert" role="alert"><AlertTriangle size={18} /><div><strong>Synchronisation configuration needs attention</strong><p>The backend is validating the active customer configuration and published mapping.</p>{readinessReasons.length ? <ul>{readinessReasons.map((reason) => <li key={reason}>{humanize(reason)}</li>)}</ul> : null}</div></div> : null}
      {runtimeState === 'UNAVAILABLE' ? <div className="inline-alert inline-alert--warning sync-readiness-alert"><Info size={18} /><div><strong>Synchronisation status is unavailable</strong><p>Refresh the workspace to load the current backend status. Authorised operator controls remain visible but inactive until status is restored.</p></div></div> : null}
      <div className="inline-alert"><ShieldCheck size={18} /><div><strong>{boundedDemoScope ? 'Approved real-data demonstration scope' : 'Full synchronisation controls'}</strong><p>{boundedDemoScope ? 'Incremental, full, retry, reprocess and automatic schedule controls call the real Clinical One TEST API and are deliberately limited to one approved subject for this demonstration.' : 'Incremental, full, retry, reprocess and automatic schedule controls are presented according to role and become active only when backend readiness is true. Backend validation remains authoritative for every submitted request.'}</p></div></div>
      <div className="sync-stat-grid"><div><span>Last successful run</span><strong>{latest?.finishedAt ? formatDateTime(latest.finishedAt) : 'No completed run'}</strong><small>{latest?.execution ? humanize(latest.execution) : 'No run metadata'}</small></div><div><span>Subjects checked</span><strong>{subjectsChecked}</strong><small>{latest?.failedSubjects ?? latest?.subjectsFailed ?? 0} failed</small></div><div><span>Mapped values updated</span><strong>{mappedValuesUpdated}</strong><small>{latest?.unchangedSnapshots ?? Math.max(subjectsChecked - mappedValuesUpdated, 0)} unchanged</small></div><div><span>New subjects detected</span><strong>{newSubjectsDetected}</strong><small>{cursorValue ? `Cursor ${formatDateTime(cursorValue)}` : `${scheduleEnabled ? `Every ${schedule?.intervalMinutes ?? interval} minutes` : 'Schedule disabled'}`}</small></div></div>
      <div className="card-actions">{canTrigger ? <><button type="button" className="button button--primary" disabled={!runnable} onClick={() => onSync('INCREMENTAL')}><RefreshCw size={16} /> Incremental sync</button><button type="button" className="button button--secondary" disabled={!runnable} onClick={() => onSync('FULL')}><Database size={16} /> Full sync</button></> : null}{canViewJobs ? <button type="button" className="button button--secondary" onClick={onOpenJobs}><BriefcaseBusiness size={16} /> Open all background jobs</button> : null}</div>
    </Card>
    <div className="clinical-sync-grid"><Card><div className="card-heading"><div><h2>Mapped data coverage</h2><p>Current backend contract used by the interface.</p></div><StatusBadge status={contract?.approvalStatus ?? 'Unavailable'} /></div><DefinitionList items={[{ label: 'Monitoring outcomes', value: contractFields.length || 'Unavailable' }, { label: 'Clinical One / derived', value: mappedFieldCount }, { label: 'Dashboard-owned', value: `${dashboardOwnedCount} — NSC assignment` }, { label: 'Calculated due rule', value: dueRuleCount }, { label: 'Contract approval', value: humanize(contract?.approvalStatus ?? 'UNAVAILABLE') }, { label: 'Mapping status', value: humanize(status?.readiness?.mappingStatus ?? 'UNAVAILABLE') }, { label: 'Direction', value: 'Clinical One → ZERO2' }, { label: 'Patient location', value: 'Presence only / blinded' }]} /></Card><Card><div className="card-heading"><div><h2>Automatic schedule</h2><p>Persistent schedule used by competing workers.</p></div></div><div className="form-stack"><label>Interval<select value={interval} onChange={(event) => setInterval(event.target.value)} disabled={!canManageSchedule || !runnable}>{CLINICAL_ONE_SCHEDULE_INTERVALS.map((minutes) => <option key={minutes} value={minutes}>{minutes === 60 ? 'Every hour' : `Every ${minutes} minutes`}</option>)}</select></label><div className="inline-alert"><Info size={17} /><div><strong>{scheduleEnabled ? 'Schedule enabled' : 'Schedule disabled until an administrator saves an interval'}</strong><p>10, 30 and 60 minute intervals are available after Clinical One is ready.</p></div></div>{canManageSchedule ? <div className="button-row"><button type="button" className="button button--primary" disabled={!runnable} onClick={() => onSchedule(true, Number(interval))}>Save and enable</button><button type="button" className="button button--ghost" onClick={() => onSchedule(false, Number(interval))}>Disable</button></div> : null}</div></Card></div>
    <section className="table-card section-gap"><div className="table-card__header"><div><h2>Clinical One sync history</h2><p>{runs ? `${runs.length} durable runs` : `${syncJobs.length} recorded synchronisation jobs`}</p></div></div><div className="table-scroll"><table><thead><tr><th>Run</th><th>Execution</th><th>Status</th><th>Window / subjects</th><th>Started</th><th>Finished</th><th>Action</th></tr></thead><tbody>{runs ? runs.map((run) => <tr key={run.id}><td><strong>{run.source ?? 'Clinical One'}</strong><small>{run.id}</small></td><td>{humanize(run.execution ?? 'incremental')}</td><td><StatusBadge status={run.status ?? 'PENDING'} /></td><td>{run.windowStart ? `${formatDateTime(run.windowStart)} – ${formatDateTime(run.windowEnd)}` : `${run.processedSubjects ?? run.subjectsProcessed ?? 0} processed`}</td><td>{formatDateTime(run.startedAt)}</td><td>{run.finishedAt ? formatDateTime(run.finishedAt) : 'In progress'}</td><td>{canTrigger ? <div className="button-row">{run.status === 'FAILED' ? <button type="button" className="button button--secondary button--small" disabled={!runnable} onClick={() => onRetry(run.id)}><RefreshCw size={14} /> Retry</button> : null}{run.execution !== 'FULL' && ['SUCCESS', 'PARTIAL_SUCCESS', 'FAILED'].includes(run.status ?? '') ? <button type="button" className="button button--ghost button--small" disabled={!runnable} onClick={() => onReprocess(run.id)}><RotateCcw size={14} /> Reprocess</button> : null}</div> : '—'}</td></tr>) : syncJobs.map((job) => <tr key={job.id}><td><strong>{job.label}</strong><small>{job.id}</small></td><td>Incremental</td><td><StatusBadge status={job.status} /></td><td>{job.progressProcessed} of {job.progressTotal}</td><td>{job.startedAt ?? '—'}</td><td>{job.finishedAt ?? 'In progress'}</td><td>—</td></tr>)}</tbody></table></div></section>
  </div>;
}

type SubjectSort = 'subjectNumber' | 'siteCode' | 'registrationDate' | 'daysToDue' | 'overallStatus';

function subjectMatchesFilters(subject: Subject, filters: SubjectFilterSeed) {
  const query = filters.query?.trim().toLowerCase() ?? '';
  const searchable = `${subject.subjectNumber} ${subject.clinicalOneId} ${subject.siteCode} ${subject.nsc ?? ''}`.toLowerCase();
  const dueMatch = !filters.due
    || (filters.due === 'OVERDUE' && subject.daysToDue < 0 && subject.overallStatus !== 'COMPLETE')
    || (filters.due === 'NEXT_7_DAYS' && subject.daysToDue >= 0 && subject.daysToDue <= 7 && subject.overallStatus !== 'COMPLETE')
    || (filters.due === 'LATER' && subject.daysToDue > 7 && subject.overallStatus !== 'COMPLETE');
  const domainMatch = !filters.domain || !['COMPLETE', 'NOT_APPLICABLE'].includes(subject.domainStatus[filters.domain]);
  return (!query || searchable.includes(query))
    && (!filters.site || subject.siteCode === filters.site)
    && (!filters.status || subject.overallStatus === filters.status)
    && dueMatch
    && domainMatch
    && (!filters.nsc || !subject.nsc)
    && (!filters.newThisWeek || subject.isNewThisWeek);
}

type FilterWorkspaceModal =
  | { type: 'create-profile' }
  | { type: 'import-json' }
  | { type: 'filter'; existing?: FilterDefinition }
  | null;

type FilterLiveActions = {
  createProfile: (profile: FilterProfile) => void;
  deleteProfile: (profileKey: string) => void;
  importProfile: (profile: FilterProfile) => void;
  saveFilter: (profileKey: string, versionNumber: number, definition: FilterDefinition, originalKey?: string) => void;
  deleteFilter: (profileKey: string, versionNumber: number, filterKey: string) => void;
  validateVersion: (profileKey: string, versionNumber: number) => void;
  activateVersion: (profileKey: string, versionNumber: number) => void;
  rollbackVersion: (profileKey: string, versionNumber: number) => void;
  cloneVersion: (profileKey: string, versionNumber: number) => void;
  exportVersion: (profileKey: string, versionNumber: number) => void;
};

export function FiltersPage({
  profiles,
  setProfiles,
  canManage,
  liveActions,
  onApply,
  onNotify,
}: {
  profiles: FilterProfile[];
  setProfiles: Dispatch<SetStateAction<FilterProfile[]>>;
  canManage: boolean;
  liveActions?: FilterLiveActions;
  onApply: (filters: SubjectFilterSeed) => void;
  onNotify: (message: string) => void;
}) {
  const [profileKey, setProfileKey] = useState(profiles[0]?.key ?? '');
  const [versionNumber, setVersionNumber] = useState(profiles[0]?.versions[0]?.versionNumber ?? 1);
  const [modal, setModal] = useState<FilterWorkspaceModal>(null);

  const profile = profiles.find((item) => item.key === profileKey) ?? profiles[0];
  const version = profile?.versions.find((item) => item.versionNumber === versionNumber) ?? profile?.versions[0];
  const activeVersion = profile ? activeFilterVersion(profile) : undefined;

  if (!profile || !version) return null;

  const updateProfile = (updater: (current: FilterProfile) => FilterProfile) => {
    setProfiles((current) => current.map((item) => item.key === profile.key ? updater(item) : item));
  };

  const updateVersion = (updater: (current: NonNullable<typeof version>) => NonNullable<typeof version>) => {
    if (!version) return;
    updateProfile((current) => ({
      ...current,
      versions: current.versions.map((item) => item.versionNumber === version.versionNumber ? updater(item) : item),
    }));
  };

  const saveFilter = (definition: FilterDefinition, originalKey?: string) => {
    if (!canManage) return false;
    if (!version || version.status !== 'DRAFT') return false;
    const duplicate = version.filters.some((filter) => filter.key === definition.key && filter.key !== originalKey);
    if (duplicate) {
      onNotify(`Filter key “${definition.key}” already exists in this version.`);
      return false;
    }
    if (liveActions) {
      liveActions.saveFilter(profile.key, version.versionNumber, definition, originalKey);
      return true;
    }
    const nextFilters = originalKey
      ? version.filters.map((filter) => filter.key === originalKey ? definition : filter)
      : [...version.filters, definition];
    updateVersion((current) => ({
      ...current,
      checksum: nextFilterChecksum(),
      updatedAt: new Date().toLocaleString('en-AU'),
      filters: nextFilters.sort((left, right) => left.displayOrder - right.displayOrder || left.key.localeCompare(right.key)),
    }));
    onNotify(originalKey ? 'Filter updated in the draft.' : 'Filter saved to the draft.');
    return true;
  };

  const deleteFilter = (filter: FilterDefinition) => {
    if (!canManage) return;
    if (!window.confirm(`Delete filter “${filter.label}” from this draft?`)) return;
    if (liveActions) { liveActions.deleteFilter(profile.key, version.versionNumber, filter.key); return; }
    updateVersion((current) => ({
      ...current,
      checksum: nextFilterChecksum(),
      updatedAt: new Date().toLocaleString('en-AU'),
      filters: current.filters.filter((item) => item.key !== filter.key),
    }));
    onNotify('Filter deleted from the draft.');
  };

  const createProfile = (created: FilterProfile) => {
    if (!canManage) return false;
    if (profiles.some((item) => item.key === created.key)) {
      onNotify(`Profile key “${created.key}” already exists.`);
      return false;
    }
    if (liveActions) { liveActions.createProfile(created); return true; }
    setProfiles((current) => [...current, created]);
    setProfileKey(created.key);
    setVersionNumber(1);
    onNotify('Filter profile created.');
    return true;
  };

  const deleteProfile = () => {
    if (!canManage || !profile.deletable) return;
    if (!window.confirm(`Delete profile “${profile.name}” and all of its versions and saved views?`)) return;
    if (liveActions) {
      liveActions.deleteProfile(profile.key);
      return;
    }
    const remaining = profiles.filter((item) => item.key !== profile.key);
    setProfiles(remaining);
    setProfileKey(remaining[0]?.key ?? '');
    setVersionNumber(remaining[0]?.versions[0]?.versionNumber ?? 1);
    onNotify('User-created filter profile deleted.');
  };

  const importProfile = (imported: FilterProfile) => {
    if (!canManage) return;
    if (liveActions) { liveActions.importProfile(imported); return; }
    const existing = profiles.find((item) => item.key === imported.key);
    if (existing) {
      const nextNumber = Math.max(...existing.versions.map((item) => item.versionNumber)) + 1;
      const importedVersion = { ...imported.versions[0], versionNumber: nextNumber };
      setProfiles((current) => current.map((item) => item.key === imported.key ? { ...item, name: imported.name, description: imported.description, versions: [importedVersion, ...item.versions] } : item));
      setProfileKey(imported.key);
      setVersionNumber(nextNumber);
    } else {
      setProfiles((current) => [...current, imported]);
      setProfileKey(imported.key);
      setVersionNumber(1);
    }
    onNotify('Configuration JSON imported as a draft.');
  };

  const validateDraft = () => {
    if (!canManage) return;
    if (!version?.filters.length) {
      onNotify('Add at least one filter before validation.');
      return;
    }
    if (liveActions) { liveActions.validateVersion(profile.key, version.versionNumber); return; }
    updateVersion((current) => ({ ...current, status: 'VALIDATED', updatedAt: new Date().toLocaleString('en-AU') }));
    onNotify('Draft validated successfully.');
  };

  const activateVersion = () => {
    if (!canManage) return;
    if (!version) return;
    if (liveActions) { liveActions.activateVersion(profile.key, version.versionNumber); return; }
    updateProfile((current) => ({
      ...current,
      versions: current.versions.map((item) => ({
        ...item,
        status: item.versionNumber === version.versionNumber ? 'ACTIVE' : item.status === 'ACTIVE' ? 'RETIRED' : item.status,
      })),
    }));
    onNotify(`Version ${version.versionNumber} activated.`);
  };

  const cloneAsDraft = () => {
    if (!canManage) return;
    if (!version) return;
    if (liveActions) { liveActions.cloneVersion(profile.key, version.versionNumber); return; }
    const nextNumber = Math.max(...profile.versions.map((item) => item.versionNumber)) + 1;
    const cloned = {
      ...version,
      versionNumber: nextNumber,
      status: 'DRAFT' as const,
      checksum: nextFilterChecksum(),
      updatedAt: new Date().toLocaleString('en-AU'),
      filters: version.filters.map((filter) => ({ ...filter, allowedValues: [...filter.allowedValues] })),
    };
    updateProfile((current) => ({ ...current, versions: [cloned, ...current.versions] }));
    setVersionNumber(nextNumber);
    onNotify(`Version ${version.versionNumber} cloned as draft version ${nextNumber}.`);
  };

  const exportVersion = () => {
    if (!version) return;
    if (liveActions) { liveActions.exportVersion(profile.key, version.versionNumber); return; }
    const document = {
      schemaVersion: version.schemaVersion,
      profile: { key: profile.key, name: profile.name, description: profile.description },
      filters: version.filters,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' }));
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `${profile.key}-v${version.versionNumber}.json`;
    link.click();
    URL.revokeObjectURL(url);
    onNotify('Selected filter version exported.');
  };

  return <div className="page page--wide">
    <PageHeader
      eyebrow="Project-controlled filters"
      title="Filters"
      description="Create and save versioned subject-filter definitions without exposing raw database queries."
      actions={canManage ? <div className="button-row"><button type="button" className="button button--secondary" onClick={() => setModal({ type: 'import-json' })}><FileJson size={17} /> Import JSON</button><button type="button" className="button button--primary" onClick={() => setModal({ type: 'create-profile' })}><Plus size={17} /> New profile</button></div> : <span className="read-only-pill"><LockKeyhole size={14} /> Read-only access</span>}
    />
    <div className="configuration-layout filter-configuration-layout">
      <aside className="configuration-list" aria-label="Filter profiles">
        <h2>Profiles</h2>
        {profiles.map((item) => {
          const active = activeFilterVersion(item);
          return <button key={item.key} type="button" className={`configuration-list__item ${profile.key === item.key ? 'configuration-list__item--active' : ''}`} onClick={() => { setProfileKey(item.key); setVersionNumber(item.versions[0]?.versionNumber ?? 1); }}><strong>{item.name}</strong><span>{item.key}</span><small>{active ? `Active v${active.versionNumber}` : 'No active version'} · {item.versions.length} {item.versions.length === 1 ? 'version' : 'versions'}</small></button>;
        })}
      </aside>
      <section className="configuration-content">
        <div className="section-toolbar filter-profile-toolbar">
          <div><span className="eyebrow">{profile.key}</span><h2>{profile.name}</h2><p>{profile.description || 'No profile description.'}</p></div>
          <div className="button-row"><button type="button" className="button button--secondary" disabled={!activeVersion} onClick={() => activeVersion && onApply({ profileKey: profile.key })}><ListFilter size={16} /> Use active filters</button><button type="button" className="button button--secondary" onClick={exportVersion}><Download size={16} /> Export selected version</button>{canManage && profile.deletable ? <button type="button" className="button button--danger" onClick={deleteProfile}><Trash2 size={16} /> Delete profile</button> : null}</div>
        </div>
        <div className="version-strip" role="list" aria-label="Filter profile versions">
          {profile.versions.map((item) => <button role="listitem" type="button" key={item.versionNumber} className={`version-chip ${version.versionNumber === item.versionNumber ? 'version-chip--active' : ''}`} onClick={() => setVersionNumber(item.versionNumber)}><strong>v{item.versionNumber}</strong><StatusBadge status={item.status} compact /></button>)}
        </div>
        <div className="stack filter-version-stack">
          <section className="version-summary">
            <DefinitionList items={[{ label: 'Lifecycle', value: <StatusBadge status={version.status} /> }, { label: 'Schema', value: version.schemaVersion }, { label: 'Checksum', value: <code>{version.checksum.slice(0, 16)}…</code> }, { label: 'Updated', value: version.updatedAt }]} />
            <div className="card-actions">
              {canManage && version.status === 'DRAFT' ? <button type="button" className="button button--secondary" onClick={validateDraft}><CheckCircle2 size={16} /> Validate draft</button> : null}
              {canManage && version.status === 'VALIDATED' ? <button type="button" className="button button--primary" onClick={activateVersion}><CheckCircle2 size={16} /> Activate version</button> : null}
              {canManage && version.status !== 'DRAFT' ? <button type="button" className="button button--secondary" onClick={cloneAsDraft}><CopyPlus size={16} /> Clone as draft</button> : null}
              {canManage && version.status === 'RETIRED' && liveActions ? <button type="button" className="button button--secondary" onClick={() => liveActions.rollbackVersion(profile.key, version.versionNumber)}><RotateCcw size={16} /> Roll back</button> : null}
            </div>
          </section>
          <div className="inline-alert filter-safety-note"><ShieldCheck size={18} /><div><strong>Saved definitions use approved clinical fields.</strong><p>Filters control which records are displayed. They never change the read-only values received from Clinical One.</p></div></div>
          <section className="table-card filter-definition-card">
            <div className="table-card__header"><div><h3>Filter definitions</h3><p>Each saved definition controls one filter shown to users of this profile.</p></div>{canManage && version.status === 'DRAFT' ? <button type="button" className="button button--primary" onClick={() => setModal({ type: 'filter' })}><Plus size={16} /> Add filter</button> : null}</div>
            <div className="table-scroll"><table className="filter-definition-table"><thead><tr><th>Filter</th><th>Source</th><th>Operator</th><th>Value type</th><th>Enabled</th><th>Order</th>{version.status === 'DRAFT' ? <th>Actions</th> : null}</tr></thead><tbody>
              {version.filters.map((filter) => <tr key={filter.key}><td><strong>{filter.label}</strong><small>{filter.key}{filter.description ? ` · ${filter.description}` : ''}</small></td><td>{filter.sourceKind === 'BUILTIN' ? 'Subject record' : 'Clinical projection'}<small>{filter.fieldKey}</small></td><td>{humanize(filter.operator)}</td><td>{humanize(filter.valueType)}</td><td><span className={`enabled-state ${filter.isEnabled ? 'enabled-state--yes' : ''}`}>{filter.isEnabled ? 'Yes' : 'No'}</span></td><td>{filter.displayOrder}</td>{version.status === 'DRAFT' ? <td>{canManage ? <div className="table-actions"><button type="button" className="icon-button" aria-label={`Edit ${filter.label}`} onClick={() => setModal({ type: 'filter', existing: filter })}><Pencil size={16} /></button><button type="button" className="icon-button icon-button--danger" aria-label={`Delete ${filter.label}`} onClick={() => deleteFilter(filter)}><Trash2 size={16} /></button></div> : 'Read only'}</td> : null}</tr>)}
              {!version.filters.length ? <tr><td colSpan={version.status === 'DRAFT' ? 7 : 6}><div className="state-panel state-panel--empty"><ListFilter size={24} /><div><strong>No filters in this version</strong><p>{version.status === 'DRAFT' ? 'Add a filter definition or import an approved JSON document.' : 'This immutable version contains no filter definitions.'}</p></div></div></td></tr> : null}
            </tbody></table></div>
          </section>
        </div>
      </section>
    </div>
    {modal?.type === 'create-profile' ? <CreateFilterProfileModal onClose={() => setModal(null)} onCreate={(created) => { if (createProfile(created)) setModal(null); }} /> : null}
    {modal?.type === 'import-json' ? <ImportFilterJsonModal onClose={() => setModal(null)} onImport={(imported) => { importProfile(imported); setModal(null); }} /> : null}
    {modal?.type === 'filter' ? <FilterDefinitionModal existing={modal.existing} onClose={() => setModal(null)} onSave={(definition) => { if (saveFilter(definition, modal.existing?.key)) setModal(null); }} /> : null}
  </div>;
}

function CreateFilterProfileModal({ onClose, onCreate }: { onClose: () => void; onCreate: (profile: FilterProfile) => void }) {
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onCreate({ key, name: name.trim(), description: description.trim(), versions: [{ versionNumber: 1, status: 'DRAFT', schemaVersion: '1.0', checksum: nextFilterChecksum(), updatedAt: new Date().toLocaleString('en-AU'), filters: [] }] });
  };
  return <Modal title="Create filter profile" onClose={onClose} footer={<><button type="button" className="button button--ghost" onClick={onClose}>Cancel</button><button type="submit" form="create-filter-profile" className="button button--primary">Create profile</button></>}><form id="create-filter-profile" className="form-stack" onSubmit={submit}><label>Profile key<input value={key} onChange={(event) => setKey(event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))} pattern="[a-z][a-z0-9_-]{0,63}" placeholder="review-workload" required autoFocus /></label><label>Name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={200} required /></label><label>Description<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} maxLength={2000} /></label></form></Modal>;
}

function ImportFilterJsonModal({ onClose, onImport }: { onClose: () => void; onImport: (profile: FilterProfile) => void }) {
  const [fileName, setFileName] = useState('');
  const [imported, setImported] = useState<FilterProfile | null>(null);
  const [error, setError] = useState('');
  const choose = async (file?: File) => {
    if (!file) return;
    setFileName(file.name);
    setError('');
    try {
      const document = JSON.parse(await file.text()) as { schemaVersion?: unknown; profile?: { key?: unknown; name?: unknown; description?: unknown }; filters?: unknown };
      if (document.schemaVersion !== '1.0' || typeof document.profile?.key !== 'string' || typeof document.profile?.name !== 'string' || !Array.isArray(document.filters)) throw new Error('The document must use the ZERO2 schema 1.0 profile and filters structure.');
      const filters = document.filters.map((item, index) => normalizeImportedFilter(item, index));
      setImported({ key: document.profile.key, name: document.profile.name, description: typeof document.profile.description === 'string' ? document.profile.description : '', versions: [{ versionNumber: 1, status: 'DRAFT', schemaVersion: '1.0', checksum: nextFilterChecksum(), updatedAt: new Date().toLocaleString('en-AU'), filters }] });
    } catch (caught) {
      setImported(null);
      setError(caught instanceof Error ? caught.message : 'The selected file is not valid JSON.');
    }
  };
  return <Modal title="Import filter configuration" onClose={onClose} footer={<><button type="button" className="button button--ghost" onClick={onClose}>Cancel</button><button type="button" className="button button--primary" disabled={!imported} onClick={() => imported && onImport(imported)}>Import as draft</button></>}><div className="form-stack"><label className="drop-zone"><FileJson size={28} /><strong>{fileName || 'Choose a schema 1.0 JSON document'}</strong><span>Import creates a draft and never activates it automatically.</span><input type="file" accept="application/json,.json" onChange={(event) => void choose(event.target.files?.[0])} /></label>{error ? <div className="inline-alert inline-alert--error"><AlertTriangle size={18} /><div><strong>Import unavailable</strong><p>{error}</p></div></div> : null}{imported ? <div className="import-summary"><CheckCircle2 size={18} /><div><strong>{imported.name}</strong><span>{imported.versions[0].filters.length} filter definitions ready to import</span></div></div> : null}</div></Modal>;
}

function normalizeImportedFilter(value: unknown, index: number): FilterDefinition {
  const item = value as Partial<FilterDefinition>;
  if (!item || typeof item.key !== 'string' || typeof item.label !== 'string' || typeof item.fieldKey !== 'string') throw new Error(`Filter ${index + 1} is missing a key, label or field key.`);
  const sourceKind: FilterSourceKind = item.sourceKind === 'PROJECTION' ? 'PROJECTION' : 'BUILTIN';
  const operators: FilterOperator[] = ['EQUALS', 'CONTAINS', 'IN', 'GTE', 'LTE', 'BETWEEN'];
  const valueTypes: FilterValueType[] = ['TEXT', 'DATE', 'NUMBER', 'BOOLEAN', 'STATUS'];
  return { key: item.key, label: item.label, description: typeof item.description === 'string' ? item.description : '', sourceKind, fieldKey: item.fieldKey, operator: operators.includes(item.operator as FilterOperator) ? item.operator as FilterOperator : 'EQUALS', valueType: valueTypes.includes(item.valueType as FilterValueType) ? item.valueType as FilterValueType : 'TEXT', allowedValues: Array.isArray(item.allowedValues) ? item.allowedValues.map(String) : [], isEnabled: item.isEnabled !== false, displayOrder: typeof item.displayOrder === 'number' ? item.displayOrder : (index + 1) * 10 };
}

function FilterDefinitionModal({ existing, onClose, onSave }: { existing?: FilterDefinition; onClose: () => void; onSave: (filter: FilterDefinition) => void }) {
  const [form, setForm] = useState<FilterDefinition>(() => existing ? { ...existing, allowedValues: [...existing.allowedValues] } : { key: '', label: '', description: '', sourceKind: 'BUILTIN', fieldKey: '', operator: 'EQUALS', valueType: 'TEXT', allowedValues: [], isEnabled: true, displayOrder: 100 });
  const [allowedValues, setAllowedValues] = useState(existing?.allowedValues.join('\n') ?? '');
  const field = <K extends keyof FilterDefinition>(key: K, value: FilterDefinition[K]) => setForm((current) => ({ ...current, [key]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ ...form, key: form.key.trim().toLowerCase(), label: form.label.trim(), description: form.description.trim(), fieldKey: form.fieldKey.trim().toLowerCase(), allowedValues: allowedValues.split(/\r?\n|,/).map((value) => value.trim()).filter(Boolean), displayOrder: Number(form.displayOrder) });
  };
  return <Modal title={existing ? 'Edit draft filter' : 'Add draft filter'} onClose={onClose} footer={<><button type="button" className="button button--ghost" onClick={onClose}>Cancel</button><button type="submit" form="filter-definition-form" className="button button--primary">Save filter</button></>}><form id="filter-definition-form" className="form-grid" onSubmit={submit}><label>Key<input value={form.key} onChange={(event) => field('key', event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))} pattern="[a-z][a-z0-9_-]{0,63}" placeholder="review_due" required autoFocus /></label><label>Label<input value={form.label} onChange={(event) => field('label', event.target.value)} maxLength={200} required /></label><label className="form-grid__wide">Description<textarea value={form.description} onChange={(event) => field('description', event.target.value)} rows={3} maxLength={2000} /></label><label>Source<select value={form.sourceKind} onChange={(event) => field('sourceKind', event.target.value as FilterSourceKind)}><option value="BUILTIN">Built-in subject field</option><option value="PROJECTION">Clinical monitoring projection</option></select></label><label>Field key<input value={form.fieldKey} onChange={(event) => field('fieldKey', event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))} pattern="[a-z][a-z0-9_-]{0,63}" placeholder="central_review_due_date" required /></label><label>Operator<select value={form.operator} onChange={(event) => field('operator', event.target.value as FilterOperator)}>{(['EQUALS', 'CONTAINS', 'IN', 'GTE', 'LTE', 'BETWEEN'] as FilterOperator[]).map((value) => <option key={value} value={value}>{humanize(value)}</option>)}</select></label><label>Value type<select value={form.valueType} onChange={(event) => field('valueType', event.target.value as FilterValueType)}>{(['TEXT', 'DATE', 'NUMBER', 'BOOLEAN', 'STATUS'] as FilterValueType[]).map((value) => <option key={value} value={value}>{humanize(value)}</option>)}</select></label><label>Display order<input type="number" min="0" max="100000" value={form.displayOrder} onChange={(event) => field('displayOrder', Number(event.target.value))} /></label><label className="form-grid__wide">Allowed values <span className="label-hint">Optional · one value per line</span><textarea value={allowedValues} onChange={(event) => setAllowedValues(event.target.value)} rows={4} placeholder={'GREEN\nAMBER\nRED'} /></label><label className="checkbox-field form-grid__wide"><input type="checkbox" checked={form.isEnabled} onChange={(event) => field('isEnabled', event.target.checked)} /> Enabled in this version</label><div className="inline-alert form-grid__wide"><ShieldCheck size={18} /><div><strong>Approved combinations only</strong><p>Field, value type and operator must form an approved combination before activation.</p></div></div></form></Modal>;
}

export function criteriaToApiFilters(criteria: SubjectFilterSeed): ApiSavedCriterion[] {
  const filters: ApiSavedCriterion[] = [];
  const configured = criteria.configuredValues ?? {};
  const rangeKeys = new Set<string>();
  Object.entries(configured).forEach(([key, value]) => {
    if (!value) return;
    const rangeMatch = key.match(/^(.*)_(from|to)$/);
    if (rangeMatch) { rangeKeys.add(rangeMatch[1]); return; }
    filters.push({ key, value: value.includes(',') ? value.split(',').map((item) => item.trim()).filter(Boolean) : value });
  });
  rangeKeys.forEach((key) => {
    const from = configured[`${key}_from`];
    const to = configured[`${key}_to`];
    if (from && to) filters.push({ key, value: [from, to] });
  });
  if (filters.length) return filters;
  if (criteria.query) filters.push({ key: 'subject_number', value: criteria.query });
  if (criteria.site) filters.push({ key: 'site', value: [criteria.site] });
  if (criteria.status) filters.push({ key: 'overall_status', value: [criteria.status] });
  const today = businessDateKey(new Date());
  if (criteria.newThisWeek) filters.push({ key: 'registration_date_range', value: [shiftCalendarDate(today, -7), today] });
  if (criteria.due) {
    const start = criteria.due === 'OVERDUE' ? '2000-01-01' : today;
    const end = criteria.due === 'OVERDUE'
      ? shiftCalendarDate(today, -1)
      : shiftCalendarDate(today, criteria.due === 'NEXT_7_DAYS' ? 7 : 3650);
    filters.push({ key: 'central_review_due_range', value: [start, end] });
  }
  return filters;
}

async function loadFilterProfilesFromApi() {
  const profiles = await api.configurations();
  const hydrated = await Promise.all(profiles.map(async (profile) => {
    const detail = await api.configuration(profile.key).catch(() => profile);
    const versions = await Promise.all((detail.versions ?? []).map((version) => api.configurationVersion(detail.key, version.versionNumber).catch(() => version)));
    return { ...detail, versions };
  }));
  return hydrated.map(configurationProfileFromApi);
}

function SubjectsPage({ subjects, configuredResult, savedResult, seed, profiles, personalSavedFilters, canExport, canManageSavedFilters, onRunConfiguredFilter, onApplySavedFilter, onCreateSavedFilter, onDeleteSavedFilter, onExportSavedFilter, onOpenSubject, onExport }: {
  subjects: Subject[];
  configuredResult?: ConfiguredSubjectResult | null;
  savedResult?: SavedSubjectResult | null;
  seed: SubjectFilterSeed;
  profiles: FilterProfile[];
  personalSavedFilters: ApiSavedFilter[];
  canExport: boolean;
  canManageSavedFilters: boolean;
  onRunConfiguredFilter: (criteria: SubjectFilterSeed) => void;
  onApplySavedFilter: (filter: ApiSavedFilter) => void;
  onCreateSavedFilter: (name: string, filters: ApiSavedCriterion[], sortBy: string, sortOrder: 'asc' | 'desc') => void;
  onDeleteSavedFilter: (filter: ApiSavedFilter) => void;
  onExportSavedFilter: (filter: ApiSavedFilter) => void;
  onOpenSubject: (subject: Subject) => void;
  onExport: (subjects: Subject[]) => void;
}) {
  const [query, setQuery] = useState(seed.query ?? '');
  const [site, setSite] = useState(seed.site ?? '');
  const [status, setStatus] = useState<OverallStatus | ''>(seed.status ?? '');
  const [due, setDue] = useState<DueFilter>(seed.due ?? '');
  const [domain, setDomain] = useState<DomainKey | ''>(seed.domain ?? '');
  const [nsc, setNsc] = useState<'UNASSIGNED' | ''>(seed.nsc ?? '');
  const [registrationWindow, setRegistrationWindow] = useState<'NEW_THIS_WEEK' | ''>(seed.newThisWeek ? 'NEW_THIS_WEEK' : '');
  const [profileKey, setProfileKey] = useState(seed.profileKey ?? '');
  const [configuredValues, setConfiguredValues] = useState<Record<string, string>>(seed.configuredValues ?? {});
  const [savedFilterId, setSavedFilterId] = useState(seed.savedFilterId ?? '');
  const [savedViewName, setSavedViewName] = useState('');
  const [sortBy, setSortBy] = useState<SubjectSort>('daysToDue');
  const [ascending, setAscending] = useState(true);
  const selectedProfile = profiles.find((profile) => profile.key === profileKey);
  const configuredVersion = selectedProfile ? activeFilterVersion(selectedProfile) : undefined;
  const configuredFilters = useMemo(
    () => configuredVersion?.filters.filter((filter) => filter.isEnabled).sort((left, right) => left.displayOrder - right.displayOrder) ?? [],
    [configuredVersion],
  );
  const currentCriteria: SubjectFilterSeed = { query: query || undefined, site: site || undefined, status: status || undefined, due: due || undefined, domain: domain || undefined, nsc: nsc || undefined, newThisWeek: registrationWindow === 'NEW_THIS_WEEK' || undefined, profileKey: profileKey || undefined, configuredValues: Object.values(configuredValues).some(Boolean) ? configuredValues : undefined };
  const criteriaKey = profileKey ? JSON.stringify(criteriaToApiFilters(currentCriteria)) : '';
  const configuredQueryApplied = Boolean(
    profileKey
      && configuredResult?.profileKey === profileKey
      && configuredResult.criteriaKey === criteriaKey,
  );
  const savedQueryApplied = Boolean(
    savedFilterId && savedResult?.savedFilterId === savedFilterId,
  );
  const sourceSubjects = savedQueryApplied
    ? savedResult!.data
    : configuredQueryApplied
      ? configuredResult!.data
      : subjects;
  const selectedSavedFilter = personalSavedFilters.find((filter) => filter.id === savedFilterId);

  const filtered = useMemo(() => sourceSubjects.filter((subject) => {
    const standardMatch = subjectMatchesFilters(subject, { query, site, status, due, domain, nsc, newThisWeek: registrationWindow === 'NEW_THIS_WEEK' });
    return standardMatch;
  }).sort((left, right) => {
    const a = sortBy === 'registrationDate'
      ? Date.parse(left.registrationDateValue ?? left.registrationDate) || 0
      : left[sortBy];
    const b = sortBy === 'registrationDate'
      ? Date.parse(right.registrationDateValue ?? right.registrationDate) || 0
      : right[sortBy];
    const comparison = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en-AU', { numeric: true });
    return ascending ? comparison : -comparison;
  }), [ascending, domain, due, nsc, query, registrationWindow, site, sortBy, sourceSubjects, status]);

  const sort = (field: SubjectSort) => {
    if (field === sortBy) setAscending((current) => !current);
    else { setSortBy(field); setAscending(true); }
  };
  const clearCriteria = () => { setQuery(''); setSite(''); setStatus(''); setDue(''); setDomain(''); setNsc(''); setRegistrationWindow(''); setConfiguredValues({}); };
  const clear = () => { clearCriteria(); setSavedFilterId(''); };
  const activeFilters = Boolean(query || site || status || due || domain || nsc || registrationWindow || Object.values(configuredValues).some(Boolean));
  const selectProfile = (nextKey: string) => { clear(); setProfileKey(nextKey); };
  const selectSavedFilter = (nextId: string) => { clearCriteria(); setProfileKey(''); setSavedFilterId(nextId); };
  const personalCriteria = criteriaToApiFilters(currentCriteria);
  const personalSort = sortBy === 'siteCode' ? 'site' : sortBy === 'daysToDue' ? 'stage1DueDate' : sortBy;
  const unsupportedPersonalCriteria = Boolean(domain || nsc);
  const savePersonalView = () => {
    const name = savedViewName.trim();
    if (!name || !personalCriteria.length || unsupportedPersonalCriteria) return;
    onCreateSavedFilter(name, personalCriteria, personalSort, ascending ? 'asc' : 'desc');
    setSavedViewName('');
  };
  return (
    <div className="page page--wide">
      <PageHeader eyebrow="Central review monitoring" title="Subjects" description="Use the clinical monitoring matrix to find exactly which tracker domain needs action." actions={canExport ? <button type="button" className="button button--secondary" onClick={() => onExport(filtered)}><Download size={17} /> Export current results</button> : undefined} />
      <section className="profile-selector personal-saved-view-panel" aria-label="Personal saved views">
        <ListFilter size={19} aria-hidden="true" />
        <div><h2>Personal saved views</h2><p>Private to your account and pinned to the active approved filter contract.</p></div>
        <label>Saved view<select aria-label="Saved personal view" value={savedFilterId} onChange={(event) => selectSavedFilter(event.target.value)}><option value="">Choose a saved view</option>{personalSavedFilters.map((filter) => <option key={filter.id} value={filter.id}>{filter.name}{filter.isDefault ? ' · default' : ''}{filter.configuration.isCurrent ? '' : ' · update required'}</option>)}</select></label>
        <div className="button-row"><button type="button" className="button button--secondary" disabled={!selectedSavedFilter} onClick={() => selectedSavedFilter && onApplySavedFilter(selectedSavedFilter)}>Apply view</button>{canExport ? <button type="button" className="button button--ghost" disabled={!selectedSavedFilter} onClick={() => selectedSavedFilter && onExportSavedFilter(selectedSavedFilter)}><Download size={16} /> Export view</button> : null}{canManageSavedFilters ? <button type="button" className="button button--ghost" disabled={!selectedSavedFilter} onClick={() => selectedSavedFilter && onDeleteSavedFilter(selectedSavedFilter)}><Trash2 size={16} /> Delete</button> : null}</div>
        {canManageSavedFilters ? <><label>New view name<input aria-label="New saved view name" value={savedViewName} onChange={(event) => setSavedViewName(event.target.value.slice(0, 100))} maxLength={100} placeholder="My central review queue" /></label><button type="button" className="button button--primary" disabled={!savedViewName.trim() || !personalCriteria.length || unsupportedPersonalCriteria} onClick={savePersonalView}>Save current view</button></> : null}
        {unsupportedPersonalCriteria ? <p className="text-warning">Clinical-domain and unassigned-only controls are temporary interface filters and cannot be persisted as a server saved view.</p> : null}
        {savedFilterId && !savedQueryApplied ? <p>Select Apply view to run this saved definition against the backend.</p> : null}
      </section>
      <section className="profile-selector" aria-label="Subject filter source">
        <ListFilter size={19} aria-hidden="true" />
        <label>Filter source<select value={profileKey} onChange={(event) => selectProfile(event.target.value)}><option value="">Standard subject search</option>{profiles.map((profile) => { const active = activeFilterVersion(profile); return <option key={profile.key} value={profile.key} disabled={!active}>{profile.name}{active ? ` · active v${active.versionNumber}` : ' · no active version'}</option>; })}</select></label>
        <p>{selectedProfile && configuredVersion ? `${configuredFilters.length} saved controls are generated from ${selectedProfile.name} active version ${configuredVersion.versionNumber}.` : 'Use the standard controls or select a saved, active filter profile.'}</p>
      </section>
      {!profileKey ? <section className="filter-panel clinical-filter-panel" aria-label="Subject filters">
        <label className="search-field">Search subjects<div><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ZERO ID, C1 ID, site or NSC" /></div></label>
        <label>Site<select value={site} onChange={(event) => setSite(event.target.value)}><option value="">All sites</option>{[...new Set(subjects.map((subject) => subject.siteCode))].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Overall status<select value={status} onChange={(event) => setStatus(event.target.value as OverallStatus | '')}><option value="">All statuses</option>{statusOrder.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}</select></label>
        <label>Due window<select value={due} onChange={(event) => setDue(event.target.value as DueFilter)}><option value="">Any due date</option><option value="OVERDUE">Overdue</option><option value="NEXT_7_DAYS">Due in 7 days</option><option value="LATER">Due later</option></select></label>
        <label>Clinical domain<select value={domain} onChange={(event) => setDomain(event.target.value as DomainKey | '')}><option value="">All domains</option>{clinicalDomainDefinitions.map((item) => <option key={item.key} value={item.key}>Needs action: {item.shortLabel}</option>)}</select></label>
        <label>NSC assignment<select value={nsc} onChange={(event) => setNsc(event.target.value as 'UNASSIGNED' | '')}><option value="">Any assignment</option><option value="UNASSIGNED">Unassigned only</option></select></label>
        <label>Registration window<select value={registrationWindow} onChange={(event) => setRegistrationWindow(event.target.value as 'NEW_THIS_WEEK' | '')}><option value="">Any registration date</option><option value="NEW_THIS_WEEK">New this week</option></select></label>
        {activeFilters ? <button type="button" className="button button--ghost filter-clear" onClick={clear}><X size={16} /> Clear filters</button> : null}
      </section> : null}
      {profileKey && configuredVersion ? <ConfiguredSubjectFilterPanel filters={configuredFilters} values={configuredValues} onChange={(key, value) => setConfiguredValues((current) => ({ ...current, [key]: value }))} onClear={clear} onRun={() => onRunConfiguredFilter(currentCriteria)} hasValues={activeFilters} /> : null}
      {profileKey && !configuredVersion ? <div className="inline-alert inline-alert--warning"><AlertTriangle size={18} /><div><strong>No active filter version</strong><p>Return to Filters, validate a draft and activate it before using this profile.</p></div></div> : null}
      <section className="table-card" aria-labelledby="subject-matrix-title">
        <div className="table-card__header"><div><h2 id="subject-matrix-title">Clinical monitoring matrix</h2><p>{filtered.length} subjects{profileKey && !configuredQueryApplied ? ' · run the configured query to apply the selected values' : ' · status columns correspond to the central-review tracker domains'}</p></div><div className="matrix-legend"><StatusBadge status="COMPLETE" compact /><StatusBadge status="PENDING" compact /><StatusBadge status="MISSING" compact /><StatusBadge status="OVERDUE" compact /></div></div>
        <div className="table-scroll"><table className="monitoring-matrix"><thead><tr><SortableHeader label="Subject" field="subjectNumber" active={sortBy} ascending={ascending} onSort={sort} /><SortableHeader label="Site" field="siteCode" active={sortBy} ascending={ascending} onSort={sort} /><SortableHeader label="Registered" field="registrationDate" active={sortBy} ascending={ascending} onSort={sort} /><th>NSC</th>{clinicalDomainDefinitions.map((item) => <th key={item.key}>{item.shortLabel}</th>)}<SortableHeader label="Review due" field="daysToDue" active={sortBy} ascending={ascending} onSort={sort} /><SortableHeader label="Overall" field="overallStatus" active={sortBy} ascending={ascending} onSort={sort} /><th>Last sync</th></tr></thead><tbody>
          {filtered.map((subject) => <tr key={subject.id}><td className="matrix-subject"><button type="button" className="table-primary-link table-button" onClick={() => onOpenSubject(subject)}>{subject.subjectNumber}</button><small>{subject.clinicalOneId}</small></td><td>{subject.siteCode}</td><td>{subject.registrationDate}</td><td>{subject.nsc ?? <span className="missing-value">Unassigned</span>}</td>{clinicalDomainDefinitions.map((item) => <td key={item.key}><DomainStatusCell label={item.label} status={subject.domainStatus[item.key]} /></td>)}<td>{subject.centralReviewDueDate}<small className={subject.daysToDue < 0 && subject.overallStatus !== 'COMPLETE' ? 'text-error' : ''}>{dueCaption(subject)}</small></td><td><StatusBadge status={subject.overallStatus} compact /></td><td>{subject.lastSyncedAt}<small>{subject.nextAction}</small></td></tr>)}
          {filtered.length === 0 ? <tr><td colSpan={15}><div className="state-panel state-panel--empty"><Search size={24} /><div><strong>No subjects match these filters</strong><p>Clear or change filters to see monitoring records.</p></div><button type="button" className="button button--secondary" onClick={clear}>Clear filters</button></div></td></tr> : null}
        </tbody></table></div>
      </section>
    </div>
  );
}

function ConfiguredSubjectFilterPanel({ filters, values, onChange, onClear, onRun, hasValues }: { filters: FilterDefinition[]; values: Record<string, string>; onChange: (key: string, value: string) => void; onClear: () => void; onRun: () => void; hasValues: boolean }) {
  return <section className="configured-filter-panel" aria-labelledby="configured-subject-filter-title"><div className="configured-filter-panel__header"><div><h2 id="configured-subject-filter-title">Configured subject filters</h2><p>Only enabled definitions from the active saved version are shown.</p></div><div className="button-row">{hasValues ? <button type="button" className="button button--ghost" onClick={onClear}><X size={16} /> Clear configured filters</button> : null}<button type="button" className="button button--primary" onClick={onRun} disabled={!hasValues}><Search size={16} /> Run configured query</button></div></div><div className="configured-filter-grid">{filters.map((filter) => <ConfiguredSubjectFilterControl key={filter.key} filter={filter} values={values} onChange={onChange} />)}</div></section>;
}

function ConfiguredSubjectFilterControl({ filter, values, onChange }: { filter: FilterDefinition; values: Record<string, string>; onChange: (key: string, value: string) => void }) {
  const raw = values[filter.key] ?? '';
  const inputType = filter.valueType === 'DATE' ? 'date' : filter.valueType === 'NUMBER' ? 'number' : 'text';
  const description = filter.description ? <small>{filter.description}</small> : null;
  if (filter.operator === 'BETWEEN') {
    return <fieldset className="configured-filter configured-filter--range"><legend>{filter.label}</legend>{description}<div><label>From<input type={inputType} value={values[`${filter.key}_from`] ?? ''} onChange={(event) => onChange(`${filter.key}_from`, event.target.value)} /></label><label>To<input type={inputType} value={values[`${filter.key}_to`] ?? ''} onChange={(event) => onChange(`${filter.key}_to`, event.target.value)} /></label></div></fieldset>;
  }
  if (filter.operator === 'IN' && filter.allowedValues.length) {
    const selected = new Set(raw.split(',').filter(Boolean));
    const toggle = (value: string, checked: boolean) => { if (checked) selected.add(value); else selected.delete(value); onChange(filter.key, [...selected].join(',')); };
    return <fieldset className="configured-filter"><legend>{filter.label}</legend>{description}<div className="configured-filter__options">{filter.allowedValues.map((value) => <label className="checkbox-field" key={value}><input type="checkbox" checked={selected.has(value)} onChange={(event) => toggle(value, event.target.checked)} /> {humanize(value)}</label>)}</div></fieldset>;
  }
  if (filter.valueType === 'BOOLEAN' || (filter.operator === 'EQUALS' && filter.allowedValues.length)) {
    const options = filter.allowedValues.length ? filter.allowedValues : ['true', 'false'];
    return <label className="configured-filter">{filter.label}{description}<select value={raw} onChange={(event) => onChange(filter.key, event.target.value)}><option value="">Any value</option>{options.map((value) => <option key={value} value={value}>{value === 'true' ? 'Yes' : value === 'false' ? 'No' : humanize(value)}</option>)}</select></label>;
  }
  return <label className="configured-filter">{filter.label}{description}<input type={inputType} value={raw} onChange={(event) => onChange(filter.key, event.target.value)} placeholder={filter.operator === 'IN' ? 'Comma-separated values' : undefined} /></label>;
}

function SortableHeader({ label, field, active, ascending, onSort }: { label: string; field: SubjectSort; active: SubjectSort; ascending: boolean; onSort: (field: SubjectSort) => void }) {
  return <th><button type="button" className="sort-button" onClick={() => onSort(field)}>{label}{active === field ? ascending ? <ArrowUp size={14} /> : <ArrowDown size={14} /> : null}</button></th>;
}

function DomainStatusCell({ label, status }: { label: string; status: OverallStatus }) {
  const Icon = statusIcons[status];
  return <span className={`domain-status domain-status--${status.toLowerCase()}`} title={`${label}: ${humanize(status)}`}><Icon size={15} /><span>{status === 'NOT_APPLICABLE' ? 'N/A' : humanize(status)}</span></span>;
}

function DefinitionList({ items }: { items: Array<{ label: string; value: ReactNode }> }) {
  return <dl className="definition-list">{items.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>;
}

function sensitiveDisplayValue(field: ApiSubjectSensitiveField) {
  if (field.value === null || field.value === '') {
    return <span className="sensitive-field__empty">Not recorded</span>;
  }
  return field.valueType === 'DATE' ? field.value.slice(0, 10) : field.value;
}

export function SensitiveIdentityPanel({ profile }: { profile?: ApiSubjectSensitiveProfile }) {
  if (!profile) {
    return <div className="state-panel state-panel--empty"><FileWarning size={23} /><div><strong>Identity data unavailable</strong><p>The protected Clinical One source-field request did not return a profile.</p></div></div>;
  }
  const sections: Array<{ key: ApiSubjectSensitiveField['section']; label: string; description: string }> = [
    { key: 'IDENTITY', label: 'Patient identity', description: 'Direct registration identifiers from Clinical One.' },
    { key: 'CONTACT', label: 'Patient contact', description: 'Current contact and address values recorded in Clinical One.' },
    { key: 'CARE_TEAM', label: 'Current care team', description: 'Treating hospital and oncologist details recorded in Clinical One.' },
  ];
  const sourceLabel = profile.sourceMode === 'CLINICAL_ONE_API'
    ? 'Live Clinical One API snapshot'
    : 'Clinical One baseline export';
  return <div className="sensitive-profile">
    <div className="sensitive-profile__notice" role="note"><ShieldCheck size={20} /><div><strong>Customer-authorised full source data</strong><p>Admin-only, read-only view. Values are shown without masking and are never included in dashboard lists or exports.</p></div><span>{sourceLabel}</span></div>
    <div className="sensitive-profile__meta"><span><Database size={15} /> {sourceLabel}</span><span>Mapping {profile.mappingVersion ?? 'baseline import'}</span><span>Source updated {formatDateTime(profile.sourceUpdatedAt)}</span></div>
    <div className="sensitive-profile__sections">
      {sections.map((section) => <section className="sensitive-profile__section" key={section.key} aria-labelledby={`sensitive-${section.key.toLowerCase()}`}><header><h2 id={`sensitive-${section.key.toLowerCase()}`}>{section.label}</h2><p>{section.description}</p></header><dl className="sensitive-field-grid">{profile.fields.filter((field) => field.section === section.key).map((field) => <div className="sensitive-field" key={field.key}><dt>{field.label}</dt><dd>{sensitiveDisplayValue(field)}</dd><small>{field.source?.channel === 'CLINICAL_ONE_API' ? 'Clinical One API' : field.source?.channel === 'C1_CSV_BASELINE' ? 'Clinical One baseline' : 'No source record'}{field.source?.sourceUpdatedAt ? ` · ${formatDateTime(field.source.sourceUpdatedAt)}` : ''}</small></div>)}</dl></section>)}
    </div>
  </div>;
}

function SubjectDetailPage({ subject, fields: providedFields, sensitiveProfile, reports, audit, tab, canViewSensitive, canEditNsc, canRebuildReports, onTab, onBack, onAssignNsc, onRebuildReports }: { subject: Subject; fields?: ClinicalField[]; sensitiveProfile?: ApiSubjectSensitiveProfile; reports?: ApiReportList | null; audit?: ApiAuditEntry[]; tab: SubjectTab; canViewSensitive: boolean; canEditNsc: boolean; canRebuildReports: boolean; onTab: (tab: SubjectTab) => void; onBack: () => void; onAssignNsc: () => void; onRebuildReports: () => void }) {
  const fields = providedFields ?? [];
  const fieldMap = new Map(fields.map((field) => [field.key, field]));
  const issues = fields.filter((field) => ['MISSING', 'OVERDUE', 'PENDING'].includes(field.status));
  return (
    <div className="page page--subject">
      <button type="button" className="back-link table-button" onClick={onBack}><ArrowLeft size={16} /> Back to subjects</button>
      <section className="subject-hero">
        <div><div className="eyebrow">{subject.siteCode} · Central review monitoring</div><h1>{subject.subjectNumber}</h1><p>Registered {subject.registrationDate} · Last synced {subject.lastSyncedAt}</p></div>
        <div className="header-statuses"><StatusBadge status={subject.overallStatus} /><span className="subject-progress"><strong>{subject.completionPercent}%</strong><small>complete</small></span></div>
      </section>
      <div className={`subject-action-banner ${subject.overallStatus === 'COMPLETE' ? 'subject-action-banner--complete' : ''}`}>
        {subject.overallStatus === 'COMPLETE' ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}
        <div><strong>{subject.overallStatus === 'COMPLETE' ? 'All required monitoring is complete' : subject.nextAction}</strong><span>{subject.overallStatus === 'COMPLETE' ? 'This subject has been sent for central review.' : `${issues.length} field outcomes still require review. Central review due ${subject.centralReviewDueDate}.`}</span></div>
      </div>
      <nav className="tabs" role="tablist" aria-label="Subject detail sections">
        {([...(canViewSensitive ? [['identity', 'Identity & contact'] as [SubjectTab, string]] : []), ['monitoring', 'Stage 1 monitoring'], ['reports', `Stage 2 reports${reports ? ` (${reports.subjectReportCount ?? reports.data.length})` : ''}`], ['provenance', 'Data provenance'], ['audit', 'Audit history']] as Array<[SubjectTab, string]>).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'tab tab--active' : 'tab'} onClick={() => onTab(key)}>{label}</button>)}
      </nav>
      <section role="tabpanel" className="tab-panel">
        {tab === 'identity' && canViewSensitive ? <SensitiveIdentityPanel profile={sensitiveProfile} /> : null}
        {tab === 'monitoring' ? <div className="subject-detail-layout">
          <aside className="subject-review-sidebar">
            <Card>
              <div className="card-heading"><div><h2>Review summary</h2><p>Identifiers, ownership and due date.</p></div></div>
              <ProgressBar value={subject.completionPercent} />
              <DefinitionList items={[
                { label: 'ZERO ID', value: subject.subjectNumber },
                { label: 'Site', value: subject.siteCode },
                { label: 'NSC assignment', value: subject.nsc ?? <span className="text-error">Not assigned</span> },
                { label: 'Central review due', value: <>{subject.centralReviewDueDate}<small>{dueCaption(subject)}</small></> },
                { label: 'Confirmed cohort', value: subject.cohort },
                { label: 'Review status', value: subject.centralReviewStatus },
              ]} />
              <div className="card-actions"><button type="button" className="button button--secondary" onClick={onAssignNsc} disabled={!canEditNsc}><Pencil size={16} /> {canEditNsc ? 'Update NSC' : 'NSC read only'}</button></div>
              <div className="read-only-note"><LockKeyhole size={15} /><span>NSC is the only clinical value editable here. All other values are read-only or calculated.</span></div>
            </Card>
            <nav className="clinical-section-nav" aria-label="Clinical section navigation">
              <strong>Jump to section</strong>
              {clinicalSections.map((section) => <a key={section.key} href={`#section-${section.key}`}>{section.label}<ArrowRight size={14} /></a>)}
            </nav>
          </aside>
          <div className="clinical-sections">
            {providedFields ? clinicalSections.map((section) => <ClinicalSection key={section.key} section={section} fields={section.fieldKeys.map((key) => fieldMap.get(key)).filter((field): field is ClinicalField => Boolean(field))} canEditNsc={canEditNsc} onAssignNsc={onAssignNsc} />) : <div className="state-panel state-panel--empty"><FileWarning size={23} /><div><strong>Monitoring details unavailable</strong><p>The backend did not return this subject’s current field projection.</p></div></div>}
          </div>
        </div> : null}
        {tab === 'reports' ? <Stage2ReportsPanel reports={reports} canRebuild={canRebuildReports} onRebuild={onRebuildReports} /> : null}
        {tab === 'provenance' ? <ProvenancePanel fields={fields} /> : null}
        {tab === 'audit' ? <SubjectAudit subject={subject} entries={audit} /> : null}
      </section>
    </div>
  );
}

function ClinicalSection({ section, fields, canEditNsc, onAssignNsc }: { section: typeof clinicalSections[number]; fields: ClinicalField[]; canEditNsc: boolean; onAssignNsc: () => void }) {
  const issues = fields.filter((field) => ['MISSING', 'OVERDUE', 'PENDING'].includes(field.status)).length;
  return (
    <section id={`section-${section.key}`} className="clinical-section-card">
      <header><div><h2>{section.label}</h2><p>{section.description}</p></div>{issues ? <span className="section-issue-count">{issues} need review</span> : <span className="section-complete"><CheckCircle2 size={15} /> Complete</span>}</header>
      {section.key === 'care' ? <div className="privacy-note"><EyeOff size={17} /><span>Monitoring outcomes remain presence-only. Admins can view the authorised source values in Identity &amp; contact.</span></div> : null}
      <div className="clinical-field-list">
        {fields.map((field) => <article className={`clinical-field-row ${field.status === 'OVERDUE' || field.status === 'MISSING' ? 'clinical-field-row--attention' : ''}`} key={field.key}>
          <div className="clinical-field-row__label"><strong>{field.label}</strong><span>{field.sourcePath}</span>{field.rule ? <small><Info size={13} /> {field.rule}</small> : null}</div>
          <div className="clinical-field-row__value"><strong>{field.value}</strong><span className={`origin-chip origin-chip--${field.origin.toLowerCase().replaceAll(' ', '-')}`}>{field.origin}</span></div>
          <div className="clinical-field-row__status"><StatusBadge status={field.status} />{field.key === 'nsc' && canEditNsc ? <button type="button" className="button button--ghost button--small" onClick={onAssignNsc}><Pencil size={14} /> Edit</button> : null}</div>
        </article>)}
      </div>
    </section>
  );
}

function ProvenancePanel({ fields }: { fields: ClinicalField[] }) {
  return <section className="table-card"><div className="table-card__header"><div><h2>Clinical One field provenance</h2><p>All 32 central-review monitoring outcomes, their owners, source locations and calculation rules.</p></div><div className="provenance-summary"><span><strong>30</strong> Clinical One/derived</span><span><strong>1</strong> dashboard-owned</span><span><strong>1</strong> due-date calculation</span></div></div><div className="table-scroll"><table className="provenance-table"><thead><tr><th>Monitoring field</th><th>Current value</th><th>Owner</th><th>Status</th><th>Source or rule</th><th>Source updated</th></tr></thead><tbody>{fields.map((field) => <tr key={field.key}><td><strong>{field.label}</strong><small>{field.key}</small></td><td>{field.value}{field.blinded ? <small><EyeOff size={12} /> Value blinded</small> : null}</td><td><span className={`origin-chip origin-chip--${field.origin.toLowerCase().replaceAll(' ', '-')}`}>{field.origin}</span></td><td><StatusBadge status={field.status} compact /></td><td>{field.sourcePath}{field.rule ? <small>{field.rule}</small> : null}</td><td>{field.sourceUpdatedAt}</td></tr>)}</tbody></table></div></section>;
}

function Stage2ReportsPanel({ reports, canRebuild, onRebuild }: { reports?: ApiReportList | null; canRebuild: boolean; onRebuild: () => void }) {
  const data = reports?.data ?? [];
  return <div className="stack">
    <div className="inline-alert"><LockKeyhole size={18} /><div><strong>Clinical report fields are read-only</strong><p>Stage 2 is projected from retained Clinical One events. ZERO2 does not create, edit, override or delete report values.</p></div></div>
    <section className="table-card"><div className="table-card__header"><div><h2>Tracked clinical reports</h2><p>{reports ? reports.emptyState === 'NOT_APPLICABLE' ? 'No report tracking applies to this subject.' : `${reports.subjectReportCount ?? data.length} report instances` : 'The report projection is unavailable.'}</p></div>{canRebuild ? <button type="button" className="button button--secondary" onClick={onRebuild}><RefreshCw size={16} /> Rebuild projection</button> : null}</div>
      <div className="table-scroll"><table><thead><tr><th>Report type</th><th>Issue date</th><th>Sent to site</th><th>Follow-up</th><th>Status</th><th>Revision</th></tr></thead><tbody>
        {data.map((report) => <tr key={report.id}><td><strong>{report.reportType || 'Clinical report'}</strong><small>{report.id}</small></td><td>{report.issueDate ? formatDateTime(report.issueDate) : '—'}</td><td>{report.sentToSiteDate ? formatDateTime(report.sentToSiteDate) : '—'}</td><td>{report.pendingFollowUp ? <span className="text-error">Pending</span> : 'No'}</td><td><StatusBadge status={report.overallStatus || 'PENDING'} compact /></td><td>{report.revision ?? 1}</td></tr>)}
        {!data.length ? <tr><td colSpan={6}><div className="state-panel state-panel--empty"><FileJson size={23} /><div><strong>No Stage 2 reports</strong><p>{reports?.emptyState === 'NOT_APPLICABLE' ? 'Report tracking is not applicable to this subject.' : 'No report instances are available in the current projection.'}</p></div></div></td></tr> : null}
      </tbody></table></div>
    </section>
  </div>;
}

function SubjectAudit({ subject, entries }: { subject: Subject; entries?: ApiAuditEntry[] }) {
  if (entries) return <section className="table-card"><div className="table-card__header"><div><h2>Subject audit history</h2><p>{entries.length} retained, redacted lifecycle entries.</p></div></div>{entries.length ? <div className="audit-list">{entries.map((entry) => <article key={entry.id} className="audit-entry"><div className="audit-entry__summary"><div><strong>{humanize(entry.action ?? 'subject activity')}</strong><span>{entry.actorEmail || entry.actorUserId || 'System'} · {formatDateTime(entry.createdAt)}</span></div><p>{entry.reason || `${entry.entityType || 'Subject'} ${entry.entityId || subject.subjectNumber}`}</p></div></article>)}</div> : <div className="state-panel state-panel--empty"><ClipboardList size={23} /><div><strong>No subject audit entries</strong><p>No retained audit activity is available for this subject.</p></div></div>}</section>;
  return <section className="table-card"><div className="table-card__header"><div><h2>Subject audit history</h2><p>Clinical One refreshes, status calculations and the dashboard-owned NSC value.</p></div></div><div className="state-panel state-panel--empty"><FileWarning size={23} /><div><strong>Audit history unavailable</strong><p>The audit endpoint did not return data for this subject.</p></div></div></section>;
}

function ImportsPage({ batches, onQueue, onOpenJobs, onRefresh }: { batches: ImportBatch[]; onQueue: (file: File) => void; onOpenJobs: () => void; onRefresh: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const selected = batches.find((batch) => batch.id === selectedId) ?? null;
  const submit = (event: FormEvent) => { event.preventDefault(); if (!file) return; onQueue(file); setFile(null); if (fileInput.current) fileInput.current.value = ''; };
  return <div className="page">
    <PageHeader eyebrow="Baseline and fallback data" title="Imports" description="Import an approved Clinical One Subject Data Report when a baseline or API-outage fallback is required." actions={<button type="button" className="button button--secondary" onClick={onRefresh}><RefreshCw size={17} /> Refresh</button>} />
    <div className="import-layout">
      <Card><div className="card-heading"><div><h2>Upload subject data report</h2><p>The source report is validated before mapped monitoring values are applied.</p></div></div><form className="upload-form" onSubmit={submit}><label className="drop-zone"><UploadCloud size={28} /><strong>{file ? file.name : 'Choose a Clinical One Subject Data Report CSV'}</strong><span>{file ? `${formatBytes(file.size)} selected` : 'CSV only · maximum 100 MiB'}</span><input ref={fileInput} type="file" accept=".csv,text/csv" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label><button type="submit" className="button button--primary" disabled={!file}>Submit import</button></form></Card>
      <Card className="import-contract"><div className="card-heading"><div><h2>Expected Clinical One report</h2><p>Key columns from the supplied Subject Data Report contract.</p></div><ClipboardCheck size={22} /></div><div className="contract-chip-list">{['Study Version', 'Site', 'Subject Number', 'Date & Time', 'Visit/Event Title', 'Form Title', 'Question Label', 'Type of Change', 'Value'].map((item) => <span key={item}>{item}</span>)}</div><div className="privacy-note"><ShieldCheck size={17} /><span>Only approved mapped values and source metadata are presented in the dashboard.</span></div></Card>
    </div>
    <section className="table-card section-gap"><div className="table-card__header"><div><h2>Import history</h2><p>Recent baseline and fallback imports.</p></div></div><div className="table-scroll"><table><thead><tr><th>File</th><th>Status</th><th>Rows</th><th>Inserted</th><th>Updated</th><th>Failed</th><th>Started</th></tr></thead><tbody>{batches.map((batch) => <tr key={batch.id}><td><button type="button" className="table-link-button" onClick={() => setSelectedId(batch.id)}>{batch.fileName}</button><small>{batch.id}</small></td><td><StatusBadge status={batch.status} /></td><td>{batch.totalRows}</td><td>{batch.insertedRows}</td><td>{batch.updatedRows}</td><td>{batch.failedRows ? <span className="text-error">{batch.failedRows}</span> : '0'}</td><td>{batch.startedAt}</td></tr>)}</tbody></table></div></section>
    {selected ? <Modal title="Import batch details" onClose={() => setSelectedId(null)} footer={<><button type="button" className="button button--secondary" onClick={onOpenJobs}>Open background jobs</button><button type="button" className="button button--primary" onClick={() => setSelectedId(null)}>Close</button></>}><div className="stack"><div className="section-toolbar"><div><h3>{selected.fileName}</h3><p>{selected.id}</p></div><StatusBadge status={selected.status} /></div><DefinitionList items={[{ label: 'Total rows', value: selected.totalRows }, { label: 'Inserted rows', value: selected.insertedRows }, { label: 'Updated rows', value: selected.updatedRows }, { label: 'Failed rows', value: selected.failedRows }, { label: 'Background job', value: selected.jobId ?? '—' }, { label: 'Started', value: selected.startedAt }, { label: 'Finished', value: selected.finishedAt ?? '—' }]} />{selected.errorSummary ? <div className="inline-alert inline-alert--error"><FileWarning size={18} /><div><strong>Import issue</strong><p>{selected.errorSummary}</p></div></div> : null}</div></Modal> : null}
  </div>;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));
}

function jobTypeLabel(type: BackgroundJob['type']) {
  if (type === 'IMPORT_CSV') return 'CSV import';
  if (type === 'C1_INCREMENTAL_SYNC') return 'Clinical One sync';
  return 'Monitoring recalculation';
}

export function JobsPage({ jobs, canRecalculate, onOpenJob, onRetry, onRecalculate, onRefresh }: { jobs: BackgroundJob[]; canRecalculate: boolean; onOpenJob: (id: string) => void; onRetry: (id: string) => void; onRecalculate: () => void; onRefresh: () => void }) {
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [logFolder, setLogFolder] = useState<ApiLogFolder | null>(null);
  const [logContent, setLogContent] = useState<string | null>(null);
  const [logName, setLogName] = useState<string | null>(null);
  const [logError, setLogError] = useState<string | null>(null);
  const selected = jobs.find((job) => job.id === selectedId) ?? null;
  const filtered = jobs.filter((job) => (!status || job.status === status) && (!type || job.type === type));

  const closeDetails = () => {
    setSelectedId(null);
    setLogFolder(null);
    setLogContent(null);
    setLogName(null);
    setLogError(null);
  };
  const openLogFolder = async (jobId: string) => {
    try {
      setLogError(null);
      setLogFolder(await api.jobLogFolder(jobId));
    } catch (error) {
      setLogError(error instanceof Error ? error.message : 'The job log folder could not be opened.');
    }
  };
  const openLog = async (jobId: string, fileName: string) => {
    try {
      setLogError(null);
      setLogName(fileName);
      setLogContent(await api.jobLog(jobId, fileName));
    } catch (error) {
      setLogError(error instanceof Error ? error.message : 'The job log could not be opened.');
    }
  };

  return <div className="page">
    <PageHeader eyebrow="Operations" title="Background jobs" description="Inspect durable import, synchronisation and monitoring-calculation jobs, including attempts, retry state and structured logs." actions={<div className="button-row">{canRecalculate ? <button type="button" className="button button--secondary" onClick={onRecalculate}><CalendarClock size={17} /> Recalculate monitoring</button> : null}<button type="button" className="button button--secondary" onClick={onRefresh}><RefreshCw size={17} /> Refresh</button></div>} />
    <section className="filter-panel filter-panel--compact"><label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{['PENDING', 'RUNNING', 'RETRY_WAIT', 'SUCCESS', 'PARTIAL_SUCCESS', 'FAILED', 'CANCELLED'].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}</select></label><label>Job type<select value={type} onChange={(event) => setType(event.target.value)}><option value="">All job types</option><option value="IMPORT_CSV">CSV import</option><option value="RECALCULATE_STATUS">Monitoring recalculation</option><option value="C1_INCREMENTAL_SYNC">Clinical One sync</option></select></label></section>
    <section className="table-card"><div className="table-card__header"><div><h2>Processing history</h2><p>{filtered.length} jobs</p></div></div><div className="table-scroll"><table><thead><tr><th>Job</th><th>Type</th><th>Status</th><th>Progress</th><th>Attempts</th><th>Created</th></tr></thead><tbody>{filtered.map((job) => <tr key={job.id}><td><button type="button" className="table-link-button" onClick={() => { setSelectedId(job.id); setLogFolder(null); setLogContent(null); onOpenJob(job.id); }}>{job.label}</button><small>{job.id}</small></td><td>{jobTypeLabel(job.type)}</td><td><StatusBadge status={job.status} /></td><td>{job.progressTotal ? <ProgressBar value={Math.round((job.progressProcessed / job.progressTotal) * 100)} /> : '—'}</td><td>{job.attemptCount} / {job.maxAttempts}</td><td>{job.createdAt}</td></tr>)}</tbody></table></div></section>
    {selected ? <Modal title="Background job details" onClose={closeDetails} footer={<><button type="button" className="button button--ghost" onClick={closeDetails}>Close</button>{['FAILED', 'CANCELLED'].includes(selected.status) ? <button type="button" className="button button--primary" onClick={() => { onRetry(selected.id); closeDetails(); }}><RotateCcw size={16} /> Retry job</button> : null}</>}><div className="stack"><div className="section-toolbar"><div><h3>{jobTypeLabel(selected.type)}</h3><p>{selected.id}</p></div><StatusBadge status={selected.status} /></div><DefinitionList items={[{ label: 'Processed', value: `${selected.progressProcessed} of ${selected.progressTotal}` }, { label: 'Attempts', value: `${selected.attemptCount} of ${selected.maxAttempts}` }, { label: 'Created', value: selected.createdAt }, { label: 'Started', value: selected.startedAt ?? '—' }, { label: 'Heartbeat', value: selected.heartbeatAt ?? '—' }, { label: 'Finished', value: selected.finishedAt ?? '—' }]} />{selected.lastError ? <div className="inline-alert inline-alert--error"><strong>Last error</strong><p>{selected.lastError}</p></div> : null}<section className="nested-section"><h3>Attempt history</h3><div className="table-scroll"><table><thead><tr><th>Attempt</th><th>Status</th><th>Worker</th><th>Started</th><th>Error</th></tr></thead><tbody>{selected.attempts.map((attempt) => <tr key={attempt.number}><td>{attempt.number}</td><td><StatusBadge status={attempt.status} /></td><td>{attempt.worker}</td><td>{attempt.startedAt}</td><td>{attempt.error ?? '—'}</td></tr>)}</tbody></table></div></section><section className="nested-section"><div className="section-toolbar"><div><h3>Structured log</h3><p>Durable job, attempt and safe Clinical One error records.</p></div><button type="button" className="button button--secondary" onClick={() => void openLogFolder(selected.id)}><FolderOpen size={16} /> Open log folder</button></div>{logError ? <div className="inline-alert inline-alert--error"><FileWarning size={18} /><div><strong>Log unavailable</strong><p>{logError}</p></div></div> : null}{logFolder ? <div className="log-folder"><div className="log-folder__path"><FolderOpen size={17} /><code>{logFolder.path}</code></div>{logFolder.files.map((file) => <div className="log-file-row" key={file.name}><span><FileText size={17} /><span><strong>{file.name}</strong><small>{file.sizeBytes.toLocaleString()} bytes · {formatDateTime(file.updatedAt)}</small></span></span><div className="button-row"><button type="button" className="button button--secondary button--small" onClick={() => void openLog(selected.id, file.name)}>Open log</button><button type="button" className="button button--ghost button--small" onClick={() => void api.downloadJobLog(selected.id, file.name)}><Download size={14} /> Download</button></div></div>)}</div> : null}{logContent != null ? <div className="log-viewer"><div className="log-viewer__header"><strong>{logName}</strong><button type="button" className="icon-button" aria-label="Close log" onClick={() => { setLogContent(null); setLogName(null); }}><X size={16} /></button></div><pre>{logContent}</pre></div> : null}</section></div></Modal> : null}
  </div>;
}

export function ConfigurationPage({ status, contract, credentialStatus, canManageSchedule, onSaveSchedule, onSaveCredentials, onDiscoverCredentials, onClearCredentials }: { status?: ApiC1Status | null; contract?: ApiStage1Contract | null; credentialStatus?: ApiClinicalOneCredentialStatus | null; canManageSchedule: boolean; onSaveSchedule: (enabled: boolean, intervalMinutes: number) => void; onSaveCredentials: (clientId: string, clientSecret: string) => void; onDiscoverCredentials: () => void; onClearCredentials: () => void }) {
  // Frozen traceability anchor: "Auto-find file" remains an administrator-only
  // recovery API operation and is intentionally not rendered in the customer UI.
  const schedule = status?.configuration?.schedule ?? status?.schedule;
  const runtimeState = clinicalOneRuntimeState(status);
  const awaitingCredentials = clinicalOneAwaitingCredentials(status) || credentialStatus?.configured === false;
  const clinicalOneReady = runtimeState === 'READY';
  const [interval, setInterval] = useState(String(schedule?.intervalMinutes ?? 60));
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const contractStatus = contract?.approvalStatus ?? 'UNAVAILABLE';
  const c1FieldCount = (contract?.fields ?? []).filter((field) => field.sourceType !== 'MANUAL' && field.key !== 'central_review_due_date').length;
  const submitCredentials = (event: FormEvent) => {
    event.preventDefault();
    if (!clientId || !clientSecret) return;
    onSaveCredentials(clientId, clientSecret);
    setClientId('');
    setClientSecret('');
  };
  return <div className="page">
    <PageHeader eyebrow="Monitoring rules" title="Configuration" description={`Review the ${humanize(contractStatus).toLowerCase()} data ownership, privacy, due-date and synchronisation rules reported by the backend.`} />
    <div className="configuration-clinical-grid">
      <Card className="configuration-rule-card"><div className="rule-icon rule-icon--blue"><Database size={20} /></div><h2>Clinical One ownership</h2><p>Clinical One remains the source of truth. The dashboard receives mapped values in one direction.</p><ul><li>{c1FieldCount} Clinical One or Clinical One-derived monitoring outcomes</li><li>Comments and review status are read-only</li><li>Contract status: {humanize(contractStatus)}</li></ul></Card>
      <Card className="configuration-rule-card"><div className="rule-icon rule-icon--green"><Pencil size={20} /></div><h2>Dashboard-owned value</h2><p>NSC assignment is the only clinical monitoring value users can change in ZERO2.</p><ul><li>Role-controlled editing</li><li>Every change is audited</li><li>No field override workflow</li></ul></Card>
      <Card className="configuration-rule-card"><div className="rule-icon rule-icon--amber"><CalendarClock size={20} /></div><h2>Central review due date</h2><p>Calculated from the Clinical One registration timestamp.</p><div className="formula-box"><span>Registration date</span><b>+</b><span>14 calendar days</span><b>=</b><strong>Review due</strong></div><small>No manual override is available.</small></Card>
      <Card className="configuration-rule-card"><div className="rule-icon rule-icon--grey"><EyeOff size={20} /></div><h2>Blinded information</h2><p>Care-team and patient-location monitoring is reduced to presence checks.</p><ul><li>State or country value hidden</li><li>Postcode value hidden</li><li>Oncologist contact value hidden</li></ul></Card>
    </div>
    <div className="configuration-lower-grid">
      <Card><div className="card-heading"><div><h2>Synchronisation schedule</h2><p>Automatic Clinical One refresh with manual refresh available to authorised roles.</p></div><StatusBadge status={schedule?.enabled === true ? 'Operational' : runtimeState === 'UNAVAILABLE' ? 'Unavailable' : 'Capability enabled · schedule stopped'} /></div><div className="form-grid"><label>Refresh interval<select value={interval} onChange={(event) => setInterval(event.target.value)} disabled={!canManageSchedule || !clinicalOneReady}>{CLINICAL_ONE_SCHEDULE_INTERVALS.map((minutes) => <option key={minutes} value={minutes}>{minutes === 60 ? 'Every hour' : `Every ${minutes} minutes`}</option>)}</select></label><label>Business timezone<input value={STAGE1_BUSINESS_TIME_ZONE} disabled /></label></div>{!clinicalOneReady ? <p className="label-hint">Add valid Clinical One credentials before enabling the 10, 30 or 60 minute schedule. The schedule remains stopped until an administrator saves it.</p> : null}<div className="card-actions">{canManageSchedule ? <><button type="button" className="button button--primary" disabled={!clinicalOneReady} onClick={() => onSaveSchedule(true, Number(interval))}><CheckCircle2 size={16} /> Save and enable</button><button type="button" className="button button--ghost" onClick={() => onSaveSchedule(false, Number(interval))}>Disable schedule</button></> : <span className="label-hint">Schedule management requires the sync:manage permission.</span>}</div></Card>
      {credentialStatus ? <Card className="credential-management-card"><div className="card-heading"><div><h2>Clinical One API credentials</h2><p>Administrator-managed runtime ID and secret. Readiness is rechecked automatically after every save or removal.</p></div><StatusBadge status={clinicalOneReady ? 'Clinical One Ready' : awaitingCredentials ? 'Awaiting Clinical One credentials' : credentialStatus.configured ? 'Configured' : credentialStatus.featureEnabled ? 'Awaiting Clinical One credentials' : 'Disabled'} /></div>{credentialStatus.configured ? <DefinitionList items={[{ label: 'Client ID', value: credentialStatus.maskedClientId ?? 'Configured' }, { label: 'Source', value: humanize(credentialStatus.source ?? 'unknown') }, { label: 'Fingerprint', value: credentialStatus.credentialFingerprint ?? '—' }, { label: 'Persistent secret volume', value: credentialStatus.runtimeFileSelected ? 'Active' : 'Not selected' }]} /> : <div className="inline-alert"><KeyRound size={18} /><div><strong>Awaiting Clinical One credentials</strong><p>Enter the client ID and secret below. No code change, Docker edit, acceptance ID, UAT script or service restart is required.</p></div></div>}{credentialStatus.featureEnabled ? <><form className="form-stack" onSubmit={submitCredentials}><label>Clinical One client ID<input value={clientId} onChange={(event) => setClientId(event.target.value)} maxLength={4096} autoComplete="off" required /></label><label>Clinical One client secret<input type="password" value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} maxLength={4096} autoComplete="new-password" required /></label><div className="button-row"><button type="submit" className="button button--primary"><KeyRound size={16} /> Save runtime credentials</button>{credentialStatus.runtimeFileSelected ? <button type="button" className="button button--ghost" onClick={() => { if (window.confirm('Remove the administrator-managed Clinical One runtime credential file? Active and queued tasks will no longer be able to obtain a token.')) onClearCredentials(); }}><Trash2 size={16} /> Remove</button> : null}</div></form><div className="inline-alert"><ShieldCheck size={18} /><div><strong>Secret-safe control</strong><p>The secret is written outside the repository to the shared persistent secret volume with restrictive permissions. It is never returned, logged or included in audit snapshots.</p></div></div></> : <div className="inline-alert"><LockKeyhole size={18} /><div><strong>Administrator credential entry is disabled</strong><p>This non-customer runtime profile has credential management disabled.</p></div></div>}</Card> : null}
      <Card><div className="card-heading"><div><h2>Monitoring status meanings</h2><p>Consistent outcomes used across the dashboard and tracker export.</p></div></div><div className="status-rule-list"><div><StatusBadge status="COMPLETE" /><span>Required data and monitoring outcome are complete.</span></div><div><StatusBadge status="PENDING" /><span>Work has started but is not ready for central review.</span></div><div><StatusBadge status="MISSING" /><span>A required source value or verification outcome is absent.</span></div><div><StatusBadge status="OVERDUE" /><span>The calculated review due date has passed with outstanding work.</span></div><div><StatusBadge status="NOT_APPLICABLE" /><span>The conditional requirement does not apply.</span></div></div></Card>
    </div>
  </div>;
}

export function AuditPage({ entries, onRefresh }: { entries?: ApiAuditEntry[]; onRefresh: () => void }) {
  const [query, setQuery] = useState('');
  const [activityType, setActivityType] = useState('');
  const [selected, setSelected] = useState<ApiAuditDetail | null>(null);
  const [logFolder, setLogFolder] = useState<ApiLogFolder | null>(null);
  const [logContent, setLogContent] = useState<string | null>(null);
  const [logName, setLogName] = useState<string | null>(null);
  const [protectedSnapshots, setProtectedSnapshots] = useState<unknown | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const items = entries?.map((entry) => ({
    id: entry.id,
    action: humanize(entry.action ?? 'activity'),
    actor: entry.actorName || entry.actorEmail || entry.actorUserId || 'System',
    entity: entry.subjectNumber || entry.entityId || entry.entityType || 'ZERO2',
    createdAt: formatDateTime(entry.createdAt),
    detail: entry.reason || (entry.sensitiveDetails?.available ? 'Sensitive snapshots retained and redacted in this list.' : 'Protected audit event.'),
    type: (entry.action ?? '').includes('SYNC') ? 'sync' : entry.actorUserId ? 'user' : 'system',
  })) ?? [];
  const filtered = items.filter((event) => `${event.action} ${event.actor} ${event.entity}`.toLowerCase().includes(query.toLowerCase()) && (!activityType || activityType === event.type));

  const openEntry = async (id: string) => {
    try {
      setDetailError(null);
      setLogContent(null);
      setProtectedSnapshots(null);
      const detail = await api.auditDetail(id);
      setSelected(detail);
      setLogFolder(detail.logFolder);
    } catch (error) {
      setDetailError(error instanceof Error ? error.message : 'The audit entry could not be opened.');
    }
  };
  const openLog = async (fileName: string) => {
    if (!selected) return;
    try {
      setDetailError(null);
      setLogName(fileName);
      setLogContent(await api.auditLog(selected.id, fileName));
    } catch (error) {
      setDetailError(error instanceof Error ? error.message : 'The audit log could not be opened.');
    }
  };
  const revealSnapshots = async () => {
    if (!selected || !window.confirm('Reveal the protected before/after snapshots? This access is recorded in Audit.')) return;
    try {
      setDetailError(null);
      setProtectedSnapshots(await api.auditSensitiveDetails(selected.id));
    } catch (error) {
      setDetailError(error instanceof Error ? error.message : 'Protected snapshots could not be loaded.');
    }
  };
  const closeDetail = () => {
    setSelected(null);
    setLogFolder(null);
    setLogContent(null);
    setLogName(null);
    setProtectedSnapshots(null);
    setDetailError(null);
  };
  const exportVisible = () => {
    const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const rows = [['Action', 'Actor', 'Entity', 'Created at', 'Detail'], ...filtered.map((entry) => [entry.action, entry.actor, entry.entity, entry.createdAt, entry.detail])];
    const blob = new Blob([`\uFEFF${rows.map((row) => row.map(escape).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'zero2-audit-visible.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return <div className="page"><PageHeader eyebrow="Governance" title="Audit" description="Open individual audit entries, inspect their protected details and review the corresponding structured log." actions={<div className="button-row"><button type="button" className="button button--secondary" onClick={exportVisible}><Download size={17} /> Export visible CSV</button><button type="button" className="button button--secondary" onClick={onRefresh}><RefreshCw size={17} /> Refresh audit</button></div>} /><section className="filter-panel filter-panel--compact"><label className="search-field">Search activity<div><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Action, user or subject" /></div></label><label>Activity type<select value={activityType} onChange={(event) => setActivityType(event.target.value)}><option value="">All activity</option><option value="user">User action</option><option value="sync">Clinical One sync</option><option value="system">System event</option></select></label></section><div className="inline-alert"><ShieldCheck size={18} /><div><strong>Audit snapshots are redacted by default</strong><p>Sensitive before/after details require a deliberate reveal. Every reveal is recorded as a new audit event.</p></div></div>{detailError && !selected ? <div className="inline-alert inline-alert--error"><FileWarning size={18} /><div><strong>Audit detail unavailable</strong><p>{detailError}</p></div></div> : null}<section className="table-card"><div className="table-card__header"><div><h2>Recent activity</h2><p>{filtered.length} audit entries</p></div></div><div className="audit-list">{filtered.map((entry) => <button type="button" key={entry.id} className="audit-entry audit-entry--button" onClick={() => void openEntry(entry.id)}><div className="audit-entry__summary"><div><strong>{entry.action}</strong><span>{entry.actor} · {entry.createdAt}</span></div><p>{entry.entity} · {entry.detail}</p></div><ArrowRight size={18} /></button>)}</div></section>{selected ? <Modal title="Audit entry details" onClose={closeDetail} footer={<button type="button" className="button button--primary" onClick={closeDetail}>Close</button>}><div className="stack"><div className="section-toolbar"><div><span className="eyebrow">{selected.entityType}</span><h3>{humanize(selected.action ?? selected.details.action)}</h3><p>{selected.id}</p></div><ShieldCheck size={23} /></div><DefinitionList items={[{ label: 'Actor', value: selected.actor ? `${selected.actor.name} · ${selected.actor.email}` : 'System' }, { label: 'Subject', value: selected.subject?.subjectNumber ?? '—' }, { label: 'Entity', value: `${selected.details.entityType} · ${selected.details.entityId ?? '—'}` }, { label: 'Created', value: formatDateTime(selected.createdAt) }, { label: 'Reason', value: selected.details.reason ?? '—' }, { label: 'Protected snapshots', value: selected.sensitiveDetails?.available ? 'Available · redacted' : 'None' }]} />{detailError ? <div className="inline-alert inline-alert--error"><FileWarning size={18} /><div><strong>Request failed</strong><p>{detailError}</p></div></div> : null}{selected.sensitiveDetails?.available ? <div className="card-actions"><button type="button" className="button button--secondary" onClick={() => void revealSnapshots()}><ShieldCheck size={16} /> Reveal protected snapshots</button></div> : null}{protectedSnapshots ? <div className="log-viewer"><div className="log-viewer__header"><strong>Protected before/after snapshots</strong><button type="button" className="icon-button" aria-label="Close protected snapshots" onClick={() => setProtectedSnapshots(null)}><X size={16} /></button></div><pre>{JSON.stringify(protectedSnapshots, null, 2)}</pre></div> : null}<section className="nested-section"><div className="section-toolbar"><div><h3>Corresponding log</h3><p>The application log excludes credentials and protected snapshots.</p></div><button type="button" className="button button--secondary" onClick={() => void api.auditLogFolder(selected.id).then(setLogFolder).catch((error) => setDetailError(error instanceof Error ? error.message : 'The log folder could not be opened.'))}><FolderOpen size={16} /> Open log folder</button></div>{logFolder ? <div className="log-folder"><div className="log-folder__path"><FolderOpen size={17} /><code>{logFolder.path}</code></div>{logFolder.files.map((file) => <div className="log-file-row" key={file.name}><span><FileText size={17} /><span><strong>{file.name}</strong><small>{file.sizeBytes.toLocaleString()} bytes · {formatDateTime(file.updatedAt)}</small></span></span><div className="button-row"><button type="button" className="button button--secondary button--small" onClick={() => void openLog(file.name)}>Open log</button><button type="button" className="button button--ghost button--small" onClick={() => void api.downloadAuditLog(selected.id, file.name)}><Download size={14} /> Download</button></div></div>)}</div> : null}{logContent != null ? <div className="log-viewer"><div className="log-viewer__header"><strong>{logName}</strong><button type="button" className="icon-button" aria-label="Close log" onClick={() => { setLogContent(null); setLogName(null); }}><X size={16} /></button></div><pre>{logContent}</pre></div> : null}</section></div></Modal> : null}</div>;
}

export function SystemPage({ health, operations, c1Status, contract, auditEntries, onRefresh }: { health?: ApiHealth | null; operations?: ApiOperationalStatus | null; c1Status?: ApiC1Status | null; contract?: ApiStage1Contract | null; auditEntries?: ApiAuditEntry[]; onRefresh: () => void }) {
  const healthOperational = !health || ['operational', 'ok', 'healthy'].includes(health.status.toLowerCase());
  const c1Runnable = syncIsRunnable(c1Status);
  const c1RuntimeState = clinicalOneRuntimeState(c1Status);
  const c1SafelyDisabled = c1RuntimeState === 'SAFELY_DISABLED';
  const mappingVersion = c1Status?.configuration?.mappingVersion ?? c1Status?.selectedMappingVersion;
  const mappingStatus = c1Status?.readiness?.mappingStatus ?? 'UNAVAILABLE';
  const contractStatus = contract?.approvalStatus ?? 'UNAVAILABLE';
  const latestSync = c1Status?.latestSuccessfulRun?.finishedAt;
  const latestAudit = auditEntries?.[0]?.createdAt;
  const checks = health ? [
    { name: 'Application API', detail: 'ZERO2 HTTP service is responding', status: healthOperational ? 'Operational' : 'Degraded', checked: 'Just now' },
    { name: 'PostgreSQL', detail: `Database is ${health.database ?? 'unknown'}`, status: health.database === 'reachable' ? 'Operational' : 'Degraded', checked: 'Just now' },
    { name: 'Upload storage', detail: `Persisted storage is ${health.storage ?? 'unknown'}`, status: health.storage === 'writable' ? 'Operational' : 'Degraded', checked: 'Just now' },
    { name: 'Background processing', detail: `${health.activeWorkers ?? 0} active worker${health.activeWorkers === 1 ? '' : 's'}`, status: health.worker === 'reachable' ? 'Operational' : 'Degraded', checked: 'Just now' },
    ...(c1Status ? [
      { name: 'Clinical One connection', detail: c1Runnable ? 'Configuration is ready to run' : c1SafelyDisabled ? 'API execution is intentionally fail-closed' : 'Configuration has active blockers', status: c1Runnable ? 'Operational' : c1SafelyDisabled ? 'SAFELY_DISABLED' : 'Degraded', checked: 'Just now' },
      { name: 'Data freshness', detail: latestSync ? `Latest successful sync ${formatDateTime(latestSync)}` : c1SafelyDisabled ? 'No active refresh while API execution is safely disabled' : 'No successful run has been recorded', status: latestSync ? 'Operational' : c1SafelyDisabled ? 'SAFELY_DISABLED' : 'Degraded', checked: 'Just now' },
      { name: 'Clinical One mapping', detail: mappingVersion ? `${mappingVersion} · ${humanize(mappingStatus)}` : 'No mapping version selected', status: mappingStatus === 'PUBLISHED' ? 'Operational' : c1SafelyDisabled ? 'SAFELY_DISABLED' : 'Degraded', checked: 'Just now' },
    ] : []),
    { name: 'Stage 1 contract', detail: contract ? `${contract.ruleVersion} · ${humanize(contractStatus)}` : 'Stage 1 contract unavailable', status: contractStatus === 'APPROVED' ? 'Operational' : 'Degraded', checked: 'Just now' },
    ...(auditEntries ? [{ name: 'Audit recording', detail: latestAudit ? `Latest event ${formatDateTime(latestAudit)}` : 'No audit events loaded', status: latestAudit ? 'Operational' : 'Degraded', checked: 'Just now' }] : []),
  ] : [{ name: 'Application API', detail: 'System health has not been loaded', status: 'Degraded', checked: 'Not available' }];
  const degraded = checks.some((check) => check.status === 'Degraded')
    || operations?.status === 'degraded';
  const safelyDisabled = !degraded && checks.some((check) => check.status === 'SAFELY_DISABLED');
  const rolling = operations?.telemetry.rollingWindow;
  return <div className="page">
    <PageHeader eyebrow="Service status" title="System health" description="View application, Clinical One, mapping, audit and processing availability." actions={<button type="button" className="button button--secondary" onClick={onRefresh}><RefreshCw size={17} /> Refresh status</button>} />
    <Card className="health-overview"><div><span className="eyebrow">Overall status</span><h2>{degraded ? 'One or more services need attention' : safelyDisabled ? 'Core services healthy; Clinical One safely disabled' : 'All monitored services operational'}</h2><p>Last checked {new Date().toLocaleString('en-AU')}</p></div><StatusBadge status={degraded ? 'Degraded' : safelyDisabled ? 'SAFELY_DISABLED' : 'Operational'} /></Card>
    {operations ? <>
      <section className="mapping-summary-grid operational-metric-grid" aria-label="Application request metrics">
        <Card><span>Requests in 5 minutes</span><strong>{rolling?.requests ?? 0}</strong><small>{rolling?.writes ?? 0} protected write requests</small></Card>
        <Card><span>95th percentile latency</span><strong>{rolling?.p95LatencyMs ?? 0} ms</strong><small>{rolling?.averageLatencyMs ?? 0} ms average</small></Card>
        <Card><span>Server errors</span><strong>{rolling?.serverErrors ?? 0}</strong><small>{rolling?.serverErrorPercent ?? 0}% of recent requests</small></Card>
        <Card><span>Rate-limit actions</span><strong>{rolling?.rateLimitRejections ?? 0}</strong><small>Fixed-window protections triggered</small></Card>
      </section>
      <section className="table-card operational-alerts" aria-label="Application operational alerts">
        <div className="table-card__header"><div><h2>Application alerts</h2><p>Fixed codes only; paths, queries, request bodies and identifiers are not collected.</p></div><StatusBadge status={operations.status === 'operational' ? 'Operational' : 'Degraded'} /></div>
        {operations.alerts.length ? <div className="audit-list">{operations.alerts.map((alert) => <article className="audit-entry" key={alert.code}><div className="audit-entry__summary"><div><strong>{humanize(alert.code)}</strong><span>{humanize(alert.severity)}</span></div><p>{alert.code === 'RATE_LIMIT_ACTIVITY' ? 'One or more requests were safely limited in the current rolling window.' : 'Review the affected local service or application metric.'}</p></div></article>)}</div> : <div className="state-panel state-panel--empty"><CheckCircle2 size={23} /><div><strong>No active application alerts</strong><p>Dependencies and the rolling request window are within the approved local thresholds.</p></div></div>}
      </section>
    </> : <div className="inline-alert"><Info size={18} /><div><strong>Detailed application metrics are administrator-only</strong><p>The basic health view remains available without exposing operational counters.</p></div></div>}
    <section className="health-grid">{checks.map((check) => <Card key={check.name} className="health-card"><div><Activity size={20} /><span><strong>{check.name}</strong><small>{check.detail}</small></span></div><StatusBadge status={check.status} /><small>Checked {check.checked}</small></Card>)}</section>
  </div>;
}

function Modal({ title, children, footer, onClose }: { title: string; children: ReactNode; footer: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab' || !dialog.current) return;
      const focusable = [...dialog.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((item) => !item.hasAttribute('disabled') && item.offsetParent !== null);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    (dialog.current?.querySelector<HTMLElement>('[data-modal-initial-focus]') ?? dialog.current)?.focus();
    return () => { document.removeEventListener('keydown', onKeyDown); document.body.style.overflow = previousOverflow; previous?.focus(); };
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section ref={dialog} className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabIndex={-1}><header className="modal__header"><h2 id="modal-title">{title}</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></header><div className="modal__body">{children}</div><footer className="modal__footer">{footer}</footer></section></div>;
}

export function NscModal({ subject, onClose, onSave }: { subject: Subject; onClose: () => void; onSave: (value: string | null, reason: string) => void }) {
  const [value, setValue] = useState(subject.nsc ?? '');
  const [reason, setReason] = useState('');
  const submit = (event: FormEvent) => { event.preventDefault(); onSave(value.trim().toUpperCase(), reason.trim()); };
  const clear = () => {
    if (window.confirm(`Clear the NSC assignment for ${subject.subjectNumber}? This change will be audited.`)) {
      onSave(null, reason.trim());
    }
  };
  return <Modal title="Update NSC assignment" onClose={onClose} footer={<>{subject.nsc ? <button type="button" className="button button--danger" onClick={clear}>Clear assignment</button> : null}<button type="button" className="button button--ghost" onClick={onClose}>Cancel</button><button type="submit" className="button button--primary" form="nsc-form" disabled={!value.trim()}>Save change</button></>}><form id="nsc-form" className="form-stack" onSubmit={submit}><div className="inline-alert"><ShieldCheck size={18} /><div><strong>Dashboard-owned field</strong><p>NSC assignment is the only clinical monitoring value editable in ZERO2.</p></div></div><label>Subject<input value={subject.subjectNumber} disabled /></label><label>NSC assignment<input data-modal-initial-focus value={value} onChange={(event) => setValue(event.target.value.slice(0, 6))} maxLength={6} /></label><label>Audit reason (optional)<textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={500} /></label></form></Modal>;
}

export default function App() {
  const [signedIn, setSignedIn] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(() => !getAccessToken());
  const sessionRestore = useRef<Promise<void> | null>(null);
  const [user, setUser] = useState<ApiUser>({ id: '', email: '', role: 'READ_ONLY', permissions: [], mustChangePassword: false });
  const [busy, setBusy] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const workspaceErrorTimer = useRef<number | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [view, setView] = useState<View>('dashboard');
  const [subjectParent, setSubjectParent] = useState<'subjects' | 'clinical'>('subjects');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [configuredSubjectResult, setConfiguredSubjectResult] = useState<ConfiguredSubjectResult | null>(null);
  const [savedSubjectResult, setSavedSubjectResult] = useState<SavedSubjectResult | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [subjectTab, setSubjectTab] = useState<SubjectTab>('monitoring');
  const [filterSeed, setFilterSeed] = useState<SubjectFilterSeed>({});
  const [filterProfiles, setFilterProfiles] = useState<FilterProfile[]>([]);
  const [personalSavedFilters, setPersonalSavedFilters] = useState<ApiSavedFilter[]>([]);
  const [nscOpen, setNscOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  const [dashboardSummary, setDashboardSummary] = useState<ApiDashboardSummary | null>(null);
  const [stage1Contract, setStage1Contract] = useState<ApiStage1Contract | null>(null);
  const [subjectDetails, setSubjectDetails] = useState<Record<string, ApiSubjectDetail>>({});
  const [subjectSensitiveProfiles, setSubjectSensitiveProfiles] = useState<Record<string, ApiSubjectSensitiveProfile>>({});
  const [subjectReports, setSubjectReports] = useState<Record<string, ApiReportList>>({});
  const [subjectAudits, setSubjectAudits] = useState<Record<string, ApiAuditEntry[]>>({});
  const [auditEntries, setAuditEntries] = useState<ApiAuditEntry[] | undefined>(undefined);
  const [health, setHealth] = useState<ApiHealth | null>(null);
  const [operationalStatus, setOperationalStatus] = useState<ApiOperationalStatus | null>(null);
  const [c1Status, setC1Status] = useState<ApiC1Status | null>(null);
  const [c1CredentialStatus, setC1CredentialStatus] = useState<ApiClinicalOneCredentialStatus | null>(null);
  const [c1Runs, setC1Runs] = useState<ApiC1Run[] | undefined>(undefined);
  const monitoredC1Runs = useRef(new Set<string>());
  const [managedUsers, setManagedUsers] = useState<ApiManagedUser[]>([]);
  useEffect(() => () => {
    if (workspaceErrorTimer.current !== null) {
      window.clearTimeout(workspaceErrorTimer.current);
    }
  }, []);
  const selectedSubject = savedSubjectResult?.data.find((subject) => subject.id === selectedId)
    ?? configuredSubjectResult?.data.find((subject) => subject.id === selectedId)
    ?? subjects.find((subject) => subject.id === selectedId)
    ?? subjects[0];
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(null), 3200); };
  const hasPermission = (permission: ApiUser['permissions'][number]) => user.permissions.includes(permission);
  const clearWorkspaceState = () => {
    setSubjects([]);
    setConfiguredSubjectResult(null);
    setSavedSubjectResult(null);
    setSelectedId('');
    setSubjectDetails({});
    setSubjectSensitiveProfiles({});
    setSubjectReports({});
    setSubjectAudits({});
    setFilterProfiles([]);
    setPersonalSavedFilters([]);
    setBatches([]);
    setJobs([]);
    setDashboardSummary(null);
    setStage1Contract(null);
    setAuditEntries(undefined);
    setHealth(null);
    setOperationalStatus(null);
    setC1Status(null);
    setC1CredentialStatus(null);
    setC1Runs(undefined);
    setManagedUsers([]);
  };
  const endSession = () => {
    setAccessToken(null);
    setSignedIn(false);
    setUser({ id: '', email: '', role: 'READ_ONLY', permissions: [], mustChangePassword: false });
    clearWorkspaceState();
    setView('dashboard');
  };
  const clearWorkspaceError = () => {
    if (workspaceErrorTimer.current !== null) {
      window.clearTimeout(workspaceErrorTimer.current);
      workspaceErrorTimer.current = null;
    }
    setWorkspaceError(null);
  };
  const reportError = (failure: unknown) => {
    if (failure instanceof ApiError && failure.status === 401) {
      endSession();
    }
    const message = failure instanceof ApiError
      ? `${failure.message}${failure.requestId ? ` Support reference: ${failure.requestId}.` : ''}`
      : failure instanceof Error ? failure.message : 'Unexpected backend error.';
    clearWorkspaceError();
    setWorkspaceError(message);
    workspaceErrorTimer.current = window.setTimeout(() => {
      workspaceErrorTimer.current = null;
      setWorkspaceError(null);
    }, 7000);
  };
  const runAction = async (work: () => Promise<void>) => {
    setBusy(true);
    clearWorkspaceError();
    try { await work(); } catch (failure) { reportError(failure); } finally { setBusy(false); }
  };
  const navigate = (next: Exclude<View, 'subject'>) => {
    if (!canAccessView(next, user.permissions)) {
      reportError(new Error('Your current role cannot open this workspace.'));
      return;
    }
    clearWorkspaceError();
    setView(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const openSubjects = (seed: SubjectFilterSeed = {}) => { setFilterSeed(seed); navigate('subjects'); };
  const openSubject = (subject: Subject, parent: 'subjects' | 'clinical' = 'subjects') => {
    setSelectedId(subject.id);
    setSubjectParent(parent);
    // Keep the established monitoring workflow as the landing tab for every
    // role. Administrators can still open the protected identity tab
    // explicitly, but gaining that permission must not change navigation.
    setSubjectTab('monitoring');
    setView('subject');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void runAction(async () => {
      const detail = await api.subject(subject.id);
      setSubjectDetails((current) => ({ ...current, [subject.id]: detail }));
      const optional = await Promise.allSettled([
        hasPermission('report:read') ? api.reports(subject.id) : Promise.resolve(null),
        hasPermission('subject:history:read') ? api.subjectHistory(subject.id) : Promise.resolve(null),
        hasPermission('subject:sensitive:read') ? api.subjectSensitive(subject.id) : Promise.resolve(null),
      ]);
      const reportResult = optional[0];
      if (reportResult.status === 'fulfilled' && reportResult.value && 'data' in reportResult.value) {
        const reportList = reportResult.value as ApiReportList;
        setSubjectReports((current) => ({ ...current, [subject.id]: reportList }));
      }
      const auditResult = optional[1];
      if (auditResult.status === 'fulfilled' && auditResult.value) {
        const value = auditResult.value;
        setSubjectAudits((current) => ({ ...current, [subject.id]: Array.isArray(value) ? value : value.data ?? [] }));
      }
      const sensitiveResult = optional[2];
      if (sensitiveResult.status === 'fulfilled' && sensitiveResult.value) {
        const profile = sensitiveResult.value;
        setSubjectSensitiveProfiles((current) => ({ ...current, [subject.id]: profile }));
      } else if (sensitiveResult.status === 'rejected') {
        throw sensitiveResult.reason;
      }
    });
  };
  const loadLiveData = async (activeUser: ApiUser) => {
    clearWorkspaceState();
    const [summary, subjectList, systemHealth, contract] = await Promise.all([api.dashboard(), api.allSubjects({ sort: 'centralReviewDueDate:asc' }), api.health(), api.stage1Contract()]);
    setDashboardSummary(summary);
    setSubjects(subjectList.data.map(subjectFromApi));
    setHealth(systemHealth);
    setStage1Contract(contract);
    if (subjectList.data.length) setSelectedId(subjectList.data[0].id);

    const permissions = new Set(activeUser.permissions);
    const optionalTasks: Array<Promise<void>> = [];
    if (permissions.has('config:read')) optionalTasks.push(loadFilterProfilesFromApi().then(setFilterProfiles));
    if (permissions.has('saved-filter:read')) {
      optionalTasks.push(api.savedFilterSidebar().then((sidebar) => setPersonalSavedFilters(savedFiltersFromSidebar(sidebar))));
    }
    if (permissions.has('import:manage')) {
      optionalTasks.push(api.importBatches().then((items) => setBatches(items.map(importBatchFromApi))));
      optionalTasks.push(api.jobs().then((response) => setJobs((Array.isArray(response) ? response : response.data).map(jobFromApi))));
    }
    if (permissions.has('audit:read')) optionalTasks.push(api.audit().then(setAuditEntries));
    if (permissions.has('sync:read')) {
      optionalTasks.push(api.c1Status().then(setC1Status));
      optionalTasks.push(api.c1Runs().then((response) => setC1Runs(Array.isArray(response) ? response : response.data)));
    }
    if (permissions.has('config:manage')) {
      optionalTasks.push(api.c1CredentialStatus().then(setC1CredentialStatus));
    }
    if (permissions.has('user:manage')) {
      optionalTasks.push(api.allUsers().then((response) => setManagedUsers(response.data)));
    }
    if (permissions.has('operations:read')) {
      optionalTasks.push(api.operationalStatus().then(setOperationalStatus));
    }
    const results = await Promise.allSettled(optionalTasks);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (rejected?.reason instanceof ApiError && rejected.reason.status === 401) throw rejected.reason;
    if (rejected) reportError(rejected.reason);
  };
  const handleLiveSignIn = async (email: string, password: string) => {
    const result = await api.login(email, password);
    setAccessToken(result.accessToken);
    setUser(result.user);
    setAuthNotice(null);
    if (result.user.mustChangePassword) {
      setSignedIn(true);
      return;
    }
    try {
      await loadLiveData(result.user);
      setSignedIn(true);
    } catch (failure) {
      setAccessToken(null);
      throw failure;
    }
  };
  useEffect(() => {
    if (sessionChecked) return;
    if (!getAccessToken()) {
      setSessionChecked(true);
      return;
    }
    if (!sessionRestore.current) {
      setBusy(true);
      sessionRestore.current = (async () => {
        try {
          const identity = await api.me();
          setUser(identity.user);
          if (!identity.user.mustChangePassword) await loadLiveData(identity.user);
          setSignedIn(true);
        } catch {
          endSession();
        } finally {
          setBusy(false);
          setSessionChecked(true);
        }
      })();
    }
  }, [sessionChecked]);
  const refreshLiveWorkspace = () => void runAction(async () => { await loadLiveData(user); notify('Workspace refreshed from the backend.'); });
  const changeRequiredPassword = async (currentPassword: string, newPassword: string) => {
    await api.changePassword(currentPassword, newPassword);
    setAuthNotice('Password changed successfully. Sign in again with the new password.');
    endSession();
  };
  const refreshManagedUsers = async () => {
    const response = await api.allUsers();
    setManagedUsers(response.data);
  };
  const runUserAdministrationAction = async (
    work: () => Promise<void>,
    errorSurface: 'INLINE' | 'GLOBAL',
  ) => {
    setBusy(true);
    clearWorkspaceError();
    try {
      await work();
    } catch (failure) {
      if (errorSurface === 'GLOBAL') {
        reportError(failure);
        return;
      }
      throw failure;
    } finally {
      setBusy(false);
    }
  };
  const userAdministrationActions = {
    create: (body: { email: string; name: string; role: ApiUser['role']; initialPassword: string }) => runUserAdministrationAction(async () => {
      await api.createUser(body);
      await refreshManagedUsers();
      notify('Local user created with a required password change.');
    }, 'INLINE'),
    update: (id: string, body: { name: string; role: ApiUser['role'] }) => runUserAdministrationAction(async () => {
      await api.updateUser(id, body);
      await refreshManagedUsers();
      notify('Local user profile updated.');
    }, 'INLINE'),
    setActive: (target: ApiManagedUser, active: boolean) => runUserAdministrationAction(async () => {
      if (active) await api.activateUser(target.id);
      else await api.deactivateUser(target.id);
      await refreshManagedUsers();
      notify(`Local user ${active ? 'activated' : 'deactivated'}.`);
    }, 'GLOBAL'),
    resetPassword: (id: string, temporaryPassword: string) => runUserAdministrationAction(async () => {
      await api.resetUserPassword(id, temporaryPassword);
      await refreshManagedUsers();
      notify('Temporary password set and existing sessions revoked.');
    }, 'INLINE'),
    refresh: () => runUserAdministrationAction(async () => {
      await refreshManagedUsers();
      notify('User administration refreshed.');
    }, 'GLOBAL'),
  };
  const refreshImports = () => {
    void runAction(async () => {
      const [items, response] = await Promise.all([api.importBatches(), api.jobs()]);
      setBatches(items.map(importBatchFromApi));
      setJobs((Array.isArray(response) ? response : response.data).map(jobFromApi));
      notify('Import and background-job history refreshed.');
    });
  };
  const refreshJobs = () => {
    void runAction(async () => { const response = await api.jobs(); setJobs((Array.isArray(response) ? response : response.data).map(jobFromApi)); notify('Background jobs refreshed.'); });
  };
  const openJobDetails = (id: string) => {
    void runAction(async () => { const detail = jobFromApi(await api.job(id)); setJobs((current) => current.map((job) => job.id === id ? detail : job)); });
  };
  const upsertImportBatch = (next: ImportBatch) => setBatches((current) => [next, ...current.filter((item) => item.id !== next.id)]);
  const upsertBackgroundJob = (next: BackgroundJob) => setJobs((current) => [next, ...current.filter((item) => item.id !== next.id)]);
  const upsertClinicalOneRun = (next: ApiC1Run) => setC1Runs((current) => [next, ...(current ?? []).filter((item) => item.id !== next.id)]);
  const monitorImport = async (batchId: string, jobId: string) => {
    const terminal = new Set<ImportBatch['status']>(['SUCCESS', 'PARTIAL_SUCCESS', 'FAILED', 'CANCELLED']);
    try {
      for (let attempt = 0; attempt < 90; attempt += 1) {
        const [batchResult, jobResult] = await Promise.allSettled([api.importBatch(batchId), api.job(jobId)]);
        if (jobResult.status === 'fulfilled') upsertBackgroundJob(jobFromApi(jobResult.value));
        if (batchResult.status === 'rejected') throw batchResult.reason;
        const mapped = importBatchFromApi(batchResult.value);
        upsertImportBatch(mapped);
        if (terminal.has(mapped.status)) {
          if (mapped.status === 'SUCCESS' || mapped.status === 'PARTIAL_SUCCESS') {
            const [summaryResult, subjectsResult] = await Promise.allSettled([
              api.dashboard(),
              api.allSubjects({ sort: 'centralReviewDueDate:asc' }),
            ]);
            if (summaryResult.status === 'fulfilled') setDashboardSummary(summaryResult.value);
            if (subjectsResult.status === 'fulfilled') {
              setSubjects(subjectsResult.value.data.map(subjectFromApi));
              setConfiguredSubjectResult(null);
            }
          }
          notify(mapped.status === 'SUCCESS'
            ? 'CSV import completed successfully.'
            : mapped.status === 'PARTIAL_SUCCESS'
              ? 'CSV import completed with row-level errors.'
              : `CSV import ended with status ${humanize(mapped.status)}. Open the batch for details.`);
          return;
        }
        await wait(1_000);
      }
      notify('CSV import is still queued or processing. Use Refresh to retrieve its latest backend state.');
    } catch (failure) {
      reportError(failure);
    }
  };
  const queueImport = (file: File) => {
    void runAction(async () => {
      const batch = await api.importBaseline(file);
      if (batch.accepted !== true || batch.mode !== 'ASYNC' || !isUuid(batch.id) || !isUuid(batch.jobId)) {
        throw new Error('The backend did not return a valid asynchronous import acknowledgement.');
      }
      const mapped = importBatchFromApi(batch);
      upsertImportBatch(mapped);
      upsertBackgroundJob({
        id: batch.jobId,
        label: batch.fileName || file.name,
        type: 'IMPORT_CSV',
        status: 'PENDING',
        progressProcessed: 0,
        progressTotal: 0,
        attemptCount: 0,
        maxAttempts: 3,
        createdAt: mapped.startedAt,
        startedAt: null,
        finishedAt: null,
        heartbeatAt: null,
        attempts: [],
      });
      notify('Backend accepted the CSV and created a durable background job.');
      void monitorImport(batch.id, batch.jobId);
    });
  };
  const retryJob = (id: string) => {
    void runAction(async () => { const job = await api.retryJob(id); setJobs((current) => current.map((item) => item.id === id ? jobFromApi(job) : item)); notify('Job queued for retry.'); });
  };
  const queueRecalculation = () => void runAction(async () => { const job = await api.recalculate(); setJobs((current) => [jobFromApi(job), ...current]); notify('Monitoring recalculation queued.'); });
  const saveNsc = (value: string | null, reason: string) => {
    setNscOpen(false);
    void runAction(async () => {
      await api.updateNsc(selectedId, value, reason);
      const [detail, baseSubjects, history, configured, saved] = await Promise.all([
        api.subject(selectedId),
        api.allSubjects({ sort: 'centralReviewDueDate:asc' }),
        hasPermission('subject:history:read') ? api.subjectHistory(selectedId) : Promise.resolve(null),
        configuredSubjectResult
          ? api.queryAllConfigurationSubjects(configuredSubjectResult.profileKey, configuredSubjectResult.filters)
          : Promise.resolve(null),
        savedSubjectResult
          ? api.queryAllSavedFilterSubjects(savedSubjectResult.savedFilterId)
          : Promise.resolve(null),
      ]);
      setSubjects(baseSubjects.data.map(subjectFromApi));
      setSubjectDetails((current) => ({ ...current, [selectedId]: detail }));
      if (history) {
        setSubjectAudits((current) => ({ ...current, [selectedId]: Array.isArray(history) ? history : history.data ?? [] }));
      }
      if (configuredSubjectResult && configured) {
        setConfiguredSubjectResult({ ...configuredSubjectResult, data: configured.data.map(subjectFromApi) });
      }
      if (savedSubjectResult && saved) {
        setSavedSubjectResult({ ...savedSubjectResult, data: saved.data.map(subjectFromApi) });
      }
      notify(value === null ? 'NSC assignment cleared and audit history refreshed.' : 'NSC assignment and audit history refreshed.');
    });
  };
  const refreshAfterClinicalOneSync = async () => {
    const [summaryResult, subjectsResult, statusResult, runsResult, jobsResult] = await Promise.allSettled([
      api.dashboard(),
      api.allSubjects({ sort: 'centralReviewDueDate:asc' }),
      api.c1Status(),
      api.c1Runs(),
      hasPermission('import:manage') ? api.jobs() : Promise.resolve(null),
    ]);
    const rejected = [summaryResult, subjectsResult, statusResult, runsResult, jobsResult]
      .find((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (rejected?.reason instanceof ApiError && rejected.reason.status === 401) {
      throw rejected.reason;
    }
    if (summaryResult.status === 'fulfilled') setDashboardSummary(summaryResult.value);
    if (subjectsResult.status === 'fulfilled') {
      setSubjects(subjectsResult.value.data.map(subjectFromApi));
      setConfiguredSubjectResult(null);
      setSavedSubjectResult(null);
      setSubjectDetails({});
    }
    if (statusResult.status === 'fulfilled') setC1Status(statusResult.value);
    if (runsResult.status === 'fulfilled') {
      setC1Runs(Array.isArray(runsResult.value) ? runsResult.value : runsResult.value.data);
    }
    if (jobsResult.status === 'fulfilled' && jobsResult.value) {
      const response = jobsResult.value;
      setJobs((Array.isArray(response) ? response : response.data).map(jobFromApi));
    }
  };
  const monitorClinicalOneRun = async (runId: string, jobId: string) => {
    if (monitoredC1Runs.current.has(runId)) return;
    monitoredC1Runs.current.add(runId);
    const terminal = new Set(['SUCCESS', 'PARTIAL_SUCCESS', 'FAILED', 'CANCELLED']);
    try {
      for (let attempt = 0; attempt < 300; attempt += 1) {
        const [runResult, jobResult] = await Promise.allSettled([
          api.c1Run(runId),
          hasPermission('import:manage') ? api.job(jobId) : Promise.resolve(null),
        ]);
        if (jobResult.status === 'fulfilled' && jobResult.value) {
          upsertBackgroundJob(jobFromApi(jobResult.value));
        }
        if (runResult.status === 'rejected') throw runResult.reason;
        const currentRun = runResult.value;
        upsertClinicalOneRun(currentRun);
        const status = String(currentRun.job?.status ?? currentRun.status ?? '').toUpperCase();
        if (terminal.has(status)) {
          await refreshAfterClinicalOneSync();
          const processed = Number(currentRun.processedSubjects ?? currentRun.subjectsProcessed ?? 0);
          const changed = Number(currentRun.changedSnapshots ?? 0);
          const failed = Number(currentRun.failedSubjects ?? currentRun.subjectsFailed ?? 0);
          if (status === 'SUCCESS' || status === 'PARTIAL_SUCCESS') {
            notify(`Clinical One sync ${humanize(status)}: ${processed} processed, ${changed} changed, ${failed} failed. Dashboard data refreshed.`);
          } else {
            reportError(new Error(`Clinical One sync ended with ${humanize(status)}${currentRun.lastErrorCode ? ` (${currentRun.lastErrorCode})` : ''}. Open the run or background job for details.`));
          }
          return;
        }
        await wait(1_000);
      }
      notify('Clinical One sync is still queued or processing. Use Refresh status to retrieve its latest backend state.');
    } catch (failure) {
      reportError(failure);
    } finally {
      monitoredC1Runs.current.delete(runId);
    }
  };
  const trackClinicalOneAction = (result: Awaited<ReturnType<typeof api.triggerC1>>, queuedMessage: string) => {
    if (!result.run || !isUuid(result.run.id) || !isUuid(result.job.id)) {
      throw new Error('The backend did not return a valid Clinical One background-job acknowledgement.');
    }
    upsertClinicalOneRun(result.run);
    if (hasPermission('import:manage')) upsertBackgroundJob(jobFromApi(result.job));
    notify(queuedMessage);
    void monitorClinicalOneRun(result.run.id, result.job.id);
  };
  const triggerSync = (execution: 'FULL' | 'INCREMENTAL') => {
    void runAction(async () => {
      const result = await api.triggerC1(execution);
      trackClinicalOneAction(result, `${humanize(execution)} Clinical One sync queued.`);
    });
  };
  const reprocessSync = (id: string) => { void runAction(async () => {
    const result = await api.reprocessC1(id);
    trackClinicalOneAction(result, 'Source window queued for reprocessing.');
  }); };
  const retrySync = (id: string) => { void runAction(async () => {
    const result = await api.retryC1(id);
    trackClinicalOneAction(result, 'Failed Clinical One run queued for retry.');
  }); };
  const updateSchedule = (enabled: boolean, intervalMinutes: number) => { void runAction(async () => { const schedule = c1Status?.configuration?.schedule ?? c1Status?.schedule; await api.updateC1Schedule({ enabled, intervalMinutes, overlapSeconds: schedule?.overlapSeconds ?? 60, initialLookbackMinutes: schedule?.initialLookbackMinutes ?? 60 }); setC1Status(await api.c1Status()); notify('Clinical One schedule saved.'); }); };
  const applyConfiguredFilterResults = (criteria: SubjectFilterSeed) => {
    if (!criteria.profileKey) { reportError(new Error('Select a configured profile before running the query.')); return; }
    const filters = criteriaToApiFilters(criteria);
    if (!filters.length) { reportError(new Error('Choose at least one configured value before running the query.')); return; }
    const criteriaKey = JSON.stringify(filters);
    void runAction(async () => { const response = await api.queryAllConfigurationSubjects(criteria.profileKey!, filters); setSavedSubjectResult(null); setConfiguredSubjectResult({ profileKey: criteria.profileKey!, criteriaKey, filters, data: response.data.map(subjectFromApi) }); notify(`Active ${criteria.profileKey} configuration query applied.`); });
  };
  const refreshPersonalSavedFilters = async () => {
    const sidebar = await api.savedFilterSidebar();
    setPersonalSavedFilters(savedFiltersFromSidebar(sidebar));
  };
  const applyPersonalSavedFilter = (filter: ApiSavedFilter) => {
    void runAction(async () => {
      const response = await api.queryAllSavedFilterSubjects(filter.id);
      setConfiguredSubjectResult(null);
      setSavedSubjectResult({ savedFilterId: filter.id, data: response.data.map(subjectFromApi) });
      setFilterSeed({ savedFilterId: filter.id });
      notify(`Personal view “${filter.name}” applied.`);
    });
  };
  const createPersonalSavedFilter = (name: string, filters: ApiSavedCriterion[], sortBy: string, sortOrder: 'asc' | 'desc') => {
    void runAction(async () => {
      await api.createSavedFilter({ profileKey: 'subject-dashboard', name, description: 'Personal Stage 1 subject view', filters, sortBy, sortOrder, isDefault: false, displayOrder: 0 });
      await refreshPersonalSavedFilters();
      notify(`Personal view “${name}” saved.`);
    });
  };
  const deletePersonalSavedFilter = (filter: ApiSavedFilter) => {
    void runAction(async () => {
      const result = await api.deleteSavedFilter(filter.id, filter.revision);
      if (!result.deleted) throw new Error('The backend did not confirm saved-view deletion.');
      if (savedSubjectResult?.savedFilterId === filter.id) setSavedSubjectResult(null);
      await refreshPersonalSavedFilters();
      setFilterSeed({});
      notify(`Personal view “${filter.name}” deleted.`);
    });
  };
  const exportPersonalSavedFilter = (filter: ApiSavedFilter) => {
    void runAction(async () => {
      await api.exportSavedFilter(filter.id);
      notify(`Personal view “${filter.name}” exported.`);
    });
  };
  const rebuildReports = () => { void runAction(async () => { await api.rebuildReports(selectedId); const reports = await api.reports(selectedId); setSubjectReports((current) => ({ ...current, [selectedId]: reports })); notify('Stage 2 report projection rebuilt.'); }); };
  const refreshAudit = () => { void runAction(async () => { setAuditEntries(await api.audit()); notify('Audit history refreshed.'); }); };
  const refreshHealth = () => { void runAction(async () => {
    const [systemHealth, operationsResult] = await Promise.all([
      api.health(),
      hasPermission('operations:read') ? api.operationalStatus() : Promise.resolve(null),
    ]);
    setHealth(systemHealth);
    setOperationalStatus(operationsResult);
    notify('System status refreshed.');
  }); };
  const refreshConfigurationProfiles = async () => {
    setFilterProfiles(await loadFilterProfilesFromApi());
  };
  const saveClinicalOneCredentials = (clientId: string, clientSecret: string) => {
    void runAction(async () => {
      setC1CredentialStatus(await api.configureC1Credentials(clientId, clientSecret));
      if (hasPermission('sync:read')) setC1Status(await api.c1Status());
      notify('Clinical One credentials saved and readiness rechecked.');
    });
  };
  const discoverClinicalOneCredentials = () => {
    void runAction(async () => {
      const result = await api.discoverC1Credentials();
      setC1CredentialStatus(result);
      if (hasPermission('sync:read')) setC1Status(await api.c1Status());
      notify(`Clinical One credential file found in ${humanize(result.discoveredFrom ?? 'configured path')}.`);
    });
  };
  const clearClinicalOneCredentials = () => {
    void runAction(async () => {
      setC1CredentialStatus(await api.clearC1Credentials());
      if (hasPermission('sync:read')) setC1Status(await api.c1Status());
      notify('Administrator-managed Clinical One credentials removed.');
    });
  };
  const filterBody = (definition: FilterDefinition) => ({
    key: definition.key,
    label: definition.label,
    description: definition.description,
    sourceKind: definition.sourceKind,
    fieldKey: definition.fieldKey,
    stageKey: definition.sourceKind === 'PROJECTION' ? 'stage1' : null,
    operator: definition.operator,
    valueType: definition.valueType,
    allowedValues: definition.allowedValues.length ? definition.allowedValues : null,
    isEnabled: definition.isEnabled,
    displayOrder: definition.displayOrder,
  });
  const liveFilterActions: FilterLiveActions | undefined = hasPermission('config:manage') ? {
    createProfile: (profile) => void runAction(async () => { await api.createProfile({ key: profile.key, name: profile.name, description: profile.description }); await refreshConfigurationProfiles(); notify('Filter profile created as draft version 1.'); }),
    deleteProfile: (profileKey) => void runAction(async () => { const result = await api.deleteProfile(profileKey); await refreshConfigurationProfiles(); if (hasPermission('saved-filter:read')) await refreshPersonalSavedFilters(); notify(`Profile deleted with ${result.deletedVersions} version${result.deletedVersions === 1 ? '' : 's'} and ${result.deletedSavedFilters} saved view${result.deletedSavedFilters === 1 ? '' : 's'}.`); }),
    importProfile: (profile) => void runAction(async () => { const version = profile.versions[0]; await api.importConfiguration({ schemaVersion: version.schemaVersion, profile: { key: profile.key, name: profile.name, description: profile.description }, filters: version.filters.map(filterBody) }); await refreshConfigurationProfiles(); notify('Configuration imported as a draft.'); }),
    saveFilter: (profileKey, versionNumber, definition, originalKey) => void runAction(async () => { if (originalKey) await api.updateConfigurationFilter(profileKey, versionNumber, originalKey, filterBody(definition)); else await api.addConfigurationFilter(profileKey, versionNumber, filterBody(definition)); await refreshConfigurationProfiles(); notify(originalKey ? 'Draft filter updated.' : 'Draft filter added.'); }),
    deleteFilter: (profileKey, versionNumber, filterKey) => void runAction(async () => { await api.deleteConfigurationFilter(profileKey, versionNumber, filterKey); await refreshConfigurationProfiles(); notify('Draft filter deleted.'); }),
    validateVersion: (profileKey, versionNumber) => void runAction(async () => { const result = await api.validateVersion(profileKey, versionNumber); await refreshConfigurationProfiles(); notify(result.report.valid === false ? 'Validation completed with errors.' : 'Draft validated successfully.'); }),
    activateVersion: (profileKey, versionNumber) => void runAction(async () => { await api.activateVersion(profileKey, versionNumber); await refreshConfigurationProfiles(); notify(`Version ${versionNumber} activated.`); }),
    rollbackVersion: (profileKey, versionNumber) => void runAction(async () => { await api.rollbackVersion(profileKey, versionNumber); await refreshConfigurationProfiles(); notify(`Rolled back to version ${versionNumber}.`); }),
    cloneVersion: (profileKey, versionNumber) => void runAction(async () => { await api.cloneVersion(profileKey, versionNumber); await refreshConfigurationProfiles(); notify(`Version ${versionNumber} cloned as a new draft.`); }),
    exportVersion: (profileKey, versionNumber) => void runAction(async () => { await api.exportConfiguration(profileKey, versionNumber); notify(`Version ${versionNumber} exported.`); }),
  } : undefined;

  if (!sessionChecked) return <SessionRestorePage />;
  if (!signedIn) return <LoginPage onSignIn={handleLiveSignIn} notice={authNotice} />;
  if (user.mustChangePassword) return <ChangePasswordRequiredPage user={user} onChangePassword={changeRequiredPassword} onLogout={endSession} />;
  const selectedDetail = subjectDetails[selectedId];
  const selectedFields = selectedDetail ? fieldsFromApi(selectedDetail) : undefined;
  return <AppShell view={view} subjectParent={subjectParent} user={user} busy={busy} onNavigate={(next) => { if (next === 'subjects') setFilterSeed({}); navigate(next); }} onLogout={endSession}>
    {workspaceError ? <div className="workspace-alert" role="alert"><AlertTriangle size={19} /><div><strong>Request could not be completed</strong><p>{workspaceError}</p></div><button type="button" className="icon-button" aria-label="Dismiss" onClick={clearWorkspaceError}><X size={17} /></button></div> : null}
    {view === 'dashboard' ? <DashboardPage subjects={subjects} summary={dashboardSummary} canViewSync={hasPermission('sync:read')} onOpenSubjects={openSubjects} onOpenSubject={openSubject} onOpenSync={() => navigate('sync')} onRefresh={refreshLiveWorkspace} /> : null}
    {view === 'clinical' ? <ClinicalOnePage subjects={subjects} contract={stage1Contract} c1Status={c1Status} canViewSync={hasPermission('sync:read')} onOpenSubjects={openSubjects} onOpenProvenance={() => navigate('provenance')} onOpenSync={() => navigate('sync')} onOpenSubject={(subject) => openSubject(subject, 'clinical')} /> : null}
    {view === 'subjects' ? <SubjectsPage key={JSON.stringify(filterSeed)} subjects={subjects} configuredResult={configuredSubjectResult} savedResult={savedSubjectResult} seed={filterSeed} profiles={filterProfiles} personalSavedFilters={personalSavedFilters} canExport={hasPermission('export:read')} canManageSavedFilters={hasPermission('saved-filter:manage')} onRunConfiguredFilter={applyConfiguredFilterResults} onApplySavedFilter={applyPersonalSavedFilter} onCreateSavedFilter={createPersonalSavedFilter} onDeleteSavedFilter={deletePersonalSavedFilter} onExportSavedFilter={exportPersonalSavedFilter} onOpenSubject={openSubject} onExport={(current) => void runAction(async () => { await api.exportSubjectSelection(current.map((subject) => subject.id)); notify(`${current.length} current subject result${current.length === 1 ? '' : 's'} exported.`); })} /> : null}
    {view === 'filters' ? <FiltersPage profiles={filterProfiles} setProfiles={setFilterProfiles} canManage={hasPermission('config:manage')} liveActions={liveFilterActions} onApply={openSubjects} onNotify={notify} /> : null}
    {view === 'provenance' ? <FieldProvenancePage subjects={subjects} contract={stage1Contract} /> : null}
    {view === 'sync' ? <ClinicalSyncPage jobs={jobs} status={c1Status} contract={stage1Contract} runs={c1Runs} canTrigger={hasPermission('sync:trigger')} canViewJobs={hasPermission('import:manage')} canManageSchedule={hasPermission('sync:manage')} onSync={triggerSync} onRetry={retrySync} onReprocess={reprocessSync} onOpenJobs={() => navigate('jobs')} onRefresh={refreshLiveWorkspace} onSchedule={updateSchedule} /> : null}
    {view === 'subject' && selectedSubject ? <SubjectDetailPage subject={selectedSubject} fields={selectedFields} sensitiveProfile={subjectSensitiveProfiles[selectedId]} reports={subjectReports[selectedId]} audit={subjectAudits[selectedId]} tab={subjectTab} canViewSensitive={hasPermission('subject:sensitive:read')} canEditNsc={hasPermission('subject:write')} canRebuildReports={hasPermission('report:manage')} onTab={setSubjectTab} onBack={() => navigate(subjectParent)} onAssignNsc={() => setNscOpen(true)} onRebuildReports={rebuildReports} /> : null}
    {view === 'imports' ? <ImportsPage batches={batches} onQueue={queueImport} onOpenJobs={() => { navigate('jobs'); refreshJobs(); }} onRefresh={refreshImports} /> : null}
    {view === 'jobs' ? <JobsPage jobs={jobs} canRecalculate={hasPermission('status:manage')} onOpenJob={openJobDetails} onRetry={retryJob} onRecalculate={queueRecalculation} onRefresh={refreshJobs} /> : null}
    {view === 'configuration' ? <ConfigurationPage status={c1Status} contract={stage1Contract} credentialStatus={c1CredentialStatus} canManageSchedule={hasPermission('sync:manage')} onSaveSchedule={updateSchedule} onSaveCredentials={saveClinicalOneCredentials} onDiscoverCredentials={discoverClinicalOneCredentials} onClearCredentials={clearClinicalOneCredentials} /> : null}
    {view === 'users' ? <UserAdministrationPage users={managedUsers} currentUser={user} busy={busy} actions={userAdministrationActions} /> : null}
    {view === 'audit' ? <AuditPage entries={auditEntries} onRefresh={refreshAudit} /> : null}
    {view === 'system' ? <SystemPage health={health} operations={operationalStatus} c1Status={c1Status} contract={stage1Contract} auditEntries={auditEntries} onRefresh={refreshHealth} /> : null}
    {nscOpen && selectedSubject ? <NscModal subject={selectedSubject} onClose={() => setNscOpen(false)} onSave={saveNsc} /> : null}
    {toast ? <div className="toast-region"><div className="toast toast--success" role="status"><CheckCircle2 size={19} /><span>{toast}</span></div></div> : null}
  </AppShell>;
}
