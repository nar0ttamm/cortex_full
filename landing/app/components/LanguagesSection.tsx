const LANGS = [
  { code: "EN", name: "English", note: "Gating language on the eval bench" },
  { code: "HI", name: "Hindi", note: "Native phrasing, not word-for-word translate" },
  { code: "HING", name: "Hinglish", note: "Same call can switch mid-sentence" },
  { code: "TA", name: "Tamil", note: "Reported on the bench; not a launch blocker" },
  { code: "TE", name: "Telugu", note: "Follows the caller’s language on the same stack" },
  { code: "MR", name: "Marathi", note: "Measured with the regional scenarios" },
] as const;

export function LanguagesSection() {
  return (
    <div>
      <p className="eyebrow">Languages</p>
      <h2 className="mt-3 max-w-2xl font-serif text-4xl leading-tight md:text-5xl">
        Speaks how your <span className="italic text-[var(--accent)]">buyer speaks.</span>
      </h2>
      <p className="mt-4 max-w-2xl text-[var(--fg-muted)]">
        The agent follows the caller. It does not rebuild a separate product per language.
      </p>
      <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {LANGS.map((lang) => (
          <li key={lang.code} className="lang-card panel rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-[var(--shadow-sm)]">
            <span className="lang-code" aria-hidden>{lang.code}</span>
            <p className="relative text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">{lang.code}</p>
            <p className="relative mt-2 text-lg font-extrabold tracking-tight">{lang.name}</p>
            <p className="relative mt-1 text-sm text-[var(--fg-muted)]">{lang.note}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
