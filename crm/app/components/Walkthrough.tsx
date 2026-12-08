'use client';

import { useEffect, useMemo, useState } from 'react';
import { useWorkspace } from '../contexts/WorkspaceContext';

type Step = { title: string; body: string };

const STEPS_BY_ROLE: Record<string, Step[]> = {
  admin: [
    { title: 'Home', body: 'See speed-to-lead, visits needing an outcome, and setup steps for the workspace.' },
    { title: 'Projects', body: 'Create a project with inventory, then assign a manager.' },
    { title: 'Add leads', body: 'Import a CSV or connect a source. Example empty states are labelled Example — they are not real rows.' },
    { title: 'AI agent', body: 'Set the persona, languages, and knowledge the agent may use on calls.' },
    { title: 'Settings', body: 'Workspace details, site-visit hours, people, and connections live here.' },
    { title: 'Calling stays gated', body: 'Automatic calling stays off until you flip the product switch. Practice chat never writes real leads.' },
  ],
  manager: [
    { title: 'My projects', body: 'You see leads in the projects assigned to you and your executives.' },
    { title: 'Leads', body: 'Assign or reassign within your projects. Executives can claim from the pool.' },
    { title: 'Site visits', body: 'Watch capacity on the slot grid and mark visit outcomes.' },
    { title: 'Calls', body: 'Failure reasons are plain language. Flag a call when something looks wrong.' },
    { title: 'My team', body: 'Create executives and reset their temporary passwords from Settings.' },
  ],
  executive: [
    { title: 'My day', body: 'Home shows your visits needing an outcome and leads assigned to you.' },
    { title: 'Claim pool', body: 'Unassigned leads in your manager’s projects can be claimed — first claim wins.' },
    { title: 'Site visits', body: 'Confirm, complete, or mark no-show after the visit time.' },
    { title: 'Calls', body: 'Review outcomes and next actions on each lead.' },
    { title: 'Available for transfers', body: 'Turn on the chip when you can take a live handoff.' },
  ],
};

const STORAGE_KEY = 'cortex-walkthrough-done';

export function Walkthrough() {
  const { workspace, ready } = useWorkspace();
  const role = workspace?.role || 'executive';
  const steps = useMemo(() => STEPS_BY_ROLE[role] || STEPS_BY_ROLE.executive, [role]);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!ready || !workspace) return;
    try {
      if (localStorage.getItem(`${STORAGE_KEY}:${workspace.userId || workspace.tenantId}`) === '1') return;
      setOpen(true);
    } catch {
      /* ignore */
    }
  }, [ready, workspace]);

  useEffect(() => {
    const restart = () => {
      setIndex(0);
      setOpen(true);
    };
    window.addEventListener('cortex:walkthrough-restart', restart);
    return () => window.removeEventListener('cortex:walkthrough-restart', restart);
  }, []);

  function finish() {
    try {
      localStorage.setItem(`${STORAGE_KEY}:${workspace?.userId || workspace?.tenantId || 'anon'}`, '1');
    } catch {
      /* ignore */
    }
    setOpen(false);
  }

  if (!open) return null;
  const step = steps[index];

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/40 p-4 sm:items-center">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-[var(--shadow-lg)]" role="dialog" aria-modal="true" aria-labelledby="walkthrough-title">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">
          Walkthrough · {index + 1} of {steps.length}
        </p>
        <h2 id="walkthrough-title" className="mt-2 font-serif text-2xl text-[var(--fg)]">{step.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--fg-muted)]">{step.body}</p>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="cf-btn-secondary !py-2 text-sm" onClick={finish}>Skip</button>
          <div className="flex gap-2">
            <button type="button" className="cf-btn-secondary !py-2 text-sm" disabled={index === 0} onClick={() => setIndex((i) => Math.max(0, i - 1))}>Back</button>
            {index < steps.length - 1 ? (
              <button type="button" className="cf-btn-primary !py-2 text-sm" onClick={() => setIndex((i) => i + 1)}>Next</button>
            ) : (
              <button type="button" className="cf-btn-primary !py-2 text-sm" onClick={finish}>Done</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
