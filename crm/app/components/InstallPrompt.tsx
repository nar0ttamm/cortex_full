'use client';

import { useEffect, useState } from 'react';

const KEY = 'cortex-install-dismissed-until';

export function InstallPrompt() {
  const [deferred, setDeferred] = useState<{ prompt: () => Promise<void> } | null>(null);
  const [showIos, setShowIos] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const until = Number(localStorage.getItem(KEY) || 0);
      if (until > Date.now()) return;
    } catch {
      /* ignore */
    }
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && Boolean((navigator as { standalone?: boolean }).standalone));
    if (standalone) return;

    const onBip = (event: Event) => {
      event.preventDefault();
      const e = event as Event & { prompt: () => Promise<void> };
      setDeferred({ prompt: () => e.prompt() });
    };
    window.addEventListener('beforeinstallprompt', onBip);

    const timer = window.setTimeout(() => {
      if (isIos) setShowIos(true);
      setVisible(true);
    }, 20000);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBip);
      window.clearTimeout(timer);
    };
  }, []);

  function dismiss() {
    try {
      localStorage.setItem(KEY, String(Date.now() + 14 * 24 * 60 * 60 * 1000));
    } catch {
      /* ignore */
    }
    setVisible(false);
  }

  if (!visible || (!deferred && !showIos)) return null;

  return (
    <div className="fixed bottom-20 left-3 right-3 z-40 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 shadow-[var(--shadow-lg)] sm:left-auto sm:right-5 sm:w-80 lg:bottom-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[var(--fg)]">Install CortexFlow</p>
          <p className="mt-1 text-xs text-[var(--fg-muted)]">
            {showIos && !deferred
              ? 'On iPhone: tap Share, then Add to Home Screen.'
              : 'Add the CRM to your home screen for faster open and offline shell.'}
          </p>
        </div>
        <button type="button" className="text-lg leading-none text-[var(--fg-muted)]" onClick={dismiss} aria-label="Dismiss">×</button>
      </div>
      {deferred && (
        <button
          type="button"
          className="cf-btn-primary mt-3 w-full !py-2 text-sm"
          onClick={() => {
            void deferred.prompt().finally(dismiss);
          }}
        >
          Install app
        </button>
      )}
    </div>
  );
}
