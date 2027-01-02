import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BellRing,
  CheckCircle2,
  FileText,
  PackageCheck,
  PackageX,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  TrendingUp,
  Truck,
  UserPlus,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import type {
  InventoryConfig,
  InventoryUnit,
  Order,
  Product,
  ProfitLossConfig,
  PurchasePaymentStatus,
  UserRole,
} from '../types';
import { apiFetch } from '../utils/api';
import { formatNumberBn } from '../utils/productPricing';
import {
  computeInventorySummary,
  computeOrderSourcingTotals,
  computeSupplierLedgers,
  getDhakaDateStr,
  inferProductUnit,
  inventoryUnitLabelBn,
  type InventoryDateRange,
} from '../utils/inventory';
import { SupplierOrdersPanel } from './SupplierOrdersPanel';
import { SupplierInvoiceModal } from './SupplierInvoiceModal';
import { BulkActionDock } from './BulkActionDock';
import {
  DEFAULT_DATE_FILTER,
  isDateInFilter,
  type DateFilterState,
} from '../utils/dateFilter';
import { DateFilterBar } from './DateFilterBar';

interface InventoryViewProps {
  products: Product[];
  orders: Order[];
  inventoryConfig: InventoryConfig;
  financeConfig?: ProfitLossConfig;
  userRole: UserRole;
  shopName?: string;
  shopPhone?: string;
  onInventorySaved: (next: InventoryConfig) => Promise<boolean | void> | void;
}

type SubTabKey = 'stock' | 'orders' | 'purchase' | 'suppliers' | 'returns';

const RANGE_OPTIONS: { key: InventoryDateRange; label: string }[] = [
  { key: 'today', label: 'আজকে' },
  { key: 'yesterday', label: 'গতকাল' },
  { key: '7d', label: 'গত ৭ দিন' },
  { key: '30d', label: '১ মাস' },
  { key: 'all', label: 'সব' },
];

const PAYMENT_METHOD_LABEL: Record<string, string> = {
  cash: 'নগদ',
  bkash: 'বিকাশ',
  nagad: 'নগদ (অ্যাপ)',
  bank: 'ব্যাংক',
};

function fmtMoney(n: number): string {
  return `৳${formatNumberBn(Math.round(n))}`;
}

export function InventoryView({
  products,
  orders,
  inventoryConfig,
  financeConfig,
  userRole,
  shopName,
  shopPhone,
  onInventorySaved,
}: InventoryViewProps) {
  const canEdit = userRole === 'owner' || userRole === 'admin';

  const [subTab, setSubTab] = useState<SubTabKey>('stock');
  const [range, setRange] = useState<InventoryDateRange>('today');
  const [purchaseDateFilter, setPurchaseDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [paymentDateFilter, setPaymentDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [returnDateFilter, setReturnDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkSupplierId, setBulkSupplierId] = useState('');
  const [bulkStockMode, setBulkStockMode] = useState<'add' | 'subtract' | 'set'>('add');
  const [bulkStockValue, setBulkStockValue] = useState('');
  const [bulkThreshold, setBulkThreshold] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  // Inline item edit drafts (stock adjust + reminder threshold)
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemDraft, setItemDraft] = useState<{
    currentStock: string;
    lowStockThreshold: string;
    unit: InventoryUnit;
    avgCostPrice: string;
    note: string;
  }>({
    currentStock: '0',
    lowStockThreshold: '0',
    unit: 'kg',
    avgCostPrice: '0',
    note: '',
  });

  // Purchase form state
  const [purSupplierId, setPurSupplierId] = useState('');
  const [purProductId, setPurProductId] = useState(() => products[0]?.id || '');
  const [purQty, setPurQty] = useState('');
  const [purUnit, setPurUnit] = useState<InventoryUnit>('kg');
  const [purCost, setPurCost] = useState('');
  const [purStatus, setPurStatus] = useState<PurchasePaymentStatus>('paid');
  const [purPaid, setPurPaid] = useState('');
  const [purDate, setPurDate] = useState(() => getDhakaDateStr());
  const [purNote, setPurNote] = useState('');

  // Supplier form state
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supNote, setSupNote] = useState('');

  // Pay supplier inline state
  const [payingSupplierId, setPayingSupplierId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'bkash' | 'nagad' | 'bank'>('cash');
  const [payNote, setPayNote] = useState('');

  // Supplier invoice modal state
  const [invoiceSupplierId, setInvoiceSupplierId] = useState<string | null>(null);

  // Return inspection state
  const [retOrderId, setRetOrderId] = useState('');
  const [retProductId, setRetProductId] = useState(() => products[0]?.id || '');
  const [retQty, setRetQty] = useState('1');
  const [retCondition, setRetCondition] = useState<'good' | 'damaged'>('good');
  const [retNote, setRetNote] = useState('');

  // Confirm delete inline (no window.confirm)
  const [confirmDeletePurId, setConfirmDeletePurId] = useState<string | null>(null);
  const [confirmDeleteSupId, setConfirmDeleteSupId] = useState<string | null>(null);

  const summary = useMemo(
    () => computeInventorySummary(inventoryConfig, products, range),
    [inventoryConfig, products, range]
  );

  const ledgers = useMemo(
    () => computeSupplierLedgers(inventoryConfig),
    [inventoryConfig]
  );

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
    const list = summary.rows.filter((r) => {
      if (categoryFilter !== 'ALL' && (r.product.category || '').trim() !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.product.name.toLowerCase().includes(q) ||
        (r.product.category || '').toLowerCase().includes(q)
      );
    });
    // Sort: out of stock first, then low stock, then normal
    return [...list].sort((a, b) => {
      const score = (x: typeof a) => (x.isOutOfStock ? 0 : x.isLowStock ? 1 : 2);
      return score(a) - score(b);
    });
  }, [summary.rows, categoryFilter, search]);

  const allFilteredSelected =
    filteredRows.length > 0 && filteredRows.every((r) => selectedIds.has(r.product.id));

  function toggleSelectItem(productId: string) {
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

  async function runSelectiveBulk(
    payload: {
      stockMode?: 'own' | 'supplier';
      defaultSupplierId?: string;
      markedOutOfStock?: boolean;
      resetOutOfStock?: boolean;
      lowStockThreshold?: number;
      stockAdjustMode?: 'add' | 'subtract' | 'set';
      stockAdjustValue?: number;
    },
    successLabel: string
  ) {
    if (!canEdit || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    setBusy(true);
    try {
      const res = await apiFetch('/api/inventory/bulk-stock-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productIds: ids, ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'বাল্ক আপডেট করা যায়নি।');
      await commitInventory(
        data.inventoryConfig,
        `${formatNumberBn(data.updatedCount || ids.length)}টি পণ্য · ${successLabel}`
      );
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'সমস্যা হয়েছে।', true);
    } finally {
      setBusy(false);
    }
  }

  const alertRows = useMemo(
    () => summary.rows.filter((r) => r.isOutOfStock || r.isLowStock),
    [summary.rows]
  );

  const selectedPurTotal = useMemo(() => {
    const q = Number(purQty) || 0;
    const c = Number(purCost) || 0;
    return q > 0 && c > 0 ? Math.round(q * c * 100) / 100 : 0;
  }, [purQty, purCost]);

  const recentOrdersForReturn = useMemo(
    () => orders.slice(0, 60),
    [orders]
  );

  const orderTotals = useMemo(
    () => computeOrderSourcingTotals(inventoryConfig),
    [inventoryConfig]
  );

  const pendingOrderCount = useMemo(() => {
    const seen = new Set((inventoryConfig.orderPurchases || []).map((op) => op.orderId));
    return orders.filter((o) => o.status !== 'cancelled' && !seen.has(o.id)).length;
  }, [orders, inventoryConfig.orderPurchases]);

  function showMsg(text: string, isError = false) {
    setNotice({ text, isError });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }

  async function commitInventory(next: InventoryConfig, successText: string) {
    const cloudOk = await onInventorySaved(next);
    if (cloudOk === false) {
      showMsg('হিসাব সেভ করা যায়নি — আবার চেষ্টা করুন।', true);
      return;
    }
    showMsg(successText);
  }

  async function toggleItemQuickField(
    productId: string,
    patch: { stockMode?: 'own' | 'supplier'; markedOutOfStock?: boolean },
    successText: string
  ) {
    if (!canEdit) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/inventory/items/${encodeURIComponent(productId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'আপডেট করা যায়নি।');
      await commitInventory(data.inventoryConfig, successText);
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'সমস্যা হয়েছে।', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkStockMode(mode: 'own' | 'supplier') {
    if (!canEdit) return;
    setBusy(true);
    try {
      const res = await apiFetch('/api/inventory/bulk-stock-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stockMode: mode,
          resetOutOfStock: mode === 'supplier',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'মোড পরিবর্তন করা যায়নি।');
      await commitInventory(
        data.inventoryConfig,
        mode === 'supplier'
          ? 'সব পণ্য “সাপ্লায়ার স্টক (সবসময় চালু)” মোডে সেট হয়েছে — শেষ মার্ক না করা পর্যন্ত চালু থাকবে!'
          : 'সব পণ্য “নিজের স্টক” মোডে ফিরে গেছে।'
      );
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'সমস্যা হয়েছে।', true);
    } finally {
      setBusy(false);
    }
  }

  function startEditItem(row: (typeof summary.rows)[number]) {
    setEditingItemId(row.product.id);
    setItemDraft({
      currentStock: String(row.state.currentStock),
      lowStockThreshold: String(row.state.lowStockThreshold || 0),
      unit: row.state.unit,
      avgCostPrice: String(row.state.avgCostPrice || 0),
      note: '',
    });
  }

  async function saveItemState(productId: string) {
    if (!canEdit) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/inventory/items/${encodeURIComponent(productId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentStock: Number(itemDraft.currentStock) || 0,
          lowStockThreshold: Number(itemDraft.lowStockThreshold) || 0,
          unit: itemDraft.unit,
          avgCostPrice: Number(itemDraft.avgCostPrice) || 0,
          note: itemDraft.note.trim() || 'স্টক ও রিমাইন্ডার আপডেট',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'সেভ করা যায়নি।');
      await commitInventory(data.inventoryConfig, 'স্টক ও লো-স্টক রিমাইন্ডার সেভ হয়েছে।');
      setEditingItemId(null);
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'সমস্যা হয়েছে।', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddPurchase(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    const pid = purProductId || products[0]?.id || '';
    if (!pid || (Number(purQty) || 0) <= 0) {
      showMsg('পণ্য ও সঠিক পরিমাণ দিন।', true);
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/inventory/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplierId: purSupplierId,
          productId: pid,
          quantity: Number(purQty) || 0,
          unit: purUnit,
          unitCost: Number(purCost) || 0,
          paymentStatus: purStatus,
          paidAmount: purStatus === 'partial' ? Number(purPaid) || 0 : undefined,
          date: purDate,
          note: purNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'ক্রয় এন্ট্রি যোগ করা যায়নি।');
      await commitInventory(data.inventoryConfig, 'মাল কেনা ও স্টক আপডেট হয়ে গেছে!');
      setPurQty('');
      setPurCost('');
      setPurPaid('');
      setPurNote('');
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'সমস্যা হয়েছে।', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePurchase(id: string) {
    if (!canEdit) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/inventory/purchases/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'মুছা যায়নি।');
      await commitInventory(data.inventoryConfig, 'ক্রয় এন্ট্রি বাতিল ও স্টক সমন্বয় করা হয়েছে।');
      setConfirmDeletePurId(null);
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'সমস্যা হয়েছে।', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSupplier(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    if (!supName.trim()) {
      showMsg('সাপ্লায়ারের নাম দিন।', true);
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/inventory/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: supName.trim(),
          phone: supPhone.trim(),
          address: supAddress.trim(),
          note: supNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'সাপ্লায়ার যোগ করা যায়নি।');
      await commitInventory(data.inventoryConfig, 'নতুন সাপ্লায়ার যোগ হয়েছে!');
      setSupName('');
      setSupPhone('');
      setSupAddress('');
      setSupNote('');
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'সমস্যা হয়েছে।', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSupplier(id: string) {
    if (!canEdit) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/inventory/suppliers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'মুছা যায়নি।');
      await commitInventory(data.inventoryConfig, 'সাপ্লায়ার মুছে ফেলা হয়েছে।');
      setConfirmDeleteSupId(null);
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'সমস্যা হয়েছে।', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordPayment(supplierId: string) {
    if (!canEdit) return;
    const amt = Number(payAmount) || 0;
    if (amt <= 0) {
      showMsg('সঠিক টাকার পরিমাণ দিন।', true);
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/inventory/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplierId,
          amount: amt,
          method: payMethod,
          note: payNote.trim(),
          date: getDhakaDateStr(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'পেমেন্ট সেভ হয়নি।');
      await commitInventory(data.inventoryConfig, 'সাপ্লায়ারকে পেমেন্ট রেকর্ড হয়েছে!');
      setPayingSupplierId(null);
      setPayAmount('');
      setPayNote('');
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'সমস্যা হয়েছে।', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    const pid = retProductId || products[0]?.id || '';
    if (!pid || (Number(retQty) || 0) <= 0) {
      showMsg('পণ্য ও পরিমাণ দিন।', true);
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/inventory/returns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: retOrderId || undefined,
          productId: pid,
          quantity: Number(retQty) || 0,
          condition: retCondition,
          note: retNote.trim(),
          date: getDhakaDateStr(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'রিটার্ন এন্ট্রি হয়নি।');
      await commitInventory(
        data.inventoryConfig,
        retCondition === 'good'
          ? 'পার্সেল ঠিক আছে — স্টকে যোগ করে দেওয়া হয়েছে!'
          : 'নষ্ট পার্সেল হিসেবে রেকর্ড হয়েছে (স্টকে যোগ করা হয়নি)।'
      );
      setRetOrderId('');
      setRetQty('1');
      setRetNote('');
    } catch (err) {
      showMsg(err instanceof Error ? err.message : 'সমস্যা হয়েছে।', true);
    } finally {
      setBusy(false);
    }
  }

  function handlePickReturnOrder(orderId: string) {
    setRetOrderId(orderId);
    if (!orderId) return;
    const ord = orders.find((o) => o.id === orderId);
    if (!ord) return;
    const targetProd = ord.productId
      ? products.find((p) => p.id === ord.productId)
      : products.find((p) =>
          (ord.productName || '').toLowerCase().includes(p.name.toLowerCase())
        );
    if (targetProd) setRetProductId(targetProd.id);
    setRetQty(String(ord.quantity || 1));
  }

  return (
    <div className="space-y-5">
      {/* Header banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#064e3b] via-[#0f766e] to-[#115e59] p-5 text-white shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <Warehouse className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold">সহজ ইনভেন্টরি ও সাপ্লায়ার</h2>
              <p className="text-xs text-emerald-100">
                নিজের স্টক ও সাপ্লায়ার থেকে সরাসরি ডেলিভারি—দুটোই এক সাথে চলবে • প্রতিটি হিসাব ক্লাউডে নিরাপদে সেভ থাকে
              </p>
            </div>
          </div>
          {!canEdit && (
            <span className="inline-flex w-fit items-center rounded-lg bg-white/15 px-3 py-1 text-xs font-medium text-emerald-50">
              শুধু দেখার অনুমতি (রিড-অনলি)
            </span>
          )}
        </div>

        {/* 5 Simple Sub-tabs */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {(
            [
              { key: 'stock', label: 'স্টক ও রিপোর্ট', icon: TrendingUp },
              {
                key: 'orders',
                label:
                  pendingOrderCount > 0
                    ? `অর্ডার ও সাপ্লায়ার (${formatNumberBn(pendingOrderCount)})`
                    : 'অর্ডার ও সাপ্লায়ার',
                icon: Wallet,
              },
              { key: 'purchase', label: 'মাল কেনা (+ স্টক)', icon: ArrowDownLeft },
              { key: 'suppliers', label: 'সাপ্লায়ার ও বাকি', icon: Users },
              { key: 'returns', label: 'রিটার্ন যাচাই', icon: RotateCcw },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setSubTab(t.key)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-white text-[#064e3b] shadow-sm'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline feedback message */}
      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium ${
            notice.isError
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice.isError ? (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* KPI Row — always crisp and readable */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>বর্তমান স্টক মূল্য</span>
            <Warehouse className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {fmtMoney(summary.totals.totalStockValue)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>বিক্রি ({RANGE_OPTIONS.find((r) => r.key === range)?.label})</span>
            <ArrowUpRight className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1 text-xl font-bold text-emerald-700">
            {fmtMoney(summary.totals.totalSoldRevenue)}
          </p>
          {summary.totals.totalEstimatedProfit > 0 && (
            <p className="text-[11px] text-slate-500">
              আনুমানিক লাভ: {fmtMoney(summary.totals.totalEstimatedProfit)}
            </p>
          )}
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-amber-800">
            <span>সাপ্লায়ার বাকি পাবে</span>
            <Wallet className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-1 text-xl font-bold text-amber-900">
            {fmtMoney(summary.totals.totalSupplierDue)}
          </p>
          <p className="text-[11px] text-amber-700">
            পেইড: {fmtMoney(summary.totals.totalSupplierPaid)}
            {orderTotals.dueOrderCount > 0 &&
              ` • অর্ডার বাকি: ${fmtMoney(orderTotals.totalDue)}`}
          </p>
        </div>
        <div
          className={`rounded-xl border p-3.5 shadow-xs ${
            alertRows.length > 0
              ? 'border-red-200 bg-red-50/80'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div
            className={`flex items-center justify-between text-xs ${
              alertRows.length > 0 ? 'text-red-700' : 'text-slate-500'
            }`}
          >
            <span>লো-স্টক রিমাইন্ডার</span>
            <BellRing className="h-4 w-4" />
          </div>
          <p
            className={`mt-1 text-xl font-bold ${
              alertRows.length > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatNumberBn(alertRows.length)} টি পণ্য
          </p>
          <p className="text-[11px] text-slate-500">
            স্টক শেষ: {formatNumberBn(summary.totals.outOfStockCount)} • কম: {formatNumberBn(summary.totals.lowStockCount)}
          </p>
        </div>
      </div>

      {/* Low Stock Reminder Banner */}
      {alertRows.length > 0 && subTab === 'stock' && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5">
          <div className="flex items-center gap-2 text-sm font-bold text-red-800">
            <BellRing className="h-4 w-4" />
            <span>স্টক রিমাইন্ডার — নিচের পণ্যগুলো শেষ বা কমে গেছে!</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {alertRows.slice(0, 12).map((r) => (
              <span
                key={r.product.id}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-800"
              >
                {r.product.name}: {formatNumberBn(r.state.currentStock)} {inventoryUnitLabelBn(r.state.unit)}
                {r.isOutOfStock ? ' (শেষ)' : ` (সীমা ${formatNumberBn(r.state.lowStockThreshold)})`}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB 1: STOCK & REPORT */}
      {subTab === 'stock' && (
        <div className="space-y-4">
          {/* Quick Supplier / Own Stock Mode Control Bar */}
          {canEdit && (
            <div className="flex flex-col gap-2 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
              <p className="text-teal-950">
                <span className="font-bold">সাপ্লায়ার স্টক মোড:</span> চালু থাকলে “শেষ মার্ক” না করা পর্যন্ত স্টক কখনো বন্ধ হবে না (নিজের স্টক ০ হলেও সমস্যা নেই)।
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBulkStockMode('supplier')}
                  className="rounded-lg bg-[#0f766e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#115e59] disabled:opacity-60"
                >
                  সব সাপ্লায়ার স্টক (চালু)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBulkStockMode('own')}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  সব নিজের স্টক
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setRange(opt.key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    range === opt.key
                      ? 'bg-[#0f766e] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="পণ্য খুঁজুন..."
                className="w-full rounded-lg border border-slate-200 py-1.5 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Category chips for quick category bulk selection */}
          {categories.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('ALL')}
                className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border ${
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
                  className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border ${
                    categoryFilter === cat
                      ? 'bg-[#0f766e] text-white border-[#0f766e]'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {/* Mobile select-all helper */}
          {canEdit && filteredRows.length > 0 && (
            <div className="flex md:hidden items-center justify-between px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAllFiltered}
                  className="h-4 w-4 accent-teal-700 rounded"
                />
                <span>
                  {allFilteredSelected
                    ? `সব ${formatNumberBn(filteredRows.length)}টি সিলেক্ট আছে`
                    : `সব সিলেক্ট (${formatNumberBn(filteredRows.length)})`}
                </span>
              </label>
            </div>
          )}

          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    {canEdit && (
                      <th className="pl-4 pr-1 py-3 w-10">
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectAllFiltered}
                          aria-label="সব পণ্য সিলেক্ট করুন"
                          className="h-4 w-4 accent-teal-700 rounded cursor-pointer"
                        />
                      </th>
                    )}
                    <th className="px-4 py-3">পণ্য</th>
                    <th className="px-3 py-3 text-right">বর্তমান স্টক</th>
                    <th className="px-3 py-3 text-right">কেনা হয়েছে</th>
                    <th className="px-3 py-3 text-right">বিক্রি হয়েছে</th>
                    <th className="px-3 py-3 text-right">বিক্রি আয়</th>
                    <th className="px-3 py-3 text-center">রিমাইন্ডার সীমা</th>
                    {canEdit && <th className="px-3 py-3 text-right">সম্পাদনা</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={canEdit ? 8 : 6} className="px-4 py-8 text-center text-sm text-slate-500">
                        কোনো পণ্য পাওয়া যায়নি।
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => {
                      const uBn = inventoryUnitLabelBn(row.state.unit);
                      const isEditing = editingItemId === row.product.id;
                      const isSelected = selectedIds.has(row.product.id);
                      return (
                        <tr
                          key={row.product.id}
                          className={
                            isSelected
                              ? 'bg-teal-50/55'
                              : row.isOutOfStock
                                ? 'bg-red-50/40'
                                : row.isLowStock
                                  ? 'bg-amber-50/40'
                                  : 'hover:bg-slate-50/60'
                          }
                        >
                          {canEdit && (
                            <td className="pl-4 pr-1 py-3 w-10">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectItem(row.product.id)}
                                aria-label={`${row.product.name} সিলেক্ট করুন`}
                                className="h-4 w-4 accent-teal-700 rounded cursor-pointer"
                              />
                            </td>
                          )}
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">{row.product.name}</p>
                            <p className="text-xs text-slate-500">
                              গড় ক্রয়: {row.state.avgCostPrice > 0 ? fmtMoney(row.state.avgCostPrice) : '—'}/{uBn}
                              {row.returnGoodQty > 0 && ` • রিটার্ন(+): ${formatNumberBn(row.returnGoodQty)}`}
                              {row.returnDamagedQty > 0 && ` • নষ্ট: ${formatNumberBn(row.returnDamagedQty)}`}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-right">
                            {isEditing ? (
                              <div className="inline-flex items-center gap-1">
                                <input
                                  type="number"
                                  step="0.1"
                                  min="0"
                                  value={itemDraft.currentStock}
                                  onChange={(e) =>
                                    setItemDraft((d) => ({ ...d, currentStock: e.target.value }))
                                  }
                                  className="w-20 rounded border border-teal-400 px-2 py-1 text-right text-xs"
                                />
                                <select
                                  value={itemDraft.unit}
                                  onChange={(e) =>
                                    setItemDraft((d) => ({ ...d, unit: e.target.value as InventoryUnit }))
                                  }
                                  className="rounded border border-slate-300 px-1.5 py-1 text-xs"
                                >
                                  <option value="kg">কেজি</option>
                                  <option value="l">লিটার</option>
                                  <option value="pcs">পিস</option>
                                </select>
                              </div>
                            ) : row.state.stockMode === 'supplier' ? (
                              <div className="inline-flex flex-col items-end">
                                <span
                                  className={`rounded px-2 py-0.5 text-xs font-bold ${
                                    row.state.markedOutOfStock
                                      ? 'bg-red-100 text-red-700'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {row.state.markedOutOfStock ? 'শেষ মার্ক করা' : 'সাপ্লায়ার • চালু'}
                                </span>
                                {row.state.currentStock > 0 && (
                                  <span className="mt-0.5 text-[10px] text-slate-500">
                                    নিজের স্টক: {formatNumberBn(row.state.currentStock)} {uBn}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span
                                className={`font-bold ${
                                  row.isOutOfStock
                                    ? 'text-red-700'
                                    : row.isLowStock
                                      ? 'text-amber-700'
                                      : 'text-slate-900'
                                }`}
                              >
                                {formatNumberBn(row.state.currentStock)} {uBn}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right text-teal-700 font-medium">
                            {row.purchasedQty > 0 ? `+${formatNumberBn(row.purchasedQty)} ${uBn}` : '—'}
                          </td>
                          <td className="px-3 py-3 text-right text-rose-700 font-medium">
                            {row.soldQty > 0 ? `-${formatNumberBn(row.soldQty)} ${uBn}` : '—'}
                            {row.cancelQty > 0 && (
                              <span className="block text-[11px] text-emerald-700">
                                ক্যানসেল ফেরত: +{formatNumberBn(row.cancelQty)}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-semibold text-slate-800">
                            {row.soldRevenue > 0 ? fmtMoney(row.soldRevenue) : '—'}
                          </td>
                          <td className="px-3 py-3 text-center">
                            {isEditing ? (
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                value={itemDraft.lowStockThreshold}
                                onChange={(e) =>
                                  setItemDraft((d) => ({ ...d, lowStockThreshold: e.target.value }))
                                }
                                placeholder="সীমা"
                                className="w-16 rounded border border-teal-400 px-2 py-1 text-center text-xs"
                              />
                            ) : row.state.lowStockThreshold > 0 ? (
                              <span className="text-xs font-medium text-slate-700">
                                {formatNumberBn(row.state.lowStockThreshold)} {uBn}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">সেট নেই</span>
                            )}
                          </td>
                          {canEdit && (
                            <td className="px-3 py-3 text-right">
                              {isEditing ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void saveItemState(row.product.id)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[#0f766e] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#115e59] disabled:opacity-60"
                                  >
                                    <Save className="h-3.5 w-3.5" />
                                    সেভ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingItemId(null)}
                                    className="rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-600 hover:bg-slate-200"
                                  >
                                    বাতিল
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex flex-wrap items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void toggleItemQuickField(
                                        row.product.id,
                                        {
                                          stockMode:
                                            row.state.stockMode === 'supplier' ? 'own' : 'supplier',
                                        },
                                        row.state.stockMode === 'supplier'
                                          ? `${row.product.name} এখন “নিজের স্টক” মোডে।`
                                          : `${row.product.name} এখন “সাপ্লায়ার স্টক (চালু)” মোডে।`
                                      )
                                    }
                                    className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-900 hover:bg-teal-100"
                                  >
                                    {row.state.stockMode === 'supplier' ? 'নিজের স্টক' : 'সাপ্লায়ার'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void toggleItemQuickField(
                                        row.product.id,
                                        { markedOutOfStock: !row.state.markedOutOfStock },
                                        row.state.markedOutOfStock
                                          ? `${row.product.name} আবার চালু করা হয়েছে।`
                                          : `${row.product.name} “শেষ” মার্ক করা হয়েছে।`
                                      )
                                    }
                                    className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                                      row.state.markedOutOfStock
                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                        : 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                                    }`}
                                  >
                                    {row.state.markedOutOfStock ? 'চালু করুন' : 'শেষ মার্ক'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => startEditItem(row)}
                                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    ঠিক করুন
                                  </button>
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className={`space-y-2.5 md:hidden ${selectedIds.size > 0 ? 'pb-44' : ''}`}>
            {filteredRows.map((row) => {
              const uBn = inventoryUnitLabelBn(row.state.unit);
              const isEditing = editingItemId === row.product.id;
              const isSelected = selectedIds.has(row.product.id);
              return (
                <div
                  key={row.product.id}
                  className={`rounded-xl border p-3.5 ${
                    isSelected
                      ? 'border-teal-400 bg-teal-50/50'
                      : row.isOutOfStock
                        ? 'border-red-200 bg-red-50/50'
                        : row.isLowStock
                          ? 'border-amber-200 bg-amber-50/50'
                          : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {canEdit && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectItem(row.product.id)}
                          aria-label={`${row.product.name} সিলেক্ট করুন`}
                          className="h-4.5 w-4.5 mt-0.5 accent-teal-700 rounded cursor-pointer shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{row.product.name}</p>
                        <p className="text-xs text-slate-500">
                          গড় ক্রয়: {row.state.avgCostPrice > 0 ? fmtMoney(row.state.avgCostPrice) : '—'}/{uBn}
                        </p>
                      </div>
                    </div>
                    {row.state.stockMode === 'supplier' ? (
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-bold ${
                          row.state.markedOutOfStock
                            ? 'bg-red-100 text-red-700'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {row.state.markedOutOfStock ? 'শেষ মার্ক' : 'সাপ্লায়ার • চালু'}
                      </span>
                    ) : (
                      <span
                        className={`text-sm font-bold ${
                          row.isOutOfStock
                            ? 'text-red-700'
                            : row.isLowStock
                              ? 'text-amber-700'
                              : 'text-[#064e3b]'
                        }`}
                      >
                        {formatNumberBn(row.state.currentStock)} {uBn}
                      </span>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2 text-center text-xs">
                    <div>
                      <span className="block text-[10px] text-slate-500">কেনা</span>
                      <span className="font-semibold text-teal-700">
                        {formatNumberBn(row.purchasedQty)} {uBn}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-500">বিক্রি</span>
                      <span className="font-semibold text-rose-700">
                        {formatNumberBn(row.soldQty)} {uBn}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-500">আয়</span>
                      <span className="font-semibold text-slate-900">
                        {fmtMoney(row.soldRevenue)}
                      </span>
                    </div>
                  </div>
                  {canEdit && (
                    <div className="mt-2.5">
                      {isEditing ? (
                        <div className="space-y-2 rounded-lg border border-teal-200 bg-white p-2.5">
                          <div className="grid grid-cols-2 gap-2">
                            <label className="text-[11px] text-slate-600">
                              বর্তমান স্টক
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                value={itemDraft.currentStock}
                                onChange={(e) =>
                                  setItemDraft((d) => ({ ...d, currentStock: e.target.value }))
                                }
                                className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                              />
                            </label>
                            <label className="text-[11px] text-slate-600">
                              রিমাইন্ডার সীমা
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                value={itemDraft.lowStockThreshold}
                                onChange={(e) =>
                                  setItemDraft((d) => ({ ...d, lowStockThreshold: e.target.value }))
                                }
                                className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                              />
                            </label>
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void saveItemState(row.product.id)}
                              className="flex-1 rounded-lg bg-[#0f766e] py-1.5 text-xs font-semibold text-white"
                            >
                              সেভ করুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingItemId(null)}
                              className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs text-slate-600"
                            >
                              বাতিল
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void toggleItemQuickField(
                                  row.product.id,
                                  {
                                    stockMode:
                                      row.state.stockMode === 'supplier' ? 'own' : 'supplier',
                                  },
                                  row.state.stockMode === 'supplier'
                                    ? `${row.product.name} এখন “নিজের স্টক” মোডে।`
                                    : `${row.product.name} এখন “সাপ্লায়ার স্টক (চালু)” মোডে।`
                                )
                              }
                              className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-900"
                            >
                              {row.state.stockMode === 'supplier' ? 'নিজের স্টক' : 'সাপ্লায়ার'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void toggleItemQuickField(
                                  row.product.id,
                                  { markedOutOfStock: !row.state.markedOutOfStock },
                                  row.state.markedOutOfStock
                                    ? `${row.product.name} আবার চালু করা হয়েছে।`
                                    : `${row.product.name} “শেষ” মার্ক করা হয়েছে।`
                                )
                              }
                              className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                                row.state.markedOutOfStock
                                  ? 'bg-emerald-600 text-white'
                                  : 'border border-red-200 bg-red-50 text-red-700'
                              }`}
                            >
                              {row.state.markedOutOfStock ? 'চালু করুন' : 'শেষ মার্ক'}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => startEditItem(row)}
                            className="font-semibold text-[#0f766e]"
                          >
                            ঠিক করুন
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {canEdit && selectedIds.size > 0 && <div className="hidden md:block h-28" />}

          {canEdit && (
            <BulkActionDock
              count={selectedIds.size}
              unitLabel="টি পণ্য"
              busy={busy}
              totalFilteredCount={filteredRows.length}
              allFilteredSelected={allFilteredSelected}
              onSelectAllFiltered={toggleSelectAllFiltered}
              onClear={() => setSelectedIds(new Set())}
              quickActions={
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runSelectiveBulk(
                        { stockMode: 'supplier', resetOutOfStock: true },
                        'সাপ্লায়ার স্টক (চালু)'
                      )
                    }
                    className="h-8 px-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Truck className="h-3.5 w-3.5" />
                    <span>সাপ্লায়ার</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runSelectiveBulk({ stockMode: 'own' }, 'নিজের স্টক')}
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
                    className="h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white focus:outline-none max-w-[160px]"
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
                    disabled={busy || !bulkSupplierId}
                    onClick={() => {
                      const supName =
                        inventoryConfig.suppliers.find((s) => s.id === bulkSupplierId)?.name ||
                        'সাপ্লায়ার';
                      void runSelectiveBulk(
                        { stockMode: 'supplier', defaultSupplierId: bulkSupplierId },
                        `সাপ্লায়ার: ${supName}`
                      );
                    }}
                    className="h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                  >
                    বসান
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1.5">
                <select
                  value={bulkStockMode}
                  onChange={(e) =>
                    setBulkStockMode(e.target.value as 'add' | 'subtract' | 'set')
                  }
                  className="h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white focus:outline-none"
                >
                  <option value="add">স্টক + যোগ</option>
                  <option value="subtract">স্টক − বাদ</option>
                  <option value="set">স্টক সেট</option>
                </select>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={bulkStockValue}
                  onChange={(e) => setBulkStockValue(e.target.value)}
                  placeholder="পরিমাণ"
                  className="w-20 h-8 px-2 rounded-lg bg-white text-slate-900 text-xs font-semibold tabular-nums"
                />
                <button
                  type="button"
                  disabled={busy || !bulkStockValue || Number(bulkStockValue) < 0}
                  onClick={() => {
                    const val = Number(bulkStockValue);
                    if (!Number.isFinite(val) || val < 0) return;
                    void runSelectiveBulk(
                      { stockAdjustMode: bulkStockMode, stockAdjustValue: val },
                      `স্টক ${bulkStockMode === 'add' ? '+' : bulkStockMode === 'subtract' ? '−' : '='}${val}`
                    );
                    setBulkStockValue('');
                  }}
                  className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  প্রয়োগ
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  value={bulkThreshold}
                  onChange={(e) => setBulkThreshold(e.target.value)}
                  placeholder="লো-স্টক সীমা"
                  className="w-24 h-8 px-2 rounded-lg bg-white text-slate-900 text-xs font-semibold tabular-nums"
                />
                <button
                  type="button"
                  disabled={busy || !bulkThreshold || Number(bulkThreshold) < 0}
                  onClick={() => {
                    const val = Number(bulkThreshold);
                    if (!Number.isFinite(val) || val < 0) return;
                    void runSelectiveBulk(
                      { lowStockThreshold: val },
                      `রিমাইন্ডার সীমা ${val}`
                    );
                    setBulkThreshold('');
                  }}
                  className="h-8 px-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  সীমা সেট
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runSelectiveBulk({ markedOutOfStock: false }, 'আবার চালু করা হয়েছে')
                }
                className="h-8 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                চালু মার্ক
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runSelectiveBulk({ markedOutOfStock: true }, 'শেষ মার্ক করা হয়েছে')
                }
                className="h-8 px-2.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                শেষ মার্ক
              </button>
            </BulkActionDock>
          )}
        </div>
      )}

      {/* SUB-TAB 2: ORDER-WISE SUPPLIER SOURCING (DROPSHIP LEDGER) */}
      {subTab === 'orders' && (
        <SupplierOrdersPanel
          products={products}
          orders={orders}
          inventoryConfig={inventoryConfig}
          financeConfig={financeConfig}
          canEdit={canEdit}
          busy={busy}
          setBusy={setBusy}
          onSaveInventory={commitInventory}
          onError={(text) => showMsg(text, true)}
          onGoToSuppliers={() => setSubTab('suppliers')}
        />
      )}

      {/* SUB-TAB 3: PURCHASE (+ STOCK) */}
      {subTab === 'purchase' && (
        <div className="space-y-4">
          {canEdit && (
            <form
              onSubmit={handleAddPurchase}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Plus className="h-4 w-4 text-[#0f766e]" />
                সাপ্লায়ার থেকে মাল কিনুন (স্টক যোগ হবে)
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-xs font-medium text-slate-700">
                  সাপ্লায়ার
                  <select
                    value={purSupplierId}
                    onChange={(e) => setPurSupplierId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  >
                    <option value="">সরাসরি / সাপ্লায়ার ছাড়া</option>
                    {inventoryConfig.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-medium text-slate-700">
                  প্রোডাক্ট
                  <select
                    value={purProductId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setPurProductId(id);
                      const prod = products.find((p) => p.id === id);
                      if (prod) setPurUnit(inferProductUnit(prod));
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs font-medium text-slate-700">
                    পরিমাণ
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      required
                      value={purQty}
                      onChange={(e) => setPurQty(e.target.value)}
                      placeholder="যেমন: 50"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    একক
                    <select
                      value={purUnit}
                      onChange={(e) => setPurUnit(e.target.value as InventoryUnit)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="kg">কেজি</option>
                      <option value="l">লিটার</option>
                      <option value="pcs">পিস</option>
                    </select>
                  </label>
                </div>

                <label className="block text-xs font-medium text-slate-700">
                  প্রতি {inventoryUnitLabelBn(purUnit)} ক্রয় দর (৳)
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={purCost}
                    onChange={(e) => setPurCost(e.target.value)}
                    placeholder="যেমন: 180"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  />
                </label>

                <label className="block text-xs font-medium text-slate-700">
                  পেমেন্ট অবস্থা
                  <select
                    value={purStatus}
                    onChange={(e) => setPurStatus(e.target.value as PurchasePaymentStatus)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  >
                    <option value="paid">নগদ পরিশোধ (পেইড)</option>
                    <option value="due">বাকিতে নিয়েছি</option>
                    <option value="partial">আংশিক পেইড</option>
                  </select>
                </label>

                {purStatus === 'partial' ? (
                  <label className="block text-xs font-medium text-slate-700">
                    কত টাকা দিয়েছেন (৳)
                    <input
                      type="number"
                      min="0"
                      value={purPaid}
                      onChange={(e) => setPurPaid(e.target.value)}
                      placeholder="যেমন: 5000"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </label>
                ) : (
                  <label className="block text-xs font-medium text-slate-700">
                    তারিখ
                    <input
                      type="date"
                      value={purDate}
                      onChange={(e) => setPurDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </label>
                )}
              </div>

              <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <input
                  type="text"
                  value={purNote}
                  onChange={(e) => setPurNote(e.target.value)}
                  placeholder="নোট (ঐচ্ছিক, যেমন: বস্তা/গাড়ি ভাড়া)"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm sm:max-w-sm"
                />
                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span className="text-sm font-bold text-slate-800">
                    মোট বিল: {fmtMoney(selectedPurTotal)}
                  </span>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#115e59] disabled:opacity-60"
                  >
                    <Save className="h-4 w-4" />
                    স্টকে যোগ করুন
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Recent Purchases List */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900">সাম্প্রতিক কেনা তালিকা</h3>
            {inventoryConfig.purchases.length > 0 && (
              <DateFilterBar
                value={purchaseDateFilter}
                onChange={setPurchaseDateFilter}
                matchCount={inventoryConfig.purchases.filter((p) => isDateInFilter(p.date, purchaseDateFilter)).length}
                countSuffix="টি এন্ট্রি"
                compact
              />
            )}
            {(() => {
              const filteredPurchases = inventoryConfig.purchases.filter((p) =>
                isDateInFilter(p.date, purchaseDateFilter)
              );
              if (filteredPurchases.length === 0) {
                return (
                  <p className="py-6 text-center text-sm text-slate-500">
                    {inventoryConfig.purchases.length === 0
                      ? 'এখনো কোনো মাল কেনার এন্ট্রি নেই। উপরে ফর্ম পূরণ করে প্রথম স্টক যোগ করুন।'
                      : 'নির্বাচিত তারিখে কোনো মাল কেনার এন্ট্রি নেই।'}
                  </p>
                );
              }
              return (
              <div className="mt-1 space-y-2">
                {filteredPurchases.slice(0, 60).map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {p.productName} — {formatNumberBn(p.quantity)} {inventoryUnitLabelBn(p.unit)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {p.date} • {p.supplierName} • দর: {fmtMoney(p.unitCost)}/{inventoryUnitLabelBn(p.unit)}
                        {p.note && ` • ${p.note}`}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <div className="text-right">
                        <p className="text-sm font-bold text-slate-900">{fmtMoney(p.totalCost)}</p>
                        <p
                          className={`text-[11px] font-semibold ${
                            p.dueAmount > 0 ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {p.dueAmount > 0
                            ? `পেইড: ${fmtMoney(p.paidAmount)} • বাকি: ${fmtMoney(p.dueAmount)}`
                            : 'নগদ পরিশোধ'}
                        </p>
                      </div>
                      {canEdit &&
                        (confirmDeletePurId === p.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeletePurchase(p.id)}
                              className="rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white"
                            >
                              মুছুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePurId(null)}
                              className="rounded bg-slate-200 px-2 py-1 text-[11px] text-slate-700"
                            >
                              না
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePurId(p.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            title="বাতিল করুন"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: SUPPLIERS & DUE LEDGER */}
      {subTab === 'suppliers' && (
        <div className="space-y-4">
          {canEdit && (
            <form
              onSubmit={handleAddSupplier}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <UserPlus className="h-4 w-4 text-[#0f766e]" />
                নতুন সাপ্লায়ার যোগ করুন
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input
                  type="text"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="সাপ্লায়ারের নাম *"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  placeholder="ফোন নাম্বার"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={supAddress}
                  onChange={(e) => setSupAddress(e.target.value)}
                  placeholder="ঠিকানা / বাজার"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0f766e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#115e59] disabled:opacity-60"
                >
                  <Plus className="h-4 w-4" />
                  সাপ্লায়ার যোগ করুন
                </button>
              </div>
            </form>
          )}

          {/* Supplier Cards with Due / Paid */}
          {ledgers.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              এখনো কোনো সাপ্লায়ার যোগ করা হয়নি।
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {ledgers.map((row) => {
                const isPaying = payingSupplierId === row.supplier.id;
                return (
                  <div
                    key={row.supplier.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-teal-300 hover:shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setInvoiceSupplierId(row.supplier.id)}
                        className="group min-w-0 flex-1 text-left cursor-pointer"
                        title="ইনভয়েস ও হিসাব বিবরণী দেখতে ক্লিক করুন"
                      >
                        <p className="text-base font-bold text-slate-900 group-hover:text-[#0f766e] transition">
                          {row.supplier.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {[row.supplier.phone, row.supplier.address].filter(Boolean).join(' • ') ||
                            'ফোন/ঠিকানা নেই'}
                        </p>
                        <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-[#0f766e]">
                          <FileText className="h-3 w-3" />
                          ইনভয়েস ও হিসাব দেখতে ক্লিক করুন
                        </p>
                      </button>
                      {canEdit &&
                        (confirmDeleteSupId === row.supplier.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteSupplier(row.supplier.id)}
                              className="rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white"
                            >
                              মুছুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSupId(null)}
                              className="rounded bg-slate-200 px-2 py-1 text-[11px] text-slate-700"
                            >
                              না
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSupId(row.supplier.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ))}
                    </div>

                    <div
                      onClick={() => setInvoiceSupplierId(row.supplier.id)}
                      className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2.5 text-center text-xs cursor-pointer hover:bg-teal-50/50 transition"
                    >
                      <div>
                        <span className="block text-[10px] text-slate-500">মোট বিল</span>
                        <span className="font-bold text-slate-900">{fmtMoney(row.totalPurchased)}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-500">মোট পেইড</span>
                        <span className="font-bold text-emerald-700">{fmtMoney(row.totalPaid)}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-500">বাকি পাবে</span>
                        <span
                          className={`font-bold ${
                            row.totalDue > 0 ? 'text-amber-700' : 'text-slate-500'
                          }`}
                        >
                          {fmtMoney(row.totalDue)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>বাল্ক কেনা ({formatNumberBn(row.purchaseCount)}): {fmtMoney(row.bulkPurchased)}</span>
                      <span>অর্ডার সোর্সিং ({formatNumberBn(row.orderCount)}): {fmtMoney(row.orderSourcingTotal)}</span>
                    </div>

                    <div className="mt-3 space-y-2">
                      {canEdit && isPaying ? (
                        <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/40 p-2.5">
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="number"
                              min="1"
                              value={payAmount}
                              onChange={(e) => setPayAmount(e.target.value)}
                              placeholder="কত টাকা (৳)"
                              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                            />
                            <select
                              value={payMethod}
                              onChange={(e) =>
                                setPayMethod(e.target.value as 'cash' | 'bkash' | 'nagad' | 'bank')
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1.5 text-sm"
                            >
                              <option value="cash">নগদ</option>
                              <option value="bkash">বিকাশ</option>
                              <option value="nagad">নগদ (অ্যাপ)</option>
                              <option value="bank">ব্যাংক</option>
                            </select>
                          </div>
                          <input
                            type="text"
                            value={payNote}
                            onChange={(e) => setPayNote(e.target.value)}
                            placeholder="নোট (ঐচ্ছিক)"
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRecordPayment(row.supplier.id)}
                              className="flex-1 rounded-lg bg-[#0f766e] py-1.5 text-xs font-semibold text-white"
                            >
                              পেমেন্ট সেভ করুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayingSupplierId(null)}
                              className="rounded-lg bg-slate-200 px-3 py-1.5 text-xs text-slate-700"
                            >
                              বাতিল
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className={`grid gap-2 ${canEdit ? 'grid-cols-2' : 'grid-cols-1'}`}>
                          <button
                            type="button"
                            onClick={() => setInvoiceSupplierId(row.supplier.id)}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white py-2 text-xs font-semibold text-slate-800 hover:border-teal-300 hover:bg-teal-50/60 cursor-pointer"
                          >
                            <FileText className="h-3.5 w-3.5 text-[#0f766e]" />
                            ইনভয়েস / হিসাব
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayingSupplierId(row.supplier.id);
                                setPayAmount(row.totalDue > 0 ? String(row.totalDue) : '');
                              }}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 py-2 text-xs font-semibold text-[#064e3b] hover:bg-teal-100 cursor-pointer"
                            >
                              <Wallet className="h-3.5 w-3.5" />
                              টাকা দিন / পেমেন্ট
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Recent Payments History */}
          {inventoryConfig.payments.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-slate-900">সাম্প্রতিক পেমেন্ট ইতিহাস</h3>
              <DateFilterBar
                value={paymentDateFilter}
                onChange={setPaymentDateFilter}
                matchCount={inventoryConfig.payments.filter((pay) => isDateInFilter(pay.date, paymentDateFilter)).length}
                countSuffix="টি পেমেন্ট"
                compact
              />
              <div className="space-y-1.5">
                {inventoryConfig.payments
                  .filter((pay) => isDateInFilter(pay.date, paymentDateFilter))
                  .slice(0, 50)
                  .map((pay) => (
                  <div
                    key={pay.id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{pay.supplierName}</span>
                      <span className="ml-2 text-slate-500">
                        {pay.date} • {PAYMENT_METHOD_LABEL[pay.method] || pay.method}
                        {pay.note && ` • ${pay.note}`}
                      </span>
                    </div>
                    <span className="font-bold text-emerald-700">{fmtMoney(pay.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 4: RETURN PARCEL INSPECTION */}
      {subTab === 'returns' && (
        <div className="space-y-4">
          {canEdit && (
            <form
              onSubmit={handleSubmitReturn}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <RotateCcw className="h-4 w-4 text-[#0f766e]" />
                রিটার্ন পার্সেল যাচাই করুন
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                পার্সেল খুলে দেখুন ঠিক আছে কি না — শুধু “ঠিক আছে” বাছলেই স্টকে যোগ হবে।
              </p>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block text-xs font-medium text-slate-700">
                  অর্ডার (ঐচ্ছিক)
                  <select
                    value={retOrderId}
                    onChange={(e) => handlePickReturnOrder(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">অর্ডার ছাড়া সরাসরি</option>
                    {recentOrdersForReturn.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.orderCode} — {o.customerName} ({o.productName})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-medium text-slate-700">
                  প্রোডাক্ট
                  <select
                    value={retProductId}
                    onChange={(e) => setRetProductId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-medium text-slate-700">
                  রিটার্ন পরিমাণ
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    required
                    value={retQty}
                    onChange={(e) => setRetQty(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setRetCondition('good')}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-semibold transition ${
                    retCondition === 'good'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <PackageCheck className="h-5 w-5" />
                  ঠিক আছে — স্টকে যোগ করুন
                </button>
                <button
                  type="button"
                  onClick={() => setRetCondition('damaged')}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-semibold transition ${
                    retCondition === 'damaged'
                      ? 'border-red-500 bg-red-50 text-red-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <PackageX className="h-5 w-5" />
                  নষ্ট / ক্ষতিগ্রস্ত — স্টকে যাবে না
                </button>
              </div>

              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={retNote}
                  onChange={(e) => setRetNote(e.target.value)}
                  placeholder="নোট (যেমন: বোতল ঠিক আছে / প্যাকেট ছিঁড়ে গেছে)"
                  className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0f766e] px-5 py-2 text-sm font-semibold text-white hover:bg-[#115e59] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  রিটার্ন সেভ করুন
                </button>
              </div>
            </form>
          )}

          {/* Returns History */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900">রিটার্ন যাচাইয়ের ইতিহাস</h3>
            {inventoryConfig.returns.length > 0 && (
              <DateFilterBar
                value={returnDateFilter}
                onChange={setReturnDateFilter}
                matchCount={inventoryConfig.returns.filter((r) => isDateInFilter(r.date, returnDateFilter)).length}
                countSuffix="টি রিটার্ন"
                compact
              />
            )}
            {(() => {
              const filteredReturns = inventoryConfig.returns.filter((r) =>
                isDateInFilter(r.date, returnDateFilter)
              );
              if (filteredReturns.length === 0) {
                return (
                  <p className="py-6 text-center text-sm text-slate-500">
                    {inventoryConfig.returns.length === 0
                      ? 'এখনো কোনো রিটার্ন পার্সেল যাচাই করা হয়নি।'
                      : 'নির্বাচিত তারিখে কোনো রিটার্ন রেকর্ড নেই।'}
                  </p>
                );
              }
              return (
              <div className="mt-1 space-y-2">
                {filteredReturns.slice(0, 60).map((r) => (
                  <div
                    key={r.id}
                    className={`flex flex-col gap-1 rounded-lg border p-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
                      r.condition === 'good'
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : 'border-red-200 bg-red-50/40'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {r.productName} — {formatNumberBn(r.quantity)} {inventoryUnitLabelBn(r.unit)}
                        {r.orderCode && (
                          <span className="ml-2 text-xs font-normal text-slate-500">
                            ({r.orderCode})
                          </span>
                        )}
                      </p>
                      <p className="text-slate-500">
                        {r.date} {r.note && `• ${r.note}`}
                      </p>
                    </div>
                    <span
                      className={`inline-flex w-fit items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                        r.condition === 'good'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {r.condition === 'good' ? 'ঠিক আছে • স্টকে যুক্ত' : 'নষ্ট • স্টকে যায়নি'}
                    </span>
                  </div>
                ))}
              </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Supplier Invoice Modal */}
      {(() => {
        if (!invoiceSupplierId) return null;
        const activeSupplier = inventoryConfig.suppliers.find((s) => s.id === invoiceSupplierId);
        if (!activeSupplier) return null;
        return (
          <SupplierInvoiceModal
            supplier={activeSupplier}
            inventoryConfig={inventoryConfig}
            shopName={shopName}
            shopPhone={shopPhone}
            onClose={() => setInvoiceSupplierId(null)}
          />
        );
      })()}
    </div>
  );
}
