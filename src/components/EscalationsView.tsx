import { useState } from 'react';
import {
  Phone,
  MessageCircle,
  Trash2,
  RefreshCw,
  Handshake,
  Check,
} from 'lucide-react';
import type {
  Escalation,
  EscalationStatus,
  StoreSettings,
} from '../types';
import { buildTelUrl, buildWhatsAppEscalationUrl } from '../utils/contact';
import { apiFetch } from '../utils/api';
import {
  DEFAULT_DATE_FILTER,
  isDateInFilter,
  type DateFilterState,
} from '../utils/dateFilter';
import { DateFilterBar } from './DateFilterBar';

interface EscalationsViewProps {
  escalations: Escalation[];
  settings?: StoreSettings;
  onEscalationsChange: (next: Escalation[]) => void;
  onDeleteEscalation?: (id: string) => void;
}

type FilterKey =
  | 'all'
  | 'open'
  | 'cancel_request'
  | 'discount'
  | 'wholesale'
  | 'contacted'
  | 'resolved';

const CATEGORY_META = {
  discount: { label: 'দামাদামি / ডিসকাউন্ট', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  wholesale: { label: 'হোলসেল / পাইকারি', badge: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  both: { label: 'দামাদামি ও হোলসেল', badge: 'bg-purple-50 text-purple-800 border-purple-200' },
  cancel_request: {
    label: 'ক্যানসেল অনুরোধ',
    badge: 'bg-rose-100 text-rose-900 border-rose-300',
  },
  other: {
    label: 'এডমিন রিভিউ / বিশেষ',
    badge: 'bg-sky-50 text-sky-800 border-sky-200',
  },
};

const STATUS_META: Record<EscalationStatus, { label: string; badge: string }> = {
  open: { label: 'অপেক্ষমাণ', badge: 'bg-rose-50 text-rose-800 border-rose-200' },
  contacted: { label: 'যোগাযোগ হয়েছে', badge: 'bg-blue-50 text-blue-800 border-blue-200' },
  resolved: { label: 'সমাধান সম্পন্ন', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
};

export function EscalationsView({
  escalations,
  settings,
  onEscalationsChange,
  onDeleteEscalation,
}: EscalationsViewProps) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [dateFilter, setDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [refreshing, setRefreshing] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, { phone: string; note: string }>>({});
  const [savedId, setSavedId] = useState<string | null>(null);

  async function refreshList() {
    setRefreshing(true);
    try {
      const res = await apiFetch('/api/escalations');
      if (!res.ok) return;
      const data = (await res.json()) as { escalations: Escalation[] };
      onEscalationsChange(data.escalations || []);
    } finally {
      setRefreshing(false);
    }
  }

  async function handleUpdate(id: string, patch: Partial<Escalation>) {
    const res = await apiFetch(`/api/escalations/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as Escalation;
    onEscalationsChange(escalations.map((e) => (e.id === updated.id ? updated : e)));
    setSavedId(updated.id);
    setTimeout(() => setSavedId(null), 1800);
  }

  async function handleDelete(id: string) {
    const res = await apiFetch(`/api/escalations/${id}`, { method: 'DELETE' });
    if (!res.ok) return;
    onEscalationsChange(escalations.filter((e) => e.id !== id));
    onDeleteEscalation?.(id);
  }

  const dateScoped = escalations.filter((e) => isDateInFilter(e.createdAt, dateFilter));
  const openCount = dateScoped.filter((e) => e.status === 'open').length;
  const cancelCount = dateScoped.filter((e) => e.category === 'cancel_request').length;
  const discountCount = dateScoped.filter((e) => e.category === 'discount' || e.category === 'both').length;
  const wholesaleCount = dateScoped.filter((e) => e.category === 'wholesale' || e.category === 'both').length;

  const filtered = dateScoped.filter((e) => {
    if (filter === 'all') return true;
    if (filter === 'open' || filter === 'contacted' || filter === 'resolved') return e.status === filter;
    if (filter === 'cancel_request') return e.category === 'cancel_request';
    if (filter === 'discount') return e.category === 'discount' || e.category === 'both';
    if (filter === 'wholesale') return e.category === 'wholesale' || e.category === 'both';
    return true;
  });

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">মোট রিকোয়েস্ট</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{dateScoped.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">যোগাযোগের অপেক্ষায়</p>
          <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">{openCount}</p>
        </div>
        <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-4">
          <p className="text-xs text-rose-700">ক্যানসেল অনুরোধ</p>
          <p className="mt-1 text-2xl font-bold text-rose-800 tabular-nums">{cancelCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">দামাদামি / ডিসকাউন্ট</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">{discountCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">হোলসেল / পাইকারি</p>
          <p className="mt-1 text-2xl font-bold text-indigo-700 tabular-nums">{wholesaleCount}</p>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'সব'],
                ['open', 'অপেক্ষমাণ'],
                ['cancel_request', 'ক্যানসেল অনুরোধ'],
                ['discount', 'দামাদামি'],
                ['wholesale', 'হোলসেল'],
                ['contacted', 'যোগাযোগ হয়েছে'],
                ['resolved', 'সমাধান'],
              ] as [FilterKey, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${
                  filter === key
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={refreshList}
            disabled={refreshing}
            className="h-9 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            রিফ্রেশ
          </button>
        </div>

        <DateFilterBar
          value={dateFilter}
          onChange={setDateFilter}
          matchCount={filtered.length}
          countSuffix="টি রিকোয়েস্ট"
          compact
        />

        <p className="text-xs text-slate-500 leading-relaxed">
          কাস্টমার অর্ডার ক্যানসেল করতে চাইলে, দাম কমানোর কথা বললে বা হোলসেল / পাইকারি নিতে চাইলে চ্যাটগুলো স্বয়ংক্রিয়ভাবে এখানে আলাদা করে জমা হয়, যাতে অ্যাডমিন বা মডারেটর সরাসরি কল বা WhatsApp-এ যোগাযোগ করতে পারেন।
        </p>

        {filtered.length === 0 ? (
          <div className="py-12 text-center space-y-2 text-slate-500">
            <Handshake className="h-8 w-8 mx-auto text-slate-300" />
            <p className="text-sm font-medium text-slate-700">এখনো কোনো ফলো-আপ রিকোয়েস্ট নেই</p>
            <p className="text-xs">
              কেউ &quot;ক্যানসেল&quot;, &quot;দাম কমান&quot;, &quot;ডিসকাউন্ট&quot; বা &quot;হোলসেল&quot; লিখলেই এখানে চলে আসবে।
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((esc) => {
              const cat = CATEGORY_META[esc.category];
              const st = STATUS_META[esc.status];
              const draft = noteDrafts[esc.id] ?? { phone: esc.phone || '', note: esc.teamNote || '' };
              const telUrl = buildTelUrl(draft.phone || esc.phone);
              const waUrl = buildWhatsAppEscalationUrl(
                { ...esc, phone: draft.phone || esc.phone },
                settings?.shopName
              );

              return (
                <div key={esc.id} className="py-4 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 text-[11px] font-medium border rounded-md ${cat.badge}`}>
                          {cat.label}
                        </span>
                        <span className={`px-2 py-0.5 text-[11px] font-medium border rounded-md ${st.badge}`}>
                          {st.label}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {esc.platform === 'messenger' ? 'Messenger' : 'WhatsApp'} ·{' '}
                          {new Date(esc.updatedAt || esc.createdAt).toLocaleString('bn-BD', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {savedId === esc.id && (
                          <span className="text-[11px] text-teal-700 inline-flex items-center gap-0.5">
                            <Check className="h-3 w-3" /> সেভ হয়েছে
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900">
                          {esc.senderName}
                          {esc.phone ? ` · ${esc.phone}` : ''}
                        </p>
                        {esc.matchedProductName && (
                          <span className="text-xs text-slate-500">({esc.matchedProductName})</span>
                        )}
                        {telUrl && (
                          <a
                            href={telUrl}
                            className="h-7 px-2 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-800 inline-flex items-center gap-1 text-[11px] font-medium"
                          >
                            <Phone className="h-3.5 w-3.5" />
                            কল
                          </a>
                        )}
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-7 px-2 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 inline-flex items-center gap-1 text-[11px] font-medium"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp
                          </a>
                        )}
                      </div>

                      <div className="space-y-1.5 text-xs">
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 whitespace-pre-line">
                          <span className="font-semibold text-slate-900">কাস্টমার: </span>
                          {esc.customerMessage}
                        </div>
                        {esc.replyMessage && (
                          <div className="p-2.5 bg-teal-50/70 border border-teal-100 rounded-lg text-teal-900 whitespace-pre-line">
                            <span className="font-semibold">অটো-রিপ্লাই: </span>
                            {esc.replyMessage}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          placeholder="নম্বর যোগ করুন (যদি না থাকে)"
                          value={draft.phone}
                          onChange={(e) =>
                            setNoteDrafts({
                              ...noteDrafts,
                              [esc.id]: { ...draft, phone: e.target.value },
                            })
                          }
                          className="h-8 w-44 px-2.5 border border-slate-200 rounded-lg text-xs"
                        />
                        <input
                          type="text"
                          placeholder="টিমের নোট (যেমন: ১০ পিস ৬৫০ টাকা বলা হয়েছে)"
                          value={draft.note}
                          onChange={(e) =>
                            setNoteDrafts({
                              ...noteDrafts,
                              [esc.id]: { ...draft, note: e.target.value },
                            })
                          }
                          className="h-8 flex-1 min-w-[200px] px-2.5 border border-slate-200 rounded-lg text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdate(esc.id, {
                              phone: draft.phone.trim(),
                              teamNote: draft.note.trim(),
                            })
                          }
                          className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                        >
                          সেভ
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={esc.status}
                        onChange={(e) =>
                          handleUpdate(esc.id, { status: e.target.value as EscalationStatus })
                        }
                        className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 cursor-pointer"
                      >
                        <option value="open">অপেক্ষমাণ</option>
                        <option value="contacted">যোগাযোগ হয়েছে</option>
                        <option value="resolved">সমাধান সম্পন্ন</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleDelete(esc.id)}
                        className="h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-red-600 border border-slate-200 rounded-lg cursor-pointer"
                        aria-label="মুছে ফেলুন"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
