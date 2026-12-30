import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pause, Play, Search, Trash2 } from 'lucide-react';
import type { Platform, ReplyLog } from '../types';
import { apiFetch } from '../utils/api';
import {
  DEFAULT_DATE_FILTER,
  isDateInFilter,
  type DateFilterState,
} from '../utils/dateFilter';
import { DateFilterBar } from './DateFilterBar';

interface LogsViewProps {
  logs: ReplyLog[];
  onClearLogs: () => Promise<void>;
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('bn-BD', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

const STATUS_LABEL: Record<ReplyLog['status'], { text: string; className: string }> = {
  simulated: { text: 'লাইভ টেস্ট', className: 'text-slate-600' },
  sent: { text: 'পাঠানো হয়েছে', className: 'text-teal-700' },
  logged: { text: 'লগ সংরক্ষিত', className: 'text-amber-700' },
  failed: { text: 'ব্যর্থ হয়েছে', className: 'text-red-700' },
};

const PLATFORM_LABEL: Record<Platform, string> = {
  whatsapp: 'WhatsApp Business',
  messenger: 'Meta Business Suite',
  notification: 'ফোন নোটিফিকেশন',
};

export function LogsView({ logs, onClearLogs }: LogsViewProps) {
  const [search, setSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'all' | Platform>('all');
  const [dateFilter, setDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [clearing, setClearing] = useState(false);
  const [pausedNames, setPausedNames] = useState<Map<string, { key: string; until: string }>>(
    () => new Map()
  );
  const [busySender, setBusySender] = useState<string | null>(null);

  const loadPaused = useCallback(async () => {
    try {
      const res = await apiFetch('/api/customers/ai-paused');
      if (!res.ok) return;
      const data = await res.json();
      const map = new Map<string, { key: string; until: string }>();
      for (const item of Array.isArray(data?.paused) ? data.paused : []) {
        const nameKey = String(item.displayName || '').trim().toLowerCase();
        if (nameKey) map.set(nameKey, { key: String(item.key || ''), until: String(item.aiPausedUntil || '') });
      }
      setPausedNames(map);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadPaused();
  }, [loadPaused]);

  async function handleTogglePause(log: ReplyLog, isPaused: boolean) {
    const cleanName = log.senderName.replace(/\s*\([^)]+\)\s*$/, '').trim() || log.senderName;
    const lookupKey = cleanName.toLowerCase();
    const existing = pausedNames.get(lookupKey) || pausedNames.get(log.senderName.toLowerCase());
    setBusySender(log.id);
    try {
      const res = await apiFetch('/api/customers/ai-pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: existing?.key || undefined,
          senderName: cleanName,
          platform: log.platform,
          mode: isPaused ? 'resume' : '2h',
        }),
      });
      if (res.ok) {
        await loadPaused();
      }
    } finally {
      setBusySender(null);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (platformFilter !== 'all' && log.platform !== platformFilter) return false;
      if (!isDateInFilter(log.timestamp, dateFilter)) return false;
      if (!q) return true;
      return (
        log.senderName.toLowerCase().includes(q) ||
        log.customerMessage.toLowerCase().includes(q) ||
        log.replyMessage.toLowerCase().includes(q) ||
        (log.matchedProductName || '').toLowerCase().includes(q)
      );
    });
  }, [logs, search, platformFilter, dateFilter]);

  async function handleClear() {
    setClearing(true);
    try {
      await onClearLogs();
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="মেসেজ বা প্রোডাক্টের নাম খুঁজুন..."
              className="w-full h-10 pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center p-1 bg-slate-100 rounded-lg">
            {(['all', 'whatsapp', 'messenger', 'notification'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setPlatformFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  platformFilter === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab === 'all' ? 'সব' : PLATFORM_LABEL[tab]}
              </button>
            ))}
          </div>
        </div>

        {logs.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            disabled={clearing}
            className="h-10 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            লগ পরিষ্কার করুন
          </button>
        )}
      </div>

      <DateFilterBar
        value={dateFilter}
        onChange={setDateFilter}
        matchCount={filtered.length}
        countSuffix="টি লগ"
        compact
      />

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-base font-medium text-slate-900">কোনো রিপ্লাই ইতিহাস নেই</p>
            <p className="text-sm text-slate-500">
              WhatsApp Business ও Meta Business Suite থেকে কাস্টমার মেসেজ এলে অথবা রিপ্লাই টেস্টারে
              যাচাই করলে প্রতিটি মেসেজ ও উত্তর এখানে জমা হবে।
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filtered.map((log) => {
              const st = STATUS_LABEL[log.status];
              return (
                <article key={log.id} className="p-5 hover:bg-slate-50/50 transition-colors">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-800">{log.senderName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{PLATFORM_LABEL[log.platform]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{log.intent}</span>
                      {log.matchedProductName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-700">{log.matchedProductName}</span>
                        </>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {(() => {
                        const cleanName = log.senderName.replace(/\s*\([^)]+\)\s*$/, '').trim().toLowerCase();
                        const paused =
                          pausedNames.has(cleanName) ||
                          pausedNames.has(log.senderName.toLowerCase());
                        return (
                          <button
                            type="button"
                            disabled={busySender === log.id}
                            onClick={() => void handleTogglePause(log, paused)}
                            className={`h-6 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                              paused
                                ? 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {paused ? <Play className="h-2.5 w-2.5" /> : <Pause className="h-2.5 w-2.5" />}
                            {paused ? 'AI চালু' : 'AI বিরতি'}
                          </button>
                        );
                      })()}
                      <span className={`font-medium ${st.className}`}>{st.text}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {(log.latencyMs / 1000).toFixed(2)}s
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatDateTime(log.timestamp)}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                    <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-3.5">
                      <p className="text-xs text-slate-500 mb-1">কাস্টমারের মেসেজ</p>
                      <p className="text-slate-800 leading-relaxed whitespace-pre-line">
                        {log.customerMessage}
                      </p>
                    </div>
                    <div className="bg-teal-50/50 border border-teal-100 rounded-lg p-3.5">
                      <p className="text-xs text-teal-800 mb-1">অটো রিপ্লাই</p>
                      <p className="text-slate-900 leading-relaxed whitespace-pre-line">
                        {log.replyMessage || log.errorMessage || '—'}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
