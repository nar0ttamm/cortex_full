'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, ErrorState, Notice } from '../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { useWorkspace } from '../contexts/WorkspaceContext';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Agent = {
  agent_name: string;
  agent_gender: string;
  introduction: string;
  voice_style: string;
  languages: string[];
  default_language: string;
  sales_methodology: string;
  qualification_questions: { prompt?: string }[] | string[];
  objection_handling: { prompt?: string; response?: string }[];
  compliance_restrictions: string;
  instructions: string;
  handoff_policy: { enabled?: boolean };
};

const EMPTY: Agent = {
  agent_name: 'Priya', agent_gender: 'female', introduction: '', voice_style: 'warm', languages: ['hinglish', 'hindi', 'english'],
  default_language: 'hinglish', sales_methodology: '', qualification_questions: [], objection_handling: [],
  compliance_restrictions: '', instructions: '', handoff_policy: { enabled: true },
};

export default function AgentPage() {
  const { canManage } = useWorkspace();
  const [agent, setAgent] = useState<Agent>(EMPTY);
  const [questions, setQuestions] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void (async () => {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/agent`, { headers, cache: 'no-store' }).catch(() => null);
      const body = res ? await res.json().catch(() => ({})) : {};
      if (!res || !res.ok) { setError(body.error || 'Could not load the agent. Saving is off until it loads.'); return; }
      const a = {
        ...EMPTY,
        ...body.agent,
        objection_handling: (Array.isArray(body.agent?.objection_handling) ? body.agent.objection_handling : [])
          .map((o: { prompt?: string; response?: string } | string) => (typeof o === 'string' ? { prompt: o, response: '' } : o)),
        handoff_policy: body.agent?.handoff_policy || EMPTY.handoff_policy,
      };
      setAgent(a);
      setLoaded(true);
      const qs = Array.isArray(a.qualification_questions) ? a.qualification_questions : [];
      setQuestions(qs.map((q: { prompt?: string } | string) => (typeof q === 'string' ? q : q.prompt || '')).filter(Boolean).join('\n'));
    })();
  }, []);

  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaved(false);
    setError(null);
    setSaving(true);
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/agent`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          ...agent,
          languages: Array.from(new Set([...(agent.languages || []), agent.default_language])),
          objection_handling: (agent.objection_handling || []).filter((o) => (o.prompt || '').trim()),
          qualification_questions: questions.split('\n').map((q) => q.trim()).filter(Boolean),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error || 'Could not save'); return; }
      setAgent({ ...EMPTY, ...body.agent });
      setSaved(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof Agent, label: string, multiline = false) => (
    <label className="block text-sm">{label}
      {multiline ? (
        <textarea className="cf-input mt-1 w-full" rows={3} disabled={!canManage} value={String(agent[key] || '')} onChange={(e) => setAgent({ ...agent, [key]: e.target.value })} />
      ) : (
        <input className="cf-input mt-1 w-full" disabled={!canManage} value={String(agent[key] || '')} onChange={(e) => setAgent({ ...agent, [key]: e.target.value })} />
      )}
    </label>
  );

  return (
    <AppShell>
      <Page>
        <PageHeader title="AI agent" description="One AI salesperson for your whole workspace. Each campaign adds its own goal and offer when a call starts." />
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href="/knowledge" className="rounded-full border border-[var(--border)] px-3 py-1.5 font-medium text-[var(--fg)] hover:bg-[var(--bg-warm)]">Knowledge files the agent quotes</Link>
        </div>
        {error && <ErrorState message={error} onRetry={!loaded ? () => window.location.reload() : undefined} />}
        {saved && <Notice tone="success">Saved. New calls use these settings.</Notice>}
        <Section title="Identity">
          <div className="grid gap-3 sm:grid-cols-2">
            {field('agent_name', 'Name')}
            <label className="text-sm">Style
              <select className="cf-input mt-1 w-full" disabled={!canManage} value={agent.voice_style} onChange={(e) => setAgent({ ...agent, voice_style: e.target.value })}>
                <option value="warm">Warm</option>
                <option value="formal">Formal</option>
                <option value="concise">Concise</option>
              </select>
            </label>
            <label className="text-sm">Speaks as
              <select className="cf-input mt-1 w-full" disabled={!canManage} value={agent.agent_gender || 'female'} onChange={(e) => setAgent({ ...agent, agent_gender: e.target.value })}>
                <option value="female">A woman (Hindi uses feminine forms)</option>
                <option value="male">A man (Hindi uses masculine forms)</option>
                <option value="neutral">Neutral wording</option>
              </select>
            </label>
            <label className="text-sm">Default language
              <select className="cf-input mt-1 w-full" disabled={!canManage} value={agent.default_language} onChange={(e) => setAgent({ ...agent, default_language: e.target.value })}>
                <option value="hinglish">Hinglish</option>
                <option value="hindi">Hindi</option>
                <option value="english">English</option>
              </select>
            </label>
            <div className="sm:col-span-2">{field('introduction', 'Opening line (optional). Write {name} for the lead’s name and {company} for your business name.', true)}</div>
            <fieldset className="sm:col-span-2 text-sm">
              <legend>Languages the agent may switch to</legend>
              <div className="mt-1 flex flex-wrap gap-4">
                {[['hinglish', 'Hinglish'], ['hindi', 'Hindi'], ['english', 'English']].map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="accent-[var(--accent)]"
                      disabled={!canManage || key === agent.default_language}
                      checked={(agent.languages || []).includes(key) || key === agent.default_language}
                      onChange={(e) => {
                        const set = new Set(agent.languages || []);
                        if (e.target.checked) set.add(key); else set.delete(key);
                        setAgent({ ...agent, languages: Array.from(set) });
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <p className="mt-3 text-xs text-[var(--fg-muted)]">If a lead asks, the agent says it is an AI assistant and offers a call back from your team.</p>
        </Section>
        <Section title="How they sell">
          <div className="grid gap-3">
            {field('sales_methodology', 'How the agent should sell (tone, steps, what to push)', true)}
            <label className="text-sm">Questions to ask every lead, one per line
              <textarea className="cf-input mt-1 w-full" rows={4} disabled={!canManage} value={questions} onChange={(e) => setQuestions(e.target.value)} placeholder={'What is your budget?\nWhen do you want to move in?'} />
            </label>
            <div className="text-sm">
              <p>Answers to common objections</p>
              <p className="text-xs text-[var(--fg-muted)]">When a lead says something like this, the agent answers along these lines.</p>
              <div className="mt-2 space-y-2">
                {(agent.objection_handling || []).map((o, idx) => (
                  <div key={idx} className="grid gap-2 rounded-xl border border-[var(--border)] p-3 sm:grid-cols-[1fr_1.5fr_auto]">
                    <input className="cf-input" disabled={!canManage} placeholder="Lead says: It is too expensive" value={o.prompt || ''} onChange={(e) => {
                      const list = [...agent.objection_handling]; list[idx] = { ...list[idx], prompt: e.target.value }; setAgent({ ...agent, objection_handling: list });
                    }} />
                    <input className="cf-input" disabled={!canManage} placeholder="Agent answers: We have flexible payment plans…" value={o.response || ''} onChange={(e) => {
                      const list = [...agent.objection_handling]; list[idx] = { ...list[idx], response: e.target.value }; setAgent({ ...agent, objection_handling: list });
                    }} />
                    {canManage && (
                      <button type="button" className="text-xs text-red-600 dark:text-red-400" onClick={() => setAgent({ ...agent, objection_handling: agent.objection_handling.filter((_, i) => i !== idx) })}>Remove</button>
                    )}
                  </div>
                ))}
                {canManage && (agent.objection_handling || []).length < 20 && (
                  <button type="button" className="cf-btn-secondary !px-3 !py-1.5 text-xs" onClick={() => setAgent({ ...agent, objection_handling: [...(agent.objection_handling || []), { prompt: '', response: '' }] })}>Add an objection</button>
                )}
              </div>
            </div>
            {field('compliance_restrictions', 'Things the agent must never say or promise', true)}
            {field('instructions', 'Other instructions for every call', true)}
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1 accent-[var(--accent)]"
                disabled={!canManage}
                checked={agent.handoff_policy?.enabled !== false}
                onChange={(e) => setAgent({ ...agent, handoff_policy: { ...(agent.handoff_policy || {}), enabled: e.target.checked } })}
              />
              <span>Offer a call back from a person when the lead asks for one, haggles on price, or is ready to buy.</span>
            </label>
          </div>
          {canManage ? (
            <button type="button" className="cf-btn-primary mt-4" disabled={saving || !loaded} onClick={() => void save()}>{saving ? 'Saving…' : 'Save agent'}</button>
          ) : (
            <p className="mt-4 text-xs text-[var(--fg-muted)]">Only admins and managers can change the agent.</p>
          )}
        </Section>
      </Page>
    </AppShell>
  );
}
