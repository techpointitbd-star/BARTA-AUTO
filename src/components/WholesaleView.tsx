import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Lock,
  MapPin,
  Plus,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  TrendingUp,
  Truck,
} from 'lucide-react';
import type {
  Product,
  StoreSettings,
  UserRole,
  WholesaleConfig,
  WholesaleCourierOption,
  WholesalePackOption,
  WholesalePackType,
  WholesaleProductRule,
} from '../types';
import { apiFetch } from '../utils/api';
import { formatNumberBn, parseProductMoqSpec, type MoqUnit } from '../utils/productPricing';
import {
  WHOLESALE_PACK_TYPE_LABELS,
  buildFonyBazarWholesalePreset,
  buildWholesaleCatalogReply,
  computeWholesaleMargin,
  formatBdtInt,
  normalizeWholesaleConfig,
  unitLabelBn,
} from '../utils/wholesale';

interface WholesaleViewProps {
  products: Product[];
  settings: StoreSettings;
  wholesaleConfig: WholesaleConfig;
  userRole: UserRole;
  onWholesaleSaved: (
    next: WholesaleConfig,
    auditEntry?: import('../types').AuditLogEntry
  ) => Promise<{ ok: boolean; error?: string } | boolean | void> | void;
}

const SAMPLE_QUESTIONS = [
  'পাইকারি দাম তালিকা দিন',
  'লাল মুড়ি পাইকারি কত?',
  '২ বস্তা কাউনের চাল কত?',
  'সরিষার তেল পাইকারি কত?',
];

const PACK_TYPE_OPTIONS: WholesalePackType[] = [
  'loose_sack',
  'sack',
  'packet',
  'jar_loose',
  'kg',
  'liter',
  'pcs',
];

const SUGGESTED_CATEGORIES = [
  'চাল | RICE',
  'মুড়ি | চিড়া | খই',
  'আটা | ছাতু',
  'অন্যান্য পণ্য',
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
  const [showCouriers, setShowCouriers] = useState(false);
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdCategory, setNewProdCategory] = useState('চাল | RICE');
  const [newProdSubtitle, setNewProdSubtitle] = useState('');
  const [globalMinPct, setGlobalMinPct] = useState('8');

  const [testQuery, setTestQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft(normalizeWholesaleConfig(wholesaleConfig));
    }
  }, [wholesaleConfig, dirty]);

  const retailProductMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  // Combined display list: all saved wholesale entries (standalone or linked) + retail products not yet added
  const allRows = useMemo(() => {
    const seen = new Set<string>();
    const rows: Array<{
      productId: string;
      product?: Product;
      rule: WholesaleProductRule;
      name: string;
      category: string;
      isStandalone: boolean;
    }> = [];

    for (const r of draft.items) {
      seen.add(r.productId);
      const prod = retailProductMap.get(r.productId);
      rows.push({
        productId: r.productId,
        product: prod,
        rule: r,
        name: (r.productName || prod?.name || 'পণ্য').trim(),
        category: (r.category || prod?.category || 'অন্যান্য পণ্য').trim(),
        isStandalone: !prod,
      });
    }

    for (const p of products) {
      if (seen.has(p.id)) continue;
      const spec = parseProductMoqSpec(p);
      rows.push({
        productId: p.id,
        product: p,
        rule: {
          productId: p.id,
          productName: p.name,
          category: p.category || 'অন্যান্য পণ্য',
          enabled: false,
          wholesalePrice: Math.max(0, Math.round(spec.unitPrice * 0.9)),
          minQty: spec.unit === 'kg' ? Math.max(10, spec.moqQty * 2) : spec.unit === 'l' ? 10 : 12,
          unit: spec.unit,
          deliveryNote: '',
          packs: [],
        },
        name: p.name,
        category: p.category || 'অন্যান্য পণ্য',
        isStandalone: false,
      });
    }
    return rows;
  }, [draft.items, products, retailProductMap]);

  const categories = useMemo(() => {
    const set = new Set<string>(SUGGESTED_CATEGORIES);
    for (const r of allRows) {
      if (r.category.trim()) set.add(r.category.trim());
    }
    return Array.from(set);
  }, [allRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((row) => {
      const hasActivePack =
        Array.isArray(row.rule.packs) &&
        row.rule.packs.some((pk) => pk.enabled !== false && pk.sellingPrice > 0);
      const isRowActive = row.rule.enabled && (hasActivePack || row.rule.wholesalePrice > 0);
      if (onlyActive && !isRowActive) return false;
      if (categoryFilter !== 'ALL' && row.category !== categoryFilter) return false;
      if (!q) return true;
      return `${row.name} ${row.category} ${row.rule.subtitle || ''} ${row.rule.packs?.map((p) => p.label).join(' ') || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [allRows, onlyActive, categoryFilter, search]);

  // Group filtered rows by category while preserving order
  const groupedFiltered = useMemo(() => {
    const groups = new Map<string, typeof filteredRows>();
    for (const r of filteredRows) {
      const key = r.category || 'অন্যান্য পণ্য';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }
    return Array.from(groups.entries());
  }, [filteredRows]);

  // Private merchant-only KPI summary
  const kpi = useMemo(() => {
    let activeProducts = 0;
    let activeLots = 0;
    let pricedWithCostCount = 0;
    let marginSum = 0;
    let profitSum = 0;
    let alertCount = 0;
    let lossCount = 0;

    for (const row of allRows) {
      if (!row.rule.enabled) continue;
      const packs = Array.isArray(row.rule.packs) && row.rule.packs.length > 0
        ? row.rule.packs.filter((pk) => pk.enabled !== false)
        : [
            {
              id: `legacy-${row.productId}`,
              label: '',
              packType: 'loose_sack' as WholesalePackType,
              packQty: row.rule.minQty || 1,
              unit: row.rule.unit,
              sellingPrice: row.rule.wholesalePrice,
              costPrice: row.rule.costPrice,
              minProfitPrice: row.rule.minProfitPrice,
              minProfitPercent: row.rule.minProfitPercent,
            },
          ];

      if (packs.some((pk) => pk.sellingPrice > 0)) activeProducts++;
      for (const pk of packs) {
        if (pk.sellingPrice <= 0) continue;
        activeLots++;
        const m = computeWholesaleMargin({
          sellingPrice: pk.sellingPrice,
          costPrice: pk.costPrice,
          minProfitPrice: pk.minProfitPrice,
          minProfitPercent: pk.minProfitPercent,
          packQty: pk.packQty,
        });
        if (m.hasCost && m.marginPercent !== null && m.profitAmount !== null) {
          pricedWithCostCount++;
          marginSum += m.marginPercent;
          profitSum += m.profitAmount;
          if (m.status === 'loss') {
            lossCount++;
            alertCount++;
          } else if (m.status === 'thin') {
            alertCount++;
          }
        }
      }
    }

    return {
      activeProducts,
      activeLots,
      pricedWithCostCount,
      avgMargin: pricedWithCostCount > 0 ? Math.round((marginSum / pricedWithCostCount) * 10) / 10 : null,
      avgProfit: pricedWithCostCount > 0 ? Math.round(profitSum / pricedWithCostCount) : null,
      alertCount,
      lossCount,
    };
  }, [allRows]);

  function ensureRuleInDraft(
    prev: WholesaleConfig,
    row: { productId: string; name: string; category: string; rule: WholesaleProductRule }
  ): { items: WholesaleProductRule[]; idx: number } {
    const items = [...prev.items];
    let idx = items.findIndex((it) => it.productId === row.productId);
    if (idx < 0) {
      items.push({
        ...row.rule,
        productId: row.productId,
        productName: row.rule.productName || row.name,
        category: row.rule.category || row.category,
        packs: Array.isArray(row.rule.packs) ? row.rule.packs.map((p) => ({ ...p })) : [],
      });
      idx = items.length - 1;
    }
    return { items, idx };
  }

  function updateRule(
    row: { productId: string; name: string; category: string; rule: WholesaleProductRule },
    patch: Partial<WholesaleProductRule>
  ) {
    if (!canEdit) return;
    setDraft((prev) => {
      const { items, idx } = ensureRuleInDraft(prev, row);
      const nextRule: WholesaleProductRule = {
        ...items[idx],
        ...patch,
        productId: row.productId,
      };
      items[idx] = nextRule;
      return { ...prev, items };
    });
    setDirty(true);
    setStatusMsg(null);
  }

  function addPackToRule(row: {
    productId: string;
    name: string;
    category: string;
    rule: WholesaleProductRule;
  }) {
    if (!canEdit) return;
    setDraft((prev) => {
      const { items, idx } = ensureRuleInDraft(prev, row);
      const curr = items[idx];
      const existingPacks = Array.isArray(curr.packs) ? [...curr.packs] : [];
      const unit: MoqUnit = curr.unit || 'kg';
      const defaultQty = unit === 'l' ? 20 : unit === 'pcs' ? 12 : 25;
      const defaultType: WholesalePackType = existingPacks.length === 0 ? 'loose_sack' : 'packet';
      const newPack: WholesalePackOption = {
        id: `pk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label:
          defaultType === 'loose_sack'
            ? `${defaultQty} ${unitLabelBn(unit)} লুজ বস্তা`
            : `${defaultQty} ${unitLabelBn(unit)} (১ কেজি প্যাকেট)`,
        packType: defaultType,
        packQty: defaultQty,
        unit,
        sellingPrice: curr.wholesalePrice > 0 && existingPacks.length === 0 ? curr.wholesalePrice : 0,
        enabled: true,
        ...(existingPacks.length === 0 && curr.costPrice ? { costPrice: curr.costPrice } : {}),
      };
      existingPacks.push(newPack);
      items[idx] = {
        ...curr,
        enabled: true,
        packs: existingPacks,
        wholesalePrice: existingPacks[0].sellingPrice || curr.wholesalePrice,
        minQty: existingPacks[0].packQty || curr.minQty,
        unit: existingPacks[0].unit || curr.unit,
      };
      return { ...prev, items };
    });
    setDirty(true);
    setStatusMsg(null);
  }

  function updatePack(
    row: { productId: string; name: string; category: string; rule: WholesaleProductRule },
    packId: string,
    patch: Partial<WholesalePackOption>
  ) {
    if (!canEdit) return;
    setDraft((prev) => {
      const { items, idx } = ensureRuleInDraft(prev, row);
      const curr = items[idx];
      const packs = (curr.packs || []).map((pk) =>
        pk.id === packId ? { ...pk, ...patch } : pk
      );
      const first = packs.find((pk) => pk.enabled !== false && pk.sellingPrice > 0) || packs[0];
      items[idx] = {
        ...curr,
        packs,
        ...(first
          ? {
              wholesalePrice: first.sellingPrice,
              minQty: first.packQty,
              unit: first.unit,
            }
          : {}),
      };
      return { ...prev, items };
    });
    setDirty(true);
    setStatusMsg(null);
  }

  function removePack(
    row: { productId: string; name: string; category: string; rule: WholesaleProductRule },
    packId: string
  ) {
    if (!canEdit) return;
    setDraft((prev) => {
      const { items, idx } = ensureRuleInDraft(prev, row);
      const curr = items[idx];
      const packs = (curr.packs || []).filter((pk) => pk.id !== packId);
      items[idx] = { ...curr, packs };
      return { ...prev, items };
    });
    setDirty(true);
    setStatusMsg(null);
  }

  function removeStandaloneRule(productId: string) {
    if (!canEdit) return;
    setDraft((prev) => ({
      ...prev,
      items: prev.items.filter((it) => it.productId !== productId),
    }));
    setDirty(true);
    setStatusMsg(null);
  }

  function handleAddStandaloneProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    const cleanName = newProdName.trim();
    if (!cleanName) return;
    const id = `ws-custom-${Date.now()}`;
    const newRule: WholesaleProductRule = {
      productId: id,
      productName: cleanName,
      category: newProdCategory.trim() || 'অন্যান্য পণ্য',
      ...(newProdSubtitle.trim() ? { subtitle: newProdSubtitle.trim() } : {}),
      enabled: true,
      wholesalePrice: 0,
      minQty: 25,
      unit: 'kg',
      deliveryNote: '',
      packs: [
        {
          id: `pk-${Date.now()}-1`,
          label: '২৫ কেজি লুজ বস্তা',
          packType: 'loose_sack',
          packQty: 25,
          unit: 'kg',
          sellingPrice: 0,
          enabled: true,
        },
      ],
    };
    setDraft((prev) => ({ ...prev, enabled: true, items: [newRule, ...prev.items] }));
    setNewProdName('');
    setNewProdSubtitle('');
    setShowAddProduct(false);
    setDirty(true);
    setStatusMsg(`“${cleanName}” যোগ হয়েছে — এখন দাম ও কেনা খরচ বসিয়ে সেভ করুন।`);
  }

  function handleApplyFonyBazarPreset() {
    if (!canEdit) return;
    const next = buildFonyBazarWholesalePreset(products, draft);
    setDraft(next);
    setDirty(true);
    setStatusMsg(
      'FONY BAZAR-এর ১২টি পণ্য ও ১৭টি লুজ/বস্তা/প্যাকেট/জার লট লোড হয়েছে! এখন প্রতিটি লটে নিজের কেনা/উৎপাদন খরচ বসিয়ে “সব পরিবর্তন সেভ করুন” ক্লিক করুন।'
    );
  }

  function applyGlobalMinProfitPct() {
    if (!canEdit) return;
    const pct = Math.max(0, Math.min(90, Number(globalMinPct) || 0));
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((it) => ({
        ...it,
        minProfitPercent: pct,
        packs: (it.packs || []).map((pk) => ({ ...pk, minProfitPercent: pct })),
      })),
    }));
    setDirty(true);
    setStatusMsg(`সব লটে সর্বনিম্ন লাভের লক্ষ্য ${pct}% সেট করা হয়েছে।`);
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
      const cloudRes = await onWholesaleSaved(savedConfig, data.auditEntry);
      const cloudFailed =
        cloudRes === false || (typeof cloudRes === 'object' && cloudRes !== null && cloudRes.ok === false);
      if (cloudFailed) {
        const reason =
          typeof cloudRes === 'object' && cloudRes !== null && cloudRes.error
            ? ` (${cloudRes.error})`
            : '';
        setErrorMsg(
          `সতর্কবার্তা: পাইকারি তালিকা সার্ভারে সেভ হয়েছে, কিন্তু এখনো ক্লাউডে ব্যাকআপ হয়নি!${reason} — পাবলিশ করার আগে উপরে “এখনই ক্লাউডে সেভ করুন” বাটনে ক্লিক করুন।`
        );
      } else {
        setStatusMsg(
          'পাইকারি তালিকা ও গোপন লাভের হিসাব ক্লাউডে স্থায়ীভাবে সেভ হয়েছে! AI এবং কাস্টমার শুধুমাত্র লুজ/বস্তা/প্যাকেটের বিক্রয় দামই দেখতে পাবে।'
        );
      }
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
        orderPhone: settings.orderPhone,
      }) ||
      'এখনো কোনো পণ্য পাইকারিতে চালু করা হয়নি। উপরের “FONY BAZAR তালিকা লোড” বাটনে ক্লিক করে শুরু করুন।'
    );
  }, [draft, products, testQuery, settings.shopName, settings.orderPhone]);

  async function handleCopyPreview() {
    const ok = await copyTextSafe(previewReply);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2500);
    }
  }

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

      {/* 1. Master Header Card */}
      <section className="bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 text-white rounded-2xl p-5 space-y-4 border border-teal-500/25 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          <div className="space-y-1.5">
            <h2 className="text-base sm:text-lg font-semibold flex items-center gap-2">
              <Boxes className="h-5 w-5 text-teal-300" />
              পাইকারি / হোলসেল — লট, খরচ ও লাভ
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
              লুজ বস্তা, প্যাকেট, জার ও কেজি অনুযায়ী পাইকারি দাম সাজান। কেনা/উৎপাদন খরচ, লাভ ও সর্বনিম্ন বিক্রয় দাম শুধু আপনি দেখবেন — AI ও কাস্টমার শুধু বিক্রয় দামই জানবে।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canEdit && (
              <button
                type="button"
                onClick={handleApplyFonyBazarPreset}
                className="h-9 px-3.5 bg-white/10 hover:bg-white/20 border border-white/20 text-teal-200 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                FONY BAZAR তালিকা লোড
              </button>
            )}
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
                {draft.enabled ? 'রিপ্লাই চালু' : 'রিপ্লাই বন্ধ'}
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

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-400/25 text-emerald-200 inline-flex items-center gap-1.5">
            <Lock className="h-3 w-3" />
            কেনা খরচ ও লাভ সম্পূর্ণ গোপন (AI/কাস্টমার দেখবে না)
          </span>
          <span className="px-2.5 py-1 rounded-md bg-white/10 text-teal-100 inline-flex items-center gap-1">
            <MapPin className="h-3 w-3 text-teal-300" />
            পয়েন্ট ডেলিভারি
          </span>
          {dirty && (
            <span className="px-2.5 py-1 rounded-md bg-amber-400/20 text-amber-200 font-medium">
              অসংরক্ষিত পরিবর্তন আছে
            </span>
          )}
        </div>
      </section>

      {/* 2. Private Merchant-Only Profit KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-[11px] text-slate-500">সক্রিয় পণ্য / লট</p>
          <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
            {kpi.activeProducts} <span className="text-xs font-medium text-slate-500">({kpi.activeLots} লট)</span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <Lock className="h-3 w-3 text-slate-400" />
            গড় লাভের হার
          </p>
          <p className="mt-1 text-xl font-bold text-teal-700 tabular-nums">
            {kpi.avgMargin !== null ? `${kpi.avgMargin}%` : '—'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <TrendingUp className="h-3 w-3 text-slate-400" />
            গড় প্রতি লট লাভ
          </p>
          <p className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
            {kpi.avgProfit !== null ? formatBdtInt(kpi.avgProfit) : '—'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <AlertTriangle className="h-3 w-3 text-slate-400" />
            লস / কম লাভ সতর্কতা
          </p>
          <p
            className={`mt-1 text-xl font-bold tabular-nums ${
              kpi.lossCount > 0
                ? 'text-red-600'
                : kpi.alertCount > 0
                  ? 'text-amber-600'
                  : 'text-slate-900'
            }`}
          >
            {kpi.alertCount}টি
          </p>
        </div>
      </section>

      {/* 3. Wholesale Product Catalog & Private Cost/Profit Editor */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-slate-900">
              পাইকারি পণ্য, লুজ/বস্তা/প্যাকেট ও গোপন হিসাব
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              প্রতিটি পণ্যে একাধিক লুজ বস্তা, প্যাকেট বা জার যোগ করে কেনা খরচ ও সর্বনিম্ন লাভজনক দাম নির্ধারণ করুন।
            </p>
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                <span className="text-[11px] text-slate-600 whitespace-nowrap">লক্ষ্য লাভ %:</span>
                <input
                  type="number"
                  min="0"
                  max="90"
                  step="0.5"
                  value={globalMinPct}
                  onChange={(e) => setGlobalMinPct(e.target.value)}
                  className="w-14 h-7 px-1.5 text-xs font-semibold bg-white border border-slate-200 rounded tabular-nums"
                />
                <button
                  type="button"
                  onClick={applyGlobalMinProfitPct}
                  className="h-7 px-2.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium rounded cursor-pointer whitespace-nowrap"
                >
                  সব লটে সেট
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowAddProduct((v) => !v)}
                className="h-9 px-3 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                নতুন পণ্য
              </button>
            </div>
          )}
        </div>

        {/* Add Standalone Wholesale Product Form */}
        {showAddProduct && canEdit && (
          <form
            onSubmit={handleAddStandaloneProduct}
            className="p-3.5 bg-teal-50/70 border border-teal-200 rounded-xl grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
          >
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-medium text-teal-900 mb-1">পণ্যের নাম</label>
              <input
                type="text"
                required
                value={newProdName}
                onChange={(e) => setNewProdName(e.target.value)}
                placeholder="যেমন: কালিজিরা চাল"
                className="w-full h-9 px-3 text-xs bg-white border border-teal-200 rounded-lg"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium text-teal-900 mb-1">ক্যাটাগরি</label>
              <input
                type="text"
                list="ws-categories"
                value={newProdCategory}
                onChange={(e) => setNewProdCategory(e.target.value)}
                placeholder="চাল | RICE"
                className="w-full h-9 px-3 text-xs bg-white border border-teal-200 rounded-lg"
              />
              <datalist id="ws-categories">
                {SUGGESTED_CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium text-teal-900 mb-1">সাবটাইটেল (ঐচ্ছিক)</label>
              <input
                type="text"
                value={newProdSubtitle}
                onChange={(e) => setNewProdSubtitle(e.target.value)}
                placeholder="ফুল ফাইবার / হাফ ফাইবার"
                className="w-full h-9 px-3 text-xs bg-white border border-teal-200 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2 flex gap-1.5">
              <button
                type="submit"
                className="flex-1 h-9 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                যোগ করুন
              </button>
              <button
                type="button"
                onClick={() => setShowAddProduct(false)}
                className="h-9 px-2.5 bg-white border border-slate-200 text-slate-600 text-xs rounded-lg cursor-pointer"
              >
                বাতিল
              </button>
            </div>
          </form>
        )}

        {/* Search & Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="পণ্য বা প্যাক খুঁজুন..."
              className="w-full h-9 pl-9 pr-3 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-600"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg"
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
            শুধু সক্রিয় ({kpi.activeProducts})
          </label>
        </div>

        {/* Grouped Product Cards */}
        {groupedFiltered.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
            কোনো পাইকারি পণ্য পাওয়া যায়নি। উপরের “FONY BAZAR তালিকা লোড” বাটনে ক্লিক করুন।
          </div>
        ) : (
          <div className="space-y-6">
            {groupedFiltered.map(([catName, catRows]) => (
              <div key={catName} className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                  <h4 className="text-xs font-bold text-slate-800 tracking-wide">
                    {/অন্যান্য/.test(catName) ? '🌿' : '🌾'} {catName}
                  </h4>
                  <span className="text-[11px] text-slate-500 tabular-nums">{catRows.length}টি পণ্য</span>
                </div>

                <div className="space-y-3">
                  {catRows.map((row) => {
                    const packs = Array.isArray(row.rule.packs) ? row.rule.packs : [];
                    const retailSpec = row.product ? parseProductMoqSpec(row.product) : null;
                    return (
                      <div
                        key={row.productId}
                        className={`rounded-xl border transition-colors ${
                          row.rule.enabled
                            ? 'bg-white border-teal-200 shadow-2xs'
                            : 'bg-slate-50/60 border-slate-200 opacity-75'
                        }`}
                      >
                        {/* Product header */}
                        <div className="p-3 sm:px-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              disabled={!canEdit}
                              checked={row.rule.enabled}
                              onChange={(e) => updateRule(row, { enabled: e.target.checked })}
                              className="h-4 w-4 mt-0.5 accent-teal-700 rounded cursor-pointer shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-semibold text-slate-900">{row.name}</p>
                                {row.rule.subtitle && (
                                  <span className="px-2 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 rounded">
                                    {row.rule.subtitle}
                                  </span>
                                )}
                                {retailSpec && (
                                  <span className="text-[11px] text-slate-500 tabular-nums">
                                    খুচরা ৳{formatNumberBn(retailSpec.unitPrice)}/{retailSpec.unitLabelBn}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => addPackToRule(row)}
                                className="h-7.5 px-2.5 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" />
                                লুজ / প্যাক যোগ
                              </button>
                            )}
                            {canEdit && row.isStandalone && (
                              <button
                                type="button"
                                onClick={() => removeStandaloneRule(row.productId)}
                                title="পণ্য মুছে ফেলুন"
                                className="h-7.5 w-7.5 inline-flex items-center justify-center text-slate-400 hover:text-red-600 border border-slate-200 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Pack / Lot Rows */}
                        <div className="p-3 sm:px-4 space-y-2.5">
                          {packs.length === 0 ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 bg-slate-50 rounded-lg p-3">
                              <span>
                                এখনো লুজ/বস্তা/প্যাকেট সেট করা হয়নি (ডিফল্ট: ৳{formatNumberBn(row.rule.wholesalePrice)}/{unitLabelBn(row.rule.unit)}, মিনিমাম {formatNumberBn(row.rule.minQty)})
                              </span>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => addPackToRule(row)}
                                  className="text-teal-700 font-semibold hover:underline cursor-pointer"
                                >
                                  + প্রথম লট/বস্তা তৈরি করুন
                                </button>
                              )}
                            </div>
                          ) : (
                            packs.map((pk) => {
                              const margin = computeWholesaleMargin({
                                sellingPrice: pk.sellingPrice,
                                costPrice: pk.costPrice,
                                minProfitPrice: pk.minProfitPrice,
                                minProfitPercent: pk.minProfitPercent,
                                packQty: pk.packQty,
                              });
                              const uLabel = unitLabelBn(pk.unit);
                              return (
                                <div
                                  key={pk.id}
                                  className={`rounded-xl border p-3 space-y-2.5 ${
                                    margin.status === 'loss'
                                      ? 'bg-red-50/50 border-red-200'
                                      : margin.status === 'thin'
                                        ? 'bg-amber-50/50 border-amber-200'
                                        : 'bg-slate-50/70 border-slate-200'
                                  }`}
                                >
                                  {/* Row 1: Pack label, type, qty, unit */}
                                  <div className="grid grid-cols-12 gap-2 items-center">
                                    <div className="col-span-12 sm:col-span-5 flex items-center gap-2">
                                      <input
                                        type="checkbox"
                                        disabled={!canEdit}
                                        checked={pk.enabled !== false}
                                        onChange={(e) =>
                                          updatePack(row, pk.id, { enabled: e.target.checked })
                                        }
                                        className="h-3.5 w-3.5 accent-teal-700 rounded shrink-0"
                                      />
                                      <input
                                        type="text"
                                        disabled={!canEdit}
                                        value={pk.label}
                                        onChange={(e) =>
                                          updatePack(row, pk.id, { label: e.target.value })
                                        }
                                        placeholder="যেমন: ৩০ কেজি লুজ বস্তা"
                                        className="w-full h-8 px-2.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                                      />
                                    </div>
                                    <select
                                      disabled={!canEdit}
                                      value={pk.packType}
                                      onChange={(e) =>
                                        updatePack(row, pk.id, {
                                          packType: e.target.value as WholesalePackType,
                                        })
                                      }
                                      className="col-span-5 sm:col-span-3 h-8 px-2 text-xs bg-white border border-slate-200 rounded-lg"
                                    >
                                      {PACK_TYPE_OPTIONS.map((pt) => (
                                        <option key={pt} value={pt}>
                                          {WHOLESALE_PACK_TYPE_LABELS[pt]}
                                        </option>
                                      ))}
                                    </select>
                                    <div className="col-span-6 sm:col-span-3 flex items-center gap-1">
                                      <input
                                        type="number"
                                        min="0.05"
                                        step="any"
                                        disabled={!canEdit}
                                        value={pk.packQty}
                                        onChange={(e) =>
                                          updatePack(row, pk.id, {
                                            packQty: Math.max(0.05, Number(e.target.value) || 1),
                                          })
                                        }
                                        className="w-full h-8 px-2 text-xs font-semibold bg-white border border-slate-200 rounded-lg tabular-nums"
                                        title="লটের পরিমাণ"
                                      />
                                      <select
                                        disabled={!canEdit}
                                        value={pk.unit}
                                        onChange={(e) =>
                                          updatePack(row, pk.id, {
                                            unit: e.target.value as MoqUnit,
                                          })
                                        }
                                        className="h-8 px-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                                      >
                                        <option value="kg">কেজি</option>
                                        <option value="l">লিটার</option>
                                        <option value="pcs">পিস</option>
                                      </select>
                                    </div>
                                    <div className="col-span-1 flex justify-end">
                                      {canEdit && (
                                        <button
                                          type="button"
                                          onClick={() => removePack(row, pk.id)}
                                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                          title="লট মুছে ফেলুন"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  {/* Row 2: Selling Price (Public) vs Cost / Floor / Min % (Private) */}
                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                    <div>
                                      <label className="block text-[10px] font-medium text-teal-800 mb-0.5">
                                        বিক্রি দাম (৳) · পাবলিক
                                      </label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        disabled={!canEdit}
                                        value={pk.sellingPrice}
                                        onChange={(e) =>
                                          updatePack(row, pk.id, {
                                            sellingPrice: Math.max(0, Number(e.target.value) || 0),
                                          })
                                        }
                                        className="w-full h-8 px-2.5 text-xs font-bold text-slate-900 bg-white border border-teal-300 rounded-lg tabular-nums focus:outline-none focus:border-teal-600"
                                      />
                                      <p className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                                        ৳{formatNumberBn(margin.unitSellingPrice)}/{uLabel}
                                      </p>
                                    </div>

                                    <div>
                                      <label className="flex items-center gap-1 text-[10px] font-medium text-slate-600 mb-0.5">
                                        <Lock className="h-2.5 w-2.5" />
                                        কেনা/উৎপাদন (৳) · গোপন
                                      </label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        disabled={!canEdit}
                                        placeholder="খরচ বসান"
                                        value={pk.costPrice ?? ''}
                                        onChange={(e) =>
                                          updatePack(row, pk.id, {
                                            costPrice:
                                              e.target.value === ''
                                                ? undefined
                                                : Math.max(0, Number(e.target.value) || 0),
                                          })
                                        }
                                        className="w-full h-8 px-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:border-slate-600"
                                      />
                                      <p className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                                        {margin.unitCostPrice !== null
                                          ? `৳${formatNumberBn(margin.unitCostPrice)}/${uLabel}`
                                          : 'AI কখনো জানবে না'}
                                      </p>
                                    </div>

                                    <div>
                                      <label className="block text-[10px] font-medium text-slate-600 mb-0.5">
                                        সর্বনিম্ন দাম (৳) · ঐচ্ছিক
                                      </label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        disabled={!canEdit}
                                        placeholder={
                                          margin.minSafePrice !== null
                                            ? `অটো ৳${margin.minSafePrice}`
                                            : 'ফ্লোর'
                                        }
                                        value={pk.minProfitPrice ?? ''}
                                        onChange={(e) =>
                                          updatePack(row, pk.id, {
                                            minProfitPrice:
                                              e.target.value === ''
                                                ? undefined
                                                : Math.max(0, Number(e.target.value) || 0),
                                          })
                                        }
                                        className="w-full h-8 px-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg tabular-nums"
                                      />
                                      <p className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                                        {margin.minSafePrice !== null && margin.hasCost
                                          ? `সর্বনিম্ন লাভ: ${formatBdtInt(margin.minSafeProfit ?? 0)}`
                                          : 'কত নিচে লস'}
                                      </p>
                                    </div>

                                    <div>
                                      <label className="block text-[10px] font-medium text-slate-600 mb-0.5">
                                        সর্বনিম্ন লাভ %
                                      </label>
                                      <input
                                        type="number"
                                        min="0"
                                        max="90"
                                        step="0.5"
                                        disabled={!canEdit}
                                        placeholder="যেমন: 8"
                                        value={pk.minProfitPercent ?? ''}
                                        onChange={(e) =>
                                          updatePack(row, pk.id, {
                                            minProfitPercent:
                                              e.target.value === ''
                                                ? undefined
                                                : Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                                          })
                                        }
                                        className="w-full h-8 px-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg tabular-nums"
                                      />
                                      <p className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                                        {margin.roomToDiscount !== null && margin.roomToDiscount >= 0
                                          ? `ছাড় সুযোগ: ${formatBdtInt(margin.roomToDiscount)}`
                                          : margin.roomToDiscount !== null
                                            ? `কম: ${formatBdtInt(Math.abs(margin.roomToDiscount))}`
                                            : 'ঐচ্ছিক'}
                                      </p>
                                    </div>
                                  </div>

                                  {/* Row 3: Live Profit Status Strip */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 text-[11px] tabular-nums">
                                    {margin.status === 'unset' ? (
                                      <span className="text-slate-500">
                                        কেনা/উৎপাদন খরচ বসালেই লাভ, মার্জিন % ও সর্বনিম্ন লাভজনক দাম দেখাবে।
                                      </span>
                                    ) : margin.status === 'loss' ? (
                                      <span className="font-bold text-red-700 inline-flex items-center gap-1">
                                        <AlertTriangle className="h-3.5 w-3.5" />
                                        লস হচ্ছে! {formatBdtInt(margin.profitAmount!)} ({margin.marginPercent}%) — কেনা দাম {formatBdtInt(margin.breakEvenPrice!)}
                                      </span>
                                    ) : margin.status === 'thin' ? (
                                      <span className="font-semibold text-amber-800 inline-flex items-center gap-1">
                                        <AlertTriangle className="h-3.5 w-3.5" />
                                        কম লাভ: +{formatBdtInt(margin.profitAmount!)} ({margin.marginPercent}% মার্জিন · {margin.markupPercent}% মার্কআপ) — সর্বনিম্ন লক্ষ্য {formatBdtInt(margin.minSafePrice!)}
                                      </span>
                                    ) : (
                                      <span className="font-semibold text-emerald-800 inline-flex items-center gap-1">
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        লাভ: +{formatBdtInt(margin.profitAmount!)} ({margin.marginPercent}% মার্জিন · {margin.markupPercent}% মার্কআপ)
                                      </span>
                                    )}

                                    {margin.hasCost && margin.minSafePrice !== null && (
                                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 font-medium">
                                        সর্বনিম্ন দিলেও লাভ: {formatBdtInt(margin.minSafePrice)} (খরচ {formatBdtInt(margin.breakEvenPrice!)})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })
                          )}

                          {/* Optional note */}
                          <input
                            type="text"
                            disabled={!canEdit}
                            value={row.rule.deliveryNote || ''}
                            onChange={(e) => updateRule(row, { deliveryNote: e.target.value })}
                            placeholder="বিশেষ নোট (ঐচ্ছিক — পাবলিক রিপ্লাইতে দেখাবে)"
                            className="w-full h-8 px-2.5 text-[11px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Collapsible Courier Point-Delivery Config */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowCouriers((v) => !v)}
          className="w-full p-4 flex items-center justify-between gap-2 text-left hover:bg-slate-50 cursor-pointer"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Truck className="h-4 w-4 text-teal-700" />
              পাইকারি কুরিয়ার চার্জ (পয়েন্ট ডেলিভারি)
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              সুন্দরবন, স্টেডফাস্ট ও অন্যান্য পয়েন্ট ডেলিভারি সেটিংস
            </p>
          </div>
          {showCouriers ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {showCouriers && (
          <div className="p-4 pt-2 border-t border-slate-100 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {draft.couriers.map((courier) => (
                <div
                  key={courier.id}
                  className={`rounded-xl border p-3.5 space-y-2.5 ${
                    courier.enabled ? 'bg-slate-50/70 border-teal-200' : 'bg-slate-50/40 border-slate-200 opacity-65'
                  }`}
                >
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={courier.enabled}
                      onChange={(e) => updateCourier(courier.id, { enabled: e.target.checked })}
                      className="h-4 w-4 accent-teal-700 rounded"
                    />
                    {courier.label}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      disabled={!canEdit}
                      value={courier.chargeType}
                      onChange={(e) =>
                        updateCourier(courier.id, {
                          chargeType: e.target.value as 'flat' | 'per_kg',
                        })
                      }
                      className="h-8.5 px-2 text-xs bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="flat">ফ্ল্যাট (৳)</option>
                      <option value="per_kg">প্রতি কেজি</option>
                    </select>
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
                      className="h-8.5 px-2.5 text-xs font-bold tabular-nums bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={courier.note}
                    onChange={(e) => updateCourier(courier.id, { note: e.target.value })}
                    className="w-full h-8 px-2.5 text-[11px] bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              ))}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                সাধারণ নিয়ম / নোট
              </label>
              <textarea
                rows={2}
                disabled={!canEdit}
                value={draft.headerNote}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, headerNote: e.target.value }));
                  setDirty(true);
                }}
                className="w-full p-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-600"
              />
            </div>
          </div>
        )}
      </section>

      {/* 5. Live Public Auto-Reply Preview */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-teal-700" />
              লাইভ পাবলিক প্রিভিউ (AI / কাস্টমার যা দেখবে)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
              <Lock className="h-3 w-3 text-emerald-700" />
              এখানে কোনো কেনা খরচ, লাভ বা সর্বনিম্ন দাম নেই — শুধু পাইকারি বিক্রয় তালিকা।
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyPreview()}
            className={`h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
              copied ? 'bg-emerald-600 text-white' : 'bg-slate-900 hover:bg-slate-800 text-white'
            }`}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'কপি হয়েছে!' : 'মূল্য তালিকা কপি'}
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
            placeholder="যেমন: লাল মুড়ি পাইকারি কত? বা ২ বস্তা কাউনের চাল কত?"
            className="flex-1 h-9 px-3 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          {testQuery && (
            <button
              type="button"
              onClick={() => setTestQuery('')}
              className="h-9 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs rounded-lg inline-flex items-center gap-1 cursor-pointer"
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
