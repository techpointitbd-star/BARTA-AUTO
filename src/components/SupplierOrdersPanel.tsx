import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  PackageCheck,
  PackageX,
  RotateCcw,
  Save,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import type {
  InventoryConfig,
  InventoryOrderPurchase,
  InventoryUnit,
  Order,
  OrderReturnDisposition,
  OrderSourcingSource,
  Product,
  ProfitLossConfig,
  PurchasePaymentStatus,
} from '../types';
import { getDhakaDateKey, getUniversalCostAtDate } from '../utils/profitLoss';
import { apiFetch } from '../utils/api';
import { getEffectiveOrderItems } from '../utils/contact';
import { formatNumberBn } from '../utils/productPricing';
import {
  computeOrderSourcingTotals,
  getDhakaDateStr,
  getOrderPurchaseItemSource,
  inferProductUnit,
  inventoryUnitLabelBn,
  roundMoney,
  roundQty,
  suggestProductBuyCost,
} from '../utils/inventory';
import {
  DEFAULT_DATE_FILTER,
  isDateInFilter,
  type DateFilterState,
} from '../utils/dateFilter';
import { DateFilterBar } from './DateFilterBar';
import { BulkActionDock } from './BulkActionDock';

interface SupplierOrdersPanelProps {
  products: Product[];
  orders: Order[];
  inventoryConfig: InventoryConfig;
  financeConfig?: ProfitLossConfig;
  canEdit: boolean;
  busy: boolean;
  setBusy: (b: boolean) => void;
  onSaveInventory: (next: InventoryConfig, successText: string) => Promise<void>;
  onError: (text: string) => void;
  onGoToSuppliers: () => void;
}

type OrderFilter = 'all' | 'pending' | 'mixed' | 'due' | 'paid' | 'returned';

interface DraftLineItem {
  productId: string;
  productName: string;
  quantity: string;
  unit: InventoryUnit;
  unitCost: string;
  source: OrderSourcingSource;
}

interface OrderDraft {
  orderId: string;
  source: OrderSourcingSource;
  supplierId: string;
  items: DraftLineItem[];
  paymentStatus: PurchasePaymentStatus;
  paidAmount: string;
  paymentMethod: 'cash' | 'bkash' | 'nagad' | 'bank';
  returnDisposition: OrderReturnDisposition;
  note: string;
}

const ORDER_STATUS_LABEL: Record<string, string> = {
  pending: 'পেন্ডিং',
  confirmed: 'কনফার্মড',
  shipped: 'কুরিয়ারে পাঠানো',
  delivered: 'ডেলিভার্ড',
  cancelled: 'ক্যানসেল',
};

const RETURN_DISPOSITION_OPTIONS: {
  key: OrderReturnDisposition;
  label: string;
  hint: string;
}[] = [
  { key: 'none', label: 'স্বাভাবিক', hint: 'ফেরত আসেনি' },
  { key: 'restock_good', label: 'ঠিক আছে — স্টকে যোগ', hint: 'নিজের স্টকে যুক্ত হবে' },
  { key: 'damaged', label: 'নষ্ট / ক্ষতিগ্রস্ত', hint: 'স্টকে যোগ হবে না' },
  {
    key: 'returned_to_supplier',
    label: 'সাপ্লায়ারকে ফেরত',
    hint: 'সাপ্লায়ারের বিল থেকে বাদ',
  },
];

function fmtMoney(n: number): string {
  return `৳${formatNumberBn(Math.round(n))}`;
}

export function SupplierOrdersPanel({
  products,
  orders,
  inventoryConfig,
  financeConfig,
  canEdit,
  busy,
  setBusy,
  onSaveInventory,
  onError,
  onGoToSuppliers,
}: SupplierOrdersPanelProps) {
  const [filter, setFilter] = useState<OrderFilter>('all');
  const [dateFilter, setDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [search, setSearch] = useState('');
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [draft, setDraft] = useState<OrderDraft | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(() => new Set());
  const [bulkSupplierId, setBulkSupplierId] = useState(
    () => inventoryConfig.suppliers[0]?.id || ''
  );

  const recordByOrderId = useMemo(() => {
    const map = new Map<string, InventoryOrderPurchase>();
    for (const op of inventoryConfig.orderPurchases || []) {
      map.set(op.orderId, op);
    }
    return map;
  }, [inventoryConfig.orderPurchases]);

  const dateScopedOrders = useMemo(
    () => orders.filter((o) => isDateInFilter(o.createdAt, dateFilter)),
    [orders, dateFilter]
  );

  const totals = useMemo(() => {
    if (dateFilter.preset === 'all') {
      return computeOrderSourcingTotals(inventoryConfig);
    }
    const scopedIds = new Set(dateScopedOrders.map((o) => o.id));
    const scopedOps = (inventoryConfig.orderPurchases || []).filter(
      (op) => scopedIds.has(op.orderId) || isDateInFilter(op.orderDate, dateFilter)
    );
    return computeOrderSourcingTotals({
      ...inventoryConfig,
      orderPurchases: scopedOps,
    });
  }, [inventoryConfig, dateFilter, dateScopedOrders]);

  const pendingEntryCount = useMemo(
    () =>
      dateScopedOrders.filter(
        (o) => o.status !== 'cancelled' && !recordByOrderId.has(o.id)
      ).length,
    [dateScopedOrders, recordByOrderId]
  );

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dateScopedOrders.filter((order) => {
      const rec = recordByOrderId.get(order.id);
      if (filter === 'pending') {
        if (order.status === 'cancelled' || rec) return false;
      } else if (filter === 'mixed') {
        if (!rec || !rec.isMixedSource) return false;
      } else if (filter === 'due') {
        if (!rec || rec.source !== 'supplier' || rec.dueAmount <= 0 || rec.returnDisposition === 'returned_to_supplier') {
          return false;
        }
      } else if (filter === 'paid') {
        if (!rec || rec.source !== 'supplier' || rec.dueAmount > 0 || rec.returnDisposition === 'returned_to_supplier') {
          return false;
        }
      } else if (filter === 'returned') {
        const isRetOrCancel =
          order.status === 'cancelled' ||
          (rec && rec.returnDisposition !== 'none');
        if (!isRetOrCancel) return false;
      }

      if (!q) return true;
      const itemsText = getEffectiveOrderItems(order)
        .map((i) => i.productName)
        .join(' ')
        .toLowerCase();
      return (
        (order.orderCode || '').toLowerCase().includes(q) ||
        (order.customerName || '').toLowerCase().includes(q) ||
        (order.phone || '').toLowerCase().includes(q) ||
        itemsText.includes(q) ||
        (rec?.supplierName || '').toLowerCase().includes(q)
      );
    });
  }, [dateScopedOrders, recordByOrderId, filter, search]);

  const visibleOrders = useMemo(() => filteredOrders.slice(0, 80), [filteredOrders]);
  const allVisibleSelected =
    visibleOrders.length > 0 && visibleOrders.every((o) => selectedOrderIds.has(o.id));

  function toggleSelectOrder(orderId: string) {
    setSelectedOrderIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  }

  function toggleSelectAllVisible() {
    setSelectedOrderIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const o of visibleOrders) next.delete(o.id);
      } else {
        for (const o of visibleOrders) next.add(o.id);
      }
      return next;
    });
  }

  async function runBulkOrderSource(source: OrderSourcingSource) {
    if (!canEdit || selectedOrderIds.size === 0) return;
    const ids = Array.from(selectedOrderIds);
    const chosenSup =
      bulkSupplierId || inventoryConfig.suppliers[0]?.id || '';
    if (source === 'supplier' && !chosenSup) {
      onError('প্রথমে একজন সাপ্লায়ার যোগ করুন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/inventory/order-purchases/bulk-source', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderIds: ids,
          source,
          supplierId: source === 'supplier' ? chosenSup : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'বাল্ক সোর্স আপডেট হয়নি।');
      const supName =
        inventoryConfig.suppliers.find((s) => s.id === chosenSup)?.name || 'সাপ্লায়ার';
      await onSaveInventory(
        data.inventoryConfig,
        source === 'supplier'
          ? `${formatNumberBn(data.updatedCount || ids.length)}টি অর্ডার “${supName}” এ সেট হয়েছে।`
          : `${formatNumberBn(data.updatedCount || ids.length)}টি অর্ডার “নিজের স্টক” এ সেট হয়েছে।`
      );
      setSelectedOrderIds(new Set());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'সমস্যা হয়েছে।');
    } finally {
      setBusy(false);
    }
  }

  async function runBulkMarkPaid() {
    if (!canEdit || selectedOrderIds.size === 0) return;
    const ids = Array.from(selectedOrderIds);
    setBusy(true);
    try {
      const res = await apiFetch('/api/inventory/order-purchases/bulk-mark-paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderIds: ids }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'বাল্ক পেমেন্ট আপডেট হয়নি।');
      await onSaveInventory(
        data.inventoryConfig,
        `${formatNumberBn(data.updatedCount || 0)}টি অর্ডার একসাথে পেইড করা হয়েছে!`
      );
      setSelectedOrderIds(new Set());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'সমস্যা হয়েছে।');
    } finally {
      setBusy(false);
    }
  }

  function resolveSuggestedCost(
    pid: string,
    productName: string,
    supplierId: string,
    orderDate?: string
  ): number {
    const dateKey = orderDate ? getDhakaDateKey(orderDate) : undefined;
    const universal = getUniversalCostAtDate(financeConfig, pid, productName, dateKey);
    if (universal && universal.matchedHistory && universal.unitCost > 0) {
      return universal.unitCost;
    }
    const fromSupplier = pid
      ? suggestProductBuyCost(inventoryConfig, pid, supplierId)
      : 0;
    if (fromSupplier > 0) return fromSupplier;
    return universal?.unitCost || 0;
  }

  function openEditorForOrder(order: Order) {
    const existing = recordByOrderId.get(order.id);
    if (existing) {
      setEditingOrderId(order.id);
      setDraft({
        orderId: order.id,
        source: existing.source,
        supplierId: existing.supplierId,
        items: existing.items.map((it) => ({
          productId: it.productId,
          productName: it.productName,
          quantity: String(it.quantity),
          unit: it.unit,
          unitCost: String(it.unitCost || ''),
          source: getOrderPurchaseItemSource(it, existing.source),
        })),
        paymentStatus: existing.paymentStatus,
        paidAmount: existing.paidAmount > 0 ? String(existing.paidAmount) : '',
        paymentMethod: existing.paymentMethod || 'cash',
        returnDisposition: existing.returnDisposition,
        note: existing.note || '',
      });
      return;
    }

    const stateMap = new Map(
      inventoryConfig.itemStates.map((st) => [st.productId, st])
    );
    const validSupplierIds = new Set(inventoryConfig.suppliers.map((s) => s.id));
    const orderItems = getEffectiveOrderItems(order);

    // Pick default supplier from the first supplier-mode item's assigned defaultSupplierId
    let chosenDefaultSupplierId = inventoryConfig.suppliers[0]?.id || '';
    const tempDraftMeta = orderItems.map((it) => {
      const matched =
        (it.productId && products.find((p) => p.id === it.productId)) ||
        products.find(
          (p) =>
            p.name.trim().toLowerCase() === (it.productName || '').trim().toLowerCase() ||
            (it.productName || '').toLowerCase().includes(p.name.trim().toLowerCase())
        );
      const pid = matched ? matched.id : it.productId || '';
      const st = pid ? stateMap.get(pid) : undefined;
      const itemSource: OrderSourcingSource =
        st && st.stockMode === 'own' ? 'own_stock' : 'supplier';
      return { it, matched, pid, st, itemSource };
    });

    const firstWithSupplier = tempDraftMeta.find(
      (m) =>
        m.itemSource === 'supplier' &&
        m.st?.defaultSupplierId &&
        validSupplierIds.has(m.st.defaultSupplierId)
    );
    if (firstWithSupplier?.st?.defaultSupplierId) {
      chosenDefaultSupplierId = firstWithSupplier.st.defaultSupplierId;
    }

    const items: DraftLineItem[] = tempDraftMeta.map(({ it, matched, pid, itemSource }) => {
      const unit: InventoryUnit = matched ? inferProductUnit(matched) : 'kg';
      const suggested =
        itemSource === 'supplier'
          ? resolveSuggestedCost(
              pid,
              matched ? matched.name : it.productName,
              chosenDefaultSupplierId,
              order.createdAt
            )
          : 0;
      return {
        productId: pid,
        productName: matched ? matched.name : it.productName,
        quantity: String(it.quantity || 1),
        unit,
        unitCost: suggested > 0 ? String(suggested) : '',
        source: itemSource,
      };
    });

    const hasAnySupplierItem = items.some((it) => it.source === 'supplier');
    setEditingOrderId(order.id);
    setDraft({
      orderId: order.id,
      source: hasAnySupplierItem ? 'supplier' : 'own_stock',
      supplierId: chosenDefaultSupplierId,
      items,
      paymentStatus: 'due',
      paidAmount: '',
      paymentMethod: 'cash',
      returnDisposition: 'none',
      note: '',
    });
  }

  function setAllDraftItemsSource(nextSource: OrderSourcingSource) {
    setDraft((prev) => {
      if (!prev) return prev;
      const draftOrderDate = orders.find((o) => o.id === prev.orderId)?.createdAt;
      const items = prev.items.map((it) => {
        if (nextSource === 'supplier' && it.productId && !(Number(it.unitCost) > 0)) {
          const suggested = resolveSuggestedCost(
            it.productId,
            it.productName,
            prev.supplierId,
            draftOrderDate
          );
          return {
            ...it,
            source: nextSource,
            unitCost: suggested > 0 ? String(suggested) : it.unitCost,
          };
        }
        return { ...it, source: nextSource };
      });
      return { ...prev, source: nextSource, items };
    });
  }

  function autoSeparateOwnStockItems() {
    setDraft((prev) => {
      if (!prev) return prev;
      const stateMap = new Map(
        inventoryConfig.itemStates.map((st) => [st.productId, st])
      );
      const items = prev.items.map((it) => {
        const st = it.productId ? stateMap.get(it.productId) : undefined;
        if (st && st.stockMode !== 'supplier') {
          return { ...it, source: 'own_stock' as OrderSourcingSource };
        }
        return it;
      });
      const hasSup = items.some((it) => it.source === 'supplier');
      return { ...prev, source: hasSup ? 'supplier' : 'own_stock', items };
    });
  }

  function toggleDraftItemSource(idx: number, nextSource: OrderSourcingSource) {
    setDraft((prev) => {
      if (!prev) return prev;
      const draftOrderDate = orders.find((o) => o.id === prev.orderId)?.createdAt;
      const items = prev.items.map((it, i) => {
        if (i !== idx) return it;
        if (nextSource === 'supplier' && it.productId && !(Number(it.unitCost) > 0)) {
          const suggested = resolveSuggestedCost(
            it.productId,
            it.productName,
            prev.supplierId,
            draftOrderDate
          );
          return {
            ...it,
            source: nextSource,
            unitCost: suggested > 0 ? String(suggested) : it.unitCost,
          };
        }
        return { ...it, source: nextSource };
      });
      const hasSup = items.some((it) => it.source === 'supplier');
      return { ...prev, source: hasSup ? 'supplier' : 'own_stock', items };
    });
  }

  function handleSupplierChange(supplierId: string) {
    setDraft((prev) => {
      if (!prev) return prev;
      // Refresh blank or previously suggested unit costs when switching suppliers (only supplier items)
      const draftOrderDate = orders.find((o) => o.id === prev.orderId)?.createdAt;
      const updatedItems = prev.items.map((it) => {
        if (it.source !== 'supplier' || !it.productId || Number(it.unitCost) > 0) return it;
        const suggested = resolveSuggestedCost(
          it.productId,
          it.productName,
          supplierId,
          draftOrderDate
        );
        return suggested > 0 ? { ...it, unitCost: String(suggested) } : it;
      });
      return { ...prev, supplierId, items: updatedItems };
    });
  }

  function updateDraftItem(idx: number, patch: Partial<DraftLineItem>) {
    setDraft((prev) => {
      if (!prev) return prev;
      const items = prev.items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
      return { ...prev, items };
    });
  }

  async function handleSaveDraft(order: Order) {
    if (!draft || !canEdit) return;
    const cleanedItems = draft.items
      .map((it) => ({
        productId: it.productId || null,
        productName: it.productName.trim() || 'পণ্য',
        quantity: Math.max(0, roundQty(Number(it.quantity) || 0, 0)),
        unit: it.unit,
        unitCost: it.source === 'own_stock' ? 0 : roundMoney(Number(it.unitCost) || 0, 0),
        source: it.source,
      }))
      .filter((it) => it.quantity > 0);

    if (cleanedItems.length === 0) {
      onError('অন্তত একটি পণ্যের সঠিক পরিমাণ দিন।');
      return;
    }

    const supplierItemsCount = cleanedItems.filter((it) => it.source === 'supplier').length;
    const effectiveSource: OrderSourcingSource =
      supplierItemsCount > 0 ? 'supplier' : 'own_stock';
    const totalCost = roundMoney(
      cleanedItems.reduce(
        (s, it) => (it.source === 'own_stock' ? s : s + it.quantity * it.unitCost),
        0
      ),
      0
    );

    if (effectiveSource === 'supplier' && !draft.supplierId && inventoryConfig.suppliers.length > 0) {
      onError('অনুগ্রহ করে সাপ্লায়ার নির্বাচন করুন।');
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch(
        `/api/inventory/order-purchases/${encodeURIComponent(order.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: effectiveSource,
            supplierId: effectiveSource === 'supplier' ? draft.supplierId : '',
            items: cleanedItems,
            paymentStatus: draft.paymentStatus,
            paidAmount:
              effectiveSource === 'supplier' && draft.paymentStatus === 'partial'
                ? Math.min(totalCost, roundMoney(Number(draft.paidAmount) || 0, 0))
                : undefined,
            paymentMethod: draft.paymentMethod,
            returnDisposition: draft.returnDisposition,
            note: draft.note.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'হিসাব সেভ করা যায়নি।');
      await onSaveInventory(
        data.inventoryConfig,
        `অর্ডার ${order.orderCode}-এর সাপ্লায়ার ও স্টক হিসাব নিরাপদে সেভ হয়েছে!`
      );
      setEditingOrderId(null);
      setDraft(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'সমস্যা হয়েছে।');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickMarkPaid(order: Order) {
    if (!canEdit) return;
    setBusy(true);
    try {
      const res = await apiFetch(
        `/api/inventory/order-purchases/${encodeURIComponent(order.id)}/mark-paid`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paymentStatus: 'paid' }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'আপডেট করা যায়নি।');
      await onSaveInventory(
        data.inventoryConfig,
        `অর্ডার ${order.orderCode}-এর সাপ্লায়ার বিল “পেইড” হিসেবে সেভ হয়েছে!`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'সমস্যা হয়েছে।');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteRecord(orderId: string) {
    if (!canEdit) return;
    setBusy(true);
    try {
      const res = await apiFetch(
        `/api/inventory/order-purchases/${encodeURIComponent(orderId)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'মুছা যায়নি।');
      await onSaveInventory(
        data.inventoryConfig,
        'সাপ্লায়ার এন্ট্রি বাতিল ও স্টক সমন্বয় করা হয়েছে।'
      );
      setConfirmDeleteOrderId(null);
      if (editingOrderId === orderId) {
        setEditingOrderId(null);
        setDraft(null);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'সমস্যা হয়েছে।');
    } finally {
      setBusy(false);
    }
  }

  const draftStats = useMemo(() => {
    if (!draft) {
      return { supplierCount: 0, ownCount: 0, isMixed: false, totalCost: 0, hasSupplierOwnHint: false };
    }
    const supplierCount = draft.items.filter((it) => it.source === 'supplier').length;
    const ownCount = draft.items.length - supplierCount;
    const totalCost = roundMoney(
      draft.items.reduce(
        (s, it) =>
          it.source === 'own_stock'
            ? s
            : s + (Number(it.quantity) || 0) * (Number(it.unitCost) || 0),
        0
      ),
      0
    );
    const stateMap = new Map(
      inventoryConfig.itemStates.map((st) => [st.productId, st])
    );
    const hasSupplierOwnHint = draft.items.some((it) => {
      if (it.source !== 'supplier' || !it.productId) return false;
      const st = stateMap.get(it.productId);
      return Boolean(st && st.stockMode !== 'supplier');
    });
    return {
      supplierCount,
      ownCount,
      isMixed: supplierCount > 0 && ownCount > 0,
      totalCost,
      hasSupplierOwnHint,
    };
  }, [draft, inventoryConfig.itemStates]);

  const draftTotalCost = draftStats.totalCost;

  return (
    <div className="space-y-4">
      {/* Compact summary strip */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-slate-500">এন্ট্রি বাকি অর্ডার</p>
          <p className="mt-0.5 text-lg font-bold text-slate-900 sm:text-xl">
            {formatNumberBn(pendingEntryCount)} টি
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-slate-500">অর্ডার বাবদ মোট বিল</p>
          <p className="mt-0.5 text-lg font-bold text-[#0f766e] sm:text-xl">
            {fmtMoney(totals.totalBill)}
          </p>
          <p className="text-[10px] text-slate-500">
            পেইড: {fmtMoney(totals.totalPaid)}
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3">
          <p className="text-[11px] text-amber-800">সাপ্লায়ার বাকি পাবে</p>
          <p className="mt-0.5 text-lg font-bold text-amber-900 sm:text-xl">
            {fmtMoney(totals.totalDue)}
          </p>
          <p className="text-[10px] text-amber-700">
            {formatNumberBn(totals.dueOrderCount)} টি অর্ডারে বাকি
          </p>
        </div>
      </div>

      {/* Helper banner when no suppliers exist yet */}
      {inventoryConfig.suppliers.length === 0 && canEdit && (
        <div className="flex flex-col gap-2 rounded-xl border border-teal-200 bg-teal-50 p-3.5 text-xs text-teal-900 sm:flex-row sm:items-center sm:justify-between">
          <span>
            অর্ডার অনুযায়ী কার থেকে মাল নিচ্ছেন তা ঠিকভাবে হিসাব রাখতে প্রথমে অন্তত একজন সাপ্লায়ার যোগ করুন।
          </span>
          <button
            type="button"
            onClick={onGoToSuppliers}
            className="inline-flex w-fit items-center justify-center rounded-lg bg-[#0f766e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#115e59]"
          >
            সাপ্লায়ার যোগ করুন
          </button>
        </div>
      )}

      <DateFilterBar
        value={dateFilter}
        onChange={setDateFilter}
        matchCount={filteredOrders.length}
        countSuffix="টি অর্ডার"
        compact
      />

      {/* Filter & search bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: 'all', label: 'সব অর্ডার' },
              { key: 'pending', label: `এন্ট্রি বাকি (${formatNumberBn(pendingEntryCount)})` },
              { key: 'mixed', label: `মিক্সড (${formatNumberBn(totals.mixedOrderCount)})` },
              { key: 'due', label: `বাকি আছে (${formatNumberBn(totals.dueOrderCount)})` },
              { key: 'paid', label: 'পেইড' },
              { key: 'returned', label: 'রিটার্ন / ক্যানসেল' },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                filter === f.key
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="অর্ডার কোড, নাম বা পণ্য..."
            className="w-full rounded-lg border border-slate-200 py-1.5 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Select all visible bar */}
      {canEdit && visibleOrders.length > 0 && (
        <div className="flex items-center justify-between px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/80 text-xs">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              onChange={toggleSelectAllVisible}
              className="h-4 w-4 accent-teal-700 rounded cursor-pointer"
            />
            <span>
              {allVisibleSelected
                ? `সব ${formatNumberBn(visibleOrders.length)}টি অর্ডার সিলেক্ট আছে`
                : `সব অর্ডার সিলেক্ট (${formatNumberBn(visibleOrders.length)})`}
            </span>
          </label>
          {selectedOrderIds.size > 0 && (
            <span className="font-semibold text-teal-800 tabular-nums">
              {formatNumberBn(selectedOrderIds.size)}টি নির্বাচিত
            </span>
          )}
        </div>
      )}

      {/* Orders List */}
      {visibleOrders.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          এই ফিল্টারে কোনো অর্ডার পাওয়া যায়নি।
        </div>
      ) : (
        <div className={`space-y-3 ${selectedOrderIds.size > 0 ? 'pb-44 lg:pb-32' : ''}`}>
          {visibleOrders.map((order) => {
            const rec = recordByOrderId.get(order.id);
            const isEditing = editingOrderId === order.id && draft?.orderId === order.id;
            const effectiveItems = getEffectiveOrderItems(order);
            const effectiveItemSum = effectiveItems.reduce(
              (s, it) => s + (it.quantity || 0) * (it.unitPrice || 0),
              0
            );
            const saleTotal = roundMoney(
              effectiveItemSum > 0
                ? effectiveItemSum
                : Math.max(0, (order.totalAmount || 0) - (order.deliveryCharge || 0)),
              0
            );
            const orderProfit =
              rec && rec.source === 'supplier' && rec.returnDisposition !== 'returned_to_supplier'
                ? roundMoney(saleTotal - rec.totalCost, 0)
                : 0;
            const orderDate = getDhakaDateStr(order.createdAt);
            const isSelected = selectedOrderIds.has(order.id);

            return (
              <div
                key={order.id}
                className={`rounded-xl border bg-white p-4 shadow-xs transition ${
                  isSelected
                    ? 'border-teal-400 ring-1 ring-teal-300/60 bg-teal-50/20'
                    : rec
                      ? rec.returnDisposition === 'damaged'
                        ? 'border-red-200'
                        : rec.dueAmount > 0
                          ? 'border-amber-200'
                          : 'border-emerald-200/90'
                      : 'border-slate-200'
                }`}
              >
                {/* Header row */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {canEdit && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOrder(order.id)}
                        aria-label={`${order.orderCode} সিলেক্ট করুন`}
                        className="h-4.5 w-4.5 mt-0.5 accent-teal-700 rounded cursor-pointer shrink-0"
                      />
                    )}
                    <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900">
                        {order.orderCode}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {ORDER_STATUS_LABEL[order.status] || order.status}
                      </span>
                      <span className="text-xs text-slate-500">{orderDate}</span>
                      {order.consignmentId && (
                        <span className="inline-flex items-center gap-1 rounded bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800">
                          <Truck className="h-3 w-3" />#{order.consignmentId}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600">
                      <span className="font-semibold text-slate-800">
                        {order.customerName || order.senderName || 'কাস্টমার'}
                      </span>
                      {order.phone ? ` • ${order.phone}` : ''}
                      {' • '}বিক্রয় মূল্য: <span className="font-semibold text-slate-900">{fmtMoney(saleTotal)}</span>
                    </p>
                    <p className="text-xs text-slate-700">
                      <ShoppingBag className="mr-1 inline h-3.5 w-3.5 text-teal-600" />
                      {effectiveItems
                        .map((i) => `${i.productName} × ${formatNumberBn(i.quantity)}`)
                        .join(', ')}
                    </p>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  {canEdit && !isEditing && (
                    <div className="flex flex-wrap items-center gap-2">
                      {rec &&
                        rec.source === 'supplier' &&
                        rec.dueAmount > 0 &&
                        rec.returnDisposition !== 'returned_to_supplier' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleQuickMarkPaid(order)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            টাকা দিয়েছি
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => openEditorForOrder(order)}
                        className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          rec
                            ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            : 'bg-[#0f766e] text-white hover:bg-[#115e59]'
                        }`}
                      >
                        {rec ? (
                          <>
                            <Edit3 className="h-3.5 w-3.5" />
                            সম্পাদনা / রিটার্ন
                          </>
                        ) : (
                          <>
                            <Wallet className="h-3.5 w-3.5" />
                            সাপ্লায়ার / খরচ বসান
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {/* Recorded Summary Row */}
                {rec && !isEditing && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
                      <span className="font-semibold text-slate-900">
                        {rec.isMixedSource
                          ? `মিক্সড · সাপ্লায়ার: ${rec.supplierName}`
                          : rec.source === 'supplier'
                            ? `সাপ্লায়ার: ${rec.supplierName}`
                            : 'নিজের স্টক থেকে'}
                      </span>
                      {rec.isMixedSource && (
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800">
                          {formatNumberBn(rec.supplierItemCount || 0)} সাপ্লায়ার •{' '}
                          {formatNumberBn(rec.ownStockItemCount || 0)} নিজের স্টক (বিল বাদ)
                        </span>
                      )}
                      {rec.source === 'supplier' && (
                        <>
                          <span>সাপ্লায়ার বিল: {fmtMoney(rec.totalCost)}</span>
                          {!rec.isMixedSource && rec.returnDisposition !== 'returned_to_supplier' && (
                            <span
                              className={
                                orderProfit >= 0
                                  ? 'font-semibold text-emerald-700'
                                  : 'font-semibold text-red-700'
                              }
                            >
                              লাভ: {fmtMoney(orderProfit)}
                            </span>
                          )}
                        </>
                      )}
                      {rec.note && <span className="text-slate-500">• {rec.note}</span>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {rec.source === 'supplier' &&
                        rec.returnDisposition !== 'returned_to_supplier' && (
                          <span
                            className={`rounded px-2 py-0.5 font-semibold ${
                              rec.dueAmount > 0
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {rec.dueAmount > 0
                              ? rec.paidAmount > 0
                                ? `পেইড ${fmtMoney(rec.paidAmount)} • বাকি ${fmtMoney(rec.dueAmount)}`
                                : `বাকি ${fmtMoney(rec.dueAmount)}`
                              : 'পেইড'}
                          </span>
                        )}
                      {rec.returnDisposition === 'restock_good' && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                          <PackageCheck className="h-3 w-3" />
                          স্টকে যোগ হয়েছে
                        </span>
                      )}
                      {rec.returnDisposition === 'damaged' && (
                        <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 font-semibold text-red-800">
                          <PackageX className="h-3 w-3" />
                          নষ্ট • স্টকে যায়নি
                        </span>
                      )}
                      {rec.returnDisposition === 'returned_to_supplier' && (
                        <span className="inline-flex items-center gap-1 rounded bg-slate-200 px-2 py-0.5 font-semibold text-slate-800">
                          <RotateCcw className="h-3 w-3" />
                          সাপ্লায়ারকে ফেরত (বিল বাদ)
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Inline Editor */}
                {isEditing && draft && (
                  <div className="mt-3 space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAllDraftItemsSource('supplier')}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                            draftStats.ownCount === 0
                              ? 'bg-[#0f766e] text-white'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          সব সাপ্লায়ার
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllDraftItemsSource('own_stock')}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                            draftStats.supplierCount === 0
                              ? 'bg-[#0f766e] text-white'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          সব নিজের স্টক
                        </button>
                        {draftStats.isMixed && (
                          <span className="text-[11px] font-semibold text-slate-700 pl-1 tabular-nums">
                            মিক্সড: {formatNumberBn(draftStats.supplierCount)} সাপ্লায়ার ·{' '}
                            {formatNumberBn(draftStats.ownCount)} নিজের
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingOrderId(null);
                          setDraft(null);
                        }}
                        className="rounded-lg p-1 text-slate-500 hover:bg-white cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    {draftStats.supplierCount > 0 && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="block text-xs font-medium text-slate-700">
                          কোন সাপ্লায়ার?
                          <select
                            value={draft.supplierId}
                            onChange={(e) => handleSupplierChange(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                          >
                            <option value="">সাপ্লায়ার নির্বাচন করুন</option>
                            {inventoryConfig.suppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-xs font-medium text-slate-700">
                          পেমেন্ট মাধ্যম
                          <select
                            value={draft.paymentMethod}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                paymentMethod: e.target.value as
                                  | 'cash'
                                  | 'bkash'
                                  | 'nagad'
                                  | 'bank',
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                          >
                            <option value="cash">নগদ</option>
                            <option value="bkash">বিকাশ</option>
                            <option value="nagad">নগদ (অ্যাপ)</option>
                            <option value="bank">ব্যাংক</option>
                          </select>
                        </label>
                      </div>
                    )}

                    {/* Product Lines with Per-Item Supplier / Own Stock Toggle */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-700">
                          প্রতিটি পণ্যের উৎস ঠিক করুন — নিজের স্টকের পণ্য সাপ্লায়ারের বিল থেকে অটো বাদ যাবে
                        </p>
                        {draftStats.hasSupplierOwnHint && (
                          <button
                            type="button"
                            onClick={autoSeparateOwnStockItems}
                            className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                          >
                            নিজের স্টকের পণ্য আলাদা করুন →
                          </button>
                        )}
                      </div>
                      {draft.items.map((item, idx) => {
                        const isOwn = item.source === 'own_stock';
                        const lineTotal = isOwn
                          ? 0
                          : roundMoney(
                              (Number(item.quantity) || 0) * (Number(item.unitCost) || 0),
                              0
                            );
                        return (
                          <div
                            key={`${item.productId}-${idx}`}
                            className={`rounded-lg border p-2.5 text-xs transition ${
                              isOwn
                                ? 'border-slate-200 bg-slate-100/80'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="grid grid-cols-12 items-center gap-2">
                              <div className="col-span-12 flex flex-wrap items-center justify-between gap-2 sm:col-span-5">
                                <span
                                  className={`font-semibold ${
                                    isOwn ? 'text-slate-600' : 'text-slate-900'
                                  }`}
                                >
                                  {item.productName}
                                </span>
                                <div className="inline-flex rounded-md bg-slate-200/70 p-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => toggleDraftItemSource(idx, 'supplier')}
                                    className={`rounded px-2 py-0.5 text-[10px] font-semibold cursor-pointer transition ${
                                      !isOwn
                                        ? 'bg-[#0f766e] text-white'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    সাপ্লায়ার
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => toggleDraftItemSource(idx, 'own_stock')}
                                    className={`rounded px-2 py-0.5 text-[10px] font-semibold cursor-pointer transition ${
                                      isOwn
                                        ? 'bg-slate-800 text-white'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    নিজের
                                  </button>
                                </div>
                              </div>
                              <div className="col-span-3 sm:col-span-2">
                                <input
                                  type="number"
                                  step="0.1"
                                  min="0.1"
                                  value={item.quantity}
                                  onChange={(e) =>
                                    updateDraftItem(idx, { quantity: e.target.value })
                                  }
                                  placeholder="পরিমাণ"
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-right text-xs tabular-nums"
                                />
                              </div>
                              <div className="col-span-3 sm:col-span-1">
                                <select
                                  value={item.unit}
                                  onChange={(e) =>
                                    updateDraftItem(idx, {
                                      unit: e.target.value as InventoryUnit,
                                    })
                                  }
                                  className="w-full rounded border border-slate-300 bg-white px-1 py-1.5 text-xs"
                                >
                                  <option value="kg">কেজি</option>
                                  <option value="l">লিটার</option>
                                  <option value="pcs">পিস</option>
                                </select>
                              </div>
                              {!isOwn ? (
                                <>
                                  <div className="col-span-3 sm:col-span-2">
                                    <input
                                      type="number"
                                      step="0.5"
                                      min="0"
                                      value={item.unitCost}
                                      onChange={(e) =>
                                        updateDraftItem(idx, { unitCost: e.target.value })
                                      }
                                      placeholder={`দর/${inventoryUnitLabelBn(item.unit)}`}
                                      className="w-full rounded border border-teal-400 bg-white px-2 py-1.5 text-right text-xs tabular-nums"
                                    />
                                  </div>
                                  <div className="col-span-3 text-right font-bold text-slate-900 sm:col-span-2 tabular-nums">
                                    {fmtMoney(lineTotal)}
                                  </div>
                                </>
                              ) : (
                                <div className="col-span-6 text-right text-[11px] font-medium text-slate-500 sm:col-span-4">
                                  নিজের স্টক · সাপ্লায়ার বিল ৳০
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Payment Status (strictly calculated on supplier items only!) */}
                    {draftStats.supplierCount > 0 && (
                      <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-800">
                            সাপ্লায়ারের মোট বিল:{' '}
                            <span className="text-sm text-[#0f766e] tabular-nums">
                              {fmtMoney(draftTotalCost)}
                            </span>
                            {draftStats.ownCount > 0 && (
                              <span className="ml-2 text-[11px] font-normal text-slate-500">
                                ({formatNumberBn(draftStats.ownCount)}টি নিজের আইটেম বাদ)
                              </span>
                            )}
                          </span>
                          <span
                            className={`font-semibold tabular-nums ${
                              draftStats.isMixed
                                ? 'text-slate-600'
                                : saleTotal - draftTotalCost >= 0
                                  ? 'text-emerald-700'
                                  : 'text-red-700'
                            }`}
                          >
                            {draftStats.isMixed
                              ? `বিক্রয় মূল্য: ${fmtMoney(saleTotal)} (নিজের খরচসহ লাভ-ক্ষতিতে হিসাব হবে)`
                              : `আনুমানিক লাভ: ${fmtMoney(saleTotal - draftTotalCost)}`}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          {(
                            [
                              { key: 'due', label: 'বাকি থাকবে' },
                              { key: 'paid', label: 'টাকা দিয়েছি' },
                              { key: 'partial', label: 'আংশিক পেইড' },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.key}
                              type="button"
                              onClick={() => setDraft({ ...draft, paymentStatus: st.key })}
                              className={`rounded-lg border py-1.5 text-xs font-semibold transition ${
                                draft.paymentStatus === st.key
                                  ? st.key === 'paid'
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : st.key === 'due'
                                      ? 'border-amber-600 bg-amber-600 text-white'
                                      : 'border-teal-600 bg-teal-600 text-white'
                                  : 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                        {draft.paymentStatus === 'partial' && (
                          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                            <input
                              type="number"
                              min="0"
                              max={draftTotalCost || undefined}
                              value={draft.paidAmount}
                              onChange={(e) =>
                                setDraft({ ...draft, paidAmount: e.target.value })
                              }
                              placeholder="কত টাকা দিয়েছেন (৳)"
                              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:w-52"
                            />
                            <span className="text-xs font-semibold text-amber-800">
                              বাকি থাকবে:{' '}
                              {fmtMoney(
                                Math.max(0, draftTotalCost - (Number(draft.paidAmount) || 0))
                              )}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Return / Cancel Handling */}
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                      <p className="text-xs font-semibold text-slate-800">
                        ফেরত এলে বা ক্যানসেল হলে কী করবেন? (ঐচ্ছিক)
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {RETURN_DISPOSITION_OPTIONS.map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() =>
                              setDraft({ ...draft, returnDisposition: opt.key })
                            }
                            className={`rounded-lg border p-2 text-left text-xs transition ${
                              draft.returnDisposition === opt.key
                                ? opt.key === 'restock_good'
                                  ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                                  : opt.key === 'damaged'
                                    ? 'border-red-500 bg-red-50 text-red-900'
                                    : 'border-[#0f766e] bg-teal-50 text-[#064e3b]'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span className="block font-semibold">{opt.label}</span>
                            <span className="block text-[10px] opacity-80">{opt.hint}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Note & Actions */}
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <input
                        type="text"
                        value={draft.note}
                        onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                        placeholder="নোট (যেমন: মেমো নং / কুরিয়ার তথ্য)"
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        {rec &&
                          (confirmDeleteOrderId === order.id ? (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteRecord(order.id)}
                                className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white"
                              >
                                নিশ্চিত মুছুন
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOrderId(null)}
                                className="rounded-lg bg-slate-200 px-3 py-2 text-xs text-slate-700"
                              >
                                না
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOrderId(order.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              মুছুন
                            </button>
                          ))}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveDraft(order)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f766e] px-5 py-2 text-xs font-semibold text-white hover:bg-[#115e59] disabled:opacity-60"
                        >
                          <Save className="h-4 w-4" />
                          {busy ? 'সেভ হচ্ছে...' : 'হিসাব সেভ করুন'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {canEdit && (
        <BulkActionDock
          count={selectedOrderIds.size}
          unitLabel="টি অর্ডার"
          busy={busy}
          totalFilteredCount={visibleOrders.length}
          allFilteredSelected={allVisibleSelected}
          onSelectAllFiltered={toggleSelectAllVisible}
          onClear={() => setSelectedOrderIds(new Set())}
          quickActions={
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runBulkOrderSource('own_stock')}
                className="h-8 px-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Warehouse className="h-3.5 w-3.5" />
                <span>নিজের স্টক</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runBulkMarkPaid()}
                className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>পেইড</span>
              </button>
            </>
          }
        >
          {inventoryConfig.suppliers.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                value={bulkSupplierId || inventoryConfig.suppliers[0]?.id || ''}
                onChange={(e) => setBulkSupplierId(e.target.value)}
                className="h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white focus:outline-none max-w-[180px]"
              >
                {inventoryConfig.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runBulkOrderSource('supplier')}
                className="h-8 px-3 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                <Truck className="h-3.5 w-3.5" />
                <span>সাপ্লায়ারে পাঠান</span>
              </button>
            </div>
          )}
        </BulkActionDock>
      )}
    </div>
  );
}
