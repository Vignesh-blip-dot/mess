import React, { useEffect, useState } from 'react';
import { localDate } from '../lib/dailySheet';
import { getSupabase } from '../lib/supabase';

type EditorConfig = { editor_id: string | null; eligible: { id: string; name: string }[] };

function asEditorConfig(data: unknown): EditorConfig {
  const value = data as Partial<EditorConfig> | null;
  if (!value || (value.editor_id !== null && typeof value.editor_id !== 'string') ||
    !Array.isArray(value.eligible) || !value.eligible.every((p) => p && typeof p.id === 'string' && typeof p.name === 'string')) {
    throw new Error('The editor assignment response was incomplete. Reload and try again.');
  }
  return value as EditorConfig;
}

export function DesignatedEditorPanel({ revision }: { revision: number }) {
  const thisMonth = localDate().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [config, setConfig] = useState<EditorConfig | null>(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setConfig(null);
    setSelected('');
    if (!month) return;
    (async () => {
      try {
        const { data, error } = await getSupabase().rpc('get_designated_editor', { p_month_start: month + '-01' });
        if (error) throw error;
        if (!active) return;
        const result = asEditorConfig(data);
        setConfig(result);
        setSelected(result.editor_id ?? '');
      } catch {
        if (active) setError('Could not load the editor assignment. Check the connection and retry.');
      }
    })();
    return () => { active = false; };
  }, [month, revision, reload]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!config || !month || busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const { data, error } = await getSupabase().rpc('set_designated_editor', {
        p_month_start: month + '-01',
        p_editor_id: selected || null,
        p_expected_editor_id: config.editor_id,
      });
      if (error) {
        if (error.code === '40001') setReload((n) => n + 1);
        throw error;
      }
      const result = asEditorConfig(data);
      setConfig(result);
      setSelected(result.editor_id ?? '');
      setNotice(result.editor_id ? 'Designated editor saved.' : 'No coordinator has edit access for this month.');
    } catch (error) {
      const message = typeof error === 'object' && error !== null && 'message' in error
        ? String(error.message) : 'Could not save the designated editor.';
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  const editor = config?.eligible.find((candidate) => candidate.id === config?.editor_id);
  return (
    <section aria-labelledby="editor-panel-title" className="bg-white border border-[#e4e1d8] rounded-xl p-4 sm:p-5">
      <h3 id="editor-panel-title" className="font-serif text-base font-bold text-[#111815]">Designated editor</h3>
      <p className="text-sm text-[#55605b] mt-1">
        Only one assigned coordinator can edit during their duty dates. Other coordinators can view stock and reports. Changing the editor does not change existing entries.
      </p>
      <form onSubmit={save} className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex flex-col gap-1 text-xs font-semibold text-[#111815]">
          Editor month
          <input id="editor-month" type="month" min={thisMonth} required value={month} disabled={busy}
            onChange={(event) => {setError('');setNotice('');setConfig(null);setMonth(event.target.value);}}
            className="px-3 py-2 rounded-md border border-[#e4e1d8]" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-[#111815]">
          Coordinator who can edit
          <select id="designated-editor" value={selected} disabled={busy || !config} onChange={(event) => setSelected(event.target.value)}
            className="px-3 py-2 rounded-md border border-[#e4e1d8]">
            <option value="">No coordinator can edit</option>
            {config?.editor_id && !editor && <option value={config.editor_id} disabled>Previous editor is no longer eligible</option>}
            {config?.eligible.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
          </select>
        </label>
        <button type="submit" disabled={!config || busy || selected === (config?.editor_id ?? '')}
          className="px-3 py-2 rounded-md bg-[#163e2c] text-white text-sm font-semibold disabled:opacity-50">
          {busy ? 'Saving…' : 'Save designated editor'}
        </button>
      </form>
      {config && <p className="mt-2 text-xs text-[#55605b]">
        {editor ? `Selected: ${editor.name}. Edit access applies only during assigned duty dates.` : 'No eligible editor has been selected. Coordinators have view-only access.'}
      </p>}
      {notice && <p role="status" className="mt-2 text-sm text-[#163e2c]">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-[#163e2c]">{error} {!config && <button type="button"
        className="underline font-semibold" onClick={() => {setError('');setReload((n) => n + 1);}}>Retry</button>}</p>}
    </section>
  );
}
