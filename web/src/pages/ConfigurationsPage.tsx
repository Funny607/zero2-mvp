import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CopyPlus, Download, FileJson, ListFilter, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiDownload, apiRequest } from '../api/client';
import type {
  ConfigurationFilter,
  ConfigurationProfile,
  ConfigurationVersion,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';
import {
  DefinitionList,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
  StatusBadge,
  formatDateTime,
} from '../components/ui';

type ModalState =
  | { type: 'create-profile' }
  | { type: 'import-json' }
  | { type: 'filter'; filter?: ConfigurationFilter }
  | null;

export function ConfigurationsPage() {
  const { hasPermission } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [profileKey, setProfileKey] = useState<string | null>(null);
  const [versionNumber, setVersionNumber] = useState<number | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const profiles = useQuery({
    queryKey: ['configurations'],
    queryFn: () => apiRequest<ConfigurationProfile[]>('/configurations'),
    enabled: hasPermission('config:read'),
  });
  const profile = useQuery({
    queryKey: ['configuration-profile', profileKey],
    queryFn: () => apiRequest<ConfigurationProfile>(`/configurations/${profileKey}`),
    enabled: Boolean(profileKey),
  });
  const version = useQuery({
    queryKey: ['configuration-version', profileKey, versionNumber],
    queryFn: () => apiRequest<ConfigurationVersion>(`/configurations/${profileKey}/versions/${versionNumber}`),
    enabled: Boolean(profileKey && versionNumber),
  });

  useEffect(() => {
    if (!profileKey && profiles.data?.length) setProfileKey(profiles.data[0].key);
  }, [profileKey, profiles.data]);

  useEffect(() => {
    if (!profile.data) return;
    const active = profile.data.activeVersion?.versionNumber;
    const first = profile.data.versions?.[0]?.versionNumber;
    setVersionNumber((current) =>
      current && profile.data.versions?.some((item) => item.versionNumber === current)
        ? current
        : active ?? first ?? null,
    );
  }, [profile.data]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['configurations'] });
    await queryClient.invalidateQueries({ queryKey: ['configuration-profile', profileKey] });
    await queryClient.invalidateQueries({ queryKey: ['configuration-version', profileKey] });
  };

  const lifecycle = useMutation({
    mutationFn: ({ action, target }: { action: 'validate' | 'activate' | 'rollback' | 'clone'; target: number }) => {
      if (!profileKey) throw new Error('Select a profile first.');
      if (action === 'rollback') return apiRequest(`/configurations/${profileKey}/rollback`, { method: 'POST', body: JSON.stringify({ versionNumber: target }) });
      if (action === 'clone') return apiRequest(`/configurations/${profileKey}/versions`, { method: 'POST', body: JSON.stringify({ sourceVersion: target }) });
      return apiRequest(`/configurations/${profileKey}/versions/${target}/${action}`, { method: 'POST', body: JSON.stringify({}) });
    },
    onSuccess: async (result, variables) => {
      notify(`Configuration ${variables.action} completed.`, 'success');
      await refresh();
      if (
        variables.action === 'clone' &&
        result &&
        typeof result === 'object' &&
        typeof (result as ConfigurationVersion).versionNumber === 'number'
      ) {
        setVersionNumber((result as ConfigurationVersion).versionNumber);
      }
    },
    onError: (error) => notify(error instanceof Error ? error.message : 'Configuration action failed.', 'error'),
  });

  const deleteFilter = useMutation({
    mutationFn: (key: string) => apiRequest(`/configurations/${profileKey}/versions/${versionNumber}/filters/${key}`, { method: 'DELETE' }),
    onSuccess: async () => { notify('Filter deleted from the draft.', 'success'); await refresh(); },
    onError: (error) => notify(error instanceof Error ? error.message : 'Filter deletion failed.', 'error'),
  });

  if (!hasPermission('config:read')) {
    return <div className="page"><PageHeader title="Configuration" /><ErrorState error={new Error('Your role is not authorised to read configuration profiles.')} title="Access restricted" /></div>;
  }

  const selectedVersion = version.data;
  return (
    <div className="page">
      <PageHeader
        eyebrow="Project-controlled filters"
        title="Configuration"
        description="Manage versioned, validated filter definitions without exposing raw database fields."
        actions={
          hasPermission('config:manage') ? (
            <div className="button-row">
              <button className="button button--secondary" onClick={() => setModal({ type: 'import-json' })}><FileJson size={17} /> Import JSON</button>
              <button className="button button--primary" onClick={() => setModal({ type: 'create-profile' })}><Plus size={17} /> New profile</button>
            </div>
          ) : undefined
        }
      />
      {profiles.isLoading ? <LoadingState label="Loading configuration profiles" /> : null}
      {profiles.error ? <ErrorState error={profiles.error} onRetry={() => void profiles.refetch()} /> : null}
      {profiles.data?.length === 0 ? <EmptyState title="No configuration profiles" description="An administrator can create a profile manually or import an approved schema 1.0 JSON document." /> : null}
      {profiles.data?.length ? (
        <div className="configuration-layout">
          <aside className="configuration-list" aria-label="Configuration profiles">
            <h2>Profiles</h2>
            {profiles.data.map((item) => (
              <button key={item.key} className={profileKey === item.key ? 'configuration-list__item configuration-list__item--active' : 'configuration-list__item'} onClick={() => { setProfileKey(item.key); setVersionNumber(null); }}>
                <strong>{item.name}</strong><span>{item.key}</span><small>{item.activeVersion ? `Active v${item.activeVersion.versionNumber}` : 'No active version'} · {item._count?.versions ?? 0} versions</small>
              </button>
            ))}
          </aside>
          <section className="configuration-content">
            {profile.isLoading ? <LoadingState label="Loading profile" /> : null}
            {profile.error ? <ErrorState error={profile.error} onRetry={() => void profile.refetch()} /> : null}
            {profile.data ? (
              <>
                <div className="section-toolbar">
                  <div><span className="eyebrow">{profile.data.key}</span><h2>{profile.data.name}</h2><p>{profile.data.description || 'No profile description.'}</p></div>
                  <div className="button-row">
                    {profile.data.activeVersion && hasPermission('subject:read') ? <Link className="button button--secondary" to={`/subjects?profile=${profile.data.key}`}><ListFilter size={16} /> Use active filters</Link> : null}
                    <button className="button button--secondary" onClick={() => apiDownload(`/configurations/${profile.data!.key}/export${versionNumber ? `?version=${versionNumber}` : ''}`, `${profile.data!.key}.json`).catch((error) => notify(error.message, 'error'))}><Download size={16} /> Export selected version</button>
                  </div>
                </div>
                <div className="version-strip" role="list" aria-label="Configuration versions">
                  {profile.data.versions?.map((item) => <button role="listitem" key={item.versionNumber} className={versionNumber === item.versionNumber ? 'version-chip version-chip--active' : 'version-chip'} onClick={() => setVersionNumber(item.versionNumber)}><strong>v{item.versionNumber}</strong><StatusBadge status={item.status} /></button>)}
                </div>
                {version.isLoading ? <LoadingState label="Loading version" /> : null}
                {version.error ? <ErrorState error={version.error} onRetry={() => void version.refetch()} /> : null}
                {selectedVersion ? (
                  <div className="stack">
                    <section className="version-summary">
                      <DefinitionList items={[{ label: 'Lifecycle', value: <StatusBadge status={selectedVersion.status} /> },{ label: 'Schema', value: selectedVersion.schemaVersion },{ label: 'Checksum', value: <code>{selectedVersion.checksum.slice(0, 16)}…</code> },{ label: 'Updated', value: formatDateTime(selectedVersion.updatedAt) }]} />
                      {hasPermission('config:manage') ? <div className="card-actions">
                        {selectedVersion.status === 'DRAFT' ? <button className="button button--secondary" onClick={() => lifecycle.mutate({ action: 'validate', target: selectedVersion.versionNumber })}><CheckCircle2 size={16} /> Validate draft</button> : null}
                        {selectedVersion.status === 'VALIDATED' ? <button className="button button--primary" onClick={() => lifecycle.mutate({ action: 'activate', target: selectedVersion.versionNumber })}><CheckCircle2 size={16} /> Activate version</button> : null}
                        {selectedVersion.status === 'RETIRED' ? <button className="button button--secondary" onClick={() => lifecycle.mutate({ action: 'rollback', target: selectedVersion.versionNumber })}>Rollback to this version</button> : null}
                        {selectedVersion.status !== 'DRAFT' ? <button className="button button--secondary" onClick={() => lifecycle.mutate({ action: 'clone', target: selectedVersion.versionNumber })}><CopyPlus size={16} /> Clone as draft</button> : null}
                      </div> : null}
                    </section>
                    {selectedVersion.validationJson ? <details className="validation-report"><summary>Validation report</summary><pre>{JSON.stringify(selectedVersion.validationJson, null, 2)}</pre></details> : null}
                    <section className="table-card">
                      <div className="table-card__header"><div><h3>Filter definitions</h3><p>Only approved built-in or typed projection fields can be queried.</p></div>{selectedVersion.status === 'DRAFT' && hasPermission('config:manage') ? <button className="button button--primary" onClick={() => setModal({ type: 'filter' })}><Plus size={16} /> Add filter</button> : null}</div>
                      {selectedVersion.filters?.length ? <div className="table-scroll"><table><thead><tr><th>Filter</th><th>Source</th><th>Operator</th><th>Value type</th><th>Enabled</th><th>Order</th>{selectedVersion.status === 'DRAFT' && hasPermission('config:manage') ? <th>Actions</th> : null}</tr></thead><tbody>{selectedVersion.filters.map((filter) => <tr key={filter.key}><td><strong>{filter.label}</strong><small>{filter.key}</small></td><td>{filter.sourceKind}<small>{filter.stageKey ? `${filter.stageKey}.` : ''}{filter.fieldKey}</small></td><td>{filter.operator}</td><td>{filter.valueType}</td><td>{filter.isEnabled ? 'Yes' : 'No'}</td><td>{filter.displayOrder}</td>{selectedVersion.status === 'DRAFT' && hasPermission('config:manage') ? <td><div className="table-actions"><button className="icon-button" aria-label={`Edit ${filter.label}`} onClick={() => setModal({ type: 'filter', filter })}><Pencil size={16} /></button><button className="icon-button icon-button--danger" aria-label={`Delete ${filter.label}`} onClick={() => { if (window.confirm(`Delete filter “${filter.label}” from this draft?`)) deleteFilter.mutate(filter.key); }}><Trash2 size={16} /></button></div></td> : null}</tr>)}</tbody></table></div> : <EmptyState title="No filters in this version" description={selectedVersion.status === 'DRAFT' ? 'Add filters manually or import an approved JSON document.' : 'This immutable version contains no filter definitions.'} />}
                    </section>
                  </div>
                ) : null}
              </>
            ) : null}
          </section>
        </div>
      ) : null}
      {modal?.type === 'create-profile' ? <CreateProfileModal onClose={() => setModal(null)} onSaved={async (key) => { await refresh(); setProfileKey(key); setModal(null); }} /> : null}
      {modal?.type === 'import-json' ? <ImportJsonModal onClose={() => setModal(null)} onSaved={async (key) => { await refresh(); setProfileKey(key); setModal(null); }} /> : null}
      {modal?.type === 'filter' && profileKey && versionNumber ? <FilterModal profileKey={profileKey} versionNumber={versionNumber} existing={modal.filter} onClose={() => setModal(null)} onSaved={async () => { await refresh(); setModal(null); }} /> : null}
    </div>
  );
}

function CreateProfileModal({ onClose, onSaved }: { onClose: () => void; onSaved: (key: string) => Promise<void> }) {
  const { notify } = useToast();
  const [key, setKey] = useState(''); const [name, setName] = useState(''); const [description, setDescription] = useState('');
  const mutation = useMutation({ mutationFn: () => apiRequest<ConfigurationVersion>('/configurations/profiles', { method: 'POST', body: JSON.stringify({ key, name, description: description || undefined }) }), onSuccess: async () => { notify('Configuration profile created.', 'success'); await onSaved(key); }, onError: (error) => notify(error instanceof Error ? error.message : 'Profile creation failed.', 'error') });
  return <Modal title="Create configuration profile" onClose={onClose} footer={<><button className="button button--ghost" onClick={onClose}>Cancel</button><button type="submit" form="create-profile" className="button button--primary" disabled={mutation.isPending}>Create profile</button></>}><form id="create-profile" className="form-stack" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}><label>Profile key<input value={key} onChange={(event) => setKey(event.target.value.toLowerCase())} pattern="[a-z][a-z0-9_-]{0,63}" placeholder="subject-dashboard" required /></label><label>Name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={200} required /></label><label>Description<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} maxLength={2000} /></label></form></Modal>;
}

function ImportJsonModal({ onClose, onSaved }: { onClose: () => void; onSaved: (key: string) => Promise<void> }) {
  const { notify } = useToast(); const [document, setDocument] = useState<Record<string, unknown> | null>(null); const [fileName, setFileName] = useState('');
  const mutation = useMutation({ mutationFn: () => { if (!document) throw new Error('Choose a JSON document first.'); return apiRequest<ConfigurationVersion>('/configurations/import', { method: 'POST', body: JSON.stringify(document) }); }, onSuccess: async () => { const key = (document?.profile as { key?: string })?.key; notify('Configuration JSON imported as a draft.', 'success'); await onSaved(key ?? ''); }, onError: (error) => notify(error instanceof Error ? error.message : 'JSON import failed.', 'error') });
  const choose = async (file?: File) => { if (!file) return; try { const parsed = JSON.parse(await file.text()) as Record<string, unknown>; setDocument(parsed); setFileName(file.name); } catch { setDocument(null); notify('The selected file is not valid JSON.', 'error'); } };
  return <Modal title="Import configuration JSON" onClose={onClose} footer={<><button className="button button--ghost" onClick={onClose}>Cancel</button><button className="button button--primary" onClick={() => mutation.mutate()} disabled={!document || mutation.isPending}>Import as draft</button></>}><div className="form-stack"><label className="drop-zone"><FileJson size={28} /><strong>{fileName || 'Choose a schema 1.0 JSON document'}</strong><span>Import never activates a version automatically.</span><input type="file" accept="application/json,.json" onChange={(event) => void choose(event.target.files?.[0])} /></label>{document ? <pre className="json-preview">{JSON.stringify(document, null, 2)}</pre> : null}</div></Modal>;
}

function FilterModal({ profileKey, versionNumber, existing, onClose, onSaved }: { profileKey: string; versionNumber: number; existing?: ConfigurationFilter; onClose: () => void; onSaved: () => Promise<void> }) {
  const { notify } = useToast();
  const [form, setForm] = useState({ key: existing?.key ?? '', label: existing?.label ?? '', description: existing?.description ?? '', sourceKind: existing?.sourceKind ?? 'BUILTIN', fieldKey: existing?.fieldKey ?? '', stageKey: existing?.stageKey ?? '', operator: existing?.operator ?? 'EQUALS', valueType: existing?.valueType ?? 'TEXT', allowedValues: JSON.stringify(existing?.allowedValues ?? existing?.allowedValuesJson ?? []), isEnabled: existing?.isEnabled ?? true, displayOrder: existing?.displayOrder ?? 0 });
  const payload = useMemo(() => { let allowedValues: unknown[] | null = null; try { const parsed = JSON.parse(form.allowedValues || '[]'); allowedValues = Array.isArray(parsed) && parsed.length ? parsed : null; } catch { allowedValues = null; } return { ...form, description: form.description || null, stageKey: form.sourceKind === 'PROJECTION' ? form.stageKey || 'stage1' : null, allowedValues, displayOrder: Number(form.displayOrder) }; }, [form]);
  const mutation = useMutation({ mutationFn: () => apiRequest(`/configurations/${profileKey}/versions/${versionNumber}/filters${existing ? `/${existing.key}` : ''}`, { method: existing ? 'PATCH' : 'POST', body: JSON.stringify(payload) }), onSuccess: async () => { notify(existing ? 'Filter updated.' : 'Filter added to draft.', 'success'); await onSaved(); }, onError: (error) => notify(error instanceof Error ? error.message : 'Filter save failed.', 'error') });
  const field = (key: keyof typeof form, value: string | boolean | number) => setForm((current) => ({ ...current, [key]: value }));
  const submit = (event: FormEvent) => { event.preventDefault(); try { const parsed = JSON.parse(form.allowedValues || '[]'); if (!Array.isArray(parsed)) throw new Error(); mutation.mutate(); } catch { notify('Allowed values must be a JSON array, for example ["RED", "AMBER"].', 'error'); } };
  return <Modal title={existing ? 'Edit draft filter' : 'Add draft filter'} onClose={onClose} footer={<><button className="button button--ghost" onClick={onClose}>Cancel</button><button className="button button--primary" type="submit" form="filter-form" disabled={mutation.isPending}>Save filter</button></>}><form id="filter-form" className="form-grid" onSubmit={submit}><label>Key<input value={form.key} onChange={(event) => field('key', event.target.value.toLowerCase())} pattern="[a-z][a-z0-9_-]{0,63}" required /></label><label>Label<input value={form.label} onChange={(event) => field('label', event.target.value)} maxLength={200} required /></label><label className="form-grid__wide">Description<textarea value={form.description} onChange={(event) => field('description', event.target.value)} rows={3} /></label><label>Source<select value={form.sourceKind} onChange={(event) => field('sourceKind', event.target.value)}><option value="BUILTIN">Built-in subject field</option><option value="PROJECTION">Typed projection</option></select></label><label>Field key<input value={form.fieldKey} onChange={(event) => field('fieldKey', event.target.value.toLowerCase())} required /></label>{form.sourceKind === 'PROJECTION' ? <label>Stage key<input value={form.stageKey} onChange={(event) => field('stageKey', event.target.value.toLowerCase())} placeholder="stage1" required /></label> : null}<label>Operator<select value={form.operator} onChange={(event) => field('operator', event.target.value)}>{['EQUALS','CONTAINS','IN','GTE','LTE','BETWEEN'].map((value) => <option key={value}>{value}</option>)}</select></label><label>Value type<select value={form.valueType} onChange={(event) => field('valueType', event.target.value)}>{['TEXT','DATE','NUMBER','BOOLEAN','STATUS'].map((value) => <option key={value}>{value}</option>)}</select></label><label>Display order<input type="number" min="0" max="100000" value={form.displayOrder} onChange={(event) => field('displayOrder', Number(event.target.value))} /></label><label className="form-grid__wide">Allowed values (JSON array)<textarea value={form.allowedValues} onChange={(event) => field('allowedValues', event.target.value)} rows={3} placeholder='["RED", "AMBER"]' /></label><label className="checkbox-field form-grid__wide"><input type="checkbox" checked={form.isEnabled} onChange={(event) => field('isEnabled', event.target.checked)} /> Enabled in this version</label></form></Modal>;
}
