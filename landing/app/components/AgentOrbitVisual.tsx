"use client";

const NODES = [
  { label: "Lead", x: "8%", y: "22%", tone: "accent" },
  { label: "Call", x: "72%", y: "14%", tone: "gold" },
  { label: "WhatsApp", x: "78%", y: "58%", tone: "teal" },
  { label: "Visit", x: "18%", y: "70%", tone: "ink" },
] as const;

export function AgentOrbitVisual() {
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[480px]">
      <div className="absolute inset-[8%] rounded-full border border-[var(--border)]/80" />
      <div className="absolute inset-[18%] rounded-full border border-dashed border-[var(--border)] animate-[spin_28s_linear_infinite] motion-reduce:animate-none" />
      <div className="absolute inset-[30%] rounded-full bg-[radial-gradient(circle_at_30%_20%,var(--accent-soft),transparent_55%),linear-gradient(160deg,#fffdf9,var(--bg-warm))] shadow-[var(--shadow-lg)]" />

      <div className="absolute left-1/2 top-1/2 z-10 w-[58%] -translate-x-1/2 -translate-y-1/2 rounded-[1.6rem] border border-[var(--border)] bg-white/95 p-5 shadow-[var(--shadow-md)] backdrop-blur">
        <div className="flex items-center gap-3">
          <span className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)] text-white">
            <span className="absolute inset-0 animate-ping rounded-2xl bg-[var(--accent)]/40 motion-reduce:animate-none" />
            <svg viewBox="0 0 24 24" className="relative h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
              <circle cx="12" cy="12" r="3.2" />
            </svg>
          </span>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--accent)]">Agent live</p>
            <p className="font-serif text-xl leading-tight">Aisha · qualifying</p>
          </div>
        </div>
        <div className="mt-4 space-y-2">
          <div className="rounded-xl bg-[var(--bg)] px-3 py-2 text-xs text-[var(--fg-muted)]">
            “Saturday 11 baje site visit confirm karoon?”
          </div>
          <div className="ml-auto max-w-[85%] rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent)]">
            Haan, confirm.
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          {[
            ["Intent", "Hot"],
            ["Slot", "Open"],
            ["Next", "Book"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-2 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--fg-muted)]">{k}</p>
              <p className="text-sm font-extrabold">{v}</p>
            </div>
          ))}
        </div>
      </div>

      {NODES.map((node) => (
        <div
          key={node.label}
          className="absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--border)] bg-white px-3 py-1.5 text-xs font-bold shadow-[var(--shadow-sm)]"
          style={{ left: node.x, top: node.y }}
        >
          <span
            className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${
              node.tone === "accent"
                ? "bg-[var(--accent)]"
                : node.tone === "gold"
                  ? "bg-[var(--gold)]"
                  : node.tone === "teal"
                    ? "bg-[var(--teal)]"
                    : "bg-[var(--bg-ink)]"
            }`}
          />
          {node.label}
        </div>
      ))}
    </div>
  );
}
