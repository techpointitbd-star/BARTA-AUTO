import { useMemo, useState } from 'react';
import {
  Building2,
  Plus,
  Copy,
  Check,
  Download,
  CalendarClock,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  PauseCircle,
  PlayCircle,
  Pencil,
  Wallet,
  Trash2,
  MessageCircle,
  Search,
  X,
  ShieldCheck,
  Ban,
  RotateCcw,
  ExternalLink,
} from 'lucide-react';
import type { TeamMember, WorkspaceStatus, WorkspaceSummary } from '../types';
import { apiFetch } from '../utils/api';

interface SaasShopManagerProps {
  workspaces: WorkspaceSummary[];
  canManage: boolean;
  onWorkspacesChange: (next: WorkspaceSummary[], nextTeam?: TeamMember[]) => void;
}

const PRIMARY_WS_ID = 'main-shop';

const PLAN_PRESETS = [
  'মাসিক প্রো',
  'স্ট্যান্ডার্ড',
  'ট্রায়াল (৭ দিন)',
  'বার্ষিক প্রো',
  'কাস্টম',
];

function getDhakaTodayIso(): string {
  const nowDhaka = new Date(Date.now() + 6 * 60 * 60 * 1000);
  return nowDhaka.toISOString().slice(0, 10);
}

function addDaysIso(baseIso: string, days: number): string {
  const safeBase = /^\d{4}-\d{2}-\d{2}$/.test(baseIso) ? baseIso : getDhakaTodayIso();
  const [y, m, d] = safeBase.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Math.round(days));
  return dt.toISOString().slice(0, 10);
}

function diffDaysFromToday(expiresAt?: string): number | null {
  if (!expiresAt || !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) return null;
  const today = getDhakaTodayIso();
  const [ty, tm, td] = today.split('-').map(Number);
  const [ey, em, ed] = expiresAt.split('-').map(Number);
  const todayMs = Date.UTC(ty, tm - 1, td);
  const expMs = Date.UTC(ey, em - 1, ed);
  return Math.round((expMs - todayMs) / (24 * 60 * 60 * 1000));
}

function getEffectiveStatus(ws: WorkspaceSummary): {
  status: WorkspaceStatus;
  daysLeft: number | null;
  isExpired: boolean;
  isExpiringSoon: boolean;
  hasDue: boolean;
  needsReminder: boolean;
  badgeLabel: string;
  badgeClass: string;
} {
  const isPrimary = ws.id === PRIMARY_WS_ID;
  const status: WorkspaceStatus = isPrimary
    ? 'active'
    : ws.status || (ws.active ? 'active' : 'paused');
  const daysLeft = isPrimary ? null : diffDaysFromToday(ws.expiresAt);
  const reminderWindow = ws.reminderDaysBefore ?? 7;
  const isExpired = !isPrimary && daysLeft !== null && daysLeft < 0;
  const isExpiringSoon = !isPrimary && daysLeft !== null && daysLeft >= 0 && daysLeft <= reminderWindow;
  const hasDue = (ws.balanceDue || 0) > 0;
  const needsReminder = !isPrimary && (isExpired || isExpiringSoon || hasDue);

  if (isPrimary) {
    return {
      status: 'active',
      daysLeft: null,
      isExpired: false,
      isExpiringSoon: false,
      hasDue: false,
      needsReminder: false,
      badgeLabel: 'মূল শপ (স্থায়ী)',
      badgeClass: 'bg-slate-900 text-white border-slate-900',
    };
  }
  if (status === 'suspended') {
    return {
      status,
      daysLeft,
      isExpired,
      isExpiringSoon,
      hasDue,
      needsReminder,
      badgeLabel: 'সাসপেন্ড',
      badgeClass: 'bg-red-50 text-red-800 border-red-200',
    };
  }
  if (status === 'paused' || !ws.active) {
    return {
      status: 'paused',
      daysLeft,
      isExpired,
      isExpiringSoon,
      hasDue,
      needsReminder,
      badgeLabel: 'বন্ধ আছে',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    };
  }
  if (isExpired) {
    return {
      status,
      daysLeft,
      isExpired,
      isExpiringSoon,
      hasDue,
      needsReminder,
      badgeLabel: 'মেয়াদোত্তীর্ণ',
      badgeClass: 'bg-red-50 text-red-800 border-red-200',
    };
  }
  if (isExpiringSoon) {
    return {
      status,
      daysLeft,
      isExpired,
      isExpiringSoon,
      hasDue,
      needsReminder,
      badgeLabel: daysLeft === 0 ? 'আজই মেয়াদ শেষ' : `বাকি ${daysLeft} দিন`,
      badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
    };
  }
  return {
    status,
    daysLeft,
    isExpired,
    isExpiringSoon,
    hasDue,
    needsReminder,
    badgeLabel: 'সক্রিয় চালু',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  };
}

function buildShopLoginUrl(ws: WorkspaceSummary, siteOrigin: string): string {
  if (ws.id !== PRIMARY_WS_ID && ws.accessToken && siteOrigin) {
    return `${siteOrigin}/?access=${encodeURIComponent(ws.accessToken)}`;
  }
  return siteOrigin;
}

function buildWhatsappReminderUrl(ws: WorkspaceSummary, siteOrigin: string): string | null {
  const digits = String(ws.phone || '').replace(/[^\d]/g, '');
  if (!digits) return null;
  let waNumber = digits;
  if (waNumber.startsWith('01') && waNumber.length === 11) {
    waNumber = `88${waNumber}`;
  } else if (waNumber.startsWith('1') && waNumber.length === 10) {
    waNumber = `880${waNumber}`;
  }
  const daysLeft = diffDaysFromToday(ws.expiresAt);
  const due = ws.balanceDue || 0;
  const expiryLine = ws.expiresAt
    ? daysLeft !== null && daysLeft < 0
      ? `আপনার শপের মেয়াদ ${ws.expiresAt} তারিখে শেষ হয়ে গেছে।`
      : daysLeft === 0
        ? `আপনার শপের মেয়াদ আজই (${ws.expiresAt}) শেষ হচ্ছে।`
        : `আপনার শপের মেয়াদ আগামী ${ws.expiresAt} তারিখে শেষ হবে (বাকি ${daysLeft} দিন)।`
    : 'আপনার শপ অ্যাক্সেস সংক্রান্ত একটি আপডেট রয়েছে।';

  const loginLink = buildShopLoginUrl(ws, siteOrigin);
  const lines = [
    `আসসালামু আলাইকুম ${ws.name},`,
    '',
    expiryLine,
    due > 0 ? `বর্তমান বকেয়া বিল: ৳${due.toLocaleString('en-US')}` : '',
    `প্ল্যান: ${ws.planName || 'মাসিক প্রো'}`,
    '',
    'নিরবচ্ছিন্ন অটো-রিপ্লাই সেবা চালু রাখতে অনুগ্রহ করে রিনিউ করে নিন।',
    loginLink ? `ডিরেক্ট লগইন লিংক: ${loginLink}` : '',
    'ধন্যবাদ!',
  ].filter(Boolean);

  return `https://wa.me/${waNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
}

type FilterKey = 'all' | 'reminders' | 'expired' | 'due' | 'paused' | 'active';

export function SaasShopManager({
  workspaces,
  canManage,
  onWorkspacesChange,
}: SaasShopManagerProps) {
  const siteOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const directApkLink = `${siteOrigin}/api/app-update/apk`;

  // Create form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [wsName, setWsName] = useState('');
  const [wsOwnerEmail, setWsOwnerEmail] = useState('');
  const [wsPhone, setWsPhone] = useState('');
  const [wsPlan, setWsPlan] = useState('মাসিক প্রো');
  const [wsFee, setWsFee] = useState('500');
  const [wsDue, setWsDue] = useState('0');
  const [wsPaid, setWsPaid] = useState('0');
  const [wsExpiresAt, setWsExpiresAt] = useState(addDaysIso(getDhakaTodayIso(), 30));
  const [wsReminderDays, setWsReminderDays] = useState('7');
  const [wsAutoSuspend, setWsAutoSuspend] = useState(true);
  const [wsNotes, setWsNotes] = useState('');

  // List filter & feedback
  const [filter, setFilter] = useState<FilterKey>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Edit modal state
  const [editingWs, setEditingWs] = useState<WorkspaceSummary | null>(null);
  const [editDraft, setEditDraft] = useState({
    name: '',
    ownerEmail: '',
    phone: '',
    planName: 'মাসিক প্রো',
    monthlyFee: '0',
    balanceDue: '0',
    totalPaid: '0',
    expiresAt: '',
    reminderDaysBefore: '7',
    autoSuspendOnExpiry: true,
    status: 'active' as WorkspaceStatus,
    notes: '',
  });

  // Balance/Payment modal state
  const [balanceWs, setBalanceWs] = useState<WorkspaceSummary | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payExtendDays, setPayExtendDays] = useState('0');
  const [adjustDueValue, setAdjustDueValue] = useState('');

  function copyText(key: string, value: string) {
    navigator.clipboard.writeText(value);
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 1800);
  }

  const enriched = useMemo(
    () => workspaces.map((ws) => ({ ws, meta: getEffectiveStatus(ws) })),
    [workspaces]
  );

  const kpis = useMemo(() => {
    let activeCount = 0;
    let reminderCount = 0;
    let expiredCount = 0;
    let totalDue = 0;
    let totalPaid = 0;
    for (const { ws, meta } of enriched) {
      if (meta.status === 'active' && !meta.isExpired) activeCount += 1;
      if (meta.needsReminder) reminderCount += 1;
      if (meta.isExpired) expiredCount += 1;
      if (ws.id !== PRIMARY_WS_ID) {
        totalDue += ws.balanceDue || 0;
        totalPaid += ws.totalPaid || 0;
      }
    }
    return { activeCount, reminderCount, expiredCount, totalDue, totalPaid };
  }, [enriched]);

  const reminderItems = useMemo(
    () =>
      enriched
        .filter(({ ws, meta }) => ws.id !== PRIMARY_WS_ID && meta.needsReminder)
        .sort((a, b) => (a.meta.daysLeft ?? 9999) - (b.meta.daysLeft ?? 9999)),
    [enriched]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enriched.filter(({ ws, meta }) => {
      if (filter === 'reminders' && !meta.needsReminder) return false;
      if (filter === 'expired' && !meta.isExpired) return false;
      if (filter === 'due' && !meta.hasDue) return false;
      if (filter === 'paused' && meta.status === 'active') return false;
      if (filter === 'active' && (meta.status !== 'active' || meta.isExpired)) return false;
      if (!q) return true;
      return (
        ws.name.toLowerCase().includes(q) ||
        ws.ownerEmail.toLowerCase().includes(q) ||
        String(ws.phone || '').toLowerCase().includes(q) ||
        ws.id.toLowerCase().includes(q)
      );
    });
  }, [enriched, filter, searchQuery]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!wsName.trim() || !wsOwnerEmail.trim()) return;
    setBusyId('create');
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: wsName.trim(),
          ownerEmail: wsOwnerEmail.trim(),
          phone: wsPhone.trim(),
          planName: wsPlan.trim() || 'মাসিক প্রো',
          monthlyFee: Number(wsFee) || 0,
          balanceDue: Number(wsDue) || 0,
          totalPaid: Number(wsPaid) || 0,
          expiresAt: wsExpiresAt,
          reminderDaysBefore: Number(wsReminderDays) || 7,
          autoSuspendOnExpiry: wsAutoSuspend,
          notes: wsNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'নতুন শপ তৈরি করা যায়নি।');
      onWorkspacesChange(data.workspaces || [], data.teamMembers);
      setWsName('');
      setWsOwnerEmail('');
      setWsPhone('');
      setWsDue('0');
      setWsPaid('0');
      setWsNotes('');
      setWsExpiresAt(addDaysIso(getDhakaTodayIso(), 30));
      setShowCreateForm(false);
      setNotice(
        `"${data.workspace?.name}" সফলভাবে যুক্ত হয়েছে! এখন নিচের "লগইন লিংক" কপি করে মালিককে পাঠিয়ে দিন — কোনো Google ভেরিফিকেশন ঝামেলা ছাড়াই সরাসরি লগইন করতে পারবেন।`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setBusyId(null);
    }
  }

  function openEdit(ws: WorkspaceSummary) {
    setEditingWs(ws);
    setEditDraft({
      name: ws.name || '',
      ownerEmail: ws.ownerEmail || '',
      phone: ws.phone || '',
      planName: ws.planName || 'মাসিক প্রো',
      monthlyFee: String(ws.monthlyFee ?? 0),
      balanceDue: String(ws.balanceDue ?? 0),
      totalPaid: String(ws.totalPaid ?? 0),
      expiresAt: ws.expiresAt || '',
      reminderDaysBefore: String(ws.reminderDaysBefore ?? 7),
      autoSuspendOnExpiry: ws.autoSuspendOnExpiry !== false,
      status: ws.status || (ws.active ? 'active' : 'paused'),
      notes: ws.notes || '',
    });
    setError(null);
    setNotice(null);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingWs) return;
    setBusyId(editingWs.id);
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch(`/api/workspaces/${encodeURIComponent(editingWs.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editDraft.name.trim(),
          ownerEmail: editDraft.ownerEmail.trim(),
          phone: editDraft.phone.trim(),
          planName: editDraft.planName.trim(),
          monthlyFee: Number(editDraft.monthlyFee) || 0,
          balanceDue: Number(editDraft.balanceDue) || 0,
          totalPaid: Number(editDraft.totalPaid) || 0,
          expiresAt: editDraft.expiresAt,
          reminderDaysBefore: Number(editDraft.reminderDaysBefore) || 7,
          autoSuspendOnExpiry: editDraft.autoSuspendOnExpiry,
          status: editDraft.status,
          active: editDraft.status === 'active',
          notes: editDraft.notes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'আপডেট করা যায়নি।');
      onWorkspacesChange(data.workspaces || [], data.teamMembers);
      setNotice(`"${data.workspace?.name}" এর সব তথ্য ও অ্যাক্সেস আপডেট হয়েছে।`);
      setEditingWs(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setBusyId(null);
    }
  }

  async function runAction(
    wsId: string,
    payload: Record<string, unknown>,
    successMsg?: string
  ) {
    setBusyId(wsId);
    setError(null);
    if (successMsg) setNotice(null);
    try {
      const res = await apiFetch(`/api/workspaces/${encodeURIComponent(wsId)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'অ্যাকশনটি সম্পন্ন করা যায়নি।');
      onWorkspacesChange(data.workspaces || [], data.teamMembers);
      if (successMsg) setNotice(successMsg);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
      return false;
    } finally {
      setBusyId(null);
    }
  }

  function openBalanceModal(ws: WorkspaceSummary) {
    setBalanceWs(ws);
    setPayAmount(ws.balanceDue && ws.balanceDue > 0 ? String(ws.balanceDue) : String(ws.monthlyFee || ''));
    setPayNote('');
    setPayExtendDays('30');
    setAdjustDueValue(String(ws.balanceDue ?? 0));
    setError(null);
    setNotice(null);
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!balanceWs) return;
    const amt = Math.round(Number(payAmount) || 0);
    if (amt <= 0) {
      setError('সঠিক পেমেন্ট পরিমাণ লিখুন।');
      return;
    }
    const ok = await runAction(
      balanceWs.id,
      {
        action: 'record_payment',
        amount: amt,
        note: payNote.trim(),
        extendDays: Number(payExtendDays) || 0,
      },
      `"${balanceWs.name}" এ ৳${amt} পেমেন্ট যুক্ত হয়েছে${Number(payExtendDays) > 0 ? ` এবং +${payExtendDays} দিন মেয়াদ বাড়ানো হয়েছে` : ''}।`
    );
    if (ok) setBalanceWs(null);
  }

  async function handleAdjustBalance() {
    if (!balanceWs) return;
    const due = Math.max(0, Math.round(Number(adjustDueValue) || 0));
    const ok = await runAction(
      balanceWs.id,
      {
        action: 'adjust_balance',
        balanceDue: due,
        note: `বকেয়া সমন্বয়: ৳${due}`,
      },
      `"${balanceWs.name}" এর বকেয়া ব্যালেন্স ৳${due} এ সেট করা হয়েছে।`
    );
    if (ok) setBalanceWs(null);
  }

  async function handleDelete(ws: WorkspaceSummary) {
    setBusyId(ws.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/workspaces/${encodeURIComponent(ws.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'মুছে ফেলা যায়নি।');
      onWorkspacesChange(data.workspaces || [], data.teamMembers);
      setConfirmDeleteId(null);
      setNotice(`"${ws.name}" মুছে ফেলা হয়েছে এবং এর অ্যাক্সেস বাতিল করা হয়েছে।`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setBusyId(null);
    }
  }

  const filterChips: { key: FilterKey; label: string; count?: number }[] = [
    { key: 'all', label: 'সব শপ', count: workspaces.length },
    { key: 'reminders', label: 'রিমাইন্ডার', count: kpis.reminderCount },
    { key: 'expired', label: 'মেয়াদোত্তীর্ণ', count: kpis.expiredCount },
    { key: 'due', label: 'বকেয়া আছে' },
    { key: 'paused', label: 'বন্ধ / সাসপেন্ড' },
    { key: 'active', label: 'সক্রিয় চালু' },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Building2 className="h-4.5 w-4.5 text-teal-700" />
            SaaS শপ, মেয়াদ, রিমাইন্ডার ও ব্যালেন্স ম্যানেজমেন্ট
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            প্রতিটি শপের মেয়াদ নির্ধারণ, অটো-রিমাইন্ডার, বকেয়া/পেমেন্ট ব্যালেন্স, এডিট এবং যেকোনো সময় অ্যাক্সেস বন্ধ বা চালু করুন।
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="h-9 px-3.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {showCreateForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showCreateForm ? 'ফর্ম বন্ধ করুন' : 'নতুন শপ যোগ করুন'}
          </button>
        )}
      </div>

      {/* SaaS Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="text-[11px] text-slate-500">সক্রিয় শপ</p>
          <p className="mt-0.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.activeCount} <span className="text-xs font-normal text-slate-400">/ {workspaces.length}</span>
          </p>
        </div>
        <div
          className={`rounded-xl border p-3.5 ${
            kpis.reminderCount > 0 ? 'border-amber-200 bg-amber-50/70' : 'border-slate-200 bg-slate-50/70'
          }`}
        >
          <p className="text-[11px] text-amber-800">রিমাইন্ডার প্রয়োজন</p>
          <p className="mt-0.5 text-xl font-bold text-amber-900 tabular-nums">
            {kpis.reminderCount}{' '}
            {kpis.expiredCount > 0 && (
              <span className="text-[11px] font-semibold text-red-700">({kpis.expiredCount} শেষ)</span>
            )}
          </p>
        </div>
        <div
          className={`rounded-xl border p-3.5 ${
            kpis.totalDue > 0 ? 'border-rose-200 bg-rose-50/60' : 'border-slate-200 bg-slate-50/70'
          }`}
        >
          <p className="text-[11px] text-rose-800">মোট বকেয়া (Due)</p>
          <p className="mt-0.5 text-xl font-bold text-rose-900 tabular-nums">
            ৳{kpis.totalDue.toLocaleString('en-US')}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
          <p className="text-[11px] text-emerald-800">মোট আদায়</p>
          <p className="mt-0.5 text-xl font-bold text-emerald-900 tabular-nums">
            ৳{kpis.totalPaid.toLocaleString('en-US')}
          </p>
        </div>
      </div>

      {/* Simple Zero-Error Client Login Notice */}
      <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 flex flex-wrap items-start justify-between gap-3">
        <p className="text-xs text-teal-950 leading-relaxed flex-1 min-w-[220px]">
          <strong className="font-semibold">সহজ অটো-লগইন চালু:</strong> প্রতিটি শপের{' '}
          <strong className="font-semibold">“লগইন লিংক”</strong> কপি করে ক্লায়েন্টকে পাঠিয়ে দিন — Google ভেরিফিকেশন বা{' '}
          <span className="font-mono text-[11px]">Error 403</span> ছাড়াই এক ট্যাপে সরাসরি লগইন হবে। বন্ধ বা মেয়াদ শেষ হলেই লিংকটি স্বয়ংক্রিয়ভাবে লক হয়ে যাবে।
        </p>
        <a
          href="https://console.cloud.google.com/auth/audience?project=alien-paratext-16shk"
          target="_blank"
          rel="noopener noreferrer"
          className="h-8 px-3 bg-white hover:bg-teal-100/70 border border-teal-300 text-teal-900 text-[11px] font-medium rounded-lg inline-flex items-center gap-1.5 shrink-0"
        >
          Google লগইন পাবলিশ করুন
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {/* Automatic Expiry & Due Reminder Banner */}
      {reminderItems.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
              অ্যাক্সেস ও বিলিং রিমাইন্ডার ({reminderItems.length} টি শপ)
            </p>
            <button
              type="button"
              onClick={() => setFilter('reminders')}
              className="text-[11px] font-semibold text-amber-900 underline underline-offset-2 cursor-pointer"
            >
              শুধু এগুলো দেখুন
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {reminderItems.slice(0, 6).map(({ ws, meta }) => (
              <span
                key={ws.id}
                className={`text-[11px] px-2.5 py-1 rounded-md border font-medium ${
                  meta.isExpired
                    ? 'bg-red-100/90 text-red-900 border-red-200'
                    : 'bg-white text-amber-950 border-amber-200'
                }`}
              >
                {ws.name}:{' '}
                {meta.isExpired
                  ? `মেয়াদ শেষ (${Math.abs(meta.daysLeft || 0)} দিন আগে)`
                  : meta.isExpiringSoon
                    ? meta.daysLeft === 0
                      ? 'আজ শেষ'
                      : `বাকি ${meta.daysLeft} দিন`
                    : ''}
                {meta.isExpired || meta.isExpiringSoon ? (meta.hasDue ? ' • ' : '') : ''}
                {meta.hasDue ? `বকেয়া ৳${ws.balanceDue}` : ''}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Expandable Create New Shop Form */}
      {showCreateForm && canManage && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-4"
        >
          <p className="text-xs font-semibold text-teal-950">নতুন SaaS শপ ও অ্যাক্সেস তৈরি করুন</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">দোকানের নাম *</label>
              <input
                type="text"
                required
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                placeholder="যেমন: রহিম ফ্যাশন হাউস"
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">মালিকের Google ইমেইল *</label>
              <input
                type="email"
                required
                value={wsOwnerEmail}
                onChange={(e) => setWsOwnerEmail(e.target.value)}
                placeholder="owner@gmail.com"
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">WhatsApp / ফোন নম্বর</label>
              <input
                type="text"
                value={wsPhone}
                onChange={(e) => setWsPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">প্ল্যান</label>
              <select
                value={wsPlan}
                onChange={(e) => setWsPlan(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg"
              >
                {PLAN_PRESETS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">মাসিক ফি (৳)</label>
              <input
                type="number"
                min={0}
                value={wsFee}
                onChange={(e) => setWsFee(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">প্রারম্ভিক বকেয়া (৳)</label>
              <input
                type="number"
                min={0}
                value={wsDue}
                onChange={(e) => setWsDue(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">পরিশোধিত (৳)</label>
              <input
                type="number"
                min={0}
                value={wsPaid}
                onChange={(e) => setWsPaid(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">মেয়াদ শেষের তারিখ</label>
              <input
                type="date"
                value={wsExpiresAt}
                onChange={(e) => setWsExpiresAt(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {[7, 30, 90, 365].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setWsExpiresAt(addDaysIso(getDhakaTodayIso(), d))}
                    className="px-2 py-0.5 text-[10px] font-medium bg-white border border-slate-200 hover:border-teal-500 rounded-md cursor-pointer"
                  >
                    +{d === 365 ? '১ বছর' : `${d} দিন`}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                কত দিন আগে রিমাইন্ডার
              </label>
              <input
                type="number"
                min={0}
                max={60}
                value={wsReminderDays}
                onChange={(e) => setWsReminderDays(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <input
              type="text"
              value={wsNotes}
              onChange={(e) => setWsNotes(e.target.value)}
              placeholder="নোট (ঐচ্ছিক, যেমন: বিকাশ নম্বর বা চুক্তির শর্ত)"
              className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={wsAutoSuspend}
                onChange={(e) => setWsAutoSuspend(e.target.checked)}
                className="h-4 w-4 accent-teal-700"
              />
              <span>মেয়াদ শেষ হলে স্বয়ংক্রিয়ভাবে লগইন বন্ধ হবে</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="h-9 px-4 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={busyId === 'create'}
              className="h-9 px-5 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {busyId === 'create' ? 'তৈরি হচ্ছে...' : 'শপ তৈরি ও চালু করুন'}
            </button>
          </div>
        </form>
      )}

      {/* Feedback alerts */}
      {error && (
        <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {filterChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => setFilter(chip.key)}
              className={`h-8 px-2.5 text-[11px] font-medium rounded-lg border cursor-pointer transition-colors ${
                filter === chip.key
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {chip.label}
              {chip.count !== undefined ? ` (${chip.count})` : ''}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-56">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="নাম, ইমেইল বা ফোন খুঁজুন"
            className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
        </div>
      </div>

      {/* Shop Cards */}
      {filtered.length === 0 ? (
        <p className="text-xs text-slate-500 text-center py-8 border border-dashed border-slate-200 rounded-xl">
          এই ফিল্টারে কোনো শপ পাওয়া যায়নি।
        </p>
      ) : (
        <div className="space-y-3">
          {filtered.map(({ ws, meta }) => {
            const isPrimary = ws.id === PRIMARY_WS_ID;
            const isBusy = busyId === ws.id;
            const waUrl = buildWhatsappReminderUrl(ws, siteOrigin);
            const borderTone = isPrimary
              ? 'border-slate-300 bg-slate-50/60'
              : meta.status === 'suspended' || meta.isExpired
                ? 'border-red-200 bg-red-50/20'
                : meta.isExpiringSoon
                  ? 'border-amber-200 bg-amber-50/20'
                  : meta.status === 'paused'
                    ? 'border-slate-300 bg-slate-50/80'
                    : 'border-slate-200 bg-white';

            return (
              <div
                key={ws.id}
                className={`rounded-xl border p-4 space-y-3.5 transition-colors ${borderTone}`}
              >
                {/* Top row: identity + status badge */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                        {ws.name}
                        {isPrimary && <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />}
                      </p>
                      <span
                        className={`px-2 py-0.5 text-[10px] font-semibold border rounded-md ${meta.badgeClass}`}
                      >
                        {meta.badgeLabel}
                      </span>
                      {ws.planName && (
                        <span className="px-2 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded-md">
                          {ws.planName}
                        </span>
                      )}
                      {!isPrimary && ws.autoSuspendOnExpiry !== false && (
                        <span className="px-2 py-0.5 text-[10px] font-medium bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-md">
                          মেয়াদ শেষে অটো-লক
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 font-mono break-all">
                      {ws.ownerEmail}
                      {ws.phone ? `  •  ${ws.phone}` : ''}
                    </p>
                    {ws.notes && (
                      <p className="text-[11px] text-slate-500">নোট: {ws.notes}</p>
                    )}
                  </div>

                  {/* Primary copy & edit actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {canManage && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEdit(ws)}
                        className="h-8 px-2.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-medium text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        এডিট
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const url = buildShopLoginUrl(ws, siteOrigin);
                        copyText(`login-${ws.id}`, url);
                        setNotice(
                          isPrimary
                            ? 'মূল শপের লগইন লিংক কপি হয়েছে।'
                            : `"${ws.name}" এর ডিরেক্ট লগইন লিংক কপি হয়েছে — এখনই ক্লায়েন্টকে WhatsApp-এ পাঠিয়ে দিন!`
                        );
                      }}
                      className="h-8 px-2.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-medium text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedId === `login-${ws.id}` ? (
                        <Check className="h-3.5 w-3.5 text-teal-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedId === `login-${ws.id}` ? 'কপি হয়েছে' : 'লগইন লিংক'}
                    </button>
                    {!isPrimary && canManage && (
                      <button
                        type="button"
                        disabled={isBusy}
                        title="পুরোনো লিংক বাতিল করে নতুন লগইন লিংক তৈরি করুন"
                        onClick={() =>
                          void runAction(
                            ws.id,
                            { action: 'rotate_access_link' },
                            `"${ws.name}" এর জন্য নতুন লগইন লিংক তৈরি হয়েছে (পুরোনো লিংক বাতিল)।`
                          )
                        }
                        className="h-8 w-8 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-600 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                        aria-label="লগইন লিংক রিসেট করুন"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyText(`apk-${ws.id}`, directApkLink)}
                      className="h-8 px-2.5 bg-teal-700 hover:bg-teal-800 rounded-lg text-[11px] font-medium text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedId === `apk-${ws.id}` ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      APK লিংক
                    </button>
                  </div>
                </div>

                {/* Expiry & Balance info grid */}
                {!isPrimary && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-200/80 text-xs">
                    <div className="space-y-0.5">
                      <p className="text-[10px] text-slate-500 flex items-center gap-1">
                        <CalendarClock className="h-3 w-3" />
                        মেয়াদ শেষ
                      </p>
                      <p className="font-semibold text-slate-900 tabular-nums">
                        {ws.expiresAt || 'সীমাহীন'}
                      </p>
                      {meta.daysLeft !== null && (
                        <p
                          className={`text-[10px] font-medium ${
                            meta.isExpired
                              ? 'text-red-700'
                              : meta.isExpiringSoon
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {meta.daysLeft < 0
                            ? `${Math.abs(meta.daysLeft)} দিন আগে শেষ`
                            : meta.daysLeft === 0
                              ? 'আজই শেষ হচ্ছে'
                              : `বাকি ${meta.daysLeft} দিন`}
                        </p>
                      )}
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-[10px] text-slate-500">মাসিক ফি</p>
                      <p className="font-semibold text-slate-900 tabular-nums">
                        ৳{(ws.monthlyFee || 0).toLocaleString('en-US')}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        রিমাইন্ডার: {ws.reminderDaysBefore ?? 7} দিন আগে
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-[10px] text-slate-500">বকেয়া (Due)</p>
                      <p
                        className={`font-semibold tabular-nums ${
                          (ws.balanceDue || 0) > 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        ৳{(ws.balanceDue || 0).toLocaleString('en-US')}
                      </p>
                      {ws.lastReminderSentAt && (
                        <p className="text-[10px] text-slate-400 truncate">
                          রিমাইন্ডার: {new Date(ws.lastReminderSentAt).toLocaleDateString('bn-BD')}
                        </p>
                      )}
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-[10px] text-slate-500">মোট পরিশোধ</p>
                      <p className="font-semibold text-emerald-800 tabular-nums">
                        ৳{(ws.totalPaid || 0).toLocaleString('en-US')}
                      </p>
                      {ws.lastPaymentNote && (
                        <p className="text-[10px] text-slate-400 truncate">{ws.lastPaymentNote}</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Express Management Controls */}
                {!isPrimary && canManage && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/70">
                    <span className="text-[10px] font-medium text-slate-500 mr-1">দ্রুত মেয়াদ বাড়ান:</span>
                    {[7, 30, 90].map((days) => (
                      <button
                        key={days}
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void runAction(
                            ws.id,
                            { action: 'extend', days, chargeFee: false },
                            `"${ws.name}" এর মেয়াদ +${days} দিন বাড়ানো হয়েছে ও শপটি চালু আছে।`
                          )
                        }
                        className="h-7 px-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[11px] font-medium rounded-md cursor-pointer disabled:opacity-50"
                      >
                        +{days} দিন
                      </button>
                    ))}

                    <span className="h-4 w-px bg-slate-200 mx-1 hidden sm:inline-block" />

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openBalanceModal(ws)}
                      className="h-7 px-2.5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-[11px] font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Wallet className="h-3 w-3" />
                      পেমেন্ট / ব্যালেন্স
                    </button>

                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() =>
                          void runAction(
                            ws.id,
                            { action: 'mark_reminded' },
                            `"${ws.name}" এর জন্য রিমাইন্ডার লগ সংরক্ষণ হয়েছে।`
                          )
                        }
                        className="h-7 px-2.5 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-medium rounded-md inline-flex items-center gap-1"
                      >
                        <MessageCircle className="h-3 w-3" />
                        WhatsApp রিমাইন্ডার
                      </a>
                    )}

                    {ws.active && meta.status === 'active' ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runAction(
                              ws.id,
                              { action: 'toggle_status', status: 'paused' },
                              `"${ws.name}" শপের অ্যাক্সেস সাময়িকভাবে বন্ধ করা হয়েছে।`
                            )
                          }
                          className="h-7 px-2.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-[11px] font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                        >
                          <PauseCircle className="h-3 w-3" />
                          বন্ধ করুন
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runAction(
                              ws.id,
                              { action: 'toggle_status', status: 'suspended' },
                              `"${ws.name}" সাসপেন্ড করা হয়েছে — এখন মালিক লগইন করতে পারবেন না।`
                            )
                          }
                          className="h-7 px-2.5 bg-red-50 hover:bg-red-100 border border-red-200 text-red-800 text-[11px] font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Ban className="h-3 w-3" />
                          সাসপেন্ড
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void runAction(
                            ws.id,
                            { action: 'toggle_status', status: 'active' },
                            `"${ws.name}" পুনরায় চালু করা হয়েছে!`
                          )
                        }
                        className="h-7 px-2.5 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                      >
                        <PlayCircle className="h-3 w-3" />
                        চালু করুন
                      </button>
                    )}

                    <div className="ml-auto flex items-center gap-1.5">
                      {confirmDeleteId === ws.id ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(ws)}
                            className="h-7 px-2 bg-red-600 hover:bg-red-700 text-white text-[10px] font-semibold rounded-md cursor-pointer"
                          >
                            নিশ্চিত মুছুন
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 px-2 bg-white border border-slate-200 text-slate-600 text-[10px] font-medium rounded-md cursor-pointer"
                          >
                            না
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(ws.id)}
                          className="h-7 w-7 inline-flex items-center justify-center text-slate-400 hover:text-red-600 border border-slate-200 rounded-md cursor-pointer"
                          aria-label="শপ মুছুন"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Modal */}
      {editingWs && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                শপ এডিট করুন — {editingWs.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingWs(null)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">দোকানের নাম</label>
                  <input
                    type="text"
                    required
                    value={editDraft.name}
                    onChange={(e) => setEditDraft((d) => ({ ...d, name: e.target.value }))}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">মালিকের Google ইমেইল</label>
                  <input
                    type="email"
                    required
                    disabled={editingWs.id === PRIMARY_WS_ID}
                    value={editDraft.ownerEmail}
                    onChange={(e) => setEditDraft((d) => ({ ...d, ownerEmail: e.target.value }))}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">WhatsApp / ফোন</label>
                  <input
                    type="text"
                    value={editDraft.phone}
                    onChange={(e) => setEditDraft((d) => ({ ...d, phone: e.target.value }))}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">প্ল্যান</label>
                  <select
                    value={editDraft.planName}
                    onChange={(e) => setEditDraft((d) => ({ ...d, planName: e.target.value }))}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {PLAN_PRESETS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                {editingWs.id !== PRIMARY_WS_ID && (
                  <>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">অ্যাক্সেস অবস্থা</label>
                      <select
                        value={editDraft.status}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, status: e.target.value as WorkspaceStatus }))
                        }
                        className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="active">চালু (Active)</option>
                        <option value="paused">সাময়িক বন্ধ (Paused)</option>
                        <option value="suspended">সাসপেন্ড (Suspended)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">মেয়াদ শেষের তারিখ</label>
                      <input
                        type="date"
                        value={editDraft.expiresAt}
                        onChange={(e) => setEditDraft((d) => ({ ...d, expiresAt: e.target.value }))}
                        className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">মাসিক ফি (৳)</label>
                      <input
                        type="number"
                        min={0}
                        value={editDraft.monthlyFee}
                        onChange={(e) => setEditDraft((d) => ({ ...d, monthlyFee: e.target.value }))}
                        className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">বকেয়া ব্যালেন্স (৳)</label>
                      <input
                        type="number"
                        min={0}
                        value={editDraft.balanceDue}
                        onChange={(e) => setEditDraft((d) => ({ ...d, balanceDue: e.target.value }))}
                        className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">মোট পরিশোধিত (৳)</label>
                      <input
                        type="number"
                        min={0}
                        value={editDraft.totalPaid}
                        onChange={(e) => setEditDraft((d) => ({ ...d, totalPaid: e.target.value }))}
                        className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">কত দিন আগে রিমাইন্ডার</label>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={editDraft.reminderDaysBefore}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, reminderDaysBefore: e.target.value }))
                        }
                        className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>
                  </>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">নোট</label>
                <textarea
                  rows={2}
                  value={editDraft.notes}
                  onChange={(e) => setEditDraft((d) => ({ ...d, notes: e.target.value }))}
                  className="w-full p-2.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              {editingWs.id !== PRIMARY_WS_ID && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editDraft.autoSuspendOnExpiry}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, autoSuspendOnExpiry: e.target.checked }))
                    }
                    className="h-4 w-4 accent-teal-700"
                  />
                  <span>মেয়াদ শেষ হলে স্বয়ংক্রিয়ভাবে লগইন বন্ধ হবে</span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingWs(null)}
                  className="h-9 px-4 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={busyId === editingWs.id}
                  className="h-9 px-5 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-medium cursor-pointer"
                >
                  {busyId === editingWs.id ? 'সেভ হচ্ছে...' : 'পরিবর্তন সেভ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Balance & Payment Modal */}
      {balanceWs && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Wallet className="h-4 w-4 text-indigo-700" />
                পেমেন্ট ও ব্যালেন্স — {balanceWs.name}
              </h3>
              <button
                type="button"
                onClick={() => setBalanceWs(null)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-center">
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                <p className="text-[11px] text-rose-700">বর্তমান বকেয়া</p>
                <p className="text-lg font-bold text-rose-900 tabular-nums">
                  ৳{(balanceWs.balanceDue || 0).toLocaleString('en-US')}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                <p className="text-[11px] text-emerald-700">মোট পরিশোধিত</p>
                <p className="text-lg font-bold text-emerald-900 tabular-nums">
                  ৳{(balanceWs.totalPaid || 0).toLocaleString('en-US')}
                </p>
              </div>
            </div>

            <form onSubmit={handleRecordPayment} className="space-y-3 border-t border-slate-200 pt-3">
              <p className="text-xs font-semibold text-slate-900">নতুন পেমেন্ট গ্রহণ করুন</p>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">টাকার পরিমাণ (৳)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">সাথে মেয়াদ বাড়ান</label>
                  <select
                    value={payExtendDays}
                    onChange={(e) => setPayExtendDays(e.target.value)}
                    className="w-full h-9 px-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="0">বাড়াবেন না</option>
                    <option value="7">+৭ দিন</option>
                    <option value="30">+৩০ দিন</option>
                    <option value="90">+৯০ দিন</option>
                    <option value="365">+১ বছর</option>
                  </select>
                </div>
              </div>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="নোট (যেমন: বিকাশ TrxID বা নগদ পেমেন্ট)"
                className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
              />
              <button
                type="submit"
                disabled={busyId === balanceWs.id}
                className="w-full h-9 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                পেমেন্ট যুক্ত করুন
              </button>
            </form>

            <div className="space-y-2 border-t border-slate-200 pt-3">
              <p className="text-xs font-semibold text-slate-900">সরাসরি বকেয়া ব্যালেন্স সেট / ক্লিয়ার করুন</p>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  value={adjustDueValue}
                  onChange={(e) => setAdjustDueValue(e.target.value)}
                  className="flex-1 h-9 px-3 text-xs border border-slate-200 rounded-lg"
                />
                <button
                  type="button"
                  disabled={busyId === balanceWs.id}
                  onClick={() => void handleAdjustBalance()}
                  className="h-9 px-3.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                >
                  ব্যালেন্স সেট
                </button>
              </div>
              <button
                type="button"
                disabled={busyId === balanceWs.id}
                onClick={() =>
                  void runAction(
                    balanceWs.id,
                    { action: 'adjust_balance', balanceDue: 0, note: 'বকেয়া ক্লিয়ার করা হয়েছে' },
                    `"${balanceWs.name}" এর সব বকেয়া ৳0 করা হয়েছে।`
                  ).then((ok) => {
                    if (ok) setBalanceWs(null);
                  })
                }
                className="w-full h-8 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-medium rounded-lg cursor-pointer"
              >
                সব বকেয়া ৳0 (ক্লিয়ার) করে দিন
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
