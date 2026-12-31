import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Download,
  Phone,
  MessageCircle,
  Calendar,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  RefreshCw,
  Upload,
  RotateCcw,
  X,
  Database,
  Send,
  Pause,
  Play,
  Copy,
  Check,
  PackagePlus,
  Building2,
  UserRound,
  PhoneCall,
  ArrowRight,
} from 'lucide-react';
import type {
  BackupStatusPayload,
  CustomerInteractionLog,
  CustomerProfile,
  Escalation,
  Order,
  Product,
  StoreSettings,
  UserRole,
} from '../types';
import { apiFetch } from '../utils/api';
import {
  buildTelUrl,
  cleanCustomerNameAndPhone,
  normalizeBdPhone,
  normalizeBdPhoneLocal,
} from '../utils/contact';
import {
  DEFAULT_DATE_FILTER,
  isDateInFilter,
  type DateFilterState,
} from '../utils/dateFilter';
import { DateFilterBar } from './DateFilterBar';
import { CrmQuickOrderModal } from './CrmQuickOrderModal';

interface CrmCustomerRow extends CustomerProfile {
  orderCount: number;
  deliveredCount: number;
  undeliveredCount: number;
  pointOrderCount?: number;
  customerSegment?: 'retail' | 'wholesale';
  totalSpent: number;
  lastOrderAt: string | null;
}

interface CrmViewProps {
  userRole: UserRole;
  orders?: Order[];
  products?: Product[];
  settings?: StoreSettings;
  onOrderCreated?: (order: Order) => void;
  onNavigateToOrders?: () => void;
  onCustomersUpdated?: (next: CustomerProfile[]) => void;
  onBackupRestored?: (payload: {
    products: Product[];
    settings: StoreSettings;
    orders: Order[];
    escalations: Escalation[];
    customers: CustomerProfile[];
  }) => void;
}

type CrmSegmentTab = 'retail' | 'wholesale' | 'all';
type CrmFilter = 'all' | 'overdue' | 'today' | 'upcoming' | 'ordered' | 'vip' | 'paused';

const TAG_PRESETS = ['নতুন কাস্টমার', 'রিপিট কাস্টমার', 'VIP', 'হোলসেল', 'পাইকার', 'ফলোআপ'];

const CALL_OUTCOME_PRESETS: Array<{ label: string; text: string; followUpDays?: number }> = [
  { label: 'কল ধরেনি', text: 'কল করা হয়েছিল — ফোন ধরেননি।', followUpDays: 1 },
  { label: 'পরে কথা বলবে', text: 'কল করা হয়েছে — পরে কথা বলবেন বলেছেন।', followUpDays: 2 },
  { label: 'দাম জেনেছে', text: 'কল করে দাম ও বিস্তারিত জানানো হয়েছে — সিদ্ধান্ত নেবেন।', followUpDays: 3 },
  { label: 'এখন লাগবে না', text: 'কল করা হয়েছে — এখন লাগবে না, পরে যোগাযোগ করতে বলেছেন।', followUpDays: 15 },
];

const TAG_BADGE_STYLE: Record<string, string> = {
  'নতুন কাস্টমার': 'bg-sky-50 text-sky-800 border-sky-200',
  'রিপিট কাস্টমার': 'bg-teal-50 text-teal-800 border-teal-200',
  VIP: 'bg-amber-50 text-amber-900 border-amber-300',
  'হোলসেল': 'bg-purple-50 text-purple-800 border-purple-200',
  'পাইকার': 'bg-purple-50 text-purple-800 border-purple-200',
  'ফলোআপ': 'bg-rose-50 text-rose-800 border-rose-200',
};

function isWholesaleCustomer(
  cust: CrmCustomerRow,
  ordersByPhone: Map<string, { pointCount: number }>
): boolean {
  if (cust.customerSegment === 'wholesale') return true;
  if ((cust.pointOrderCount || 0) > 0) return true;
  if (
    Array.isArray(cust.tags) &&
    cust.tags.some((t) => /হোলসেল|পাইকার|পয়েন্ট|পয়েন্ট|wholesale|point/i.test(String(t || '')))
  ) {
    return true;
  }
  const phoneKey = normalizeBdPhoneLocal(cust.phone || '');
  if (phoneKey && (ordersByPhone.get(phoneKey)?.pointCount || 0) > 0) return true;
  return false;
}

function getDhakaTodayKey(): string {
  return new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function addDaysFromToday(days: number): string {
  const today = getDhakaTodayKey();
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimeBn(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('bn-BD', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const CHANNEL_LABELS: Record<CustomerInteractionLog['channel'], string> = {
  call: 'কল',
  whatsapp: 'WhatsApp',
  note: 'নোট',
  order: 'অর্ডার',
};

export function CrmView({
  userRole,
  orders = [],
  products = [],
  settings,
  onOrderCreated,
  onNavigateToOrders,
  onCustomersUpdated,
  onBackupRestored,
}: CrmViewProps) {
  const todayKey = useMemo(() => getDhakaTodayKey(), []);
  const isAdmin = userRole === 'owner' || userRole === 'admin';

  const [rows, setRows] = useState<CrmCustomerRow[]>([]);
  const [summary, setSummary] = useState({ total: 0, overdue: 0, dueToday: 0, upcoming: 0, paused: 0 });
  const [pauseBusyKey, setPauseBusyKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [segmentTab, setSegmentTab] = useState<CrmSegmentTab>('retail');
  const [filter, setFilter] = useState<CrmFilter>('all');
  const [dateFilter, setDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [dateField, setDateField] = useState<'activity' | 'lastOrder' | 'followUp'>('activity');
  const [notice, setNotice] = useState<{ text: string; isError?: boolean; showOrdersLink?: boolean } | null>(null);
  const [copiedPhoneKey, setCopiedPhoneKey] = useState<string | null>(null);
  const [segmentBusyKey, setSegmentBusyKey] = useState<string | null>(null);
  const [orderModalCustomer, setOrderModalCustomer] = useState<{
    customer: CrmCustomerRow;
    mode: 'home' | 'point';
  } | null>(null);

  // Add manual customer form
  const [showAdd, setShowAdd] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [newCust, setNewCust] = useState({
    displayName: '',
    phone: '',
    address: '',
    followUpDate: '',
    followUpNote: '',
    notes: '',
    segment: 'retail' as 'retail' | 'wholesale',
    tags: ['নতুন কাস্টমার'] as string[],
  });

  // Expanded customer editor
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    displayName: string;
    phone: string;
    address: string;
    followUpDate: string;
    followUpNote: string;
    notes: string;
    tags: string[];
  } | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [logChannel, setLogChannel] = useState<CustomerInteractionLog['channel']>('call');
  const [logText, setLogText] = useState('');
  const [loggingKey, setLoggingKey] = useState<string | null>(null);

  // Server Backup panel state (admin only)
  const [backupStatus, setBackupStatus] = useState<BackupStatusPayload | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [confirmRestoreFile, setConfirmRestoreFile] = useState<string | null>(null);
  const [pendingUploadData, setPendingUploadData] = useState<{ name: string; data: unknown } | null>(
    null
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onCustomersUpdatedRef = useRef(onCustomersUpdated);
  useEffect(() => {
    onCustomersUpdatedRef.current = onCustomersUpdated;
  }, [onCustomersUpdated]);

  const loadCrm = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/crm/customers');
      if (!res.ok) throw new Error('কাস্টমার তথ্য লোড করা যায়নি।');
      const data = await res.json();
      const list = Array.isArray(data.customers) ? (data.customers as CrmCustomerRow[]) : [];
      setRows(list);
      if (data.summary) setSummary(data.summary);
      onCustomersUpdatedRef.current?.(list);
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'CRM লোড করতে সমস্যা হয়েছে।',
        isError: true,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBackupStatus = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await apiFetch('/api/backup/status');
      if (!res.ok) return;
      const data = (await res.json()) as BackupStatusPayload;
      setBackupStatus(data);
    } catch {
      // silently ignore if restricted
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadCrm();
    void loadBackupStatus();
  }, [loadCrm, loadBackupStatus]);

  function openCustomer(cust: CrmCustomerRow) {
    if (expandedKey === cust.key) {
      setExpandedKey(null);
      setEditDraft(null);
      return;
    }
    const cleaned = cleanCustomerNameAndPhone(
      cust.displayName,
      cust.phone,
      cust.whatsappProfileName
    );
    setExpandedKey(cust.key);
    setEditDraft({
      displayName: cleaned.nameIsPlaceholder ? '' : cleaned.displayName,
      phone: cleaned.phone || '',
      address: cust.address || '',
      followUpDate: cust.followUpDate || '',
      followUpNote: cust.followUpNote || '',
      notes: cust.notes || '',
      tags: Array.isArray(cust.tags) ? [...cust.tags] : [],
    });
    setLogText('');
  }

  const ordersByPhone = useMemo(() => {
    const map = new Map<string, { pointCount: number }>();
    for (const o of orders) {
      const pk = normalizeBdPhoneLocal(o.phone || '');
      if (!pk) continue;
      const isPoint =
        o.courierDeliveryType === 'point' ||
        /পয়েন্ট|পয়েন্ট|point delivery|পাইকার|হোলসেল|wholesale/i.test(
          `${o.courierStatus || ''} ${o.notes || ''}`
        );
      if (isPoint) {
        const cur = map.get(pk) || { pointCount: 0 };
        cur.pointCount += 1;
        map.set(pk, cur);
      }
    }
    return map;
  }, [orders]);

  const segmentCounts = useMemo(() => {
    let retail = 0;
    let wholesale = 0;
    let retailSpent = 0;
    let wholesaleSpent = 0;
    for (const c of rows) {
      if (isWholesaleCustomer(c, ordersByPhone)) {
        wholesale += 1;
        wholesaleSpent += c.totalSpent || 0;
      } else {
        retail += 1;
        retailSpent += c.totalSpent || 0;
      }
    }
    return {
      all: rows.length,
      retail,
      wholesale,
      retailSpent,
      wholesaleSpent,
    };
  }, [rows, ordersByPhone]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((c) => {
      const wholesale = isWholesaleCustomer(c, ordersByPhone);
      if (segmentTab === 'retail' && wholesale) return false;
      if (segmentTab === 'wholesale' && !wholesale) return false;
      if (filter === 'overdue' && !(c.followUpDate && c.followUpDate < todayKey)) return false;
      if (filter === 'today' && !(c.followUpDate && c.followUpDate === todayKey)) return false;
      if (filter === 'upcoming' && !(c.followUpDate && c.followUpDate > todayKey)) return false;
      if (filter === 'ordered' && !(c.orderCount > 0)) return false;
      if (filter === 'paused') {
        const pausedNow =
          c.aiPausedUntil === 'manual' ||
          Boolean(c.aiPausedUntil && Date.parse(c.aiPausedUntil) > Date.now());
        if (!pausedNow) return false;
      }
      if (
        filter === 'vip' &&
        !(
          (c.tags || []).some((t) => t === 'VIP' || t === 'নিয়মিত' || t === 'রিপিট কাস্টমার') ||
          c.orderCount >= 2
        )
      ) {
        return false;
      }
      if (dateFilter.preset !== 'all') {
        if (dateField === 'lastOrder') {
          if (!c.lastOrderAt || !isDateInFilter(c.lastOrderAt, dateFilter)) return false;
        } else if (dateField === 'followUp') {
          if (!c.followUpDate || !isDateInFilter(c.followUpDate, dateFilter)) return false;
        } else {
          const hitActivity =
            isDateInFilter(c.lastOrderAt, dateFilter) ||
            isDateInFilter(c.lastSeenAt, dateFilter) ||
            isDateInFilter(c.firstSeenAt, dateFilter);
          if (!hitActivity) return false;
        }
      }
      if (!q) return true;
      return (
        c.displayName.toLowerCase().includes(q) ||
        (c.whatsappProfileName || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.address || '').toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q) ||
        (c.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [rows, search, segmentTab, filter, todayKey, dateFilter, dateField, ordersByPhone]);

  async function handleCopyPhone(phone: string, key: string) {
    if (!phone) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(phone);
      } else {
        const ta = document.createElement('textarea');
        ta.value = phone;
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedPhoneKey(key);
      setTimeout(() => setCopiedPhoneKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleQuickSegmentSwitch(cust: CrmCustomerRow, target: 'retail' | 'wholesale') {
    setSegmentBusyKey(cust.key);
    setNotice(null);
    const baseTags = (Array.isArray(cust.tags) ? cust.tags : []).filter(
      (t) => !/হোলসেল|পাইকার|পয়েন্ট|পয়েন্ট|wholesale|point/i.test(String(t || ''))
    );
    const nextTags = target === 'wholesale' ? [...baseTags, 'হোলসেল'] : baseTags;
    try {
      const res = await apiFetch(`/api/crm/customers/${encodeURIComponent(cust.key)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: cust.displayName,
          phone: cust.phone,
          address: cust.address,
          followUpDate: cust.followUpDate || '',
          followUpNote: cust.followUpNote || '',
          notes: cust.notes || '',
          tags: nextTags,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'ক্যাটাগরি পরিবর্তন হয়নি।');
      setNotice({
        text:
          target === 'wholesale'
            ? `"${cust.displayName}"-কে পাইকার / পয়েন্ট তালিকায় সরানো হয়েছে।`
            : `"${cust.displayName}"-কে নরমাল কাস্টমার তালিকায় সরানো হয়েছে।`,
      });
      await loadCrm();
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'ক্যাটাগরি পরিবর্তন ব্যর্থ।',
        isError: true,
      });
    } finally {
      setSegmentBusyKey(null);
    }
  }

  async function handleQuickCallOutcome(
    cust: CrmCustomerRow,
    outcome: { label: string; text: string; followUpDays?: number }
  ) {
    setLoggingKey(cust.key);
    setNotice(null);
    try {
      await apiFetch(`/api/crm/customers/${encodeURIComponent(cust.key)}/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'call',
          text: outcome.text,
          displayName: cust.displayName,
          phone: cust.phone,
          address: cust.address,
        }),
      });
      if (outcome.followUpDays) {
        const nextDate = addDaysFromToday(outcome.followUpDays);
        await apiFetch(`/api/crm/customers/${encodeURIComponent(cust.key)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            displayName: cust.displayName,
            phone: cust.phone,
            address: cust.address,
            followUpDate: nextDate,
            followUpNote: outcome.label,
            notes: cust.notes || '',
            tags: Array.isArray(cust.tags) ? cust.tags : [],
          }),
        });
        if (editDraft && expandedKey === cust.key) {
          setEditDraft({
            ...editDraft,
            followUpDate: nextDate,
            followUpNote: outcome.label,
          });
        }
      }
      setNotice({
        text: outcome.followUpDays
          ? `কল লগ সেভ হয়েছে — ${outcome.label} (${outcome.followUpDays} দিন পর ফলোআপ সেট)।`
          : `কল লগ সেভ হয়েছে — ${outcome.label}।`,
      });
      await loadCrm();
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'কল লগ সেভ করতে ব্যর্থ।',
        isError: true,
      });
    } finally {
      setLoggingKey(null);
    }
  }

  async function handleAddCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!newCust.displayName.trim()) return;
    setAddBusy(true);
    setNotice(null);
    try {
      const cleanedTags = newCust.tags.filter(
        (t) => !/হোলসেল|পাইকার/i.test(t)
      );
      const finalTags =
        newCust.segment === 'wholesale'
          ? [...cleanedTags, 'হোলসেল']
          : cleanedTags;
      const res = await apiFetch('/api/crm/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: newCust.displayName,
          phone: normalizeBdPhoneLocal(newCust.phone) || newCust.phone.trim(),
          address: newCust.address,
          followUpDate: newCust.followUpDate,
          followUpNote: newCust.followUpNote,
          notes: newCust.notes,
          tags: finalTags,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'কাস্টমার যোগ করা যায়নি।');
      const addedSegment = newCust.segment;
      setShowAdd(false);
      setNewCust({
        displayName: '',
        phone: '',
        address: '',
        followUpDate: '',
        followUpNote: '',
        notes: '',
        segment: segmentTab === 'wholesale' ? 'wholesale' : 'retail',
        tags: ['নতুন কাস্টমার'],
      });
      setSegmentTab(addedSegment);
      setNotice({
        text:
          addedSegment === 'wholesale'
            ? 'নতুন পাইকার / পয়েন্ট কাস্টমার CRM-এ সংরক্ষিত হয়েছে।'
            : 'নতুন নরমাল কাস্টমার CRM-এ সংরক্ষিত হয়েছে।',
      });
      await loadCrm();
      await loadBackupStatus();
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'কাস্টমার যোগ করতে ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setAddBusy(false);
    }
  }

  async function handleSaveCustomer(cust: CrmCustomerRow) {
    if (!editDraft) return;
    setSavingKey(cust.key);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/crm/customers/${encodeURIComponent(cust.key)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...editDraft,
          phone: normalizeBdPhoneLocal(editDraft.phone) || editDraft.phone.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'সংরক্ষণ করা যায়নি।');
      const labelName = editDraft.displayName.trim() || data?.customer?.displayName || cust.displayName;
      setNotice({ text: `"${labelName}"-এর CRM ও ফলোআপ তথ্য সার্ভারে সেভ হয়েছে।` });
      await loadCrm();
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'সংরক্ষণ ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setSavingKey(null);
    }
  }

  function isRowAiPaused(cust: CrmCustomerRow): boolean {
    if (!cust.aiPausedUntil) return false;
    if (cust.aiPausedUntil === 'manual') return true;
    return Date.parse(cust.aiPausedUntil) > Date.now();
  }

  function formatPauseLabel(until?: string): string {
    if (!until) return '';
    if (until === 'manual') return 'AI বিরতি (ম্যানুয়াল)';
    const ms = Date.parse(until);
    if (!Number.isFinite(ms) || ms <= Date.now()) return '';
    const diffMin = Math.max(1, Math.ceil((ms - Date.now()) / 60000));
    if (diffMin >= 60) {
      return `AI বিরতি (~${Math.ceil(diffMin / 60)} ঘণ্টা)`;
    }
    return `AI বিরতি (~${diffMin} মি.)`;
  }

  async function handleToggleAiPause(
    cust: CrmCustomerRow,
    mode: '15m' | '30m' | '60m' | '2h' | '24h' | 'manual' | 'resume'
  ) {
    setPauseBusyKey(cust.key);
    setNotice(null);
    try {
      const res = await apiFetch('/api/customers/ai-pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: cust.key,
          senderName: cust.displayName,
          platform: cust.platform,
          phone: cust.phone,
          mode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'AI স্ট্যাটাস আপডেট করা যায়নি।');
      setNotice({
        text:
          mode === 'resume'
            ? `"${cust.displayName}"-এর জন্য AI অটো-রিপ্লাই আবার চালু হয়েছে।`
            : `"${cust.displayName}"-এর জন্য AI অটো-রিপ্লাই বিরতিতে রাখা হয়েছে।`,
      });
      await loadCrm();
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'AI বিরতি সেট করা যায়নি।',
        isError: true,
      });
    } finally {
      setPauseBusyKey(null);
    }
  }

  async function handleAddInteractionLog(cust: CrmCustomerRow) {
    const clean = logText.trim();
    if (!clean) return;
    setLoggingKey(cust.key);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/crm/customers/${encodeURIComponent(cust.key)}/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean,
          channel: logChannel,
          displayName: cust.displayName,
          phone: cust.phone,
          address: cust.address,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'লগ যোগ করা যায়নি।');
      setLogText('');
      setNotice({ text: 'কাস্টমারের সাথে কথা বলার লগ সংরক্ষিত হয়েছে।' });
      await loadCrm();
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'লগ সেভ করতে ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setLoggingKey(null);
    }
  }

  async function handleDownloadCrmCsv() {
    try {
      const res = await apiFetch('/api/crm/export');
      if (!res.ok) throw new Error('CSV ডাউনলোড করা যায়নি।');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `crm-customers-${todayKey}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'CSV ডাউনলোড ব্যর্থ হয়েছে।',
        isError: true,
      });
    }
  }

  async function handleCreateSnapshot() {
    setBackupBusy(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/backup/create-snapshot', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'স্ন্যাপশট তৈরি করা যায়নি।');
      if (data.status) setBackupStatus(data.status as BackupStatusPayload);
      setNotice({ text: `নতুন সার্ভার ব্যাকআপ স্ন্যাপশট তৈরি হয়েছে: ${data.filename || ''}` });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'স্ন্যাপশট তৈরি ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleDownloadJsonBackup() {
    try {
      const res = await apiFetch('/api/backup/download');
      if (!res.ok) throw new Error('ব্যাকআপ ডাউনলোড করা যায়নি।');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `barta-auto-backup-${todayKey}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'ব্যাকআপ ডাউনলোড ব্যর্থ হয়েছে।',
        isError: true,
      });
    }
  }

  async function handleRestoreSnapshot(snapshotFile: string) {
    setBackupBusy(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshotFile }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'রিস্টোর করা যায়নি।');
      if (data.status) setBackupStatus(data.status as BackupStatusPayload);
      setConfirmRestoreFile(null);
      if (onBackupRestored && data.products && data.settings && data.orders) {
        onBackupRestored({
          products: data.products,
          settings: data.settings,
          orders: data.orders,
          escalations: data.escalations || [],
          customers: data.customers || [],
        });
      }
      setNotice({ text: `"${snapshotFile}" থেকে সব ডাটা সফলভাবে রিস্টোর হয়েছে।` });
      await loadCrm();
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'রিস্টোর ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleUploadFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('ফাইলটি সঠিক JSON নয়।');
      }
      setPendingUploadData({ name: file.name, data: parsed });
    } catch {
      setNotice({ text: 'নির্বাচিত ফাইলটি সঠিক JSON ব্যাকআপ নয়।', isError: true });
    }
  }

  async function handleConfirmUploadRestore() {
    if (!pendingUploadData) return;
    setBackupBusy(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: pendingUploadData.data }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'ব্যাকআপ ফাইল রিস্টোর করা যায়নি।');
      if (data.status) setBackupStatus(data.status as BackupStatusPayload);
      if (onBackupRestored && data.products && data.settings && data.orders) {
        onBackupRestored({
          products: data.products,
          settings: data.settings,
          orders: data.orders,
          escalations: data.escalations || [],
          customers: data.customers || [],
        });
      }
      setNotice({ text: `"${pendingUploadData.name}" থেকে সব ডাটা সফলভাবে রিস্টোর হয়েছে।` });
      setPendingUploadData(null);
      await loadCrm();
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'রিস্টোর ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setBackupBusy(false);
    }
  }

  function toggleTagInList(list: string[], tag: string): string[] {
    return list.includes(tag) ? list.filter((t) => t !== tag) : [...list, tag];
  }

  return (
    <div className="space-y-6">
      {notice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl border text-xs ${
            notice.isError
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-teal-50 border-teal-200 text-teal-900'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.isError ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            {notice.text}
          </span>
          <div className="flex items-center gap-2">
            {notice.showOrdersLink && onNavigateToOrders && (
              <button
                type="button"
                onClick={onNavigateToOrders}
                className="h-7 px-2.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                অর্ডার পেজে দেখুন
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-current/70 hover:text-current cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Futuristic Obsidian CRM Hub & Segment Tabs */}
      <section className="bg-slate-900 text-white rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-semibold flex items-center gap-2">
              <PhoneCall className="h-5 w-5 text-teal-400" />
              কাস্টমার CRM ও কল-টু-অর্ডার হাব
            </h2>
            <p className="text-xs text-slate-300">
              নরমাল ও পাইকার/পয়েন্ট কাস্টমার আলাদা করে ম্যানেজ করুন — কল দিয়ে সরাসরি এখান থেকেই অর্ডার করুন বা ফলোআপ সেট করুন।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadCrm()}
              className="h-9 px-3 bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              রিফ্রেশ
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadCrmCsv()}
              className="h-9 px-3 bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => {
                setNewCust((prev) => ({
                  ...prev,
                  segment: segmentTab === 'wholesale' ? 'wholesale' : 'retail',
                }));
                setShowAdd((v) => !v);
              }}
              className="h-9 px-3.5 bg-teal-400 hover:bg-teal-300 text-slate-950 text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              {showAdd ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {showAdd ? 'বন্ধ করুন' : 'নতুন কাস্টমার'}
            </button>
          </div>
        </div>

        {/* Segment Tabs (Normal vs Wholesale / Point vs All) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => setSegmentTab('retail')}
            className={`text-left rounded-xl p-3.5 border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
              segmentTab === 'retail'
                ? 'bg-teal-400/15 border-teal-400/60 text-white'
                : 'bg-white/[0.04] border-white/[0.09] text-slate-300 hover:bg-white/[0.08]'
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <UserRound className={`h-4 w-4 ${segmentTab === 'retail' ? 'text-teal-300' : 'text-slate-400'}`} />
                <span>নরমাল কাস্টমার</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                হোম ডেলিভারি · মোট ৳{segmentCounts.retailSpent.toLocaleString('en-US')}
              </p>
            </div>
            <span className="text-2xl font-bold tabular-nums text-white shrink-0">
              {segmentCounts.retail}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSegmentTab('wholesale')}
            className={`text-left rounded-xl p-3.5 border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
              segmentTab === 'wholesale'
                ? 'bg-purple-400/20 border-purple-300/60 text-white'
                : 'bg-white/[0.04] border-white/[0.09] text-slate-300 hover:bg-white/[0.08]'
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Building2 className={`h-4 w-4 ${segmentTab === 'wholesale' ? 'text-purple-300' : 'text-slate-400'}`} />
                <span>পাইকার / পয়েন্ট ডেলিভারি</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                হোলসেল ও পয়েন্ট · মোট ৳{segmentCounts.wholesaleSpent.toLocaleString('en-US')}
              </p>
            </div>
            <span className="text-2xl font-bold tabular-nums text-white shrink-0">
              {segmentCounts.wholesale}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSegmentTab('all')}
            className={`text-left rounded-xl p-3.5 border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
              segmentTab === 'all'
                ? 'bg-white/[0.14] border-white/40 text-white'
                : 'bg-white/[0.04] border-white/[0.09] text-slate-300 hover:bg-white/[0.08]'
            }`}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold">সব কাস্টমার</div>
              <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                আজ ফলোআপ <strong className="text-teal-300">{summary.dueToday}</strong> · ওভারডিউ{' '}
                <strong className="text-rose-300">{summary.overdue}</strong> · আসন্ন{' '}
                <strong className="text-slate-200">{summary.upcoming}</strong>
              </p>
            </div>
            <span className="text-2xl font-bold tabular-nums text-white shrink-0">
              {segmentCounts.all}
            </span>
          </button>
        </div>

        <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
          <Phone className="h-3.5 w-3.5 text-teal-400 shrink-0" />
          মোবাইল থেকে <strong className="text-slate-200">কল</strong> বাটনে ক্লিক করলে সরাসরি আপনার ফোনের সিম ডায়ালার ওপেন হবে; পিসিতে নম্বর কপি বা Link to Windows / Phone Link ব্যবহার করতে পারবেন।
        </p>
      </section>

      {/* Customer CRM Main Card */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        {/* Manual Add Form */}
        {showAdd && (
          <form
            onSubmit={handleAddCustomer}
            className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800">নতুন কাস্টমার যোগ করুন</p>
              <div className="inline-flex p-0.5 rounded-lg bg-slate-200/80 text-[11px]">
                <button
                  type="button"
                  onClick={() => setNewCust({ ...newCust, segment: 'retail' })}
                  className={`h-7 px-3 rounded-md font-medium cursor-pointer ${
                    newCust.segment === 'retail'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  নরমাল (হোম)
                </button>
                <button
                  type="button"
                  onClick={() => setNewCust({ ...newCust, segment: 'wholesale' })}
                  className={`h-7 px-3 rounded-md font-medium cursor-pointer ${
                    newCust.segment === 'wholesale'
                      ? 'bg-purple-700 text-white shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  পাইকার / পয়েন্ট
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                required
                placeholder="কাস্টমারের নাম *"
                value={newCust.displayName}
                onChange={(e) => setNewCust({ ...newCust, displayName: e.target.value })}
                className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
              />
              <input
                type="text"
                placeholder="মোবাইল নম্বর (বাংলা/ইংরেজি)"
                value={newCust.phone}
                onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })}
                className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
              />
              <input
                type="date"
                value={newCust.followUpDate}
                onChange={(e) => setNewCust({ ...newCust, followUpDate: e.target.value })}
                className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
              />
              <input
                type="text"
                placeholder="ঠিকানা / পয়েন্ট ডেলিভারি হাব"
                value={newCust.address}
                onChange={(e) => setNewCust({ ...newCust, address: e.target.value })}
                className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs sm:col-span-2"
              />
              <input
                type="text"
                placeholder="ফলোআপ নোট"
                value={newCust.followUpNote}
                onChange={(e) => setNewCust({ ...newCust, followUpNote: e.target.value })}
                className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {TAG_PRESETS.filter((t) => t !== 'হোলসেল' && t !== 'পাইকার').map((tag) => {
                  const active = newCust.tags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setNewCust({ ...newCust, tags: toggleTagInList(newCust.tags, tag) })
                      }
                      className={`px-2.5 py-1 text-[11px] rounded-md border cursor-pointer ${
                        active
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
              <button
                type="submit"
                disabled={addBusy}
                className="h-9 px-4 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                {addBusy ? 'সেভ হচ্ছে...' : 'কাস্টমার সেভ করুন'}
              </button>
            </div>
          </form>
        )}

        {/* Search & Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="নাম, ফোন, ঠিকানা বা ট্যাগ দিয়ে খুঁজুন..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'সব'],
                ['overdue', 'ওভারডিউ'],
                ['today', 'আজ ফলোআপ'],
                ['upcoming', 'আসন্ন'],
                ['ordered', 'অর্ডারকৃত'],
                ['vip', 'VIP/নিয়মিত'],
                ['paused', `AI বিরতিতে (${summary.paused || 0})`],
              ] as Array<[CrmFilter, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                  filter === k ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <DateFilterBar
            value={dateFilter}
            onChange={setDateFilter}
            matchCount={filtered.length}
            countSuffix="জন কাস্টমার"
            compact
          />
          {dateFilter.preset !== 'all' && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-500">কী অনুযায়ী:</span>
              {(
                [
                  ['activity', 'সব (অর্ডার/মেসেজ)'],
                  ['lastOrder', 'যারা অর্ডার করেছে'],
                  ['followUp', 'ফলোআপ তারিখ'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDateField(k)}
                  className={`rounded-md px-2 py-0.5 font-semibold cursor-pointer ${
                    dateField === k
                      ? 'bg-slate-800 text-white'
                      : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Customer List */}
        {loading && rows.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">কাস্টমার ডাটা লোড হচ্ছে...</div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            কোনো কাস্টমার পাওয়া যায়নি।
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((cust) => {
              const displayClean = cleanCustomerNameAndPhone(
                cust.displayName,
                cust.phone,
                cust.whatsappProfileName
              );
              const expanded = expandedKey === cust.key && editDraft !== null;
              const telUrl = buildTelUrl(displayClean.phone);
              const waPhone = normalizeBdPhone(displayClean.phone);
              const isOverdue = Boolean(cust.followUpDate && cust.followUpDate < todayKey);
              const isDueToday = Boolean(cust.followUpDate && cust.followUpDate === todayKey);
              const wholesale = isWholesaleCustomer(cust, ordersByPhone);

              return (
                <div key={cust.key} className="py-3.5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => openCustomer(cust)}
                      className="flex-1 min-w-0 text-left space-y-1 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">
                          {displayClean.displayName}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-bold border rounded ${
                            wholesale
                              ? 'bg-purple-50 text-purple-800 border-purple-200'
                              : 'bg-teal-50 text-teal-800 border-teal-200'
                          }`}
                        >
                          {wholesale ? 'পাইকার / পয়েন্ট' : 'নরমাল (হোম)'}
                        </span>
                        {displayClean.whatsappProfileName &&
                          displayClean.whatsappProfileName.trim().toLowerCase() !==
                            displayClean.displayName.trim().toLowerCase() && (
                            <span className="text-[11px] text-slate-500">
                              WhatsApp: {displayClean.whatsappProfileName}
                            </span>
                          )}
                        {displayClean.phone && (
                          <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-700 tabular-nums">
                            {displayClean.phone}
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCopyPhone(displayClean.phone, cust.key);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.stopPropagation();
                                  void handleCopyPhone(displayClean.phone, cust.key);
                                }
                              }}
                              title="নম্বর কপি করুন"
                              className="inline-flex items-center justify-center h-5 w-5 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              {copiedPhoneKey === cust.key ? (
                                <Check className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </span>
                          </span>
                        )}
                        {(cust.tags || [])
                          .filter((t) => t !== 'হোলসেল' && t !== 'পাইকার')
                          .map((t) => (
                            <span
                              key={t}
                              className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded ${
                                TAG_BADGE_STYLE[t] || 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {t}
                            </span>
                          ))}
                        {cust.followUpDate && (
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded inline-flex items-center gap-1 ${
                              isOverdue
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : isDueToday
                                  ? 'bg-teal-50 text-teal-800 border-teal-200'
                                  : 'bg-sky-50 text-sky-800 border-sky-200'
                            }`}
                          >
                            <Calendar className="h-2.5 w-2.5" />
                            {isOverdue
                              ? `ওভারডিউ: ${cust.followUpDate}`
                              : isDueToday
                                ? 'আজ ফলোআপ'
                                : `ফলোআপ: ${cust.followUpDate}`}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {cust.orderCount}টি অর্ডার ({cust.deliveredCount} ডেলিভার্ড
                        {cust.undeliveredCount > 0 ? `, ${cust.undeliveredCount} বাকি` : ''}) · খরচ:
                        ৳{cust.totalSpent.toLocaleString('en-US')}
                        {cust.lastContactedAt
                          ? ` · শেষ কথা: ${formatTimeBn(cust.lastContactedAt)}`
                          : ''}
                        {cust.followUpNote ? ` · ফলোআপ: ${cust.followUpNote}` : ''}
                        {isRowAiPaused(cust) ? ` · ${formatPauseLabel(cust.aiPausedUntil)}` : ''}
                      </p>
                    </button>

                    <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setOrderModalCustomer({
                            customer: cust,
                            mode: wholesale ? 'point' : 'home',
                          })
                        }
                        className="h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer shadow-xs"
                      >
                        <PackagePlus className="h-3.5 w-3.5" />
                        অর্ডার করুন
                      </button>
                      {telUrl && (
                        <a
                          href={telUrl}
                          onClick={() => {
                            if (expandedKey !== cust.key) openCustomer(cust);
                          }}
                          title="সরাসরি ফোনের সিম থেকে কল করুন"
                          className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white inline-flex items-center gap-1 text-[11px] font-semibold"
                        >
                          <Phone className="h-3.5 w-3.5" />
                          কল
                        </a>
                      )}
                      {waPhone && (
                        <a
                          href={`https://wa.me/${waPhone}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="WhatsApp-এ মেসেজ দিন"
                          className="h-8 px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 inline-flex items-center gap-1 text-[11px] font-medium"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          WhatsApp
                        </a>
                      )}
                      {isRowAiPaused(cust) ? (
                        <button
                          type="button"
                          disabled={pauseBusyKey === cust.key}
                          onClick={() => void handleToggleAiPause(cust, 'resume')}
                          className="h-8 px-2 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                        >
                          <Play className="h-3 w-3" />
                          AI চালু
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={pauseBusyKey === cust.key}
                          onClick={() => void handleToggleAiPause(cust, '2h')}
                          title="নিজে চ্যাট করার সময় ২ ঘণ্টার জন্য AI থামান"
                          className="h-8 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                        >
                          <Pause className="h-3 w-3" />
                          AI বিরতি
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openCustomer(cust)}
                        className="h-8 w-8 rounded-lg hover:bg-slate-100 text-slate-500 inline-flex items-center justify-center cursor-pointer"
                        aria-label="বিস্তারিত"
                      >
                        {expanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Expanded CRM Editor & Interaction Log */}
                  {expanded && editDraft && (
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
                      {/* Quick Call Outcome + Segment Switch Bar */}
                      <div className="p-3 bg-white border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-700 mr-1">
                            কলের ফলাফল (১-ক্লিকে সেভ):
                          </span>
                          {CALL_OUTCOME_PRESETS.map((out) => (
                            <button
                              key={out.label}
                              type="button"
                              disabled={loggingKey === cust.key}
                              onClick={() => void handleQuickCallOutcome(cust, out)}
                              className="h-7 px-2.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                            >
                              {out.label}
                            </button>
                          ))}
                        </div>
                        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 text-[11px]">
                          <button
                            type="button"
                            disabled={segmentBusyKey === cust.key}
                            onClick={() => void handleQuickSegmentSwitch(cust, 'retail')}
                            className={`h-7 px-2.5 rounded-md font-medium cursor-pointer ${
                              !wholesale ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            নরমাল (হোম)
                          </button>
                          <button
                            type="button"
                            disabled={segmentBusyKey === cust.key}
                            onClick={() => void handleQuickSegmentSwitch(cust, 'wholesale')}
                            className={`h-7 px-2.5 rounded-md font-medium cursor-pointer ${
                              wholesale ? 'bg-purple-700 text-white' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            পাইকার / পয়েন্ট
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">নাম</label>
                          <input
                            type="text"
                            placeholder="কাস্টমারের নাম লিখুন"
                            value={editDraft.displayName}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, displayName: e.target.value })
                            }
                            className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">ফোন</label>
                          <input
                            type="text"
                            placeholder="01XXXXXXXXX"
                            value={editDraft.phone}
                            onChange={(e) => setEditDraft({ ...editDraft, phone: e.target.value })}
                            className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">ঠিকানা</label>
                          <input
                            type="text"
                            value={editDraft.address}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, address: e.target.value })
                            }
                            className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                        </div>
                      </div>

                      {/* Quick Follow-Up Scheduler */}
                      <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-800">
                            ফলোআপ তারিখ নির্ধারণ করুন
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[
                              [1, '১ দিন পর'],
                              [3, '৩ দিন পর'],
                              [7, '৭ দিন পর'],
                              [15, '১৫ দিন পর'],
                              [30, '৩০ দিন পর'],
                            ].map(([days, label]) => (
                              <button
                                key={days}
                                type="button"
                                onClick={() =>
                                  setEditDraft({
                                    ...editDraft,
                                    followUpDate: addDaysFromToday(days as number),
                                  })
                                }
                                className="h-7 px-2 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-[11px] font-medium rounded-md cursor-pointer"
                              >
                                {label}
                              </button>
                            ))}
                            {editDraft.followUpDate && (
                              <button
                                type="button"
                                onClick={() => setEditDraft({ ...editDraft, followUpDate: '' })}
                                className="h-7 px-2 bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] rounded-md cursor-pointer"
                              >
                                তারিখ মুছুন
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="date"
                            value={editDraft.followUpDate}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, followUpDate: e.target.value })
                            }
                            className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                          <input
                            type="text"
                            value={editDraft.followUpNote}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, followUpNote: e.target.value })
                            }
                            placeholder="কী বিষয়ে ফলোআপ করবেন (যেমন: আবার চাল লাগবে কি না)"
                            className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs sm:col-span-2"
                          />
                        </div>
                      </div>

                      {/* Tags & General Notes */}
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-slate-500 mr-1">ট্যাগ:</span>
                          {TAG_PRESETS.map((tag) => {
                            const active = editDraft.tags.includes(tag);
                            return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() =>
                                  setEditDraft({
                                    ...editDraft,
                                    tags: toggleTagInList(editDraft.tags, tag),
                                  })
                                }
                                className={`px-2.5 py-1 text-[11px] rounded-md border cursor-pointer ${
                                  active
                                    ? 'bg-teal-700 text-white border-teal-700'
                                    : 'bg-white text-slate-600 border-slate-200'
                                }`}
                              >
                                {tag}
                              </button>
                            );
                          })}
                        </div>
                        <textarea
                          rows={2}
                          value={editDraft.notes}
                          onChange={(e) => setEditDraft({ ...editDraft, notes: e.target.value })}
                          placeholder="কাস্টমার সম্পর্কে স্থায়ী নোট..."
                          className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-medium text-slate-600">
                              এই কাস্টমারের AI নিয়ন্ত্রণ:
                            </span>
                            {(
                              [
                                ['15m', '১৫ মি.'],
                                ['30m', '৩০ মি.'],
                                ['60m', '১ ঘণ্টা'],
                                ['2h', '২ ঘণ্টা'],
                                ['24h', '২৪ ঘণ্টা'],
                                ['manual', 'ম্যানুয়াল বিরতি'],
                              ] as const
                            ).map(([mode, label]) => (
                              <button
                                key={mode}
                                type="button"
                                disabled={pauseBusyKey === cust.key}
                                onClick={() => void handleToggleAiPause(cust, mode)}
                                className="h-7 px-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] rounded cursor-pointer disabled:opacity-50"
                              >
                                {label}
                              </button>
                            ))}
                            {isRowAiPaused(cust) && (
                              <button
                                type="button"
                                disabled={pauseBusyKey === cust.key}
                                onClick={() => void handleToggleAiPause(cust, 'resume')}
                                className="h-7 px-2.5 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-medium rounded cursor-pointer disabled:opacity-50"
                              >
                                AI চালু করুন
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={savingKey === cust.key}
                            onClick={() => void handleSaveCustomer(cust)}
                            className="h-9 px-4 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                          >
                            {savingKey === cust.key ? 'সেভ হচ্ছে...' : 'CRM ও ফলোআপ সেভ করুন'}
                          </button>
                        </div>
                      </div>

                      {/* Regular Interaction Log */}
                      <div className="pt-3 border-t border-slate-200 space-y-2.5">
                        <p className="text-xs font-semibold text-slate-800">
                          নিয়মিত কথোপকথন ও কল লগ
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <select
                            value={logChannel}
                            onChange={(e) =>
                              setLogChannel(e.target.value as CustomerInteractionLog['channel'])
                            }
                            className="h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs sm:w-32"
                          >
                            <option value="call">কল</option>
                            <option value="whatsapp">WhatsApp</option>
                            <option value="note">নোট</option>
                            <option value="order">অর্ডার</option>
                          </select>
                          <input
                            type="text"
                            value={logText}
                            onChange={(e) => setLogText(e.target.value)}
                            placeholder="কী কথা হয়েছে সংক্ষেপে লিখুন..."
                            className="flex-1 h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                          <button
                            type="button"
                            disabled={loggingKey === cust.key || !logText.trim()}
                            onClick={() => void handleAddInteractionLog(cust)}
                            className="h-9 px-3.5 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5" />
                            লগ যোগ
                          </button>
                        </div>

                        {Array.isArray(cust.interactionLog) && cust.interactionLog.length > 0 && (
                          <div className="space-y-1.5 max-h-48 overflow-y-auto pt-1">
                            {cust.interactionLog.map((entry) => (
                              <div
                                key={entry.id}
                                className="p-2 bg-white border border-slate-200 rounded-lg text-xs flex items-start justify-between gap-2"
                              >
                                <div>
                                  <span className="font-semibold text-teal-800 mr-1.5">
                                    [{CHANNEL_LABELS[entry.channel] || entry.channel}]
                                  </span>
                                  <span className="text-slate-700">{entry.text}</span>
                                </div>
                                <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                                  {formatTimeBn(entry.createdAt)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Admin-Only Automatic Dual-Copy Server Backup & Restore Panel */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="h-4.5 w-4.5 text-teal-700" />
                স্থায়ী সার্ভার ডাটা ও অটো ডাবল ব্যাকআপ সুরক্ষা
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                প্রতিটি পরিবর্তনে সার্ভারে মূল ডাটার পাশাপাশি আলাদা একটি সেকেন্ড ব্যাকআপ কপি এবং দৈনিক ৩০ দিনের স্ন্যাপশট স্বয়ংক্রিয়ভাবে সংরক্ষিত থাকে।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleCreateSnapshot()}
                className="h-9 px-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Database className="h-3.5 w-3.5" />
                এখনই স্ন্যাপশট নিন
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadJsonBackup()}
                className="h-9 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                JSON ডাউনলোড
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleUploadFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                ফাইল রিস্টোর
              </button>
            </div>
          </div>

          {pendingUploadData && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-amber-950 font-medium">
                "{pendingUploadData.name}" ফাইল থেকে রিস্টোর করলে বর্তমান ডাটার আগে একটি সেফটি ব্যাকআপ রাখা হবে। নিশ্চিত করবেন?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => void handleConfirmUploadRestore()}
                  className="h-8 px-3 bg-amber-700 hover:bg-amber-800 text-white font-semibold rounded-lg cursor-pointer"
                >
                  {backupBusy ? 'রিস্টোর হচ্ছে...' : 'নিশ্চিত রিস্টোর করুন'}
                </button>
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => setPendingUploadData(null)}
                  className="h-8 px-2.5 bg-white border border-slate-300 text-slate-700 rounded-lg cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
            </div>
          )}

          {backupStatus && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-0.5">
                <p className="font-semibold text-slate-800">মূল সার্ভার কপি</p>
                <p className="text-slate-600 tabular-nums">
                  {backupStatus.primaryExists
                    ? `${formatBytes(backupStatus.primarySizeBytes)} · ${formatTimeBn(backupStatus.primaryUpdatedAt)}`
                    : 'তৈরি হয়নি'}
                </p>
              </div>
              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-lg space-y-0.5">
                <p className="font-semibold text-emerald-900">অটো সেকেন্ড ব্যাকআপ কপি</p>
                <p className="text-emerald-800 tabular-nums">
                  {backupStatus.backupCopyExists
                    ? `${formatBytes(backupStatus.backupCopySizeBytes)} · ${formatTimeBn(backupStatus.backupCopyUpdatedAt)}`
                    : 'তৈরি হয়নি'}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-0.5">
                <p className="font-semibold text-slate-800">সংরক্ষিত রেকর্ড</p>
                <p className="text-slate-600 tabular-nums">
                  পণ্য {backupStatus.counts.products} · অর্ডার {backupStatus.counts.orders} · কাস্টমার{' '}
                  {backupStatus.counts.customers}
                </p>
              </div>
            </div>
          )}

          {backupStatus && backupStatus.snapshots.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <p className="text-xs font-semibold text-slate-700">
                দৈনিক ও ম্যানুয়াল ব্যাকআপ স্ন্যাপশট ({backupStatus.snapshots.length})
              </p>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-56 overflow-y-auto">
                {backupStatus.snapshots.map((snap) => {
                  const confirming = confirmRestoreFile === snap.filename;
                  return (
                    <div
                      key={snap.filename}
                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-slate-800 truncate">{snap.filename}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {formatBytes(snap.sizeBytes)} · {formatTimeBn(snap.createdAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {confirming ? (
                          <>
                            <button
                              type="button"
                              disabled={backupBusy}
                              onClick={() => void handleRestoreSnapshot(snap.filename)}
                              className="h-7 px-2.5 bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-semibold rounded-md cursor-pointer"
                            >
                              নিশ্চিত রিস্টোর?
                            </button>
                            <button
                              type="button"
                              disabled={backupBusy}
                              onClick={() => setConfirmRestoreFile(null)}
                              className="h-7 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] rounded-md cursor-pointer"
                            >
                              না
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={backupBusy}
                            onClick={() => setConfirmRestoreFile(snap.filename)}
                            className="h-7 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            রিস্টোর
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}
      {orderModalCustomer && (
        <CrmQuickOrderModal
          customer={orderModalCustomer.customer}
          defaultDeliveryMode={orderModalCustomer.mode}
          products={products}
          settings={settings}
          onClose={() => setOrderModalCustomer(null)}
          onOrderCreated={(created) => {
            setOrderModalCustomer(null);
            onOrderCreated?.(created);
            setNotice({
              text: `${created.orderCode} অর্ডার সফলভাবে তৈরি হয়েছে (মোট ৳${created.totalAmount}) — কাস্টমারের CRM লগেও যুক্ত হয়েছে।`,
              showOrdersLink: true,
            });
            void loadCrm();
          }}
        />
      )}
    </div>
  );
}
