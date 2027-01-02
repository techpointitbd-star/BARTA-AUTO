import type {
  InventoryConfig,
  InventoryItemState,
  InventoryMovement,
  InventoryMovementType,
  InventoryOrderPurchase,
  InventoryOrderPurchaseItem,
  InventoryPurchase,
  InventoryReturnRecord,
  InventoryStockMode,
  InventorySupplier,
  InventoryUnit,
  Order,
  OrderReturnDisposition,
  OrderSourcingSource,
  Product,
  PurchasePaymentStatus,
  SupplierPayment,
} from '../types';
import { getEffectiveOrderItems } from './contact';
import {
  isDateInFilter,
  resolveDateFilterRange,
  type DateFilterState,
} from './dateFilter';
import { formatNumberBn, parseProductMoqSpec } from './productPricing';

export const DEFAULT_INVENTORY_CONFIG: InventoryConfig = {
  suppliers: [],
  itemStates: [],
  purchases: [],
  payments: [],
  movements: [],
  returns: [],
  orderPurchases: [],
  deductedOrderIds: [],
};

export const MAX_INVENTORY_SUPPLIERS = 100;
export const MAX_INVENTORY_ITEM_STATES = 200;
export const MAX_INVENTORY_PURCHASES = 300;
export const MAX_INVENTORY_PAYMENTS = 300;
export const MAX_INVENTORY_MOVEMENTS = 400;
export const MAX_INVENTORY_RETURNS = 200;
export const MAX_INVENTORY_ORDER_PURCHASES = 300;
export const MAX_DEDUCTED_ORDER_IDS = 500;

export function getDhakaDateStr(dateInput: Date | string = new Date()): string {
  const dt = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (!Number.isFinite(dt.getTime())) return getDhakaDateStr(new Date());
  const dhakaMs = dt.getTime() + 6 * 60 * 60 * 1000;
  return new Date(dhakaMs).toISOString().slice(0, 10);
}

export function getDhakaDateOffsetStr(daysAgo: number): string {
  const nowDhakaMs = Date.now() + 6 * 60 * 60 * 1000 - daysAgo * 86400000;
  return new Date(nowDhakaMs).toISOString().slice(0, 10);
}

export function roundQty(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(n * 1000) / 1000;
}

export function roundMoney(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.round(n * 100) / 100);
}

export function sanitizeInventoryUnit(raw: unknown): InventoryUnit {
  if (raw === 'l' || raw === 'pcs' || raw === 'kg') return raw;
  return 'kg';
}

export function inventoryUnitLabelBn(unit: InventoryUnit): string {
  if (unit === 'l') return 'লিটার';
  if (unit === 'pcs') return 'পিস';
  return 'কেজি';
}

export function inferProductUnit(product?: Product | null): InventoryUnit {
  if (!product) return 'kg';
  try {
    const spec = parseProductMoqSpec(product);
    if (spec.unit === 'l' || spec.unit === 'pcs' || spec.unit === 'kg') {
      return spec.unit;
    }
  } catch {
    // Fallback
  }
  return 'kg';
}

function sanitizeDateStr(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : getDhakaDateStr();
}

function sanitizeMovementType(raw: unknown): InventoryMovementType {
  if (
    raw === 'purchase' ||
    raw === 'order_sale' ||
    raw === 'order_cancel' ||
    raw === 'return_good' ||
    raw === 'return_damaged' ||
    raw === 'manual_adjust'
  ) {
    return raw;
  }
  return 'manual_adjust';
}

function sanitizePaymentStatus(raw: unknown, paid: number, total: number): PurchasePaymentStatus {
  if (raw === 'paid' || raw === 'due' || raw === 'partial') return raw;
  if (total <= 0 || paid >= total) return 'paid';
  if (paid <= 0) return 'due';
  return 'partial';
}

function sanitizeMethod(raw: unknown): 'cash' | 'bkash' | 'nagad' | 'bank' {
  if (raw === 'bkash' || raw === 'nagad' || raw === 'bank') return raw;
  return 'cash';
}

export function sanitizeStockMode(raw: unknown): InventoryStockMode {
  return raw === 'supplier' ? 'supplier' : 'own';
}

export function sanitizeSourcingSource(raw: unknown): OrderSourcingSource {
  return raw === 'own_stock' ? 'own_stock' : 'supplier';
}

export function getOrderPurchaseItemSource(
  item: Pick<InventoryOrderPurchaseItem, 'source'>,
  fallbackOrderSource: OrderSourcingSource
): OrderSourcingSource {
  if (item.source === 'own_stock' || item.source === 'supplier') {
    return item.source;
  }
  return fallbackOrderSource;
}

export function sanitizeReturnDisposition(raw: unknown): OrderReturnDisposition {
  if (raw === 'restock_good' || raw === 'damaged' || raw === 'returned_to_supplier') {
    return raw;
  }
  return 'none';
}

function trimText(raw: unknown, max: number): string {
  return typeof raw === 'string' ? raw.trim().slice(0, max) : '';
}

export function normalizeInventoryConfig(raw: unknown): InventoryConfig {
  const src = raw && typeof raw === 'object' ? (raw as Partial<InventoryConfig>) : {};

  const suppliers: InventorySupplier[] = Array.isArray(src.suppliers)
    ? src.suppliers
        .filter((s) => s && typeof s === 'object' && String(s.id || '').trim() && String(s.name || '').trim())
        .slice(0, MAX_INVENTORY_SUPPLIERS)
        .map((s) => ({
          id: trimText(s.id, 80),
          name: trimText(s.name, 100),
          phone: trimText(s.phone, 30),
          address: trimText(s.address, 200),
          note: trimText(s.note, 250),
          createdAt: trimText(s.createdAt, 60) || new Date().toISOString(),
        }))
    : [];

  const seenStateIds = new Set<string>();
  const itemStates: InventoryItemState[] = Array.isArray(src.itemStates)
    ? src.itemStates
        .filter((it) => it && typeof it === 'object' && String(it.productId || '').trim())
        .slice(0, MAX_INVENTORY_ITEM_STATES)
        .reduce<InventoryItemState[]>((acc, it) => {
          const pid = trimText(it.productId, 128);
          if (!pid || seenStateIds.has(pid)) return acc;
          seenStateIds.add(pid);
          acc.push({
            productId: pid,
            currentStock: Math.max(0, roundQty(it.currentStock, 0)),
            unit: sanitizeInventoryUnit(it.unit),
            lowStockThreshold: Math.max(0, roundQty(it.lowStockThreshold, 0)),
            avgCostPrice: roundMoney(it.avgCostPrice, 0),
            stockMode: sanitizeStockMode(it.stockMode),
            ...(trimText(it.defaultSupplierId, 80)
              ? { defaultSupplierId: trimText(it.defaultSupplierId, 80) }
              : {}),
            markedOutOfStock: Boolean(it.markedOutOfStock),
            updatedAt: trimText(it.updatedAt, 60) || undefined,
          });
          return acc;
        }, [])
    : [];

  const purchases: InventoryPurchase[] = Array.isArray(src.purchases)
    ? src.purchases
        .filter((p) => p && typeof p === 'object' && String(p.id || '').trim())
        .slice(0, MAX_INVENTORY_PURCHASES)
        .map((p) => {
          const qty = Math.max(0, roundQty(p.quantity, 0));
          const unitCost = roundMoney(p.unitCost, 0);
          const totalCost = roundMoney(p.totalCost ?? qty * unitCost, 0);
          const paidAmount = Math.min(totalCost, roundMoney(p.paidAmount, 0));
          const dueAmount = Math.max(0, roundMoney(totalCost - paidAmount, 0));
          return {
            id: trimText(p.id, 80),
            createdAt: trimText(p.createdAt, 60) || new Date().toISOString(),
            date: sanitizeDateStr(p.date),
            supplierId: trimText(p.supplierId, 80),
            supplierName: trimText(p.supplierName, 100) || 'সরাসরি কেনা',
            productId: trimText(p.productId, 128),
            productName: trimText(p.productName, 120) || 'পণ্য',
            quantity: qty,
            unit: sanitizeInventoryUnit(p.unit),
            unitCost,
            totalCost,
            paidAmount,
            dueAmount,
            paymentStatus: sanitizePaymentStatus(p.paymentStatus, paidAmount, totalCost),
            note: trimText(p.note, 250),
          };
        })
    : [];

  const payments: SupplierPayment[] = Array.isArray(src.payments)
    ? src.payments
        .filter((p) => p && typeof p === 'object' && String(p.id || '').trim())
        .slice(0, MAX_INVENTORY_PAYMENTS)
        .map((p) => ({
          id: trimText(p.id, 80),
          createdAt: trimText(p.createdAt, 60) || new Date().toISOString(),
          date: sanitizeDateStr(p.date),
          supplierId: trimText(p.supplierId, 80),
          supplierName: trimText(p.supplierName, 100),
          amount: roundMoney(p.amount, 0),
          method: sanitizeMethod(p.method),
          note: trimText(p.note, 250),
        }))
    : [];

  const movements: InventoryMovement[] = Array.isArray(src.movements)
    ? src.movements
        .filter((m) => m && typeof m === 'object' && String(m.id || '').trim())
        .slice(0, MAX_INVENTORY_MOVEMENTS)
        .map((m) => ({
          id: trimText(m.id, 80),
          createdAt: trimText(m.createdAt, 60) || new Date().toISOString(),
          date: sanitizeDateStr(m.date),
          type: sanitizeMovementType(m.type),
          productId: trimText(m.productId, 128),
          productName: trimText(m.productName, 120) || 'পণ্য',
          qtyDelta: roundQty(m.qtyDelta, 0),
          qtyAbs: Math.max(0, roundQty(m.qtyAbs, Math.abs(Number(m.qtyDelta) || 0))),
          unit: sanitizeInventoryUnit(m.unit),
          unitPrice: m.unitPrice !== undefined ? roundMoney(m.unitPrice, 0) : undefined,
          totalValue: m.totalValue !== undefined ? roundMoney(m.totalValue, 0) : undefined,
          orderId: trimText(m.orderId, 80) || undefined,
          orderCode: trimText(m.orderCode, 40) || undefined,
          note: trimText(m.note, 250),
        }))
    : [];

  const returns: InventoryReturnRecord[] = Array.isArray(src.returns)
    ? src.returns
        .filter((r) => r && typeof r === 'object' && String(r.id || '').trim())
        .slice(0, MAX_INVENTORY_RETURNS)
        .map((r) => ({
          id: trimText(r.id, 80),
          createdAt: trimText(r.createdAt, 60) || new Date().toISOString(),
          date: sanitizeDateStr(r.date),
          orderId: trimText(r.orderId, 80) || undefined,
          orderCode: trimText(r.orderCode, 40) || undefined,
          productId: trimText(r.productId, 128),
          productName: trimText(r.productName, 120) || 'পণ্য',
          quantity: Math.max(0, roundQty(r.quantity, 0)),
          unit: sanitizeInventoryUnit(r.unit),
          condition: r.condition === 'damaged' ? 'damaged' : 'good',
          restocked: r.condition !== 'damaged' && r.restocked !== false,
          note: trimText(r.note, 250),
        }))
    : [];

  const seenOrderPurchaseIds = new Set<string>();
  const orderPurchases: InventoryOrderPurchase[] = Array.isArray(src.orderPurchases)
    ? src.orderPurchases
        .filter((op) => op && typeof op === 'object' && String(op.orderId || '').trim())
        .slice(0, MAX_INVENTORY_ORDER_PURCHASES)
        .reduce<InventoryOrderPurchase[]>((acc, op) => {
          const orderId = trimText(op.orderId, 80);
          if (!orderId || seenOrderPurchaseIds.has(orderId)) return acc;
          seenOrderPurchaseIds.add(orderId);
          const rawSource = sanitizeSourcingSource(op.source);
          const returnDisposition = sanitizeReturnDisposition(op.returnDisposition);
          const items: InventoryOrderPurchaseItem[] = Array.isArray(op.items)
            ? op.items
                .filter((it) => it && typeof it === 'object')
                .slice(0, 30)
                .map((it) => {
                  const qty = Math.max(0, roundQty(it.quantity, 0));
                  const itemSource: OrderSourcingSource =
                    it.source === 'own_stock' || it.source === 'supplier'
                      ? it.source
                      : rawSource;
                  const unitCost =
                    itemSource === 'own_stock' ? 0 : roundMoney(it.unitCost, 0);
                  const lineCost =
                    itemSource === 'own_stock' ? 0 : roundMoney(qty * unitCost, 0);
                  return {
                    productId: trimText(it.productId, 128),
                    productName: trimText(it.productName, 120) || 'পণ্য',
                    quantity: qty,
                    unit: sanitizeInventoryUnit(it.unit),
                    unitCost,
                    lineCost,
                    source: itemSource,
                    ownStockDeductedQty: Math.max(0, roundQty(it.ownStockDeductedQty, 0)),
                    restockedQty: Math.max(0, roundQty(it.restockedQty, 0)),
                  };
                })
            : [];
          const supplierItemCount = items.filter((it) => it.source !== 'own_stock').length;
          const ownStockItemCount = items.filter((it) => it.source === 'own_stock').length;
          const isMixedSource = supplierItemCount > 0 && ownStockItemCount > 0;
          const source: OrderSourcingSource =
            supplierItemCount > 0 ? 'supplier' : ownStockItemCount > 0 ? 'own_stock' : rawSource;
          const totalCost =
            source === 'own_stock'
              ? 0
              : roundMoney(
                  items.reduce(
                    (s, it) => (it.source === 'own_stock' ? s : s + it.lineCost),
                    0
                  ),
                  0
                );
          const rawPaid = roundMoney(op.paidAmount, 0);
          const paidAmount =
            source === 'own_stock' ? 0 : Math.min(totalCost, rawPaid);
          const dueAmount =
            source === 'own_stock' || returnDisposition === 'returned_to_supplier'
              ? 0
              : Math.max(0, roundMoney(totalCost - paidAmount, 0));
          const paymentStatus: PurchasePaymentStatus =
            source === 'own_stock' || returnDisposition === 'returned_to_supplier'
              ? 'paid'
              : sanitizePaymentStatus(op.paymentStatus, paidAmount, totalCost);

          acc.push({
            id: trimText(op.id, 80) || `op-${orderId.slice(0, 12)}`,
            orderId,
            orderCode: trimText(op.orderCode, 40) || orderId,
            orderDate: sanitizeDateStr(op.orderDate),
            customerName: trimText(op.customerName, 120) || 'কাস্টমার',
            source,
            isMixedSource,
            supplierItemCount,
            ownStockItemCount,
            supplierId: source === 'supplier' ? trimText(op.supplierId, 80) : '',
            supplierName:
              source === 'supplier'
                ? trimText(op.supplierName, 100) || 'সাপ্লায়ার'
                : 'নিজের স্টক',
            items,
            totalCost,
            saleTotal: roundMoney(op.saleTotal, 0),
            paidAmount,
            dueAmount,
            paymentStatus,
            paymentMethod: sanitizeMethod(op.paymentMethod),
            returnDisposition,
            note: trimText(op.note, 250),
            createdAt: trimText(op.createdAt, 60) || new Date().toISOString(),
            updatedAt: trimText(op.updatedAt, 60) || new Date().toISOString(),
          });
          return acc;
        }, [])
    : [];

  const deductedOrderIds = Array.isArray(src.deductedOrderIds)
    ? Array.from(
        new Set(src.deductedOrderIds.map((id) => trimText(id, 80)).filter(Boolean))
      ).slice(-MAX_DEDUCTED_ORDER_IDS)
    : [];

  return {
    suppliers,
    itemStates,
    purchases,
    payments,
    movements,
    returns,
    orderPurchases,
    deductedOrderIds,
    updatedAt: trimText(src.updatedAt, 60) || undefined,
  };
}

export function getOrCreateItemState(
  config: InventoryConfig,
  product: Product
): InventoryItemState {
  const existing = config.itemStates.find((it) => it.productId === product.id);
  if (existing) return existing;
  const created: InventoryItemState = {
    productId: product.id,
    currentStock: Math.max(0, roundQty(product.stock || 0, 0)),
    unit: inferProductUnit(product),
    lowStockThreshold: 0,
    avgCostPrice: 0,
    stockMode: 'own',
    markedOutOfStock: false,
    updatedAt: new Date().toISOString(),
  };
  config.itemStates.push(created);
  return created;
}

function matchProductForOrderItem(
  products: Product[],
  productId: string | null | undefined,
  productName: string
): Product | null {
  if (productId) {
    const byId = products.find((p) => p.id === productId);
    if (byId) return byId;
  }
  const cleanName = (productName || '').trim().toLowerCase();
  if (!cleanName) return null;
  const exact = products.find((p) => p.name.trim().toLowerCase() === cleanName);
  if (exact) return exact;
  return (
    products.find(
      (p) =>
        cleanName.includes(p.name.trim().toLowerCase()) ||
        p.name.trim().toLowerCase().includes(cleanName)
    ) || null
  );
}

function makeMoveId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function applyOrderDeduction(
  rawConfig: InventoryConfig | undefined,
  order: Order,
  products: Product[]
): { config: InventoryConfig; changed: boolean } {
  const config = normalizeInventoryConfig(rawConfig);
  if (!order.id || order.status === 'cancelled') return { config, changed: false };
  if (config.deductedOrderIds.includes(order.id)) return { config, changed: false };

  const items = getEffectiveOrderItems(order);
  if (items.length === 0) return { config, changed: false };

  const nowIso = new Date().toISOString();
  const dateStr = getDhakaDateStr(order.createdAt || nowIso);
  let matchedAny = false;

  for (const item of items) {
    const qty = Math.max(0, roundQty(item.quantity, 0));
    if (qty <= 0) continue;
    const prod = matchProductForOrderItem(products, item.productId, item.productName);
    const pid = prod ? prod.id : item.productId || `unmatched:${item.productName.slice(0, 40)}`;
    const unit = prod ? getOrCreateItemState(config, prod).unit : 'kg';

    let qtyDelta = -qty;
    let isSupplierStock = false;

    if (prod) {
      const state = getOrCreateItemState(config, prod);
      if (state.stockMode === 'supplier') {
        // Supplier-stocked items stay available without falsely driving own warehouse stock negative.
        isSupplierStock = true;
        qtyDelta = 0;
      } else {
        state.currentStock = Math.max(0, roundQty(state.currentStock - qty, 0));
        state.updatedAt = nowIso;
      }
    }

    config.movements.unshift({
      id: makeMoveId('sale'),
      createdAt: nowIso,
      date: dateStr,
      type: 'order_sale',
      productId: pid,
      productName: prod ? prod.name : item.productName,
      qtyDelta,
      qtyAbs: qty,
      unit,
      unitPrice: roundMoney(item.unitPrice, 0),
      totalValue: roundMoney(qty * (item.unitPrice || 0), 0),
      orderId: order.id,
      orderCode: order.orderCode,
      note: isSupplierStock
        ? `অর্ডার ${order.orderCode} (${order.customerName || 'কাস্টমার'}) • সাপ্লায়ার স্টক`
        : `অর্ডার ${order.orderCode} (${order.customerName || 'কাস্টমার'})`,
    });
    matchedAny = true;
  }

  if (matchedAny) {
    config.deductedOrderIds = [...config.deductedOrderIds, order.id].slice(-MAX_DEDUCTED_ORDER_IDS);
    config.movements = config.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
    config.updatedAt = nowIso;
  }
  return { config, changed: matchedAny };
}

export function restoreCancelledOrder(
  rawConfig: InventoryConfig | undefined,
  order: Order,
  products: Product[]
): { config: InventoryConfig; changed: boolean } {
  const config = normalizeInventoryConfig(rawConfig);
  if (!order.id || !config.deductedOrderIds.includes(order.id)) {
    return { config, changed: false };
  }

  const items = getEffectiveOrderItems(order);
  const nowIso = new Date().toISOString();
  const dateStr = getDhakaDateStr(nowIso);

  for (const item of items) {
    const qty = Math.max(0, roundQty(item.quantity, 0));
    if (qty <= 0) continue;
    const prod = matchProductForOrderItem(products, item.productId, item.productName);
    const pid = prod ? prod.id : item.productId || `unmatched:${item.productName.slice(0, 40)}`;
    const unit = prod ? getOrCreateItemState(config, prod).unit : 'kg';

    // Only restore own stock if the original order_sale movement actually deducted own stock.
    const originalSale = config.movements.find(
      (m) => m.type === 'order_sale' && m.orderId === order.id && m.productId === pid
    );
    const deductedQty = originalSale && originalSale.qtyDelta < 0 ? Math.abs(originalSale.qtyDelta) : 0;

    if (prod && deductedQty > 0) {
      const state = getOrCreateItemState(config, prod);
      state.currentStock = Math.max(0, roundQty(state.currentStock + deductedQty, 0));
      state.updatedAt = nowIso;
    }

    config.movements.unshift({
      id: makeMoveId('cancel'),
      createdAt: nowIso,
      date: dateStr,
      type: 'order_cancel',
      productId: pid,
      productName: prod ? prod.name : item.productName,
      qtyDelta: deductedQty,
      qtyAbs: qty,
      unit,
      unitPrice: roundMoney(item.unitPrice, 0),
      totalValue: roundMoney(qty * (item.unitPrice || 0), 0),
      orderId: order.id,
      orderCode: order.orderCode,
      note:
        deductedQty > 0
          ? `অর্ডার ক্যানসেল ফেরত (${order.orderCode})`
          : `অর্ডার ক্যানসেল (${order.orderCode}) • সাপ্লায়ার স্টক`,
    });
  }

  config.deductedOrderIds = config.deductedOrderIds.filter((id) => id !== order.id);
  config.movements = config.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
  config.updatedAt = nowIso;
  return { config, changed: true };
}

export function suggestProductBuyCost(
  config: InventoryConfig,
  productId: string,
  supplierId?: string
): number {
  const orderPurchases = config.orderPurchases || [];
  // 1. Most recent cost from same supplier for this product
  if (supplierId) {
    for (const op of orderPurchases) {
      if (op.source !== 'supplier' || op.supplierId !== supplierId) continue;
      const hit = op.items.find(
        (it) =>
          it.productId === productId &&
          getOrderPurchaseItemSource(it, op.source) === 'supplier' &&
          it.unitCost > 0
      );
      if (hit) return hit.unitCost;
    }
  }
  // 2. Most recent cost from any supplier order sourcing for this product
  for (const op of orderPurchases) {
    if (op.source !== 'supplier') continue;
    const hit = op.items.find(
      (it) =>
        it.productId === productId &&
        getOrderPurchaseItemSource(it, op.source) === 'supplier' &&
        it.unitCost > 0
    );
    if (hit) return hit.unitCost;
  }
  // 3. Most recent bulk purchase cost
  const bulkHit = config.purchases.find((p) => p.productId === productId && p.unitCost > 0);
  if (bulkHit) return bulkHit.unitCost;
  // 4. Average cost in itemState
  const st = config.itemStates.find((it) => it.productId === productId);
  return st && st.avgCostPrice > 0 ? st.avgCostPrice : 0;
}

export interface UpsertOrderPurchaseInput {
  orderId: string;
  source: OrderSourcingSource;
  supplierId?: string;
  supplierName?: string;
  items: {
    productId?: string | null;
    productName: string;
    quantity: number;
    unit: InventoryUnit;
    unitCost: number;
    source?: OrderSourcingSource;
  }[];
  paymentStatus: PurchasePaymentStatus;
  paidAmount?: number;
  paymentMethod?: 'cash' | 'bkash' | 'nagad' | 'bank';
  returnDisposition?: OrderReturnDisposition;
  note?: string;
}

export function upsertOrderPurchaseAtomic(
  rawConfig: InventoryConfig | undefined,
  input: UpsertOrderPurchaseInput,
  order: Order,
  products: Product[]
): InventoryConfig {
  const config = normalizeInventoryConfig(rawConfig);
  const nowIso = new Date().toISOString();
  const list = [...(config.orderPurchases || [])];
  const prevIdx = list.findIndex((op) => op.orderId === order.id);
  const prev = prevIdx >= 0 ? list[prevIdx] : null;

  // Step 1: Reverse any stock previously restocked or deducted by this order sourcing record (prevents double counting).
  if (prev) {
    for (const prevItem of prev.items) {
      const prevRestocked = Math.max(0, roundQty(prevItem.restockedQty || 0, 0));
      const prevOwnDeducted = Math.max(0, roundQty(prevItem.ownStockDeductedQty || 0, 0));
      if ((prevRestocked > 0 || prevOwnDeducted > 0) && prevItem.productId) {
        const prod = products.find((p) => p.id === prevItem.productId);
        if (prod) {
          const st = getOrCreateItemState(config, prod);
          st.currentStock = Math.max(
            0,
            roundQty(st.currentStock - prevRestocked + prevOwnDeducted, 0)
          );
          st.updatedAt = nowIso;
        }
      }
    }
  }

  const defaultSource = sanitizeSourcingSource(input.source);
  const returnDisposition = sanitizeReturnDisposition(input.returnDisposition);

  const items: InventoryOrderPurchaseItem[] = (input.items || [])
    .slice(0, 30)
    .map((it) => {
      const qty = Math.max(0, roundQty(it.quantity, 0));
      const matched = matchProductForOrderItem(products, it.productId, it.productName);
      const pid = matched ? matched.id : trimText(it.productId, 128);
      const pname = matched ? matched.name : trimText(it.productName, 120) || 'পণ্য';
      const unit = sanitizeInventoryUnit(it.unit);
      const itemSource: OrderSourcingSource =
        it.source === 'own_stock' || it.source === 'supplier' ? it.source : defaultSource;
      const unitCost = itemSource === 'own_stock' ? 0 : roundMoney(it.unitCost, 0);
      const lineCost = itemSource === 'own_stock' ? 0 : roundMoney(qty * unitCost, 0);
      let restockedQty = 0;
      let ownStockDeductedQty = 0;

      // Step 2: Smart atomic own-stock sync for per-item sourcing & returns
      if (qty > 0 && matched) {
        if (returnDisposition === 'restock_good') {
          const st = getOrCreateItemState(config, matched);
          st.currentStock = Math.max(0, roundQty(st.currentStock + qty, 0));
          st.updatedAt = nowIso;
          restockedQty = qty;
        } else if (itemSource === 'own_stock' && order.status !== 'cancelled') {
          // Deduct from own stock ONLY if applyOrderDeduction did NOT already deduct this product for this order
          const originalSale = config.movements.find(
            (m) => m.type === 'order_sale' && m.orderId === order.id && m.productId === matched.id
          );
          const alreadyDeductedOnOrder = Boolean(originalSale && originalSale.qtyDelta < 0);
          if (!alreadyDeductedOnOrder) {
            const st = getOrCreateItemState(config, matched);
            st.currentStock = Math.max(0, roundQty(st.currentStock - qty, 0));
            st.updatedAt = nowIso;
            ownStockDeductedQty = qty;
          }
        }
      }

      return {
        productId: pid,
        productName: pname,
        quantity: qty,
        unit,
        unitCost,
        lineCost,
        source: itemSource,
        ownStockDeductedQty,
        restockedQty,
      };
    })
    .filter((it) => it.quantity > 0);

  const supplierItemCount = items.filter((it) => it.source !== 'own_stock').length;
  const ownStockItemCount = items.filter((it) => it.source === 'own_stock').length;
  const isMixedSource = supplierItemCount > 0 && ownStockItemCount > 0;
  const source: OrderSourcingSource =
    supplierItemCount > 0 ? 'supplier' : ownStockItemCount > 0 ? 'own_stock' : defaultSource;

  const supplierId = source === 'supplier' ? trimText(input.supplierId, 80) : '';
  const supplier = supplierId ? config.suppliers.find((s) => s.id === supplierId) : undefined;
  const supplierName =
    source === 'supplier'
      ? supplier?.name || trimText(input.supplierName, 100) || 'সাপ্লায়ার (নাম নেই)'
      : 'নিজের স্টক';

  const totalCost =
    source === 'own_stock'
      ? 0
      : roundMoney(
          items.reduce((s, it) => (it.source === 'own_stock' ? s : s + it.lineCost), 0),
          0
        );

  let paidAmount = 0;
  if (source === 'supplier') {
    if (input.paymentStatus === 'paid') {
      paidAmount = totalCost;
    } else if (input.paymentStatus === 'partial') {
      paidAmount = Math.min(totalCost, roundMoney(input.paidAmount, 0));
    } else {
      paidAmount = 0;
    }
  }
  const dueAmount =
    source === 'own_stock' || returnDisposition === 'returned_to_supplier'
      ? 0
      : Math.max(0, roundMoney(totalCost - paidAmount, 0));
  const paymentStatus: PurchasePaymentStatus =
    source === 'own_stock' || returnDisposition === 'returned_to_supplier'
      ? 'paid'
      : totalCost <= 0 || paidAmount >= totalCost
        ? 'paid'
        : paidAmount <= 0
          ? 'due'
          : 'partial';

  const effectiveItemSum = getEffectiveOrderItems(order).reduce(
    (s, it) => s + (it.quantity || 0) * (it.unitPrice || 0),
    0
  );
  const saleTotal = roundMoney(
    effectiveItemSum > 0
      ? effectiveItemSum
      : Math.max(0, (order.totalAmount || 0) - (order.deliveryCharge || 0)),
    0
  );

  const record: InventoryOrderPurchase = {
    id: prev?.id || `op-${order.id.slice(0, 14)}`,
    orderId: order.id,
    orderCode: order.orderCode || order.id,
    orderDate: getDhakaDateStr(order.createdAt || nowIso),
    customerName: trimText(order.customerName || order.senderName || 'কাস্টমার', 120),
    source,
    isMixedSource,
    supplierItemCount,
    ownStockItemCount,
    supplierId,
    supplierName,
    items,
    totalCost,
    saleTotal,
    paidAmount,
    dueAmount,
    paymentStatus,
    paymentMethod: sanitizeMethod(input.paymentMethod),
    returnDisposition,
    note: trimText(input.note, 250),
    createdAt: prev?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (prevIdx >= 0) {
    list[prevIdx] = record;
  } else {
    list.unshift(record);
  }
  config.orderPurchases = list.slice(0, MAX_INVENTORY_ORDER_PURCHASES);

  // Record audit movement when return disposition changes to good/damaged
  const prevDisp = prev?.returnDisposition || 'none';
  if (returnDisposition !== prevDisp && (returnDisposition === 'restock_good' || returnDisposition === 'damaged')) {
    const moveDate = getDhakaDateStr(nowIso);
    for (const it of items) {
      config.movements.unshift({
        id: makeMoveId(returnDisposition === 'restock_good' ? 'oretg' : 'oretd'),
        createdAt: nowIso,
        date: moveDate,
        type: returnDisposition === 'restock_good' ? 'return_good' : 'return_damaged',
        productId: it.productId || `unmatched:${it.productName.slice(0, 40)}`,
        productName: it.productName,
        qtyDelta: returnDisposition === 'restock_good' ? it.quantity : 0,
        qtyAbs: it.quantity,
        unit: it.unit,
        orderId: order.id,
        orderCode: order.orderCode,
        note:
          returnDisposition === 'restock_good'
            ? `অর্ডার ফেরত: ঠিক আছে (স্টকে যুক্ত) — ${order.orderCode}`
            : `অর্ডার ফেরত: নষ্ট (স্টকে যায়নি) — ${order.orderCode}`,
      });
    }
    config.movements = config.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
  }

  config.updatedAt = nowIso;
  return config;
}

export function deleteOrderPurchaseAtomic(
  rawConfig: InventoryConfig | undefined,
  orderId: string,
  products: Product[]
): InventoryConfig {
  const config = normalizeInventoryConfig(rawConfig);
  const list = [...(config.orderPurchases || [])];
  const prev = list.find((op) => op.orderId === orderId);
  if (!prev) return config;

  const nowIso = new Date().toISOString();
  for (const prevItem of prev.items) {
    const prevRestocked = Math.max(0, roundQty(prevItem.restockedQty || 0, 0));
    const prevOwnDeducted = Math.max(0, roundQty(prevItem.ownStockDeductedQty || 0, 0));
    if ((prevRestocked > 0 || prevOwnDeducted > 0) && prevItem.productId) {
      const prod = products.find((p) => p.id === prevItem.productId);
      if (prod) {
        const st = getOrCreateItemState(config, prod);
        st.currentStock = Math.max(
          0,
          roundQty(st.currentStock - prevRestocked + prevOwnDeducted, 0)
        );
        st.updatedAt = nowIso;
      }
    }
  }
  config.orderPurchases = list.filter((op) => op.orderId !== orderId);
  config.updatedAt = nowIso;
  return config;
}

export interface SupplierLedgerRow {
  supplier: InventorySupplier;
  bulkPurchased: number;
  orderSourcingTotal: number;
  totalPurchased: number;
  purchasePaid: number;
  orderSourcingPaid: number;
  extraPayments: number;
  totalPaid: number;
  totalDue: number;
  purchaseCount: number;
  orderCount: number;
}

export function computeSupplierLedgers(config: InventoryConfig): SupplierLedgerRow[] {
  const orderPurchases = config.orderPurchases || [];
  return config.suppliers.map((supplier) => {
    const sPurchases = config.purchases.filter((p) => p.supplierId === supplier.id);
    const sOrderPurchases = orderPurchases.filter(
      (op) => op.source === 'supplier' && op.supplierId === supplier.id
    );
    const sActiveOrderPurchases = sOrderPurchases.filter(
      (op) => op.returnDisposition !== 'returned_to_supplier'
    );
    const sPayments = config.payments.filter((p) => p.supplierId === supplier.id);

    const bulkPurchased = roundMoney(
      sPurchases.reduce((sum, p) => sum + p.totalCost, 0),
      0
    );
    const orderSourcingTotal = roundMoney(
      sActiveOrderPurchases.reduce((sum, op) => sum + op.totalCost, 0),
      0
    );
    const totalPurchased = roundMoney(bulkPurchased + orderSourcingTotal, 0);

    const purchasePaid = roundMoney(
      sPurchases.reduce((sum, p) => sum + p.paidAmount, 0),
      0
    );
    const orderSourcingPaid = roundMoney(
      sOrderPurchases.reduce((sum, op) => sum + op.paidAmount, 0),
      0
    );
    const extraPayments = roundMoney(
      sPayments.reduce((sum, p) => sum + p.amount, 0),
      0
    );
    const totalPaid = roundMoney(purchasePaid + orderSourcingPaid + extraPayments, 0);
    const totalDue = Math.max(0, roundMoney(totalPurchased - totalPaid, 0));

    return {
      supplier,
      bulkPurchased,
      orderSourcingTotal,
      totalPurchased,
      purchasePaid,
      orderSourcingPaid,
      extraPayments,
      totalPaid,
      totalDue,
      purchaseCount: sPurchases.length,
      orderCount: sOrderPurchases.length,
    };
  });
}

export function computeOrderSourcingTotals(config: InventoryConfig): {
  totalBill: number;
  totalPaid: number;
  totalDue: number;
  recordedCount: number;
  dueOrderCount: number;
  mixedOrderCount: number;
  restockedCount: number;
  damagedCount: number;
} {
  const list = config.orderPurchases || [];
  let totalBill = 0;
  let totalPaid = 0;
  let totalDue = 0;
  let dueOrderCount = 0;
  let mixedOrderCount = 0;
  let restockedCount = 0;
  let damagedCount = 0;

  for (const op of list) {
    if (op.returnDisposition === 'restock_good') restockedCount += 1;
    if (op.returnDisposition === 'damaged') damagedCount += 1;
    if (op.isMixedSource) mixedOrderCount += 1;
    if (op.source !== 'supplier') continue;
    if (op.returnDisposition !== 'returned_to_supplier') {
      totalBill += op.totalCost;
    }
    totalPaid += op.paidAmount;
    if (op.dueAmount > 0 && op.returnDisposition !== 'returned_to_supplier') {
      totalDue += op.dueAmount;
      dueOrderCount += 1;
    }
  }
  return {
    totalBill: roundMoney(totalBill, 0),
    totalPaid: roundMoney(totalPaid, 0),
    totalDue: roundMoney(totalDue, 0),
    recordedCount: list.length,
    dueOrderCount,
    mixedOrderCount,
    restockedCount,
    damagedCount,
  };
}

export type InventoryDateRange = 'today' | 'yesterday' | '7d' | '30d' | 'all';

export function isDateInRange(dateStr: string, range: InventoryDateRange): boolean {
  if (range === 'all') return true;
  const today = getDhakaDateStr();
  if (range === 'today') return dateStr === today;
  if (range === 'yesterday') return dateStr === getDhakaDateOffsetStr(1);
  if (range === '7d') return dateStr >= getDhakaDateOffsetStr(6) && dateStr <= today;
  if (range === '30d') return dateStr >= getDhakaDateOffsetStr(29) && dateStr <= today;
  return true;
}

export interface ProductInventorySummary {
  product: Product;
  state: InventoryItemState;
  isLowStock: boolean;
  isOutOfStock: boolean;
  purchasedQty: number;
  purchasedCost: number;
  soldQty: number;
  soldRevenue: number;
  cancelQty: number;
  returnGoodQty: number;
  returnDamagedQty: number;
  stockValue: number;
  estimatedProfit: number;
}

export function computeInventorySummary(
  config: InventoryConfig,
  products: Product[],
  range: InventoryDateRange
): {
  rows: ProductInventorySummary[];
  totals: {
    totalStockValue: number;
    totalSoldRevenue: number;
    totalPurchasedCost: number;
    totalEstimatedProfit: number;
    lowStockCount: number;
    outOfStockCount: number;
    totalSupplierDue: number;
    totalSupplierPaid: number;
  };
} {
  const stateMap = new Map<string, InventoryItemState>();
  for (const s of config.itemStates) {
    stateMap.set(s.productId, s);
  }

  const rangeMoves = config.movements.filter((m) => isDateInRange(m.date, range));

  let totalStockValue = 0;
  let totalSoldRevenue = 0;
  let totalPurchasedCost = 0;
  let totalEstimatedProfit = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  const rows: ProductInventorySummary[] = products.map((product) => {
    const state: InventoryItemState = stateMap.get(product.id) || {
      productId: product.id,
      currentStock: Math.max(0, roundQty(product.stock || 0, 0)),
      unit: inferProductUnit(product),
      lowStockThreshold: 0,
      avgCostPrice: 0,
      stockMode: 'own',
      markedOutOfStock: false,
    };

    let purchasedQty = 0;
    let purchasedCost = 0;
    let soldQty = 0;
    let soldRevenue = 0;
    let cancelQty = 0;
    let returnGoodQty = 0;
    let returnDamagedQty = 0;

    for (const m of rangeMoves) {
      if (m.productId !== product.id) continue;
      if (m.type === 'purchase') {
        purchasedQty += m.qtyAbs;
        purchasedCost += m.totalValue || 0;
      } else if (m.type === 'order_sale') {
        soldQty += m.qtyAbs;
        soldRevenue += m.totalValue || 0;
      } else if (m.type === 'order_cancel') {
        cancelQty += m.qtyAbs;
      } else if (m.type === 'return_good') {
        returnGoodQty += m.qtyAbs;
      } else if (m.type === 'return_damaged') {
        returnDamagedQty += m.qtyAbs;
      }
    }

    // Net sold qty removes cancelled orders in same range
    const netSoldQty = Math.max(0, roundQty(soldQty - cancelQty, 0));
    const avgCost = state.avgCostPrice > 0 ? state.avgCostPrice : 0;
    const stockValue = roundMoney(state.currentStock * avgCost, 0);
    const estCostOfSold = avgCost > 0 ? roundMoney(netSoldQty * avgCost, 0) : 0;
    const estimatedProfit = avgCost > 0 && soldRevenue > 0 ? roundMoney(soldRevenue - estCostOfSold, 0) : 0;

    const isSupplierMode = state.stockMode === 'supplier';
    const isOutOfStock = isSupplierMode
      ? Boolean(state.markedOutOfStock)
      : Boolean(state.markedOutOfStock) || state.currentStock <= 0;
    const isLowStock =
      !isSupplierMode &&
      !isOutOfStock &&
      state.lowStockThreshold > 0 &&
      state.currentStock <= state.lowStockThreshold;

    if (isOutOfStock) outOfStockCount += 1;
    else if (isLowStock) lowStockCount += 1;

    totalStockValue += stockValue;
    totalSoldRevenue += soldRevenue;
    totalPurchasedCost += purchasedCost;
    totalEstimatedProfit += estimatedProfit;

    return {
      product,
      state,
      isLowStock,
      isOutOfStock,
      purchasedQty: roundQty(purchasedQty, 0),
      purchasedCost: roundMoney(purchasedCost, 0),
      soldQty: roundQty(soldQty, 0),
      soldRevenue: roundMoney(soldRevenue, 0),
      cancelQty: roundQty(cancelQty, 0),
      returnGoodQty: roundQty(returnGoodQty, 0),
      returnDamagedQty: roundQty(returnDamagedQty, 0),
      stockValue,
      estimatedProfit,
    };
  });

  const ledgers = computeSupplierLedgers(config);
  const totalSupplierDue = roundMoney(ledgers.reduce((s, r) => s + r.totalDue, 0), 0);
  const totalSupplierPaid = roundMoney(ledgers.reduce((s, r) => s + r.totalPaid, 0), 0);

  return {
    rows,
    totals: {
      totalStockValue: roundMoney(totalStockValue, 0),
      totalSoldRevenue: roundMoney(totalSoldRevenue, 0),
      totalPurchasedCost: roundMoney(totalPurchasedCost, 0),
      totalEstimatedProfit: roundMoney(totalEstimatedProfit, 0),
      lowStockCount,
      outOfStockCount,
      totalSupplierDue,
      totalSupplierPaid,
    },
  };
}

export interface SupplierInvoiceProductRow {
  key: string;
  productId: string;
  productName: string;
  unit: InventoryUnit;
  bulkQty: number;
  orderQty: number;
  totalQty: number;
  avgRate: number;
  totalAmount: number;
  entryCount: number;
}

export type SupplierInvoiceLineKind = 'bulk_purchase' | 'order_sourcing' | 'payment';

export interface SupplierInvoiceLine {
  id: string;
  date: string;
  createdAt: string;
  kind: SupplierInvoiceLineKind;
  refLabel: string;
  description: string;
  billAmount: number;
  paidAmount: number;
  paymentMethod?: 'cash' | 'bkash' | 'nagad' | 'bank';
  returnDisposition?: OrderReturnDisposition;
  excludedFromBill?: boolean;
  note?: string;
}

export interface SupplierInvoiceData {
  supplier: InventorySupplier;
  periodLabel: string;
  fromDate: string;
  toDate: string;
  generatedDate: string;
  productRows: SupplierInvoiceProductRow[];
  lines: SupplierInvoiceLine[];
  bulkPurchaseCount: number;
  orderSourcingCount: number;
  paymentCount: number;
  bulkTotal: number;
  orderSourcingTotal: number;
  totalBill: number;
  purchasePaid: number;
  orderSourcingPaid: number;
  extraPaid: number;
  totalPaid: number;
  periodDue: number;
  allTimeTotalBill: number;
  allTimeTotalPaid: number;
  allTimeDue: number;
  returnedToSupplierCount: number;
  returnedToSupplierAmount: number;
}

const INVOICE_PAYMENT_METHOD_BN: Record<string, string> = {
  cash: 'নগদ',
  bkash: 'বিকাশ',
  nagad: 'নগদ (অ্যাপ)',
  bank: 'ব্যাংক',
};

export function buildSupplierInvoice(
  config: InventoryConfig,
  supplier: InventorySupplier,
  filter: DateFilterState
): SupplierInvoiceData {
  const { from, to, label } = resolveDateFilterRange(filter);

  const sPurchases = config.purchases.filter(
    (p) => p.supplierId === supplier.id && isDateInFilter(p.date, filter)
  );
  const sOrderPurchases = (config.orderPurchases || []).filter(
    (op) =>
      op.source === 'supplier' &&
      op.supplierId === supplier.id &&
      isDateInFilter(op.orderDate, filter)
  );
  const sPayments = config.payments.filter(
    (pay) => pay.supplierId === supplier.id && isDateInFilter(pay.date, filter)
  );

  // Aggregate product-wise quantities and costs across bulk purchases and active order sourcing
  const productMap = new Map<string, SupplierInvoiceProductRow>();

  const addProductEntry = (entry: {
    productId: string;
    productName: string;
    unit: InventoryUnit;
    qty: number;
    amount: number;
    isOrder: boolean;
  }) => {
    if (entry.qty <= 0 && entry.amount <= 0) return;
    const baseKey = (entry.productId || entry.productName || 'item').trim().toLowerCase();
    const key = `${baseKey}::${entry.unit}`;
    const existing = productMap.get(key);
    if (existing) {
      if (entry.isOrder) existing.orderQty = roundQty(existing.orderQty + entry.qty, 0);
      else existing.bulkQty = roundQty(existing.bulkQty + entry.qty, 0);
      existing.totalQty = roundQty(existing.totalQty + entry.qty, 0);
      existing.totalAmount = roundMoney(existing.totalAmount + entry.amount, 0);
      existing.avgRate =
        existing.totalQty > 0 ? roundMoney(existing.totalAmount / existing.totalQty, 0) : 0;
      existing.entryCount += 1;
    } else {
      const totalQty = roundQty(entry.qty, 0);
      const totalAmount = roundMoney(entry.amount, 0);
      productMap.set(key, {
        key,
        productId: entry.productId,
        productName: entry.productName || 'পণ্য',
        unit: entry.unit,
        bulkQty: entry.isOrder ? 0 : totalQty,
        orderQty: entry.isOrder ? totalQty : 0,
        totalQty,
        avgRate: totalQty > 0 ? roundMoney(totalAmount / totalQty, 0) : 0,
        totalAmount,
        entryCount: 1,
      });
    }
  };

  let bulkTotal = 0;
  let purchasePaid = 0;
  let orderSourcingTotal = 0;
  let orderSourcingPaid = 0;
  let extraPaid = 0;
  let returnedToSupplierCount = 0;
  let returnedToSupplierAmount = 0;

  const lines: SupplierInvoiceLine[] = [];

  for (const p of sPurchases) {
    bulkTotal += p.totalCost;
    purchasePaid += p.paidAmount;
    addProductEntry({
      productId: p.productId,
      productName: p.productName,
      unit: p.unit,
      qty: p.quantity,
      amount: p.totalCost,
      isOrder: false,
    });
    lines.push({
      id: `bulk-${p.id}`,
      date: p.date,
      createdAt: p.createdAt || p.date,
      kind: 'bulk_purchase',
      refLabel: 'বাল্ক কেনা',
      description: `${p.productName} — ${formatNumberBn(p.quantity)} ${inventoryUnitLabelBn(p.unit)} @ ৳${formatNumberBn(Math.round(p.unitCost))}`,
      billAmount: roundMoney(p.totalCost, 0),
      paidAmount: roundMoney(p.paidAmount, 0),
      note: p.note || undefined,
    });
  }

  for (const op of sOrderPurchases) {
    const isReturned = op.returnDisposition === 'returned_to_supplier';
    // Strictly include ONLY supplier-sourced items on supplier statements & invoices
    const supplierItems = op.items.filter(
      (it) => getOrderPurchaseItemSource(it, op.source) === 'supplier'
    );
    if (supplierItems.length === 0) continue;

    orderSourcingPaid += op.paidAmount;
    if (isReturned) {
      returnedToSupplierCount += 1;
      returnedToSupplierAmount += op.totalCost;
    } else {
      orderSourcingTotal += op.totalCost;
      for (const it of supplierItems) {
        addProductEntry({
          productId: it.productId,
          productName: it.productName,
          unit: it.unit,
          qty: it.quantity,
          amount: it.lineCost,
          isOrder: true,
        });
      }
    }

    const itemSummary = supplierItems
      .map(
        (it) =>
          `${it.productName} ${formatNumberBn(it.quantity)} ${inventoryUnitLabelBn(it.unit)}`
      )
      .join(', ');

    lines.push({
      id: `op-${op.id}`,
      date: op.orderDate,
      createdAt: op.createdAt || op.orderDate,
      kind: 'order_sourcing',
      refLabel: op.orderCode ? `অর্ডার #${op.orderCode}` : 'অর্ডার সোর্সিং',
      description: itemSummary || op.customerName || 'অর্ডার পণ্য',
      billAmount: isReturned ? 0 : roundMoney(op.totalCost, 0),
      paidAmount: roundMoney(op.paidAmount, 0),
      paymentMethod: op.paymentMethod,
      returnDisposition: op.returnDisposition,
      excludedFromBill: isReturned,
      note: isReturned
        ? `সাপ্লায়ারকে ফেরত (বিল থেকে বাদ: ৳${formatNumberBn(Math.round(op.totalCost))})${op.note ? ` • ${op.note}` : ''}`
        : op.note || undefined,
    });
  }

  for (const pay of sPayments) {
    extraPaid += pay.amount;
    lines.push({
      id: `pay-${pay.id}`,
      date: pay.date,
      createdAt: pay.createdAt || pay.date,
      kind: 'payment',
      refLabel: 'বাকি পরিশোধ',
      description: `${INVOICE_PAYMENT_METHOD_BN[pay.method] || pay.method}${pay.note ? ` — ${pay.note}` : ''}`,
      billAmount: 0,
      paidAmount: roundMoney(pay.amount, 0),
      paymentMethod: pay.method,
      note: pay.note || undefined,
    });
  }

  lines.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.createdAt.localeCompare(a.createdAt);
  });

  const productRows = Array.from(productMap.values()).sort(
    (a, b) => b.totalAmount - a.totalAmount || a.productName.localeCompare(b.productName)
  );

  bulkTotal = roundMoney(bulkTotal, 0);
  orderSourcingTotal = roundMoney(orderSourcingTotal, 0);
  const totalBill = roundMoney(bulkTotal + orderSourcingTotal, 0);
  purchasePaid = roundMoney(purchasePaid, 0);
  orderSourcingPaid = roundMoney(orderSourcingPaid, 0);
  extraPaid = roundMoney(extraPaid, 0);
  const totalPaid = roundMoney(purchasePaid + orderSourcingPaid + extraPaid, 0);
  const periodDue = Math.max(0, roundMoney(totalBill - totalPaid, 0));

  const allLedger = computeSupplierLedgers(config).find((r) => r.supplier.id === supplier.id);

  return {
    supplier,
    periodLabel: label,
    fromDate: from,
    toDate: to,
    generatedDate: getDhakaDateStr(),
    productRows,
    lines,
    bulkPurchaseCount: sPurchases.length,
    orderSourcingCount: sOrderPurchases.length,
    paymentCount: sPayments.length,
    bulkTotal,
    orderSourcingTotal,
    totalBill,
    purchasePaid,
    orderSourcingPaid,
    extraPaid,
    totalPaid,
    periodDue,
    allTimeTotalBill: allLedger ? allLedger.totalPurchased : totalBill,
    allTimeTotalPaid: allLedger ? allLedger.totalPaid : totalPaid,
    allTimeDue: allLedger ? allLedger.totalDue : periodDue,
    returnedToSupplierCount,
    returnedToSupplierAmount: roundMoney(returnedToSupplierAmount, 0),
  };
}

export function formatSupplierInvoiceText(
  invoice: SupplierInvoiceData,
  shopName?: string,
  shopPhone?: string
): string {
  const money = (n: number) => `৳${formatNumberBn(Math.round(n))}`;
  const out: string[] = [];

  out.push(`*${shopName?.trim() || 'আমাদের দোকান'} — সাপ্লায়ার হিসাব বিবরণী*`);
  if (shopPhone?.trim()) out.push(`যোগাযোগ: ${shopPhone.trim()}`);
  out.push(`সাপ্লায়ার: *${invoice.supplier.name}*`);
  if (invoice.supplier.phone) out.push(`ফোন: ${invoice.supplier.phone}`);
  if (invoice.supplier.address) out.push(`ঠিকানা: ${invoice.supplier.address}`);
  out.push(`সময়কাল: ${invoice.periodLabel}`);
  out.push(`তারিখ: ${invoice.generatedDate}`);
  out.push('────────────────');

  if (invoice.productRows.length > 0) {
    out.push('*পণ্যভিত্তিক হিসাব:*');
    for (const row of invoice.productRows) {
      out.push(
        `• ${row.productName}: ${formatNumberBn(row.totalQty)} ${inventoryUnitLabelBn(row.unit)} (গড় ${money(row.avgRate)}) = ${money(row.totalAmount)}`
      );
    }
    out.push('────────────────');
  } else {
    out.push('এই সময়ে কোনো পণ্য কেনার এন্ট্রি নেই।');
    out.push('────────────────');
  }

  out.push(`মোট বিল: ${money(invoice.totalBill)}`);
  out.push(`মোট পেইড: ${money(invoice.totalPaid)}`);
  out.push(`*বাকি পাবে (এই সময়কাল): ${money(invoice.periodDue)}*`);

  if (invoice.allTimeDue !== invoice.periodDue) {
    out.push(`সর্বমোট বকেয়া (সব মিলিয়ে): ${money(invoice.allTimeDue)}`);
  }
  if (invoice.returnedToSupplierCount > 0) {
    out.push(
      `(ফেরত দেওয়া ${formatNumberBn(invoice.returnedToSupplierCount)} টি অর্ডার / ${money(invoice.returnedToSupplierAmount)} বিল থেকে বাদ দেওয়া হয়েছে)`
    );
  }

  if (invoice.lines.length > 0) {
    out.push('────────────────');
    out.push('*বিস্তারিত লেনদেন:*');
    const maxLines = 25;
    for (const line of invoice.lines.slice(0, maxLines)) {
      const parts: string[] = [`${line.date} • ${line.refLabel}`];
      if (line.description) parts.push(line.description);
      const amtParts: string[] = [];
      if (line.billAmount > 0) amtParts.push(`বিল ${money(line.billAmount)}`);
      if (line.paidAmount > 0) amtParts.push(`পেইড ${money(line.paidAmount)}`);
      if (line.excludedFromBill) amtParts.push('ফেরত (বাদ)');
      out.push(`- ${parts.join(' | ')}${amtParts.length ? ` → ${amtParts.join(', ')}` : ''}`);
    }
    if (invoice.lines.length > maxLines) {
      out.push(`...আরো ${formatNumberBn(invoice.lines.length - maxLines)} টি এন্ট্রি`);
    }
  }

  return out.join('\n');
}
