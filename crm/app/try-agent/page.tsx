'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Notice } from '../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Msg = { role: 'user' | 'assistant'; text: string; tools?: string };

export default function TryAgentPage() {
  const [messages, setMessages] = useState<Msg[]>([
    {
      role: 'assistant',
      text: 'Practice mode uses a fictional sample project. Tools are mocked. Nothing is written to your real leads.',
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceOn, setVoiceOn] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setInput('');
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/agent/sandbox/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ message: trimmed }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Practice chat is unavailable');
      setVoiceOn(Boolean(body.voice_enabled));
      const tools = Array.isArray(body.tool_calls) && body.tool_calls.length
        ? body.tool_calls.map((t: { name: string }) => t.name).join(', ')
        : '';
      setMessages((prev) => [...prev, { role: 'assistant', text: String(body.reply || ''), tools }]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Practice chat failed');
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  return (
    <AppShell>
      <Page>
        <PageHeader
          title="Try the agent"
          description="Text practice against your agent name and a fictional project. Voice and Test call stay off unless an operator enables them."
        />
        <Notice tone="info">
          Sandbox only — no real leads, no WhatsApp send, no calendar write. Browser voice is {voiceOn ? 'on' : 'off'}.
        </Notice>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="flex min-h-[26rem] flex-col rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)]">
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.map((msg, i) => (
                <div key={`${msg.role}-${i}`} className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm ${msg.role === 'user' ? 'ml-auto bg-[var(--accent)] text-white' : 'border border-[var(--border)] bg-[var(--bg)]'}`}>
                  <p>{msg.text}</p>
                  {msg.tools ? <p className="mt-2 text-[11px] opacity-80">Mocked tools: {msg.tools}</p> : null}
                </div>
              ))}
              <div ref={bottomRef} />
            </div>
            <form onSubmit={onSubmit} className="border-t border-[var(--border)] p-4">
              <div className="flex flex-wrap gap-2">
                {['What is the 2BHK price?', 'Saturday 11 visit?', 'Are you a human?'].map((starter) => (
                  <button key={starter} type="button" className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-semibold" disabled={busy} onClick={() => void send(starter)}>
                    {starter}
                  </button>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <input value={input} onChange={(e) => setInput(e.target.value)} className="cf-input flex-1" placeholder="Ask the practice agent…" disabled={busy} />
                <button type="submit" className="cf-btn-primary" disabled={busy}>Send</button>
              </div>
              {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
            </form>
          </section>

          <aside className="space-y-4">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <h2 className="text-sm font-semibold">Browser voice</h2>
              <p className="mt-2 text-sm text-[var(--fg-muted)]">Left behind a disabled flag until a safe WebRTC path is ready.</p>
              <button type="button" className="cf-btn-secondary mt-4 w-full opacity-60" disabled>Start voice (disabled)</button>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <h2 className="text-sm font-semibold">Test call</h2>
              <p className="mt-2 text-sm text-[var(--fg-muted)]">Would dial only your saved phone when calling is enabled. Kept off so we do not spend on carrier or AI.</p>
              <button type="button" className="cf-btn-secondary mt-4 w-full opacity-60" disabled>Call me (disabled)</button>
            </div>
            <p className="text-sm text-[var(--fg-muted)]">
              Shape persona on <Link href="/agent" className="font-medium text-[var(--accent)]">AI agent</Link> and facts on <Link href="/knowledge" className="font-medium text-[var(--accent)]">Knowledge</Link>.
            </p>
          </aside>
        </div>
      </Page>
    </AppShell>
  );
}
