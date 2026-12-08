"use client";

const OUTER = [
  { label: "Lead", tone: "accent", angle: 0 },
  { label: "Call", tone: "gold", angle: 90 },
  { label: "WhatsApp", tone: "teal", angle: 180 },
  { label: "Visit", tone: "ink", angle: 270 },
] as const;

const INNER = [
  { label: "Qualify", angle: 40 },
  { label: "Book", angle: 200 },
] as const;

const toneClass: Record<(typeof OUTER)[number]["tone"], string> = {
  accent: "bg-[var(--accent)]",
  gold: "bg-[var(--gold)]",
  teal: "bg-[var(--teal)]",
  ink: "bg-[var(--bg-ink)]",
};

export function AgentOrbitVisual() {
  return (
    <div className="agent-stage relative mx-auto aspect-square w-full max-w-[540px]">
      <div className="agent-halo" aria-hidden />
      <div className="agent-grid" aria-hidden />

      <div className="agent-ring agent-ring-outer" aria-hidden />
      <div className="agent-ring agent-ring-mid" aria-hidden />
      <div className="agent-ring agent-ring-inner" aria-hidden />

      <div className="agent-orbit agent-orbit-outer" aria-hidden>
        {OUTER.map((node) => (
          <div key={node.label} className="agent-sat" style={{ transform: `rotate(${node.angle}deg)` }}>
            <span className="agent-upright agent-upright-outer">
              <span className="agent-chip" style={{ transform: `rotate(-${node.angle}deg)` }}>
                <span className={`agent-dot ${toneClass[node.tone]}`} />
                {node.label}
              </span>
            </span>
          </div>
        ))}
      </div>

      <div className="agent-orbit agent-orbit-inner" aria-hidden>
        {INNER.map((node) => (
          <div key={node.label} className="agent-sat" style={{ transform: `rotate(${node.angle}deg)` }}>
            <span className="agent-upright agent-upright-inner">
              <span className="agent-chip agent-chip-sm" style={{ transform: `rotate(-${node.angle}deg)` }}>
                {node.label}
              </span>
            </span>
          </div>
        ))}
      </div>

      <div className="agent-core">
        <span className="agent-core-pulse" aria-hidden />
        <span className="agent-core-sphere" aria-hidden />
        <div className="relative z-10 w-full px-5 py-5 text-left">
          <div className="flex items-center gap-3">
            <span className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)] text-white shadow-[0_10px_30px_rgba(226,75,27,0.45)]">
              <span className="absolute inset-0 animate-ping rounded-2xl bg-[var(--accent)]/35 motion-reduce:animate-none" />
              <svg viewBox="0 0 24 24" className="relative h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
                <circle cx="12" cy="12" r="3.2" />
              </svg>
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--accent)]">Agent live</p>
              <p className="font-serif text-xl leading-tight text-[var(--fg)]">Aisha · qualifying</p>
            </div>
          </div>
          <div className="mt-4 space-y-2">
            <div className="rounded-xl bg-white/70 px-3 py-2 text-xs text-[var(--fg-muted)] backdrop-blur">
              “Saturday 11 baje site visit confirm karoon?”
            </div>
            <div className="ml-auto max-w-[88%] rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent)]">
              Haan, confirm.
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              ["Intent", "Hot"],
              ["Slot", "Open"],
              ["Next", "Book"],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-white/70 bg-white/80 px-2 py-2 backdrop-blur">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--fg-muted)]">{k}</p>
                <p className="text-sm font-extrabold text-[var(--fg)]">{v}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
