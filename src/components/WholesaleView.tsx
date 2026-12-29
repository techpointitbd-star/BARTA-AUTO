import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Boxes,
  Check,
  CheckCircle2,
  Copy,
  MapPin,
  Percent,
  Save,
  Search,
  Send,
  Sparkles,
  Truck,
} from 'lucide-react';
import type {
  Product,
  StoreSettings,
  UserRole,
  WholesaleConfig,
  WholesaleCourierOption,
  WholesaleProductRule,
} from '../types';
import { apiFetch } from '../utils/api';
import { formatNumberBn, parseProductMoqSpec, type MoqUnit } from '../utils/productPricing';
import {
  buildWholesaleCatalogReply,
  normalizeWholesaleConfig,
  unitLabelBn,
} from '../utils/wholesale';

interface WholesaleViewProps {
  products: Product[];
  settings: StoreSettings;
  wholesaleConfig: WholesaleConfig;
  userRole: UserRole;
  onWholesaleSaved: (next: WholesaleConfig) => void | Promise<void>;
}

const SAMPLE_QUESTIONS = [
  'পাইকারি দাম তালিকা দিন',
  'হোলসেলে কুরিয়ার চার্জ কত?',
  'পাইকারি ২০ কেজি দাম কত পড়বে?',
];

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback for WebView / HTTP previews
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function WholesaleView({
  products,
  settings,
  wholesaleConfig,
  userRole,
  onWholesaleSaved,
}: WholesaleViewProps) {
  const canEdit = userRole === 'owner' || userRole === 'admin';
  const [draft, setDraft] = useState<WholesaleConfig>(() =>
    normalizeWholesaleConfig(wholesaleConfig)
  );
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [onlyActive, setOnlyActive] = useState(false);

  const [testQuery, setTestQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft(normalizeWholesaleConfig(wholesaleConfig));
    }
  }, [wholesaleConfig, dirty]);

  const ruleMap = useMemo(() => {
    const map = new Map<string, WholesaleProductRule>();
    for (const r of draft.items) {
      map.set(r.productId, r);
    }
    return map;
  }, [draft.items]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category?.trim()) set.add(p.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'bn'));
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const rule = ruleMap.get(p.id);
      if (onlyActive && !(rule?.enabled && rule.wholesalePrice > 0)) return false;
      if (categoryFilter !== 'ALL' && (p.category || '').trim() !== categoryFilter) return false;
      if (!q) return true;
      return `${p.name} ${p.sku} ${p.category}`.toLowerCase().includes(q);
    });
  }, [products, ruleMap, onlyActive, categoryFilter, search]);

  const activeCount = useMemo(() => {
    return products.filter((p) => {
      const r = ruleMap.get(p.id);
      return Boolean(r?.enabled && r.wholesalePrice > 0);
    }).length;
  }, [products, ruleMap]);

  function getOrBuildRule(product: Product): WholesaleProductRule {
    const existing = ruleMap.get(product.id);
    if (existing) return existing;
    const spec = parseProductMoqSpec(product);
    return {
      productId: product.id,
      enabled: false,
      wholesalePrice: Math.max(0, Math.round(spec.unitPrice * 0.9)),
      minQty: spec.unit === 'kg' ? Math.max(10, spec.moqQty * 2) : spec.unit === 'l' ? 10 : 12,
      unit: spec.unit,
      deliveryNote: '',
    };
  }

  function updateRule(product: Product, patch: Partial<WholesaleProductRule>) {
    if (!canEdit) return;
    setDraft((prev) => {
      const idx = prev.items.findIndex((it) => it.productId === product.id);
      const base = idx >= 0 ? prev.items[idx] : getOrBuildRule(product);
      const nextRule: WholesaleProductRule = {
        ...base,
        ...patch,
        productId: product.id,
      };
      const nextItems = [...prev.items];
      if (idx >= 0) nextItems[idx] = nextRule;
      else nextItems.push(nextRule);
      return { ...prev, items: nextItems };
    });
    setDirty(true);
    setStatusMsg(null);
  }

  function updateCourier(
    id: WholesaleCourierOption['id'],
    patch: Partial<WholesaleCourierOption>
  ) {
    if (!canEdit) return;
    setDraft((prev) => ({
      ...prev,
      couriers: prev.couriers.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
    setDirty(true);
    setStatusMsg(null);
  }

  function applyBulkDiscount(percentOff: number) {
    if (!canEdit) return;
    const factor = Math.max(0.1, 1 - percentOff / 100);
    setDraft((prev) => {
      const nextMap = new Map<string, WholesaleProductRule>();
      for (const it of prev.items) nextMap.set(it.productId, it);
      for (const p of products) {
        const spec = parseProductMoqSpec(p);
        const existing = nextMap.get(p.id);
        const suggestedPrice = Math.max(1, Math.round(spec.unitPrice * factor));
        nextMap.set(p.id, {
          productId: p.id,
          enabled: true,
          wholesalePrice: suggestedPrice,
          minQty:
            existing?.minQty ??
            (spec.unit === 'kg' ? Math.max(10, spec.moqQty * 2) : spec.unit === 'l' ? 10 : 12),
          unit: existing?.unit ?? spec.unit,
          deliveryNote: existing?.deliveryNote ?? '',
        });
      }
      return { ...prev, enabled: true, items: Array.from(nextMap.values()) };
    });
    setDirty(true);
    setStatusMsg(
      `সব পণ্যে খুচরা দামের চেয়ে ${percentOff}% কম পাইকারি দাম বসানো হয়েছে — “সব পরিবর্তন সেভ করুন” বাটনে ক্লিক করে চালু করুন।`
    );
  }

  function enableAllProducts() {
    if (!canEdit) return;
    setDraft((prev) => {
      const nextMap = new Map<string, WholesaleProductRule>();
      for (const it of prev.items) nextMap.set(it.productId, it);
      for (const p of products) {
        const existing = nextMap.get(p.id);
        if (existing) {
          nextMap.set(p.id, { ...existing, enabled: true });
        } else {
          const spec = parseProductMoqSpec(p);
          nextMap.set(p.id, {
            productId: p.id,
            enabled: true,
            wholesalePrice: Math.max(1, Math.round(spec.unitPrice)),
            minQty: spec.unit === 'kg' ? 10 : spec.unit === 'l' ? 10 : 12,
            unit: spec.unit,
            deliveryNote: '',
          });
        }
      }
      return { ...prev, enabled: true, items: Array.from(nextMap.values()) };
    });
    setDirty(true);
  }

  async function handleSave() {
    if (!canEdit) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const payload = normalizeWholesaleConfig({
        ...draft,
        updatedAt: new Date().toISOString(),
      });
      const res = await apiFetch('/api/wholesale', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'পাইকারি তথ্য সেভ করা যায়নি।');
      const savedConfig = normalizeWholesaleConfig(data.wholesaleConfig || payload);
      setDraft(savedConfig);
      setDirty(false);
      await onWholesaleSaved(savedConfig);
      setStatusMsg(
        'পাইকারি দাম, মিনিমাম পরিমাণ ও কুরিয়ার চার্জ সেভ ও ক্লাউডে সংরক্ষিত হয়েছে! এখন থেকে পাইকারি মেসেজ এলে সরাসরি এই ট্যাবের তথ্য জানানো হবে।'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  }

  const previewReply = useMemo(() => {
    return (
      buildWholesaleCatalogReply(draft, products, {
        message: testQuery.trim(),
        shopName: settings.shopName,
      }) ||
      'এখনো কোনো পণ্য পাইকারিতে চালু করা হয়নি। নিচের তালিকা থেকে যেকোনো পণ্য টিক দিয়ে পাইকারি দাম ও মিনিমাম পরিমাণ বসান এবং সেভ করুন।'
    );
  }, [draft, products, testQuery, settings.shopName]);

  async function handleCopyPreview() {
    const ok = await copyTextSafe(previewReply);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2500);
    }
  }

  return (
    <div className="space-y-6">
      {/* Status / Error Banners */}
      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs sm:text-sm text-red-800">
          <AlertCircle className="h-4.5 w-4.5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && (
        <div className="flex items-start gap-2.5 p-3.5 bg-teal-50 border border-teal-200 rounded-xl text-xs sm:text-sm text-teal-800">
          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 mt-0.5" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* 1. Master Header Card */}
      <section className="bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 text-white rounded-2xl p-5 space-y-4 border border-teal-500/30 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-semibold flex items-center gap-2">
              <Boxes className="h-5 w-5 text-teal-300" />
              পাইকার / হোলসেল মূল্য ও ডেলিভারি ব্যবস্থাপনা
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
              কোন পণ্য পাইকারিতে কত টাকা ও মিনিমাম কত কেজি নিতে হবে এবং কুরিয়ার চার্জ কত—সব এখান থেকে নিয়ন্ত্রণ করুন। কেউ পাইকারি বা হোলসেল মেসেজ করলে অটো-রিপ্লাই সরাসরি এই ট্যাবের সর্বশেষ তথ্য জানিয়ে দেবে।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canEdit && (
              <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg bg-white/10 border border-white/15 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, enabled: e.target.checked }));
                    setDirty(true);
                  }}
                  className="h-4 w-4 accent-teal-400 rounded"
                />
                {draft.enabled ? 'পাইকারি রিপ্লাই চালু' : 'পাইকারি রিপ্লাই বন্ধ'}
              </label>
            )}
            {canEdit && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="h-9 px-4 bg-teal-400 hover:bg-teal-300 disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="h-4 w-4" />
                {saving ? 'সেভ হচ্ছে...' : 'সব পরিবর্তন সেভ করুন'}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-teal-100">
          <span className="px-2.5 py-1 rounded-md bg-white/10 tabular-nums">
            পাইকারিতে সক্রিয় পণ্য: <strong className="text-white">{activeCount}</strong> / {products.length}
          </span>
          <span className="px-2.5 py-1 rounded-md bg-teal-400/15 border border-teal-400/25 inline-flex items-center gap-1">
            <MapPin className="h-3 w-3 text-teal-300" />
            সব ডেলিভারি পয়েন্ট ডেলিভারি (কুরিয়ার অফিস থেকে সংগ্রহ)
          </span>
          {dirty && (
            <span className="px-2.5 py-1 rounded-md bg-amber-400/20 text-amber-200 font-medium">
              অসংরক্ষিত পরিবর্তন আছে — সেভ করুন
            </span>
          )}
        </div>
      </section>

      {/* 2. Three Point-Delivery Courier Charge Cards */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
              <Truck className="h-4.5 w-4.5 text-teal-700" />
              পাইকারি ডেলিভারি চার্জ (৩টি পয়েন্ট ডেলিভারি অপশন)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              সবগুলো পয়েন্ট ডেলিভারি — অর্থাৎ কাস্টমারকে কুরিয়ার অফিসে গিয়ে পণ্য সংগ্রহ করতে হবে।
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {draft.couriers.map((courier) => (
            <div
              key={courier.id}
              className={`rounded-xl border p-4 space-y-3 transition-colors ${
                courier.enabled
                  ? 'bg-slate-50/70 border-teal-200'
                  : 'bg-slate-50/40 border-slate-200 opacity-65'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={courier.enabled}
                    onChange={(e) => updateCourier(courier.id, { enabled: e.target.checked })}
                    className="h-4 w-4 accent-teal-700 rounded"
                  />
                  সক্রিয়
                </label>
                <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                  পয়েন্ট ডেলিভারি
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  কুরিয়ারের নাম
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={courier.label}
                  onChange={(e) => updateCourier(courier.id, { label: e.target.value })}
                  className="w-full h-9 px-3 text-xs font-semibold bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    চার্জের ধরন
                  </label>
                  <select
                    disabled={!canEdit}
                    value={courier.chargeType}
                    onChange={(e) =>
                      updateCourier(courier.id, {
                        chargeType: e.target.value as 'flat' | 'per_kg',
                      })
                    }
                    className="w-full h-9 px-2 text-xs bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="flat">ফ্ল্যাট (৳)</option>
                    <option value="per_kg">প্রতি কেজি (৳/কেজি)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {courier.chargeType === 'per_kg' ? 'প্রতি কেজি (৳)' : 'চার্জ (৳)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step={courier.chargeType === 'per_kg' ? '0.5' : '1'}
                    disabled={!canEdit}
                    value={
                      courier.chargeType === 'per_kg' ? courier.perKgCharge : courier.baseCharge
                    }
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      updateCourier(
                        courier.id,
                        courier.chargeType === 'per_kg' ? { perKgCharge: val } : { baseCharge: val }
                      );
                    }}
                    className="w-full h-9 px-2.5 text-xs font-bold tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  সংগ্রহের নির্দেশনা / নোট
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={courier.note}
                  onChange={(e) => updateCourier(courier.id, { note: e.target.value })}
                  placeholder="পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ করতে হবে"
                  className="w-full h-9 px-2.5 text-[11px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>
          ))}
        </div>

        {/* Intro Note */}
        <div className="pt-2">
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            পাইকারি রিপ্লাইয়ের সাধারণ নিয়ম / নোট
          </label>
          <textarea
            rows={2}
            disabled={!canEdit}
            value={draft.headerNote}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, headerNote: e.target.value }));
              setDirty(true);
            }}
            placeholder="যেমন: সব ডেলিভারি পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ করতে হবে। অগ্রিম পেমেন্টে বুকিং করা হয়।"
            className="w-full p-3 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-600 resize-y leading-relaxed"
          />
        </div>
      </section>

      {/* 3. Wholesale Product Pricing & Minimum Qty Table */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-slate-900">
              পণ্যভিত্তিক পাইকারি দাম ও মিনিমাম পরিমাণ
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              যেকোনো সময় দাম বা মিনিমাম কেজি পরিবর্তন করে সেভ করলে সাথে সাথেই অটো-রিপ্লাইতে নতুন দাম যাবে।
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={enableAllProducts}
                className="h-8 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-medium rounded-lg cursor-pointer"
              >
                সব চালু করুন
              </button>
              <button
                type="button"
                onClick={() => applyBulkDiscount(10)}
                className="h-8 px-3 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-[11px] font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                <Percent className="h-3 w-3" />
                খুচরা থেকে ১০% কম
              </button>
              <button
                type="button"
                onClick={() => applyBulkDiscount(15)}
                className="h-8 px-3 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-[11px] font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                <Percent className="h-3 w-3" />
                খুচরা থেকে ১৫% কম
              </button>
            </div>
          )}
        </div>

        {/* Search & Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="পণ্য খুঁজুন..."
              className="w-full h-9.5 pl-9 pr-3 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-600"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9.5 px-3 text-xs bg-white border border-slate-200 rounded-lg"
          >
            <option value="ALL">সব ক্যাটাগরি</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 px-2 whitespace-nowrap cursor-pointer">
            <input
              type="checkbox"
              checked={onlyActive}
              onChange={(e) => setOnlyActive(e.target.checked)}
              className="h-4 w-4 accent-teal-700 rounded"
            />
            শুধু সক্রিয় ({activeCount})
          </label>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-3 w-12">চালু</th>
                <th className="py-2.5 px-3">পণ্যের নাম ও খুচরা দর</th>
                <th className="py-2.5 px-3 w-36">পাইকারি দাম (৳)</th>
                <th className="py-2.5 px-3 w-28">মিনিমাম পরিমাণ</th>
                <th className="py-2.5 px-3 w-24">একক</th>
                <th className="py-2.5 px-3 w-52">বিশেষ নোট (ঐচ্ছিক)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.map((p) => {
                const spec = parseProductMoqSpec(p);
                const rule = getOrBuildRule(p);
                const diffPct =
                  spec.unitPrice > 0 && rule.wholesalePrice > 0
                    ? Math.round(((spec.unitPrice - rule.wholesalePrice) / spec.unitPrice) * 100)
                    : 0;
                return (
                  <tr
                    key={p.id}
                    className={rule.enabled ? 'bg-teal-50/25' : 'bg-white opacity-75'}
                  >
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={rule.enabled}
                        onChange={(e) => updateRule(p, { enabled: e.target.checked })}
                        className="h-4 w-4 accent-teal-700 rounded cursor-pointer"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {p.category || 'সাধারণ'} · খুচরা ৳{formatNumberBn(spec.unitPrice)}/{spec.unitLabelBn}
                        {!p.inStock && (
                          <span className="ml-1.5 text-rose-600 font-medium">(স্টক শেষ)</span>
                        )}
                      </p>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          disabled={!canEdit}
                          value={rule.wholesalePrice}
                          onChange={(e) =>
                            updateRule(p, {
                              wholesalePrice: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-24 h-8.5 px-2 font-bold tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                        />
                        {diffPct > 0 && (
                          <span className="text-[10px] font-semibold text-emerald-700 tabular-nums">
                            -{diffPct}%
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="number"
                        min="0.1"
                        step="any"
                        disabled={!canEdit}
                        value={rule.minQty}
                        onChange={(e) =>
                          updateRule(p, {
                            minQty: Math.max(0.1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-24 h-8.5 px-2 font-semibold tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        disabled={!canEdit}
                        value={rule.unit}
                        onChange={(e) => updateRule(p, { unit: e.target.value as MoqUnit })}
                        className="w-20 h-8.5 px-1.5 bg-white border border-slate-200 rounded-lg"
                      >
                        <option value="kg">কেজি</option>
                        <option value="l">লিটার</option>
                        <option value="pcs">পিস</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={rule.deliveryNote || ''}
                        onChange={(e) => updateRule(p, { deliveryNote: e.target.value })}
                        placeholder="যেমন: বস্তা প্যাক / অগ্রিম প্রযোজ্য"
                        className="w-full h-8.5 px-2.5 bg-white border border-slate-200 rounded-lg text-[11px] focus:outline-none focus:border-teal-600"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden space-y-2.5">
          {filteredProducts.map((p) => {
            const spec = parseProductMoqSpec(p);
            const rule = getOrBuildRule(p);
            return (
              <div
                key={p.id}
                className={`rounded-xl border p-3.5 space-y-2.5 ${
                  rule.enabled
                    ? 'bg-teal-50/30 border-teal-200'
                    : 'bg-white border-slate-200 opacity-75'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">{p.name}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      খুচরা ৳{formatNumberBn(spec.unitPrice)}/{spec.unitLabelBn}
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={rule.enabled}
                      onChange={(e) => updateRule(p, { enabled: e.target.checked })}
                      className="h-4 w-4 accent-teal-700 rounded"
                    />
                    চালু
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">পাইকারি ৳</label>
                    <input
                      type="number"
                      min="0"
                      disabled={!canEdit}
                      value={rule.wholesalePrice}
                      onChange={(e) =>
                        updateRule(p, {
                          wholesalePrice: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full h-9 px-2 text-xs font-bold tabular-nums bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">মিনিমাম</label>
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      disabled={!canEdit}
                      value={rule.minQty}
                      onChange={(e) =>
                        updateRule(p, {
                          minQty: Math.max(0.1, Number(e.target.value) || 1),
                        })
                      }
                      className="w-full h-9 px-2 text-xs font-semibold tabular-nums bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">একক</label>
                    <select
                      disabled={!canEdit}
                      value={rule.unit}
                      onChange={(e) => updateRule(p, { unit: e.target.value as MoqUnit })}
                      className="w-full h-9 px-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="kg">{unitLabelBn('kg')}</option>
                      <option value="l">{unitLabelBn('l')}</option>
                      <option value="pcs">{unitLabelBn('pcs')}</option>
                    </select>
                  </div>
                </div>

                <input
                  type="text"
                  disabled={!canEdit}
                  value={rule.deliveryNote || ''}
                  onChange={(e) => updateRule(p, { deliveryNote: e.target.value })}
                  placeholder="নোট (যেমন: বস্তা প্যাক, অগ্রিম প্রযোজ্য)"
                  className="w-full h-8.5 px-2.5 text-[11px] bg-white border border-slate-200 rounded-lg"
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Live Wholesale Reply Preview & Tester */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-teal-700" />
              লাইভ পাইকারি অটো-রিপ্লাই প্রিভিউ ও টেস্ট
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              কেউ পাইকারি বা হোলসেল মেসেজ করলে ঠিক এই উত্তরটি পাঠানো হবে।
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyPreview()}
            className={`h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 hover:bg-slate-800 text-white'
            }`}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'কপি হয়েছে!' : 'হোলসেল লিস্ট কপি করুন'}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {SAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => setTestQuery(q)}
              className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={testQuery}
            onChange={(e) => setTestQuery(e.target.value)}
            placeholder="যেমন: আমন ফুল চাল পাইকারি ২০ কেজি কত?"
            className="flex-1 h-9.5 px-3 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          {testQuery && (
            <button
              type="button"
              onClick={() => setTestQuery('')}
              className="h-9.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs rounded-lg inline-flex items-center gap-1 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              পুরো লিস্ট
            </button>
          )}
        </div>

        <div className="bg-slate-950 text-slate-100 rounded-xl p-4 border border-teal-500/25">
          <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed">
            {previewReply}
          </pre>
        </div>
      </section>
    </div>
  );
}
