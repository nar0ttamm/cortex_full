import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";

export const metadata: Metadata = {
  title: "Resources",
  description: "Guides and notes for sales teams evaluating CortexFlow AI.",
  alternates: { canonical: "/resources" },
};

const POSTS = [
  {
    slug: "speed-to-lead",
    title: "Why the first two minutes still win site visits",
    blurb: "A short note on speed-to-lead for Indian real-estate floors.",
  },
  {
    slug: "calling-hours",
    title: "Calling hours, honesty, and what not to automate",
    blurb: "How CortexFlow thinks about consent, hours, and AI disclosure.",
  },
  {
    slug: "try-before-you-buy",
    title: "Try the agent on a fictional project",
    blurb: "What the landing demo covers — and what stays off until you turn calling on.",
  },
] as const;

export default function ResourcesPage() {
  return (
    <div className="min-h-screen">
      <Header />
      <main className="container-page px-4 pb-20 pt-28 md:px-6">
        <p className="eyebrow">Resources</p>
        <h1 className="mt-3 font-serif text-4xl md:text-5xl">Notes for sales teams</h1>
        <p className="mt-4 max-w-2xl text-[var(--fg-muted)]">
          Scaffold for a blog. These cards are placeholders — no paid ads, no tracking pixels.
        </p>
        <ul className="mt-10 grid gap-4 md:grid-cols-3">
          {POSTS.map((post) => (
            <li key={post.slug} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-6 shadow-[var(--shadow-sm)]">
              <h2 className="text-lg font-extrabold tracking-tight">{post.title}</h2>
              <p className="mt-2 text-sm text-[var(--fg-muted)]">{post.blurb}</p>
              <p className="mt-4 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">Coming soon</p>
            </li>
          ))}
        </ul>
        <Link href="/try-agent" className="btn-primary mt-10 inline-flex">
          Try the agent
        </Link>
      </main>
      <Footer />
    </div>
  );
}
