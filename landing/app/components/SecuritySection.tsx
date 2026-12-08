const POINTS = [
  {
    title: "Tenant isolation",
    body: "Each workspace sees only its own leads, calls, and visits. Roles decide the rest.",
  },
  {
    title: "Honest agent",
    body: "If someone asks whether they are speaking to an AI, the agent says so in one short sentence and offers a human callback.",
  },
  {
    title: "Calling stays gated",
    body: "The automatic queue does not run until the owner flips the product switch. Manual dials still respect the calling window warning.",
  },
  {
    title: "Owner console stays blind",
    body: "The operator console never shows lead names, phones, transcripts, or message bodies.",
  },
] as const;

export function SecuritySection() {
  return (
    <div>
      <p className="eyebrow">Security and privacy</p>
      <h2 className="mt-3 max-w-2xl font-serif text-4xl leading-tight md:text-5xl">
        Built for sales floors that <span className="italic text-[var(--accent)]">handle real numbers.</span>
      </h2>
      <div className="mt-10 grid gap-4 md:grid-cols-2">
        {POINTS.map((point) => (
          <article key={point.title} className="panel rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-6 shadow-[var(--shadow-sm)]">
            <h3 className="text-lg font-extrabold tracking-tight">{point.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--fg-muted)]">{point.body}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
