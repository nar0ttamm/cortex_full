"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { IconCheck } from "./icons";

const PRICING_PLANS = [
  {
    name: "Starter",
    desc: "Small sales teams turning on AI calling for the first time.",
    features: [
      "AI calls on every new lead",
      "Lead board with your own stages",
      "CSV import",
      "Call history and summaries",
      "7-day free trial",
    ],
    price: "Start free",
    cta: "Start 7-day trial",
    highlighted: false,
  },
  {
    name: "Growth",
    desc: "Teams that need assignment, integrations, and calendar booking.",
    features: [
      "Everything in Starter",
      "Team roles and lead assignment",
      "Meta, Google Ads, and webhooks",
      "Google Calendar booking",
      "Usage reporting",
    ],
    price: "Most teams",
    cta: "Get started",
    highlighted: true,
  },
  {
    name: "Enterprise",
    desc: "Custom limits, guided onboarding, and priority support.",
    features: [
      "Everything in Growth",
      "Custom usage limits",
      "Guided onboarding",
      "Priority support",
      "Security review with our team",
    ],
    price: "Let’s talk",
    cta: "Talk to us",
    highlighted: false,
  },
];

export function PricingCarousel() {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof window === "undefined") return;
    if (window.innerWidth >= 768) return;
    const cardWidth = Math.min(window.innerWidth * 0.78, 340);
    el.scrollLeft = cardWidth + 16;
  }, []);

  return (
    <>
      <div
        ref={scrollRef}
        className="mx-auto mt-10 flex snap-x snap-mandatory gap-4 overflow-x-auto px-[8%] pb-4 md:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {PRICING_PLANS.map((plan) => (
          <div key={plan.name} className="w-[78vw] max-w-[340px] shrink-0 snap-center">
            <PlanCard plan={plan} />
          </div>
        ))}
      </div>

      <div className="mt-12 hidden gap-5 md:grid md:grid-cols-3">
        {PRICING_PLANS.map((plan) => (
          <PlanCard key={plan.name} plan={plan} />
        ))}
      </div>
    </>
  );
}

function PlanCard({ plan }: { plan: (typeof PRICING_PLANS)[number] }) {
  return (
    <article
      className={`group relative flex h-full flex-col overflow-hidden rounded-[1.85rem] p-7 transition duration-300 ${
        plan.highlighted
          ? "bg-[var(--bg-ink)] text-white shadow-[var(--shadow-lg)] ring-1 ring-white/10"
          : "border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[var(--shadow-sm)] hover:-translate-y-1.5 hover:border-[var(--accent)]/25 hover:shadow-[var(--shadow-md)]"
      }`}
    >
      {plan.highlighted && (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(226,75,27,0.38),transparent_55%),radial-gradient(circle_at_bottom_left,rgba(26,107,99,0.18),transparent_45%)]" />
      )}
      {!plan.highlighted && (
        <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-[var(--accent-soft)] opacity-60 blur-2xl transition group-hover:opacity-90" />
      )}
      {plan.highlighted && (
        <span className="absolute right-5 top-5 rounded-full bg-[var(--accent)] px-3 py-1 text-[11px] font-bold text-white shadow-sm">
          Popular
        </span>
      )}
      <div className="relative flex h-full flex-col">
        <p className={`text-[11px] font-bold uppercase tracking-[0.16em] ${plan.highlighted ? "text-[#f0a07c]" : "text-[var(--accent)]"}`}>
          Workspace
        </p>
        <h3 className="mt-2 text-2xl font-extrabold tracking-tight">{plan.name}</h3>
        <p className={`mt-2 text-sm leading-relaxed ${plan.highlighted ? "text-white/70" : "text-[var(--fg-muted)]"}`}>
          {plan.desc}
        </p>
        <p className={`mt-7 font-serif text-4xl tracking-tight ${plan.highlighted ? "text-white" : "text-[var(--accent)]"}`}>
          {plan.price}
        </p>
        <p className={`mt-1 text-xs font-semibold ${plan.highlighted ? "text-white/45" : "text-[var(--fg-muted)]"}`}>
          Confirmed during onboarding
        </p>
        <ul className="mt-7 flex-1 space-y-3">
          {plan.features.map((f) => (
            <li key={f} className="flex items-start gap-2.5 text-sm">
              <span className={`mt-0.5 flex h-5 w-5 items-center justify-center rounded-full ${plan.highlighted ? "bg-white/10" : "bg-[var(--teal-soft)]"}`}>
                <IconCheck className={`h-3.5 w-3.5 ${plan.highlighted ? "text-[#f0a07c]" : "text-[var(--teal)]"}`} />
              </span>
              <span className={plan.highlighted ? "text-white/88" : "text-[var(--fg-muted)]"}>{f}</span>
            </li>
          ))}
        </ul>
        <Link
          href={plan.name === "Enterprise" ? "/#contact" : "/get-started"}
          className={`mt-8 inline-flex w-full items-center justify-center rounded-full px-5 py-3.5 text-sm font-bold transition ${
            plan.highlighted
              ? "bg-white text-[var(--bg-ink)] hover:bg-[var(--accent-soft)]"
              : "bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]"
          }`}
        >
          {plan.cta}
        </Link>
      </div>
    </article>
  );
}
