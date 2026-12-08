'use client';

import { useCallback, useEffect, useRef, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { AppShell } from '../components/AppShell';
import { KanbanEditor } from '../components/KanbanEditor';
import { Lead } from '@/types';
import { ScheduledCallCountdown } from '@/components/ScheduledCallCountdown';
import { getEffectiveScheduledCallAt } from '@/lib/scheduledCallDisplay';

type ViewMode = 'list' | 'kanban';

const KANBAN_COLUMNS = [
  { id: 'new',                   label: 'New',          color: 'text-blue-700 dark:text-blue-400',    bg: 'bg-blue-50 dark:bg-blue-900/20',     border: 'border-blue-200 dark:border-blue-800',   dot: 'bg-blue-500' },
  { id: 'interested',            label: 'Interested',   color: 'text-[var(--accent)]',    bg: 'bg-[var(--accent-soft)]',     border: 'border-[var(--accent)]/40',   dot: 'bg-[var(--accent)]' },
  { id: 'appointment_scheduled', label: 'Scheduled',    color: 'text-violet-700 dark:text-violet-400',bg: 'bg-violet-50 dark:bg-violet-900/20', border: 'border-violet-200 dark:border-violet-800',dot: 'bg-violet-500' },
  { id: 'confirmed',             label: 'Confirmed',    color: 'text-green-700 dark:text-green-400',  bg: 'bg-green-50 dark:bg-green-900/20',   border: 'border-green-200 dark:border-green-800', dot: 'bg-green-500' },
  { id: 'not_interested',        label: 'Lost',         color: 'text-red-700 dark:text-red-400',      bg: 'bg-red-50 dark:bg-red-900/20',       border: 'border-red-200 dark:border-red-800',     dot: 'bg-red-500' },
];

const STATUS_STYLES: Record<string, { color: string; bg: string; border: string; dot: string }> = {
  blue: KANBAN_COLUMNS[0],
  teal: KANBAN_COLUMNS[1],
  violet: KANBAN_COLUMNS[2],
  green: KANBAN_COLUMNS[3],
  red: KANBAN_COLUMNS[4],
  amber: { color: 'text-amber-700 dark:text-amber-400', bg: 'bg-amber-50 dark:bg-amber-900/20', border: 'border-amber-200 dark:border-amber-800', dot: 'bg-amber-500' },
  slate: { color: 'text-[var(--fg)]', bg: 'bg-[var(--bg-warm)]', border: 'border-[var(--border)]', dot: 'bg-slate-500' },
};

function columnIdFor(status: string, columns: { id: string }[]) {
  const lower = (status || 'new').toLowerCase().replace(/ /g, '_');
  return columns.some((column) => column.id === lower) ? lower : '__other';
}

function LeadsPage() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [filteredLeads, setFilteredLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const searchParams = useSearchParams();
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [columns, setColumns] = useState(KANBAN_COLUMNS);
  const statusLabel = (status?: string | null) => {
    if (!status) return 'New';
    const known = columns.find((col) => col.id === status);
    if (known) return known.label;
    const text = status.replace(/_/g, ' ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const [editorOpen, setEditorOpen] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const { canManage: canEditBoard } = useWorkspace();
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'status'>('newest');
  const [assignmentFilter, setAssignmentFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [claiming, setClaiming] = useState<string | null>(null);
  const [dragLeadId, setDragLeadId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const dragRef = useRef<string | null>(null);

  useEffect(() => {
    const status = searchParams.get('status');
    const source = searchParams.get('source');
    const q = searchParams.get('q') || searchParams.get('search');
    const assignment = searchParams.get('assignment');
    if (status) setStatusFilter(status);
    if (source) setSourceFilter(source);
    if (q) setSearchTerm(q);
    if (assignment === 'unassigned' || assignment === 'assigned') setAssignmentFilter(assignment);
    setProjectFilter(searchParams.get('project'));
    setNeedsProject(searchParams.get('needs_project') === '1');
    if (searchParams.get('view') === 'kanban') setViewMode('kanban');
    if (searchParams.get('add') === '1') setShowAddMenu(true);
  }, [searchParams]);

  const [needsProject, setNeedsProject] = useState(false);
  const filtersActive = Boolean(searchTerm) || statusFilter !== 'all' || sourceFilter !== 'all' || assignmentFilter !== 'all' || Boolean(projectFilter) || needsProject;
  const clearFilters = () => {
    setSearchTerm('');
    setStatusFilter('all');
    setSourceFilter('all');
    setAssignmentFilter('all');
    setProjectFilter(null);
    setNeedsProject(false);
    window.history.replaceState(null, '', '/leads');
  };

  useEffect(() => { setPage(1); }, [searchTerm, statusFilter, sourceFilter, assignmentFilter, sortBy, projectFilter, needsProject]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/crm-data?action=lead-statuses');
        if (!response.ok) return;
        const data = await response.json();
        const next = (data.statuses || [])
          .filter((status: { archived?: boolean }) => !status.archived)
          .map((status: { key: string; label: string; color?: string }) => {
            const tone = STATUS_STYLES[status.color || 'slate'] || STATUS_STYLES.slate;
            return { id: status.key, label: status.label, color: tone.color, bg: tone.bg, border: tone.border, dot: tone.dot };
          });
        if (!cancelled && next.length > 0) setColumns(next);
      } catch {
        // Keep the default board when the status API is unavailable.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const fetchLeads = useCallback(async (silent = false) => {
    try {
      if (!silent) {
        setLoading(true);
        setError(null);
      }

      const response = await fetch('/api/crm-data?action=leads');
      if (response.status === 401) {
        setError('Please sign in to continue.');
        setTimeout(() => {
          window.location.href = '/login?next=/leads';
        }, 1500);
        return;
      }
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Failed to fetch leads' }));
        const errorMessage = errorData.error || 'Failed to fetch leads';

        if (errorMessage.includes('Authentication required') || errorMessage.includes('authentication')) {
          setError('Please sign in to continue.');
          setTimeout(() => {
            window.location.href = '/login';
          }, 1500);
          return;
        }

        throw new Error(errorMessage);
      }

      const data = await response.json();
      setLeads(data.leads || []);
      setError(null);
    } catch (err: any) {
      if (!silent) setError(err.message || 'Could not load leads');
      console.error('Leads error:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLeads(false);
  }, [fetchLeads]);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void fetchLeads(true);
    }, 8000);
    return () => clearInterval(id);
  }, [fetchLeads]);

  useEffect(() => {
    filterLeads();
  }, [leads, searchTerm, statusFilter, sourceFilter, assignmentFilter, sortBy, projectFilter, needsProject]);

  const filterLeads = () => {
    let filtered = [...leads];

    if (searchTerm) {
      filtered = filtered.filter(
        (lead) =>
          lead.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          lead.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          lead.phone?.includes(searchTerm) ||
          lead.inquiry?.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    if (statusFilter !== 'all') {
      const wanted = new Set(statusFilter.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));
      filtered = filtered.filter((lead) => wanted.has((lead.status || 'new').toLowerCase()));
    }

    if (projectFilter) {
      filtered = filtered.filter((lead) => lead.project_id === projectFilter);
    }
    if (needsProject) {
      filtered = filtered.filter((lead) => !lead.project_id);
    }
    if (sourceFilter !== 'all') {
      filtered = filtered.filter((lead) => (lead.source || '') === sourceFilter);
    }

    if (assignmentFilter === 'unassigned') {
      filtered = filtered.filter((lead) => !lead.assigned_to);
    } else if (assignmentFilter === 'assigned') {
      filtered = filtered.filter((lead) => Boolean(lead.assigned_to));
    }

    filtered.sort((a, b) => {
      if (sortBy === 'name') return (a.name || '').localeCompare(b.name || '');
      if (sortBy === 'status') return (a.status || '').localeCompare(b.status || '');
      return new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime();
    });

    setFilteredLeads(filtered);
  };

  const claimLead = async (leadId: string) => {
    setClaiming(leadId);
    try {
      const response = await fetch(`/api/leads/${leadId}/claim`, { method: 'POST' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not claim this lead');
      await fetchLeads(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not claim this lead');
    } finally {
      setClaiming(null);
    }
  };

  const moveCard = async (leadId: string, newStatus: string) => {
    if (newStatus === '__other') return;
    const lead = leads.find(l => l.id === leadId);
    if (!lead || columnIdFor(lead.status, columns) === newStatus) return;
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, status: newStatus } : l));
    setUpdating(leadId);
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Could not move this lead');
      }
    } catch (err) {
      setLeads(prev => prev.map(l => l.id === leadId ? lead : l));
      setMoveError(`${lead.name || 'Lead'} was not moved: ${err instanceof Error ? err.message : 'try again'}`);
    } finally { setUpdating(null); }
  };

  const onDragStart = (e: React.DragEvent, id: string) => { dragRef.current = id; setDragLeadId(id); e.dataTransfer.effectAllowed = 'move'; };
  const onDragOver = (e: React.DragEvent, colId: string) => { e.preventDefault(); setDragOverCol(colId); };
  const onDrop = (e: React.DragEvent, colId: string) => { e.preventDefault(); const id = dragRef.current; if (id) moveCard(id, colId); setDragLeadId(null); setDragOverCol(null); dragRef.current = null; };
  const onDragEnd = () => { setDragLeadId(null); setDragOverCol(null); dragRef.current = null; };

  function timeAgo(iso?: string) {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    const m = Math.floor(diff / 60000);
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  }

  const getStatusColor = (status: string) => {
    const statusLower = (status?.toLowerCase() || '').replace(/_/g, ' ');
    if (statusLower.includes('not interested') || statusLower === 'lost') return 'bg-red-100 text-red-800 border-red-200';
    if (statusLower.includes('new')) return 'bg-blue-100 text-blue-800 border-blue-200';
    if (statusLower.includes('interested')) return 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40';
    if (statusLower.includes('appointment') || statusLower.includes('scheduled')) return 'bg-purple-100 text-purple-800 border-purple-200';
    if (statusLower.includes('closed')) return 'bg-[var(--bg-warm)] text-[var(--fg)] border-[var(--border)]';
    return 'bg-sky-100 text-sky-800 border-sky-200';
  };

  const getCallStatusColor = (status: string) => {
    const statusLower = status?.toLowerCase() || '';
    if (statusLower.includes('completed')) return 'text-[var(--accent)]';
    if (statusLower.includes('pending')) return 'text-orange-600';
    if (statusLower.includes('in progress')) return 'text-blue-600';
    return 'text-[var(--fg-muted)]';
  };

  const uniqueStatuses = Array.from(
    new Set(
      [...leads.map((l) => l.status).filter(Boolean), statusFilter !== 'all' ? statusFilter : null].filter(
        Boolean
      ) as string[]
    )
  );

  // Don't show full-screen loading - keep header visible

  const actions = (
    <>
      {/* View toggle */}
      <div className="flex gap-0.5 p-0.5 bg-[var(--bg-warm)] rounded-lg">
        <button
          onClick={() => setViewMode('list')}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${viewMode === 'list' ? 'bg-[var(--bg-elevated)] text-[var(--fg)] shadow-sm' : 'text-[var(--fg-muted)] hover:text-[var(--fg-muted)]'}`}
          title="List view"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 10h16M4 14h16M4 18h16"/></svg>
          <span className="hidden sm:inline">List</span>
        </button>
        <button
          onClick={() => setViewMode('kanban')}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${viewMode === 'kanban' ? 'bg-[var(--bg-elevated)] text-[var(--fg)] shadow-sm' : 'text-[var(--fg-muted)] hover:text-[var(--fg-muted)]'}`}
          title="Kanban view"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><rect x="3" y="3" width="4" height="18" rx="1"/><rect x="10" y="6" width="4" height="15" rx="1"/><rect x="17" y="9" width="4" height="12" rx="1"/></svg>
          <span className="hidden sm:inline">Kanban</span>
        </button>
      </div>
      {canEditBoard && (
        <button
          type="button"
          onClick={() => setEditorOpen(true)}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bg-elevated)] border border-[var(--border)]"
        >
          Configure board
        </button>
      )}
      <button
        onClick={() => void fetchLeads(false)}
        disabled={loading}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--bg-warm)] hover:bg-[var(--bg-warm)] text-[var(--fg-muted)] rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
      >
        <svg className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
        {loading ? 'Loading...' : 'Refresh'}
      </button>
      {canEditBoard && (
        <button
          type="button"
          onClick={() => setShowAddMenu(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white rounded-lg text-xs font-semibold transition-colors shadow-sm"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          Add leads
        </button>
      )}
    </>
  );

  // Kanban view
  if (viewMode === 'kanban') {
    const board = filteredLeads.some((lead) => columnIdFor(lead.status, columns) === '__other')
      ? [...columns, { id: '__other', label: 'Other', color: 'text-[var(--fg)]', bg: 'bg-[var(--bg-warm)]', border: 'border-[var(--border)]', dot: 'bg-slate-500' }]
      : columns;
    const grouped = board.reduce((acc, col) => {
      acc[col.id] = filteredLeads.filter(l => columnIdFor(l.status, columns) === col.id);
      return acc;
    }, {} as Record<string, Lead[]>);

    return (
      <AppShell title="Leads" actions={actions}>
        {showAddMenu && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={() => setShowAddMenu(false)}>
            <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-lg" onClick={(e) => e.stopPropagation()}>
              <h2 className="text-lg font-semibold text-[var(--fg)]">Add leads</h2>
              <p className="mt-1 text-sm text-[var(--fg-muted)]">Add one contact, import a CSV, or connect a lead source.</p>
              <div className="mt-4 flex flex-col gap-2">
                <Link href="/data" className="rounded-xl border border-[var(--border)] px-4 py-3 text-sm font-semibold hover:bg-[var(--bg-warm)]" onClick={() => setShowAddMenu(false)}>Add one or import CSV</Link>
                <Link href="/integrations" className="rounded-xl border border-[var(--border)] px-4 py-3 text-sm font-semibold hover:bg-[var(--bg-warm)]" onClick={() => setShowAddMenu(false)}>Connect a source</Link>
                <button type="button" className="cf-btn-secondary mt-1" onClick={() => setShowAddMenu(false)}>Close</button>
              </div>
            </div>
          </div>
        )}
        <KanbanEditor
          open={editorOpen}
          onClose={() => setEditorOpen(false)}
          onSaved={() => {
            fetch('/api/crm-data?action=lead-statuses')
              .then((response) => response.json())
              .then((data) => {
                const next = (data.statuses || [])
                  .filter((status: { archived?: boolean }) => !status.archived)
                  .map((status: { key: string; label: string; color?: string }) => {
                    const tone = STATUS_STYLES[status.color || 'slate'] || STATUS_STYLES.slate;
                    return { id: status.key, label: status.label, color: tone.color, bg: tone.bg, border: tone.border, dot: tone.dot };
                  });
                if (next.length > 0) setColumns(next);
              })
              .catch(() => undefined);
          }}
        />
        <div className="p-4 sm:p-5 h-full flex flex-col">
          {moveError && (
            <div className="mb-3 flex items-start justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-700 dark:text-red-300">
              <span>{moveError}</span>
              <button type="button" className="text-xs font-semibold underline" onClick={() => setMoveError(null)}>OK</button>
            </div>
          )}
          {/* Quick filter bar */}
          <div className="flex gap-2 mb-3 shrink-0">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search leads…"
              className="flex-1 px-3 py-2 border border-[var(--border)] rounded-xl focus:ring-2 focus:ring-[var(--accent)]/30 focus:border-[var(--accent)]/40 text-sm text-[var(--fg)] placeholder:text-[var(--fg-muted)] outline-none"
            />
            <p className="text-xs text-[var(--fg-muted)] flex items-center">{filteredLeads.length} leads</p>
            {filtersActive && (
              <button type="button" onClick={clearFilters} className="text-xs font-semibold text-[var(--accent)]">Clear filters</button>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-3 overflow-x-auto pb-4 flex-1 min-h-0">
            {board.map(col => {
              const cards = grouped[col.id] || [];
              const isOver = dragOverCol === col.id;
              return (
                <div
                  key={col.id}
                  onDragOver={e => onDragOver(e, col.id)}
                  onDrop={e => onDrop(e, col.id)}
                  onDragLeave={() => setDragOverCol(null)}
                  className={`flex flex-col w-full sm:shrink-0 sm:w-[240px] rounded-2xl border transition-all ${isOver ? `${col.border} ${col.bg} shadow-lg` : 'border-[var(--border)] bg-[var(--bg)]'}`}
                >
                  <div className={`px-3 py-2.5 rounded-t-2xl border-b ${col.border} ${col.bg} shrink-0 flex items-center justify-between`}>
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${col.dot}`} />
                      <span className={`text-xs font-bold ${col.color}`}>{col.label}</span>
                    </div>
                    <span className={`text-xs font-bold px-1.5 py-0.5 rounded-full ${col.bg} ${col.color} border ${col.border}`}>{cards.length}</span>
                  </div>
                  <div className="flex-1 overflow-y-auto p-2 space-y-2">
                    {cards.length === 0 && (
                      <div className={`border-2 border-dashed rounded-xl p-5 flex items-center justify-center ${isOver ? `${col.border} ${col.bg}` : 'border-[var(--border)]'}`}>
                        <p className="text-xs text-[var(--fg-muted)]">Drop here</p>
                      </div>
                    )}
                    {cards.map(lead => (
                      <div
                        key={lead.id}
                        draggable
                        onDragStart={e => onDragStart(e, lead.id ?? '')}
                        onDragEnd={onDragEnd}
                        className={`bg-[var(--bg-elevated)] border rounded-xl p-3 cursor-grab active:cursor-grabbing shadow-sm hover:shadow-md transition-all group ${
                          updating === lead.id ? 'opacity-50 pointer-events-none' : ''
                        } ${dragLeadId === lead.id ? 'opacity-40 scale-95' : 'border-[var(--border)] hover:border-[var(--accent)]'}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${col.bg} ${col.color}`}>
                              {lead.name?.charAt(0)?.toUpperCase() || '?'}
                            </div>
                            <div className="min-w-0">
                              <Link href={`/leads/${lead.id}`} onClick={e => e.stopPropagation()} className="text-xs font-bold text-[var(--fg)] truncate block hover:text-[var(--accent)] transition-colors">
                                {lead.name}
                              </Link>
                              <p className="text-[10px] text-[var(--fg-muted)]">{lead.phone}</p>
                            </div>
                          </div>
                        </div>
                        {lead.inquiry && <p className="text-[10px] text-[var(--fg-muted)] leading-snug line-clamp-2 mt-1.5">{lead.inquiry}</p>}
                        <div className="flex items-center justify-between mt-1.5">
                          {lead.source && <span className="text-[9px] font-semibold bg-[var(--bg-warm)] text-[var(--fg-muted)] px-1.5 py-0.5 rounded-full uppercase">{lead.source}</span>}
                          <span className="text-[9px] text-[var(--fg-muted)] ml-auto">{timeAgo(lead.timestamp)}</span>
                        </div>
                        {!lead.assigned_to && (
                          <button
                            type="button"
                            onClick={() => lead.id && void claimLead(lead.id)}
                            disabled={claiming === lead.id}
                            className="mt-2 text-[10px] font-semibold text-[var(--accent)]"
                          >
                            {claiming === lead.id ? 'Saving…' : 'Take this lead'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </AppShell>
    );
  }

  const pageSize = 25;
  const pageCount = Math.max(1, Math.ceil(filteredLeads.length / pageSize));
  const visibleLeads = filteredLeads.slice((page - 1) * pageSize, page * pageSize);

  return (
    <AppShell title="Leads" actions={actions}>
      {showAddMenu && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={() => setShowAddMenu(false)}>
          <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-lg" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold text-[var(--fg)]">Add leads</h2>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">Add one contact, import a CSV, or connect a lead source.</p>
            <div className="mt-4 flex flex-col gap-2">
              <Link href="/data" className="rounded-xl border border-[var(--border)] px-4 py-3 text-sm font-semibold hover:bg-[var(--bg-warm)]" onClick={() => setShowAddMenu(false)}>Add one or import CSV</Link>
              <Link href="/integrations" className="rounded-xl border border-[var(--border)] px-4 py-3 text-sm font-semibold hover:bg-[var(--bg-warm)]" onClick={() => setShowAddMenu(false)}>Connect a source</Link>
              <button type="button" className="cf-btn-secondary mt-1" onClick={() => setShowAddMenu(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
      <KanbanEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        onSaved={() => {
          fetch('/api/crm-data?action=lead-statuses')
            .then((response) => response.json())
            .then((data) => {
              const next = (data.statuses || [])
                .filter((status: { archived?: boolean }) => !status.archived)
                .map((status: { key: string; label: string; color?: string }) => {
                  const tone = STATUS_STYLES[status.color || 'slate'] || STATUS_STYLES.slate;
                  return { id: status.key, label: status.label, color: tone.color, bg: tone.bg, border: tone.border, dot: tone.dot };
                });
              if (next.length > 0) setColumns(next);
            })
            .catch(() => undefined);
        }}
      />
      <div className="p-4 sm:p-6 lg:p-8">
        {/* Filters */}
        <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-4 sm:p-5 mb-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by name, email, phone..."
              className="w-full px-4 py-2.5 border border-[var(--border)] rounded-xl focus:ring-2 focus:ring-[var(--accent)]/30 focus:border-[var(--accent)]/40 transition-all text-sm text-[var(--fg)] placeholder:text-[var(--fg-muted)] outline-none"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-4 py-2.5 border border-[var(--border)] rounded-xl focus:ring-2 focus:ring-[var(--accent)]/30 focus:border-[var(--accent)]/40 transition-all text-sm text-[var(--fg)] outline-none bg-[var(--bg-elevated)]"
            >
              <option value="all">All statuses</option>
              {statusFilter.includes(',') && <option value={statusFilter}>Interested or better</option>}
              {Array.from(new Set([...columns.map((col) => col.id), ...uniqueStatuses.filter((s) => !s.includes(','))])).map((status) => (
                <option key={status} value={status}>{statusLabel(status)}</option>
              ))}
            </select>
            <select value={assignmentFilter} onChange={(event) => setAssignmentFilter(event.target.value)} className="w-full px-4 py-2.5 border border-[var(--border)] rounded-xl text-sm bg-[var(--bg-elevated)]">
              <option value="all">All assignments</option>
              <option value="unassigned">Unassigned</option>
              <option value="assigned">Assigned</option>
            </select>
            <select value={sortBy} onChange={(event) => setSortBy(event.target.value as 'newest' | 'name' | 'status')} className="w-full px-4 py-2.5 border border-[var(--border)] rounded-xl text-sm bg-[var(--bg-elevated)]">
              <option value="newest">Newest</option>
              <option value="name">Name</option>
              <option value="status">Status</option>
            </select>
          </div>
          <p className="mt-3 text-xs text-[var(--fg-muted)]">
            Showing <span className="font-semibold text-[var(--accent)]">{filteredLeads.length}</span> of <span className="font-semibold text-[var(--fg)]">{leads.length}</span> leads
            {projectFilter && <>{' '}in {leads.find((lead) => lead.project_id === projectFilter)?.project_name || 'one project'}</>}
            {needsProject && <>{' '}with no project</>}
            {sourceFilter !== 'all' && <>{' '}from {sourceFilter.replace(/_/g, ' ')}</>}
            {filtersActive && (
              <>
                {' · '}
                <button type="button" className="font-semibold text-[var(--accent)]" onClick={clearFilters}>Clear filters</button>
              </>
            )}
          </p>
        </div>

        {/* List */}
        {error ? (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-2xl p-6">
            <p className="text-red-700 dark:text-red-400 text-sm font-medium">{error}</p>
            <button type="button" onClick={() => void fetchLeads(false)} className="mt-3 rounded-full border border-red-300 px-3 py-1 text-xs font-semibold text-red-700 dark:text-red-300">Retry</button>
          </div>
        ) : filteredLeads.length === 0 ? (
          <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] p-14 text-center">
            <p className="text-[var(--fg-muted)] text-sm font-medium">{loading && leads.length === 0 ? 'Loading leads…' : leads.length === 0 ? 'No leads yet' : 'No leads match these filters'}</p>
            {filtersActive && !loading && (
              <button type="button" onClick={clearFilters} className="mt-3 text-xs font-semibold text-[var(--accent)]">Clear filters</button>
            )}
            {!filtersActive && !loading && leads.length === 0 && canEditBoard && (
              <Link href="/data" className="mt-3 inline-block text-xs font-semibold text-[var(--accent)]">Add your first leads</Link>
            )}
          </div>
        ) : (
          <>
            {/* Mobile: card list */}
            <div className={`md:hidden space-y-2 transition-opacity ${loading ? 'opacity-60' : ''}`}>
              {visibleLeads.map((lead, index) => (
                <Link key={lead.id || index} href={`/leads/${lead.id}`}
                  className="block bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-4 hover:border-[var(--accent)] transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold shrink-0 ${getStatusColor(lead.status || '')}`}>
                        {lead.name?.charAt(0)?.toUpperCase() || '?'}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[var(--fg)] truncate">{lead.name || 'N/A'}</p>
                        <p className="text-xs text-[var(--fg-muted)]">
                          {lead.phone || 'N/A'}
                          {lead.score != null ? ` · score ${lead.score}/100` : ''}
                        </p>
                      </div>
                    </div>
                    <span className={`shrink-0 px-2 py-0.5 text-[10px] font-bold rounded-full border uppercase tracking-wide ${getStatusColor(lead.status || '')}`}>
                      {statusLabel(lead.status)}
                    </span>
                  </div>
                  {lead.inquiry && (
                    <p className="text-xs text-[var(--fg-muted)] mt-2 line-clamp-2 pl-12">{lead.inquiry}</p>
                  )}
                  {(getEffectiveScheduledCallAt(lead) && !lead.call_initiated) || lead.active_call?.label ? (
                    <div className="mt-2 pl-12 flex flex-wrap items-center gap-2">
                      {lead.active_call?.label && (
                        <span className="text-[11px] font-semibold text-[var(--accent)]">{lead.active_call.label}</span>
                      )}
                      {getEffectiveScheduledCallAt(lead) && !lead.call_initiated && (
                        <ScheduledCallCountdown
                          compact
                          scheduledAtIso={getEffectiveScheduledCallAt(lead)!}
                          callInitiated={!!lead.call_initiated}
                        />
                      )}
                    </div>
                  ) : null}
                </Link>
              ))}
            </div>

            {/* Desktop: table */}
            <div className={`hidden md:block bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm overflow-hidden transition-opacity ${loading ? 'opacity-60' : ''}`}>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-[var(--border)]">
                  <thead>
                    <tr className="bg-[var(--bg)]/80">
                      <th className="px-5 py-3 text-left text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wider">Name</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wider">Contact</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wider hidden lg:table-cell">Inquiry</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wider">Status</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wider hidden xl:table-cell">AI call</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wider hidden xl:table-cell">Appt</th>
                      <th className="px-5 py-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {visibleLeads.map((lead, index) => (
                      <tr key={lead.id || index} className="hover:bg-[var(--bg-warm)]/70 transition-colors">
                        <td className="px-5 py-3.5">
                          <Link href={`/leads/${lead.id}`} className="group block">
                            <p className="text-sm font-semibold text-[var(--fg)] group-hover:text-[var(--accent)] transition-colors">
                              {lead.name || 'N/A'}
                            </p>
                            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                              {lead.project_name || 'No project'}
                              {lead.source ? ` · ${lead.source}` : ''}
                              {lead.score != null ? ` · ${lead.score}/100 ${lead.temperature || ''}` : ''}
                            </p>
                          </Link>
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="text-sm text-[var(--fg)]">{lead.phone || 'N/A'}</p>
                          <p className="text-xs text-[var(--fg-muted)] truncate max-w-[160px]">{lead.email || '—'}</p>
                        </td>
                        <td className="px-5 py-3.5 hidden lg:table-cell">
                          <p className="text-xs text-[var(--fg-muted)] max-w-xs truncate">{lead.inquiry || '—'}</p>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={`px-2.5 py-1 text-xs font-semibold rounded-full border ${getStatusColor(lead.status || '')}`}>
                            {statusLabel(lead.status)}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 hidden xl:table-cell">
                          {lead.active_call?.label ? (
                            <span className="text-xs font-semibold text-[var(--accent)]">{lead.active_call.label}</span>
                          ) : getEffectiveScheduledCallAt(lead) && !lead.call_initiated ? (
                            <ScheduledCallCountdown
                              compact
                              scheduledAtIso={getEffectiveScheduledCallAt(lead)!}
                              callInitiated={!!lead.call_initiated}
                            />
                          ) : (
                            <span className={`text-xs font-medium ${getCallStatusColor(lead.ai_call_status || '')}`}>
                              {!lead.ai_call_status || lead.ai_call_status === 'Pending' ? 'Not called yet' : lead.ai_call_status}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 hidden xl:table-cell">
                          <span className="text-xs text-[var(--fg-muted)]">
                            {lead.appointment_status === 'Scheduled' && lead.appointment_date
                              ? new Date(lead.appointment_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
                              : '—'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            {!lead.assigned_to && lead.id && (
                              <button type="button" onClick={() => void claimLead(lead.id!)} disabled={claiming === lead.id} className="text-xs font-semibold text-[var(--fg-muted)]">
                                {claiming === lead.id ? 'Saving…' : 'Take this lead'}
                              </button>
                            )}
                            <Link href={`/leads/${lead.id}`} className="whitespace-nowrap text-xs font-semibold text-[var(--accent)] hover:text-[var(--accent)] transition-colors">
                              Open →
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
        {filteredLeads.length > pageSize && (
          <div className="mt-4 flex items-center justify-between text-xs">
            <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)} className="px-3 py-2 rounded-xl bg-[var(--bg-warm)] disabled:opacity-40">Previous</button>
            <span>Page {page} of {pageCount}</span>
            <button type="button" disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)} className="px-3 py-2 rounded-xl bg-[var(--bg-warm)] disabled:opacity-40">Next</button>
          </div>
        )}
      </div>
    </AppShell>
  );
}

export default function LeadsPageWithParams() {
  return (
    <Suspense
      fallback={
        <AppShell title="Leads">
          <div className="flex items-center justify-center h-64">
            <div className="w-8 h-8 border-2 border-[var(--accent)]/40 border-t-transparent rounded-full animate-spin" />
          </div>
        </AppShell>
      }
    >
      <LeadsPage />
    </Suspense>
  );
}
