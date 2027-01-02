import { useMemo, useState } from 'react';
import {
  Download,
  Phone,
  MessageCircle,
  AlertTriangle,
  Calendar,
  Package,
  TrendingUp,
  Clock,
  CheckCircle2,
  XCircle,
  Users,
} from 'lucide-react';
import type {
  CustomerProfile,
  Escalation,
  Order,
  OrderStatus,
  Product,
  ProfitLossConfig,
} from '../types';
import {
  ORDER_STATUS_LABELS,
  buildTelUrl,
  buildWhatsAppEscalationUrl,
  buildWhatsAppOrderUrl,
  getEffectiveOrderItems,
  normalizeBdPhone,
} from '../utils/contact';
import { analyzeOrderGeography } from '../utils/geoBangladesh';
import { GeoAudiencePanel } from './GeoAudiencePanel';

interface ReportsViewProps {
  orders: Order[];
  products: Product[];
  escalations: Escalation[];
  customers: CustomerProfile[];
  financeConfig?: ProfitLossConfig | null;
  shopName?: string;
  onNavigateTab?: (tab: 'orders' | 'escalations' | 'crm') => void;
}

type DatePreset = 'today' | 'yesterday' | '7d' | 'this_month' | 'last_month' | 'all' | 'custom';
type ReportTab = 'daily' | 'monthly' | 'products' | 'audience';

/** Formats an ISO timestamp or Date to YYYY-MM-DD in Bangladesh Standard Time (UTC+6). */
function toDhakaDateKey(value: string | Date): string {
  const ms = typeof value === 'string' ? Date.parse(value) : value.getTime();
  if (!Number.isFinite(ms)) return '';
  const dhaka = new Date(ms + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 10);
}

function addDays(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function daysBetween(fromKey: string, toKey: string): number {
  const [y1, m1, d1] = fromKey.split('-').map(Number);
  const [y2, m2, d2] = toKey.split('-').map(Number);
  return Math.max(0, Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000));
}

function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return `"${s.replace(/"/g, '""')}"`;
}

const PRESET_OPTIONS: Array<{ key: DatePreset; label: string }> = [
  { key: 'today', label: 'আজ' },
  { key: 'yesterday', label: 'গতকাল' },
  { key: '7d', label: '৭ দিন' },
  { key: 'this_month', label: 'এই মাস' },
  { key: 'last_month', label: 'গত মাস' },
  { key: 'all', label: 'সব সময়' },
  { key: 'custom', label: 'নির্দিষ্ট তারিখ' },
];

const STATUS_BADGE: Record<OrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-teal-50 text-teal-800 border-teal-200',
  shipped: 'bg-blue-50 text-blue-800 border-blue-200',
  delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-red-50 text-red-800 border-red-200',
};

export function ReportsView({
  orders,
  products,
  escalations,
  customers,
  financeConfig,
  shopName,
  onNavigateTab,
}: ReportsViewProps) {
  const todayKey = useMemo(() => toDhakaDateKey(new Date()), []);
  const [preset, setPreset] = useState<DatePreset>('this_month');
  const [customFrom, setCustomFrom] = useState<string>(() => addDays(toDhakaDateKey(new Date()), -6));
  const [customTo, setCustomTo] = useState<string>(() => toDhakaDateKey(new Date()));
  const [reportTab, setReportTab] = useState<ReportTab>('daily');
  const [queueFilter, setQueueFilter] = useState<'all' | 'undelivered' | 'urgent' | 'followup'>('all');

  const dateRange = useMemo<{ from: string; to: string; label: string }>(() => {
    if (preset === 'today') return { from: todayKey, to: todayKey, label: `আজ (${todayKey})` };
    if (preset === 'yesterday') {
      const y = addDays(todayKey, -1);
      return { from: y, to: y, label: `গতকাল (${y})` };
    }
    if (preset === '7d') {
      const f = addDays(todayKey, -6);
      return { from: f, to: todayKey, label: `${f} → ${todayKey}` };
    }
    if (preset === 'this_month') {
      const f = `${todayKey.slice(0, 7)}-01`;
      return { from: f, to: todayKey, label: `এই মাস (${todayKey.slice(0, 7)})` };
    }
    if (preset === 'last_month') {
      const [y, m] = todayKey.split('-').map(Number);
      const firstLast = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
      const endLast = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
      return { from: firstLast, to: endLast, label: `গত মাস (${firstLast.slice(0, 7)})` };
    }
    if (preset === 'custom') {
      const f = customFrom && customTo && customFrom > customTo ? customTo : customFrom;
      const t = customFrom && customTo && customFrom > customTo ? customFrom : customTo;
      return { from: f, to: t, label: `${f || 'শুরু'} → ${t || 'শেষ'}` };
    }
    return { from: '', to: '', label: 'সব সময়' };
  }, [preset, todayKey, customFrom, customTo]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (!dateRange.from && !dateRange.to) return true;
      const d = toDhakaDateKey(o.createdAt);
      if (!d) return false;
      if (dateRange.from && d < dateRange.from) return false;
      if (dateRange.to && d > dateRange.to) return false;
      return true;
    });
  }, [orders, dateRange]);

  const kpis = useMemo(() => {
    const active = filteredOrders.filter((o) => o.status !== 'cancelled');
    const delivered = filteredOrders.filter((o) => o.status === 'delivered');
    const undelivered = filteredOrders.filter(
      (o) => o.status === 'pending' || o.status === 'confirmed' || o.status === 'shipped'
    );
    const cancelled = filteredOrders.filter((o) => o.status === 'cancelled');
    const totalSales = active.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
    const deliveredRevenue = delivered.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
    const undeliveredValue = undelivered.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
    const avgOrder = active.length > 0 ? Math.round(totalSales / active.length) : 0;
    return {
      totalOrders: filteredOrders.length,
      totalSales,
      deliveredCount: delivered.length,
      deliveredRevenue,
      undeliveredCount: undelivered.length,
      undeliveredValue,
      cancelledCount: cancelled.length,
      avgOrder,
    };
  }, [filteredOrders]);

  const geoSnapshot = useMemo(
    () =>
      analyzeOrderGeography({
        orders: filteredOrders,
        products,
        financeConfig,
        channelFilter: 'all',
      }),
    [filteredOrders, products, financeConfig]
  );

  const dailyRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        total: number;
        delivered: number;
        undelivered: number;
        cancelled: number;
        sales: number;
        deliveredSales: number;
      }
    >();
    for (const o of filteredOrders) {
      const key = toDhakaDateKey(o.createdAt) || 'অজানা';
      const cur = map.get(key) || {
        key,
        total: 0,
        delivered: 0,
        undelivered: 0,
        cancelled: 0,
        sales: 0,
        deliveredSales: 0,
      };
      cur.total += 1;
      const amt = Number(o.totalAmount) || 0;
      if (o.status === 'cancelled') {
        cur.cancelled += 1;
      } else {
        cur.sales += amt;
        if (o.status === 'delivered') {
          cur.delivered += 1;
          cur.deliveredSales += amt;
        } else {
          cur.undelivered += 1;
        }
      }
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [filteredOrders]);

  const monthlyRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        total: number;
        delivered: number;
        undelivered: number;
        cancelled: number;
        sales: number;
        deliveredSales: number;
      }
    >();
    for (const o of orders) {
      const key = (toDhakaDateKey(o.createdAt) || '').slice(0, 7) || 'অজানা';
      const cur = map.get(key) || {
        key,
        total: 0,
        delivered: 0,
        undelivered: 0,
        cancelled: 0,
        sales: 0,
        deliveredSales: 0,
      };
      cur.total += 1;
      const amt = Number(o.totalAmount) || 0;
      if (o.status === 'cancelled') {
        cur.cancelled += 1;
      } else {
        cur.sales += amt;
        if (o.status === 'delivered') {
          cur.delivered += 1;
          cur.deliveredSales += amt;
        } else {
          cur.undelivered += 1;
        }
      }
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [orders]);

  const productRows = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        totalQty: number;
        deliveredQty: number;
        undeliveredQty: number;
        revenue: number;
        orderCount: number;
      }
    >();
    for (const o of filteredOrders) {
      if (o.status === 'cancelled') continue;
      const items = getEffectiveOrderItems(o);
      for (const it of items) {
        const name = (it.productName || 'পণ্য').trim();
        const key = name.toLowerCase();
        const cur = map.get(key) || {
          name,
          totalQty: 0,
          deliveredQty: 0,
          undeliveredQty: 0,
          revenue: 0,
          orderCount: 0,
        };
        const qty = Number(it.quantity) || 0;
        const rev = qty * (Number(it.unitPrice) || 0);
        cur.totalQty += qty;
        cur.revenue += rev;
        cur.orderCount += 1;
        if (o.status === 'delivered') {
          cur.deliveredQty += qty;
        } else {
          cur.undeliveredQty += qty;
        }
        map.set(key, cur);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.undeliveredQty - a.undeliveredQty || b.revenue - a.revenue
    );
  }, [filteredOrders]);

  // Live Action Queues (always across ALL active orders/escalations/customers regardless of date filter)
  const allUndeliveredOrders = useMemo(() => {
    return orders
      .filter((o) => o.status === 'pending' || o.status === 'confirmed' || o.status === 'shipped')
      .sort((a, b) => {
        if (a.cancelRequested && !b.cancelRequested) return -1;
        if (!a.cancelRequested && b.cancelRequested) return 1;
        return a.createdAt.localeCompare(b.createdAt);
      });
  }, [orders]);

  const urgentOrders = useMemo(
    () => allUndeliveredOrders.filter((o) => o.cancelRequested || o.status === 'pending'),
    [allUndeliveredOrders]
  );

  const openEscalations = useMemo(
    () => escalations.filter((e) => e.status === 'open'),
    [escalations]
  );

  const dueFollowUps = useMemo(() => {
    return customers
      .filter((c) => c.followUpDate && c.followUpDate <= todayKey)
      .sort((a, b) => (a.followUpDate || '').localeCompare(b.followUpDate || ''));
  }, [customers, todayKey]);

  function handleExportCsv() {
    const header = [
      'অর্ডার কোড',
      'তারিখ',
      'স্ট্যাটাস',
      'কাস্টমার',
      'ফোন',
      'ঠিকানা',
      'পণ্যসমূহ',
      'ডেলিভারি চার্জ',
      'মোট বিল (৳)',
      'কুরিয়ার',
      'ট্র্যাকিং কোড',
    ]
      .map(csvCell)
      .join(',');

    const rows = filteredOrders.map((o) => {
      const itemsText = getEffectiveOrderItems(o)
        .map((it) => `${it.productName} x${it.quantity}`)
        .join(' | ');
      return [
        o.orderCode,
        toDhakaDateKey(o.createdAt),
        ORDER_STATUS_LABELS[o.status] || o.status,
        o.customerName,
        o.phone,
        o.address,
        itemsText,
        o.deliveryCharge,
        o.totalAmount,
        o.courierName || '',
        o.trackingCode || '',
      ]
        .map(csvCell)
        .join(',');
    });

    const csv = '\uFEFF' + [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sales-report-${preset}-${todayKey}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Header & Date Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-semibold text-slate-900">
              বিক্রয় রিপোর্ট ও ফলোআপ বিশ্লেষণ
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              সক্রিয় সময়সীমা: <span className="font-medium text-slate-700">{dateRange.label}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredOrders.length === 0}
            className="h-9 px-3.5 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            CSV ডাউনলোড ({filteredOrders.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setPreset(opt.key)}
              className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                preset === opt.key
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              <span>থেকে:</span>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="h-9 px-2.5 border border-slate-200 rounded-lg text-xs bg-white text-slate-800"
              />
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600">
              <span>পর্যন্ত:</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-9 px-2.5 border border-slate-200 rounded-lg text-xs bg-white text-slate-800"
              />
            </label>
          </div>
        )}
      </section>

      {/* KPI Cards */}
      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <Package className="h-3.5 w-3.5 text-slate-400" /> মোট অর্ডার
          </p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">{kpis.totalOrders}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <TrendingUp className="h-3.5 w-3.5 text-teal-600" /> মোট বিক্রি
          </p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            ৳{kpis.totalSales.toLocaleString('en-US')}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> ডেলিভার্ড আয়
          </p>
          <p className="mt-1.5 text-xl font-bold text-emerald-700 tabular-nums">
            ৳{kpis.deliveredRevenue.toLocaleString('en-US')}
          </p>
          <p className="text-[10px] text-slate-400 tabular-nums">{kpis.deliveredCount}টি অর্ডার</p>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <p className="text-[11px] text-amber-800 flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-amber-600" /> ডেলিভারি বাকি
          </p>
          <p className="mt-1.5 text-xl font-bold text-amber-700 tabular-nums">
            {kpis.undeliveredCount}টি
          </p>
          <p className="text-[10px] text-amber-700/80 tabular-nums">
            ৳{kpis.undeliveredValue.toLocaleString('en-US')}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <XCircle className="h-3.5 w-3.5 text-rose-500" /> বাতিল
          </p>
          <p className="mt-1.5 text-xl font-bold text-rose-700 tabular-nums">
            {kpis.cancelledCount}টি
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] text-slate-500">গড় অর্ডার মূল্য</p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            ৳{kpis.avgOrder.toLocaleString('en-US')}
          </p>
        </div>
      </section>

      {/* Quick Audience Targeting Snapshot Strip */}
      {geoSnapshot.activeOrders > 0 && reportTab !== 'audience' && (
        <section className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span className="font-semibold text-slate-900">অডিয়েন্স ও এলাকা:</span>
            <span>
              শীর্ষ জেলা{' '}
              <strong className="text-slate-900 tabular-nums">
                {geoSnapshot.topDistrict
                  ? `${geoSnapshot.topDistrict.districtBn} (${geoSnapshot.topDistrict.sharePct}%)`
                  : '—'}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>
              শীর্ষ থানা{' '}
              <strong className="text-slate-900 tabular-nums">
                {geoSnapshot.topThana
                  ? `${geoSnapshot.topThana.thanaBn} (${geoSnapshot.topThana.sharePct}%)`
                  : '—'}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>
              পাইকার শীর্ষ{' '}
              <strong className="text-amber-800 tabular-nums">
                {geoSnapshot.topWholesaleDistrict
                  ? `${geoSnapshot.topWholesaleDistrict.districtBn} (${geoSnapshot.topWholesaleDistrict.wholesaleOrders}টি)`
                  : '—'}
              </strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setReportTab('audience')}
            className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap cursor-pointer"
          >
            বিস্তারিত রেশিও দেখুন →
          </button>
        </section>
      )}

      {/* Breakdown Reports Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-lg gap-0.5">
            <button
              type="button"
              onClick={() => setReportTab('daily')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                reportTab === 'daily' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              দিনভিত্তিক ({dailyRows.length})
            </button>
            <button
              type="button"
              onClick={() => setReportTab('monthly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                reportTab === 'monthly' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              মাসভিত্তিক ({monthlyRows.length})
            </button>
            <button
              type="button"
              onClick={() => setReportTab('products')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                reportTab === 'products' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              পণ্যভিত্তিক ({productRows.length})
            </button>
            <button
              type="button"
              onClick={() => setReportTab('audience')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                reportTab === 'audience' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              জেলা ও অডিয়েন্স ({geoSnapshot.uniqueDistricts})
            </button>
          </div>
        </div>

        <div className={reportTab === 'audience' ? 'p-4 sm:p-5 bg-slate-50/50' : 'overflow-x-auto'}>
          {reportTab === 'audience' ? (
            <GeoAudiencePanel
              orders={filteredOrders}
              products={products}
              financeConfig={financeConfig}
              dateLabel={dateRange.label}
            />
          ) : reportTab === 'products' ? (
            productRows.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                নির্বাচিত সময়সীমায় কোনো পণ্য বিক্রির তথ্য নেই।
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">পণ্যের নাম</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">মোট পরিমাণ</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">ডেলিভার্ড</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">এখনো ডেলিভারি বাকি</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">মোট বিক্রি</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {productRows.map((row) => (
                    <tr key={row.name} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-medium text-slate-900">{row.name}</td>
                      <td className="py-3 px-4 text-right text-slate-700">{row.totalQty}</td>
                      <td className="py-3 px-4 text-right text-emerald-700">{row.deliveredQty}</td>
                      <td className="py-3 px-4 text-right">
                        <span
                          className={
                            row.undeliveredQty > 0
                              ? 'font-semibold text-amber-700'
                              : 'text-slate-400'
                          }
                        >
                          {row.undeliveredQty}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-900">
                        ৳{Math.round(row.revenue).toLocaleString('en-US')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : (
            (() => {
              const rows = reportTab === 'daily' ? dailyRows : monthlyRows;
              if (rows.length === 0) {
                return (
                  <div className="p-10 text-center text-xs text-slate-500">
                    কোনো অর্ডারের তথ্য পাওয়া যায়নি।
                  </div>
                );
              }
              return (
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">{reportTab === 'daily' ? 'তারিখ' : 'মাস'}</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">অর্ডার</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">ডেলিভার্ড</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">বাকি</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">বাতিল</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">ডেলিভার্ড আয়</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">মোট বিক্রি</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {rows.map((r) => (
                      <tr key={r.key} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-medium text-slate-900">{r.key}</td>
                        <td className="py-3 px-4 text-right text-slate-700">{r.total}</td>
                        <td className="py-3 px-4 text-right text-emerald-700">{r.delivered}</td>
                        <td className="py-3 px-4 text-right text-amber-700 font-medium">
                          {r.undelivered}
                        </td>
                        <td className="py-3 px-4 text-right text-rose-600">{r.cancelled}</td>
                        <td className="py-3 px-4 text-right text-emerald-700 font-medium">
                          ৳{r.deliveredSales.toLocaleString('en-US')}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-slate-900">
                          ৳{r.sales.toLocaleString('en-US')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            })()
          )}
        </div>
      </section>

      {/* Action Queue: Undelivered Orders & Who Needs a Call */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              এখনো ডেলিভারি হয়নি ও যাদের সাথে কথা বলতে হবে
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              সকল চলমান অর্ডার, ক্যানসেল অনুরোধ, ওপেন দামাদামি এবং আজ/ওভারডিউ CRM ফলোআপ তালিকা।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setQueueFilter('all')}
              className={`h-8 px-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                queueFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              সব ({allUndeliveredOrders.length + openEscalations.length + dueFollowUps.length})
            </button>
            <button
              type="button"
              onClick={() => setQueueFilter('urgent')}
              className={`h-8 px-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                queueFilter === 'urgent' ? 'bg-rose-700 text-white' : 'bg-rose-50 text-rose-800'
              }`}
            >
              জরুরি কল ({urgentOrders.length + openEscalations.length})
            </button>
            <button
              type="button"
              onClick={() => setQueueFilter('undelivered')}
              className={`h-8 px-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                queueFilter === 'undelivered'
                  ? 'bg-amber-700 text-white'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              ডেলিভারি বাকি ({allUndeliveredOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setQueueFilter('followup')}
              className={`h-8 px-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                queueFilter === 'followup' ? 'bg-teal-700 text-white' : 'bg-teal-50 text-teal-800'
              }`}
            >
              CRM ফলোআপ ({dueFollowUps.length})
            </button>
          </div>
        </div>

        {/* Due CRM Follow-ups */}
        {(queueFilter === 'all' || queueFilter === 'followup') && dueFollowUps.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-teal-900 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" />
                CRM ফলোআপ বাকি ({dueFollowUps.length} জন)
              </p>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('crm')}
                  className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
                >
                  CRM-এ দেখুন →
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100 border border-teal-100 rounded-lg bg-teal-50/30">
              {dueFollowUps.map((cust) => {
                const isOverdue = Boolean(cust.followUpDate && cust.followUpDate < todayKey);
                const telUrl = buildTelUrl(cust.phone);
                const waPhone = normalizeBdPhone(cust.phone);
                return (
                  <div
                    key={cust.key}
                    className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">
                        {cust.displayName}
                        {cust.phone ? ` · ${cust.phone}` : ''}
                        <span
                          className={`ml-2 px-1.5 py-0.5 text-[10px] rounded border ${
                            isOverdue
                              ? 'bg-rose-50 text-rose-800 border-rose-200'
                              : 'bg-teal-50 text-teal-800 border-teal-200'
                          }`}
                        >
                          {isOverdue ? `ওভারডিউ (${cust.followUpDate})` : 'আজ ফলোআপ'}
                        </span>
                      </p>
                      {cust.followUpNote && (
                        <p className="text-slate-600 mt-0.5">{cust.followUpNote}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {telUrl && (
                        <a
                          href={telUrl}
                          className="h-7 px-2 rounded-md bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 inline-flex items-center gap-1 text-[11px] font-medium"
                        >
                          <Phone className="h-3 w-3" /> কল
                        </a>
                      )}
                      {waPhone && (
                        <a
                          href={`https://wa.me/${waPhone}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-7 px-2 rounded-md bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 inline-flex items-center gap-1 text-[11px] font-medium"
                        >
                          <MessageCircle className="h-3 w-3" /> WhatsApp
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Open Escalations */}
        {(queueFilter === 'all' || queueFilter === 'urgent') && openEscalations.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-rose-900">
                কথা বলতে হবে — ওপেন দামাদামি / ক্যানসেল অনুরোধ ({openEscalations.length})
              </p>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('escalations')}
                  className="text-[11px] font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  তালিকা দেখুন →
                </button>
              )}
            </div>
            <div className="divide-y divide-rose-100 border border-rose-200 rounded-lg bg-rose-50/40">
              {openEscalations.map((esc) => {
                const telUrl = buildTelUrl(esc.phone);
                const waUrl = buildWhatsAppEscalationUrl(esc, shopName);
                return (
                  <div
                    key={esc.id}
                    className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">
                        {esc.senderName}
                        {esc.phone ? ` · ${esc.phone}` : ''}
                      </p>
                      <p className="text-slate-600 mt-0.5 line-clamp-1">{esc.customerMessage}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {telUrl && (
                        <a
                          href={telUrl}
                          className="h-7 px-2 rounded-md bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 inline-flex items-center gap-1 text-[11px] font-medium"
                        >
                          <Phone className="h-3 w-3" /> কল
                        </a>
                      )}
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-7 px-2 rounded-md bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 inline-flex items-center gap-1 text-[11px] font-medium"
                        >
                          <MessageCircle className="h-3 w-3" /> WhatsApp
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Undelivered Orders */}
        {(queueFilter === 'all' || queueFilter === 'undelivered' || queueFilter === 'urgent') && (
          (() => {
            const list = queueFilter === 'urgent' ? urgentOrders : allUndeliveredOrders;
            if (list.length === 0) {
              return (
                <div className="py-6 text-center text-xs text-slate-500">
                  এই মুহূর্তে কোনো ডেলিভারি বাকি অর্ডার নেই।
                </div>
              );
            }
            return (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-800">
                    এখনো ডেলিভারি হয়নি এমন অর্ডার ({list.length}টি)
                  </p>
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab('orders')}
                      className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
                    >
                      অর্ডার প্যানেলে যান →
                    </button>
                  )}
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {list.map((order) => {
                    const ageDays = daysBetween(toDhakaDateKey(order.createdAt) || todayKey, todayKey);
                    const telUrl = buildTelUrl(order.phone);
                    const waUrl = buildWhatsAppOrderUrl(order, shopName, products);
                    return (
                      <div
                        key={order.id}
                        className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-slate-900 tabular-nums">
                              {order.orderCode}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-medium border rounded ${STATUS_BADGE[order.status]}`}
                            >
                              {ORDER_STATUS_LABELS[order.status]}
                            </span>
                            {order.cancelRequested && (
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold border border-rose-300 bg-rose-100 text-rose-900 rounded">
                                ক্যানসেল অনুরোধ
                              </span>
                            )}
                            {ageDays >= 2 && (
                              <span className="px-1.5 py-0.5 text-[10px] font-medium bg-amber-100 text-amber-900 rounded tabular-nums">
                                {ageDays} দিন অপেক্ষমাণ
                              </span>
                            )}
                          </div>
                          <p className="text-slate-800 font-medium">
                            {order.customerName}
                            {order.phone ? ` · ${order.phone}` : ''}
                            {' · '}
                            <span className="font-bold tabular-nums">৳{order.totalAmount}</span>
                          </p>
                          <p className="text-slate-500 truncate">
                            {getEffectiveOrderItems(order)
                              .map((it) => `${it.productName} ×${it.quantity}`)
                              .join(', ')}
                            {order.trackingCode ? ` · CN: ${order.trackingCode}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {telUrl && (
                            <a
                              href={telUrl}
                              className="h-7 px-2.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-800 inline-flex items-center gap-1 text-[11px] font-medium"
                            >
                              <Phone className="h-3 w-3" /> কল
                            </a>
                          )}
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-7 px-2.5 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 inline-flex items-center gap-1 text-[11px] font-medium"
                            >
                              <MessageCircle className="h-3 w-3" /> WhatsApp
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()
        )}
      </section>
    </div>
  );
}
