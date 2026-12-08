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
  agent_name: 'Priya', introduction: '', voice_style: 'warm', languages: ['hinglish', 'hindi', 'english'],
  default_language: 'hinglish', sales_methodology: '', qualification_questions: [], objection_handling: [],
  compliance_restrictions: '', instructions: '', handoff_policy: { enabled: true },
};

export default function AgentPage() {
  const { canManage } = useWorkspace();
  const [agent, setAgent] = useState<Agent>(EMPTY);
  const [questions, setQuestions] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void (async () => {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/agent`, { headers, cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error || 'Could not load the agent'); return; }
      const a = { ...EMPTY, ...body.agent };
      setAgent(a);
      const qs = Array.isArray(a.qualification_questions) ? a.qualification_questions : [];
      setQuestions(qs.map((q: { prompt?: string } | string) => (typeof q === 'string' ? q : q.prompt || '')).filter(Boolean).join('\n'));
    })();
  }, []);

  const save = async () => {
    setSaved(false);
    setError(null);
    const headers = await getBackendAuthHeaders();
    const res = await fetch(`${API}/v1/agent`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        ...agent,
        qualification_questions: questions.split('\n').map((q) => q.trim()).filter(Boolean),
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error || 'Could not save'); return; }
    setAgent({ ...EMPTY, ...body.agent });
    setSaved(true);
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
        <PageHeader title="AI agent" description="One agent for the workspace. Each campaign adds its own objective, offer, and instructions when a call starts." />
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href="/knowledge" className="rounded-full border border-[var(--border)] px-3 py-1.5 font-medium text-[var(--fg)] hover:bg-[var(--bg-warm)]">Knowledge</Link>
          <Link href="/try-agent" className="rounded-full border border-[var(--border)] px-3 py-1.5 font-medium text-[var(--fg)] hover:bg-[var(--bg-warm)]">Try the agent</Link>
        </div>
        {error && <ErrorState message={error} />}
        {saved && <Notice tone="success">Saved. The next call uses this configuration.</Notice>}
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
            {field('introduction', 'Introduction (optional, {name} and {company})', true)}
            <label className="text-sm">Default language
              <select className="cf-input mt-1 w-full" disabled={!canManage} value={agent.default_language} onChange={(e) => setAgent({ ...agent, default_language: e.target.value })}>
                <option value="hinglish">Hinglish</option>
                <option value="hindi">Hindi</option>
                <option value="english">English</option>
              </select>
            </label>
          </div>
        </Section>
        <Section title="How they sell">
          <div className="grid gap-3">
            {field('sales_methodology', 'Sales methodology', true)}
            <label className="text-sm">Qualification questions, one per line
              <textarea className="cf-input mt-1 w-full" rows={4} disabled={!canManage} value={questions} onChange={(e) => setQuestions(e.target.value)} />
            </label>
            {field('compliance_restrictions', 'Compliance restrictions', true)}
            {field('instructions', 'Instructions for every call', true)}
          </div>
          {canManage && <button type="button" className="cf-btn-primary mt-4" onClick={() => void save()}>Save agent</button>}
        </Section>
      </Page>
    </AppShell>
  );
}
