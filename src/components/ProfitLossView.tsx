import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  History,
  Megaphone,
  Package,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
  TrendingDown,
  TrendingUp,
  Truck,
} from 'lucide-react';
import type {
  InventoryConfig,
  Order,
  PointCourierCalcMode,
  Product,
  ProfitLossConfig,
  StoreSettings,
  WholesaleConfig,
} from '../types';
import { apiFetch } from '../utils/api';
import { formatOrderItemQty } from '../utils/contact';
import { DEFAULT_DATE_FILTER, type DateFilterState } from '../utils/dateFilter';
import { DateFilterBar } from './DateFilterBar';
import {
  DEFAULT_PROFIT_LOSS_COURIER_RULES,
  computePointCategoryRate,
  computePointRatePreview,
  computeProfitLossReport,
  computeSteadfastHomeRate,
  getDhakaDateKey,
  getUniversalCostAtDate,
  getUniversalCostHistory,
  normalizeProfitLossConfig,
  recordUniversalCostUpdate,
  removeUniversalCostHistoryEntry,
  type ProfitTier,
} from '../utils/profitLoss';

interface ProfitLossViewProps {
  orders: Order[];
  products: Product[];
  wholesaleConfig: WholesaleConfig;
  inventoryConfig: InventoryConfig;
  settings: StoreSettings;
  financeConfig: ProfitLossConfig;
  onFinanceSaved: (
    next: ProfitLossConfig,
    auditEntry?: import('../types').AuditLogEntry
  ) => Promise<{ ok: boolean; error?: string } | boolean | void> | void;
}

type PlSubTab = 'daily' | 'products' | 'orders' | 'settings';

const TIER_META: Record<ProfitTier, { label: string; className: string }> = {
  high: {
    label: 'খুব ভালো লাভ',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  good: {
    label: 'মোটামুটি ভালো লাভ',
    className: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  low: {
    label: 'কম লাভ',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  loss: {
    label: 'লস',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  unset: {
    label: 'খরচ সেট নেই',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

function fmtTk(amount: number): string {
  const n = Math.round(Number(amount) || 0);
  const abs = Math.abs(n).toLocaleString('en-US');
  return n < 0 ? `-৳${abs}` : `৳${abs}`;
}

export function ProfitLossView({
  orders,
  products,
  wholesaleConfig,
  inventoryConfig,
  settings,
  financeConfig,
  onFinanceSaved,
}: ProfitLossViewProps) {
  const todayKey = useMemo(() => getDhakaDateKey(new Date()), []);
  const [draft, setDraft] = useState<ProfitLossConfig>(() =>
    normalizeProfitLossConfig(financeConfig)
  );
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [dateFilter, setDateFilter] = useState<DateFilterState>({
    ...DEFAULT_DATE_FILTER,
    preset: 'this_month',
  });
  const [subTab, setSubTab] = useState<PlSubTab>('daily');
  const [channelFilter, setChannelFilter] = useState<'all' | 'retail' | 'wholesale'>('all');
  const [showAllCatalogProducts, setShowAllCatalogProducts] = useState(false);
  const [costEffectiveDate, setCostEffectiveDate] = useState(todayKey);
  const [costDraftInputs, setCostDraftInputs] = useState<Record<string, string>>({});
  const [expandedHistoryKey, setExpandedHistoryKey] = useState<string | null>(null);

  // Quick daily entry editor state
  const [entryDate, setEntryDate] = useState(todayKey);
  const currentEntry = draft.dailyEntries[entryDate];

  useEffect(() => {
    if (!dirty) {
      setDraft(normalizeProfitLossConfig(financeConfig));
    }
  }, [financeConfig, dirty]);

  const report = useMemo(
    () =>
      computeProfitLossReport({
        orders,
        products,
        wholesaleConfig,
        inventoryConfig,
        config: draft,
        dateFilter,
        scope: 'booked',
      }),
    [orders, products, wholesaleConfig, inventoryConfig, draft, dateFilter]
  );

  const filteredProducts = useMemo(() => {
    if (channelFilter === 'all') return report.productRows;
    return report.productRows.filter(
      (p) => p.channel === channelFilter || p.channel === 'mixed'
    );
  }, [report.productRows, channelFilter]);

  const { totals } = report;
  const isProfitable = totals.netProfit >= 0;

  async function saveConfig(nextDraft: ProfitLossConfig, message?: string) {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const payload = normalizeProfitLossConfig({
        ...nextDraft,
        updatedAt: new Date().toISOString(),
      });
      const res = await apiFetch('/api/finance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'হিসাব সেভ করা যায়নি।');
      const saved = normalizeProfitLossConfig(data.financeConfig || payload);
      setDraft(saved);
      setDirty(false);
      const cloudRes = await onFinanceSaved(saved, data.auditEntry);
      const cloudFailed =
        cloudRes === false || (typeof cloudRes === 'object' && cloudRes !== null && cloudRes.ok === false);
      if (cloudFailed) {
        const reason =
          typeof cloudRes === 'object' && cloudRes !== null && cloudRes.error
            ? ` (${cloudRes.error})`
            : '';
        setErrorMsg(`লাভ-ক্ষতির হিসাব সেভ করতে সমস্যা হয়েছে${reason}`);
      } else {
        setStatusMsg(message || 'লাভ-ক্ষতির সব হিসাব সরাসরি লাইভ সার্ভারে স্থায়ীভাবে সেভ হয়েছে।');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  }

  function patchDailyEntry(
    date: string,
    patch: Partial<{ fbAdCost: number; extraCost: number; extraNote: string; courierAdjustment?: number }>
  ) {
    setDraft((prev) => {
      const existing = prev.dailyEntries[date] || { date, fbAdCost: 0, extraCost: 0 };
      const next = { ...existing, ...patch, date };
      return {
        ...prev,
        dailyEntries: { ...prev.dailyEntries, [date]: next },
      };
    });
    setDirty(true);
    setStatusMsg(null);
  }

  function patchOrderOverride(
    orderId: string,
    patch: Partial<{
      actualTotal?: number;
      courierCost?: number;
      returnCharge?: number;
      extraCost?: number;
      advanceAmount?: number;
      advanceRefunded?: boolean;
      deliveryMode?: 'home' | 'point';
      channel?: 'retail' | 'wholesale';
    }>
  ) {
    setDraft((prev) => {
      const existing = prev.orderOverrides[orderId] || { orderId };
      const merged = { ...existing, ...patch, orderId };
      const nextMap = { ...prev.orderOverrides };
      if (
        merged.actualTotal === undefined &&
        merged.courierCost === undefined &&
        merged.returnCharge === undefined &&
        merged.extraCost === undefined &&
        merged.advanceAmount === undefined &&
        merged.advanceRefunded === undefined &&
        !merged.deliveryMode &&
        !merged.channel
      ) {
        delete nextMap[orderId];
      } else {
        nextMap[orderId] = merged;
      }
      return { ...prev, orderOverrides: nextMap };
    });
    setDirty(true);
    setStatusMsg(null);
  }

  function fixLegacyZeroBillAsPrepaid(targetOrderIds?: string[]) {
    const suspects = report.orderRows.filter(
      (r) => r.isZeroCodSuspect && (!targetOrderIds || targetOrderIds.includes(r.order.id))
    );
    if (suspects.length === 0) return;
    setDraft((prev) => {
      const nextMap = { ...prev.orderOverrides };
      for (const r of suspects) {
        const inferredTotal = Math.max(
          0,
          Math.round(r.listSubtotal + Math.max(0, Number(r.order.deliveryCharge) || 0) - Math.max(0, Number(r.order.discount) || 0))
        );
        if (inferredTotal <= 0) continue;
        const existing = nextMap[r.order.id] || { orderId: r.order.id };
        nextMap[r.order.id] = {
          ...existing,
          orderId: r.order.id,
          actualTotal: inferredTotal,
          advanceAmount: inferredTotal,
        };
      }
      return { ...prev, orderOverrides: nextMap };
    });
    setDirty(true);
    setStatusMsg(
      `${suspects.length}টি অর্ডারকে ফুল প্রিপেইড (আসল বিল + অগ্রিম জমা, COD ৳0) হিসেবে ঠিক করা হয়েছে — “সব সেভ করুন” চাপুন।`
    );
  }

  function resetOrderOverride(orderId: string) {
    setDraft((prev) => {
      if (!prev.orderOverrides[orderId]) return prev;
      const nextMap = { ...prev.orderOverrides };
      delete nextMap[orderId];
      return { ...prev, orderOverrides: nextMap };
    });
    setDirty(true);
  }

  async function commitUniversalCost(
    costKey: string,
    rawVal: string,
    baselineCost: number,
    productName: string
  ) {
    const trimmed = rawVal.trim();
    const num = trimmed === '' ? 0 : Math.round(Math.max(0, Number(trimmed) || 0) * 100) / 100;
    if (trimmed !== '' && (!Number.isFinite(num) || num <= 0)) return;
    const nextDraft = recordUniversalCostUpdate(draft, {
      costKey,
      unitCost: num,
      effectiveDate: costEffectiveDate || todayKey,
      baselineCost,
    });
    setCostDraftInputs((prev) => {
      const next = { ...prev };
      delete next[costKey];
      return next;
    });
    setDraft(nextDraft);
    await saveConfig(
      nextDraft,
      num > 0
        ? `${productName}-এর কেনা খরচ ৳${num} (${costEffectiveDate || todayKey} থেকে কার্যকর) লাইভ সেভ হয়েছে — আগের অর্ডারের হিসাব বদলায়নি।`
        : `${productName}-এর কেনা খরচ সরানো হয়েছে।`
    );
  }

  async function deleteHistoryEntry(costKey: string, effectiveDate: string, productName: string) {
    const nextDraft = removeUniversalCostHistoryEntry(draft, costKey, effectiveDate);
    setDraft(nextDraft);
    await saveConfig(nextDraft, `${productName}-এর ${effectiveDate} তারিখের রেট ইতিহাস থেকে মুছে ফেলা হয়েছে।`);
  }

  const [simGeneralKg, setSimGeneralKg] = useState(5);
  const [simMuriKg, setSimMuriKg] = useState(2);

  function applySteadfastAndPointPreset() {
    setDraft((prev) => ({
      ...prev,
      courierRules: {
        ...prev.courierRules,
        ...DEFAULT_PROFIT_LOSS_COURIER_RULES,
        packagingPerOrder: prev.courierRules.packagingPerOrder,
      },
    }));
    setDirty(true);
    setStatusMsg('Steadfast সর্বশেষ রেট ও পয়েন্ট (অন্য ৳5/কেজি, মুড়ি ৳8/কেজি) বসানো হয়েছে — সেভ করুন।');
  }

  function syncCourierFromStoreSettings() {
    setDraft((prev) => ({
      ...prev,
      courierRules: {
        ...prev.courierRules,
        homeInsideDhaka: Math.round(settings.deliveryInsideDhaka || 75),
        homeOutsideDhaka: Math.round(settings.deliveryOutsideDhaka || 135),
      },
    }));
    setDirty(true);
    setStatusMsg('হোম ডেলিভারি রেট স্টোর সেটিংস থেকে নেওয়া হয়েছে — সেভ করুন।');
  }

  const pointInsidePreview = computePointRatePreview('inside_dhaka', draft.courierRules, simGeneralKg, simMuriKg);
  const pointOutsidePreview = computePointRatePreview('outside_dhaka', draft.courierRules, simGeneralKg, simMuriKg);
  const pointCatPreview = computePointCategoryRate(simGeneralKg, simMuriKg, draft.courierRules);
  const sfInside1Kg = computeSteadfastHomeRate('inside_dhaka', draft.courierRules, 1);
  const sfSub1Kg = computeSteadfastHomeRate('sub_dhaka', draft.courierRules, 1);
  const sfOutside1Kg = computeSteadfastHomeRate('outside_dhaka', draft.courierRules, 1);
  const sfOutside2Kg = computeSteadfastHomeRate('outside_dhaka', draft.courierRules, 2);

  // Stacked breakdown bar proportions
  const barTotal = Math.max(
    1,
    totals.totalCogs +
      totals.totalCourierCost +
      totals.totalFbAdCost +
      totals.totalExtraCost +
      Math.max(0, totals.netProfit)
  );
  const barSegments = [
    { label: 'কেনা খরচ', val: totals.totalCogs, color: 'bg-slate-600' },
    { label: 'কুরিয়ার', val: totals.totalCourierCost, color: 'bg-sky-500' },
    { label: 'FB অ্যাড', val: totals.totalFbAdCost, color: 'bg-violet-500' },
    { label: 'এক্সট্রা', val: totals.totalExtraCost, color: 'bg-amber-500' },
    { label: 'নিট লাভ', val: Math.max(0, totals.netProfit), color: 'bg-emerald-500' },
  ];

  return (
    <div className="space-y-5">
      {/* Status / Error Banners */}
      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs sm:text-sm text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && (
        <div className="flex items-start gap-2.5 p-3.5 bg-teal-50 border border-teal-200 rounded-xl text-xs sm:text-sm text-teal-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* 1. Futuristic Obsidian Hero Header */}
      <section className="bg-gradient-to-br from-[#060a12] via-[#0e1626] to-teal-950 text-white rounded-2xl p-5 border border-teal-500/25 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-semibold flex items-center gap-2">
              {isProfitable ? (
                <TrendingUp className="h-5 w-5 text-emerald-400" />
              ) : (
                <TrendingDown className="h-5 w-5 text-rose-400" />
              )}
              লাভ-ক্ষতি (Profit & Loss)
            </h2>
            <p className="text-xs text-slate-300">
              সবসময় কুরিয়ার বুকিং, ডেলিভারি ও রিটার্ন অর্ডারের ওপর লাভ-ক্ষতি হিসাব — আনবুকড পেন্ডিং ও ক্যানসেল বাদ
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {dirty && (
              <span className="px-2.5 py-1 rounded-md bg-amber-400/20 text-amber-200 text-[11px] font-medium">
                সেভ বাকি
              </span>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveConfig(draft)}
              className="h-9 px-4 bg-teal-400 hover:bg-teal-300 disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              {saving ? 'সেভ হচ্ছে...' : 'সব সেভ করুন'}
            </button>
          </div>
        </div>

        {/* Courier Lifecycle Status Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-300 bg-white/[0.04] border border-white/[0.08] rounded-xl px-3.5 py-2 tabular-nums">
          <span>
            ডেলিভার্ড: <strong className="text-emerald-300">{totals.deliveredCount}</strong>
          </span>
          <span>
            কুরিয়ারে / পথে: <strong className="text-sky-300">{totals.inTransitCount}</strong>
          </span>
          <span>
            রিটার্ন / ক্যানসেল (বুকড):{' '}
            <strong className={totals.courierReturnedCount > 0 ? 'text-rose-300' : 'text-slate-200'}>
              {totals.courierReturnedCount}
            </strong>
            {totals.returnLoss > 0 && (
              <span className="text-rose-300 ml-1">(-{fmtTk(totals.returnLoss)})</span>
            )}
          </span>
          <span className="text-slate-400">
            পেন্ডিং / বুক হয়নি (বাদ): <strong className="text-slate-300">{totals.excludedPendingCount}</strong>
            {totals.excludedCancelledCount > 0 ? ` · আগের ক্যানসেল: ${totals.excludedCancelledCount}` : ''}
          </span>
        </div>

        {/* Big Focal Equation Row */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
          <div
            className={`col-span-2 lg:col-span-1 rounded-xl p-3.5 border ${
              isProfitable
                ? 'bg-emerald-500/15 border-emerald-400/35'
                : 'bg-rose-500/15 border-rose-400/35'
            }`}
          >
            <p className="text-[11px] text-slate-200">
              {isProfitable ? 'নিট লাভ' : 'নিট লস'}
            </p>
            <p
              className={`mt-1 text-2xl font-bold tabular-nums tracking-tight ${
                isProfitable ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {fmtTk(totals.netProfit)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-300 tabular-nums">
              মার্জিন: {totals.netMarginPct}%
              {totals.roas !== null ? ` · ROAS ${totals.roas}x` : ''}
            </p>
          </div>

          <div className="rounded-xl p-3.5 bg-white/[0.06] border border-white/[0.1]">
            <p className="text-[11px] text-slate-300">আসল মোট বিক্রি</p>
            <p className="mt-1 text-xl font-bold text-white tabular-nums">
              {fmtTk(totals.totalRevenue)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              {totals.totalDiscounts > 0
                ? `ডিসকাউন্ট -${fmtTk(totals.totalDiscounts)} বাদে · ${totals.totalOrders} অর্ডার`
                : `${totals.totalOrders} অর্ডার (${totals.retailOrders} রিটেল · ${totals.wholesaleOrders} হোলসেল)`}
            </p>
          </div>

          <div className="rounded-xl p-3.5 bg-white/[0.06] border border-white/[0.1]">
            <p className="text-[11px] text-slate-300">− পণ্যের কেনা খরচ</p>
            <p className="mt-1 text-xl font-bold text-slate-100 tabular-nums">
              {fmtTk(totals.totalCogs)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              পণ্যে লাভ: {fmtTk(totals.grossProfit)}
            </p>
          </div>

          <div className="rounded-xl p-3.5 bg-white/[0.06] border border-white/[0.1]">
            <p className="text-[11px] text-slate-300">− কুরিয়ার খরচ</p>
            <p className="mt-1 text-xl font-bold text-sky-300 tabular-nums">
              {fmtTk(totals.totalCourierCost)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              নেওয়া {fmtTk(totals.totalDeliveryCollected)} · গ্যাপ{' '}
              <span className={totals.totalNetCourierGap < 0 ? 'text-rose-300' : 'text-emerald-300'}>
                {totals.totalNetCourierGap > 0 ? '+' : ''}
                {fmtTk(totals.totalNetCourierGap)}
              </span>
            </p>
          </div>

          <div className="rounded-xl p-3.5 bg-white/[0.06] border border-white/[0.1]">
            <p className="text-[11px] text-slate-300">− FB অ্যাড ও এক্সট্রা</p>
            <p className="mt-1 text-xl font-bold text-violet-300 tabular-nums">
              {fmtTk(totals.totalFbAdCost + totals.totalExtraCost)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              অ্যাড {fmtTk(totals.totalFbAdCost)} · এক্সট্রা {fmtTk(totals.totalExtraCost)}
            </p>
          </div>
        </div>

        {/* Stacked Visual Breakdown Bar */}
        {(totals.totalRevenue > 0 || totals.totalExpenses > 0) && (
          <div className="space-y-2 pt-1">
            <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-white/10">
              {barSegments.map((seg) =>
                seg.val > 0 ? (
                  <div
                    key={seg.label}
                    className={`${seg.color} h-full transition-all duration-300`}
                    style={{ width: `${Math.max(1.5, (seg.val / barTotal) * 100)}%` }}
                    title={`${seg.label}: ${fmtTk(seg.val)}`}
                  />
                ) : null
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-300 tabular-nums">
              {barSegments.map((seg) => (
                <span key={seg.label} className="inline-flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${seg.color}`} />
                  {seg.label}: <strong className="text-white">{fmtTk(seg.val)}</strong>
                </span>
              ))}
              {totals.adCostPerOrder !== null && (
                <span className="ml-auto text-violet-200">
                  অ্যাড/অর্ডার: {fmtTk(totals.adCostPerOrder)}
                </span>
              )}
            </div>
          </div>
        )}
        {/* CA Cashflow & Settlement Reconciliation Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2 border-t border-white/10 text-[11px] tabular-nums">
          <div className="rounded-lg px-3 py-2 bg-white/[0.05] border border-white/[0.08]">
            <p className="text-slate-400">হাতে আসা লাভ (ডেলিভার্ড+রিটার্ন)</p>
            <p className={`mt-0.5 text-sm font-bold ${totals.realizedNetProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
              {fmtTk(totals.realizedNetProfit)}
            </p>
          </div>
          <div className="rounded-lg px-3 py-2 bg-white/[0.05] border border-white/[0.08]">
            <p className="text-slate-400">অগ্রিম / প্রিপেইড জমা</p>
            <p className="mt-0.5 text-sm font-bold text-emerald-300">
              {fmtTk(totals.totalAdvanceReceived)}
            </p>
            <p className="text-[10px] text-slate-400">
              {totals.fullPrepaidCount > 0 || totals.partialAdvanceCount > 0
                ? `${totals.fullPrepaidCount} ফুল · ${totals.partialAdvanceCount} আংশিক`
                : 'bKash/Nagad/Cash'}
            </p>
          </div>
          <div className="rounded-lg px-3 py-2 bg-white/[0.05] border border-white/[0.08]">
            <p className="text-slate-400">ডেলিভার্ড COD আদায়</p>
            <p className="mt-0.5 text-sm font-bold text-white">
              {fmtTk(totals.totalCodCollected)}
            </p>
          </div>
          <div className="rounded-lg px-3 py-2 bg-white/[0.05] border border-white/[0.08]">
            <p className="text-slate-400">কুরিয়ারে আটকে থাকা COD</p>
            <p className="mt-0.5 text-sm font-bold text-sky-300">
              {fmtTk(totals.totalCodInTransit)}
            </p>
            {totals.inTransitExpectedProfit !== 0 && (
              <p className="text-[10px] text-slate-400">
                প্রত্যাশিত লাভ: {fmtTk(totals.inTransitExpectedProfit)}
              </p>
            )}
          </div>
          <div className="rounded-lg px-3 py-2 bg-white/[0.05] border border-white/[0.08]">
            <p className="text-slate-400">COD চার্জ (শুধু COD-এ)</p>
            <p className="mt-0.5 text-sm font-bold text-amber-300">
              {fmtTk(totals.totalCodCharge)}
            </p>
            {totals.totalReturnCharge > 0 && (
              <p className="text-[10px] text-rose-300">
                রিটার্ন চার্জ: {fmtTk(totals.totalReturnCharge)}
              </p>
            )}
          </div>
          <div className="rounded-lg px-3 py-2 bg-white/[0.05] border border-white/[0.08]">
            <p className="text-slate-400">CA হিসাব মিল</p>
            <p className={`mt-0.5 text-sm font-bold ${totals.reconciliationGap === 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
              {totals.reconciliationGap === 0 ? '✓ ১০০% মিল (৳0)' : `গ্যাপ: ${fmtTk(totals.reconciliationGap)}`}
            </p>
            {totals.breakevenOrders !== null && (
              <p className="text-[10px] text-slate-400">
                ব্রেক-ইভেন: ~{totals.breakevenOrders} অর্ডার
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Legacy ৳0-bill prepaid detector banner */}
      {totals.zeroCodSuspectCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 p-3.5 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-950">
          <span className="inline-flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
            <span>
              <strong>{totals.zeroCodSuspectCount}টি অর্ডারে</strong> পণ্য আছে কিন্তু মোট বিল ৳০ দেখানো আছে (আগে কুরিয়ার COD ৳০ করার জন্য করা হয়ে থাকতে পারে)।
              এগুলো ঠিক না করলে আসল লাভ কমে দেখাবে!
            </span>
          </span>
          <button
            type="button"
            onClick={() => fixLegacyZeroBillAsPrepaid()}
            className="h-8 px-3 bg-sky-700 hover:bg-sky-800 text-white font-semibold rounded-lg cursor-pointer whitespace-nowrap"
          >
            সবগুলো ফুল প্রিপেইড ঠিক করুন
          </button>
        </div>
      )}

      {/* Missing cost gentle notice */}
      {totals.missingCostOrderCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            {totals.missingCostOrderCount}টি অর্ডারে কিছু পণ্যের কেনা খরচ সেট নেই — “প্রোডাক্ট অনুযায়ী লাভ” ট্যাবে ১ বার বসিয়ে দিলেই হিসাব ১০০% নির্ভুল হবে।
          </span>
          <button
            type="button"
            onClick={() => setSubTab('products')}
            className="font-semibold text-amber-900 underline cursor-pointer"
          >
            খরচ বসান →
          </button>
        </div>
      )}

      {/* 2. Date Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-3.5">
        <DateFilterBar
          value={dateFilter}
          onChange={setDateFilter}
          matchCount={totals.totalOrders}
          countSuffix="টি অর্ডার"
          compact
        />
      </section>

      {/* 3. Sub-Tab Switcher */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-200/70 rounded-xl w-fit">
        {(
          [
            { key: 'daily', label: 'সারাংশ ও দৈনিক খরচ', icon: BarChart3 },
            { key: 'products', label: 'প্রোডাক্ট অনুযায়ী লাভ', icon: Package },
            { key: 'orders', label: 'অর্ডার ও কুরিয়ার', icon: Truck },
            { key: 'settings', label: 'কুরিয়ার সেটিংস', icon: Settings2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSubTab(tab.key)}
              className={`h-9 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                active
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DAILY SUMMARY & QUICK FB AD / EXTRA EXPENSE ENTRY */}
      {subTab === 'daily' && (
        <div className="space-y-5">
          {/* Quick Daily Expense Entry Card */}
          <section className="bg-white border border-teal-200 rounded-xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-violet-600" />
                দৈনিক ফেসবুক অ্যাড, এক্সট্রা ও কুরিয়ার এন্ট্রি
              </h3>
              <button
                type="button"
                onClick={() => setEntryDate(todayKey)}
                className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
              >
                আজ ({todayKey})
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">তারিখ</label>
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-violet-700 mb-1">
                  ফেসবুক বিজ্ঞাপন খরচ (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={currentEntry?.fbAdCost ?? ''}
                  onChange={(e) =>
                    patchDailyEntry(entryDate, {
                      fbAdCost: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full h-9 px-2.5 text-xs font-bold tabular-nums bg-white border border-violet-200 rounded-lg focus:outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-amber-800 mb-1">
                  এক্সট্রা / অন্যান্য খরচ (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={currentEntry?.extraCost ?? ''}
                  onChange={(e) =>
                    patchDailyEntry(entryDate, {
                      extraCost: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full h-9 px-2.5 text-xs font-bold tabular-nums bg-white border border-amber-200 rounded-lg focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-sky-800 mb-1">
                  মোট কুরিয়ার বিল (ঐচ্ছিক ওভাররাইড)
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="অটো হিসাব"
                  value={currentEntry?.courierAdjustment ?? ''}
                  onChange={(e) =>
                    patchDailyEntry(entryDate, {
                      courierAdjustment:
                        e.target.value === ''
                          ? undefined
                          : Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full h-9 px-2.5 text-xs font-bold tabular-nums bg-white border border-sky-200 rounded-lg focus:outline-none focus:border-sky-500"
                />
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveConfig(draft, `${entryDate} তারিখের খরচ সেভ হয়েছে।`)}
                className="h-9 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                খরচ সেভ করুন
              </button>
            </div>

            <input
              type="text"
              placeholder="এক্সট্রা খরচের সংক্ষিপ্ত কারণ (ঐচ্ছিক — যেমন: পলিথিন/বস্তা/ভ্যান ভাড়া)"
              value={currentEntry?.extraNote ?? ''}
              onChange={(e) => patchDailyEntry(entryDate, { extraNote: e.target.value })}
              className="w-full h-8.5 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-600"
            />
          </section>

          {/* Daily Breakdown Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                প্রতিদিনের লাভ-ক্ষতির তালিকা ({report.dailyRows.length} দিন)
              </h3>
              <span className="text-[11px] text-slate-500">যেকোনো দিনে ক্লিক করে এডিট করুন</span>
            </div>

            {report.dailyRows.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                নির্বাচিত তারিখে কোনো অর্ডার বা খরচ এন্ট্রি নেই।
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-3">তারিখ</th>
                      <th className="py-2.5 px-3">অর্ডার</th>
                      <th className="py-2.5 px-3 text-right">বিক্রি</th>
                      <th className="py-2.5 px-3 text-right">কেনা খরচ</th>
                      <th className="py-2.5 px-3 text-right">কুরিয়ার</th>
                      <th className="py-2.5 px-3 text-right">FB অ্যাড</th>
                      <th className="py-2.5 px-3 text-right">এক্সট্রা</th>
                      <th className="py-2.5 px-3 text-right">নিট লাভ / লস</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {report.dailyRows.map((day) => (
                      <tr
                        key={day.date}
                        onClick={() => setEntryDate(day.date)}
                        className={`cursor-pointer transition-colors hover:bg-teal-50/40 ${
                          entryDate === day.date ? 'bg-teal-50/60' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                          {day.date}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {day.orderCount}টি
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium text-slate-900">
                          {fmtTk(day.revenue)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-600">
                          {fmtTk(day.cogs)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-sky-700">
                          {fmtTk(day.courierCost)}
                          {day.courierAdjusted && <span className="ml-0.5 text-[10px]">*</span>}
                        </td>
                        <td className="py-2.5 px-3 text-right text-violet-700">
                          {day.fbAdCost > 0 ? fmtTk(day.fbAdCost) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-amber-700">
                          {day.orderExtraCost + day.dailyExtraCost > 0
                            ? fmtTk(day.orderExtraCost + day.dailyExtraCost)
                            : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${
                            day.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {fmtTk(day.netProfit)}
                          <span className="ml-1 text-[10px] font-medium opacity-75">
                            ({day.marginPct}%)
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: PRODUCT PROFITABILITY & UNIVERSAL DATE-EFFECTIVE COST LEDGER */}
      {subTab === 'products' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                কোন প্রোডাক্টে কত লাভ ও সার্বজনীন কেনা খরচ
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                এখানে একবার কেনা/তৈরির খরচ আপডেট করলেই ক্যালকুলেটর, হোলসেল ও লাভ-ক্ষতিতে অটো যুক্ত হবে — যে তারিখ দেবেন শুধু সেদিন থেকেই প্রযোজ্য হবে, পুরোনো অর্ডার বদলাবে না।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2 h-8">
                <span>কার্যকর তারিখ:</span>
                <input
                  type="date"
                  value={costEffectiveDate}
                  onChange={(e) => setCostEffectiveDate(e.target.value || todayKey)}
                  className="bg-transparent text-xs font-semibold text-slate-900 focus:outline-none tabular-nums"
                />
              </label>
              <button
                type="button"
                onClick={() => setShowAllCatalogProducts((v) => !v)}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium cursor-pointer border transition-colors ${
                  showAllCatalogProducts
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {showAllCatalogProducts ? 'সব পণ্য (চালু)' : 'সব ক্যাটালগ পণ্য'}
              </button>
              <div className="flex items-center gap-1">
                {(
                  [
                    { k: 'all', label: 'সব' },
                    { k: 'retail', label: 'রিটেল' },
                    { k: 'wholesale', label: 'হোলসেল' },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.k}
                    type="button"
                    onClick={() => setChannelFilter(c.k)}
                    className={`h-8 px-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                      channelFilter === c.k
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {(() => {
            const soldKeys = new Set(filteredProducts.map((r) => r.costKey));
            const extraCatalogRows = showAllCatalogProducts
              ? products
                  .filter((prod) => !soldKeys.has(prod.id))
                  .map((prod) => {
                    const activeHit = getUniversalCostAtDate(draft, prod.id, prod.name, todayKey);
                    return {
                      costKey: prod.id,
                      productName: prod.name,
                      channel: 'retail' as const,
                      orderCount: 0,
                      qtySold: 0,
                      unit: 'pcs' as const,
                      avgSoldUnitPrice: prod.price || 0,
                      unitCost: activeHit?.unitCost ?? 0,
                      revenue: 0,
                      discountAllocated: 0,
                      profit: 0,
                      marginPct: 0,
                      hasCost: Boolean(activeHit && activeHit.unitCost > 0),
                      tier: (activeHit && activeHit.unitCost > 0 ? 'good' : 'unset') as ProfitTier,
                      isCatalogOnly: true,
                    };
                  })
              : [];
            const displayRows = [
              ...filteredProducts.map((r) => ({ ...r, isCatalogOnly: false })),
              ...extraCatalogRows,
            ];

            if (displayRows.length === 0) {
              return (
                <div className="p-10 text-center text-xs text-slate-500 space-y-2">
                  <p>নির্বাচিত তারিখে কোনো বিক্রি পাওয়া যায়নি।</p>
                  <button
                    type="button"
                    onClick={() => setShowAllCatalogProducts(true)}
                    className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer"
                  >
                    সব ক্যাটালগ পণ্যের কেনা দাম সেট করুন
                  </button>
                </div>
              );
            }

            return (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-3">পণ্য</th>
                      <th className="py-2.5 px-3">চ্যানেল</th>
                      <th className="py-2.5 px-3">পরিমাণ</th>
                      <th className="py-2.5 px-3 text-right">গড় আসল দর</th>
                      <th className="py-2.5 px-3">কেনা / তৈরির খরচ (৳)</th>
                      <th className="py-2.5 px-3 text-right">আসল বিক্রি</th>
                      <th className="py-2.5 px-3 text-right">লাভ / লস</th>
                      <th className="py-2.5 px-3">অবস্থা</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {displayRows.map((p) => {
                      const tier = TIER_META[p.tier];
                      const activeRateHit = getUniversalCostAtDate(
                        draft,
                        p.costKey,
                        p.productName,
                        todayKey
                      );
                      const historyList = getUniversalCostHistory(draft.costHistory, [p.costKey]);
                      const isExpanded = expandedHistoryKey === p.costKey;
                      const draftText = costDraftInputs[p.costKey];
                      const currentDisplayed =
                        draftText !== undefined
                          ? draftText
                          : activeRateHit?.unitCost
                            ? String(activeRateHit.unitCost)
                            : '';
                      const isDirtyRow =
                        draftText !== undefined &&
                        draftText.trim() !==
                          (activeRateHit?.unitCost ? String(activeRateHit.unitCost) : '');
                      const baselineForSave =
                        activeRateHit?.unitCost || p.unitCost || 0;

                      return (
                        <tr key={p.costKey} className="hover:bg-slate-50/70 align-top">
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-slate-900">{p.productName}</p>
                            <p className="text-[10px] text-slate-400">
                              {p.isCatalogOnly
                                ? 'ক্যাটালগ পণ্য (এই রেঞ্জে বিক্রি নেই)'
                                : `${p.orderCount}টি অর্ডার`}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-slate-100 text-slate-700">
                              {p.channel === 'mixed'
                                ? 'রিটেল + হোলসেল'
                                : p.channel === 'wholesale'
                                  ? 'হোলসেল'
                                  : 'রিটেল'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-700">
                            {p.isCatalogOnly ? '—' : formatOrderItemQty(p.qtySold, p.unit)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap text-slate-700">
                            {fmtTk(p.avgSoldUnitPrice)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                placeholder={p.unitCost > 0 ? String(p.unitCost) : 'খরচ বসান'}
                                value={currentDisplayed}
                                onChange={(e) =>
                                  setCostDraftInputs((prev) => ({
                                    ...prev,
                                    [p.costKey]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && isDirtyRow) {
                                    e.preventDefault();
                                    void commitUniversalCost(
                                      p.costKey,
                                      draftText ?? '',
                                      baselineForSave,
                                      p.productName
                                    );
                                  }
                                }}
                                className={`w-24 h-8 px-2 text-xs font-semibold bg-white border rounded-lg focus:outline-none focus:border-teal-600 ${
                                  isDirtyRow ? 'border-teal-500 ring-1 ring-teal-500/20' : 'border-slate-200'
                                }`}
                              />
                              {isDirtyRow && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() =>
                                    void commitUniversalCost(
                                      p.costKey,
                                      draftText ?? '',
                                      baselineForSave,
                                      p.productName
                                    )
                                  }
                                  title={`${costEffectiveDate} থেকে কার্যকর করুন`}
                                  className="h-8 px-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Check className="h-3 w-3" />
                                  আপডেট
                                </button>
                              )}
                              {historyList.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedHistoryKey(isExpanded ? null : p.costKey)
                                  }
                                  className="h-8 px-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-medium inline-flex items-center gap-0.5 cursor-pointer"
                                  title="দামের পরিবর্তনের ইতিহাস"
                                >
                                  <History className="h-3 w-3" />
                                  {historyList.length}
                                </button>
                              )}
                            </div>
                            {isExpanded && historyList.length > 0 && (
                              <div className="mt-1.5 p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1 min-w-[200px]">
                                <p className="text-[10px] font-semibold text-slate-600">
                                  দাম পরিবর্তনের ইতিহাস
                                </p>
                                {historyList.map((entry) => (
                                  <div
                                    key={entry.effectiveDate}
                                    className="flex items-center justify-between gap-2 text-[10px] text-slate-700"
                                  >
                                    <span>
                                      {entry.effectiveDate === '2020-01-01'
                                        ? 'পূর্বের রেট'
                                        : `${entry.effectiveDate} থেকে`}
                                    </span>
                                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                                      ৳{entry.unitCost}
                                      <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() =>
                                          void deleteHistoryEntry(
                                            p.costKey,
                                            entry.effectiveDate,
                                            p.productName
                                          )
                                        }
                                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                        title="এই তারিখ মুছুন"
                                      >
                                        <Trash2 className="h-2.5 w-2.5" />
                                      </button>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {p.isCatalogOnly ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <>
                                <p className="font-medium text-slate-900">{fmtTk(p.revenue)}</p>
                                {p.discountAllocated > 0 && (
                                  <p className="text-[10px] text-amber-700">
                                    ছাড় -{fmtTk(p.discountAllocated)}
                                  </p>
                                )}
                              </>
                            )}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${
                              p.isCatalogOnly || !p.hasCost
                                ? 'text-slate-400'
                                : p.profit >= 0
                                  ? 'text-emerald-700'
                                  : 'text-rose-600'
                            }`}
                          >
                            {p.isCatalogOnly || !p.hasCost ? (
                              '—'
                            ) : (
                              <>
                                {fmtTk(p.profit)}
                                <span className="ml-1 text-[10px] font-medium opacity-80">
                                  ({p.marginPct}%)
                                </span>
                              </>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 text-[10px] font-semibold border rounded-md ${tier.className}`}
                            >
                              {p.isCatalogOnly ? (p.hasCost ? 'রেট সেট আছে' : 'খরচ সেট নেই') : tier.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </section>
      )}

      {/* TAB 3: CA ORDER-LEVEL SETTLEMENT, ADVANCE, COD & RETURN LOSS */}
      {subTab === 'orders' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">
              কুরিয়ার-বুকড অর্ডার, অগ্রিম/COD ও রিটার্ন লস ({report.orderRows.length}টি)
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              ফুল প্রিপেইড অর্ডারে আসল মোট বিল ও অগ্রিম জমা রাখলে কুরিয়ার COD অটো ৳০ হবে এবং COD ফিও ৳০ থাকবে। রিটার্ন হলে অগ্রিম “রাখা হয়েছে” নাকি “ফেরত দেওয়া” ১ ক্লিকে ঠিক করুন।
            </p>
          </div>

          {report.orderRows.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              নির্বাচিত তারিখে কোনো কুরিয়ার-বুকড অর্ডার নেই।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-3">অর্ডার</th>
                    <th className="py-2.5 px-3">ধরন / মোড</th>
                    <th className="py-2.5 px-3 text-right">আসল বিল (৳)</th>
                    <th className="py-2.5 px-3 text-right">অগ্রিম জমা (৳)</th>
                    <th className="py-2.5 px-3 text-right">কুরিয়ার COD</th>
                    <th className="py-2.5 px-3 text-right">কেনা খরচ</th>
                    <th className="py-2.5 px-3">কুরিয়ার / রিটার্ন (৳)</th>
                    <th className="py-2.5 px-3">প্যাক / COD ফি</th>
                    <th className="py-2.5 px-3 text-right">নিট লাভ</th>
                    <th className="py-2.5 px-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {report.orderRows.map((row) => {
                    const ov = draft.orderOverrides[row.order.id];
                    const hasOv = Boolean(ov);
                    return (
                      <tr
                        key={row.order.id}
                        className={
                          row.isReturned
                            ? 'bg-rose-50/45 hover:bg-rose-50/70'
                            : row.isZeroCodSuspect
                              ? 'bg-sky-50/60 hover:bg-sky-50'
                              : 'hover:bg-slate-50/70'
                        }
                      >
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-slate-900">{row.order.orderCode}</p>
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                                row.lifecycle === 'courier_delivered'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : row.lifecycle === 'courier_returned'
                                    ? 'bg-rose-100 text-rose-800 border-rose-200'
                                    : 'bg-sky-50 text-sky-800 border-sky-200'
                              }`}
                            >
                              {row.lifecycle === 'courier_delivered'
                                ? 'ডেলিভার্ড'
                                : row.lifecycle === 'courier_returned'
                                  ? 'রিটার্ন'
                                  : 'পথে আছে'}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            {row.dateKey} · {row.order.customerName}
                          </p>
                          {row.isZeroCodSuspect && (
                            <button
                              type="button"
                              onClick={() => fixLegacyZeroBillAsPrepaid([row.order.id])}
                              className="mt-1 px-1.5 py-0.5 rounded bg-sky-700 hover:bg-sky-800 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              ফুল প্রিপেইড ঠিক করুন
                            </button>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1">
                            <select
                              value={row.channel}
                              onChange={(e) =>
                                patchOrderOverride(row.order.id, {
                                  channel: e.target.value as 'retail' | 'wholesale',
                                })
                              }
                              className="h-7 px-1 text-[10px] bg-white border border-slate-200 rounded"
                            >
                              <option value="retail">রিটেল</option>
                              <option value="wholesale">হোলসেল</option>
                            </select>
                            <select
                              value={row.deliveryMode}
                              onChange={(e) =>
                                patchOrderOverride(row.order.id, {
                                  deliveryMode: e.target.value as 'home' | 'point',
                                  courierCost: undefined,
                                })
                              }
                              className={`h-7 px-1 text-[10px] font-medium border rounded ${
                                row.deliveryMode === 'point'
                                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              <option value="home">হোম</option>
                              <option value="point">পয়েন্ট</option>
                            </select>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <input
                            type="number"
                            min="0"
                            value={ov?.actualTotal ?? row.invoiceTotal}
                            onChange={(e) =>
                              patchOrderOverride(row.order.id, {
                                actualTotal:
                                  e.target.value === ''
                                    ? undefined
                                    : Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className={`w-22 h-7.5 px-2 text-xs font-semibold text-right rounded-md border ${
                              row.revenueOverridden
                                ? 'bg-teal-50 border-teal-300 text-teal-900'
                                : 'bg-white border-slate-200 text-slate-900'
                            }`}
                          />
                          <p className="text-[10px] text-slate-400 mt-0.5 whitespace-nowrap">
                            পণ্য {fmtTk(row.listSubtotal)}
                            {row.discountAmount > 0 && (
                              <span className="text-amber-700">
                                {' '}
                                · ছাড় -{fmtTk(row.discountAmount)}
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <input
                            type="number"
                            min="0"
                            value={ov?.advanceAmount ?? row.advanceAmount}
                            onChange={(e) =>
                              patchOrderOverride(row.order.id, {
                                advanceAmount:
                                  e.target.value === ''
                                    ? undefined
                                    : Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className={`w-20 h-7.5 px-2 text-xs font-semibold text-right rounded-md border ${
                              row.advanceAmount > 0
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                : 'bg-white border-slate-200 text-slate-600'
                            }`}
                          />
                          {row.isReturned && row.advanceAmount > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                patchOrderOverride(row.order.id, {
                                  advanceRefunded: !row.advanceRefunded,
                                })
                              }
                              className={`mt-1 block ml-auto px-1.5 py-0.5 rounded text-[10px] font-semibold border cursor-pointer whitespace-nowrap ${
                                row.advanceRefunded
                                  ? 'bg-rose-100 border-rose-300 text-rose-800'
                                  : 'bg-emerald-100 border-emerald-300 text-emerald-900'
                              }`}
                            >
                              {row.advanceRefunded ? 'ফেরত দেওয়া' : 'রাখা হয়েছে'}
                            </button>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {row.isReturned ? (
                            <span className="text-slate-400">৳0</span>
                          ) : row.isFullPrepaid ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                              ৳0 · প্রিপেইড
                            </span>
                          ) : (
                            <span className="font-bold text-slate-900">{fmtTk(row.codAmount)}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-600 whitespace-nowrap">
                          {row.productCost > 0 ? fmtTk(row.productCost) : '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              value={ov?.courierCost ?? row.courierCost}
                              onChange={(e) =>
                                patchOrderOverride(row.order.id, {
                                  courierCost:
                                    e.target.value === ''
                                      ? undefined
                                      : Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className={`w-16 h-7.5 px-1.5 text-xs font-semibold rounded-md border ${
                                row.courierOverridden
                                  ? 'bg-sky-50 border-sky-300 text-sky-900'
                                  : 'bg-white border-slate-200 text-slate-800'
                              }`}
                              title="কুরিয়ার চার্জ"
                            />
                            {row.isReturned && (
                              <input
                                type="number"
                                min="0"
                                placeholder="রিটার্ন"
                                value={ov?.returnCharge ?? ''}
                                onChange={(e) =>
                                  patchOrderOverride(row.order.id, {
                                    returnCharge:
                                      e.target.value === ''
                                        ? undefined
                                        : Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-15 h-7.5 px-1.5 text-[11px] font-semibold rounded-md border bg-rose-50 border-rose-300 text-rose-900"
                                title="অতিরিক্ত রিটার্ন চার্জ (যদি কাটে)"
                              />
                            )}
                          </div>
                          <p className="text-[10px] text-slate-400 mt-0.5 whitespace-nowrap">
                            {row.courierOverridden ? 'ম্যানুয়াল এডিট' : row.courierFormula}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            min="0"
                            value={ov?.extraCost ?? draft.courierRules.packagingPerOrder}
                            onChange={(e) =>
                              patchOrderOverride(row.order.id, {
                                extraCost:
                                  e.target.value === ''
                                    ? undefined
                                    : Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-14 h-7.5 px-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-md"
                          />
                          <p className="text-[10px] text-slate-400 mt-0.5 whitespace-nowrap">
                            COD ফি: {fmtTk(row.codCharge)}
                          </p>
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${
                            row.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {fmtTk(row.netProfit)}
                        </td>
                        <td className="py-2.5 px-2 text-right">
                          {hasOv && (
                            <button
                              type="button"
                              onClick={() => resetOrderOverride(row.order.id)}
                              title="অটো হিসাবে ফিরুন"
                              className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: STEADFAST HOME & PER-KG POINT COURIER AUTO-CALCULATION SETTINGS */}
      {subTab === 'settings' && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Steadfast হোম ও পয়েন্ট ডেলিভারি অটো-ক্যালকুলেশন
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                হোম ডেলিভারিতে Steadfast-এর সর্বশেষ ওজনভিত্তিক চার্জ এবং পয়েন্ট ডেলিভারিতে মুড়ি (৳{draft.courierRules.pointMuriPerKgRate}/কেজি) ও অন্য পণ্য (৳{draft.courierRules.pointGeneralPerKgRate}/কেজি) অটো হিসাব হবে। সব রেট যেকোনো সময় পরিবর্তন করা যাবে।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={applySteadfastAndPointPreset}
                className="h-8 px-3 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold rounded-lg cursor-pointer"
              >
                Steadfast + পয়েন্ট (৫৳/৮৳) প্রিসেট
              </button>
              <button
                type="button"
                onClick={syncCourierFromStoreSettings}
                className="h-8 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium rounded-lg cursor-pointer"
              >
                স্টোর সেটিংস থেকে ১ কেজি নিন
              </button>
            </div>
          </div>

          {/* Section 1: Steadfast Home Delivery (Latest Bangladesh Standard Tariff) */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-900">
                হোম ডেলিভারি — Steadfast ওজন ও জোনভিত্তিক রেট
              </p>
              <span className="text-[11px] text-slate-500 tabular-nums">
                ঢাকা ১কেজি {fmtTk(sfInside1Kg.cost)} · সাব-ঢাকা {fmtTk(sfSub1Kg.cost)} · বাইরে ১কেজি {fmtTk(sfOutside1Kg.cost)} · ২কেজি {fmtTk(sfOutside2Kg.cost)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  ঢাকা ≤০.৫ কেজি (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  value={draft.courierRules.homeInsideHalfKg}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      courierRules: {
                        ...prev.courierRules,
                        homeInsideHalfKg: Math.max(0, Number(e.target.value) || 0),
                      },
                    }));
                    setDirty(true);
                  }}
                  className="w-full h-9 px-2.5 text-sm font-bold bg-white border border-slate-200 rounded-lg tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  ঢাকা ≤১ কেজি (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  value={draft.courierRules.homeInsideDhaka}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      courierRules: {
                        ...prev.courierRules,
                        homeInsideDhaka: Math.max(0, Number(e.target.value) || 0),
                      },
                    }));
                    setDirty(true);
                  }}
                  className="w-full h-9 px-2.5 text-sm font-bold bg-white border border-slate-200 rounded-lg tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  সাব-ঢাকা ≤১ কেজি (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  value={draft.courierRules.homeSubDhaka}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      courierRules: {
                        ...prev.courierRules,
                        homeSubDhaka: Math.max(0, Number(e.target.value) || 0),
                      },
                    }));
                    setDirty(true);
                  }}
                  className="w-full h-9 px-2.5 text-sm font-bold bg-white border border-slate-200 rounded-lg tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  বাইরে ≤০.৫ কেজি (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  value={draft.courierRules.homeOutsideHalfKg}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      courierRules: {
                        ...prev.courierRules,
                        homeOutsideHalfKg: Math.max(0, Number(e.target.value) || 0),
                      },
                    }));
                    setDirty(true);
                  }}
                  className="w-full h-9 px-2.5 text-sm font-bold bg-white border border-slate-200 rounded-lg tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  বাইরে ≤১ কেজি (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  value={draft.courierRules.homeOutsideDhaka}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      courierRules: {
                        ...prev.courierRules,
                        homeOutsideDhaka: Math.max(0, Number(e.target.value) || 0),
                      },
                    }));
                    setDirty(true);
                  }}
                  className="w-full h-9 px-2.5 text-sm font-bold bg-white border border-slate-200 rounded-lg tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  অতিরিক্ত প্রতি কেজি (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  value={draft.courierRules.homeExtraPerKg}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      courierRules: {
                        ...prev.courierRules,
                        homeExtraPerKg: Math.max(0, Number(e.target.value) || 0),
                      },
                    }));
                    setDirty(true);
                  }}
                  className="w-full h-9 px-2.5 text-sm font-bold bg-white border border-slate-200 rounded-lg tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  প্রতি অর্ডারে প্যাকেজিং / এক্সট্রা (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  value={draft.courierRules.packagingPerOrder}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      courierRules: {
                        ...prev.courierRules,
                        packagingPerOrder: Math.max(0, Number(e.target.value) || 0),
                      },
                    }));
                    setDirty(true);
                  }}
                  className="w-full h-9 px-3 text-sm font-bold bg-white border border-slate-200 rounded-lg tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Steadfast COD চার্জ % (সর্বশেষ ১%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="15"
                  step="0.1"
                  value={draft.courierRules.codChargePercent}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      courierRules: {
                        ...prev.courierRules,
                        codChargePercent: Math.max(0, Math.min(15, Number(e.target.value) || 0)),
                      },
                    }));
                    setDirty(true);
                  }}
                  className="w-full h-9 px-3 text-sm font-bold bg-white border border-slate-200 rounded-lg tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Point Delivery (Per-Kg Category Rule: Other ৳5/kg, Muri ৳8/kg) */}
          <div className="p-4 bg-teal-50/70 border border-teal-200 rounded-xl space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-teal-950 mb-1">
                  পয়েন্ট ডেলিভারি হিসাবের নিয়ম
                </label>
                <select
                  value={draft.courierRules.pointCalcMode}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      courierRules: {
                        ...prev.courierRules,
                        pointCalcMode: e.target.value as PointCourierCalcMode,
                      },
                    }));
                    setDirty(true);
                  }}
                  className="w-full h-9.5 px-3 text-xs font-semibold bg-white border border-teal-200 rounded-lg"
                >
                  <option value="per_kg_category">কেজি হিসাব (মুড়ি / অন্য পণ্য)</option>
                  <option value="discount_flat">হোম থেকে নির্দিষ্ট টাকা কম</option>
                  <option value="discount_pct">হোম থেকে % কম</option>
                  <option value="flat">নির্দিষ্ট ফ্ল্যাট রেট</option>
                </select>
              </div>

              {draft.courierRules.pointCalcMode === 'per_kg_category' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-teal-950 mb-1">
                      মুড়ি বাদে অন্য পণ্য (৳/কেজি)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={draft.courierRules.pointGeneralPerKgRate}
                      onChange={(e) => {
                        setDraft((prev) => ({
                          ...prev,
                          courierRules: {
                            ...prev.courierRules,
                            pointGeneralPerKgRate: Math.max(0, Number(e.target.value) || 0),
                          },
                        }));
                        setDirty(true);
                      }}
                      className="w-full h-9.5 px-3 text-sm font-bold bg-white border border-teal-300 rounded-lg tabular-nums text-teal-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-amber-900 mb-1">
                      মুড়ি (৳/কেজি)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={draft.courierRules.pointMuriPerKgRate}
                      onChange={(e) => {
                        setDraft((prev) => ({
                          ...prev,
                          courierRules: {
                            ...prev.courierRules,
                            pointMuriPerKgRate: Math.max(0, Number(e.target.value) || 0),
                          },
                        }));
                        setDirty(true);
                      }}
                      className="w-full h-9.5 px-3 text-sm font-bold bg-white border border-amber-300 rounded-lg tabular-nums text-amber-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-teal-900 mb-1">
                      মুড়ি চেনার শব্দ (কমা দিয়ে)
                    </label>
                    <input
                      type="text"
                      value={draft.courierRules.muriKeywords}
                      onChange={(e) => {
                        setDraft((prev) => ({
                          ...prev,
                          courierRules: {
                            ...prev.courierRules,
                            muriKeywords: e.target.value,
                          },
                        }));
                        setDirty(true);
                      }}
                      placeholder="মুড়ি,মুড়ি,muri"
                      className="w-full h-9.5 px-3 text-xs bg-white border border-teal-200 rounded-lg"
                    />
                  </div>
                </>
              )}

              {draft.courierRules.pointCalcMode === 'discount_flat' && (
                <div>
                  <label className="block text-xs font-medium text-teal-900 mb-1">
                    হোম থেকে কত টাকা কম (৳)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={draft.courierRules.pointDiscountFlat}
                    onChange={(e) => {
                      setDraft((prev) => ({
                        ...prev,
                        courierRules: {
                          ...prev.courierRules,
                          pointDiscountFlat: Math.max(0, Number(e.target.value) || 0),
                        },
                      }));
                      setDirty(true);
                    }}
                    className="w-full h-9.5 px-3 text-sm font-bold bg-white border border-teal-200 rounded-lg tabular-nums"
                  />
                </div>
              )}

              {draft.courierRules.pointCalcMode === 'discount_pct' && (
                <div>
                  <label className="block text-xs font-medium text-teal-900 mb-1">
                    হোম থেকে কত % কম
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="95"
                    step="1"
                    value={draft.courierRules.pointDiscountPct}
                    onChange={(e) => {
                      setDraft((prev) => ({
                        ...prev,
                        courierRules: {
                          ...prev.courierRules,
                          pointDiscountPct: Math.max(0, Math.min(95, Number(e.target.value) || 0)),
                        },
                      }));
                      setDirty(true);
                    }}
                    className="w-full h-9.5 px-3 text-sm font-bold bg-white border border-teal-200 rounded-lg tabular-nums"
                  />
                </div>
              )}

              {draft.courierRules.pointCalcMode === 'flat' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-teal-900 mb-1">
                      পয়েন্ট ফ্ল্যাট — ঢাকা (৳)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={draft.courierRules.pointFlatInside}
                      onChange={(e) => {
                        setDraft((prev) => ({
                          ...prev,
                          courierRules: {
                            ...prev.courierRules,
                            pointFlatInside: Math.max(0, Number(e.target.value) || 0),
                          },
                        }));
                        setDirty(true);
                      }}
                      className="w-full h-9.5 px-3 text-sm font-bold bg-white border border-teal-200 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-teal-900 mb-1">
                      পয়েন্ট ফ্ল্যাট — বাইরে (৳)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={draft.courierRules.pointFlatOutside}
                      onChange={(e) => {
                        setDraft((prev) => ({
                          ...prev,
                          courierRules: {
                            ...prev.courierRules,
                            pointFlatOutside: Math.max(0, Number(e.target.value) || 0),
                          },
                        }));
                        setDirty(true);
                      }}
                      className="w-full h-9.5 px-3 text-sm font-bold bg-white border border-teal-200 rounded-lg tabular-nums"
                    />
                  </div>
                </>
              )}

              {draft.courierRules.pointCalcMode !== 'per_kg_category' && (
                <div>
                  <label className="block text-xs font-medium text-teal-900 mb-1">
                    পয়েন্ট ওজন এক্সট্রা (৳/কেজি, ঐচ্ছিক)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={draft.courierRules.pointPerKgExtra}
                    onChange={(e) => {
                      setDraft((prev) => ({
                        ...prev,
                        courierRules: {
                          ...prev.courierRules,
                          pointPerKgExtra: Math.max(0, Number(e.target.value) || 0),
                        },
                      }));
                      setDirty(true);
                    }}
                    className="w-full h-9.5 px-3 text-sm font-bold bg-white border border-teal-200 rounded-lg tabular-nums"
                  />
                </div>
              )}
            </div>

            {/* Live Futuristic Simulator / Preview */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-teal-200/70 text-xs tabular-nums">
              {draft.courierRules.pointCalcMode === 'per_kg_category' ? (
                <div className="flex flex-wrap items-center gap-2.5 text-teal-950">
                  <span className="font-semibold">লাইভ টেস্ট:</span>
                  <label className="inline-flex items-center gap-1">
                    <span>অন্য</span>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={simGeneralKg}
                      onChange={(e) => setSimGeneralKg(Math.max(0, Number(e.target.value) || 0))}
                      className="w-14 h-7 px-1.5 text-center font-bold bg-white border border-teal-300 rounded-md"
                    />
                    <span>কেজি</span>
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <span>মুড়ি</span>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={simMuriKg}
                      onChange={(e) => setSimMuriKg(Math.max(0, Number(e.target.value) || 0))}
                      className="w-14 h-7 px-1.5 text-center font-bold bg-white border border-amber-300 rounded-md"
                    />
                    <span>কেজি</span>
                  </label>
                  <span className="text-teal-700 font-bold">→</span>
                  <span className="px-2.5 py-1 bg-slate-900 text-emerald-300 font-bold rounded-lg">
                    {pointCatPreview.formulaText} = {fmtTk(pointCatPreview.cost)}
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3 text-teal-950">
                  <span>
                    হোম (১কেজি): ঢাকা <strong>{fmtTk(draft.courierRules.homeInsideDhaka)}</strong> · বাইরে{' '}
                    <strong>{fmtTk(draft.courierRules.homeOutsideDhaka)}</strong>
                  </span>
                  <span className="text-teal-700 font-bold">→</span>
                  <span>
                    অটো পয়েন্ট: ঢাকা <strong>{fmtTk(pointInsidePreview)}</strong> · বাইরে{' '}
                    <strong>{fmtTk(pointOutsidePreview)}</strong>
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={saving}
                onClick={() => void saveConfig(draft, 'Steadfast ও পয়েন্ট কুরিয়ার নিয়ম সেভ হয়েছে।')}
                className="h-9 px-4 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                নিয়ম সেভ করুন
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
