import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Clock,
  ContactRound,
  Handshake,
  MessageSquareText,
  Package,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react';
import type {
  CustomerProfile,
  Escalation,
  Order,
  PhoneBridgeConfig,
  Product,
  ReplyStats,
  StoreSettings,
  UserRole,
} from '../types';
import { apiFetch } from '../utils/api';

export type OverviewTargetTab =
  | 'overview'
  | 'phone'
  | 'orders'
  | 'reports'
  | 'profit-loss'
  | 'crm'
  | 'escalations'
  | 'simulator'
  | 'catalog'
  | 'costing'
  | 'wholesale'
  | 'inventory'
  | 'ai-policy'
  | 'integrations'
  | 'logs'
  | 'setup'
  | 'team';

interface CommandOverviewProps {
  shopName: string;
  userRole: UserRole;
  orders: Order[];
  products: Product[];
  customers: CustomerProfile[];
  escalations: Escalation[];
  phoneBridge: PhoneBridgeConfig;
  replyStats: ReplyStats;
  settings: StoreSettings;
  onNavigate: (tab: OverviewTargetTab) => void;
  onOpenCommandPalette: () => void;
  onSettingsChange?: (next: StoreSettings) => void;
  onPhoneBridgeChange?: (next: PhoneBridgeConfig) => void;
}

const HERO_IMAGE_PATH = '/src/assets/images/login_obsidian_hero_1798643286243.jpg';

const ROLE_RANK: Record<UserRole, number> = {
  staff: 1,
  moderator: 2,
  admin: 3,
  owner: 4,
};

function toDhakaDateKey(value: string | Date): string {
  const ms = typeof value === 'string' ? Date.parse(value) : value.getTime();
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function addDays(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function formatTk(amount: number): string {
  return `৳${Math.round(amount).toLocaleString('en-US')}`;
}

export function CommandOverview({
  shopName,
  userRole,
  orders,
  products,
  customers,
  escalations,
  phoneBridge,
  replyStats,
  settings,
  onNavigate,
  onOpenCommandPalette,
  onSettingsChange,
  onPhoneBridgeChange,
}: CommandOverviewProps) {
  const [hoveredBar, setHoveredBar] = useState<number | null>(null);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  async function toggleSetting(patch: Partial<StoreSettings>, key: string) {
    if (!onSettingsChange || togglingKey) return;
    setTogglingKey(key);
    const optimistic = { ...settings, ...patch };
    onSettingsChange(optimistic);
    try {
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const saved = (await res.json()) as StoreSettings;
        onSettingsChange(saved);
      } else {
        onSettingsChange(settings);
      }
    } catch {
      onSettingsChange(settings);
    } finally {
      setTogglingKey(null);
    }
  }

  async function toggleBridge(patch: Partial<PhoneBridgeConfig>, key: string) {
    if (!onPhoneBridgeChange || togglingKey) return;
    setTogglingKey(key);
    const optimistic = { ...phoneBridge, ...patch };
    onPhoneBridgeChange(optimistic);
    try {
      const res = await apiFetch('/api/phone-bridge', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const saved = (await res.json()) as PhoneBridgeConfig;
        onPhoneBridgeChange(saved);
      } else {
        onPhoneBridgeChange(phoneBridge);
      }
    } catch {
      onPhoneBridgeChange(phoneBridge);
    } finally {
      setTogglingKey(null);
    }
  }

  const todayKey = useMemo(() => toDhakaDateKey(new Date()), []);
  const isAdmin = ROLE_RANK[userRole] >= ROLE_RANK.admin;

  const stats = useMemo(() => {
    const todayOrders = orders.filter((o) => toDhakaDateKey(o.createdAt) === todayKey);
    const todayActive = todayOrders.filter((o) => o.status !== 'cancelled');
    const todaySales = todayActive.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);

    const pendingOrders = orders.filter((o) => o.status === 'pending');
    const undeliveredOrders = orders.filter(
      (o) => o.status === 'pending' || o.status === 'confirmed' || o.status === 'shipped'
    );
    const undeliveredValue = undeliveredOrders.reduce(
      (s, o) => s + (Number(o.totalAmount) || 0),
      0
    );
    const openEscalations = escalations.filter((e) => e.status === 'open');
    const dueFollowUps = customers.filter(
      (c) => c.followUpDate && c.followUpDate <= todayKey
    );

    const monthKey = todayKey.slice(0, 7);
    const monthSales = orders
      .filter(
        (o) => o.status !== 'cancelled' && (toDhakaDateKey(o.createdAt) || '').startsWith(monthKey)
      )
      .reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);

    const totalAutoReplies =
      (replyStats.localRepliesCount || 0) + (replyStats.aiRepliesCount || 0);

    return {
      todayCount: todayOrders.length,
      todaySales,
      monthSales,
      pendingCount: pendingOrders.length,
      undeliveredCount: undeliveredOrders.length,
      undeliveredValue,
      openEscalationsCount: openEscalations.length,
      dueFollowUpsCount: dueFollowUps.length,
      totalAutoReplies,
      recentPending: pendingOrders.slice(0, 4),
    };
  }, [orders, escalations, customers, replyStats, todayKey]);

  // Last 7 days real sales chart
  const trendData = useMemo(() => {
    const days: { key: string; label: string; sales: number; count: number }[] = [];
    for (let i = 6; i >= 0; i -= 1) {
      const key = addDays(todayKey, -i);
      const dayOrders = orders.filter(
        (o) => o.status !== 'cancelled' && toDhakaDateKey(o.createdAt) === key
      );
      const dt = new Date(`${key}T12:00:00Z`);
      const label = dt.toLocaleDateString('bn-BD', { weekday: 'short' });
      days.push({
        key,
        label,
        sales: dayOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0),
        count: dayOrders.length,
      });
    }
    const maxSales = Math.max(...days.map((d) => d.sales), 1);
    return { days, maxSales };
  }, [orders, todayKey]);

  const phoneStatusLabel = phoneBridge.lastPingAt
    ? 'ফোন সংযুক্ত'
    : 'ফোন সেটআপ বাকি';

  return (
    <div className="space-y-6 view-enter">
      {/* Executive Obsidian Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-[#0b1220] text-white border border-slate-800">
        {!bannerImgFailed && (
          <img
            src={HERO_IMAGE_PATH}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => setBannerImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#060a12]/95 via-[#0b1220]/85 to-[#0f766e]/35 pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative z-10 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-teal-200/90">
              <span>{phoneStatusLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{settings.autoReplyEnabled ? 'অটো-রিপ্লাই চালু' : 'অটো-রিপ্লাই বন্ধ'}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{products.length} টি পণ্য</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {shopName || 'বার্তা অটো'}
            </h2>
            <p className="text-sm text-slate-300 max-w-xl">
              অর্ডার, কুরিয়ার, CRM ও অটোমেশন — এক ড্যাশবোর্ডে।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="h-10 px-5 bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>অর্ডার দেখুন</span>
            </button>
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="h-10 px-4 bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-white text-xs font-medium rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>দ্রুত খুঁজুন</span>
              <span className="font-mono text-[10px] text-slate-300">Ctrl K</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4-Column Crisp Tabular KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="text-left p-5 bg-white border border-slate-200/80 hover:border-teal-400/60 rounded-2xl transition-colors cursor-pointer space-y-1.5"
        >
          <p className="text-xs font-medium text-slate-500">আজকের অর্ডার</p>
          <p className="font-display text-3xl font-semibold text-slate-900 tabular-nums tracking-tight">
            {stats.todayCount}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            আজকের বিক্রি {formatTk(stats.todaySales)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left p-5 bg-white border border-slate-200/80 hover:border-teal-400/60 rounded-2xl transition-colors cursor-pointer space-y-1.5"
        >
          <p className="text-xs font-medium text-slate-500">চলতি মাসের বিক্রি</p>
          <p className="font-display text-3xl font-semibold text-slate-900 tabular-nums tracking-tight">
            {formatTk(stats.monthSales)}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            মোট {orders.filter((o) => o.status !== 'cancelled').length} টি সক্রিয় অর্ডার
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="text-left p-5 bg-white border border-slate-200/80 hover:border-amber-400/70 rounded-2xl transition-colors cursor-pointer space-y-1.5"
        >
          <p className="text-xs font-medium text-slate-500">বাকি ডেলিভারি</p>
          <p className="font-display text-3xl font-semibold text-slate-900 tabular-nums tracking-tight">
            {stats.undeliveredCount}
          </p>
          <p className="text-xs text-amber-700 tabular-nums">
            পেন্ডিং {stats.pendingCount} · মূল্য {formatTk(stats.undeliveredValue)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(stats.openEscalationsCount > 0 ? 'escalations' : 'crm')}
          className="text-left p-5 bg-white border border-slate-200/80 hover:border-rose-400/70 rounded-2xl transition-colors cursor-pointer space-y-1.5"
        >
          <p className="text-xs font-medium text-slate-500">অ্যাকশন প্রয়োজন</p>
          <p className="font-display text-3xl font-semibold text-slate-900 tabular-nums tracking-tight">
            {stats.openEscalationsCount + stats.dueFollowUpsCount}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            দামাদামি/ক্যানসেল {stats.openEscalationsCount} · ফলো-আপ {stats.dueFollowUpsCount}
          </p>
        </button>
      </section>

      {/* 1-Click Automation Control Strip (Admin/Owner) */}
      {isAdmin && onSettingsChange && onPhoneBridgeChange && (
        <section className="bg-[#0b1220] border border-slate-800 rounded-2xl p-4 sm:p-5 text-white">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <h3 className="font-display text-sm font-semibold text-white">
              অটোমেশন কন্ট্রোল
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('ai-policy')}
              className="text-xs font-medium text-teal-300 hover:text-teal-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>সব নিয়ম</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {[
              {
                key: 'autoReply',
                label: 'অটো-রিপ্লাই',
                on: settings.autoReplyEnabled !== false,
                action: () =>
                  void toggleSetting(
                    { autoReplyEnabled: settings.autoReplyEnabled === false },
                    'autoReply'
                  ),
              },
              {
                key: 'zeroToken',
                label: 'ফাস্ট FAQ',
                on: settings.zeroTokenEnabled !== false,
                action: () =>
                  void toggleSetting(
                    { zeroTokenEnabled: settings.zeroTokenEnabled === false },
                    'zeroToken'
                  ),
              },
              {
                key: 'bridge',
                label: 'ফোন ব্রিজ',
                on: phoneBridge.enabled,
                action: () =>
                  void toggleBridge({ enabled: !phoneBridge.enabled }, 'bridge'),
              },
              {
                key: 'waBiz',
                label: 'WA Business',
                on: phoneBridge.allowWhatsappBusiness,
                action: () =>
                  void toggleBridge(
                    { allowWhatsappBusiness: !phoneBridge.allowWhatsappBusiness },
                    'waBiz'
                  ),
              },
              {
                key: 'metaBiz',
                label: 'Meta Suite',
                on: phoneBridge.allowMetaBusiness !== false,
                action: () =>
                  void toggleBridge(
                    { allowMetaBusiness: phoneBridge.allowMetaBusiness === false },
                    'metaBiz'
                  ),
              },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                disabled={togglingKey === item.key}
                onClick={item.action}
                className={`h-11 px-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  item.on
                    ? 'bg-teal-500/15 border-teal-400/40 text-teal-100 hover:bg-teal-500/20'
                    : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:bg-white/[0.08]'
                }`}
              >
                <span className="truncate">{item.label}</span>
                <span
                  className={`text-[10px] font-semibold shrink-0 ${
                    item.on ? 'text-teal-300' : 'text-slate-500'
                  }`}
                >
                  {item.on ? 'চালু' : 'বন্ধ'}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Main Balanced Grid: 7-Day Revenue Chart + Priority Queue */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* 7-Day Sales Trend (SVG Bar Chart) */}
        <div className="lg:col-span-7 bg-white border border-slate-200/80 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                গত ৭ দিনের বিক্রির প্রবণতা
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                সর্বমোট অটো-রিপ্লাই সম্পন্ন: {stats.totalAutoReplies} টি
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>পূর্ণ রিপোর্ট</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="h-48 grid grid-cols-7 gap-2.5 sm:gap-4 items-end pt-4 border-t border-slate-100">
            {trendData.days.map((d, idx) => {
              const heightPct = d.sales > 0 ? Math.max(8, Math.round((d.sales / trendData.maxSales) * 100)) : 3;
              const isToday = idx === 6;
              const isHovered = hoveredBar === idx;
              return (
                <div
                  key={d.key}
                  onMouseEnter={() => setHoveredBar(idx)}
                  onMouseLeave={() => setHoveredBar(null)}
                  className="h-full flex flex-col items-center justify-end gap-2 relative"
                >
                  {(isHovered || (hoveredBar === null && isToday && d.sales > 0)) && (
                    <div className="absolute -top-6 whitespace-nowrap text-[10px] font-mono font-medium text-slate-700 tabular-nums">
                      {formatTk(d.sales)}
                    </div>
                  )}
                  <div className="w-full flex-1 flex items-end">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t-lg transition-all duration-200 ${
                        d.sales === 0
                          ? 'bg-slate-100'
                          : isToday || isHovered
                            ? 'bg-teal-600'
                            : 'bg-slate-800/85'
                      }`}
                    />
                  </div>
                  <span
                    className={`text-[11px] tabular-nums whitespace-nowrap ${
                      isToday ? 'font-semibold text-teal-700' : 'text-slate-500'
                    }`}
                  >
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Clean Priority Action Queue */}
        <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-2xl p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-slate-900">
              কাজের অগ্রাধিকার
            </h3>
            <span className="text-xs text-slate-400 tabular-nums">
              {stats.pendingCount} টি পেন্ডিং
            </span>
          </div>

          <div className="divide-y divide-slate-100 flex-1">
            {stats.recentPending.length > 0 ? (
              stats.recentPending.map((order) => (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {order.customerName}
                      <span className="text-slate-400 font-normal"> · {order.orderCode}</span>
                    </p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {order.productName}
                    </p>
                  </div>
                  <span className="text-sm font-semibold font-mono text-slate-900 tabular-nums shrink-0">
                    {formatTk(Number(order.totalAmount) || 0)}
                  </span>
                </button>
              ))
            ) : (
              <div className="py-6 text-center space-y-2">
                <Clock className="h-5 w-5 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-700">কোনো পেন্ডিং অর্ডার নেই</p>
                <p className="text-xs text-slate-500">
                  নতুন চ্যাট অর্ডার এলে এখানে সাথে সাথে দেখা যাবে।
                </p>
              </div>
            )}

            {stats.openEscalationsCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('escalations')}
                className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-rose-50/60 -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-rose-800">
                    দামাদামি ও ক্যানসেল অনুরোধ
                  </p>
                  <p className="text-xs text-rose-600/80 mt-0.5">
                    মালিক বা মডারেটরের দ্রুত উত্তর প্রয়োজন
                  </p>
                </div>
                <span className="text-sm font-semibold font-mono text-rose-700 tabular-nums shrink-0">
                  {stats.openEscalationsCount}
                </span>
              </button>
            )}

            {stats.dueFollowUpsCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('crm')}
                className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-teal-50/60 -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-teal-900">আজকের কাস্টমার ফলো-আপ</p>
                  <p className="text-xs text-teal-700/80 mt-0.5">
                    CRM তালিকা থেকে সরাসরি কল বা মেসেজ দিন
                  </p>
                </div>
                <span className="text-sm font-semibold font-mono text-teal-700 tabular-nums shrink-0">
                  {stats.dueFollowUpsCount}
                </span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Clean Structured Workspace Launchpad */}
      <section className="space-y-3">
        <h3 className="font-display text-sm font-semibold text-slate-700">দ্রুত নেভিগেশন</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {[
            {
              key: 'orders' as const,
              icon: ShoppingBag,
              title: 'অর্ডার ও কুরিয়ার',
              meta: `${orders.length} টি অর্ডার`,
              visible: true,
            },
            {
              key: 'reports' as const,
              icon: BarChart3,
              title: 'রিপোর্ট ও বাকি',
              meta: 'দৈনিক ও মাসিক হিসাব',
              visible: true,
            },
            {
              key: 'crm' as const,
              icon: ContactRound,
              title: 'কাস্টমার CRM',
              meta: `${customers.length} জন কাস্টমার`,
              visible: true,
            },
            {
              key: 'catalog' as const,
              icon: Package,
              title: 'প্রোডাক্ট ক্যাটালগ',
              meta: `${products.length} টি পণ্য`,
              visible: isAdmin,
            },
            {
              key: 'inventory' as const,
              icon: Warehouse,
              title: 'ইনভেন্টরি ও সাপ্লায়ার',
              meta: 'স্টক ও ইনভয়েস',
              visible: true,
            },
            {
              key: 'wholesale' as const,
              icon: Boxes,
              title: 'পাইকার / হোলসেল',
              meta: 'MOQ ও পয়েন্ট চার্জ',
              visible: true,
            },
            {
              key: 'phone' as const,
              icon: Smartphone,
              title: 'ফোন কানেক্ট ও APK',
              meta: phoneStatusLabel,
              visible: isAdmin,
            },
            {
              key: 'ai-policy' as const,
              icon: Sparkles,
              title: 'AI নির্দেশনা ও পলিসি',
              meta: 'অর্ডার ও ডেলিভারি নিয়ম',
              visible: isAdmin,
            },
            {
              key: 'integrations' as const,
              icon: Truck,
              title: 'কুরিয়ার ও টেলিগ্রাম',
              meta: 'Steadfast, Pathao, RedX',
              visible: isAdmin,
            },
            {
              key: 'escalations' as const,
              icon: Handshake,
              title: 'দামাদামি ও ক্যানসেল',
              meta: `${stats.openEscalationsCount} টি খোলা`,
              visible: true,
            },
            {
              key: 'simulator' as const,
              icon: MessageSquareText,
              title: 'রিপ্লাই টেস্টার',
              meta: 'লাইভ অটো-রিপ্লাই পরীক্ষা',
              visible: ROLE_RANK[userRole] >= ROLE_RANK.moderator,
            },
            {
              key: 'team' as const,
              icon: Users,
              title: 'টিম ও SaaS',
              meta: 'রোল ও শপ লিংক',
              visible: isAdmin,
            },
          ]
            .filter((item) => item.visible)
            .slice(0, 9)
            .map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => onNavigate(card.key)}
                  className="group p-4 bg-white border border-slate-200/80 hover:border-slate-300 rounded-xl flex items-center gap-3.5 text-left transition-colors cursor-pointer"
                >
                  <div className="h-10 w-10 rounded-xl bg-slate-100 group-hover:bg-slate-900 text-slate-700 group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                    <Icon className="h-4.5 w-4.5" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 truncate">{card.title}</p>
                    <p className="text-xs text-slate-500 truncate tabular-nums">{card.meta}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-300 group-hover:text-teal-600 shrink-0 transition-colors" />
                </button>
              );
            })}
        </div>
      </section>
    </div>
  );
}
