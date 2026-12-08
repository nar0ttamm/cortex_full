"use client";

import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { BACKEND_URL } from "../lib/site";

type Lang = "english" | "hindi" | "hinglish";
type Msg = { role: "user" | "assistant"; text: string };

type DemoStatus = {
  enabled: boolean;
  voice_enabled: boolean;
  chat_enabled: boolean;
  reason?: string;
};

const STARTERS: Record<Lang, string> = {
  english: "Hi — tell me about Orchid Heights.",
  hindi: "Namaste — Orchid Heights ke baare mein bataiye.",
  hinglish: "Hi — Orchid Heights ke 2BHK ke baare mein batao.",
};

export default function TryAgentPage() {
  const [lang, setLang] = useState<Lang>("hinglish");
  const [status, setStatus] = useState<DemoStatus | null>(null);
  const [messages, setMessages] = useState<Msg[]>([
    {
      role: "assistant",
      text: "Namaste — main Aisha hun Orchid Realty se. Yeh ek fictional demo project hai. Orchid Heights ke baare mein poochhiye.",
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch(`${BACKEND_URL}/v1/demo/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setStatus(data as DemoStatus);
        else if (!cancelled) setStatus({ enabled: false, voice_enabled: false, chat_enabled: true, reason: "status unavailable; text uses local fictional replies" });
      })
      .catch(() => {
        if (!cancelled) setStatus({ enabled: false, voice_enabled: false, chat_enabled: true, reason: "offline fallback" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");
    setMessages((prev) => [...prev, { role: "user", text: trimmed }]);
    setInput("");
    try {
      const res = await fetch(`${BACKEND_URL}/v1/demo/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed, language: lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 403) {
          setMessages((prev) => [
            ...prev,
            {
              role: "assistant",
              text: data.error || "The landing demo is switched off right now. Request a demo or start a workspace instead.",
            },
          ]);
        } else {
          throw new Error(data.error || "Could not reach the demo.");
        }
      } else {
        setMessages((prev) => [...prev, { role: "assistant", text: String(data.reply || "") }]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not reach the demo.");
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  const voiceOn = Boolean(status?.enabled && status?.voice_enabled);

  return (
    <div className="min-h-screen">
      <Header />
      <main className="container-page px-4 pb-20 pt-28 md:px-6">
        <p className="eyebrow">Try the agent</p>
        <h1 className="mt-3 max-w-3xl font-serif text-4xl leading-tight md:text-5xl">
          Talk to Aisha on a <span className="italic text-[var(--accent)]">fictional project.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-[var(--fg-muted)]">
          Orchid Heights is sample data only. Nothing here touches a real workspace. Voice stays off until the platform turns the landing demo on.
        </p>

        <div className="mt-8 flex flex-wrap gap-2">
          {([
            ["english", "English"],
            ["hindi", "Hindi"],
            ["hinglish", "Hinglish"],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setLang(id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${
                lang === id ? "bg-[var(--accent)] text-white" : "border border-[var(--border)] bg-white text-[var(--fg)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="flex min-h-[28rem] flex-col rounded-[1.6rem] border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[var(--shadow-md)]">
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {messages.map((msg, i) => (
                <div
                  key={`${msg.role}-${i}`}
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "ml-auto bg-[var(--accent)] text-white"
                      : "bg-white border border-[var(--border)] text-[var(--fg)]"
                  }`}
                >
                  {msg.text}
                </div>
              ))}
              <div ref={bottomRef} />
            </div>
            <form onSubmit={onSubmit} className="border-t border-[var(--border)] p-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold"
                  onClick={() => void send(STARTERS[lang])}
                  disabled={busy}
                >
                  Suggested opener
                </button>
              </div>
              <div className="mt-3 flex gap-2">
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about price, BHK, or a Saturday visit…"
                  className="input-field !rounded-full"
                  disabled={busy}
                />
                <button type="submit" className="btn-primary !rounded-full" disabled={busy}>
                  Send
                </button>
              </div>
              {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
            </form>
          </section>

          <aside className="space-y-4">
            <div className="rounded-[1.6rem] border border-[var(--border)] bg-white p-6 shadow-[var(--shadow-sm)]">
              <h2 className="font-serif text-2xl">Browser voice</h2>
              <p className="mt-2 text-sm text-[var(--fg-muted)]">
                {voiceOn
                  ? "Voice demo is on for this session window."
                  : "Voice is off by default (Turnstile + budget + admin flag). Text chat is the fallback."}
              </p>
              <button type="button" className="btn-secondary mt-4 w-full opacity-60" disabled>
                Start voice (disabled)
              </button>
              <p className="mt-3 text-xs text-[var(--fg-muted)]">
                90-second cap, per-visitor limits, and a daily budget apply when an operator enables voice.
              </p>
            </div>
            <div className="rounded-[1.6rem] border border-[var(--border)] bg-[var(--bg-warm)] p-6">
              <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">Next</h2>
              <div className="mt-4 flex flex-col gap-2">
                <Link href="/get-started" className="btn-primary justify-center">
                  Get started
                </Link>
                <Link href="/#contact" className="btn-secondary justify-center">
                  Contact the team
                </Link>
              </div>
            </div>
          </aside>
        </div>
      </main>
      <Footer />
    </div>
  );
}
