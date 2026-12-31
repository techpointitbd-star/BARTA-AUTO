import type { Order, OrderPaymentMethod, OrderPaymentType } from '../types';

export const PAYMENT_TYPE_LABELS_BN: Record<OrderPaymentType, string> = {
  cod: 'ক্যাশ অন ডেলিভারি',
  delivery_prepaid: 'ডেলিভারি চার্জ অগ্রিম',
  product_prepaid: 'পণ্যের দাম অগ্রিম',
  full_prepaid: 'ফুল প্রিপেইড (COD ৳0)',
  partial: 'আংশিক অগ্রিম',
};

export const PAYMENT_TYPE_SHORT_BN: Record<OrderPaymentType, string> = {
  cod: 'COD (বাকি)',
  delivery_prepaid: 'ডেলিভারি অগ্রিম',
  product_prepaid: 'পণ্য অগ্রিম',
  full_prepaid: 'ফুল প্রিপেইড',
  partial: 'আংশিক',
};

export const PAYMENT_METHOD_LABELS_BN: Record<OrderPaymentMethod, string> = {
  cod: 'COD',
  bkash: 'bKash',
  nagad: 'Nagad',
  rocket: 'Rocket',
  bank: 'Bank',
  cash: 'Cash',
};

export const VALID_PAYMENT_TYPES: readonly OrderPaymentType[] = [
  'cod',
  'delivery_prepaid',
  'product_prepaid',
  'full_prepaid',
  'partial',
] as const;

export const VALID_PAYMENT_METHODS: readonly OrderPaymentMethod[] = [
  'cod',
  'bkash',
  'nagad',
  'rocket',
  'bank',
  'cash',
] as const;

export function sanitizePaymentType(val: unknown): OrderPaymentType | undefined {
  if (typeof val === 'string' && VALID_PAYMENT_TYPES.includes(val as OrderPaymentType)) {
    return val as OrderPaymentType;
  }
  return undefined;
}

export function sanitizePaymentMethod(val: unknown): OrderPaymentMethod | undefined {
  if (typeof val === 'string' && VALID_PAYMENT_METHODS.includes(val as OrderPaymentMethod)) {
    return val as OrderPaymentMethod;
  }
  return undefined;
}

export function inferPaymentType(params: {
  totalAmount: number;
  advanceAmount: number;
  deliveryCharge: number;
  explicitType?: OrderPaymentType;
}): OrderPaymentType {
  const total = Math.max(0, Math.round(Number(params.totalAmount) || 0));
  const adv = Math.min(total, Math.max(0, Math.round(Number(params.advanceAmount) || 0)));
  const del = Math.max(0, Math.round(Number(params.deliveryCharge) || 0));

  if (adv <= 0) return 'cod';
  if (total > 0 && adv >= total) return 'full_prepaid';
  if (del > 0 && Math.abs(adv - del) <= 1) return 'delivery_prepaid';
  const productNet = Math.max(0, total - del);
  if (del > 0 && productNet > 0 && Math.abs(adv - productNet) <= 1) return 'product_prepaid';
  if (params.explicitType === 'partial' || params.explicitType === 'delivery_prepaid' || params.explicitType === 'product_prepaid') {
    return params.explicitType;
  }
  return 'partial';
}

export function computePresetAdvanceAmount(
  type: OrderPaymentType,
  amounts: {
    totalAmount: number;
    deliveryCharge: number;
    currentAdvance?: number;
  }
): number {
  const total = Math.max(0, Math.round(Number(amounts.totalAmount) || 0));
  const del = Math.min(total, Math.max(0, Math.round(Number(amounts.deliveryCharge) || 0)));
  if (type === 'cod') return 0;
  if (type === 'delivery_prepaid') return del;
  if (type === 'product_prepaid') return Math.max(0, total - del);
  if (type === 'full_prepaid') return total;
  // partial: preserve existing positive partial amount if below total
  const cur = Math.max(0, Math.round(Number(amounts.currentAdvance) || 0));
  return cur > 0 && cur < total ? cur : Math.min(total, del);
}

export function resolveOrderPaymentBreakdown(params: {
  totalAmount: number;
  deliveryCharge: number;
  advanceAmount?: number;
  paymentType?: OrderPaymentType;
  paymentMethod?: OrderPaymentMethod;
  codAmount?: number;
}): {
  totalAmount: number;
  advanceAmount: number;
  codAmount: number;
  paymentType: OrderPaymentType;
  paymentMethod: OrderPaymentMethod;
  isFullPrepaid: boolean;
} {
  const total = Math.max(0, Math.round(Number(params.totalAmount) || 0));
  const del = Math.max(0, Math.round(Number(params.deliveryCharge) || 0));

  let advance = 0;
  if (
    typeof params.advanceAmount === 'number' &&
    Number.isFinite(params.advanceAmount) &&
    params.advanceAmount >= 0
  ) {
    advance = Math.min(total, Math.round(params.advanceAmount));
  } else if (params.paymentType === 'full_prepaid') {
    advance = total;
  } else if (params.paymentType === 'delivery_prepaid') {
    advance = Math.min(total, del);
  } else if (params.paymentType === 'product_prepaid') {
    advance = Math.max(0, total - del);
  } else if (
    typeof params.codAmount === 'number' &&
    Number.isFinite(params.codAmount) &&
    params.codAmount >= 0 &&
    params.codAmount < total
  ) {
    advance = Math.max(0, total - Math.round(params.codAmount));
  }

  const codAmount = Math.max(0, total - advance);
  const paymentType = inferPaymentType({
    totalAmount: total,
    advanceAmount: advance,
    deliveryCharge: del,
    explicitType: params.paymentType,
  });
  const paymentMethod: OrderPaymentMethod =
    advance > 0
      ? params.paymentMethod && params.paymentMethod !== 'cod'
        ? params.paymentMethod
        : 'bkash'
      : 'cod';

  return {
    totalAmount: total,
    advanceAmount: advance,
    codAmount,
    paymentType,
    paymentMethod,
    isFullPrepaid: total > 0 && codAmount === 0,
  };
}

/**
 * Exact amount to send to Steadfast (`cod_amount`), Pathao (`amount_to_collect`),
 * and RedX (`cash_collection_amount`). Keeps `order.totalAmount` intact as true revenue!
 */
export function getOrderCourierCodAmount(order: Pick<Order, 'totalAmount' | 'deliveryCharge' | 'advanceAmount' | 'paymentType' | 'codAmount'>): number {
  const breakdown = resolveOrderPaymentBreakdown({
    totalAmount: order.totalAmount,
    deliveryCharge: order.deliveryCharge,
    advanceAmount: order.advanceAmount,
    paymentType: order.paymentType,
    codAmount: order.codAmount,
  });
  return breakdown.codAmount;
}

export function formatDueBreakdownText(params: {
  total: number;
  delivery: number;
  advance: number;
}): {
  productTotal: number;
  productRemaining: number;
  deliveryRemaining: number;
  remaining: number;
  isFullPaid: boolean;
  label: string;
} {
  const total = Math.max(0, Math.round(Number(params.total) || 0));
  const delivery = Math.min(total, Math.max(0, Math.round(Number(params.delivery) || 0)));
  const advance = Math.min(total, Math.max(0, Math.round(Number(params.advance) || 0)));
  const remaining = Math.max(0, total - advance);
  const productTotal = Math.max(0, total - delivery);
  const isFullPaid = total > 0 && remaining === 0;

  let productRemaining = 0;
  let deliveryRemaining = 0;
  if (isFullPaid) {
    productRemaining = 0;
    deliveryRemaining = 0;
  } else if (delivery > 0 && advance > 0 && Math.abs(advance - delivery) <= 1) {
    productRemaining = productTotal;
    deliveryRemaining = 0;
  } else {
    productRemaining = Math.max(0, productTotal - advance);
    deliveryRemaining = Math.max(0, remaining - productRemaining);
  }

  let label = `বাকি ৳${remaining}`;
  if (isFullPaid) {
    label = 'ফুল পেমেন্ট · বাকি ৳0';
  } else if (advance > 0 && delivery > 0) {
    if (productRemaining > 0 && deliveryRemaining > 0) {
      label = `পণ্য বাকি ৳${productRemaining} + ডেলিভারি ৳${deliveryRemaining} = ৳${remaining}`;
    } else if (productRemaining === 0 && deliveryRemaining > 0) {
      label = `ডেলিভারি বাকি ৳${deliveryRemaining}`;
    } else if (productRemaining > 0 && deliveryRemaining === 0) {
      label = `পণ্য বাকি ৳${productRemaining} (ডেলিভারি পেইড)`;
    }
  }

  return {
    productTotal,
    productRemaining,
    deliveryRemaining,
    remaining,
    isFullPaid,
    label,
  };
}

