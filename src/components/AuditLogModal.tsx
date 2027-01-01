import { useMemo, useState } from 'react';
import { History, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { AuditLogArea, AuditLogEntry, TeamMember, UserRole } from '../types';

interface AuditLogModalProps {
  open: boolean;
  onClose: () => void;
  logs: AuditLogEntry[];
  teamMembers?: TeamMember[];
  loading?: boolean;
  onRefresh?: () => void;
}

const AREA_LABELS: Record<AuditLogArea | 'all', string> = {
  all: 'সব',
  wholesale: 'পাইকারি',
  finance: 'লাভ-ক্ষতি',
  inventory: 'ইনভেন্টরি',
  products: 'পণ্য',
  orders: 'অর্ডার',
  settings: 'সেটিংস',
  integrations: 'ইন্টিগ্রেশন',
};

const AREA_STYLES: Record<AuditLogArea, string> = {
  wholesale: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  finance: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  inventory: 'bg-amber-50 text-amber-800 border-amber-200',
  products: 'bg-sky-50 text-sky-700 border-sky-200',
  orders: 'bg-slate-100 text-slate-700 border-slate-200',
  settings: 'bg-violet-50 text-violet-700 border-violet-200',
  integrations: 'bg-rose-50 text-rose-700 border-rose-200',
};

const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'মালিক',
  admin: 'অ্যাডমিন',
  moderator: 'মডারেটর',
  staff: 'স্টাফ',
};

function formatBnTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso || '—';
  try {
    return new Intl.DateTimeFormat('bn-BD', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function AuditLogModal({
  open,
  onClose,
  logs,
  teamMembers = [],
  loading = false,
  onRefresh,
}: AuditLogModalProps) {
  const [selectedArea, setSelectedArea] = useState<AuditLogArea | 'all'>('all');

  const nameByEmail = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of teamMembers) {
      if (m.email && m.displayName?.trim()) {
        map.set(m.email.trim().toLowerCase(), m.displayName.trim());
      }
    }
    return map;
  }, [teamMembers]);

  const filtered = useMemo(() => {
    if (selectedArea === 'all') return logs;
    return logs.filter((entry) => entry.area === selectedArea);
  }, [logs, selectedArea]);

  if (!open) return null;

  const areas: Array<AuditLogArea | 'all'> = [
    'all',
    'wholesale',
    'finance',
    'products',
    'orders',
    'settings',
    'inventory',
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 sm:p-5 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <History className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 leading-tight truncate">
                পরিবর্তন লগ (অডিট ইতিহাস)
              </h2>
              <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>কে কখন কী পরিবর্তন করেছে — ক্লাউডে স্থায়ীভাবে সংরক্ষিত</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                title="রিফ্রেশ"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">রিফ্রেশ</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto bg-white">
          {areas.map((area) => {
            const active = selectedArea === area;
            const count =
              area === 'all' ? logs.length : logs.filter((entry) => entry.area === area).length;
            return (
              <button
                key={area}
                type="button"
                onClick={() => setSelectedArea(area)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap border transition cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {AREA_LABELS[area]} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-3 space-y-2.5 bg-slate-50/40">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              এই বিভাগে এখনো কোনো পরিবর্তনের রেকর্ড নেই।
            </div>
          ) : (
            filtered.map((entry) => (
              <div
                key={entry.id}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                        AREA_STYLES[entry.area] || AREA_STYLES.settings
                      }`}
                    >
                      {AREA_LABELS[entry.area] || entry.area}
                    </span>
                    <span className="text-xs font-semibold text-slate-800 break-words">
                      {entry.summary}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 whitespace-nowrap">
                    {formatBnTime(entry.timestamp)}
                  </span>
                </div>

                {(entry.beforeSummary || entry.afterSummary) && (
                  <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                    {entry.beforeSummary && (
                      <div className="rounded-lg bg-rose-50/70 border border-rose-100 px-2.5 py-1.5 text-rose-800 break-words">
                        <span className="font-semibold">আগে: </span>
                        {entry.beforeSummary}
                      </div>
                    )}
                    {entry.afterSummary && (
                      <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 px-2.5 py-1.5 text-emerald-800 break-words">
                        <span className="font-semibold">পরে: </span>
                        {entry.afterSummary}
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  {(() => {
                    const emailKey = (entry.actorEmail || '').trim().toLowerCase();
                    const assignedName = nameByEmail.get(emailKey);
                    return assignedName ? (
                      <>
                        <span className="font-semibold text-slate-800">{assignedName}</span>
                        <span className="text-slate-400 truncate">({entry.actorEmail})</span>
                      </>
                    ) : (
                      <span className="truncate font-medium text-slate-700">
                        {entry.actorEmail || 'অজানা ব্যবহারকারী'}
                      </span>
                    );
                  })()}
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                    {ROLE_LABELS[entry.actorRole] || entry.actorRole}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
