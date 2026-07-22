import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Download, Search, SlidersHorizontal, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiDownload, apiRequest, queryString } from '../api/client';
import type {
  ConfigurationFilter,
  ConfigurationProfile,
  Pagination,
  Subject,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  PaginationControl,
  StatusBadge,
  formatDate,
  formatDateTime,
  humanize,
} from '../components/ui';

type SubjectResponse = {
  configuration?: { profileKey: string; versionNumber: number; checksum: string };
  data: Subject[];
  pagination: Pagination;
};

export function SubjectsPage() {
  const [params, setParams] = useSearchParams();
  const [searchDraft, setSearchDraft] = useState(params.get('search') ?? '');
  const { hasPermission } = useAuth();
  const { notify } = useToast();
  const page = Number(params.get('page') ?? 1);
  const pageSize = Number(params.get('pageSize') ?? 25);
  const sortBy = params.get('sortBy') ?? 'subjectNumber';
  const sortOrder = params.get('sortOrder') ?? 'asc';
  const profileKey = params.get('profile') ?? '';
  const configuredMode = Boolean(profileKey && hasPermission('config:read'));
  const query = Object.fromEntries(params.entries());

  const configurationProfiles = useQuery({
    queryKey: ['configurations'],
    queryFn: () => apiRequest<ConfigurationProfile[]>('/configurations'),
    enabled: hasPermission('config:read'),
  });
  const configuredProfile = useQuery({
    queryKey: ['configuration-profile', profileKey],
    queryFn: () =>
      apiRequest<ConfigurationProfile>(`/configurations/${encodeURIComponent(profileKey)}`),
    enabled: configuredMode,
  });
  const configuredFilters =
    configuredProfile.data?.activeVersion?.filters
      ?.filter((filter) => filter.isEnabled)
      .sort((a, b) => a.displayOrder - b.displayOrder || a.key.localeCompare(b.key)) ?? [];

  const subjects = useQuery({
    queryKey: ['subjects', configuredMode ? 'configured' : 'standard', params.toString()],
    queryFn: () =>
      configuredMode
        ? apiRequest<SubjectResponse>(
            `/configurations/${encodeURIComponent(profileKey)}/query/subjects`,
            {
              method: 'POST',
              body: JSON.stringify({
                filters: configuredFilterValues(configuredFilters, params),
                page,
                pageSize,
                sortBy,
                sortOrder,
              }),
            },
          )
        : apiRequest<SubjectResponse>(
            `/subjects${queryString({ ...query, page, pageSize })}`,
          ),
    enabled: !configuredMode || Boolean(configuredProfile.data),
  });

  const updateParam = (key: string, value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setParams(next);
  };

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    updateParam('search', searchDraft.trim());
  };

  const sort = (field: string) => {
    const next = new URLSearchParams(params);
    next.set('sortBy', field);
    next.set('sortOrder', sortBy === field && sortOrder === 'asc' ? 'desc' : 'asc');
    next.set('page', '1');
    setParams(next);
  };

  const clear = () => {
    setSearchDraft('');
    setParams({
      ...(configuredMode ? { profile: profileKey } : {}),
      page: '1',
      pageSize: String(pageSize),
      sortBy: 'subjectNumber',
      sortOrder: 'asc',
    });
  };

  const selectProfile = (key: string) => {
    setSearchDraft('');
    setParams({
      ...(key ? { profile: key } : {}),
      page: '1',
      pageSize: String(pageSize),
      sortBy: 'subjectNumber',
      sortOrder: 'asc',
    });
  };

  const exportSubjects = async () => {
    try {
      const exportParams = new URLSearchParams(params);
      exportParams.delete('page');
      exportParams.delete('pageSize');
      await apiDownload(`/export/subjects?${exportParams.toString()}`, 'zero2-subjects.csv');
      notify('Subject export downloaded.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Export failed.', 'error');
    }
  };

  const activeFilters = configuredMode
    ? [...params.keys()].some((key) => key.startsWith('filter_'))
    : ['search', 'site', 'status', 'trafficLight', 'showHidden'].some((key) =>
        params.has(key),
      );

  return (
    <div className="page">
      <PageHeader
        eyebrow="Stage 1 monitoring"
        title="Subjects"
        description="Search, filter and review the current projected subject state."
        actions={
          hasPermission('export:read') && !configuredMode ? (
            <button type="button" className="button button--secondary" onClick={exportSubjects}>
              <Download size={17} /> Export filtered CSV
            </button>
          ) : undefined
        }
      />
      {hasPermission('config:read') ? (
        <section className="profile-selector" aria-label="Subject filter source">
          <SlidersHorizontal size={19} aria-hidden="true" />
          <label>
            Filter source
            <select
              value={profileKey}
              onChange={(event) => selectProfile(event.target.value)}
              disabled={configurationProfiles.isLoading}
            >
              <option value="">Standard subject search</option>
              {configurationProfiles.data?.map((profile) => (
                <option key={profile.key} value={profile.key}>
                  {profile.name}{profile.activeVersion ? ` · active v${profile.activeVersion.versionNumber}` : ' · no active version'}
                </option>
              ))}
            </select>
          </label>
          <p>
            {configuredMode
              ? 'Controls below come from the selected active, validated configuration version.'
              : 'Use the standard fixed search or select a project-controlled filter profile.'}
          </p>
        </section>
      ) : null}
      {configurationProfiles.error ? (
        <ErrorState
          title="Filter profiles unavailable"
          error={configurationProfiles.error}
          onRetry={() => void configurationProfiles.refetch()}
        />
      ) : null}
      {!configuredMode ? <section className="filter-panel" aria-label="Subject filters">
        <form onSubmit={submitSearch} className="search-field">
          <label htmlFor="subject-search">Search subjects</label>
          <div>
            <Search size={18} aria-hidden="true" />
            <input
              id="subject-search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="ZERO ID, C1 ID, site or NSC"
            />
            <button type="submit" className="button button--primary">Search</button>
          </div>
        </form>
        <label>
          Site
          <input
            value={params.get('site') ?? ''}
            onChange={(event) => updateParam('site', event.target.value.trim())}
            placeholder="e.g. Z08"
          />
        </label>
        <label>
          Overall status
          <select value={params.get('status') ?? ''} onChange={(event) => updateParam('status', event.target.value)}>
            <option value="">All statuses</option>
            <option value="OVERDUE">Overdue</option>
            <option value="MISSING">Missing</option>
            <option value="PENDING">Pending</option>
            <option value="COMPLETE">Complete</option>
            <option value="NOT_APPLICABLE">Not applicable</option>
          </select>
        </label>
        <label>
          Traffic light
          <select
            value={params.get('trafficLight') ?? ''}
            onChange={(event) => updateParam('trafficLight', event.target.value)}
          >
            <option value="">All lights</option>
            <option value="RED">Red</option>
            <option value="AMBER">Amber</option>
            <option value="GREEN">Green</option>
            <option value="GREY">Grey</option>
          </select>
        </label>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={params.get('showHidden') === 'true'}
            onChange={(event) => updateParam('showHidden', event.target.checked ? 'true' : undefined)}
          />
          Include hidden subjects
        </label>
        {activeFilters ? (
          <button type="button" className="button button--ghost filter-clear" onClick={clear}>
            <X size={16} /> Clear filters
          </button>
        ) : null}
      </section> : null}
      {configuredMode && configuredProfile.isLoading ? <LoadingState label="Loading configured filters" /> : null}
      {configuredMode && configuredProfile.error ? (
        <ErrorState
          title="Configured filters unavailable"
          error={configuredProfile.error}
          onRetry={() => void configuredProfile.refetch()}
        />
      ) : null}
      {configuredMode && configuredProfile.data ? (
        <ConfiguredFilterPanel
          filters={configuredFilters}
          params={params}
          onChange={updateParam}
          onClear={clear}
          hasValues={activeFilters}
        />
      ) : null}
      {subjects.isLoading ? <LoadingState label="Loading subjects" /> : null}
      {subjects.error ? <ErrorState error={subjects.error} onRetry={() => void subjects.refetch()} /> : null}
      {subjects.data && subjects.data.data.length === 0 ? (
        <EmptyState
          title={activeFilters ? 'No subjects match these filters' : 'No subjects are available'}
          description={
            activeFilters
              ? 'Clear one or more filters and try again.'
              : 'An authorised data manager can import a Clinical One Subject Data CSV.'
          }
          action={
            activeFilters ? <button className="button button--secondary" onClick={clear}>Clear filters</button> : undefined
          }
        />
      ) : null}
      {subjects.data && subjects.data.data.length > 0 ? (
        <section className="table-card" aria-labelledby="subjects-table-title">
          <div className="table-card__header">
            <div>
              <h2 id="subjects-table-title">Subject results</h2>
              <p>
                {subjects.data.pagination.total.toLocaleString('en-AU')} matching subjects
                {subjects.data.configuration
                  ? ` · ${subjects.data.configuration.profileKey} v${subjects.data.configuration.versionNumber}`
                  : ''}
              </p>
            </div>
            <label>
              Rows per page
              <select value={pageSize} onChange={(event) => updateParam('pageSize', event.target.value)}>
                <option value="10">10</option>
                <option value="25">25</option>
                <option value="50">50</option>
                <option value="100">100</option>
              </select>
            </label>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <SortableHeader label="Subject" field="subjectNumber" active={sortBy} direction={sortOrder} onSort={sort} />
                  <SortableHeader label="Site" field="site" active={sortBy} direction={sortOrder} onSort={sort} />
                  <SortableHeader label="Registered" field="registrationDate" active={sortBy} direction={sortOrder} onSort={sort} />
                  <th scope="col">NSC</th>
                  <th scope="col">Review due</th>
                  <SortableHeader label="Overall status" field="overallStatus" active={sortBy} direction={sortOrder} onSort={sort} />
                  <th scope="col">Traffic light</th>
                  <SortableHeader label="Last synced" field="lastSyncedAt" active={sortBy} direction={sortOrder} onSort={sort} />
                </tr>
              </thead>
              <tbody>
                {subjects.data.data.map((subject) => (
                  <tr key={subject.id} className={subject.isHidden ? 'row--muted' : ''}>
                    <td>
                      <Link
                        className="table-primary-link"
                        to={`/subjects/${subject.id}`}
                        state={{ from: `/subjects${params.size ? `?${params.toString()}` : ''}` }}
                      >
                        {subject.subjectNumber || subject.zeroId || 'Unnamed subject'}
                      </Link>
                      {subject.isHidden ? <small>Hidden</small> : null}
                    </td>
                    <td>{subject.siteCode ?? subject.site ?? '—'}</td>
                    <td>{formatDate(subject.registrationDate)}</td>
                    <td>{subject.nscAssignment ?? subject.nsc ?? '—'}</td>
                    <td>{formatDate(subject.centralReviewDueDate)}</td>
                    <td><StatusBadge status={subject.overallStatus} /></td>
                    <td><StatusBadge status={subject.trafficLight} /></td>
                    <td>{formatDateTime(subject.lastSyncedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControl
            pagination={subjects.data.pagination}
            onPageChange={(nextPage) => updateParam('page', String(nextPage))}
          />
        </section>
      ) : null}
    </div>
  );
}

function ConfiguredFilterPanel({
  filters,
  params,
  onChange,
  onClear,
  hasValues,
}: {
  filters: ConfigurationFilter[];
  params: URLSearchParams;
  onChange: (key: string, value?: string) => void;
  onClear: () => void;
  hasValues: boolean;
}) {
  return (
    <section className="configured-filter-panel" aria-labelledby="configured-filter-title">
      <div className="configured-filter-panel__header">
        <div>
          <h2 id="configured-filter-title">Configured subject filters</h2>
          <p>Only enabled filters from the active immutable version are submitted.</p>
        </div>
        {hasValues ? (
          <button type="button" className="button button--ghost" onClick={onClear}>
            <X size={16} /> Clear configured filters
          </button>
        ) : null}
      </div>
      {filters.length ? (
        <div className="configured-filter-grid">
          {filters.map((filter) => (
            <ConfiguredFilterControl
              key={filter.key}
              filter={filter}
              params={params}
              onChange={onChange}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          title="No enabled filters"
          description="The active configuration version contains no enabled subject filters."
        />
      )}
    </section>
  );
}

function ConfiguredFilterControl({
  filter,
  params,
  onChange,
}: {
  filter: ConfigurationFilter;
  params: URLSearchParams;
  onChange: (key: string, value?: string) => void;
}) {
  const name = configuredFilterParam(filter.key);
  const raw = params.get(name) ?? '';
  const allowed = filter.allowedValues ?? filter.allowedValuesJson ?? [];
  const inputType = filter.valueType === 'DATE' ? 'date' : filter.valueType === 'NUMBER' ? 'number' : 'text';
  const description = filter.description ? <small>{filter.description}</small> : null;

  if (filter.operator === 'BETWEEN') {
    const fromName = `${name}_from`;
    const toName = `${name}_to`;
    return (
      <fieldset className="configured-filter configured-filter--range">
        <legend>{filter.label}</legend>
        {description}
        <div>
          <label>
            From
            <input
              type={inputType}
              value={params.get(fromName) ?? ''}
              onChange={(event) => onChange(fromName, event.target.value)}
            />
          </label>
          <label>
            To
            <input
              type={inputType}
              value={params.get(toName) ?? ''}
              onChange={(event) => onChange(toName, event.target.value)}
            />
          </label>
        </div>
      </fieldset>
    );
  }

  if (filter.operator === 'IN' && allowed.length) {
    const selected = new Set(raw.split(',').filter(Boolean));
    const toggle = (value: string, checked: boolean) => {
      if (checked) selected.add(value);
      else selected.delete(value);
      onChange(name, [...selected].join(','));
    };
    return (
      <fieldset className="configured-filter">
        <legend>{filter.label}</legend>
        {description}
        <div className="configured-filter__options">
          {allowed.map((option) => {
            const value = String(option);
            return (
              <label className="checkbox-field" key={value}>
                <input
                  type="checkbox"
                  checked={selected.has(value)}
                  onChange={(event) => toggle(value, event.target.checked)}
                />
                {humanize(value)}
              </label>
            );
          })}
        </div>
      </fieldset>
    );
  }

  if (filter.valueType === 'BOOLEAN') {
    return (
      <label className="configured-filter">
        {filter.label}
        {description}
        <select value={raw} onChange={(event) => onChange(name, event.target.value)}>
          <option value="">Any value</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      </label>
    );
  }

  if (filter.operator === 'EQUALS' && allowed.length) {
    return (
      <label className="configured-filter">
        {filter.label}
        {description}
        <select value={raw} onChange={(event) => onChange(name, event.target.value)}>
          <option value="">Any value</option>
          {allowed.map((option) => (
            <option key={String(option)} value={String(option)}>{humanize(String(option))}</option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <label className="configured-filter">
      {filter.label}
      {description}
      <input
        type={inputType}
        value={raw}
        onChange={(event) => onChange(name, event.target.value)}
        placeholder={filter.operator === 'IN' ? 'Comma-separated values' : undefined}
      />
    </label>
  );
}

function configuredFilterParam(key: string) {
  return `filter_${key}`;
}

export function configuredFilterValues(filters: ConfigurationFilter[], params: URLSearchParams) {
  return filters.flatMap((filter) => {
    const name = configuredFilterParam(filter.key);
    if (filter.operator === 'BETWEEN') {
      const from = params.get(`${name}_from`)?.trim();
      const to = params.get(`${name}_to`)?.trim();
      return from && to ? [{ key: filter.key, value: [from, to] }] : [];
    }
    const raw = params.get(name)?.trim();
    if (!raw) return [];
    const value = filter.operator === 'IN'
      ? raw.split(',').map((item) => item.trim()).filter(Boolean)
      : raw;
    return [{ key: filter.key, value }];
  });
}

function SortableHeader({
  label,
  field,
  active,
  direction,
  onSort,
}: {
  label: string;
  field: string;
  active: string;
  direction: string;
  onSort: (field: string) => void;
}) {
  return (
    <th scope="col" aria-sort={active === field ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="sort-button" onClick={() => onSort(field)}>
        {label}
        {active === field ? direction === 'asc' ? <ArrowUp size={14} /> : <ArrowDown size={14} /> : null}
      </button>
    </th>
  );
}
