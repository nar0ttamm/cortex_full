const METRICS = [
  { value: "<2 min", label: "Speed to first call" },
  { value: "3 langs", label: "EN · HI · Hinglish first" },
  { value: "1 desk", label: "Voice, WhatsApp, email" },
  { value: "24/7", label: "Coverage when calling is on" },
] as const;

export function MetricsStrip() {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {METRICS.map((m) => (
        <div
          key={m.label}
          className="panel rounded-[1.4rem] border border-[var(--border)] bg-[var(--bg-elevated)]/90 px-4 py-5 shadow-[var(--shadow-sm)] backdrop-blur"
        >
          <p className="font-serif text-3xl text-[var(--fg)] md:text-4xl">{m.value}</p>
          <p className="mt-1 text-xs font-semibold text-[var(--fg-muted)]">{m.label}</p>
        </div>
      ))}
    </div>
  );
}
