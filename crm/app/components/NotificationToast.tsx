'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useNotifications } from '../contexts/NotificationContext';

export function NotificationToast() {
  const { toasts, dismissToast } = useNotifications();

  // Auto-dismiss each toast after 7 seconds
  useEffect(() => {
    if (toasts.length === 0) return;
    const latest = toasts[0];
    const timer = setTimeout(() => dismissToast(latest.id), 7000);
    return () => clearTimeout(timer);
  }, [toasts, dismissToast]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 right-4 z-[100] flex flex-col gap-2 pointer-events-none lg:bottom-5 lg:right-5">
      {toasts.slice(0, 3).map(t => {
        const leadId = t.type === 'appointment' ? t.id.replace(/^appt-/, '') : t.id;
        return (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-3 border text-white rounded-2xl px-4 py-3 shadow-2xl min-w-[280px] max-w-[320px] animate-slideIn"
            style={{
              background: t.type === 'appointment'
                ? 'linear-gradient(135deg, var(--accent) 0%, #9a3210 100%)'
                : 'linear-gradient(135deg, var(--bg-ink) 0%, #241f1a 100%)',
              borderColor: t.type === 'appointment' ? 'rgba(255,255,255,0.12)' : 'var(--border)',
            }}
          >
            <Link href={`/leads/${leadId}`} onClick={() => dismissToast(t.id)} className="flex min-w-0 flex-1 items-start gap-3">
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-sm font-bold ${
                t.type === 'appointment' ? 'bg-white/15' : 'bg-[var(--accent)]'
              }`}>
                {t.type === 'appointment' ? '📅' : (t.name?.charAt(0)?.toUpperCase() || '?')}
              </div>
              <div className="flex-1 min-w-0">
                {t.type === 'appointment' ? (
                  <>
                    <p className="text-xs font-bold text-white/80 mb-0.5">Site visit booked</p>
                    <p className="text-sm font-semibold text-white truncate">{t.name}</p>
                    {t.appointmentDate && (
                      <p className="text-xs text-white/80 mt-0.5">
                        {new Date(t.appointmentDate).toLocaleString('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                          timeZone: 'Asia/Kolkata',
                        })}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-xs font-bold text-[var(--accent)] mb-0.5">New lead</p>
                    <p className="text-sm font-semibold text-white truncate">{t.name}</p>
                    <p className="text-xs text-white/70">{t.phone}</p>
                  </>
                )}
              </div>
            </Link>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismissToast(t.id)}
              className="shrink-0 text-white/60 hover:text-white transition-colors mt-0.5"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
