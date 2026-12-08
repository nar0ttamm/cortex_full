"use client";

import { useEffect, useState } from "react";

const STEPS = [
  { key: "lead", label: "Lead lands", detail: "CSV, ads, or webhook" },
  { key: "call", label: "AI calls", detail: "Under two minutes when calling is on" },
  { key: "visit", label: "Visit booked", detail: "Slot checked, then confirmed" },
] as const;

export function LeadCallVisitFlow() {
  const [active, setActive] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduceMotion(mq.matches);
    const onChange = () => setReduceMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (reduceMotion) return undefined;
    const id = window.setInterval(() => setActive((i) => (i + 1) % STEPS.length), 2200);
    return () => window.clearInterval(id);
  }, [reduceMotion]);

  return (
    <div className="relative overflow-hidden rounded-[1.8rem] border border-[var(--border)] bg-[var(--bg-elevated)] p-6 shadow-[var(--shadow-md)] md:p-10">
      <p className="eyebrow">Speed to visit</p>
      <h3 className="mt-3 max-w-xl font-serif text-3xl leading-tight md:text-4xl">
        Lead, call, <span className="italic text-[var(--accent)]">visit booked.</span>
      </h3>
      <p className="mt-3 max-w-2xl text-sm text-[var(--fg-muted)] md:text-base">
        One animated loop of the floor. Motion pauses when your device asks for reduced motion.
      </p>

      <ol className="mt-10 grid gap-4 md:grid-cols-3">
        {STEPS.map((step, index) => {
          const on = reduceMotion || active === index;
          return (
            <li
              key={step.key}
              className={`rounded-2xl border p-5 transition duration-500 ${
                on
                  ? "border-[var(--accent)]/35 bg-[var(--accent-soft)] shadow-[var(--shadow-sm)]"
                  : "border-[var(--border)] bg-white/70"
              }`}
              aria-current={on ? "step" : undefined}
            >
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">
                Step {index + 1}
              </p>
              <p className="mt-2 font-serif text-2xl">{step.label}</p>
              <p className="mt-1 text-sm text-[var(--fg-muted)]">{step.detail}</p>
            </li>
          );
        })}
      </ol>

      <div className="mt-8 h-2 overflow-hidden rounded-full bg-[var(--bg-warm)]" aria-hidden>
        <div
          className={`funnel-bar h-full transition-all duration-500 ${reduceMotion ? "w-full" : ""}`}
          style={reduceMotion ? undefined : { width: `${((active + 1) / STEPS.length) * 100}%` }}
        />
      </div>
    </div>
  );
}
