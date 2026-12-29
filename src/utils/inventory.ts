import type {
  InventoryConfig,
  InventoryItemState,
  InventoryMovement,
  InventoryMovementType,
  InventoryPurchase,
  InventoryReturnRecord,
  InventorySupplier,
  InventoryUnit,
  Order,
  Product,
  PurchasePaymentStatus,
  SupplierPayment,
} from '../types';
import { getEffectiveOrderItems } from './contact';
import { parseProductMoqSpec } from './productPricing';

export const DEFAULT_INVENTORY_CONFIG: InventoryConfig = {
  suppliers: [],
  itemStates: [],
  purchases: [],
  payments: [],
  movements: [],
  returns: [],
  deductedOrderIds: [],
};

export const MAX_INVENTORY_SUPPLIERS = 100;
export const MAX_INVENTORY_ITEM_STATES = 200;
export const MAX_INVENTORY_PURCHASES = 300;
export const MAX_INVENTORY_PAYMENTS = 300;
export const MAX_INVENTORY_MOVEMENTS = 400;
export const MAX_INVENTORY_RETURNS = 200;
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

    if (prod) {
      const state = getOrCreateItemState(config, prod);
      state.currentStock = Math.max(0, roundQty(state.currentStock - qty, 0));
      state.updatedAt = nowIso;
    }

    config.movements.unshift({
      id: makeMoveId('sale'),
      createdAt: nowIso,
      date: dateStr,
      type: 'order_sale',
      productId: pid,
      productName: prod ? prod.name : item.productName,
      qtyDelta: -qty,
      qtyAbs: qty,
      unit,
      unitPrice: roundMoney(item.unitPrice, 0),
      totalValue: roundMoney(qty * (item.unitPrice || 0), 0),
      orderId: order.id,
      orderCode: order.orderCode,
      note: `অর্ডার ${order.orderCode} (${order.customerName || 'কাস্টমার'})`,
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

    if (prod) {
      const state = getOrCreateItemState(config, prod);
      state.currentStock = Math.max(0, roundQty(state.currentStock + qty, 0));
      state.updatedAt = nowIso;
    }

    config.movements.unshift({
      id: makeMoveId('cancel'),
      createdAt: nowIso,
      date: dateStr,
      type: 'order_cancel',
      productId: pid,
      productName: prod ? prod.name : item.productName,
      qtyDelta: qty,
      qtyAbs: qty,
      unit,
      unitPrice: roundMoney(item.unitPrice, 0),
      totalValue: roundMoney(qty * (item.unitPrice || 0), 0),
      orderId: order.id,
      orderCode: order.orderCode,
      note: `অর্ডার ক্যানসেল ফেরত (${order.orderCode})`,
    });
  }

  config.deductedOrderIds = config.deductedOrderIds.filter((id) => id !== order.id);
  config.movements = config.movements.slice(0, MAX_INVENTORY_MOVEMENTS);
  config.updatedAt = nowIso;
  return { config, changed: true };
}

export interface SupplierLedgerRow {
  supplier: InventorySupplier;
  totalPurchased: number;
  purchasePaid: number;
  extraPayments: number;
  totalPaid: number;
  totalDue: number;
  purchaseCount: number;
}

export function computeSupplierLedgers(config: InventoryConfig): SupplierLedgerRow[] {
  return config.suppliers.map((supplier) => {
    const sPurchases = config.purchases.filter((p) => p.supplierId === supplier.id);
    const sPayments = config.payments.filter((p) => p.supplierId === supplier.id);
    const totalPurchased = roundMoney(
      sPurchases.reduce((sum, p) => sum + p.totalCost, 0),
      0
    );
    const purchasePaid = roundMoney(
      sPurchases.reduce((sum, p) => sum + p.paidAmount, 0),
      0
    );
    const extraPayments = roundMoney(
      sPayments.reduce((sum, p) => sum + p.amount, 0),
      0
    );
    const totalPaid = roundMoney(purchasePaid + extraPayments, 0);
    const totalDue = Math.max(0, roundMoney(totalPurchased - totalPaid, 0));
    return {
      supplier,
      totalPurchased,
      purchasePaid,
      extraPayments,
      totalPaid,
      totalDue,
      purchaseCount: sPurchases.length,
    };
  });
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

    const isOutOfStock = state.currentStock <= 0;
    const isLowStock =
      !isOutOfStock && state.lowStockThreshold > 0 && state.currentStock <= state.lowStockThreshold;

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
