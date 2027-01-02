import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  History,
  Search,
  SlidersHorizontal,
  Trash2,
  Truck,
  Warehouse,
} from 'lucide-react';
import type {
  AuditLogEntry,
  InventoryConfig,
  InventoryStockMode,
  Product,
  ProductCostHistoryEntry,
  ProfitLossConfig,
  UserRole,
  WholesaleConfig,
} from '../types';
import { apiFetch } from '../utils/api';
import {
  computeSupplierLedgers,
  inferProductUnit,
  inventoryUnitLabelBn,
  normalizeInventoryConfig,
} from '../utils/inventory';
import { formatNumberBn, parseProductMoqSpec } from '../utils/productPricing';
import {
  getDhakaDateKey,
  getUniversalCostAtDate,
  getUniversalCostHistory,
  normalizeProfitLossConfig,
  recordUniversalCostUpdate,
  removeUniversalCostHistoryEntry,
} from '../utils/profitLoss';
import {
  auditAllCostConflicts,
  type CostAuditEntry,
} from '../utils/costIntegrity';
import {
  auditProductNameMismatches,
  findUnlinkedWholesaleItems,
  getProductPackageInfo,
} from '../utils/productIdentity';
import {
  normalizeWholesaleConfig,
  resolveWholesaleBaseUnitPrice,
} from '../utils/wholesale';
import { BulkActionDock } from './BulkActionDock';

interface CostingSourcingViewProps {
  products: Product[];
  financeConfig: ProfitLossConfig;
  inventoryConfig: InventoryConfig;
  wholesaleConfig: WholesaleConfig;
  userRole: UserRole;
  onProductsChange?: (nextProducts: Product[]) => void;
  onWholesaleSaved?: (next: WholesaleConfig, auditEntry?: AuditLogEntry) => void;
  onFinanceSaved: (
    next: ProfitLossConfig,
    auditEntry?: AuditLogEntry
  ) => Promise<{ ok: boolean; error?: string } | boolean | void> | void;
  onInventorySaved: (next: InventoryConfig) => Promise<boolean | void> | void;
  onNavigateTab: (tab: 'inventory' | 'profit-loss' | 'wholesale' | 'catalog') => void;
}

type FilterKey = 'all' | 'missing' | 'supplier' | 'own' | 'scheduled';

interface DraftState {
  amount: string;
  effectiveDate?: string;
  note: string;
}

function fmtMoney(n: number): string {
  return `৳${formatNumberBn(Math.round(n * 100) / 100)}`;
}

function fmtDateShort(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  if (isoDate === '2020-01-01') return 'আগের রেট';
  const [, m, d] = isoDate.split('-').map(Number);
  const months = [
    'জানু',
    'ফেব',
    'মার্চ',
    'এপ্রিল',
    'মে',
    'জুন',
    'জুলাই',
    'আগস্ট',
    'সেপ্টে',
    'অক্টো',
    'নভে',
    'ডিসে',
  ];
  return `${formatNumberBn(d)} ${months[(m || 1) - 1] || m}`;
}

export function CostingSourcingView({
  products,
  financeConfig,
  inventoryConfig,
  wholesaleConfig,
  userRole,
  onProductsChange,
  onWholesaleSaved,
  onFinanceSaved,
  onInventorySaved,
  onNavigateTab,
}: CostingSourcingViewProps) {
  const canEdit = userRole === 'owner' || userRole === 'admin';
  const todayKey = useMemo(() => getDhakaDateKey(new Date()), []);

  const [effectiveDate, setEffectiveDate] = useState<string>(todayKey);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftState>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [sourcingBusyId, setSourcingBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  // Bulk selection & actions
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [showConflictsDetail, setShowConflictsDetail] = useState(false);
  const [resolvingConflictId, setResolvingConflictId] = useState<string | null>(null);
  const [retailDrafts, setRetailDrafts] = useState<Record<string, string>>({});
  const [wsBaseDrafts, setWsBaseDrafts] = useState<Record<string, string>>({});
  const [savingPriceKey, setSavingPriceKey] = useState<string | null>(null);
  const [syncingNames, setSyncingNames] = useState(false);

  const nameMismatches = useMemo(
    () => auditProductNameMismatches(products, wholesaleConfig),
    [products, wholesaleConfig]
  );

  const unlinkedWholesaleItems = useMemo(
    () => findUnlinkedWholesaleItems(products, wholesaleConfig),
    [products, wholesaleConfig]
  );

  const costAudit = useMemo(
    () =>
      auditAllCostConflicts({
        products,
        financeConfig,
        wholesaleConfig,
        inventoryConfig,
        targetDate: todayKey,
      }),
    [products, financeConfig, wholesaleConfig, inventoryConfig, todayKey]
  );

  async function handleSyncAllProductNames() {
    if (!canEdit || nameMismatches.length === 0) return;
    setSyncingNames(true);
    try {
      const catNameById = new Map(nameMismatches.map((m) => [m.productId, m.catalogName]));
      const nextWs = normalizeWholesaleConfig({
        ...wholesaleConfig,
        updatedAt: new Date().toISOString(),
        items: (wholesaleConfig.items || []).map((item) => {
          const canon = catNameById.get(item.productId);
          return canon ? { ...item, productName: canon } : item;
        }),
      });
      const res = await apiFetch('/api/wholesale', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextWs),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'নাম সিঙ্ক হয়নি');
      const savedWs = data?.wholesaleConfig
        ? normalizeWholesaleConfig(data.wholesaleConfig)
        : nextWs;
      onWholesaleSaved?.(savedWs, data?.auditEntry);
      showNotice(`${formatNumberBn(nameMismatches.length)}টি পণ্যের নাম ক্যাটালগের সাথে মিলানো হয়েছে`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'নাম সিঙ্ক হয়নি', true);
    } finally {
      setSyncingNames(false);
    }
  }

  async function handleSaveRetailPrice(row: (typeof rows)[number]) {
    if (!canEdit) return;
    const raw = (retailDrafts[row.product.id] ?? '').trim();
    const num = Number(raw);
    if (!raw || !Number.isFinite(num) || num < 0) return;
    const nextPrice = Math.round(num);
    setSavingPriceKey(`r-${row.product.id}`);
    try {
      const res = await apiFetch(`/api/products/${encodeURIComponent(row.product.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ price: nextPrice }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'খুচরা দাম সেভ হয়নি');
      const nextProducts = products.map((p) => (p.id === row.product.id ? { ...p, ...data } : p));
      onProductsChange?.(nextProducts);
      setRetailDrafts((prev) => {
        const next = { ...prev };
        delete next[row.product.id];
        return next;
      });
      showNotice(`${row.product.name} · খুচরা দাম ${fmtMoney(nextPrice)} আপডেট হয়েছে (পুরনো অর্ডার অপরিবর্তিত)`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'খুচরা দাম সেভ হয়নি', true);
    } finally {
      setSavingPriceKey(null);
    }
  }

  async function handleSaveWholesaleBasePrice(row: (typeof rows)[number]) {
    if (!canEdit) return;
    const raw = (wsBaseDrafts[row.product.id] ?? '').trim();
    const num = Number(raw);
    if (!raw || !Number.isFinite(num) || num <= 0) return;
    const nextRate = Math.round(num * 100) / 100;
    setSavingPriceKey(`w-${row.product.id}`);
    try {
      const items = [...(wholesaleConfig.items || [])];
      const idx = items.findIndex((it) => it.productId === row.product.id);
      if (idx >= 0) {
        items[idx] = {
          ...items[idx],
          productName: row.product.name,
          baseUnitPrice: nextRate,
          allowLooseQty: items[idx].allowLooseQty !== false,
        };
      } else {
        items.push({
          productId: row.product.id,
          productName: row.product.name,
          category: row.product.category || 'অন্যান্য পণ্য',
          enabled: true,
          wholesalePrice: nextRate,
          baseUnitPrice: nextRate,
          allowLooseQty: true,
          minQty: 1,
          unit: inferProductUnit(row.product) === 'l' ? 'l' : inferProductUnit(row.product) === 'pcs' ? 'pcs' : 'kg',
          packs: [],
        });
      }
      const nextWs = normalizeWholesaleConfig({
        ...wholesaleConfig,
        updatedAt: new Date().toISOString(),
        items,
      });
      const res = await apiFetch('/api/wholesale', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextWs),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'পাইকারি দাম সেভ হয়নি');
      const savedWs = data?.wholesaleConfig
        ? normalizeWholesaleConfig(data.wholesaleConfig)
        : nextWs;
      onWholesaleSaved?.(savedWs, data?.auditEntry);
      setWsBaseDrafts((prev) => {
        const next = { ...prev };
        delete next[row.product.id];
        return next;
      });
      showNotice(`${row.product.name} · পাইকারি বেস দাম ${fmtMoney(nextRate)}/${row.unitBn} আপডেট হয়েছে`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'পাইকারি দাম সেভ হয়নি', true);
    } finally {
      setSavingPriceKey(null);
    }
  }

  async function adoptAuditCostToUniversal(entry: CostAuditEntry) {
    if (!canEdit || entry.localUnitCost <= 0) return;
    setResolvingConflictId(entry.id);
    try {
      const nextFin = recordUniversalCostUpdate(financeConfig, {
        costKey: entry.costKey,
        unitCost: entry.localUnitCost,
        effectiveDate: todayKey,
        baselineCost: entry.universalUnitCost > 0 ? entry.universalUnitCost : undefined,
        note: `${entry.localSourceLabel} থেকে ইউনিভার্সাল রেট আপডেট`,
      });
      const res = await apiFetch('/api/finance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextFin),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'আপডেট হয়নি');
      const saved = data?.financeConfig ? normalizeProfitLossConfig(data.financeConfig) : nextFin;
      await onFinanceSaved(saved, data?.auditEntry);
      showNotice(
        `${entry.productName} · কস্টিং রেট ${fmtMoney(entry.localUnitCost)} আপডেট হয়েছে`
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'সমস্যা হয়েছে', true);
    } finally {
      setResolvingConflictId(null);
    }
  }
  const [bulkSupplierId, setBulkSupplierId] = useState('');
  const [bulkCostMode, setBulkCostMode] = useState<'set' | 'add' | 'sub' | 'pct_add' | 'pct_sub'>('set');
  const [bulkCostValue, setBulkCostValue] = useState('');

  const showNotice = (text: string, isError = false) => {
    setNotice({ text, isError });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3000);
  };

  const supplierLedgers = useMemo(
    () => computeSupplierLedgers(inventoryConfig),
    [inventoryConfig]
  );

  const supplierLedgerById = useMemo(() => {
    const m = new Map<string, (typeof supplierLedgers)[number]>();
    for (const row of supplierLedgers) m.set(row.supplier.id, row);
    return m;
  }, [supplierLedgers]);

  const totalSupplierDue = useMemo(
    () => supplierLedgers.reduce((acc, row) => acc + Math.max(0, row.totalDue), 0),
    [supplierLedgers]
  );

  const itemStateByProductId = useMemo(() => {
    const m = new Map<string, InventoryConfig['itemStates'][number]>();
    for (const st of inventoryConfig.itemStates) m.set(st.productId, st);
    return m;
  }, [inventoryConfig.itemStates]);

  const wholesaleByProductId = useMemo(() => {
    const m = new Map<string, WholesaleConfig['items'][number]>();
    for (const rule of wholesaleConfig.items || []) {
      if (rule.productId) m.set(rule.productId, rule);
    }
    return m;
  }, [wholesaleConfig.items]);

  const rows = useMemo(() => {
    return products.map((product) => {
      const unit = inferProductUnit(product);
      const unitBn = inventoryUnitLabelBn(unit);
      const moqSpec = parseProductMoqSpec(product);
      const retailUnitPrice =
        moqSpec && moqSpec.unitPrice > 0
          ? moqSpec.unitPrice
          : Math.max(0, Number(product.price) || 0);

      const history = getUniversalCostHistory(financeConfig.costHistory, [
        product.id,
        product.name.trim().toLowerCase(),
      ]);
      const activeToday = getUniversalCostAtDate(
        financeConfig,
        product.id,
        product.name,
        todayKey
      );
      const activeUnitCost = activeToday && activeToday.unitCost > 0 ? activeToday.unitCost : 0;
      const upcomingEntries = history.filter((e) => e.effectiveDate > todayKey);
      const nextScheduled: ProductCostHistoryEntry | null = upcomingEntries[0] || null;

      const invState = itemStateByProductId.get(product.id);
      const stockMode: InventoryStockMode =
        invState?.stockMode === 'supplier' ? 'supplier' : 'own';
      const defaultSupplierId = invState?.defaultSupplierId || '';
      const supplierLedger = defaultSupplierId
        ? supplierLedgerById.get(defaultSupplierId) || null
        : null;

      const legacyInvCost = invState && invState.avgCostPrice > 0 ? invState.avgCostPrice : 0;

      const wsRule = wholesaleByProductId.get(product.id);
      const wholesaleUnitPrice = wsRule ? resolveWholesaleBaseUnitPrice(wsRule) : 0;
      const pkgInfo = getProductPackageInfo(product);
      const nameMismatch = wsRule && wsRule.productName && wsRule.productName.trim() !== product.name.trim()
        ? wsRule.productName.trim()
        : '';

      const retailProfit =
        activeUnitCost > 0 && retailUnitPrice > 0 ? retailUnitPrice - activeUnitCost : null;
      const retailMarginPct =
        retailProfit !== null && retailUnitPrice > 0
          ? Math.round((retailProfit / retailUnitPrice) * 100)
          : null;

      return {
        product,
        unitBn,
        pkgInfo,
        nameMismatch,
        retailUnitPrice,
        wholesaleUnitPrice,
        activeUnitCost,
        activeEffectiveDate: activeToday?.effectiveDate || '',
        activeMatchedHistory: Boolean(activeToday?.matchedHistory),
        legacyInvCost,
        history,
        upcomingEntries,
        nextScheduled,
        stockMode,
        defaultSupplierId,
        supplierLedger,
        currentStock: invState?.currentStock ?? 0,
        retailProfit,
        retailMarginPct,
      };
    });
  }, [
    products,
    financeConfig,
    todayKey,
    itemStateByProductId,
    supplierLedgerById,
    wholesaleByProductId,
  ]);

  const stats = useMemo(() => {
    const total = rows.length;
    const costSet = rows.filter((r) => r.activeUnitCost > 0).length;
    const missing = total - costSet;
    const supplierCount = rows.filter((r) => r.stockMode === 'supplier').length;
    const ownCount = total - supplierCount;
    const scheduledCount = rows.filter((r) => r.upcomingEntries.length > 0).length;
    const pct = total > 0 ? Math.round((costSet / total) * 100) : 0;
    return { total, costSet, missing, supplierCount, ownCount, scheduledCount, pct };
  }, [rows]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      const cat = (p.category || '').trim();
      if (cat) set.add(cat);
    }
    return Array.from(set).sort();
  }, [products]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'missing' && r.activeUnitCost > 0) return false;
      if (filter === 'supplier' && r.stockMode !== 'supplier') return false;
      if (filter === 'own' && r.stockMode !== 'own') return false;
      if (filter === 'scheduled' && r.upcomingEntries.length === 0) return false;
      if (categoryFilter !== 'ALL' && (r.product.category || '').trim() !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const supName = r.supplierLedger?.supplier.name || '';
      return (
        r.product.name.toLowerCase().includes(q) ||
        (r.product.category || '').toLowerCase().includes(q) ||
        supName.toLowerCase().includes(q)
      );
    });
  }, [rows, filter, categoryFilter, search]);

  const allFilteredSelected =
    filteredRows.length > 0 && filteredRows.every((r) => selectedIds.has(r.product.id));

  function toggleSelectRow(productId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }

  function toggleSelectAllFiltered() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const r of filteredRows) next.delete(r.product.id);
      } else {
        for (const r of filteredRows) next.add(r.product.id);
      }
      return next;
    });
  }

  async function runBulkSourcing(
    patch: { stockMode?: InventoryStockMode; defaultSupplierId?: string },
    label: string
  ) {
    if (!canEdit || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    setBulkBusy(true);
    try {
      const res = await apiFetch('/api/inventory/bulk-stock-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productIds: ids,
          ...patch,
          resetOutOfStock: patch.stockMode === 'supplier' ? true : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'বাল্ক আপডেট হয়নি');
      if (data?.inventoryConfig) {
        await onInventorySaved(normalizeInventoryConfig(data.inventoryConfig));
      }
      showNotice(`${formatNumberBn(data?.updatedCount || ids.length)}টি পণ্য · ${label}`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'সমস্যা হয়েছে', true);
    } finally {
      setBulkBusy(false);
    }
  }

  async function runBulkCostUpdate() {
    if (!canEdit || selectedIds.size === 0) return;
    const rawVal = Number(bulkCostValue);
    if (!Number.isFinite(rawVal) || rawVal <= 0) return;

    const targetDate = effectiveDate || todayKey;
    let nextFin = financeConfig;
    let updatedCount = 0;

    for (const row of rows) {
      if (!selectedIds.has(row.product.id)) continue;
      const base =
        row.activeUnitCost > 0
          ? row.activeUnitCost
          : row.legacyInvCost > 0
            ? row.legacyInvCost
            : 0;
      let nextAmount = rawVal;
      if (bulkCostMode === 'add') nextAmount = base + rawVal;
      else if (bulkCostMode === 'sub') nextAmount = Math.max(0.01, base - rawVal);
      else if (bulkCostMode === 'pct_add') {
        if (base <= 0) continue;
        nextAmount = base * (1 + rawVal / 100);
      } else if (bulkCostMode === 'pct_sub') {
        if (base <= 0) continue;
        nextAmount = Math.max(0.01, base * (1 - rawVal / 100));
      }
      nextAmount = Math.round(nextAmount * 100) / 100;
      if (!Number.isFinite(nextAmount) || nextAmount <= 0) continue;

      nextFin = recordUniversalCostUpdate(nextFin, {
        costKey: row.product.id,
        unitCost: nextAmount,
        effectiveDate: targetDate,
        baselineCost: base > 0 ? base : undefined,
        note: `বাল্ক আপডেট (${formatNumberBn(selectedIds.size)}টি)`,
      });
      updatedCount += 1;
    }

    if (updatedCount === 0) {
      showNotice('শতাংশ পরিবর্তনের জন্য আগে পণ্যের বর্তমান খরচ সেট থাকা প্রয়োজন', true);
      return;
    }

    setBulkBusy(true);
    try {
      const res = await apiFetch('/api/finance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextFin),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'বাল্ক খরচ সেভ হয়নি');
      const saved = data?.financeConfig ? normalizeProfitLossConfig(data.financeConfig) : nextFin;
      await onFinanceSaved(saved, data?.auditEntry);
      setBulkCostValue('');
      showNotice(
        `${formatNumberBn(updatedCount)}টি পণ্যের খরচ ${fmtDateShort(targetDate)} থেকে আপডেট হয়েছে`
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'সমস্যা হয়েছে', true);
    } finally {
      setBulkBusy(false);
    }
  }

  const getDraft = (productId: string): DraftState =>
    drafts[productId] || { amount: '', note: '' };

  const patchDraft = (productId: string, patch: Partial<DraftState>) => {
    setDrafts((prev) => {
      const cur = prev[productId] || { amount: '', note: '' };
      return { ...prev, [productId]: { ...cur, ...patch } };
    });
  };

  async function saveCost(row: (typeof rows)[number], explicitDate?: string) {
    if (!canEdit) return;
    const draft = getDraft(row.product.id);
    const amount = Number(draft.amount);
    if (!Number.isFinite(amount) || amount <= 0) return;

    const targetDate = explicitDate || draft.effectiveDate || effectiveDate || todayKey;
    const baselineCost =
      row.activeUnitCost > 0
        ? row.activeUnitCost
        : row.legacyInvCost > 0
          ? row.legacyInvCost
          : undefined;

    const nextFin = recordUniversalCostUpdate(financeConfig, {
      costKey: row.product.id,
      unitCost: amount,
      effectiveDate: targetDate,
      baselineCost,
      note: draft.note.trim() || undefined,
    });

    setSavingId(row.product.id);
    try {
      const res = await apiFetch('/api/finance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextFin),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'সেভ হয়নি');
      const saved = data?.financeConfig ? normalizeProfitLossConfig(data.financeConfig) : nextFin;
      await onFinanceSaved(saved, data?.auditEntry);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[row.product.id];
        return next;
      });
      showNotice(
        targetDate > todayKey
          ? `${row.product.name} · ${fmtDateShort(targetDate)} থেকে ${fmtMoney(amount)}`
          : `${row.product.name} · ${fmtMoney(amount)} কার্যকর হয়েছে`
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'সমস্যা হয়েছে', true);
    } finally {
      setSavingId(null);
    }
  }

  async function removeEntry(row: (typeof rows)[number], dateKey: string) {
    if (!canEdit) return;
    const nextFin = removeUniversalCostHistoryEntry(financeConfig, row.product.id, dateKey);
    setSavingId(row.product.id);
    try {
      const res = await apiFetch('/api/finance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextFin),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'মুছা যায়নি');
      const saved = data?.financeConfig ? normalizeProfitLossConfig(data.financeConfig) : nextFin;
      await onFinanceSaved(saved, data?.auditEntry);
      showNotice(`${fmtDateShort(dateKey)} এর রেট মুছে গেছে`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'সমস্যা হয়েছে', true);
    } finally {
      setSavingId(null);
    }
  }

  async function updateSourcing(
    productId: string,
    productName: string,
    patch: { stockMode?: InventoryStockMode; defaultSupplierId?: string },
    label: string
  ) {
    if (!canEdit) return;
    setSourcingBusyId(productId);
    try {
      const res = await apiFetch(`/api/inventory/items/${encodeURIComponent(productId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'আপডেট হয়নি');
      if (data?.inventoryConfig) {
        await onInventorySaved(normalizeInventoryConfig(data.inventoryConfig));
      }
      showNotice(`${productName} · ${label}`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'সমস্যা হয়েছে', true);
    } finally {
      setSourcingBusyId(null);
    }
  }

  const isGlobalToday = effectiveDate === todayKey;
  const isGlobalFuture = effectiveDate > todayKey;

  return (
    <div className={`space-y-4 ${selectedIds.size > 0 ? 'pb-44 lg:pb-36' : 'pb-10'}`}>
      {/* Minimal Header + Inline Stats */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            কস্টিং ও সোর্সিং
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 tabular-nums">
            <span>
              সেট <strong className="text-slate-900">{formatNumberBn(stats.costSet)}/{formatNumberBn(stats.total)}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => setFilter((f) => (f === 'missing' ? 'all' : 'missing'))}
              className="hover:underline cursor-pointer"
            >
              বাকি{' '}
              <strong className={stats.missing > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                {formatNumberBn(stats.missing)}
              </strong>
            </button>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => onNavigateTab('inventory')}
              className="hover:underline cursor-pointer"
            >
              সাপ্লায়ার বাকি{' '}
              <strong className={totalSupplierDue > 0 ? 'text-rose-700' : 'text-slate-800'}>
                {fmtMoney(totalSupplierDue)}
              </strong>
            </button>
            {stats.scheduledCount > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => setFilter((f) => (f === 'scheduled' ? 'all' : 'scheduled'))}
                  className="hover:underline text-indigo-700 font-medium cursor-pointer"
                >
                  আসন্ন {formatNumberBn(stats.scheduledCount)}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab('inventory')}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>সাপ্লায়ার</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('profit-loss')}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>লাভ-ক্ষতি</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
          </button>
        </div>
      </div>

      {/* Subtle Progress Hairline */}
      <div className="h-1 w-full rounded-full bg-slate-200/70 overflow-hidden">
        <div
          className="h-full rounded-full bg-teal-600 transition-all duration-300"
          style={{ width: `${stats.pct}%` }}
        />
      </div>

      {/* Live Save Notice (floating on phone, quiet inline on desktop) */}
      {notice && (
        <div
          role="status"
          className={`fixed top-16 inset-x-3 z-50 shadow-lg sm:static sm:shadow-none flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
            notice.isError
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice.isError ? (
            <AlertCircle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span className="truncate">{notice.text}</span>
        </div>
      )}

      {/* Cross-Tab Universal Cost Integrity Alert (Shown ONLY when mismatches or missing universal costs exist) */}
      {costAudit.entries.length > 0 && (
        <div className="rounded-xl border border-amber-300/80 bg-amber-50/90 overflow-hidden">
          <div className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-amber-950">
                  {costAudit.mismatchCount > 0
                    ? `${formatNumberBn(costAudit.mismatchCount)}টি পণ্যে দুই রকম কেনামূল্য পাওয়া গেছে`
                    : `${formatNumberBn(costAudit.missingUniversalCount)}টি পণ্যের খরচ অন্য ট্যাবে আছে, এখানে নেই`}
                  {costAudit.mismatchCount > 0 && costAudit.missingUniversalCount > 0 && (
                    <span className="font-normal text-amber-900">
                      {' '}· আরও {formatNumberBn(costAudit.missingUniversalCount)}টি কস্টিংয়ে বাকি
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-amber-900/85 mt-0.5">
                  কস্টিং ও সোর্সিংই একমাত্র মূল রেট — নিচে থেকে মিলিয়ে নিলে হোলসেল, ক্যালকুলেটর ও লাভ-ক্ষতি সব একসাথে ঠিক থাকবে।
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 pl-6 sm:pl-0">
              <button
                type="button"
                onClick={() => setShowConflictsDetail((v) => !v)}
                className="h-8 px-3 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
              >
                {showConflictsDetail ? 'গুছান' : `বিস্তারিত দেখুন (${formatNumberBn(costAudit.entries.length)})`}
              </button>
            </div>
          </div>

          {showConflictsDetail && (
            <div className="border-t border-amber-200/80 divide-y divide-amber-200/60 bg-white/80">
              {costAudit.entries.map((entry) => {
                const isWs =
                  entry.type === 'wholesale_mismatch' ||
                  entry.type === 'missing_universal_from_wholesale';
                const isMismatch =
                  entry.type === 'wholesale_mismatch' ||
                  entry.type === 'inventory_mismatch';
                return (
                  <div
                    key={entry.id}
                    className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{entry.productName}</span>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                            isMismatch
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {entry.localSourceLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-700 leading-snug">
                        {entry.reasonBn}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        করণীয়: {entry.suggestionBn}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canEdit && (
                        <button
                          type="button"
                          disabled={resolvingConflictId === entry.id}
                          onClick={() => void adoptAuditCostToUniversal(entry)}
                          className="h-7 px-2.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {resolvingConflictId === entry.id
                            ? 'আপডেট হচ্ছে...'
                            : isMismatch
                              ? `৳${formatNumberBn(entry.localUnitCost)} কস্টিংয়ে নিন`
                              : 'কস্টিংয়ে আনুন'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigateTab(isWs ? 'wholesale' : 'inventory')}
                        className="h-7 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <span>{isWs ? 'হোলসেল' : 'ইনভেন্টরি'}</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Safe Product Name Sync & Unlinked Wholesale Notice (Zero Data Deleted) */}
      {(nameMismatches.length > 0 || unlinkedWholesaleItems.length > 0) && (
        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="text-xs text-indigo-950 leading-relaxed min-w-0">
            {nameMismatches.length > 0 && (
              <p className="font-semibold">
                {formatNumberBn(nameMismatches.length)}টি পণ্যের নাম পাইকারি ও ক্যাটালগে আলাদা আছে
              </p>
            )}
            {unlinkedWholesaleItems.length > 0 && (
              <p className="text-[11px] text-indigo-900/90">
                পাইকারিতে {formatNumberBn(unlinkedWholesaleItems.length)}টি আলাদা পণ্য আছে (কোনো ডাটা মুছে ফেলা হয়নি — চাইলে ক্যাটালগের সাথে লিংক করতে পারবেন)।
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canEdit && nameMismatches.length > 0 && (
              <button
                type="button"
                disabled={syncingNames}
                onClick={() => void handleSyncAllProductNames()}
                className="h-8 px-3 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {syncingNames ? 'মিলানো হচ্ছে...' : 'সব নাম মিলিয়ে নিন'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('wholesale')}
              className="h-8 px-2.5 rounded-lg border border-indigo-200 bg-white hover:bg-indigo-50 text-indigo-900 text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <span>হোলসেল</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {/* Compact Toolbar: Search + Filter + Active Effective Date */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="পণ্য বা সাপ্লায়ার..."
            className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/60 overflow-x-auto no-scrollbar shrink-0">
          {(
            [
              { key: 'all', label: 'সব' },
              { key: 'missing', label: 'বাকি' },
              { key: 'supplier', label: 'সাপ্লায়ার' },
              { key: 'own', label: 'নিজের' },
              { key: 'scheduled', label: 'আসন্ন' },
            ] as { key: FilterKey; label: string }[]
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setFilter(t.key)}
              className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                filter === t.key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setEffectiveDate(todayKey)}
            className={`h-10 px-3 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              isGlobalToday
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            আজ থেকে
          </button>
          <div className="relative flex items-center">
            <Calendar className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value || todayKey)}
              aria-label="কার্যকর তারিখ"
              className={`h-10 pl-8 pr-2.5 rounded-xl border text-xs font-medium tabular-nums focus:outline-none focus:border-teal-600 ${
                isGlobalFuture
                  ? 'border-indigo-300 bg-indigo-50/70 text-indigo-800'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            />
          </div>
        </div>
      </div>

      {/* Category filter + quick category select */}
      {categories.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('ALL')}
            className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
              categoryFilter === 'ALL'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            সব ক্যাটাগরি
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter((prev) => (prev === cat ? 'ALL' : cat))}
              className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                categoryFilter === cat
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Minimal Product Matrix */}
      <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden divide-y divide-slate-100">
        {canEdit && filteredRows.length > 0 && (
          <div className="px-3.5 sm:px-4 lg:px-5 py-2.5 bg-slate-50/90 flex items-center justify-between gap-2 text-xs">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none text-slate-700 font-medium">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAllFiltered}
                className="h-4 w-4 accent-teal-700 rounded cursor-pointer"
              />
              <span>
                {allFilteredSelected
                  ? `সব ${formatNumberBn(filteredRows.length)}টি সিলেক্ট আছে`
                  : categoryFilter !== 'ALL'
                    ? `"${categoryFilter}" এর সব (${formatNumberBn(filteredRows.length)}) সিলেক্ট`
                    : `সব সিলেক্ট (${formatNumberBn(filteredRows.length)})`}
              </span>
            </label>
            {selectedIds.size > 0 && (
              <span className="text-[11px] font-semibold text-teal-800 tabular-nums">
                {formatNumberBn(selectedIds.size)}টি নির্বাচিত
              </span>
            )}
          </div>
        )}
        {filteredRows.length === 0 ? (
          <div className="py-14 text-center text-sm text-slate-400">
            কোনো পণ্য পাওয়া যায়নি
          </div>
        ) : (
          filteredRows.map((row) => {
            const draft = getDraft(row.product.id);
            const isOpen = expandedId === row.product.id;
            const isSaving = savingId === row.product.id;
            const isBusy = sourcingBusyId === row.product.id;
            const rowDate = draft.effectiveDate || effectiveDate;
            const isRowFuture = rowDate > todayKey;
            const historyDesc = [...row.history].reverse();
            const isSelected = selectedIds.has(row.product.id);

            return (
              <div
                key={row.product.id}
                className={
                  isSelected
                    ? 'bg-teal-50/45'
                    : isOpen
                      ? 'bg-slate-50/60'
                      : 'bg-white'
                }
              >
                {/* Single Clean Row (Desktop) / Airy Card (Mobile) */}
                <div className="p-3.5 sm:px-4 lg:px-5 flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-4 hover:bg-slate-50/50 transition-colors">
                  {/* Product Name & Quiet Meta */}
                  <div className="lg:w-[28%] min-w-0 flex items-start gap-2.5">
                    {canEdit && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectRow(row.product.id)}
                        aria-label={`${row.product.name} সিলেক্ট করুন`}
                        className="h-4.5 w-4.5 mt-0.5 accent-teal-700 rounded cursor-pointer shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 lg:block">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {row.product.name}
                        </p>
                        {row.pkgInfo.badgeText && (
                          <span
                            title="প্যাকেজ/কম্বো — এটি প্রতি কেজি রেট নাও হতে পারে"
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-violet-50 text-violet-800 border border-violet-200"
                          >
                            {row.pkgInfo.badgeText}
                          </span>
                        )}
                        {row.nameMismatch && (
                          <span
                            title={`হোলসেলে লেখা আছে: ${row.nameMismatch}`}
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200"
                          >
                            নাম আলাদা
                          </span>
                        )}
                      </div>
                      {/* Mobile-only Current Cost Snapshot */}
                      <div className="lg:hidden text-right shrink-0 tabular-nums">
                        {row.activeUnitCost > 0 ? (
                          <span className="text-sm font-bold text-slate-900">
                            {fmtMoney(row.activeUnitCost)}
                            <span className="text-[11px] font-normal text-slate-400">
                              /{row.pkgInfo.isPackage ? 'প্যাকেজ' : row.unitBn}
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-amber-600">—</span>
                        )}
                      </div>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500 tabular-nums">
                      <span>
                        খুচরা {fmtMoney(row.retailUnitPrice)}/{row.pkgInfo.isPackage ? 'প্যাকেজ' : row.unitBn}
                      </span>
                      {row.wholesaleUnitPrice > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-teal-800 font-medium">
                            পাইকারি {fmtMoney(row.wholesaleUnitPrice)}/{row.unitBn}
                          </span>
                        </>
                      )}
                      {row.retailProfit !== null && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span
                            className={
                              row.retailProfit < 0
                                ? 'font-semibold text-rose-700'
                                : 'font-medium text-emerald-700'
                            }
                          >
                            {row.retailProfit < 0 ? '−' : '+'}
                            {fmtMoney(Math.abs(row.retailProfit))} ({formatNumberBn(row.retailMarginPct ?? 0)}%)
                          </span>
                        </>
                      )}
                      {row.nextScheduled && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-indigo-700 font-medium">
                            {fmtDateShort(row.nextScheduled.effectiveDate)} → {fmtMoney(row.nextScheduled.unitCost)}
                          </span>
                        </>
                      )}
                    </div>
                    </div>
                  </div>

                  {/* Sourcing Toggle + Compact Supplier Select */}
                  <div className="lg:w-[27%] flex items-center gap-2 min-w-0">
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 shrink-0">
                      <button
                        type="button"
                        disabled={!canEdit || isBusy}
                        onClick={() => {
                          if (row.stockMode === 'supplier') return;
                          void updateSourcing(
                            row.product.id,
                            row.product.name,
                            { stockMode: 'supplier' },
                            'সাপ্লায়ার'
                          );
                        }}
                        className={`h-9 sm:h-7 px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50 ${
                          row.stockMode === 'supplier'
                            ? 'bg-white text-teal-800 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <Truck className="h-3 w-3" />
                        সাপ্লায়ার
                      </button>
                      <button
                        type="button"
                        disabled={!canEdit || isBusy}
                        onClick={() => {
                          if (row.stockMode === 'own') return;
                          void updateSourcing(
                            row.product.id,
                            row.product.name,
                            { stockMode: 'own' },
                            'নিজের স্টক'
                          );
                        }}
                        className={`h-9 sm:h-7 px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50 ${
                          row.stockMode === 'own'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <Warehouse className="h-3 w-3" />
                        নিজের
                      </button>
                    </div>

                    {row.stockMode === 'supplier' && inventoryConfig.suppliers.length > 0 ? (
                      <select
                        disabled={!canEdit || isBusy}
                        value={row.defaultSupplierId}
                        onChange={(e) => {
                          const supId = e.target.value;
                          const supName =
                            inventoryConfig.suppliers.find((s) => s.id === supId)?.name || 'সরানো হয়েছে';
                          void updateSourcing(
                            row.product.id,
                            row.product.name,
                            { defaultSupplierId: supId },
                            supName
                          );
                        }}
                        className="flex-1 min-w-0 h-9 sm:h-7 px-2 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700 focus:outline-none focus:border-teal-600 truncate"
                      >
                        <option value="">সাপ্লায়ার...</option>
                        {inventoryConfig.suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    ) : row.stockMode === 'own' ? (
                      <span className="text-[11px] text-slate-400 tabular-nums truncate">
                        স্টক {formatNumberBn(row.currentStock)} {row.unitBn}
                      </span>
                    ) : null}
                  </div>

                  {/* Desktop Current Cost */}
                  <div className="hidden lg:block lg:w-[14%] text-right tabular-nums shrink-0">
                    {row.activeUnitCost > 0 ? (
                      <>
                        <p className="text-sm font-bold text-slate-900">
                          {fmtMoney(row.activeUnitCost)}
                          <span className="text-[11px] font-normal text-slate-400">
                            /{row.unitBn}
                          </span>
                        </p>
                        {row.activeEffectiveDate && (
                          <p className="text-[10px] text-slate-400">
                            {fmtDateShort(row.activeEffectiveDate)} থেকে
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="text-xs font-medium text-amber-600">সেট নেই</span>
                    )}
                  </div>

                  {/* Fast Inline Cost Entry + Save + More */}
                  <div className="lg:w-[31%] flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      disabled={!canEdit || isSaving}
                      value={draft.amount}
                      onChange={(e) => patchDraft(row.product.id, { amount: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && draft.amount) {
                          e.preventDefault();
                          void saveCost(row);
                        }
                      }}
                      placeholder={
                        row.activeUnitCost > 0 ? `৳${row.activeUnitCost}` : `খরচ /${row.unitBn}`
                      }
                      className="flex-1 min-w-0 h-10 sm:h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 tabular-nums focus:outline-none focus:border-teal-600"
                    />
                    <button
                      type="button"
                      disabled={!canEdit || isSaving || !draft.amount || Number(draft.amount) <= 0}
                      onClick={() => void saveCost(row)}
                      className={`h-10 sm:h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                        isRowFuture
                          ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                          : 'bg-teal-700 hover:bg-teal-800 text-white'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{isSaving ? '...' : isRowFuture ? fmtDateShort(rowDate) : 'সেভ'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : row.product.id)}
                      title="তারিখ, নোট ও ইতিহাস"
                      aria-label="তারিখ, নোট ও ইতিহাস"
                      className={`h-10 w-10 sm:h-9 sm:w-9 rounded-xl border inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isOpen
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      {row.history.length > 0 ? (
                        <History className="h-4 w-4" />
                      ) : (
                        <SlidersHorizontal className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Clean Expandable Maintenance Drawer (Date, Note, Timeline) */}
                {isOpen && (
                  <div className="px-3.5 sm:px-4 lg:px-5 pb-4 pt-2 border-t border-slate-200/70 space-y-3">
                    {canEdit && (
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="date"
                          value={rowDate}
                          onChange={(e) =>
                            patchDraft(row.product.id, {
                              effectiveDate: e.target.value || todayKey,
                            })
                          }
                          className="sm:col-span-4 h-10 sm:h-9 px-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 tabular-nums focus:outline-none focus:border-teal-600"
                        />
                        <input
                          type="text"
                          value={draft.note}
                          onChange={(e) => patchDraft(row.product.id, { note: e.target.value })}
                          placeholder="নোট (ঐচ্ছিক)"
                          className="sm:col-span-6 h-10 sm:h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-teal-600"
                        />
                        <button
                          type="button"
                          disabled={isSaving || !draft.amount || Number(draft.amount) <= 0}
                          onClick={() => void saveCost(row, rowDate)}
                          className="sm:col-span-2 h-10 sm:h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                        >
                          {rowDate > todayKey ? 'পরিকল্পনা' : 'আপডেট'}
                        </button>
                      </div>
                    )}

                    {/* Universal Quick Retail & Wholesale Base Price Updater (Past Orders Stay Locked!) */}
                    {canEdit && (
                      <div className="rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="flex items-end gap-2">
                          <div className="flex-1 min-w-0">
                            <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                              খুচরা বিক্রি দাম ({row.pkgInfo.isPackage ? 'প্যাকেজ মূল্য' : `প্রতি ${row.unitBn}`}, ৳)
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={retailDrafts[row.product.id] ?? ''}
                              onChange={(e) =>
                                setRetailDrafts((prev) => ({
                                  ...prev,
                                  [row.product.id]: e.target.value,
                                }))
                              }
                              placeholder={`বর্তমান: ${row.product.price}`}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-teal-600"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={
                              savingPriceKey === `r-${row.product.id}` ||
                              !(retailDrafts[row.product.id] ?? '').trim()
                            }
                            onClick={() => void handleSaveRetailPrice(row)}
                            className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
                          >
                            {savingPriceKey === `r-${row.product.id}` ? '...' : 'আপডেট'}
                          </button>
                        </div>

                        <div className="flex items-end gap-2">
                          <div className="flex-1 min-w-0">
                            <label className="block text-[10px] font-semibold text-teal-900 mb-1">
                              পাইকারি বেস দাম (প্রতি {row.unitBn}, ৳)
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={wsBaseDrafts[row.product.id] ?? ''}
                              onChange={(e) =>
                                setWsBaseDrafts((prev) => ({
                                  ...prev,
                                  [row.product.id]: e.target.value,
                                }))
                              }
                              placeholder={
                                row.wholesaleUnitPrice > 0
                                  ? `বর্তমান: ${row.wholesaleUnitPrice}`
                                  : 'যেমন: 80'
                              }
                              className="w-full h-9 px-2.5 rounded-lg border border-teal-200 bg-teal-50/40 focus:bg-white text-xs font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-teal-600"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={
                              savingPriceKey === `w-${row.product.id}` ||
                              !(wsBaseDrafts[row.product.id] ?? '').trim()
                            }
                            onClick={() => void handleSaveWholesaleBasePrice(row)}
                            className="h-9 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
                          >
                            {savingPriceKey === `w-${row.product.id}` ? '...' : 'আপডেট'}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Supplier Due Quick Snapshot */}
                    {row.stockMode === 'supplier' && row.supplierLedger && (
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {row.supplierLedger.supplier.name} · বাকি{' '}
                        <strong
                          className={
                            row.supplierLedger.totalDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                          }
                        >
                          {fmtMoney(row.supplierLedger.totalDue)}
                        </strong>
                        <span aria-hidden="true" className="mx-1.5 text-slate-300">·</span>
                        {formatNumberBn(row.supplierLedger.orderCount)} অর্ডার
                      </p>
                    )}

                    {/* Compact Timeline */}
                    {historyDesc.length === 0 ? (
                      <p className="text-xs text-slate-400">ইতিহাস নেই</p>
                    ) : (
                      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
                        {historyDesc.map((entry, idx) => {
                          const prev = historyDesc[idx + 1];
                          const delta = prev ? entry.unitCost - prev.unitCost : 0;
                          const isFuture = entry.effectiveDate > todayKey;
                          const isActive =
                            !isFuture &&
                            row.activeEffectiveDate === entry.effectiveDate &&
                            row.activeMatchedHistory;

                          return (
                            <div
                              key={`${row.product.id}-${entry.effectiveDate}`}
                              className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                                isActive ? 'bg-teal-50/40' : isFuture ? 'bg-indigo-50/35' : ''
                              }`}
                            >
                              <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-semibold text-slate-900 tabular-nums">
                                  {fmtDateShort(entry.effectiveDate)}
                                </span>
                                <span
                                  className={`font-medium ${
                                    isActive
                                      ? 'text-teal-700'
                                      : isFuture
                                        ? 'text-indigo-700'
                                        : 'text-slate-400'
                                  }`}
                                >
                                  {isActive ? 'চলমান' : isFuture ? 'আসন্ন' : 'পূর্বের'}
                                </span>
                                {entry.note && (
                                  <span className="text-slate-500 truncate max-w-[180px]">
                                    · {entry.note}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                                {prev && Math.abs(delta) > 0.001 && (
                                  <span
                                    className={`text-[11px] font-medium ${
                                      delta > 0 ? 'text-rose-600' : 'text-emerald-600'
                                    }`}
                                  >
                                    {delta > 0 ? '+' : '−'}
                                    {fmtMoney(Math.abs(delta))}
                                  </span>
                                )}
                                <span className="font-bold text-slate-900">
                                  {fmtMoney(entry.unitCost)}
                                </span>
                                {canEdit && (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => void removeEntry(row, entry.effectiveDate)}
                                    aria-label="মুছে ফেলুন"
                                    className="h-7 w-7 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 inline-flex items-center justify-center cursor-pointer disabled:opacity-40"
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
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Shared Floating Bulk Action Dock */}
      {canEdit && (
        <BulkActionDock
          count={selectedIds.size}
          unitLabel="টি পণ্য"
          busy={bulkBusy}
          totalFilteredCount={filteredRows.length}
          allFilteredSelected={allFilteredSelected}
          onSelectAllFiltered={toggleSelectAllFiltered}
          onClear={() => setSelectedIds(new Set())}
          quickActions={
            <>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void runBulkSourcing({ stockMode: 'supplier' }, 'সাপ্লায়ার স্টক')}
                className="h-8 px-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Truck className="h-3.5 w-3.5" />
                <span>সাপ্লায়ার</span>
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void runBulkSourcing({ stockMode: 'own' }, 'নিজের স্টক')}
                className="h-8 px-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Warehouse className="h-3.5 w-3.5" />
                <span>নিজের</span>
              </button>
            </>
          }
        >
          {inventoryConfig.suppliers.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                value={bulkSupplierId}
                onChange={(e) => setBulkSupplierId(e.target.value)}
                aria-label="ডিফল্ট সাপ্লায়ার"
                className="h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white focus:outline-none focus:border-teal-400 max-w-[165px]"
              >
                <option value="">সাপ্লায়ার বাছাই...</option>
                {inventoryConfig.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={bulkBusy || !bulkSupplierId}
                onClick={() => {
                  const supName =
                    inventoryConfig.suppliers.find((s) => s.id === bulkSupplierId)?.name ||
                    'সাপ্লায়ার';
                  void runBulkSourcing(
                    { stockMode: 'supplier', defaultSupplierId: bulkSupplierId },
                    `সাপ্লায়ার: ${supName}`
                  );
                }}
                className="h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                বসান
              </button>
            </div>
          )}

          <div className="flex items-center gap-1.5 flex-wrap">
            <select
              value={bulkCostMode}
              onChange={(e) =>
                setBulkCostMode(
                  e.target.value as 'set' | 'add' | 'sub' | 'pct_add' | 'pct_sub'
                )
              }
              aria-label="খরচ পরিবর্তনের ধরন"
              className="h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white focus:outline-none focus:border-teal-400"
            >
              <option value="set">নতুন খরচ (৳)</option>
              <option value="add">+ টাকা বাড়ান</option>
              <option value="sub">− টাকা কমান</option>
              <option value="pct_add">+ % বাড়ান</option>
              <option value="pct_sub">− % কমান</option>
            </select>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={bulkCostValue}
              onChange={(e) => setBulkCostValue(e.target.value)}
              placeholder={bulkCostMode.startsWith('pct') ? '%' : '৳'}
              className="w-20 h-8 px-2 rounded-lg bg-white text-slate-900 text-xs font-semibold tabular-nums focus:outline-none"
            />
            <button
              type="button"
              disabled={bulkBusy || !bulkCostValue || Number(bulkCostValue) <= 0}
              onClick={() => void runBulkCostUpdate()}
              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              খরচ প্রয়োগ ({fmtDateShort(effectiveDate)})
            </button>
          </div>
        </BulkActionDock>
      )}
    </div>
  );
}
