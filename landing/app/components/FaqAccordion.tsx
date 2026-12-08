"use client";

import { useState } from "react";
import { FAQS } from "../lib/site";

export function FaqAccordion() {
  const [openId, setOpenId] = useState<string | null>(FAQS[0]?.id ?? null);

  return (
    <div className="space-y-3">
      {FAQS.map((faq) => {
        const isOpen = openId === faq.id;
        return (
          <div
            key={faq.id}
            className={`overflow-hidden rounded-2xl border transition ${
              isOpen ? "border-[var(--accent)]/30 bg-white shadow-[var(--shadow-sm)]" : "border-[var(--border)] bg-[var(--bg-elevated)]"
            }`}
          >
            <button
              type="button"
              onClick={() => setOpenId(isOpen ? null : faq.id)}
              className="flex w-full items-center gap-4 px-5 py-4 text-left"
              aria-expanded={isOpen}
            >
              <span className="font-serif text-lg text-[var(--accent)]">{faq.id}</span>
              <span className="flex-1 text-base font-bold">{faq.q}</span>
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] text-lg leading-none transition ${
                  isOpen ? "rotate-45 bg-[var(--accent)] text-white" : "bg-white"
                }`}
              >
                +
              </span>
            </button>
            <div className={`grid transition-all duration-300 ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
              <div className="overflow-hidden">
                <p className="px-5 pb-5 pl-[4.25rem] text-sm leading-relaxed text-[var(--fg-muted)]">{faq.a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
