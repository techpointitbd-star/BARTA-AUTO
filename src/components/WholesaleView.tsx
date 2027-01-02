import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  Product,
  ProfitLossConfig,
  StoreSettings,
  UserRole,
  WholesaleConfig,
  WholesaleCourierOption,
  WholesalePackOption,
  WholesalePackType,
  WholesaleProductRule,
} from '../types';
import { getDhakaDateKey } from '../utils/profitLoss';
import {
  auditAllCostConflicts,
  detectCostMismatch,
  resolveUniversalUnitCost,
} from '../utils/costIntegrity';
import { apiFetch } from '../utils/api';
import { BulkActionDock } from './BulkActionDock';
import { formatNumberBn, parseProductMoqSpec, type MoqUnit } from '../utils/productPricing';
import {
  WHOLESALE_PACK_TYPE_LABELS,
  buildFonyBazarWholesalePreset,
  buildWholesaleCatalogReply,
  computeWholesaleMargin,
  formatBdtInt,
  normalizeWholesaleConfig,
  resolveWholesaleBaseUnitPrice,
  unitLabelBn,
} from '../utils/wholesale';

interface WholesaleViewProps {
  products: Product[];
  settings: StoreSettings;
  wholesaleConfig: WholesaleConfig;
  financeConfig?: ProfitLossConfig;
  userRole: UserRole;
  onUpdateUniversalCost?: (input: {
    costKey: string;
    unitCost: number;
    effectiveDate?: string;
    baselineCost?: number;
    note?: string;
  }) => Promise<boolean>;
  onNavigateCosting?: () => void;
  onWholesaleSaved: (
    next: WholesaleConfig,
    auditEntry?: import('../types').AuditLogEntry
  ) => Promise<{ ok: boolean; error?: string } | boolean | void> | void;
}

type WorkspaceTab = 'catalog' | 'ai_courier';

const SAMPLE_QUESTIONS = [
  'পাইকারি দাম তালিকা দিন',
  'লাল মুড়ি পাইকারি কত?',
  'লাল মুড়ি আর কাউনের চাল পাইকারি কত?',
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

const QUICK_PACK_PRESETS: Array<{
  label: string;
  packType: WholesalePackType;
  packQty: number;
  unit: MoqUnit;
}> = [
  { label: '৫ কেজি', packType: 'kg', packQty: 5, unit: 'kg' },
  { label: '১০ কেজি', packType: 'kg', packQty: 10, unit: 'kg' },
  { label: '১৫ কেজি', packType: 'kg', packQty: 15, unit: 'kg' },
  { label: '২০ কেজি', packType: 'kg', packQty: 20, unit: 'kg' },
  { label: '২৫ কেজি লুজ বস্তা', packType: 'loose_sack', packQty: 25, unit: 'kg' },
  { label: '৩০ কেজি লুজ বস্তা', packType: 'loose_sack', packQty: 30, unit: 'kg' },
  { label: '৫০ কেজি বস্তা', packType: 'sack', packQty: 50, unit: 'kg' },
  { label: '২৫ কেজি (১ কেজি প্যাকেট)', packType: 'packet', packQty: 25, unit: 'kg' },
  { label: '২০ লিটার জার (লুজ)', packType: 'jar_loose', packQty: 20, unit: 'l' },
  { label: '১০ কেজি জার (লুজ)', packType: 'jar_loose', packQty: 10, unit: 'kg' },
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
  financeConfig,
  userRole,
  onUpdateUniversalCost,
  onNavigateCosting,
  onWholesaleSaved,
}: WholesaleViewProps) {
  const canEdit = userRole === 'owner' || userRole === 'admin';
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('catalog');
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
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const [showAddProduct, setShowAddProduct] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdCategory, setNewProdCategory] = useState('চাল | RICE');
  const [newProdSubtitle, setNewProdSubtitle] = useState('');
  const [globalMinPct, setGlobalMinPct] = useState('8');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkMinPct, setBulkMinPct] = useState('8');
  const [bulkPriceMode, setBulkPriceMode] = useState<'pct_add' | 'pct_sub' | 'fix_add' | 'fix_sub'>('pct_add');
  const [bulkPriceValue, setBulkPriceValue] = useState('');
  const [pushingCostPackId, setPushingCostPackId] = useState<string | null>(null);
  const [editingLocalCostPackIds, setEditingLocalCostPackIds] = useState<Set<string>>(() => new Set());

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
        name: (prod?.name || r.productName || 'পণ্য').trim(),
        category: (prod?.category || r.category || 'অন্যান্য পণ্য').trim(),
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
      return `${row.name} ${row.category} ${row.rule.subtitle || ''} ${
        row.rule.packs?.map((p) => p.label).join(' ') || ''
      }`
        .toLowerCase()
        .includes(q);
    });
  }, [allRows, onlyActive, categoryFilter, search]);

  const groupedFiltered = useMemo(() => {
    const groups = new Map<string, typeof filteredRows>();
    for (const r of filteredRows) {
      const key = r.category || 'অন্যান্য পণ্য';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }
    return Array.from(groups.entries());
  }, [filteredRows]);

  const todayKey = useMemo(() => getDhakaDateKey(new Date()), []);

  const costAudit = useMemo(
    () =>
      auditAllCostConflicts({
        products,
        financeConfig,
        wholesaleConfig: draft,
        targetDate: todayKey,
      }),
    [products, financeConfig, draft, todayKey]
  );

  const wholesaleConflictEntries = useMemo(
    () =>
      costAudit.entries.filter(
        (e) =>
          e.type === 'wholesale_mismatch' || e.type === 'missing_universal_from_wholesale'
      ),
    [costAudit.entries]
  );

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
      const uni = resolveUniversalUnitCost(financeConfig, row.productId, row.name, todayKey);
      const packs =
        Array.isArray(row.rule.packs) && row.rule.packs.length > 0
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
        const effectiveCost =
          uni.hasUniversalCost && pk.packQty > 0
            ? Math.round(uni.unitCost * pk.packQty * 100) / 100
            : pk.costPrice;
        const m = computeWholesaleMargin({
          sellingPrice: pk.sellingPrice,
          costPrice: effectiveCost,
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
  }, [allRows, financeConfig, todayKey]);

  const handleSave = useCallback(async () => {
    if (!canEdit || saving) return;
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
        cloudRes === false ||
        (typeof cloudRes === 'object' && cloudRes !== null && cloudRes.ok === false);
      if (cloudFailed) {
        const reason =
          typeof cloudRes === 'object' && cloudRes !== null && cloudRes.error
            ? ` (${cloudRes.error})`
            : '';
        setErrorMsg(`পাইকারি তালিকা সেভ করতে সমস্যা হয়েছে${reason}`);
      } else {
        setStatusMsg('পাইকারি তালিকা, দাম ও AI রিপ্লাই সেটিংস সেভ হয়েছে।');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  }, [canEdit, saving, draft, onWholesaleSaved]);

  // Ctrl+S / Cmd+S keyboard shortcut to save immediately
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (canEdit && dirty) {
          e.preventDefault();
          void handleSave();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canEdit, dirty, handleSave]);

  function toggleExpanded(productId: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }

  function expandAll() {
    setExpandedIds(new Set(filteredRows.map((r) => r.productId)));
  }

  function collapseAll() {
    setExpandedIds(new Set());
  }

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
      items[idx] = { ...items[idx], ...patch, productId: row.productId };
      return { ...prev, items };
    });
    setDirty(true);
    setStatusMsg(null);
  }

  const allFilteredSelected =
    filteredRows.length > 0 && filteredRows.every((r) => selectedIds.has(r.productId));

  function toggleSelectRow(productId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }

  function toggleSelectCategory(catRows: typeof filteredRows) {
    const allInCat = catRows.length > 0 && catRows.every((r) => selectedIds.has(r.productId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const r of catRows) {
        if (allInCat) next.delete(r.productId);
        else next.add(r.productId);
      }
      return next;
    });
  }

  function toggleSelectAllFiltered() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const r of filteredRows) next.delete(r.productId);
      } else {
        for (const r of filteredRows) next.add(r.productId);
      }
      return next;
    });
  }

  function applyBulkWholesaleMutation(
    mutator: (rule: WholesaleProductRule, row: (typeof allRows)[number]) => WholesaleProductRule,
    message: string
  ) {
    if (!canEdit || selectedIds.size === 0) return;
    const chosenRows = allRows.filter((r) => selectedIds.has(r.productId));
    setDraft((prev) => {
      let cur = { ...prev, items: [...prev.items] };
      for (const row of chosenRows) {
        const { items, idx } = ensureRuleInDraft(cur, row);
        items[idx] = mutator(items[idx], row);
        cur = { ...cur, items };
      }
      return cur;
    });
    setDirty(true);
    setStatusMsg(`${formatNumberBn(chosenRows.length)}টি পণ্য · ${message} (সেভ করতে “সেভ করুন” ক্লিক করুন)`);
  }

  function handleBulkSyncUniversalCost() {
    if (!canEdit || selectedIds.size === 0 || !financeConfig) return;
    applyBulkWholesaleMutation((rule, row) => {
      const uni = resolveUniversalUnitCost(financeConfig, row.productId, row.name, todayKey);
      if (!uni.hasUniversalCost) return rule;
      const packs = Array.isArray(rule.packs)
        ? rule.packs.map((pk) => ({
            ...pk,
            // Clear duplicate local override so pack always inherits live from Costing & Sourcing
            costPrice: undefined,
          }))
        : [];
      return { ...rule, costPrice: undefined, packs };
    }, 'কস্টিং ও সোর্সিংয়ের সাথে অটো-সিঙ্ক হয়েছে');
  }

  function handleClearAllMismatchedLocalCosts() {
    if (!canEdit || !financeConfig) return;
    let clearedCount = 0;
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((rule) => {
        const uni = resolveUniversalUnitCost(
          financeConfig,
          rule.productId,
          rule.productName,
          todayKey
        );
        if (!uni.hasUniversalCost) return rule;
        const packs = Array.isArray(rule.packs)
          ? rule.packs.map((pk) => {
              if (pk.costPrice && pk.costPrice > 0) {
                clearedCount++;
                return { ...pk, costPrice: undefined };
              }
              return pk;
            })
          : rule.packs;
        const hadRuleCost = typeof rule.costPrice === 'number' && rule.costPrice > 0;
        if (hadRuleCost) clearedCount++;
        return {
          ...rule,
          ...(hadRuleCost ? { costPrice: undefined } : {}),
          packs,
        };
      }),
    }));
    if (clearedCount > 0) {
      setDirty(true);
      setErrorMsg(null);
      setStatusMsg(
        `${formatNumberBn(clearedCount)}টি লটের আলাদা লোকাল খরচ সরিয়ে কস্টিং ও সোর্সিংয়ের সাথে অটো-সিঙ্ক করা হয়েছে। স্থায়ী করতে “সেভ করুন” ক্লিক করুন।`
      );
    }
  }

  async function handlePushPackCostToUniversal(
    row: { productId: string; name: string; category: string; rule: WholesaleProductRule; product?: Product | null },
    pk: WholesalePackOption
  ) {
    if (!canEdit || !onUpdateUniversalCost || !pk.costPrice || pk.costPrice <= 0 || pk.packQty <= 0) {
      return;
    }
    const perUnitCost = Math.round((pk.costPrice / pk.packQty) * 100) / 100;
    const costKey = row.product?.id || row.productId;
    setPushingCostPackId(pk.id);
    setErrorMsg(null);
    try {
      const ok = await onUpdateUniversalCost({
        costKey,
        unitCost: perUnitCost,
        effectiveDate: todayKey,
        note: `হোলসেল (${pk.label}) থেকে সিঙ্ক`,
      });
      if (!ok) {
        setErrorMsg('কস্টিং ও সোর্সিংয়ে রেট আপডেট করা যায়নি।');
        return;
      }
      // Clear local duplicate override so future updates flow exclusively from Costing & Sourcing
      updatePack(row, pk.id, { costPrice: undefined });
      setEditingLocalCostPackIds((prev) => {
        const next = new Set(prev);
        next.delete(pk.id);
        return next;
      });
      setStatusMsg(
        `“${row.name}”-এর কেনামূল্য ৳${formatNumberBn(perUnitCost)}/${unitLabelBn(pk.unit)} কস্টিং ও সোর্সিংয়ে আপডেট হয়েছে।`
      );
    } finally {
      setPushingCostPackId(null);
    }
  }

  function addPackToRule(
    row: { productId: string; name: string; category: string; rule: WholesaleProductRule },
    preset?: { label: string; packType: WholesalePackType; packQty: number; unit: MoqUnit }
  ) {
    if (!canEdit) return;
    setDraft((prev) => {
      const { items, idx } = ensureRuleInDraft(prev, row);
      const curr = items[idx];
      const existingPacks = Array.isArray(curr.packs) ? [...curr.packs] : [];
      const unit: MoqUnit = preset?.unit || curr.unit || 'kg';
      const defaultQty = preset?.packQty || (unit === 'l' ? 20 : unit === 'pcs' ? 12 : 25);
      const defaultType: WholesalePackType =
        preset?.packType || (existingPacks.length === 0 ? 'loose_sack' : 'packet');
      const newPack: WholesalePackOption = {
        id: `pk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label:
          preset?.label ||
          (defaultType === 'loose_sack'
            ? `${formatNumberBn(defaultQty)} ${unitLabelBn(unit)} লুজ বস্তা`
            : `${formatNumberBn(defaultQty)} ${unitLabelBn(unit)} (১ কেজি প্যাকেট)`),
        packType: defaultType,
        packQty: defaultQty,
        unit,
        sellingPrice:
          curr.wholesalePrice > 0 && existingPacks.length === 0 ? curr.wholesalePrice : 0,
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
    setExpandedIds((prev) => new Set(prev).add(row.productId));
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

  function applyTargetPriceFromCost(
    row: { productId: string; name: string; category: string; rule: WholesaleProductRule },
    pack: WholesalePackOption,
    effectiveCost?: number
  ) {
    const cost =
      effectiveCost && effectiveCost > 0
        ? effectiveCost
        : resolveUniversalUnitCost(financeConfig, row.productId, row.name, todayKey).unitCost *
            (pack.packQty || 1) ||
          pack.costPrice ||
          0;
    if (!canEdit || cost <= 0) return;
    const pct = Math.max(
      1,
      Math.min(90, Number(pack.minProfitPercent ?? globalMinPct) || 8)
    );
    const suggested = Math.ceil(cost / (1 - pct / 100));
    updatePack(row, pack.id, { sellingPrice: suggested });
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
    setExpandedIds((prev) => new Set(prev).add(id));
    setNewProdName('');
    setNewProdSubtitle('');
    setShowAddProduct(false);
    setDirty(true);
    setStatusMsg(`“${cleanName}” যোগ হয়েছে — দাম ও খরচ বসিয়ে সেভ করুন।`);
  }

  function handleApplyFonyBazarPreset() {
    if (!canEdit) return;
    const next = buildFonyBazarWholesalePreset(products, draft);
    setDraft(next);
    setDirty(true);
    setStatusMsg('FONY BAZAR প্রিসেট (১২টি পণ্য · ১৭টি লট) লোড হয়েছে।');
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
    setStatusMsg(`সব লটে সর্বনিম্ন লাভের লক্ষ্য ${pct}% সেট হয়েছে।`);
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

  const previewReply = useMemo(() => {
    return (
      buildWholesaleCatalogReply(draft, products, {
        message: testQuery.trim(),
        shopName: settings.shopName,
        orderPhone: settings.orderPhone,
      }) ||
      (draft.enabled
        ? 'এখনো কোনো পণ্য পাইকারিতে চালু করা হয়নি। “পণ্য ও দাম” ট্যাব থেকে পণ্য চালু করুন।'
        : 'AI পাইকারি উত্তর বর্তমানে বন্ধ আছে। উপরের সুইচটি চালু করলে AI সরাসরি এই তালিকা থেকে উত্তর দেবে।')
    );
  }, [draft, products, testQuery, settings.shopName, settings.orderPhone]);

  async function handleCopyPreview() {
    const ok = await copyTextSafe(previewReply);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2400);
    }
  }

  return (
    <div className="space-y-4">
      {/* Feedback banners */}
      {errorMsg && (
        <div className="flex items-center gap-2.5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-xs sm:text-sm text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{errorMsg}</span>
        </div>
      )}
      {statusMsg && (
        <div className="flex items-center gap-2.5 px-4 py-2.5 bg-teal-50 border border-teal-200 rounded-xl text-xs sm:text-sm text-teal-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
          <span className="flex-1">{statusMsg}</span>
        </div>
      )}
      {/* 1. Minimalist Top Header & Actions */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-slate-900 tracking-tight">
            পাইকারি / হোলসেল
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>লুজ, বস্তা, প্যাকেট ও জার দাম নির্ধারণ · হিসাবের জন্য নিচের ফ্লোটিং ক্যালকুলেটরে “হোলসেল” বেছে নিন</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-slate-600">
              <Lock className="h-3 w-3" />
              কেনা খরচ ও লাভ সম্পূর্ণ গোপন
            </span>
            {dirty && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-amber-700">অসংরক্ষিত পরিবর্তন</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* AI Auto-reply Switch */}
          <button
            type="button"
            role="switch"
            aria-checked={draft.enabled}
            disabled={!canEdit}
            onClick={() => {
              if (!canEdit) return;
              setDraft((prev) => ({ ...prev, enabled: !prev.enabled }));
              setDirty(true);
            }}
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
              draft.enabled
                ? 'bg-teal-50 border-teal-200 text-teal-900'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
            title="চালু থাকলে কাস্টমার পাইকারি জানতে চাইলে AI সরাসরি এই তালিকা থেকে উত্তর দেবে"
          >
            <span
              className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                draft.enabled ? 'bg-teal-700' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                  draft.enabled ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span>{draft.enabled ? 'AI উত্তর চালু' : 'AI উত্তর বন্ধ'}</span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={handleApplyFonyBazarPreset}
              className="h-9 px-3 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              প্রিসেট লোড
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className={`h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                dirty
                  ? 'bg-teal-700 hover:bg-teal-800 text-white'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}
            </button>
          )}
        </div>
      </header>

      {/* 2. Quiet Unified Metric Strip (Single Elevation) */}
      <section className="bg-slate-200/70 border border-slate-200 rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4 gap-px">
        <div className="bg-white px-4 py-3">
          <p className="text-[11px] text-slate-500">সক্রিয় পণ্য</p>
          <p className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
            {kpi.activeProducts}
            <span className="text-xs font-normal text-slate-500 ml-1.5">
              ({kpi.activeLots} লট)
            </span>
          </p>
        </div>
        <div className="bg-white px-4 py-3">
          <p className="text-[11px] text-slate-500">গড় লাভের হার</p>
          <p className="mt-0.5 text-lg font-semibold text-teal-800 tabular-nums">
            {kpi.avgMargin !== null ? `${kpi.avgMargin}%` : '—'}
          </p>
        </div>
        <div className="bg-white px-4 py-3">
          <p className="text-[11px] text-slate-500">গড় প্রতি লট লাভ</p>
          <p className="mt-0.5 text-lg font-semibold text-emerald-800 tabular-nums">
            {kpi.avgProfit !== null ? formatBdtInt(kpi.avgProfit) : '—'}
          </p>
        </div>
        <div className="bg-white px-4 py-3">
          <p className="text-[11px] text-slate-500">লস / কম লাভ</p>
          <p
            className={`mt-0.5 text-lg font-semibold tabular-nums ${
              kpi.lossCount > 0
                ? 'text-red-700'
                : kpi.alertCount > 0
                  ? 'text-amber-700'
                  : 'text-slate-900'
            }`}
          >
            {kpi.alertCount}টি
          </p>
        </div>
      </section>

      {/* Universal Cost Integrity Alert (Shown ONLY when a duplicate or mismatch exists) */}
      {wholesaleConflictEntries.length > 0 && (
        <div className="rounded-xl border border-amber-300/80 bg-amber-50 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="min-w-0 text-xs leading-relaxed">
              <p className="font-semibold text-amber-950">
                {costAudit.wholesaleMismatchCount > 0
                  ? `${formatNumberBn(costAudit.wholesaleMismatchCount)}টি লটে দুই রকম কেনামূল্য পাওয়া গেছে`
                  : `${formatNumberBn(wholesaleConflictEntries.length)}টি লটের খরচ কস্টিং ও সোর্সিংয়ে নেই`}
              </p>
              <p className="text-amber-900/85 text-[11px] mt-0.5">
                সব হিসাব নির্ভুল রাখতে কেনামূল্যের একমাত্র উৎস হিসেবে <strong>কস্টিং ও সোর্সিং</strong> ব্যবহার করা হয়। এক এক জায়গায় এক এক রেট থাকলে লাভ-ক্ষতি ও ক্যালকুলেটরে গরমিল হতে পারে।
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 pl-6 sm:pl-0">
            {canEdit && costAudit.wholesaleMismatchCount > 0 && (
              <button
                type="button"
                onClick={handleClearAllMismatchedLocalCosts}
                className="h-8 px-3 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                <span>সব কস্টিংয়ে সিঙ্ক</span>
              </button>
            )}
            {onNavigateCosting && (
              <button
                type="button"
                onClick={onNavigateCosting}
                className="h-8 px-3 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/70 text-amber-950 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <span>কস্টিং ও সোর্সিং</span>
                <ArrowUpRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* 3. Segmented Sub-Navigation */}
      <nav
        aria-label="পাইকারি সেকশন"
        className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-full sm:w-fit overflow-x-auto"
      >
        <button
          type="button"
          onClick={() => setActiveTab('catalog')}
          className={`h-8 px-3.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'catalog'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          পণ্য ও দাম
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ai_courier')}
          className={`h-8 px-3.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'ai_courier'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          কুরিয়ার ও AI প্রিভিউ
        </button>
      </nav>

      {/* Workspace 1: Minimalist Compact Wholesale Ledger */}
      {activeTab === 'catalog' && (
        <section className="space-y-3">
          {/* Compact Toolbar */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="পণ্য বা প্যাক খুঁজুন..."
                  className="w-full h-9 pl-8 pr-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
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
              <label className="h-9 px-3 inline-flex items-center gap-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyActive}
                  onChange={(e) => setOnlyActive(e.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-700 rounded"
                />
                শুধু সক্রিয়
              </label>
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex items-center gap-1.5 h-9 px-2 bg-white border border-slate-200 rounded-lg">
                  <span className="text-[11px] text-slate-500 whitespace-nowrap">লক্ষ্য লাভ</span>
                  <input
                    type="number"
                    min="0"
                    max="90"
                    step="0.5"
                    value={globalMinPct}
                    onChange={(e) => setGlobalMinPct(e.target.value)}
                    className="w-12 h-6 px-1 text-center text-xs font-semibold border border-slate-200 rounded tabular-nums"
                  />
                  <span className="text-[11px] text-slate-500">%</span>
                  <button
                    type="button"
                    onClick={applyGlobalMinProfitPct}
                    className="h-6 px-2 text-[11px] font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded whitespace-nowrap cursor-pointer"
                  >
                    সব লটে
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddProduct((v) => !v)}
                  className="h-9 px-3.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  নতুন পণ্য
                </button>
              </div>
            )}
          </div>

          {/* Inline Add Standalone Wholesale Product Form */}
          {showAddProduct && canEdit && (
            <form
              onSubmit={handleAddStandaloneProduct}
              className="p-3.5 bg-white border border-teal-200 rounded-xl grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
            >
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">পণ্যের নাম</label>
                <input
                  type="text"
                  required
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  placeholder="যেমন: কালিজিরা চাল"
                  className="w-full h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-600"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">ক্যাটাগরি</label>
                <input
                  type="text"
                  list="ws-categories"
                  value={newProdCategory}
                  onChange={(e) => setNewProdCategory(e.target.value)}
                  className="w-full h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-600"
                />
                <datalist id="ws-categories">
                  {SUGGESTED_CATEGORIES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  সাবটাইটেল (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={newProdSubtitle}
                  onChange={(e) => setNewProdSubtitle(e.target.value)}
                  placeholder="ফুল ফাইবার / হাফ ফাইবার"
                  className="w-full h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-600"
                />
              </div>
              <div className="sm:col-span-2 flex gap-1.5">
                <button
                  type="submit"
                  className="flex-1 h-9 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  যোগ করুন
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddProduct(false)}
                  className="h-9 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs rounded-lg cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
            </form>
          )}

          {/* Ledger Header / Quick Expand Toggle */}
          <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
            <span>
              মোট {filteredRows.length}টি পণ্য · যেকোনো পণ্যে ক্লিক করে দ্রুত দাম ও খরচ বদলান
            </span>
            {filteredRows.length > 0 && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={expandAll}
                  className="hover:text-slate-900 font-medium cursor-pointer"
                >
                  সব খুলুন
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={collapseAll}
                  className="hover:text-slate-900 font-medium cursor-pointer"
                >
                  সব গুছান
                </button>
              </div>
            )}
          </div>

          {/* Single-Elevation Minimalist Product Ledger */}
          {groupedFiltered.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl py-12 px-4 text-center space-y-3">
              <p className="text-sm font-medium text-slate-800">কোনো পাইকারি পণ্য পাওয়া যায়নি</p>
              <p className="text-xs text-slate-500">
                প্রিসেট লোড করে দ্রুত শুরু করুন অথবা নতুন পণ্য যোগ করুন।
              </p>
              {canEdit && (
                <button
                  type="button"
                  onClick={handleApplyFonyBazarPreset}
                  className="h-9 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                >
                  প্রিসেট লোড করুন
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
              {groupedFiltered.map(([catName, catRows]) => {
                const allCatSelected =
                  catRows.length > 0 && catRows.every((r) => selectedIds.has(r.productId));
                return (
                <div key={catName}>
                  {/* Category Sub-header with 1-click select all */}
                  <div className="px-4 py-2 bg-slate-50/90 border-b border-slate-100 flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      {canEdit && (
                        <input
                          type="checkbox"
                          checked={allCatSelected}
                          onChange={() => toggleSelectCategory(catRows)}
                          aria-label={`${catName} ক্যাটাগরির সব পণ্য সিলেক্ট করুন`}
                          className="h-3.5 w-3.5 accent-indigo-600 rounded cursor-pointer"
                        />
                      )}
                      <span className="text-xs font-semibold text-slate-700">{catName}</span>
                    </label>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {catRows.length}টি
                    </span>
                  </div>

                  {/* Product Rows */}
                  <div className="divide-y divide-slate-100">
                    {catRows.map((row) => {
                      const packs = Array.isArray(row.rule.packs) ? row.rule.packs : [];
                      const isExpanded = expandedIds.has(row.productId);
                      const retailSpec = row.product ? parseProductMoqSpec(row.product) : null;
                      const activePacks = packs.filter(
                        (pk) => pk.enabled !== false && pk.sellingPrice > 0
                      );

                      // Quick health status for collapsed summary line (Universal Costing FIRST)
                      const rowUni = resolveUniversalUnitCost(
                        financeConfig,
                        row.productId,
                        row.name,
                        todayKey
                      );
                      const rowConflicts = costAudit.byProductId.get(row.product?.id || row.productId) || [];
                      const rowHasMismatch = rowConflicts.some((c) => c.type === 'wholesale_mismatch');
                      let rowLoss = false;
                      let rowThin = false;
                      let rowProfitSummary = '';
                      for (const pk of activePacks) {
                        const effectiveCost =
                          rowUni.hasUniversalCost && pk.packQty > 0
                            ? Math.round(rowUni.unitCost * pk.packQty * 100) / 100
                            : pk.costPrice;
                        const m = computeWholesaleMargin({
                          sellingPrice: pk.sellingPrice,
                          costPrice: effectiveCost,
                          minProfitPrice: pk.minProfitPrice,
                          minProfitPercent: pk.minProfitPercent,
                          packQty: pk.packQty,
                        });
                        if (m.status === 'loss') rowLoss = true;
                        else if (m.status === 'thin') rowThin = true;
                        if (!rowProfitSummary && m.hasCost && m.profitAmount !== null) {
                          rowProfitSummary = `${m.profitAmount >= 0 ? '+' : ''}${formatBdtInt(m.profitAmount)}${
                            m.marginPercent !== null ? ` (${m.marginPercent}%)` : ''
                          }`;
                        }
                      }

                      const isSelected = selectedIds.has(row.productId);
                      return (
                        <div
                          key={row.productId}
                          className={
                            isSelected
                              ? 'bg-indigo-50/50'
                              : row.rule.enabled
                                ? 'bg-white'
                                : 'bg-slate-50/40'
                          }
                        >
                          {/* Compact Summary Row */}
                          <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2.5 hover:bg-slate-50/70 transition-colors">
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => toggleSelectRow(row.productId)}
                                  title={isSelected ? 'বাল্ক সিলেকশন বাদ দিন' : 'বাল্ক অ্যাকশনের জন্য সিলেক্ট করুন'}
                                  className={`h-5 px-1.5 mt-0.5 rounded-md border text-[10px] font-semibold cursor-pointer shrink-0 transition-colors ${
                                    isSelected
                                      ? 'bg-indigo-600 border-indigo-600 text-white'
                                      : 'bg-white border-slate-300 text-slate-400 hover:border-indigo-400 hover:text-indigo-600'
                                  }`}
                                >
                                  {isSelected ? '✓' : '+'}
                                </button>
                              )}
                              <input
                                type="checkbox"
                                disabled={!canEdit}
                                checked={row.rule.enabled}
                                onChange={(e) =>
                                  updateRule(row, { enabled: e.target.checked })
                                }
                                className="h-4 w-4 mt-0.5 accent-teal-700 rounded cursor-pointer shrink-0"
                                aria-label={`${row.name} পাইকারি চালু`}
                              />
                              <button
                                type="button"
                                onClick={() => toggleExpanded(row.productId)}
                                className="min-w-0 flex-1 text-left cursor-pointer group"
                              >
                                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                  <span
                                    className={`text-sm font-medium ${
                                      row.rule.enabled ? 'text-slate-900' : 'text-slate-500'
                                    } group-hover:text-teal-800`}
                                  >
                                    {row.name}
                                  </span>
                                  {row.rule.subtitle && (
                                    <span className="text-[11px] text-slate-500">
                                      {row.rule.subtitle}
                                    </span>
                                  )}
                                  {retailSpec && (
                                    <span className="text-[11px] text-slate-400 tabular-nums">
                                      · খুচরা ৳{formatNumberBn(retailSpec.unitPrice)}/{retailSpec.unitLabelBn}
                                    </span>
                                  )}
                                </div>

                                {!isExpanded && (() => {
                                  const derivedBaseRate = resolveWholesaleBaseUnitPrice(row.rule);
                                  const allowLoose = row.rule.allowLooseQty !== false;
                                  return (
                                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums truncate">
                                      {derivedBaseRate > 0 && (
                                        <span className="font-semibold text-teal-800 mr-2">
                                          বেস ৳{formatNumberBn(derivedBaseRate)}/{unitLabelBn(row.rule.unit)}
                                          {!allowLoose && (
                                            <span className="ml-1 text-[10px] font-medium text-amber-700">
                                              (লুজ বন্ধ)
                                            </span>
                                          )}
                                        </span>
                                      )}
                                      {activePacks.length > 0 ? (
                                        activePacks
                                          .map((pk) => `${pk.label} ${formatBdtInt(pk.sellingPrice)}`)
                                          .join('  ·  ')
                                      ) : row.rule.wholesalePrice > 0 ? (
                                        `ডিফল্ট ${formatBdtInt(row.rule.wholesalePrice)}/${unitLabelBn(row.rule.unit)} · মিনিমাম ${formatNumberBn(row.rule.minQty)}`
                                      ) : derivedBaseRate <= 0 ? (
                                        'দাম ও লট সেট করতে ক্লিক করুন'
                                      ) : null}
                                    </p>
                                  );
                                })()}
                              </button>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-6 sm:pl-0">
                              {/* Quiet Profit & Conflict Indicator */}
                              <div className="text-right text-xs tabular-nums min-w-[100px] flex flex-col items-end gap-0.5">
                                {rowLoss ? (
                                  <span className="font-semibold text-red-700 inline-flex items-center gap-1">
                                    <AlertTriangle className="h-3.5 w-3.5" />
                                    লস হচ্ছে
                                  </span>
                                ) : rowThin ? (
                                  <span className="font-medium text-amber-700 inline-flex items-center gap-1">
                                    <AlertTriangle className="h-3 w-3" />
                                    {rowProfitSummary || 'কম লাভ'}
                                  </span>
                                ) : rowProfitSummary ? (
                                  <span className="font-medium text-emerald-800">
                                    {rowProfitSummary}
                                  </span>
                                ) : (
                                  <span className="text-amber-700 text-[11px] font-medium">
                                    কস্টিং বাকি
                                  </span>
                                )}
                                {rowHasMismatch && (
                                  <span
                                    title="কস্টিং ও সোর্সিং ও হোলসেলের কেনামূল্য আলাদা — ক্লিক করে মিলিয়ে নিন"
                                    className="text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 inline-flex items-center gap-0.5"
                                  >
                                    <AlertTriangle className="h-2.5 w-2.5" />
                                    দুই রকম রেট
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => toggleExpanded(row.productId)}
                                  className="h-8 px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                >
                                  {isExpanded ? (
                                    <>
                                      <span>গুছান</span>
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    </>
                                  ) : (
                                    <>
                                      <span>এডিট</span>
                                      <ChevronRight className="h-3.5 w-3.5" />
                                    </>
                                  )}
                                </button>

                                {canEdit && row.isStandalone && (
                                  <button
                                    type="button"
                                    onClick={() => removeStandaloneRule(row.productId)}
                                    title="পণ্য মুছে ফেলুন"
                                    className="h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Expanded Flat Pack Editor */}
                          {isExpanded && (
                            <div className="px-4 pb-4 pt-2 bg-slate-50/70 border-t border-slate-100 space-y-3">
                              {/* Main Base Wholesale Rate & Flexible Loose Sale Controls */}
                              {(() => {
                                const smallestPack = activePacks
                                  .filter((pk) => pk.packQty > 0 && pk.sellingPrice > 0)
                                  .slice()
                                  .sort((a, b) => a.packQty - b.packQty)[0];
                                const packUnitRate = smallestPack
                                  ? Math.round((smallestPack.sellingPrice / smallestPack.packQty) * 100) / 100
                                  : 0;
                                const autoBaseRate = resolveWholesaleBaseUnitPrice({
                                  ...row.rule,
                                  baseUnitPrice: undefined,
                                });
                                const unitBn = unitLabelBn(row.rule.unit);
                                const allowLoose = row.rule.allowLooseQty !== false;
                                return (
                                  <div className="rounded-lg border border-teal-200/80 bg-white px-3 py-2.5 flex flex-wrap items-end gap-3">
                                    <div className="min-w-[165px]">
                                      <label className="block text-[10px] font-semibold text-teal-900 mb-1">
                                        মূল পাইকারি রেট (প্রতি {unitBn}, ৳)
                                      </label>
                                      <div className="flex items-center gap-1.5">
                                        <input
                                          type="number"
                                          inputMode="decimal"
                                          min="0"
                                          step="any"
                                          disabled={!canEdit}
                                          value={
                                            typeof row.rule.baseUnitPrice === 'number' &&
                                            row.rule.baseUnitPrice > 0
                                              ? row.rule.baseUnitPrice
                                              : ''
                                          }
                                          onChange={(e) => {
                                            const raw = e.target.value.trim();
                                            if (!raw) {
                                              updateRule(row, { baseUnitPrice: undefined });
                                              return;
                                            }
                                            const val = Number(raw);
                                            if (Number.isFinite(val) && val >= 0) {
                                              updateRule(row, {
                                                baseUnitPrice: val > 0 ? val : undefined,
                                              });
                                            }
                                          }}
                                          placeholder={
                                            autoBaseRate > 0
                                              ? `অটো: ${autoBaseRate}`
                                              : 'যেমন: 70'
                                          }
                                          className="w-28 h-8 px-2.5 text-xs font-semibold tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600 disabled:opacity-60"
                                        />
                                        {canEdit && packUnitRate > 0 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateRule(row, { baseUnitPrice: packUnitRate })
                                            }
                                            title={`${smallestPack.label} (${formatBdtInt(smallestPack.sellingPrice)}) থেকে প্রতি ${unitBn} দাম নিন`}
                                            className="h-8 px-2 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md whitespace-nowrap cursor-pointer"
                                          >
                                            প্যাক থেকে নিন (৳{formatNumberBn(packUnitRate)})
                                          </button>
                                        )}
                                      </div>
                                    </div>

                                    <div className="w-24">
                                      <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                                        ন্যূনতম ({unitBn})
                                      </label>
                                      <input
                                        type="number"
                                        inputMode="decimal"
                                        min="1"
                                        step="any"
                                        disabled={!canEdit}
                                        value={row.rule.minQty || 1}
                                        onChange={(e) => {
                                          const val = Number(e.target.value);
                                          if (Number.isFinite(val) && val > 0) {
                                            updateRule(row, { minQty: val });
                                          }
                                        }}
                                        className="w-full h-8 px-2.5 text-xs font-semibold tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600 disabled:opacity-60"
                                      />
                                    </div>

                                    <label
                                      className={`flex items-center gap-2 h-8 px-2.5 rounded-md border text-xs font-medium select-none ${
                                        allowLoose
                                          ? 'border-teal-200 bg-teal-50/70 text-teal-900'
                                          : 'border-slate-200 bg-slate-50 text-slate-600'
                                      } ${canEdit ? 'cursor-pointer' : 'opacity-70'}`}
                                    >
                                      <input
                                        type="checkbox"
                                        disabled={!canEdit}
                                        checked={allowLoose}
                                        onChange={(e) =>
                                          updateRule(row, { allowLooseQty: e.target.checked })
                                        }
                                        className="h-3.5 w-3.5 accent-teal-700 rounded cursor-pointer"
                                      />
                                      <span className="whitespace-nowrap">
                                        লুজ (যেকোনো {unitBn}) বিক্রয়
                                      </span>
                                    </label>
                                  </div>
                                );
                              })()}

                              {/* Quick 1-click Pack Presets */}
                              {canEdit && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[11px] text-slate-500 mr-1">
                                    দ্রুত লট যোগ:
                                  </span>
                                  {QUICK_PACK_PRESETS.map((preset) => (
                                    <button
                                      key={preset.label}
                                      type="button"
                                      onClick={() => addPackToRule(row, preset)}
                                      className="h-7 px-2.5 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap cursor-pointer"
                                    >
                                      + {preset.label}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => addPackToRule(row)}
                                    className="h-7 px-2.5 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md whitespace-nowrap cursor-pointer"
                                  >
                                    + কাস্টম লট
                                  </button>
                                </div>
                              )}

                              {/* Pack Rows (Clean Flat Hairline Grid) */}
                              {packs.length === 0 ? (
                                <div className="py-3 text-xs text-slate-500">
                                  এখনো কোনো লট তৈরি হয়নি। উপরের যেকোনো বাটনে ক্লিক করে দ্রুত লট যোগ করুন।
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  {/* Column labels on desktop */}
                                  <div className="hidden lg:grid lg:grid-cols-12 gap-2 px-1 text-[10px] font-medium text-slate-500">
                                    <span className="col-span-3">লটের নাম</span>
                                    <span className="col-span-2">ধরন ও পরিমাণ</span>
                                    <span className="col-span-2">বিক্রি দাম (পাবলিক)</span>
                                    <span className="col-span-2 inline-flex items-center gap-1">
                                      <Lock className="h-2.5 w-2.5" />
                                      কেনামূল্য (কস্টিং)
                                    </span>
                                    <span className="col-span-2">লাভ / ফ্লোর</span>
                                    <span className="col-span-1 text-right">কাজ</span>
                                  </div>

                                  {packs.map((pk) => {
                                    const uLabel = unitLabelBn(pk.unit);
                                    const uniHit = resolveUniversalUnitCost(
                                      financeConfig,
                                      row.productId,
                                      row.name,
                                      todayKey
                                    );
                                    const universalUnit = uniHit.hasUniversalCost ? uniHit.unitCost : 0;
                                    const universalPackCost =
                                      universalUnit > 0 && pk.packQty > 0
                                        ? Math.round(universalUnit * pk.packQty * 100) / 100
                                        : 0;
                                    const hasLocalCost =
                                      typeof pk.costPrice === 'number' && pk.costPrice > 0;
                                    const localUnitCost =
                                      hasLocalCost && pk.packQty > 0
                                        ? Math.round((pk.costPrice! / pk.packQty) * 100) / 100
                                        : 0;
                                    const mismatch =
                                      universalUnit > 0 && hasLocalCost
                                        ? detectCostMismatch({
                                            universalUnitCost: universalUnit,
                                            localUnitCost,
                                          })
                                        : { hasConflict: false, diff: 0, diffPercent: 0, direction: 'same' as const };
                                    // Always treat Costing & Sourcing as the authoritative cost source!
                                    const effectivePackCost =
                                      universalPackCost > 0
                                        ? universalPackCost
                                        : hasLocalCost
                                          ? pk.costPrice!
                                          : 0;
                                    const margin = computeWholesaleMargin({
                                      sellingPrice: pk.sellingPrice,
                                      costPrice: effectivePackCost > 0 ? effectivePackCost : undefined,
                                      minProfitPrice: pk.minProfitPrice,
                                      minProfitPercent: pk.minProfitPercent,
                                      packQty: pk.packQty,
                                    });
                                    const showLocalInput = editingLocalCostPackIds.has(pk.id);
                                    return (
                                      <div
                                        key={pk.id}
                                        className={`grid grid-cols-1 lg:grid-cols-12 gap-2 items-start py-2.5 px-2 rounded-lg border ${
                                          mismatch.hasConflict
                                            ? 'bg-rose-50/45 border-rose-300'
                                            : margin.status === 'loss'
                                              ? 'bg-red-50/50 border-red-200'
                                              : margin.status === 'thin'
                                                ? 'bg-amber-50/40 border-amber-200'
                                                : 'bg-white border-slate-200'
                                        }`}
                                      >
                                        {/* Label + enable checkbox */}
                                        <div className="lg:col-span-3 flex items-center gap-2">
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
                                            className="w-full h-8 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-600"
                                          />
                                        </div>

                                        {/* Pack type + qty + unit */}
                                        <div className="lg:col-span-2 grid grid-cols-12 gap-1">
                                          <select
                                            disabled={!canEdit}
                                            value={pk.packType}
                                            onChange={(e) =>
                                              updatePack(row, pk.id, {
                                                packType: e.target.value as WholesalePackType,
                                              })
                                            }
                                            className="col-span-6 h-8 px-1.5 text-[11px] bg-slate-50 border border-slate-200 rounded-md"
                                          >
                                            {PACK_TYPE_OPTIONS.map((pt) => (
                                              <option key={pt} value={pt}>
                                                {WHOLESALE_PACK_TYPE_LABELS[pt]}
                                              </option>
                                            ))}
                                          </select>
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
                                            className="col-span-3 h-8 px-1 text-center text-xs font-medium bg-slate-50 border border-slate-200 rounded-md tabular-nums"
                                          />
                                          <select
                                            disabled={!canEdit}
                                            value={pk.unit}
                                            onChange={(e) =>
                                              updatePack(row, pk.id, {
                                                unit: e.target.value as MoqUnit,
                                              })
                                            }
                                            className="col-span-3 h-8 px-0.5 text-[10px] bg-slate-50 border border-slate-200 rounded-md"
                                          >
                                            <option value="kg">কেজি</option>
                                            <option value="l">লিটার</option>
                                            <option value="pcs">পিস</option>
                                          </select>
                                        </div>

                                        {/* Selling Price */}
                                        <div className="lg:col-span-2">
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
                                            placeholder="বিক্রি দাম (৳)"
                                            className="w-full h-8 px-2.5 text-xs font-semibold text-slate-900 bg-white border border-teal-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                                          />
                                          <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-slate-500 tabular-nums px-0.5">
                                            <span>৳{formatNumberBn(margin.unitSellingPrice)}/{uLabel}</span>
                                            {canEdit && effectivePackCost > 0 && pk.sellingPrice === 0 && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  applyTargetPriceFromCost(row, pk, effectivePackCost)
                                                }
                                                className="text-teal-700 hover:underline font-medium cursor-pointer"
                                              >
                                                +{pk.minProfitPercent ?? globalMinPct}% বসান
                                              </button>
                                            )}
                                          </div>
                                        </div>

                                        {/* Universal Private Cost Price (Single Source of Truth: Costing & Sourcing) */}
                                        <div className="lg:col-span-2 space-y-1">
                                          {universalPackCost > 0 && !mismatch.hasConflict ? (
                                            <div className="rounded-md border border-emerald-200/80 bg-emerald-50/70 px-2 py-1.5">
                                              <div className="flex items-center justify-between gap-1">
                                                <span className="text-xs font-semibold text-slate-900 tabular-nums">
                                                  {formatBdtInt(universalPackCost)}
                                                </span>
                                                <span className="text-[10px] font-medium text-emerald-800 inline-flex items-center gap-0.5">
                                                  <Lock className="h-2.5 w-2.5" />
                                                  কস্টিং
                                                </span>
                                              </div>
                                              <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-slate-600 tabular-nums">
                                                <span>৳{formatNumberBn(universalUnit)}/{uLabel}</span>
                                                {canEdit && hasLocalCost ? (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      updatePack(row, pk.id, { costPrice: undefined })
                                                    }
                                                    className="text-teal-700 hover:underline font-medium cursor-pointer"
                                                  >
                                                    অটো লিংক
                                                  </button>
                                                ) : onNavigateCosting ? (
                                                  <button
                                                    type="button"
                                                    onClick={onNavigateCosting}
                                                    className="text-teal-700 hover:underline font-medium cursor-pointer"
                                                  >
                                                    বদলান
                                                  </button>
                                                ) : null}
                                              </div>
                                            </div>
                                          ) : mismatch.hasConflict ? (
                                            <div className="rounded-md border border-rose-300 bg-rose-50 px-2 py-1.5 space-y-1">
                                              <div className="text-[10px] font-semibold text-rose-800 inline-flex items-center gap-1">
                                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                                <span>দুই রকম রেট!</span>
                                              </div>
                                              <div className="text-[10px] text-rose-900 tabular-nums leading-snug">
                                                কস্টিং: <strong>৳{formatNumberBn(universalUnit)}</strong>/{uLabel}
                                                <br />
                                                এখানে: <strong>৳{formatNumberBn(localUnitCost)}</strong>/{uLabel}
                                              </div>
                                              {canEdit && (
                                                <div className="flex flex-wrap gap-1 pt-0.5">
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      updatePack(row, pk.id, { costPrice: undefined })
                                                    }
                                                    className="px-1.5 py-0.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-semibold cursor-pointer"
                                                  >
                                                    কস্টিং নিন
                                                  </button>
                                                  {onUpdateUniversalCost && (
                                                    <button
                                                      type="button"
                                                      disabled={pushingCostPackId === pk.id}
                                                      onClick={() =>
                                                        void handlePushPackCostToUniversal(row, pk)
                                                      }
                                                      className="px-1.5 py-0.5 rounded border border-rose-300 bg-white hover:bg-rose-100 text-rose-900 text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                                                    >
                                                      {pushingCostPackId === pk.id
                                                        ? 'আপডেট...'
                                                        : 'কস্টিং আপডেট'}
                                                    </button>
                                                  )}
                                                </div>
                                              )}
                                            </div>
                                          ) : hasLocalCost && !showLocalInput ? (
                                            <div className="rounded-md border border-amber-200 bg-amber-50/80 px-2 py-1.5 space-y-1">
                                              <div className="flex items-center justify-between gap-1 text-xs font-semibold text-amber-950 tabular-nums">
                                                <span>{formatBdtInt(pk.costPrice!)}</span>
                                                <span className="text-[10px] font-medium text-amber-800">
                                                  লোকাল
                                                </span>
                                              </div>
                                              <div className="text-[10px] text-amber-900 tabular-nums leading-snug">
                                                ৳{formatNumberBn(localUnitCost)}/{uLabel} · কস্টিংয়ে নেই
                                              </div>
                                              {canEdit && (
                                                <div className="flex flex-wrap gap-1">
                                                  {onUpdateUniversalCost && (
                                                    <button
                                                      type="button"
                                                      disabled={pushingCostPackId === pk.id}
                                                      onClick={() =>
                                                        void handlePushPackCostToUniversal(row, pk)
                                                      }
                                                      className="px-1.5 py-0.5 rounded bg-amber-700 hover:bg-amber-800 text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                                                    >
                                                      {pushingCostPackId === pk.id
                                                        ? 'পাঠানো হচ্ছে...'
                                                        : 'কস্টিংয়ে পাঠান'}
                                                    </button>
                                                  )}
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      setEditingLocalCostPackIds((prev) =>
                                                        new Set(prev).add(pk.id)
                                                      )
                                                    }
                                                    className="text-[10px] text-amber-900 underline cursor-pointer"
                                                  >
                                                    বদলান
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          ) : showLocalInput ? (
                                            <div>
                                              <input
                                                type="number"
                                                min="0"
                                                step="any"
                                                disabled={!canEdit}
                                                placeholder={`মোট খরচ (${pk.packQty} ${uLabel})`}
                                                value={pk.costPrice ?? ''}
                                                onChange={(e) =>
                                                  updatePack(row, pk.id, {
                                                    costPrice:
                                                      e.target.value === ''
                                                        ? undefined
                                                        : Math.max(0, Number(e.target.value) || 0),
                                                  })
                                                }
                                                className="w-full h-8 px-2 text-xs font-medium text-slate-800 bg-white border border-amber-300 rounded-md tabular-nums focus:outline-none focus:border-amber-600"
                                              />
                                              <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-slate-600 px-0.5">
                                                <span>
                                                  {localUnitCost > 0
                                                    ? `৳${formatNumberBn(localUnitCost)}/${uLabel}`
                                                    : 'কস্টিংয়ে পাঠান'}
                                                </span>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setEditingLocalCostPackIds((prev) => {
                                                      const next = new Set(prev);
                                                      next.delete(pk.id);
                                                      return next;
                                                    })
                                                  }
                                                  className="text-teal-700 hover:underline font-medium cursor-pointer"
                                                >
                                                  সম্পন্ন
                                                </button>
                                              </div>
                                            </div>
                                          ) : (
                                            <div className="rounded-md border border-dashed border-amber-300 bg-amber-50/40 px-2 py-1.5 space-y-1">
                                              <p className="text-[10px] font-medium text-amber-900">
                                                কস্টিং ও সোর্সিংয়ে বাকি
                                              </p>
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                {onNavigateCosting && (
                                                  <button
                                                    type="button"
                                                    onClick={onNavigateCosting}
                                                    className="px-1.5 py-0.5 rounded bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                                                  >
                                                    <span>সেট করুন</span>
                                                    <ArrowUpRight className="h-2.5 w-2.5" />
                                                  </button>
                                                )}
                                                {canEdit && (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      setEditingLocalCostPackIds((prev) =>
                                                        new Set(prev).add(pk.id)
                                                      )
                                                    }
                                                    className="text-[10px] text-slate-600 hover:text-slate-900 underline cursor-pointer"
                                                  >
                                                    এখানে লিখুন
                                                  </button>
                                                )}
                                              </div>
                                            </div>
                                          )}
                                        </div>

                                        {/* Live Profit & Optional Floor % */}
                                        <div className="lg:col-span-2 space-y-1">
                                          <div className="text-[11px] tabular-nums leading-tight">
                                            {margin.status === 'unset' ? (
                                              <span className="text-slate-400">খরচ বসালে লাভ দেখাবে</span>
                                            ) : margin.status === 'loss' ? (
                                              <span className="font-semibold text-red-700">
                                                লস {formatBdtInt(margin.profitAmount!)} ({margin.marginPercent}%)
                                              </span>
                                            ) : margin.status === 'thin' ? (
                                              <span className="font-medium text-amber-800">
                                                কম লাভ +{formatBdtInt(margin.profitAmount!)} ({margin.marginPercent}%)
                                              </span>
                                            ) : (
                                              <span className="font-semibold text-emerald-800">
                                                +{formatBdtInt(margin.profitAmount!)} ({margin.marginPercent}%)
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-1">
                                            <input
                                              type="number"
                                              min="0"
                                              max="90"
                                              step="0.5"
                                              disabled={!canEdit}
                                              placeholder="লক্ষ্য %"
                                              value={pk.minProfitPercent ?? ''}
                                              onChange={(e) =>
                                                updatePack(row, pk.id, {
                                                  minProfitPercent:
                                                    e.target.value === ''
                                                      ? undefined
                                                      : Math.max(
                                                          0,
                                                          Math.min(90, Number(e.target.value) || 0)
                                                        ),
                                                })
                                              }
                                              className="w-16 h-6 px-1.5 text-[10px] bg-slate-50 border border-slate-200 rounded tabular-nums"
                                              title="সর্বনিম্ন লাভ %"
                                            />
                                            <input
                                              type="number"
                                              min="0"
                                              step="any"
                                              disabled={!canEdit}
                                              placeholder={
                                                margin.minSafePrice !== null
                                                  ? `ফ্লোর ৳${margin.minSafePrice}`
                                                  : 'ফ্লোর ৳'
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
                                              className="flex-1 min-w-0 h-6 px-1.5 text-[10px] bg-slate-50 border border-slate-200 rounded tabular-nums"
                                              title="সর্বনিম্ন বিক্রয় দাম"
                                            />
                                          </div>
                                        </div>

                                        {/* Action: Remove */}
                                        <div className="lg:col-span-1 flex items-center lg:justify-end gap-1">
                                          {canEdit && (
                                            <button
                                              type="button"
                                              onClick={() => removePack(row, pk.id)}
                                              title="লট মুছে ফেলুন"
                                              className="h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md inline-flex items-center justify-center cursor-pointer"
                                            >
                                              <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {/* Optional Public Note */}
                              <input
                                type="text"
                                disabled={!canEdit}
                                value={row.rule.deliveryNote || ''}
                                onChange={(e) =>
                                  updateRule(row, { deliveryNote: e.target.value })
                                }
                                placeholder="বিশেষ নোট (ঐচ্ছিক — পাবলিক রিপ্লাইতে দেখাবে)"
                                className="w-full h-8 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
              })}
            </div>
          )}
        </section>
      )}

      {/* Workspace 2: Courier Settings & Live Public AI Preview */}
      {activeTab === 'ai_courier' && (
        <div className="space-y-5">
          {/* Courier Point Delivery Settings */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                পাইকারি কুরিয়ার চার্জ (পয়েন্ট ডেলিভারি)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                এখানে সেট করা চার্জ ক্যালকুলেটর এবং AI-এর পাইকারি উত্তরে স্বয়ংক্রিয়ভাবে ব্যবহৃত হবে।
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {draft.couriers.map((courier) => (
                <div
                  key={courier.id}
                  className={`rounded-lg border p-3.5 space-y-2.5 ${
                    courier.enabled ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200 opacity-65'
                  }`}
                >
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={courier.enabled}
                      onChange={(e) =>
                        updateCourier(courier.id, { enabled: e.target.checked })
                      }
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
                      className="h-8 px-2 text-xs bg-slate-50 border border-slate-200 rounded-md"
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
                        courier.chargeType === 'per_kg'
                          ? courier.perKgCharge
                          : courier.baseCharge
                      }
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        updateCourier(
                          courier.id,
                          courier.chargeType === 'per_kg'
                            ? { perKgCharge: val }
                            : { baseCharge: val }
                        );
                      }}
                      className="h-8 px-2.5 text-xs font-semibold tabular-nums bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={courier.note}
                    onChange={(e) => updateCourier(courier.id, { note: e.target.value })}
                    className="w-full h-8 px-2.5 text-[11px] bg-slate-50 border border-slate-200 rounded-md"
                  />
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                সাধারণ পাইকারি নিয়ম / নোট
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
          </section>

          {/* Live Public Auto-Reply Simulator */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  লাইভ AI উত্তর প্রিভিউ
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                  <Lock className="h-3 w-3 text-slate-400" />
                  এখানে কোনো কেনা খরচ বা লাভ নেই — কাস্টমার ঠিক এই উত্তরটাই পাবে।
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyPreview()}
                className={`h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  copied ? 'bg-emerald-700 text-white' : 'bg-slate-900 hover:bg-slate-800 text-white'
                }`}
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'কপি হয়েছে' : 'উত্তর কপি'}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setTestQuery(q)}
                  className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer ${
                    testQuery === q
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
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
                placeholder="প্রশ্ন লিখে পরীক্ষা করুন (যেমন: লাল মুড়ি আর কাউনের চাল পাইকারি কত?)"
                className="flex-1 h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
              {testQuery && (
                <button
                  type="button"
                  onClick={() => setTestQuery('')}
                  className="h-9 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  পুরো তালিকা
                </button>
              )}
            </div>

            <div className="bg-slate-950 text-slate-100 rounded-xl p-4">
              <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed">
                {previewReply}
              </pre>
            </div>
          </section>
        </div>
      )}
      {activeTab === 'catalog' && selectedIds.size > 0 && <div className="h-32" />}

      {activeTab === 'catalog' && canEdit && (
        <BulkActionDock
          count={selectedIds.size}
          unitLabel="টি পণ্য"
          totalFilteredCount={filteredRows.length}
          allFilteredSelected={allFilteredSelected}
          onSelectAllFiltered={toggleSelectAllFiltered}
          onClear={() => setSelectedIds(new Set())}
          quickActions={
            <>
              <button
                type="button"
                onClick={() =>
                  applyBulkWholesaleMutation(
                    (rule) => ({ ...rule, enabled: true }),
                    'পাইকারি চালু হয়েছে'
                  )
                }
                className="h-8 px-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
              >
                চালু
              </button>
              <button
                type="button"
                onClick={() =>
                  applyBulkWholesaleMutation(
                    (rule) => ({ ...rule, enabled: false }),
                    'পাইকারি বন্ধ হয়েছে'
                  )
                }
                className="h-8 px-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
              >
                বন্ধ
              </button>
            </>
          }
        >
          {/* Category change */}
          <div className="flex items-center gap-1.5">
            <select
              value={bulkCategory}
              onChange={(e) => setBulkCategory(e.target.value)}
              className="h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white max-w-[160px]"
            >
              <option value="">ক্যাটাগরি...</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!bulkCategory}
              onClick={() => {
                applyBulkWholesaleMutation(
                  (rule) => ({ ...rule, category: bulkCategory }),
                  `ক্যাটাগরি “${bulkCategory}”`
                );
                setBulkCategory('');
              }}
              className="h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
            >
              বদলান
            </button>
          </div>

          {/* Target profit % */}
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min="0"
              max="90"
              step="0.5"
              value={bulkMinPct}
              onChange={(e) => setBulkMinPct(e.target.value)}
              className="w-16 h-8 px-2 rounded-lg bg-white text-slate-900 text-xs font-semibold tabular-nums"
            />
            <button
              type="button"
              onClick={() => {
                const pct = Math.max(0, Number(bulkMinPct) || 0);
                applyBulkWholesaleMutation(
                  (rule) => ({
                    ...rule,
                    packs: (rule.packs || []).map((pk) => ({ ...pk, minProfitPercent: pct })),
                  }),
                  `লক্ষ্য লাভ ${pct}%`
                );
              }}
              className="h-8 px-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
            >
              লাভ % সেট
            </button>
          </div>

          {/* Bulk pack price adjust */}
          <div className="flex items-center gap-1.5">
            <select
              value={bulkPriceMode}
              onChange={(e) =>
                setBulkPriceMode(
                  e.target.value as 'pct_add' | 'pct_sub' | 'fix_add' | 'fix_sub'
                )
              }
              className="h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white"
            >
              <option value="pct_add">দাম +%</option>
              <option value="pct_sub">দাম −%</option>
              <option value="fix_add">দাম +৳</option>
              <option value="fix_sub">দাম −৳</option>
            </select>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              value={bulkPriceValue}
              onChange={(e) => setBulkPriceValue(e.target.value)}
              placeholder={bulkPriceMode.startsWith('pct') ? '%' : '৳'}
              className="w-16 h-8 px-2 rounded-lg bg-white text-slate-900 text-xs font-semibold tabular-nums"
            />
            <button
              type="button"
              disabled={!bulkPriceValue || Number(bulkPriceValue) <= 0}
              onClick={() => {
                const v = Number(bulkPriceValue);
                if (!Number.isFinite(v) || v <= 0) return;
                applyBulkWholesaleMutation((rule) => {
                  const adjust = (n: number) => {
                    if (n <= 0) return n;
                    if (bulkPriceMode === 'pct_add') return Math.round(n * (1 + v / 100));
                    if (bulkPriceMode === 'pct_sub') return Math.max(0, Math.round(n * (1 - v / 100)));
                    if (bulkPriceMode === 'fix_add') return Math.round(n + v);
                    return Math.max(0, Math.round(n - v));
                  };
                  const adjustUnit = (n: number) => {
                    if (n <= 0) return n;
                    let next = n;
                    if (bulkPriceMode === 'pct_add') next = n * (1 + v / 100);
                    else if (bulkPriceMode === 'pct_sub') next = Math.max(0, n * (1 - v / 100));
                    else if (bulkPriceMode === 'fix_add') next = n + v;
                    else next = Math.max(0, n - v);
                    return Math.round(next * 100) / 100;
                  };
                  return {
                    ...rule,
                    wholesalePrice: adjust(rule.wholesalePrice),
                    ...(typeof rule.baseUnitPrice === 'number' && rule.baseUnitPrice > 0
                      ? { baseUnitPrice: adjustUnit(rule.baseUnitPrice) }
                      : {}),
                    packs: (rule.packs || []).map((pk) => ({
                      ...pk,
                      sellingPrice: adjust(pk.sellingPrice),
                    })),
                  };
                }, 'দাম সমন্বয় হয়েছে');
                setBulkPriceValue('');
              }}
              className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              দাম প্রয়োগ
            </button>
          </div>

          {financeConfig && (
            <button
              type="button"
              onClick={handleBulkSyncUniversalCost}
              className="h-8 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
            >
              কস্টিংয়ে অটো-সিঙ্ক
            </button>
          )}
        </BulkActionDock>
      )}
    </div>
  );
}
