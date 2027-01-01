import { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  ShoppingBag,
  RefreshCw,
  X,
  Truck,
  Users,
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Phone,
  MessageCircle,
  RotateCcw,
  AlertTriangle,
  Copy,
  FileText,
  Loader2,
  Sparkles,
  Clock,
  Search,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  MapPin,
} from 'lucide-react';
import type {
  CustomerProfile,
  Order,
  OrderItem,
  OrderPaymentMethod,
  OrderPaymentType,
  OrderStatus,
  Product,
  StoreSettings,
} from '../types';
import {
  PAYMENT_METHOD_LABELS_BN,
  computePresetAdvanceAmount,
  formatDueBreakdownText,
  inferPaymentType,
  resolveOrderPaymentBreakdown,
} from '../utils/payment';
import {
  buildCourierWhatsAppDispatchText,
  buildCourierWhatsAppDispatchUrl,
  buildOrderInvoiceText,
  buildTelUrl,
  buildWhatsAppOrderUrl,
  formatOrderDateTimeBn,
  formatOrderItemQty,
  getDisplayParcelId,
  getEffectiveOrderItems,
  getOrderUnitLabelBn,
  normalizeBdPhone,
  normalizeBdPhoneLocal,
  resolveOrderItemUnit,
  summarizeOrderWeight,
} from '../utils/contact';
import { apiFetch } from '../utils/api';
import {
  DEFAULT_DATE_FILTER,
  isDateInFilter,
  type DateFilterState,
} from '../utils/dateFilter';
import { DateFilterBar } from './DateFilterBar';
import {
  DEFAULT_POINT_GENERAL_RATE,
  DEFAULT_POINT_MURI_RATE,
  calculatePointWholesaleDelivery,
  computeDeliveryCharge,
} from '../utils/delivery';
import { parseProductMoqSpec, parseVariantQtyUnit } from '../utils/productPricing';

const POINT_MURI_RATE_KEY = 'barta_point_muri_rate';
const POINT_GENERAL_RATE_KEY = 'barta_point_general_rate';
const QUICK_DELIVERY_PRESETS = [0, 100, 150, 200];

function readSavedDeliveryRate(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null || raw.trim() === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 && n <= 500 ? Math.round(n * 100) / 100 : fallback;
  } catch {
    return fallback;
  }
}

function saveDeliveryRate(key: string, value: number): void {
  try {
    window.localStorage.setItem(key, String(Math.max(0, Math.min(500, Math.round(value * 100) / 100))));
  } catch {
    // ignore storage errors
  }
}

interface OrdersViewProps {
  orders: Order[];
  products: Product[];
  customers?: CustomerProfile[];
  settings?: StoreSettings;
  onOrdersChange: (next: Order[]) => void;
  onDeleteOrder?: (id: string) => void;
}

const STATUS_META: Record<OrderStatus, { label: string; badgeClass: string }> = {
  pending: { label: 'নতুন / পেন্ডিং', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  confirmed: { label: 'কনফার্মড', badgeClass: 'bg-teal-50 text-teal-800 border-teal-200' },
  shipped: { label: 'কুরিয়ারে / পথে', badgeClass: 'bg-blue-50 text-blue-800 border-blue-200' },
  delivered: { label: 'ডেলিভার্ড', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  cancelled: { label: 'বাতিল', badgeClass: 'bg-red-50 text-red-800 border-red-200' },
};

type OrderFilterKey = 'all' | OrderStatus | 'hold';

const FILTER_OPTIONS: { key: OrderFilterKey; label: string }[] = [
  { key: 'all', label: 'সব' },
  { key: 'pending', label: 'পেন্ডিং' },
  { key: 'confirmed', label: 'কনফার্মড' },
  { key: 'shipped', label: 'কুরিয়ারে' },
  { key: 'hold', label: 'হোল্ড / সমস্যা' },
  { key: 'delivered', label: 'ডেলিভার্ড' },
  { key: 'cancelled', label: 'বাতিল' },
];

function isOrderOnHold(order: Order): boolean {
  if (order.status === 'delivered' || order.status === 'cancelled') return false;
  if (order.courierHold) return true;
  if (order.courierHoldReason && order.courierHoldReason.trim().length > 0) return true;
  return /\b(hold|on[_\s-]?hold|delivery[_\s-]?hold|delivery[_\s-]?failed|pickup[_\s-]?failed)\b|হোল্ড|ব্যর্থ/i.test(
    String(order.courierStatus || '')
  );
}

const LABEL_BADGE_CLASS: Record<string, string> = {
  'নতুন কাস্টমার': 'bg-sky-50 text-sky-800 border-sky-200',
  'রিপিট কাস্টমার': 'bg-teal-50 text-teal-800 border-teal-200',
  VIP: 'bg-amber-50 text-amber-900 border-amber-300',
  'হোলসেল': 'bg-purple-50 text-purple-800 border-purple-200',
  'ফলোআপ': 'bg-rose-50 text-rose-800 border-rose-200',
};

interface OrderEditDraft {
  customerName: string;
  phone: string;
  address: string;
  deliveryArea: 'inside_dhaka' | 'outside_dhaka';
  deliveryMode: 'home' | 'point' | 'custom';
  courierDeliveryType: 'home' | 'point';
  deliveryChargeOverride: string;
  status: OrderStatus;
  customerProblem: string;
  notes: string;
  discount: number;
  paymentType: OrderPaymentType;
  paymentMethod: OrderPaymentMethod;
  advanceAmount: number;
  items: OrderItem[];
  selectedProductToAdd: string;
}

interface CourierBreakdownItem {
  key: string;
  name: string;
  totalParcels: number;
  delivered: number;
  cancelled: number;
  successRate: number | null;
  cancelRate: number | null;
}

interface CustomerCourierCheck {
  phone: string;
  checkedAt: string;
  riskLevel: 'new' | 'safe' | 'caution' | 'high_risk';
  advice?: string;
  combined: {
    totalParcels?: number;
    totalDelivered: number;
    totalCancelled: number;
    totalDecided: number;
    successRate: number | null;
    cancelRate: number | null;
  };
  allCouriers?: {
    totalParcels: number;
    delivered: number;
    cancelled: number;
    successRate: number | null;
    cancelRate: number | null;
    couriersCount: number;
  };
  couriers?: CourierBreakdownItem[];
  shopHistory: {
    totalOrders: number;
    delivered: number;
    inTransit: number;
    cancelled: number;
    pending: number;
    totalSpent: number;
    successRate: number | null;
    cancelRate: number | null;
    lastOrderCode: string | null;
    lastOrderDate: string | null;
  };
  steadfast: {
    configured: boolean;
    available: boolean;
    phone: string;
    totalParcels: number;
    delivered: number;
    cancelled: number;
    successRate: number | null;
    cancelRate: number | null;
    returnRatio?: number | null;
    mode?: 'counts' | 'score';
    volumeBand?: string;
    volumeRange?: string;
    fraudCategories?: string[];
    rateLimited?: boolean;
    retryAfterSec?: number;
    message?: string;
  };
  sources?: {
    multiCourierConfigured: boolean;
    multiCourierAvailable: boolean;
    multiCourierMessage?: string;
    steadfastConfigured: boolean;
    steadfastAvailable: boolean;
    steadfastMessage?: string;
  };
}

const RISK_CACHE_STORAGE_KEY = 'fb_courier_risk_cache_v1';
const RISK_CACHE_TTL_MS = 3 * 60 * 60 * 1000;

function isTransientSteadfastError(data: CustomerCourierCheck): boolean {
  if (!data?.steadfast?.configured || data.steadfast.available) return false;
  if (data.steadfast.rateLimited) return true;
  return /429|লিমিট|সাড়া দেয়নি|timeout|abort/i.test(String(data.steadfast.message || ''));
}

function loadRiskCacheFromStorage(): Record<string, CustomerCourierCheck> {
  try {
    const raw = localStorage.getItem(RISK_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, { expiresAt: number; data: CustomerCourierCheck }>;
    const now = Date.now();
    const out: Record<string, CustomerCourierCheck> = {};
    for (const [k, v] of Object.entries(parsed || {})) {
      if (v && v.expiresAt > now && v.data && !isTransientSteadfastError(v.data)) {
        out[k] = v.data;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveRiskCacheToStorage(map: Record<string, CustomerCourierCheck>) {
  try {
    const now = Date.now();
    const payload: Record<string, { expiresAt: number; data: CustomerCourierCheck }> = {};
    const entries = Object.entries(map).slice(-120);
    for (const [k, data] of entries) {
      if (isTransientSteadfastError(data)) continue;
      const checkedMs = Date.parse(data.checkedAt || '') || now;
      payload[k] = { expiresAt: checkedMs + RISK_CACHE_TTL_MS, data };
    }
    localStorage.setItem(RISK_CACHE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

const RISK_META: Record<
  CustomerCourierCheck['riskLevel'],
  { label: string; shortLabel: string; cardClass: string; badgeClass: string; textClass: string }
> = {
  safe: {
    label: 'নিরাপদ কাস্টমার',
    shortLabel: 'নিরাপদ',
    cardClass: 'bg-emerald-50/70 border-emerald-200',
    badgeClass: 'bg-emerald-600 text-white',
    textClass: 'text-emerald-800',
  },
  caution: {
    label: 'মাঝারি সতর্কতা',
    shortLabel: 'সতর্কতা',
    cardClass: 'bg-amber-50/80 border-amber-300',
    badgeClass: 'bg-amber-500 text-white',
    textClass: 'text-amber-900',
  },
  high_risk: {
    label: 'উচ্চ ঝুঁকি — যাচাই করুন',
    shortLabel: 'ঝুঁকিপূর্ণ',
    cardClass: 'bg-rose-50/80 border-rose-300',
    badgeClass: 'bg-rose-600 text-white',
    textClass: 'text-rose-900',
  },
  new: {
    label: 'নতুন / পূর্বের রেকর্ড নেই',
    shortLabel: 'নতুন',
    cardClass: 'bg-slate-50 border-slate-200',
    badgeClass: 'bg-slate-600 text-white',
    textClass: 'text-slate-700',
  },
};

function normalizeSearchDigits(raw: string): string {
  return String(raw || '').replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
}

function getPhoneCheckKey(phone: string): string {
  const digits = normalizeSearchDigits(phone).replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length >= 11) {
    return digits.startsWith('880') ? `0${digits.slice(3)}` : digits.slice(-11);
  }
  return digits;
}

function getOrderSearchScore(order: Order, rawQuery: string): number {
  const qClean = normalizeSearchDigits(rawQuery).trim().toLowerCase().replace(/^#+/, '').trim();
  if (!qClean) return 1;

  const qCompact = qClean.replace(/[\s\-_]+/g, '');
  const isPureDigitQuery = /^[+\d\s\-()]+$/.test(qClean);
  const qDigits = isPureDigitQuery ? qClean.replace(/\D+/g, '') : '';
  const isOrderCodePattern = /^ord\d/.test(qCompact);

  const code = normalizeSearchDigits(order.orderCode || '').trim().toLowerCase().replace(/^#+/, '');
  const codeCompact = code.replace(/[\s\-_]+/g, '');
  const codeDigits = code.replace(/\D+/g, '');

  const cid = normalizeSearchDigits(order.consignmentId || '').trim().toLowerCase().replace(/^#+/, '');
  const trk = normalizeSearchDigits(order.trackingCode || '').trim().toLowerCase().replace(/^#+/, '');
  const cidDigits = cid.replace(/\D+/g, '');
  const trkDigits = trk.replace(/\D+/g, '');

  const phoneRaw = normalizeSearchDigits(order.phone || '').trim().toLowerCase();
  const phoneDigits = phoneRaw.replace(/\D+/g, '');

  // 1. Exact order code match (e.g. ORD-1014 / ord1014 / #ORD-1014)
  if (code && (code === qClean || codeCompact === qCompact)) return 1000;

  // 2. Exact courier CN / consignment / tracking code match
  if (
    (cid && (cid === qClean || (qDigits.length >= 4 && cidDigits === qDigits))) ||
    (trk && (trk === qClean || (qDigits.length >= 4 && trkDigits === qDigits)))
  ) {
    return 990;
  }

  // 3. Exact phone number match
  if (qDigits.length >= 10 && phoneDigits && getPhoneCheckKey(phoneDigits) === getPhoneCheckKey(qDigits)) {
    return 980;
  }

  // 4. Explicit ORD-XXXX queries strictly match ONLY orderCode (never unrelated phone/parcel digits!)
  if (isOrderCodePattern) {
    if (code && (code.startsWith(qClean) || codeCompact.startsWith(qCompact))) return 860;
    if (code && codeCompact.includes(qCompact)) return 800;
    return 0;
  }

  // 5. Starts-with match on orderCode / consignmentId / trackingCode
  if (code && (code.startsWith(qClean) || codeCompact.startsWith(qCompact))) return 850;
  if (
    (cid && (cid.startsWith(qClean) || (qDigits.length >= 3 && cidDigits.startsWith(qDigits)))) ||
    (trk && (trk.startsWith(qClean) || (qDigits.length >= 3 && trkDigits.startsWith(qDigits))))
  ) {
    return 820;
  }

  // 6. Pure numeric query (phone, courier CN, tracking digits, or order number digits)
  if (isPureDigitQuery && qDigits.length >= 2) {
    if (codeDigits && codeDigits === qDigits) return 790;
    if (qDigits.length >= 3) {
      if (phoneDigits && phoneDigits.includes(qDigits)) return 740;
      if (cidDigits && cidDigits.includes(qDigits)) return 720;
      if (trkDigits && trkDigits.includes(qDigits)) return 710;
      if (codeDigits && codeDigits.includes(qDigits)) return 660;
    }
    return 0;
  }

  // 7. Substring match on alphanumeric IDs (e.g. SFR261230...)
  if ((cid && cid.includes(qClean)) || (trk && trk.includes(qClean))) return 620;
  if (code && codeCompact.includes(qCompact)) return 600;

  // 8. Name, address, courier name, product name
  const custName = normalizeSearchDigits(order.customerName || '').trim().toLowerCase();
  if (custName === qClean) return 560;
  if (custName.startsWith(qClean)) return 520;
  if (custName.includes(qClean)) return 460;

  const senderName = normalizeSearchDigits(order.senderName || '').trim().toLowerCase();
  if (senderName && senderName.includes(qClean)) return 420;

  const address = normalizeSearchDigits(order.address || '').trim().toLowerCase();
  if (address && address.includes(qClean)) return 360;

  const courierName = normalizeSearchDigits(order.courierName || '').trim().toLowerCase();
  if (courierName && courierName.includes(qClean)) return 300;

  const productsText = [
    order.productName,
    ...(Array.isArray(order.items) ? order.items.map((it) => it.productName) : []),
  ]
    .filter(Boolean)
    .map((v) => normalizeSearchDigits(String(v)).toLowerCase())
    .join(' ');
  if (productsText && productsText.includes(qClean)) return 260;

  return 0;
}

function orderMatchesSearch(order: Order, rawQuery: string): boolean {
  return getOrderSearchScore(order, rawQuery) > 0;
}

function customerMatchesSearch(cust: CustomerProfile, rawQuery: string): boolean {
  const qNorm = normalizeSearchDigits(rawQuery).trim().toLowerCase();
  if (!qNorm) return true;
  const qDigits = qNorm.replace(/\D+/g, '');
  const haystack = [cust.displayName, cust.phone, cust.address]
    .filter(Boolean)
    .map((v) => normalizeSearchDigits(String(v)).toLowerCase())
    .join(' ');
  if (haystack.includes(qNorm)) return true;
  if (qDigits.length >= 3) {
    const phoneDigits = normalizeSearchDigits(cust.phone || '').replace(/\D+/g, '');
    if (phoneDigits.includes(qDigits)) return true;
  }
  return false;
}

interface ProductAddOption {
  key: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  unit?: 'kg' | 'l' | 'pcs';
  label: string;
  groupName: string;
}

function buildProductAddOptions(products: Product[]): ProductAddOption[] {
  const options: ProductAddOption[] = [];
  for (const p of products) {
    const spec = parseProductMoqSpec(p);
    const stockNote = !p.inStock ? ' (স্টক আউট)' : '';
    const pricedVars = spec.variations.filter(
      (v) => typeof v.price === 'number' && Number.isFinite(v.price) && v.price > 0
    );

    if (pricedVars.length > 0) {
      for (let i = 0; i < pricedVars.length; i++) {
        const v = pricedVars[i];
        const parsed = parseVariantQtyUnit(v.label);
        const qty = parsed && parsed.qtyBase > 0 ? parsed.qtyBase : 1;
        const unit = parsed?.unit || spec.unit;
        const unitLabelBn = unit === 'kg' ? 'কেজি' : unit === 'l' ? 'লিটার' : 'পিস';
        const total = Math.round(v.price!);
        const unitPrice = Math.round((total / qty) * 100) / 100;
        const rateHint =
          qty !== 1 ? ` (৳${unitPrice}/${unitLabelBn})` : '';
        options.push({
          key: `${p.id}::var::${i}`,
          productId: p.id,
          productName: p.name,
          quantity: qty,
          unitPrice,
          unit,
          label: `${p.name} — ${v.label} · ৳${total}${rateHint}${stockNote}`,
          groupName: p.name,
        });
      }
      continue;
    }

    if (spec.pricingMode === 'package' && spec.packageQty > 0) {
      const rateHint =
        spec.packageQty !== 1 ? ` (৳${spec.unitPrice}/${spec.unitLabelBn})` : '';
      options.push({
        key: `${p.id}::pkg`,
        productId: p.id,
        productName: p.name,
        quantity: spec.packageQty,
        unitPrice: spec.unitPrice,
        unit: spec.unit,
        label: `${p.name} — ${spec.packageLabel} · ৳${spec.packagePrice}${rateHint}${stockNote}`,
        groupName: p.name,
      });
    } else {
      if (spec.moqQty > 1) {
        const moqTotal = Math.round(spec.moqQty * spec.unitPrice);
        options.push({
          key: `${p.id}::moq`,
          productId: p.id,
          productName: p.name,
          quantity: spec.moqQty,
          unitPrice: spec.unitPrice,
          unit: spec.unit,
          label: `${p.name} — ${spec.moqLabel} (মিনিমাম) · ৳${moqTotal} (৳${spec.unitPrice}/${spec.unitLabelBn})${stockNote}`,
          groupName: p.name,
        });
      }
      options.push({
        key: `${p.id}::unit`,
        productId: p.id,
        productName: p.name,
        quantity: 1,
        unitPrice: spec.unitPrice,
        unit: spec.unit,
        label: `${p.name} — 1 ${spec.unitLabelBn} · ৳${spec.unitPrice}/${spec.unitLabelBn}${stockNote}`,
        groupName: p.name,
      });
    }
  }
  return options;
}

export function OrdersView({
  orders,
  products,
  customers = [],
  settings,
  onOrdersChange,
  onDeleteOrder,
}: OrdersViewProps) {
  const insideCharge = settings?.deliveryInsideDhaka ?? 70;
  const outsideCharge = settings?.deliveryOutsideDhaka ?? 130;
  const shopName = settings?.shopName;

  const [subTab, setSubTab] = useState<'orders' | 'customers'>('orders');
  const [filter, setFilter] = useState<OrderFilterKey>('all');
  const [dateFilter, setDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [productFilter, setProductFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [customerDateFilter, setCustomerDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingAllCourier, setSyncingAllCourier] = useState(false);
  const autoCourierSyncDoneRef = useRef(false);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingCourierId, setEditingCourierId] = useState<string | null>(null);
  const [showManualCourierEditId, setShowManualCourierEditId] = useState<string | null>(null);
  const [courierDraft, setCourierDraft] = useState({
    courierName: '',
    trackingCode: '',
    consignmentId: '',
    courierStatus: '',
  });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<OrderEditDraft | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [savedOrderId, setSavedOrderId] = useState<string | null>(null);
  const [recentBookedOrderId, setRecentBookedOrderId] = useState<string | null>(null);
  const [courierJumpBanner, setCourierJumpBanner] = useState<{
    text: string;
    orderId: string;
  } | null>(null);
  const [expandedCustomerKey, setExpandedCustomerKey] = useState<string | null>(null);
  const [dispatchProvider, setDispatchProvider] = useState<'steadfast' | 'pathao' | 'redx'>('steadfast');
  const [dispatchDeliveryType, setDispatchDeliveryType] = useState<'home' | 'point'>('home');
  const [dispatchingOrderId, setDispatchingOrderId] = useState<string | null>(null);
  const [savingDispatchPaymentId, setSavingDispatchPaymentId] = useState<string | null>(null);
  const [dispatchPaymentDraft, setDispatchPaymentDraft] = useState<{
    orderId: string;
    paymentType: OrderPaymentType;
    paymentMethod: OrderPaymentMethod;
    advanceAmount: number;
  } | null>(null);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);
  const [resetConfirmOrderId, setResetConfirmOrderId] = useState<string | null>(null);
  const [resettingCourierId, setResettingCourierId] = useState<string | null>(null);
  const [courierActionMsg, setCourierActionMsg] = useState<{ id: string; text: string; isError?: boolean } | null>(null);
  const [customerChecks, setCustomerChecks] = useState<Record<string, CustomerCourierCheck>>(() =>
    loadRiskCacheFromStorage()
  );
  const [checkingPhones, setCheckingPhones] = useState<Record<string, boolean>>({});
  const [checkErrors, setCheckErrors] = useState<Record<string, string>>({});
  const [openCheckOrderId, setOpenCheckOrderId] = useState<string | null>(null);
  const [riskFilter, setRiskFilter] = useState<'all' | 'high_risk' | 'caution' | 'safe'>('all');
  const [batchChecking, setBatchChecking] = useState(false);
  const autoCheckAttemptedRef = useRef<Set<string>>(new Set());
  const rateLimitUntilRef = useRef<number>(0);

  // Bulk order actions state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState<OrderStatus>('confirmed');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkSummary, setBulkSummary] = useState<{
    title: string;
    isError?: boolean;
    canJumpToShipped?: boolean;
    succeeded?: Array<{ orderCode: string; trackingCode: string; consignmentId?: string; courierName: string }>;
    skipped?: Array<{ orderCode: string; reason: string }>;
    failed?: Array<{ orderCode: string; error: string }>;
  } | null>(null);

  const [form, setForm] = useState({
    customerName: '',
    phone: '',
    address: '',
    productId: products[0]?.id || '',
    productName: '',
    quantity: 1,
    deliveryArea: 'inside_dhaka' as 'inside_dhaka' | 'outside_dhaka',
    customerProblem: '',
    notes: '',
  });
  const [paragraphText, setParagraphText] = useState('');
  const [parsingParagraph, setParsingParagraph] = useState(false);
  const [parseError, setParseError] = useState('');
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [parseUsedAi, setParseUsedAi] = useState(false);
  const [parseDeliveryReason, setParseDeliveryReason] = useState('');
  const productAddOptions = buildProductAddOptions(products);
  const [createItems, setCreateItems] = useState<OrderItem[]>([]);
  const [createAddProductId, setCreateAddProductId] = useState<string>('');
  const [createDeliveryMode, setCreateDeliveryMode] = useState<'home' | 'point'>('home');
  const [showPointRateEditor, setShowPointRateEditor] = useState(false);
  const [showCreateNotes, setShowCreateNotes] = useState(false);
  const [pasteExpanded, setPasteExpanded] = useState(false);
  const [pointMuriRate, setPointMuriRate] = useState<number>(() =>
    readSavedDeliveryRate(POINT_MURI_RATE_KEY, DEFAULT_POINT_MURI_RATE)
  );
  const [pointGeneralRate, setPointGeneralRate] = useState<number>(() =>
    readSavedDeliveryRate(POINT_GENERAL_RATE_KEY, DEFAULT_POINT_GENERAL_RATE)
  );
  const [createDeliveryOverride, setCreateDeliveryOverride] = useState('');
  const [createDiscount, setCreateDiscount] = useState('');
  const [createPaymentType, setCreatePaymentType] = useState<OrderPaymentType>('cod');
  const [createPaymentMethod, setCreatePaymentMethod] = useState<OrderPaymentMethod>('bkash');
  const [createAdvanceAmount, setCreateAdvanceAmount] = useState('');
  const [createError, setCreateError] = useState('');

  async function refreshOrders() {
    setRefreshing(true);
    try {
      const res = await apiFetch('/api/orders');
      if (!res.ok) return;
      const data = (await res.json()) as { orders: Order[] };
      onOrdersChange(data.orders || []);
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSyncAllCourierOrders(silent = false) {
    if (syncingAllCourier) return;
    setSyncingAllCourier(true);
    try {
      const res = await apiFetch('/api/orders/sync-all', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent) {
          setBulkSummary({
            title: data?.error || 'কুরিয়ার ট্র্যাকিং সিঙ্ক করা যায়নি।',
            isError: true,
          });
        }
        return;
      }
      if (Array.isArray(data.orders)) {
        onOrdersChange(data.orders as Order[]);
      }
      if (!silent) {
        const checked = Number(data.totalChecked ?? 0);
        const updated = Number(data.updatedCount ?? 0);
        const moved = Number(data.statusChangedCount ?? 0);
        const held = Number(data.holdCount ?? 0);
        setBulkSummary({
          title:
            checked === 0
              ? 'কুরিয়ারে থাকা বা ট্র্যাকিংযুক্ত কোনো সক্রিয় অর্ডার পাওয়া যায়নি।'
              : `কুরিয়ার অটো-সিঙ্ক সম্পন্ন: ${checked}টি যাচাই → ${updated}টি আপডেট · স্ট্যাটাস পরিবর্তন ${moved}টি · হোল্ড/সমস্যা ${held}টি`,
        });
      }
    } catch {
      if (!silent) {
        setBulkSummary({
          title: 'কুরিয়ার ট্র্যাকিং সিঙ্ক ব্যর্থ হয়েছে।',
          isError: true,
        });
      }
    } finally {
      setSyncingAllCourier(false);
    }
  }

  useEffect(() => {
    const timer = setInterval(refreshOrders, 8000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (autoCourierSyncDoneRef.current || orders.length === 0) return;
    const nowMs = Date.now();
    const hasStaleShipped = orders.some((o) => {
      if (o.status === 'delivered' || o.status === 'cancelled') return false;
      const isCourierActive =
        o.status === 'shipped' || Boolean(o.trackingCode?.trim() || o.consignmentId?.trim());
      if (!isCourierActive) return false;
      if (!o.courierSyncedAt) return true;
      const lastMs = Date.parse(o.courierSyncedAt);
      return !Number.isFinite(lastMs) || nowMs - lastMs > 600_000;
    });
    if (hasStaleShipped) {
      autoCourierSyncDoneRef.current = true;
      void handleSyncAllCourierOrders(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders.length]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (subTab !== 'orders') return;
      const target = e.target as HTMLElement | null;
      const isField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === '/' && !isField && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && document.activeElement === searchInputRef.current) {
        if (searchQuery) {
          e.preventDefault();
          setSearchQuery('');
        } else {
          searchInputRef.current?.blur();
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [subTab, searchQuery]);

  function mergeCustomerChecks(updates: Record<string, CustomerCourierCheck>) {
    if (Object.keys(updates).length === 0) return;
    setCustomerChecks((prev) => {
      const next = { ...prev, ...updates };
      saveRiskCacheToStorage(next);
      return next;
    });
  }

  async function checkCustomerCourierRatio(rawPhone: string, forceFresh = false) {
    const phoneKey = getPhoneCheckKey(rawPhone);
    if (!phoneKey || phoneKey.length < 10) return;
    if (!forceFresh && customerChecks[phoneKey]) return;
    if (checkingPhones[phoneKey]) return;
    setCheckingPhones((prev) => ({ ...prev, [phoneKey]: true }));
    setCheckErrors((prev) => {
      if (!prev[phoneKey]) return prev;
      const next = { ...prev };
      delete next[phoneKey];
      return next;
    });
    try {
      const url = `/api/courier/customer-check?phone=${encodeURIComponent(phoneKey)}${forceFresh ? '&refresh=1' : ''}`;
      const res = await apiFetch(url);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'কাস্টমার রেশিও চেক করা যায়নি।');
      }
      mergeCustomerChecks({ [phoneKey]: data as CustomerCourierCheck });
    } catch (err) {
      setCheckErrors((prev) => ({
        ...prev,
        [phoneKey]: err instanceof Error ? err.message : 'চেক করতে সমস্যা হয়েছে।',
      }));
    } finally {
      setCheckingPhones((prev) => ({ ...prev, [phoneKey]: false }));
    }
  }

  async function checkPhonesBatch(rawPhones: string[], forceFresh = false) {
    if (!forceFresh && Date.now() < rateLimitUntilRef.current) return;
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const p of rawPhones) {
      const key = getPhoneCheckKey(p);
      if (key.length < 10 || seen.has(key)) continue;
      if (!forceFresh && (customerChecks[key] || autoCheckAttemptedRef.current.has(key))) continue;
      seen.add(key);
      unique.push(key);
      if (unique.length >= 10) break;
    }
    if (unique.length === 0) return;
    for (const k of unique) autoCheckAttemptedRef.current.add(k);
    setBatchChecking(true);
    setCheckingPhones((prev) => {
      const next = { ...prev };
      for (const k of unique) next[k] = true;
      return next;
    });
    try {
      const res = await apiFetch('/api/courier/customer-check-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phones: unique, refresh: forceFresh }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.results && typeof data.results === 'object') {
        mergeCustomerChecks(data.results as Record<string, CustomerCourierCheck>);
      }
      if (data?.rateLimited) {
        const waitSec = Math.max(20, Math.min(120, Number(data.retryAfterSec) || 45));
        rateLimitUntilRef.current = Date.now() + waitSec * 1000;
        // Allow retry later for phones that hit temporary rate limit
        for (const k of unique) {
          const entry = data?.results?.[k] as CustomerCourierCheck | undefined;
          if (!entry || isTransientSteadfastError(entry)) {
            autoCheckAttemptedRef.current.delete(k);
          }
        }
      }
    } catch {
      // leave uncached silently; user can still click refresh
    } finally {
      setBatchChecking(false);
      setCheckingPhones((prev) => {
        const next = { ...prev };
        for (const k of unique) delete next[k];
        return next;
      });
    }
  }

  // Automatic courier fraud-ratio checking is disabled to avoid courier server HTTP 429 rate limits.
  // Users can check any customer's courier ratio on demand with a single click.

  function jumpToShippedOrders() {
    setFilter('shipped');
    setRiskFilter('all');
    setCourierJumpBanner(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleOrderPatch(orderId: string, patch: Partial<Order>) {
    const res = await apiFetch(`/api/orders/${orderId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return;
    const rawUpdated = (await res.json()) as Order;
    const nowFallback = new Date().toISOString();
    const updated: Order =
      patch.status === 'shipped'
        ? {
            ...rawUpdated,
            courierBookedAt: rawUpdated.courierBookedAt || nowFallback,
            updatedAt: rawUpdated.updatedAt || nowFallback,
          }
        : rawUpdated;
    onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
    if (patch.status === 'shipped') {
      setRecentBookedOrderId(updated.id);
      setCourierJumpBanner({
        text: `${updated.orderCode} কুরিয়ারে সরানো হয়েছে — সবার উপরে রাখা আছে।`,
        orderId: updated.id,
      });
    }
    setSavedOrderId(updated.id);
    setTimeout(() => setSavedOrderId(null), 1800);
  }

  async function handleStatusChange(orderId: string, status: OrderStatus) {
    await handleOrderPatch(orderId, { status });
  }

  function openCourierEditor(order: Order) {
    setEditingOrderId(null);
    setEditDraft(null);
    setShowManualCourierEditId(null);
    if (editingCourierId === order.id) {
      setEditingCourierId(null);
      return;
    }
    setEditingCourierId(order.id);
    const inferredMode: 'home' | 'point' =
      order.courierDeliveryType ||
      (/পয়েন্ট ডেলিভারি|পয়েন্ট ডেলিভারি|point delivery/i.test(String(order.courierStatus || ''))
        ? 'point'
        : 'home');
    setDispatchDeliveryType(inferredMode);
    setCourierDraft({
      courierName: order.courierName || '',
      trackingCode: order.trackingCode || '',
      consignmentId: order.consignmentId || '',
      courierStatus: order.courierStatus || '',
    });
    const initPmt = resolveOrderPaymentBreakdown({
      totalAmount: order.totalAmount || 0,
      deliveryCharge: order.deliveryCharge || 0,
      advanceAmount: order.advanceAmount,
      paymentType: order.paymentType,
      paymentMethod: order.paymentMethod,
      codAmount: order.codAmount,
    });
    setDispatchPaymentDraft({
      orderId: order.id,
      paymentType: initPmt.paymentType,
      paymentMethod: initPmt.paymentMethod !== 'cod' ? initPmt.paymentMethod : 'bkash',
      advanceAmount: initPmt.advanceAmount,
    });
  }

  async function handleCopyText(text: string, key: string) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  function openFullOrderEditor(order: Order) {
    setEditingCourierId(null);
    if (editingOrderId === order.id) {
      setEditingOrderId(null);
      setEditDraft(null);
      return;
    }
    const draftItems = getEffectiveOrderItems(order).map((it) => ({ ...it }));
    const draftArea: 'inside_dhaka' | 'outside_dhaka' =
      order.deliveryArea === 'inside_dhaka' ? 'inside_dhaka' : 'outside_dhaka';
    const isPointOrder = order.courierDeliveryType === 'point';
    const autoHomeCharge = computeDeliveryCharge({
      items: draftItems,
      products,
      deliveryArea: draftArea,
      settings: {
        deliveryInsideDhaka: insideCharge,
        deliveryOutsideDhaka: outsideCharge,
        knowledgeParagraph: settings?.knowledgeParagraph || '',
      },
    }).charge;
    const autoPointCharge = calculatePointWholesaleDelivery({
      items: draftItems,
      products,
      muriRatePerKg: pointMuriRate,
      generalRatePerKg: pointGeneralRate,
    }).totalCharge;
    const savedCharge = Math.max(0, Math.round(Number(order.deliveryCharge) || 0));
    const initialMode: 'home' | 'point' | 'custom' = isPointOrder
      ? 'point'
      : savedCharge !== autoHomeCharge
        ? 'custom'
        : 'home';
    const initialOverride =
      initialMode === 'point'
        ? savedCharge !== autoPointCharge
          ? String(savedCharge)
          : ''
        : initialMode === 'custom'
          ? String(savedCharge)
          : '';
    setEditingOrderId(order.id);
    setEditDraft({
      customerName: order.customerName,
      phone: order.phone,
      address: order.address,
      deliveryArea: draftArea,
      deliveryMode: initialMode,
      courierDeliveryType: isPointOrder ? 'point' : 'home',
      deliveryChargeOverride: initialOverride,
      status: order.status,
      customerProblem: order.customerProblem || '',
      notes: order.notes || '',
      discount: Math.max(0, Math.round(Number(order.discount) || 0)),
      ...(() => {
        const initTotal = Math.max(
          0,
          Math.round(Number(order.totalAmount) || 0)
        );
        const pmt = resolveOrderPaymentBreakdown({
          totalAmount: initTotal,
          deliveryCharge: savedCharge,
          advanceAmount: order.advanceAmount,
          paymentType: order.paymentType,
          paymentMethod: order.paymentMethod,
          codAmount: order.codAmount,
        });
        return {
          paymentType: pmt.paymentType,
          paymentMethod: pmt.paymentMethod === 'cod' ? 'bkash' : pmt.paymentMethod,
          advanceAmount: pmt.advanceAmount,
        };
      })(),
      items: draftItems,
      selectedProductToAdd: '',
    });
  }

  function handleAddProductToDraftByKey(optionKey: string) {
    if (!editDraft || !optionKey) return;
    const option = productAddOptions.find((opt) => opt.key === optionKey);
    if (!option) return;
    const existingIdx = editDraft.items.findIndex(
      (it) =>
        (it.productId && it.productId === option.productId) ||
        it.productName.trim().toLowerCase() === option.productName.trim().toLowerCase()
    );
    let nextItems: OrderItem[];
    if (existingIdx >= 0) {
      nextItems = editDraft.items.map((it, i) =>
        i === existingIdx
          ? {
              ...it,
              quantity: Math.min(999, Math.round((Number(it.quantity) + option.quantity) * 1000) / 1000),
              unitPrice: option.unitPrice > 0 ? option.unitPrice : it.unitPrice,
            }
          : it
      );
    } else {
      nextItems = [
        ...editDraft.items,
        {
          productId: option.productId,
          productName: option.productName,
          quantity: option.quantity,
          unitPrice: option.unitPrice,
        },
      ];
    }
    setEditDraft({ ...editDraft, items: nextItems, selectedProductToAdd: '' });
  }

  function handleAddCustomItemToDraft() {
    if (!editDraft) return;
    setEditDraft({
      ...editDraft,
      items: [
        ...editDraft.items,
        {
          productId: null,
          productName: '',
          quantity: 1,
          unitPrice: 0,
        },
      ],
    });
  }

  function updateDraftItem(index: number, patch: Partial<OrderItem>) {
    if (!editDraft) return;
    setEditDraft({
      ...editDraft,
      items: editDraft.items.map((it, idx) => (idx === index ? { ...it, ...patch } : it)),
    });
  }

  function removeDraftItem(index: number) {
    if (!editDraft) return;
    setEditDraft({
      ...editDraft,
      items: editDraft.items.filter((_, idx) => idx !== index),
    });
  }

  async function handleSaveFullEdit(order: Order) {
    if (!editDraft) return;
    setSavingEdit(true);
    try {
      const safeItems =
        editDraft.items.length > 0
          ? editDraft.items
              .filter((it) => it.productName.trim())
              .map((it) => ({
                ...it,
                productName: it.productName.trim(),
                quantity: Math.max(0.01, Math.round((Number(it.quantity) || 1) * 1000) / 1000),
                unitPrice: Math.max(0, Math.round((Number(it.unitPrice) || 0) * 100) / 100),
              }))
          : getEffectiveOrderItems(order);
      const draftHomeCharge = computeDeliveryCharge({
        items: safeItems,
        products,
        deliveryArea: editDraft.deliveryArea,
        settings: {
          deliveryInsideDhaka: insideCharge,
          deliveryOutsideDhaka: outsideCharge,
          knowledgeParagraph: settings?.knowledgeParagraph || '',
        },
      }).charge;
      const draftPointCharge = calculatePointWholesaleDelivery({
        items: safeItems,
        products,
        muriRatePerKg: pointMuriRate,
        generalRatePerKg: pointGeneralRate,
      }).totalCharge;
      const hasDraftOverride = editDraft.deliveryChargeOverride.trim() !== '';
      const computedEditDelivery = hasDraftOverride
        ? Math.max(0, Math.round(Number(editDraft.deliveryChargeOverride) || 0))
        : editDraft.deliveryMode === 'point'
          ? draftPointCharge
          : draftHomeCharge;
      const editCourierDeliveryType: 'home' | 'point' =
        editDraft.deliveryMode === 'point'
          ? 'point'
          : editDraft.deliveryMode === 'custom'
            ? editDraft.courierDeliveryType
            : 'home';

      const res = await apiFetch(`/api/orders/${order.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: editDraft.customerName.trim() || order.customerName,
          phone: normalizeBdPhoneLocal(editDraft.phone.trim()) || editDraft.phone.trim(),
          address: editDraft.address.trim(),
          deliveryArea: editDraft.deliveryArea,
          courierDeliveryType: editCourierDeliveryType,
          deliveryCharge: computedEditDelivery,
          status: editDraft.status,
          customerProblem: editDraft.customerProblem.trim(),
          notes: editDraft.notes.trim(),
          discount: Math.max(0, Math.round(Number(editDraft.discount) || 0)),
          ...(() => {
            const sub = safeItems.reduce(
              (s, it) => s + Math.max(0, Number(it.unitPrice) || 0) * Math.max(0.01, Number(it.quantity) || 1),
              0
            );
            const disc = Math.min(sub + computedEditDelivery, Math.max(0, Math.round(Number(editDraft.discount) || 0)));
            const tot = Math.max(0, Math.round(sub + computedEditDelivery - disc));
            const adv =
              editDraft.paymentType === 'partial'
                ? Math.min(tot, Math.max(0, Math.round(Number(editDraft.advanceAmount) || 0)))
                : computePresetAdvanceAmount(editDraft.paymentType, {
                    totalAmount: tot,
                    deliveryCharge: computedEditDelivery,
                    currentAdvance: editDraft.advanceAmount,
                  });
            return {
              paymentType: editDraft.paymentType,
              paymentMethod: adv > 0 ? editDraft.paymentMethod : 'cod',
              advanceAmount: adv,
            };
          })(),
          items: safeItems,
        }),
      });
      if (!res.ok) return;
      const updated = (await res.json()) as Order;
      onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
      setEditingOrderId(null);
      setEditDraft(null);
      setSavedOrderId(updated.id);
      setTimeout(() => setSavedOrderId(null), 2000);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleSaveCourier(order: Order) {
    const nextStatus: OrderStatus =
      order.status === 'pending' || order.status === 'confirmed'
        ? courierDraft.trackingCode.trim() || courierDraft.courierName.trim()
          ? 'shipped'
          : order.status
        : order.status;
    const res = await apiFetch(`/api/orders/${order.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: nextStatus,
        courierName: courierDraft.courierName.trim(),
        trackingCode: courierDraft.trackingCode.trim(),
        consignmentId: courierDraft.consignmentId.trim(),
        courierStatus: courierDraft.courierStatus.trim(),
      }),
    });
    if (!res.ok) return;
    const rawUpdated = (await res.json()) as Order;
    const nowFallback = new Date().toISOString();
    const updated: Order =
      nextStatus === 'shipped'
        ? {
            ...rawUpdated,
            courierBookedAt: rawUpdated.courierBookedAt || nowFallback,
            updatedAt: rawUpdated.updatedAt || nowFallback,
          }
        : rawUpdated;
    onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
    if (nextStatus === 'shipped') {
      setRecentBookedOrderId(updated.id);
      setCourierJumpBanner({
        text: `${updated.orderCode} কুরিয়ারে সেভ হয়েছে — কুরিয়ার ট্যাবের সবার উপরে রাখা আছে।`,
        orderId: updated.id,
      });
    }
    setShowManualCourierEditId(null);
    setEditingCourierId(null);
    setSavedOrderId(updated.id);
    setTimeout(() => setSavedOrderId(null), 2000);
  }

  async function handleResetCourierOrder(order: Order) {
    setResettingCourierId(order.id);
    setCourierActionMsg(null);
    try {
      const res = await apiFetch(`/api/orders/${order.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'pending',
          courierName: '',
          courierDeliveryType: '',
          trackingCode: '',
          consignmentId: '',
          courierStatus: '',
          courierHold: false,
          courierHoldReason: '',
          courierSyncedAt: '',
          courierBookedAt: '',
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || 'কুরিয়ার তথ্য সরাতে সমস্যা হয়েছে।');
      }
      const updated = (await res.json()) as Order;
      onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
      setResetConfirmOrderId(null);
      setCourierDraft({
        courierName: '',
        trackingCode: '',
        consignmentId: '',
        courierStatus: '',
      });
      setEditingCourierId(null);
      setSavedOrderId(updated.id);
      setTimeout(() => setSavedOrderId(null), 2200);
    } catch (err) {
      setCourierActionMsg({
        id: order.id,
        text: err instanceof Error ? err.message : 'কুরিয়ার থেকে ফেরত আনতে ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setResettingCourierId(null);
    }
  }

  function resolveOrderDispatchPayment(order: Order) {
    if (dispatchPaymentDraft && dispatchPaymentDraft.orderId === order.id) {
      const total = Math.max(0, Math.round(order.totalAmount || 0));
      const adv =
        dispatchPaymentDraft.paymentType === 'partial'
          ? Math.min(total, Math.max(0, Math.round(Number(dispatchPaymentDraft.advanceAmount) || 0)))
          : computePresetAdvanceAmount(dispatchPaymentDraft.paymentType, {
              totalAmount: total,
              deliveryCharge: order.deliveryCharge || 0,
              currentAdvance: dispatchPaymentDraft.advanceAmount,
            });
      return resolveOrderPaymentBreakdown({
        totalAmount: total,
        deliveryCharge: order.deliveryCharge || 0,
        advanceAmount: adv,
        paymentType: dispatchPaymentDraft.paymentType,
        paymentMethod: adv > 0 ? dispatchPaymentDraft.paymentMethod : 'cod',
      });
    }
    return resolveOrderPaymentBreakdown({
      totalAmount: order.totalAmount || 0,
      deliveryCharge: order.deliveryCharge || 0,
      advanceAmount: order.advanceAmount,
      paymentType: order.paymentType,
      paymentMethod: order.paymentMethod,
      codAmount: order.codAmount,
    });
  }

  async function handleSaveDispatchPayment(order: Order) {
    const pmt = resolveOrderDispatchPayment(order);
    setSavingDispatchPaymentId(order.id);
    setCourierActionMsg(null);
    try {
      const res = await apiFetch(`/api/orders/${order.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentType: pmt.paymentType,
          paymentMethod: pmt.paymentMethod,
          advanceAmount: pmt.advanceAmount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'পেমেন্ট তথ্য সেভ হয়নি।');
      }
      const updated = data as Order;
      onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
      setDispatchPaymentDraft({
        orderId: updated.id,
        paymentType: pmt.paymentType,
        paymentMethod: pmt.paymentMethod !== 'cod' ? pmt.paymentMethod : 'bkash',
        advanceAmount: pmt.advanceAmount,
      });
      setCourierActionMsg({
        id: order.id,
        text: pmt.isFullPrepaid
          ? `পেমেন্ট সেভ হয়েছে — ফুল প্রিপেইড (অগ্রিম ৳${pmt.advanceAmount})। কুরিয়ারে COD ৳0 এন্ট্রি হবে।`
          : pmt.advanceAmount > 0
            ? `পেমেন্ট সেভ হয়েছে — অগ্রিম ৳${pmt.advanceAmount}। কুরিয়ারে বাকি COD ৳${pmt.codAmount} এন্ট্রি হবে।`
            : `পেমেন্ট সেভ হয়েছে — পুরো টাকা COD ৳${pmt.codAmount} এন্ট্রি হবে।`,
      });
    } catch (err) {
      setCourierActionMsg({
        id: order.id,
        text: err instanceof Error ? err.message : 'পেমেন্ট তথ্য সেভ করতে ব্যর্থ।',
        isError: true,
      });
    } finally {
      setSavingDispatchPaymentId(null);
    }
  }

  async function handleDispatchToCourierApi(order: Order) {
    setDispatchingOrderId(order.id);
    setCourierActionMsg(null);
    const pmt = resolveOrderDispatchPayment(order);
    try {
      const res = await apiFetch(`/api/orders/${order.id}/dispatch-courier`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: dispatchProvider,
          deliveryType: dispatchDeliveryType,
          paymentType: pmt.paymentType,
          paymentMethod: pmt.paymentMethod,
          advanceAmount: pmt.advanceAmount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'কুরিয়ারে পাঠাতে সমস্যা হয়েছে।');
      }
      if (data.order) {
        const rawUpdated = data.order as Order;
        const nowFallback = new Date().toISOString();
        const updated: Order = {
          ...rawUpdated,
          courierBookedAt: rawUpdated.courierBookedAt || nowFallback,
          updatedAt: rawUpdated.updatedAt || nowFallback,
        };
        const sentCod =
          typeof data?.dispatch?.codAmountSent === 'number'
            ? data.dispatch.codAmountSent
            : typeof updated.codAmount === 'number'
              ? updated.codAmount
              : pmt.codAmount;
        const codTag =
          sentCod === 0 && (updated.advanceAmount || 0) > 0
            ? 'কুরিয়ার COD: ৳0 (ফুল প্রিপেইড)'
            : `কুরিয়ার COD: ৳${sentCod}`;
        const typeLabel = dispatchDeliveryType === 'point' ? 'পয়েন্ট ডেলিভারি' : 'হোম ডেলিভারি';
        onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
        setRecentBookedOrderId(updated.id);
        setCourierJumpBanner({
          text: `${updated.orderCode} সফলভাবে ${updated.courierName} (${typeLabel} · ${codTag})-এ বুক হয়েছে — কুরিয়ার ট্যাবের সবার উপরে আছে।`,
          orderId: updated.id,
        });
        setShowManualCourierEditId(null);
        setCourierDraft({
          courierName: updated.courierName || '',
          trackingCode: updated.trackingCode || '',
          consignmentId: updated.consignmentId || '',
          courierStatus: updated.courierStatus || '',
        });
        setCourierActionMsg({
          id: order.id,
          text: updated.consignmentId
            ? `সফলভাবে ${updated.courierName} (${typeLabel})-এ পাঠানো হয়েছে ও অটো সেভ হয়েছে! ${codTag} · পার্সেল ID: #${updated.consignmentId}`
            : `সফলভাবে ${updated.courierName} (${typeLabel})-এ পাঠানো হয়েছে ও অটো সেভ হয়েছে! ${codTag}`,
        });
      }
    } catch (err) {
      setCourierActionMsg({
        id: order.id,
        text: err instanceof Error ? err.message : 'কুরিয়ারে পাঠাতে ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setDispatchingOrderId(null);
    }
  }

  async function handleSyncOrderTracking(order: Order) {
    setSyncingOrderId(order.id);
    setCourierActionMsg(null);
    try {
      const res = await apiFetch(`/api/orders/${order.id}/sync-tracking`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'ট্র্যাকিং স্ট্যাটাস আনা যায়নি।');
      }
      if (data.order) {
        const updated = data.order as Order;
        onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
        setCourierDraft({
          courierName: updated.courierName || '',
          trackingCode: updated.trackingCode || '',
          consignmentId: updated.consignmentId || '',
          courierStatus: updated.courierStatus || '',
        });
        const foundPid = getDisplayParcelId(updated);
        const statusMovedHint =
          updated.status === 'delivered'
            ? ' → ডেলিভার্ড ট্যাবে সরানো হয়েছে'
            : updated.status === 'cancelled'
              ? ' → বাতিল ট্যাবে সরানো হয়েছে (স্টক ফেরত)'
              : isOrderOnHold(updated)
                ? ` → হোল্ড / সমস্যা (${updated.courierHoldReason || 'বিস্তারিত দেখুন'})`
                : '';
        if (!foundPid && !statusMovedHint) {
          setEditingCourierId(updated.id);
          setCourierActionMsg({
            id: order.id,
            text: `স্ট্যাটাস: ${updated.courierStatus}। Steadfast API থেকে পুরোনো পার্সেল ID পাওয়া যায়নি — নিচের বক্সে সরাসরি বসিয়ে সেভ করুন।`,
            isError: true,
          });
        } else {
          setCourierActionMsg({
            id: order.id,
            text: `${foundPid ? `পার্সেল ID: #${foundPid} · ` : ''}স্ট্যাটাস: ${updated.courierStatus}${statusMovedHint}`,
            isError: Boolean(updated.courierHold),
          });
        }
      }
    } catch (err) {
      setEditingCourierId(order.id);
      setCourierActionMsg({
        id: order.id,
        text: err instanceof Error ? err.message : 'ট্র্যাকিং আপডেট ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setSyncingOrderId(null);
    }
  }

  async function handleDelete(orderId: string) {
    const res = await apiFetch(`/api/orders/${orderId}`, { method: 'DELETE' });
    if (!res.ok) return;
    onOrdersChange(orders.filter((o) => o.id !== orderId));
    onDeleteOrder?.(orderId);
    setSelectedIds((prev) => {
      if (!prev.has(orderId)) return prev;
      const next = new Set(prev);
      next.delete(orderId);
      return next;
    });
  }

  function toggleSelectOrder(id: string) {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllFiltered(list: Order[]) {
    setConfirmBulkDelete(false);
    const allSelected = list.length > 0 && list.every((o) => selectedIds.has(o.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const o of list) next.delete(o.id);
      } else {
        for (const o of list) next.add(o.id);
      }
      return next;
    });
  }

  async function handleBulkDispatchCourier() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setBulkSummary(null);
    setConfirmBulkDelete(false);
    try {
      const res = await apiFetch('/api/orders/bulk-dispatch-courier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids,
          provider: dispatchProvider,
          deliveryType: dispatchDeliveryType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'বাল্ক কুরিয়ারে পাঠানো যায়নি।');
      if (Array.isArray(data.orders)) {
        onOrdersChange(data.orders as Order[]);
      }
      const succeeded = Array.isArray(data.succeeded) ? data.succeeded : [];
      const skipped = Array.isArray(data.skipped) ? data.skipped : [];
      const failed = Array.isArray(data.failed) ? data.failed : [];
      if (succeeded.length > 0 && Array.isArray(data.orders)) {
        const lastCode = succeeded[succeeded.length - 1]?.orderCode;
        const matched = (data.orders as Order[]).find((o) => o.orderCode === lastCode);
        if (matched) setRecentBookedOrderId(matched.id);
      }
      const typeLabel = dispatchDeliveryType === 'point' ? 'পয়েন্ট ডেলিভারি' : 'হোম ডেলিভারি';
      setBulkSummary({
        title: `বাল্ক কুরিয়ার (${typeLabel}): সফল ${succeeded.length}টি · স্কিপ ${skipped.length}টি · ব্যর্থ ${failed.length}টি`,
        isError: failed.length > 0 && succeeded.length === 0,
        canJumpToShipped: succeeded.length > 0,
        succeeded,
        skipped,
        failed,
      });
      setSelectedIds(new Set());
    } catch (err) {
      setBulkSummary({
        title: err instanceof Error ? err.message : 'বাল্ক কুরিয়ারে পাঠানো যায়নি।',
        isError: true,
      });
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkStatusChange() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setBulkSummary(null);
    setConfirmBulkDelete(false);
    try {
      const res = await apiFetch('/api/orders/bulk-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, status: bulkStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'স্ট্যাটাস আপডেট করা যায়নি।');
      if (Array.isArray(data.orders)) {
        onOrdersChange(data.orders as Order[]);
      }
      setBulkSummary({
        title: `${data.updatedCount || ids.length}টি অর্ডারের স্ট্যাটাস "${STATUS_META[bulkStatus].label}" করা হয়েছে।`,
      });
      setSelectedIds(new Set());
    } catch (err) {
      setBulkSummary({
        title: err instanceof Error ? err.message : 'স্ট্যাটাস আপডেট করা যায়নি।',
        isError: true,
      });
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkDeleteOrders() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setBulkSummary(null);
    try {
      const res = await apiFetch('/api/orders/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'অর্ডার মুছতে ব্যর্থ হয়েছে।');
      const deletedIds: string[] = Array.isArray(data.deletedIds) ? data.deletedIds : ids;
      if (Array.isArray(data.orders)) {
        onOrdersChange(data.orders as Order[]);
      }
      for (const delId of deletedIds) {
        onDeleteOrder?.(delId);
      }
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
      setBulkSummary({
        title: `${data.deletedCount ?? deletedIds.length}টি অর্ডার মুছে ফেলা হয়েছে।`,
      });
    } catch (err) {
      setBulkSummary({
        title: err instanceof Error ? err.message : 'অর্ডার মুছতে ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setBulkBusy(false);
    }
  }

  function resetCreateForm() {
    setForm({
      customerName: '',
      phone: '',
      address: '',
      productId: products[0]?.id || '',
      productName: '',
      quantity: 1,
      deliveryArea: 'inside_dhaka',
      customerProblem: '',
      notes: '',
    });
    setParagraphText('');
    setParseError('');
    setParseWarnings([]);
    setParseUsedAi(false);
    setParseDeliveryReason('');
    setCreateItems([]);
    setCreateAddProductId('');
    setCreateDeliveryMode('home');
    setShowPointRateEditor(false);
    setShowCreateNotes(false);
    setPasteExpanded(false);
    setCreateDeliveryOverride('');
    setCreateDiscount('');
    setCreatePaymentType('cod');
    setCreatePaymentMethod('bkash');
    setCreateAdvanceAmount('');
    setCreateError('');
  }

  async function handleParseParagraph() {
    const clean = paragraphText.trim();
    if (clean.length < 4) {
      setParseError('কাস্টমারের নাম, ঠিকানা, ফোন ও প্রোডাক্টসহ প্যারাগ্রাফ লিখুন বা পেস্ট করুন।');
      return;
    }
    setParsingParagraph(true);
    setParseError('');
    setCreateError('');
    try {
      const res = await apiFetch('/api/orders/parse-paragraph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        customerName?: string;
        phone?: string;
        address?: string;
        deliveryArea?: 'inside_dhaka' | 'outside_dhaka' | 'unknown';
        courierDeliveryType?: 'home' | 'point';
        deliveryCharge?: number;
        discount?: number;
        customDeliveryCharge?: boolean;
        deliveryReasonLabel?: string;
        items?: OrderItem[];
        notes?: string;
        usedAi?: boolean;
        warnings?: string[];
      };
      if (!res.ok) {
        setParseError(data.error || 'প্যারাগ্রাফ বিশ্লেষণ করা যায়নি। আবার চেষ্টা করুন।');
        return;
      }
      setForm((prev) => ({
        ...prev,
        customerName: data.customerName ?? prev.customerName,
        phone: data.phone ? normalizeBdPhoneLocal(data.phone) || data.phone : prev.phone,
        address: data.address ?? prev.address,
        deliveryArea:
          data.deliveryArea === 'outside_dhaka'
            ? 'outside_dhaka'
            : data.deliveryArea === 'inside_dhaka'
              ? 'inside_dhaka'
              : prev.deliveryArea,
        notes: data.notes ?? prev.notes,
      }));
      const parsedItems = Array.isArray(data.items)
        ? data.items.map((it) => ({
            productId: it.productId || null,
            productName: String(it.productName || '').trim() || 'পণ্য',
            quantity: Math.max(0.05, Number(it.quantity) || 1),
            unitPrice: Math.max(0, Number(it.unitPrice) || 0),
          }))
        : [];
      setCreateItems(parsedItems);
      const isPointDetected = data.courierDeliveryType === 'point';
      setCreateDeliveryMode(isPointDetected ? 'point' : 'home');
      if (data.notes && data.notes.trim()) {
        setShowCreateNotes(true);
      }
      if (data.customDeliveryCharge && typeof data.deliveryCharge === 'number') {
        setCreateDeliveryOverride(String(Math.max(0, Math.round(data.deliveryCharge))));
      } else {
        setCreateDeliveryOverride('');
      }
      if (typeof data.discount === 'number' && data.discount > 0) {
        setCreateDiscount(String(Math.round(data.discount)));
      }
      setParseDeliveryReason(data.deliveryReasonLabel || '');
      setParseUsedAi(Boolean(data.usedAi));
      setParseWarnings(Array.isArray(data.warnings) ? data.warnings : []);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'সার্ভারের সাথে সংযোগ পাওয়া যায়নি।');
    } finally {
      setParsingParagraph(false);
    }
  }

  function addCatalogItemToCreateByKey(optionKey: string) {
    if (!optionKey) return;
    const option = productAddOptions.find((opt) => opt.key === optionKey);
    if (!option) return;
    setCreateItems((prev) => [
      ...prev,
      {
        productId: option.productId,
        productName: option.productName,
        quantity: option.quantity,
        unitPrice: option.unitPrice,
      },
    ]);
    setCreateAddProductId('');
  }

  function addCustomItemToCreate() {
    setCreateItems((prev) => [
      ...prev,
      {
        productId: null,
        productName: '',
        quantity: 1,
        unitPrice: 0,
      },
    ]);
  }

  function updateCreateItem(index: number, patch: Partial<OrderItem>) {
    setCreateItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  }

  function removeCreateItem(index: number) {
    setCreateItems((prev) => prev.filter((_, idx) => idx !== index));
  }

  const effectiveCreateItems: OrderItem[] = (() => {
    if (createItems.length > 0) return createItems;
    const chosen = products.find((p) => p.id === form.productId);
    const name = form.productName.trim() || chosen?.name || '';
    if (!name && !chosen) return [];
    const chosenSpec = chosen ? parseProductMoqSpec(chosen) : null;
    const fallbackUnitPrice = chosenSpec ? chosenSpec.unitPrice : Math.max(0, Number(chosen?.price) || 0);
    return [
      {
        productId: chosen?.id || null,
        productName: name || 'পণ্য',
        quantity: Math.max(0.05, Number(form.quantity) || 1),
        unitPrice: fallbackUnitPrice,
      },
    ];
  })();

  const createSubtotal = Math.round(
    effectiveCreateItems.reduce(
      (sum, it) => sum + Math.max(0, Number(it.quantity) || 0) * Math.max(0, Number(it.unitPrice) || 0),
      0
    )
  );
  const createDeliveryCalc = computeDeliveryCharge({
    items: effectiveCreateItems,
    products,
    deliveryArea: form.deliveryArea,
    settings: {
      deliveryInsideDhaka: insideCharge,
      deliveryOutsideDhaka: outsideCharge,
      knowledgeParagraph: settings?.knowledgeParagraph || '',
    },
  });
  const createPointCalc = calculatePointWholesaleDelivery({
    items: effectiveCreateItems,
    products,
    muriRatePerKg: pointMuriRate,
    generalRatePerKg: pointGeneralRate,
  });
  const hasDeliveryOverride = createDeliveryOverride.trim() !== '';
  const createAutoDeliveryCharge =
    createDeliveryMode === 'point' ? createPointCalc.totalCharge : createDeliveryCalc.charge;
  const createDeliveryCharge = hasDeliveryOverride
    ? Math.max(0, Math.round(Number(createDeliveryOverride) || 0))
    : createAutoDeliveryCharge;
  const createCourierDeliveryType: 'home' | 'point' =
    createDeliveryMode === 'point' ? 'point' : 'home';
  const createDiscountAmount = Math.min(
    createSubtotal + createDeliveryCharge,
    Math.max(0, Math.round(Number(createDiscount) || 0))
  );
  const createTotalAmount = Math.max(0, createSubtotal + createDeliveryCharge - createDiscountAmount);
  const createAdvanceResolved =
    createPaymentType === 'partial'
      ? Math.min(createTotalAmount, Math.max(0, Math.round(Number(createAdvanceAmount) || 0)))
      : computePresetAdvanceAmount(createPaymentType, {
          totalAmount: createTotalAmount,
          deliveryCharge: createDeliveryCharge,
          currentAdvance: Number(createAdvanceAmount) || 0,
        });
  const createCourierCod = Math.max(0, createTotalAmount - createAdvanceResolved);
  const createWeightSummary = summarizeOrderWeight(effectiveCreateItems, products);

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCreateError('');
    if (!form.customerName.trim() && !form.phone.trim()) {
      setCreateError('কাস্টমারের নাম বা মোবাইল নম্বর অন্তত একটি লিখুন।');
      return;
    }
    const validCreateItems = createItems
      .map((it) => ({
        productId: it.productId || null,
        productName: it.productName.trim() || 'পণ্য',
        quantity: Math.max(0.05, Math.round((Number(it.quantity) || 1) * 1000) / 1000),
        unitPrice: Math.max(0, Math.round((Number(it.unitPrice) || 0) * 100) / 100),
      }))
      .filter((it) => it.productName.trim().length > 0);

    setSaving(true);
    try {
      const chosenProduct = products.find((p) => p.id === form.productId);
      const payload: Record<string, unknown> = {
        customerName: form.customerName.trim(),
        phone: normalizeBdPhoneLocal(form.phone.trim()) || form.phone.trim(),
        address: form.address.trim(),
        deliveryArea: form.deliveryArea,
        courierDeliveryType: createCourierDeliveryType,
        customerProblem: form.customerProblem.trim(),
        notes: form.notes.trim(),
      };
      if (validCreateItems.length > 0) {
        payload.items = validCreateItems;
        payload.productId = validCreateItems[0].productId;
        payload.productName = validCreateItems[0].productName;
        payload.quantity = validCreateItems[0].quantity;
      } else {
        payload.productId = chosenProduct?.id || null;
        payload.productName = form.productName.trim() || chosenProduct?.name || 'পণ্য';
        payload.quantity = Math.max(0.05, Number(form.quantity) || 1);
      }
      if (hasDeliveryOverride || createDeliveryMode === 'point') {
        payload.deliveryCharge = createDeliveryCharge;
      }
      if (createDiscountAmount > 0) {
        payload.discount = createDiscountAmount;
      }
      payload.paymentType = createPaymentType;
      payload.advanceAmount = createAdvanceResolved;
      payload.paymentMethod = createAdvanceResolved > 0 ? createPaymentMethod : 'cod';

      const res = await apiFetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setCreateError(errData.error || 'অর্ডার সেভ করতে সমস্যা হয়েছে।');
        return;
      }
      const created = (await res.json()) as Order & { mergedIntoExisting?: boolean };
      const alreadyExists = orders.some((o) => o.id === created.id);
      if (alreadyExists) {
        onOrdersChange(orders.map((o) => (o.id === created.id ? created : o)));
      } else {
        onOrdersChange([created, ...orders]);
      }
      if (created.mergedIntoExisting) {
        setBulkSummary({
          title: `আগের পেন্ডিং অর্ডারে (${created.orderCode}) নতুন পণ্য/তথ্য যুক্ত করে আপডেট করা হয়েছে।`,
        });
      }
      setShowCreate(false);
      resetCreateForm();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'অর্ডার সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  }

  const dateFilteredOrders = orders.filter((o) => {
    if (!isDateInFilter(o.createdAt, dateFilter)) return false;
    if (productFilter !== 'all') {
      const items = getEffectiveOrderItems(o);
      const hit = items.some(
        (it) =>
          it.productId === productFilter ||
          (products.find((p) => p.id === productFilter)?.name &&
            it.productName
              .toLowerCase()
              .includes(products.find((p) => p.id === productFilter)!.name.toLowerCase()))
      );
      if (!hit) return false;
    }
    return true;
  });

  const statusCounts: Record<OrderFilterKey, number> = {
    all: dateFilteredOrders.length,
    pending: dateFilteredOrders.filter((o) => o.status === 'pending').length,
    confirmed: dateFilteredOrders.filter((o) => o.status === 'confirmed').length,
    shipped: dateFilteredOrders.filter((o) => o.status === 'shipped').length,
    hold: dateFilteredOrders.filter((o) => isOrderOnHold(o)).length,
    delivered: dateFilteredOrders.filter((o) => o.status === 'delivered').length,
    cancelled: dateFilteredOrders.filter((o) => o.status === 'cancelled').length,
  };

  const trimmedSearch = searchQuery.trim();
  const statusFiltered =
    filter === 'all'
      ? dateFilteredOrders
      : filter === 'hold'
        ? dateFilteredOrders.filter((o) => isOrderOnHold(o))
        : dateFilteredOrders.filter((o) => o.status === filter);
  const riskCounts = {
    high_risk: statusFiltered.filter((o) => customerChecks[getPhoneCheckKey(o.phone || '')]?.riskLevel === 'high_risk').length,
    caution: statusFiltered.filter((o) => customerChecks[getPhoneCheckKey(o.phone || '')]?.riskLevel === 'caution').length,
    safe: statusFiltered.filter((o) => customerChecks[getPhoneCheckKey(o.phone || '')]?.riskLevel === 'safe').length,
  };
  const riskFiltered =
    riskFilter === 'all'
      ? statusFiltered
      : statusFiltered.filter(
          (o) => customerChecks[getPhoneCheckKey(o.phone || '')]?.riskLevel === riskFilter
        );
  const isCourierTab = filter === 'shipped';
  const sortByUpdated =
    filter === 'shipped' ||
    filter === 'hold' ||
    filter === 'delivered' ||
    filter === 'cancelled';
  const getOrderSortTime = (o: Order) => {
    const raw = sortByUpdated
      ? o.courierBookedAt || o.updatedAt || o.courierSyncedAt || o.createdAt
      : o.createdAt;
    const t = raw ? Date.parse(raw) : 0;
    return Number.isFinite(t) ? t : 0;
  };
  const filtered = (
    trimmedSearch
      ? riskFiltered.filter((o) => orderMatchesSearch(o, trimmedSearch))
      : riskFiltered
  )
    .slice()
    .sort((a, b) => {
      if (trimmedSearch) {
        const diff = getOrderSearchScore(b, trimmedSearch) - getOrderSearchScore(a, trimmedSearch);
        if (diff !== 0) return diff;
      }
      if (isCourierTab) {
        const aBooked = Boolean(a.courierBookedAt);
        const bBooked = Boolean(b.courierBookedAt);
        if (aBooked !== bBooked) return bBooked ? 1 : -1;
      }
      return getOrderSortTime(b) - getOrderSortTime(a);
    });
  const allSearchMatches = trimmedSearch
    ? orders.filter((o) => orderMatchesSearch(o, trimmedSearch))
    : [];
  const hiddenSearchMatchesCount =
    trimmedSearch && allSearchMatches.length > filtered.length ? allSearchMatches.length : 0;

  const pendingCount = statusCounts.pending;
  const shippedCount = statusCounts.confirmed + statusCounts.shipped;
  const revenue = dateFilteredOrders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);

  const filteredCustomers = customers.filter((cust) => {
    if (customerSearchQuery.trim() && !customerMatchesSearch(cust, customerSearchQuery)) {
      return false;
    }
    if (customerDateFilter.preset === 'all') return true;
    const custOrders = orders.filter(
      (o) =>
        (cust.phone &&
          o.phone &&
          o.phone.replace(/\D+/g, '') === cust.phone.replace(/\D+/g, '')) ||
        o.senderName.trim().toLowerCase() === cust.displayName.trim().toLowerCase() ||
        o.customerName.trim().toLowerCase() === cust.displayName.trim().toLowerCase()
    );
    const hasOrderInRange = custOrders.some((o) => isDateInFilter(o.createdAt, customerDateFilter));
    return hasOrderInRange || isDateInFilter(cust.lastSeenAt, customerDateFilter);
  });

  function renderCustomerRiskCard(order: Order) {
    const phoneKey = getPhoneCheckKey(order.phone || '');
    if (!phoneKey || phoneKey.length < 10) {
      return (
        <div className="p-3 bg-slate-100 border border-slate-200 rounded-lg text-xs text-slate-600">
          সঠিক ১১ ডিজিটের মোবাইল নম্বর নেই — কাস্টমার রেশিও চেক করা যায়নি।
        </div>
      );
    }
    const check = customerChecks[phoneKey];
    const isLoading = Boolean(checkingPhones[phoneKey]);
    const errorText = checkErrors[phoneKey];
    const risk = check ? RISK_META[check.riskLevel] : null;
    const rate = check?.combined.successRate;
    const cancelRate = check?.combined.cancelRate;
    const courierList = check?.couriers || [];
    const multiMissing =
      check?.sources && !check.sources.multiCourierConfigured;

    return (
      <div
        className={`p-3 rounded-xl border space-y-2.5 transition-colors ${
          risk ? risk.cardClass : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {isLoading && !check ? (
              <Loader2 className="h-4 w-4 text-slate-500 animate-spin" />
            ) : check?.riskLevel === 'safe' ? (
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
            ) : check?.riskLevel === 'high_risk' || check?.riskLevel === 'caution' ? (
              <ShieldAlert
                className={`h-4 w-4 ${check.riskLevel === 'high_risk' ? 'text-rose-700' : 'text-amber-700'}`}
              />
            ) : (
              <ShieldQuestion className="h-4 w-4 text-slate-500" />
            )}
            <span className="text-xs font-semibold text-slate-900">
              সকল কুরিয়ার রেশিও ({phoneKey})
            </span>
            {risk && (
              <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${risk.badgeClass}`}>
                {risk.label}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void checkCustomerCourierRatio(order.phone, Boolean(check))}
            className={`h-7 px-2.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 ${
              check
                ? 'bg-white hover:bg-slate-100 border border-slate-200 text-slate-700'
                : 'bg-slate-900 hover:bg-slate-800 text-white'
            }`}
          >
            <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
            {isLoading ? 'চেক হচ্ছে...' : check ? 'রিফ্রেশ' : 'রেশিও চেক করুন'}
          </button>
        </div>

        {!check && !isLoading && !errorText && (
          <p className="text-[11px] text-slate-500">
            রেট লিমিট (HTTP 429) এড়াতে অটো চেক বন্ধ আছে — প্রয়োজন হলে উপরের বাটনে একবার ক্লিক করে রেশিও দেখে নিন।
          </p>
        )}

        {errorText && (
          <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2.5 py-1.5">
            {errorText}
          </p>
        )}

        {check && (
          <>
            {check.advice && (
              <p
                className={`text-[11px] font-medium px-2.5 py-1.5 rounded-lg border ${
                  check.riskLevel === 'high_risk'
                    ? 'bg-rose-100/80 border-rose-200 text-rose-900'
                    : check.riskLevel === 'caution'
                      ? 'bg-amber-100/80 border-amber-200 text-amber-900'
                      : check.riskLevel === 'safe'
                        ? 'bg-emerald-100/70 border-emerald-200 text-emerald-900'
                        : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                পরামর্শ: {check.advice}
              </p>
            )}

            {rate !== null && rate !== undefined && (
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold tabular-nums">
                  <span className="text-emerald-800">
                    মোট সফল ডেলিভারি: {rate}% ({check.combined.totalDelivered}টি)
                  </span>
                  <span className="text-rose-700">
                    ক্যানসেল / রিটার্ন: {cancelRate ?? 0}% ({check.combined.totalCancelled}টি)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-rose-200 overflow-hidden">
                  <svg
                    className="h-2 w-full block"
                    preserveAspectRatio="none"
                    aria-label={`ডেলিভারি সফল ${rate}%`}
                  >
                    <rect
                      x="0"
                      y="0"
                      height="100%"
                      width={`${Math.min(100, Math.max(0, rate))}%`}
                      className="fill-emerald-600 transition-all duration-300"
                    />
                  </svg>
                </div>
                {check.allCouriers && check.allCouriers.totalParcels > 0 && (
                  <p className="text-[11px] text-slate-600 tabular-nums">
                    সকল কুরিয়ার মিলে মোট: <strong>{check.allCouriers.totalParcels}টি পার্সেল</strong>{' '}
                    ({check.allCouriers.delivered} ডেলিভার্ড · {check.allCouriers.cancelled} ক্যানসেল
                    {check.allCouriers.successRate !== null ? ` · ${check.allCouriers.successRate}% সফল` : ''})
                  </p>
                )}
              </div>
            )}

            {/* Per-courier breakdown grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
              {courierList.length > 0 ? (
                courierList.map((c) => (
                  <div key={c.key} className="p-2 bg-white/85 border border-slate-200/80 rounded-lg space-y-0.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-slate-900">{c.name}</span>
                      {c.successRate !== null && (
                        <span
                          className={`font-bold tabular-nums ${
                            c.successRate >= 80
                              ? 'text-emerald-700'
                              : c.successRate >= 55
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }`}
                        >
                          {c.successRate}%
                        </span>
                      )}
                    </div>
                    <p className="text-slate-600 tabular-nums">
                      মোট <strong>{c.totalParcels}</strong> · সফল{' '}
                      <strong className="text-emerald-700">{c.delivered}</strong> · ক্যানসেল{' '}
                      <strong className="text-rose-700">{c.cancelled}</strong>
                    </p>
                  </div>
                ))
              ) : (
                <div
                  className={`p-2 border rounded-lg space-y-0.5 ${
                    check.steadfast.rateLimited
                      ? 'bg-amber-50 border-amber-200'
                      : 'bg-white/80 border-slate-200/80'
                  }`}
                >
                  <p className="font-semibold text-slate-800">
                    {check.steadfast.available ? 'Steadfast' : 'কুরিয়ার গ্লোবাল হিস্ট্রি'}
                  </p>
                  <p className={check.steadfast.rateLimited ? 'text-amber-900' : 'text-slate-500'}>
                    {check.steadfast.available
                      ? check.steadfast.totalParcels > 0
                        ? `মোট ${check.steadfast.totalParcels} · সফল ${check.steadfast.delivered} · ক্যানসেল ${check.steadfast.cancelled}`
                        : check.steadfast.successRate !== null
                          ? `সফল ${check.steadfast.successRate}% · ক্যানসেল ${check.steadfast.cancelRate ?? 0}%${check.steadfast.volumeRange ? ` · ভলিউম: ${check.steadfast.volumeRange}` : check.steadfast.volumeBand ? ` · ${check.steadfast.volumeBand}` : ''}`
                          : 'Steadfast-এ পূর্বের কোনো পার্সেল রেকর্ড নেই।'
                      : check.steadfast.message || 'বাহ্যিক কুরিয়ার থেকে কোনো রেকর্ড পাওয়া যায়নি।'}
                  </p>
                </div>
              )}

              <div className="p-2 bg-white/85 border border-teal-200/80 rounded-lg space-y-0.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-teal-900">আমাদের শপ</span>
                  {check.shopHistory.successRate !== null && (
                    <span className="font-bold text-teal-700 tabular-nums">
                      {check.shopHistory.successRate}%
                    </span>
                  )}
                </div>
                {check.shopHistory.totalOrders > 0 ? (
                  <p className="text-slate-700 tabular-nums">
                    মোট <strong>{check.shopHistory.totalOrders}</strong> · সফল{' '}
                    <strong className="text-emerald-700">{check.shopHistory.delivered}</strong> · ক্যানসেল{' '}
                    <strong className="text-rose-700">{check.shopHistory.cancelled}</strong>
                    {check.shopHistory.inTransit > 0 ? ` · পথে ${check.shopHistory.inTransit}` : ''}
                    {check.shopHistory.totalSpent > 0 ? ` · ৳${check.shopHistory.totalSpent}` : ''}
                  </p>
                ) : (
                  <p className="text-slate-500">আমাদের শপে প্রথম অর্ডার।</p>
                )}
              </div>
            </div>

            {multiMissing && (
              <p className="text-[10px] text-slate-500">
                Steadfast ও শপের ডাটা দেখানো হচ্ছে। Pathao, RedX ও Paperfly সহ সব কুরিয়ার একসাথে দেখতে কুরিয়ার API পেজে Multi-Courier API কী যুক্ত করুন।
              </p>
            )}
          </>
        )}

        {!check && isLoading && (
          <p className="text-[11px] text-slate-500">সকল কুরিয়ার ও শপের ডাটা যাচাই করা হচ্ছে...</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Unified Compact KPI Strip */}
      <section className="bg-white border border-slate-200/90 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="px-4 py-2.5 flex items-baseline justify-between gap-2">
          <p className="text-[11px] font-medium text-slate-500">মোট অর্ডার</p>
          <p className="text-lg font-extrabold text-slate-900 tabular-nums">{dateFilteredOrders.length}</p>
        </div>
        <div className="px-4 py-2.5 flex items-baseline justify-between gap-2">
          <p className="text-[11px] font-medium text-slate-500">নতুন / পেন্ডিং</p>
          <p className="text-lg font-extrabold text-amber-700 tabular-nums">{pendingCount}</p>
        </div>
        <div className="px-4 py-2.5 flex items-baseline justify-between gap-2">
          <p className="text-[11px] font-medium text-slate-500">কনফার্মড / কুরিয়ারে</p>
          <p className="text-lg font-extrabold text-teal-700 tabular-nums">{shippedCount}</p>
        </div>
        <div className="px-4 py-2.5 flex items-baseline justify-between gap-2">
          <p className="text-[11px] font-medium text-slate-500">মোট বিক্রয়</p>
          <p className="text-lg font-extrabold text-slate-900 tabular-nums">৳{revenue}</p>
        </div>
      </section>

      {/* Sub-tabs: Orders vs Customer History */}
      <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg">
        <button
          type="button"
          onClick={() => setSubTab('orders')}
          className={`h-8 px-3.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
            subTab === 'orders' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          অর্ডার ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('customers')}
          className={`h-8 px-3.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
            subTab === 'customers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          কাস্টমার ({customers.length})
        </button>
      </div>

      {subTab === 'orders' ? (
        <div className="space-y-3">
          {/* Flush Solid Sticky Command Dock (zero gap, zero card bleed-through beneath top header) */}
          <div className="sticky top-16 z-30 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 py-2 bg-[#f3f6fa] border-b border-slate-200/90 shadow-[0_6px_18px_rgba(15,23,42,0.06)]">
            <div className="bg-white border border-slate-200/90 rounded-2xl p-2.5 sm:p-3 space-y-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              {/* Primary Command Row: Search + Sync + Refresh + New Order */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="নাম, ফোন, ঠিকানা, অর্ডার নম্বর বা কুরিয়ার CN ID খুঁজুন..."
                    className="w-full h-9 pl-9 pr-12 bg-slate-100 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-xl text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none transition-colors"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label="সার্চ ক্লিয়ার করুন"
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-5.5 px-1.5 rounded-md bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  ) : (
                    <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 bg-white border border-slate-200 rounded absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                      /
                    </kbd>
                  )}
                </div>
                {hiddenSearchMatchesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilter('all');
                      setRiskFilter('all');
                      setDateFilter(DEFAULT_DATE_FILTER);
                      setProductFilter('all');
                    }}
                    className="h-9 px-3 bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    সব ({hiddenSearchMatchesCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSyncAllCourierOrders(false)}
                  disabled={syncingAllCourier}
                  title="কুরিয়ারে থাকা সব পার্সেলের লাইভ স্ট্যাটাস সিঙ্ক করুন"
                  className="h-9 px-3 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <Truck className={`h-3.5 w-3.5 text-teal-700 ${syncingAllCourier ? 'animate-pulse' : ''}`} />
                  <span>{syncingAllCourier ? 'সিঙ্ক...' : 'সিঙ্ক'}</span>
                </button>
                <button
                  type="button"
                  onClick={refreshOrders}
                  disabled={refreshing}
                  title="অর্ডার তালিকা রিফ্রেশ করুন"
                  aria-label="রিফ্রেশ"
                  className="h-9 w-9 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-xl inline-flex items-center justify-center cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreate((v) => !v)}
                  className={`h-9 px-3.5 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    showCreate
                      ? 'bg-slate-200 hover:bg-slate-300 text-slate-900'
                      : 'bg-slate-900 hover:bg-slate-800 text-white'
                  }`}
                >
                  {showCreate ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {showCreate ? 'বন্ধ' : 'নতুন অর্ডার'}
                </button>
              </div>

              {/* Single-row Status Tabs + Product Filter */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-1 overflow-x-auto obsidian-scroll pb-0.5 min-w-0">
                  {FILTER_OPTIONS.map((opt) => {
                    const isActive = filter === opt.key;
                    const isHoldTab = opt.key === 'hold';
                    const holdHasItems = isHoldTab && statusCounts.hold > 0;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setFilter(opt.key)}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                          isActive
                            ? isHoldTab
                              ? 'bg-amber-600 text-white shadow-xs'
                              : 'bg-slate-900 text-white shadow-xs'
                            : holdHasItems
                              ? 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {holdHasItems && !isActive && <AlertTriangle className="h-3 w-3 text-amber-600" />}
                        <span>{opt.label}</span>
                        <span
                          className={`text-[10px] tabular-nums ${
                            isActive ? 'text-white/80' : holdHasItems ? 'text-amber-700 font-bold' : 'text-slate-400'
                          }`}
                        >
                          {statusCounts[opt.key]}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <select
                  value={productFilter}
                  onChange={(e) => setProductFilter(e.target.value)}
                  className="hidden sm:block h-7 px-2 bg-slate-100 border border-slate-200 rounded-lg text-[11px] text-slate-700 font-medium focus:outline-none focus:border-teal-600 shrink-0 max-w-[160px]"
                >
                  <option value="all">সব প্রোডাক্ট</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Lightweight Date + Risk Filter Utility Bar (non-sticky so scrolled view stays spacious) */}
          <div className="bg-white border border-slate-200/80 rounded-xl px-3.5 py-2.5 space-y-2 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex-1 min-w-[260px]">
                <DateFilterBar
                  value={dateFilter}
                  onChange={setDateFilter}
                  matchCount={filtered.length}
                  countSuffix="টি অর্ডার"
                  compact
                />
              </div>
              {sortByUpdated && filtered.length > 1 && (
                <span className="text-[11px] font-semibold text-blue-800 bg-blue-50 border border-blue-200/80 px-2.5 py-0.5 rounded-md whitespace-nowrap">
                  {isCourierTab
                    ? 'সর্বশেষ বুক করা অর্ডার #1 — পরেরগুলো নিচে সিরিয়ালে'
                    : 'সর্বশেষ বুক/আপডেট সবার উপরে'}
                </span>
              )}
            </div>

            {/* Compact Auto-Risk Filter Strip */}
            {(riskCounts.high_risk > 0 || riskCounts.caution > 0 || riskCounts.safe > 0 || batchChecking) && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-500 font-medium inline-flex items-center gap-1 mr-0.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
                    রেশিও ফিল্টার:
                  </span>
                  <button
                    type="button"
                    onClick={() => setRiskFilter('all')}
                    className={`h-7 px-2.5 rounded-md font-medium cursor-pointer border ${
                      riskFilter === 'all'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    সব
                  </button>
                  {riskCounts.high_risk > 0 && (
                    <button
                      type="button"
                      onClick={() => setRiskFilter(riskFilter === 'high_risk' ? 'all' : 'high_risk')}
                      className={`h-7 px-2.5 rounded-md font-semibold cursor-pointer border tabular-nums ${
                        riskFilter === 'high_risk'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                      }`}
                    >
                      ঝুঁকিপূর্ণ ({riskCounts.high_risk})
                    </button>
                  )}
                  {riskCounts.caution > 0 && (
                    <button
                      type="button"
                      onClick={() => setRiskFilter(riskFilter === 'caution' ? 'all' : 'caution')}
                      className={`h-7 px-2.5 rounded-md font-semibold cursor-pointer border tabular-nums ${
                        riskFilter === 'caution'
                          ? 'bg-amber-500 text-white border-amber-500'
                          : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      সতর্কতা ({riskCounts.caution})
                    </button>
                  )}
                  {riskCounts.safe > 0 && (
                    <button
                      type="button"
                      onClick={() => setRiskFilter(riskFilter === 'safe' ? 'all' : 'safe')}
                      className={`h-7 px-2.5 rounded-md font-semibold cursor-pointer border tabular-nums ${
                        riskFilter === 'safe'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      নিরাপদ ({riskCounts.safe})
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  disabled={batchChecking}
                  onClick={() =>
                    void checkPhonesBatch(
                      statusFiltered.map((o) => o.phone),
                      true
                    )
                  }
                  className="h-7 px-2.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`h-3 w-3 ${batchChecking ? 'animate-spin' : ''}`} />
                  {batchChecking ? 'রেশিও আপডেট হচ্ছে...' : 'সব রেশিও রিফ্রেশ'}
                </button>
              </div>
            )}
          </div>

          {courierJumpBanner && (
            <div className="bg-slate-900 text-white rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-sm">
              <p className="text-xs font-medium inline-flex items-center gap-2">
                <Truck className="h-4 w-4 text-teal-400 shrink-0" />
                <span>{courierJumpBanner.text}</span>
              </p>
              <div className="flex items-center gap-2 shrink-0">
                {filter !== 'shipped' && (
                  <button
                    type="button"
                    onClick={jumpToShippedOrders}
                    className="h-7 px-3 bg-teal-400 hover:bg-teal-300 text-slate-950 text-xs font-bold rounded-lg cursor-pointer transition-colors"
                  >
                    কুরিয়ারে দেখুন
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCourierJumpBanner(null)}
                  aria-label="বন্ধ করুন"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {showCreate && (
            <form
              onSubmit={handleCreateSubmit}
              className="view-enter rounded-2xl border border-slate-200/90 overflow-hidden bg-white grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_316px]"
            >
              {/* Left Column: Clean 3-Step Studio Workspace (hairline dividers, zero nested boxes) */}
              <div className="p-4 sm:p-5 divide-y divide-slate-100">
                {/* Compact Smart Paste Strip */}
                <div className="pb-4 space-y-2">
                  <div className="flex items-start gap-2">
                    {pasteExpanded || paragraphText ? (
                      <textarea
                        rows={3}
                        value={paragraphText}
                        onChange={(e) => setParagraphText(e.target.value)}
                        placeholder="কাস্টমারের মেসেজ পেস্ট করুন (নাম, ফোন, ঠিকানা, পণ্যসহ)..."
                        className="flex-1 px-3 py-2 bg-slate-50 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-xl text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none transition-colors"
                      />
                    ) : (
                      <input
                        type="text"
                        value={paragraphText}
                        onFocus={() => setPasteExpanded(true)}
                        onChange={(e) => setParagraphText(e.target.value)}
                        placeholder="কাস্টমারের মেসেজ পেস্ট করে ১ ক্লিকে অর্ডার ভরুন..."
                        className="flex-1 h-9 px-3 bg-slate-50 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-xl text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none transition-colors"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!pasteExpanded && !paragraphText.trim()) {
                          setPasteExpanded(true);
                          return;
                        }
                        void handleParseParagraph();
                      }}
                      disabled={parsingParagraph}
                      className="h-9 px-3.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
                    >
                      {parsingParagraph ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {parsingParagraph ? 'পড়ছে...' : 'অটো-ফিল'}
                    </button>
                    {(paragraphText || createItems.length > 0) && (
                      <button
                        type="button"
                        onClick={resetCreateForm}
                        title="ফর্ম ক্লিয়ার করুন"
                        className="h-9 px-2.5 text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
                      >
                        ক্লিয়ার
                      </button>
                    )}
                  </div>
                  {(parseUsedAi || parseDeliveryReason) && !parseError && (
                    <p className="text-[11px] text-teal-800 flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                      <span>{parseDeliveryReason || 'মেসেজ থেকে তথ্য বসানো হয়েছে।'}</span>
                    </p>
                  )}
                  {parseError && (
                    <p className="text-xs text-rose-700">{parseError}</p>
                  )}
                  {parseWarnings.length > 0 && (
                    <div className="space-y-0.5 text-[11px] text-amber-800">
                      {parseWarnings.map((w, i) => (
                        <p key={i} className="flex items-center gap-1.5">
                          <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600" />
                          <span>{w}</span>
                        </p>
                      ))}
                    </div>
                  )}
                </div>

                {/* Step 01: Customer */}
                <div className="py-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-slate-900">০১. কাস্টমার</h4>
                    <button
                      type="button"
                      onClick={() => setShowCreateNotes((v) => !v)}
                      className="text-[11px] font-medium text-slate-500 hover:text-teal-700 cursor-pointer"
                    >
                      {showCreateNotes ? 'নোট লুকান' : '+ নোট যোগ করুন'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      type="text"
                      placeholder="নাম"
                      value={form.customerName}
                      onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                      className="sm:col-span-4 h-9 px-3 bg-slate-50/70 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
                      required={!form.phone.trim()}
                    />
                    <input
                      type="text"
                      placeholder="মোবাইল নম্বর"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="sm:col-span-3 h-9 px-3 bg-slate-50/70 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 tabular-nums focus:outline-none"
                    />
                    <input
                      type="text"
                      placeholder="পূর্ণ ঠিকানা"
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      className="sm:col-span-5 h-9 px-3 bg-slate-50/70 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                  {showCreateNotes && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <input
                        type="text"
                        placeholder="কাস্টমারের সমস্যা / বিশেষ অনুরোধ"
                        value={form.customerProblem}
                        onChange={(e) => setForm({ ...form, customerProblem: e.target.value })}
                        className="h-9 px-3 bg-slate-50/70 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-lg text-xs focus:outline-none"
                      />
                      <input
                        type="text"
                        placeholder="অভ্যন্তরীণ নোট"
                        value={form.notes}
                        onChange={(e) => setForm({ ...form, notes: e.target.value })}
                        className="h-9 px-3 bg-slate-50/70 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-lg text-xs focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {/* Step 02: Products */}
                <div className="py-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-slate-900">
                      ০২. পণ্য
                      {effectiveCreateItems.length > 0 && (
                        <span className="ml-1.5 text-slate-400 font-normal tabular-nums">
                          ({effectiveCreateItems.length})
                        </span>
                      )}
                    </h4>
                    <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                      <select
                        value={createAddProductId}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val) addCatalogItemToCreateByKey(val);
                        }}
                        className="h-9 px-3 bg-slate-50 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-lg text-xs font-medium text-slate-800 max-w-[290px] w-full sm:w-auto focus:outline-none"
                      >
                        <option value="">+ পণ্য ও ওজন নির্বাচন করুন...</option>
                        {productAddOptions.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={addCustomItemToCreate}
                        className="h-9 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        + কাস্টম
                      </button>
                    </div>
                  </div>

                  {createItems.length === 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-0.5">
                      <select
                        value={form.productId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          const chosen = products.find((p) => p.id === nextId);
                          const spec = chosen ? parseProductMoqSpec(chosen) : null;
                          const defaultQty =
                            spec?.pricingMode === 'package' && spec.packageQty > 0
                              ? spec.packageQty
                              : spec && spec.moqQty > 1
                                ? spec.moqQty
                                : 1;
                          setForm({ ...form, productId: nextId, quantity: defaultQty });
                        }}
                        className="sm:col-span-6 h-9 px-3 bg-slate-50/70 border border-slate-200 rounded-lg text-xs text-slate-800"
                      >
                        <option value="">অন্যান্য পণ্য (পাশে লিখুন)</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (৳{p.price})
                          </option>
                        ))}
                      </select>
                      {!form.productId && (
                        <input
                          type="text"
                          placeholder="পণ্যের নাম"
                          value={form.productName}
                          onChange={(e) => setForm({ ...form, productName: e.target.value })}
                          className="sm:col-span-4 h-9 px-3 bg-slate-50/70 border border-slate-200 rounded-lg text-xs"
                        />
                      )}
                      <input
                        type="number"
                        step="any"
                        min={0.01}
                        max={500}
                        value={form.quantity}
                        onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                        className={`${!form.productId ? 'sm:col-span-2' : 'sm:col-span-3'} h-9 px-3 bg-slate-50/70 border border-slate-200 rounded-lg text-xs font-semibold tabular-nums`}
                        title="পরিমাণ"
                      />
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {createItems.map((item, idx) => {
                        const lineTotal = Math.round(
                          (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)
                        );
                        return (
                          <div
                            key={`${item.productId || 'custom'}-${idx}`}
                            className="grid grid-cols-12 gap-2 items-center py-2"
                          >
                            <input
                              type="text"
                              value={item.productName}
                              onChange={(e) =>
                                updateCreateItem(idx, { productName: e.target.value })
                              }
                              placeholder="পণ্যের নাম"
                              className="col-span-12 sm:col-span-5 h-8 px-2.5 bg-transparent hover:bg-slate-50 focus:bg-white border border-transparent focus:border-teal-600 rounded-md text-xs font-medium text-slate-900 focus:outline-none"
                            />
                            <div className="col-span-4 sm:col-span-2 flex items-center gap-1">
                              <input
                                type="number"
                                step="any"
                                min={0.01}
                                value={item.quantity}
                                onChange={(e) =>
                                  updateCreateItem(idx, {
                                    quantity: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-full h-8 px-2 bg-slate-50 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-md text-xs font-semibold tabular-nums focus:outline-none"
                                title="পরিমাণ / কেজি"
                              />
                              <span className="text-[11px] text-slate-500 shrink-0">
                                {getOrderUnitLabelBn(resolveOrderItemUnit(item, products))}
                              </span>
                            </div>
                            <div className="col-span-4 sm:col-span-2 flex items-center gap-1">
                              <span className="text-[11px] text-slate-400">৳</span>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={item.unitPrice}
                                onChange={(e) =>
                                  updateCreateItem(idx, {
                                    unitPrice: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-full h-8 px-2 bg-slate-50 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-md text-xs tabular-nums focus:outline-none"
                                title="একক দাম"
                              />
                            </div>
                            <div className="col-span-3 sm:col-span-2 text-right text-xs font-semibold text-slate-900 tabular-nums">
                              ৳{lineTotal}
                            </div>
                            <div className="col-span-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() => removeCreateItem(idx)}
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                title="বাদ দিন"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Step 03: Simple 2-Mode Delivery */}
                <div className="pt-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-slate-900">০৩. ডেলিভারি</h4>
                    <div
                      role="group"
                      aria-label="ডেলিভারির ধরন"
                      className="inline-flex p-0.5 bg-slate-100 rounded-lg"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setCreateDeliveryMode('home');
                          setCreateDeliveryOverride('');
                        }}
                        className={`h-7 px-3 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          createDeliveryMode === 'home'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        হোম ডেলিভারি
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreateDeliveryMode('point');
                          setCreateDeliveryOverride('');
                        }}
                        className={`h-7 px-3 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          createDeliveryMode === 'point'
                            ? 'bg-teal-700 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        পয়েন্ট / পাইকারি
                      </button>
                    </div>
                  </div>

                  {createDeliveryMode === 'home' ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setForm({ ...form, deliveryArea: 'inside_dhaka' });
                          setCreateDeliveryOverride('');
                        }}
                        className={`h-8 px-3.5 rounded-lg border font-medium cursor-pointer transition-colors tabular-nums ${
                          form.deliveryArea === 'inside_dhaka'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        ঢাকার ভেতরে · ৳{insideCharge}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setForm({ ...form, deliveryArea: 'outside_dhaka' });
                          setCreateDeliveryOverride('');
                        }}
                        className={`h-8 px-3.5 rounded-lg border font-medium cursor-pointer transition-colors tabular-nums ${
                          form.deliveryArea === 'outside_dhaka'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        ঢাকার বাইরে · ৳{outsideCharge}
                      </button>
                      {createDeliveryCalc.reasonLabel && (
                        <span className="text-[11px] text-slate-500">
                          {createDeliveryCalc.reasonLabel}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <p className="text-slate-700 tabular-nums">
                          {createPointCalc.breakdownText
                            ? createPointCalc.breakdownText
                            : `মুড়ি ৳${pointMuriRate}/কেজি · অন্যান্য ৳${pointGeneralRate}/কেজি`}
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowPointRateEditor((v) => !v)}
                          className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer shrink-0"
                        >
                          {showPointRateEditor ? 'রেট লুকান' : 'রেট বদলান'}
                        </button>
                      </div>
                      {createPointCalc.isSmallOrder && (
                        <p className="text-[11px] text-amber-800 flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                          <span>
                            কম ওজন ({createPointCalc.totalKg} কেজি) — চাইলে ডানপাশের বিল বক্সে সরাসরি কাস্টম চার্জ বসান।
                          </span>
                        </p>
                      )}
                      {showPointRateEditor && (
                        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                          <label className="inline-flex items-center gap-1.5 text-slate-700">
                            <span>মুড়ি</span>
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={pointMuriRate}
                              onChange={(e) => {
                                const next = Math.max(0, Number(e.target.value) || 0);
                                setPointMuriRate(next);
                                saveDeliveryRate(POINT_MURI_RATE_KEY, next);
                              }}
                              className="w-14 h-8 px-2 bg-slate-50 border border-slate-200 rounded-md font-semibold tabular-nums"
                            />
                            <span className="text-slate-500">৳/কেজি</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-slate-700">
                            <span>চাল / অন্যান্য</span>
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={pointGeneralRate}
                              onChange={(e) => {
                                const next = Math.max(0, Number(e.target.value) || 0);
                                setPointGeneralRate(next);
                                saveDeliveryRate(POINT_GENERAL_RATE_KEY, next);
                              }}
                              className="w-14 h-8 px-2 bg-slate-50 border border-slate-200 rounded-md font-semibold tabular-nums"
                            />
                            <span className="text-slate-500">৳/কেজি</span>
                          </label>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Obsidian Live Receipt (Single Billing Source of Truth) */}
              <div className="bg-slate-900 text-white p-5 flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-300">অর্ডার সারাংশ</h4>
                    {createWeightSummary.summaryText && (
                      <span className="text-[11px] font-medium text-teal-300 tabular-nums">
                        {createWeightSummary.summaryText}
                      </span>
                    )}
                  </div>

                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">পণ্যের মোট</span>
                      <span className="font-semibold text-white tabular-nums">৳{createSubtotal}</span>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-400">ডেলিভারি</span>
                          {hasDeliveryOverride && (
                            <button
                              type="button"
                              onClick={() => setCreateDeliveryOverride('')}
                              className="text-[10px] text-teal-300 hover:underline cursor-pointer"
                            >
                              অটো
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="text-slate-500">৳</span>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={hasDeliveryOverride ? createDeliveryOverride : createDeliveryCharge}
                            onChange={(e) => setCreateDeliveryOverride(e.target.value)}
                            className="w-20 h-8 px-2 bg-slate-800 border border-slate-700 focus:border-teal-400 rounded-lg text-right text-xs font-semibold text-white tabular-nums focus:outline-none"
                            title="কাস্টম ডেলিভারি চার্জ বসান"
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        {QUICK_DELIVERY_PRESETS.map((amt) => {
                          const isActive =
                            hasDeliveryOverride && Number(createDeliveryOverride) === amt;
                          return (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => setCreateDeliveryOverride(String(amt))}
                              className={`flex-1 h-7 rounded-md text-[10px] font-medium cursor-pointer transition-colors tabular-nums ${
                                isActive
                                  ? 'bg-teal-400 text-slate-950 font-semibold'
                                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              }`}
                            >
                              {amt === 0 ? 'ফ্রি' : `৳${amt}`}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">ডিসকাউন্ট</span>
                      <div className="flex items-center gap-1">
                        <span className="text-rose-400">-৳</span>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          placeholder="0"
                          value={createDiscount}
                          onChange={(e) => setCreateDiscount(e.target.value)}
                          className="w-20 h-8 px-2 bg-slate-800 border border-slate-700 focus:border-rose-400 rounded-lg text-right text-xs font-semibold text-rose-300 placeholder:text-slate-600 tabular-nums focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-white/10 space-y-3">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-slate-400">সর্বমোট বিল</span>
                    <span className="text-2xl font-bold text-white tabular-nums tracking-tight">
                      ৳{createTotalAmount}
                    </span>
                  </div>

                  {/* Simple Advance & Remaining Courier Bill */}
                  {(() => {
                    const dueInfo = formatDueBreakdownText({
                      total: createTotalAmount,
                      delivery: createDeliveryCharge,
                      advance: createAdvanceResolved,
                    });
                    return (
                      <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <label className="text-slate-300 font-medium whitespace-nowrap">অ্যাডভান্স জমা</label>
                          <div className="flex items-center gap-1">
                            <span className="text-emerald-300 text-xs">৳</span>
                            <input
                              type="number"
                              min={0}
                              max={createTotalAmount}
                              placeholder="0"
                              value={createAdvanceResolved > 0 ? createAdvanceResolved : ''}
                              onChange={(e) => {
                                const raw = Math.min(
                                  createTotalAmount,
                                  Math.max(0, Math.round(Number(e.target.value) || 0))
                                );
                                setCreateAdvanceAmount(raw > 0 ? String(raw) : '0');
                                setCreatePaymentType(
                                  inferPaymentType({
                                    totalAmount: createTotalAmount,
                                    advanceAmount: raw,
                                    deliveryCharge: createDeliveryCharge,
                                  })
                                );
                              }}
                              className="w-24 h-8 px-2 bg-slate-900 border border-slate-600 focus:border-emerald-400 rounded-lg text-right text-xs font-bold text-emerald-300 placeholder:text-slate-500 tabular-nums focus:outline-none"
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setCreatePaymentType('full_prepaid');
                              setCreateAdvanceAmount(String(createTotalAmount));
                            }}
                            className={`flex-1 h-7 px-2 rounded-md text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                              dueInfo.isFullPaid
                                ? 'bg-emerald-400 text-slate-950'
                                : 'bg-slate-900 text-emerald-300 border border-emerald-500/40 hover:bg-slate-700'
                            }`}
                          >
                            ফুল পেমেন্ট (৳0)
                          </button>
                          {createAdvanceResolved > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCreatePaymentType('cod');
                                setCreateAdvanceAmount('0');
                              }}
                              className="h-7 px-2 rounded-md bg-slate-900 hover:bg-slate-700 text-slate-300 text-[11px] font-medium cursor-pointer whitespace-nowrap"
                            >
                              0 করুন
                            </button>
                          )}
                        </div>
                        {createAdvanceResolved > 0 && (
                          <div className="flex items-center gap-1 flex-wrap">
                            {(['bkash', 'nagad', 'rocket', 'bank', 'cash'] as OrderPaymentMethod[]).map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => setCreatePaymentMethod(m)}
                                className={`h-6 px-2 rounded text-[10px] font-medium cursor-pointer ${
                                  createPaymentMethod === m
                                    ? 'bg-white text-slate-950 font-semibold'
                                    : 'bg-slate-900 text-slate-400 hover:text-white'
                                }`}
                              >
                                {PAYMENT_METHOD_LABELS_BN[m]}
                              </button>
                            ))}
                          </div>
                        )}
                        <div
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold tabular-nums flex items-center justify-between gap-2 ${
                            dueInfo.isFullPaid
                              ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                              : 'bg-slate-900/90 border border-slate-700 text-amber-200'
                          }`}
                        >
                          <span className="leading-snug">
                            {dueInfo.isFullPaid ? 'ফুল পেমেন্ট · কুরিয়ারে ৳0' : dueInfo.label}
                          </span>
                          <span className="text-xs font-extrabold whitespace-nowrap">
                            কুরিয়ার ৳{dueInfo.remaining}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  {createError && (
                    <p className="text-[11px] text-rose-300">{createError}</p>
                  )}
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full h-11 bg-teal-400 hover:bg-teal-300 disabled:opacity-60 text-slate-950 text-xs font-bold rounded-xl cursor-pointer transition-colors"
                  >
                    {saving ? 'সেভ হচ্ছে...' : 'অর্ডার সেভ করুন'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {bulkSummary && (
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                bulkSummary.isError
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-teal-50 border-teal-200 text-teal-900'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{bulkSummary.title}</p>
                <div className="flex items-center gap-2 shrink-0">
                  {bulkSummary.canJumpToShipped && filter !== 'shipped' && (
                    <button
                      type="button"
                      onClick={() => {
                        setBulkSummary(null);
                        jumpToShippedOrders();
                      }}
                      className="h-7 px-2.5 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold rounded-lg cursor-pointer"
                    >
                      কুরিয়ারে দেখুন
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setBulkSummary(null)}
                    className="text-current/70 hover:text-current cursor-pointer"
                    aria-label="বন্ধ করুন"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {bulkSummary.succeeded && bulkSummary.succeeded.length > 0 && (
                <div className="text-[11px] space-y-0.5 text-emerald-900">
                  {bulkSummary.succeeded.slice(0, 8).map((s, i) => (
                    <p key={i}>
                      ✓ {s.orderCode} → {s.courierName}{' '}
                      {s.consignmentId ? `(পার্সেল ID: #${s.consignmentId})` : ''}
                    </p>
                  ))}
                  {bulkSummary.succeeded.length > 8 && (
                    <p>...আরো {bulkSummary.succeeded.length - 8}টি সফল হয়েছে।</p>
                  )}
                </div>
              )}
              {bulkSummary.skipped && bulkSummary.skipped.length > 0 && (
                <div className="text-[11px] space-y-0.5 text-amber-900">
                  {bulkSummary.skipped.slice(0, 5).map((s, i) => (
                    <p key={i}>
                      • স্কিপ {s.orderCode}: {s.reason}
                    </p>
                  ))}
                </div>
              )}
              {bulkSummary.failed && bulkSummary.failed.length > 0 && (
                <div className="text-[11px] space-y-0.5 text-red-800">
                  {bulkSummary.failed.slice(0, 5).map((f, i) => (
                    <p key={i}>
                      ✗ {f.orderCode}: {f.error}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Bulk Order Toolbar */}
          {filtered.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200/80 rounded-xl px-3.5 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filtered.length > 0 && filtered.every((o) => selectedIds.has(o.id))}
                  onChange={() => toggleSelectAllFiltered(filtered)}
                  className="h-4 w-4 accent-teal-700 rounded cursor-pointer"
                />
                <span>
                  {selectedIds.size > 0
                    ? `${selectedIds.size}টি অর্ডার সিলেক্ট করা আছে`
                    : `সব সিলেক্ট করুন (${filtered.length}টি)`}
                </span>
              </label>

              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIds(new Set());
                    setConfirmBulkDelete(false);
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  সিলেকশন মুছুন
                </button>
              )}
            </div>
          )}

          {selectedIds.size > 0 && (
            <div className="bg-slate-900 text-white rounded-xl p-3 flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={dispatchProvider}
                  onChange={(e) =>
                    setDispatchProvider(e.target.value as 'steadfast' | 'pathao' | 'redx')
                  }
                  className="h-8 px-2 bg-white text-slate-900 rounded-lg text-xs"
                >
                  <option value="steadfast">Steadfast</option>
                  <option value="pathao">Pathao</option>
                  <option value="redx">RedX</option>
                </select>
                <div className="inline-flex p-0.5 bg-slate-800 rounded-lg border border-slate-700">
                  <button
                    type="button"
                    onClick={() => setDispatchDeliveryType('home')}
                    className={`h-7 px-2.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      dispatchDeliveryType === 'home'
                        ? 'bg-white text-slate-900'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    হোম ডেলিভারি
                  </button>
                  <button
                    type="button"
                    onClick={() => setDispatchDeliveryType('point')}
                    className={`h-7 px-2.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      dispatchDeliveryType === 'point'
                        ? 'bg-amber-400 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    পয়েন্ট ডেলিভারি
                  </button>
                </div>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkDispatchCourier()}
                  className="h-8 px-3 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Truck className="h-3.5 w-3.5" />
                  {bulkBusy ? 'প্রসেস হচ্ছে...' : `বাল্ক কুরিয়ারে পাঠান (${selectedIds.size})`}
                </button>
              </div>

              {(() => {
                const selectedOrdersList = orders.filter((o) => selectedIds.has(o.id));
                const waDispatchUrl = buildCourierWhatsAppDispatchUrl(selectedOrdersList, products);
                const waDispatchText = buildCourierWhatsAppDispatchText(selectedOrdersList, products);
                return (
                  <div className="flex items-center gap-1.5">
                    <a
                      href={waDispatchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="সিলেক্ট করা অর্ডারগুলোর তারিখ, কনসাইনমেন্ট আইডি ও প্রোডাক্ট লিস্ট WhatsApp-এ পাঠান"
                      className="h-8 px-3 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp ({selectedIds.size})
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyText(waDispatchText, 'bulk-wa')}
                      title="কনসাইনমেন্ট লিস্ট কপি করুন"
                      className="h-8 px-2.5 bg-slate-700 hover:bg-slate-600 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'bulk-wa' ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey === 'bulk-wa' ? 'কপি হয়েছে' : 'কপি'}
                    </button>
                  </div>
                );
              })()}

              <div className="flex items-center gap-1.5">
                <select
                  value={bulkStatus}
                  onChange={(e) => setBulkStatus(e.target.value as OrderStatus)}
                  className="h-8 px-2 bg-white text-slate-900 rounded-lg text-xs"
                >
                  <option value="pending">পেন্ডিং</option>
                  <option value="confirmed">কনফার্মড</option>
                  <option value="shipped">কুরিয়ারে</option>
                  <option value="delivered">ডেলিভার্ড</option>
                  <option value="cancelled">বাতিল</option>
                </select>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkStatusChange()}
                  className="h-8 px-3 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-xs font-medium rounded-lg cursor-pointer"
                >
                  স্ট্যাটাস বদলান
                </button>
              </div>

              <div className="flex items-center gap-1.5 sm:ml-auto">
                {confirmBulkDelete ? (
                  <>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void handleBulkDeleteOrders()}
                      className="h-8 px-3 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      নিশ্চিত মুছুন ({selectedIds.size})
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => setConfirmBulkDelete(false)}
                      className="h-8 px-2.5 bg-slate-700 hover:bg-slate-600 text-white text-xs rounded-lg cursor-pointer"
                    >
                      না
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setConfirmBulkDelete(true)}
                    className="h-8 px-3 bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    ডিলিট
                  </button>
                )}
              </div>
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="bg-white border border-slate-200/80 rounded-2xl py-12 px-4 text-center space-y-2.5 text-slate-500 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              {trimmedSearch ? (
                <>
                  <Search className="h-8 w-8 mx-auto text-slate-300" />
                  <p className="text-sm font-medium text-slate-700">
                    "{trimmedSearch}" — কোনো অর্ডার পাওয়া যায়নি
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {hiddenSearchMatchesCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFilter('all');
                          setRiskFilter('all');
                          setDateFilter(DEFAULT_DATE_FILTER);
                          setProductFilter('all');
                        }}
                        className="h-8 px-3 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                      >
                        সব অর্ডার থেকে দেখুন ({hiddenSearchMatchesCount}টি)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="h-8 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                    >
                      সার্চ মুছুন
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <ShoppingBag className="h-8 w-8 mx-auto text-slate-300" />
                  <p className="text-sm font-medium text-slate-700">এখনো কোনো অর্ডার নেই</p>
                  <p className="text-xs">
                    কাস্টমার হোয়াটসঅ্যাপ বা মেসেঞ্জারে ফোন নম্বর ও ঠিকানা দিলেই এখানে স্বয়ংক্রিয়ভাবে অর্ডার তৈরি হয়ে যাবে।
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {filtered.map((order, orderIndex) => {
                const meta = STATUS_META[order.status];
                const isCourierOpen = editingCourierId === order.id;
                const isEditOpen = editingOrderId === order.id && editDraft !== null;
                const items = getEffectiveOrderItems(order);
                const orderWeightSummary = summarizeOrderWeight(items, products);
                const telUrl = buildTelUrl(order.phone);
                const waUrl = buildWhatsAppOrderUrl(order, shopName, products);
                const orderPhone = normalizeBdPhoneLocal(order.phone || '');
                const cleanAddress = order.address
                  ? order.address.replace(/^(?:(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address)\s*[:\-–=]?\s+)+/i, '').trim()
                  : '';

                const checkKey = getPhoneCheckKey(order.phone || '');
                const checked = checkKey.length >= 10 ? customerChecks[checkKey] : undefined;
                const isChecking = checkKey.length >= 10 ? Boolean(checkingPhones[checkKey]) : false;

                // Prioritize Steadfast ratio directly when available (falls back to combined)
                const sfLive =
                  checked?.steadfast?.available && checked.steadfast.successRate !== null
                    ? {
                        label: 'Steadfast',
                        rate: checked.steadfast.successRate,
                        delivered: checked.steadfast.delivered,
                        total: checked.steadfast.delivered + checked.steadfast.cancelled,
                        volumeHint: checked.steadfast.volumeRange || checked.steadfast.volumeBand || '',
                        level:
                          checked.steadfast.successRate >= 80 &&
                          !(checked.steadfast.cancelled >= 3 && 100 - checked.steadfast.successRate >= 20)
                            ? ('safe' as const)
                            : checked.steadfast.successRate >= 55
                              ? ('caution' as const)
                              : ('high_risk' as const),
                      }
                    : checked?.combined && checked.combined.successRate !== null
                      ? {
                          label: 'রেশিও',
                          rate: checked.combined.successRate,
                          delivered: checked.combined.totalDelivered,
                          total: checked.combined.totalDecided,
                          volumeHint: '',
                          level: checked.riskLevel,
                        }
                      : null;

                const matchedCust = customers.find(
                  (c) =>
                    (orderPhone && normalizeBdPhoneLocal(c.phone || '') === orderPhone) ||
                    (c.displayName || '').trim().toLowerCase() ===
                      (order.customerName || '').trim().toLowerCase()
                );
                const sameCustOrderCount = orders.filter((o) => {
                  if (o.status === 'cancelled') return false;
                  const op = normalizeBdPhoneLocal(o.phone || '');
                  if (orderPhone && op && op === orderPhone) return true;
                  return (
                    (o.customerName || '').trim().toLowerCase() ===
                    (order.customerName || '').trim().toLowerCase()
                  );
                }).length;
                const labels = new Set<string>(
                  Array.isArray(matchedCust?.tags) ? matchedCust!.tags : []
                );
                if (order.status !== 'cancelled' && labels.size === 0) {
                  labels.add(sameCustOrderCount >= 2 ? 'রিপিট' : 'নতুন');
                }
                if (sameCustOrderCount >= 4) labels.add('VIP');
                const labelList = Array.from(labels).slice(0, 2);

                const draftWeightSummary = isEditOpen
                  ? summarizeOrderWeight(editDraft.items, products)
                  : { totalKg: 0, totalLiters: 0, totalPcs: 0, summaryText: '' };
                const draftSubtotal = isEditOpen
                  ? Math.round(
                      editDraft.items.reduce(
                        (s, it) =>
                          s +
                          Math.max(0, Number(it.unitPrice) || 0) *
                            Math.max(0.01, Number(it.quantity) || 0),
                        0
                      )
                    )
                  : 0;
                const draftPointCalc = isEditOpen
                  ? calculatePointWholesaleDelivery({
                      items: editDraft.items,
                      products,
                      muriRatePerKg: pointMuriRate,
                      generalRatePerKg: pointGeneralRate,
                    })
                  : null;
                const draftHomeDelivery = isEditOpen && draftSubtotal > 0
                  ? computeDeliveryCharge({
                      items: editDraft.items,
                      products,
                      deliveryArea: editDraft.deliveryArea,
                      settings: {
                        deliveryInsideDhaka: insideCharge,
                        deliveryOutsideDhaka: outsideCharge,
                        knowledgeParagraph: settings?.knowledgeParagraph || '',
                      },
                    }).charge
                  : 0;
                const draftDelivery = isEditOpen
                  ? editDraft.deliveryChargeOverride.trim() !== ''
                    ? Math.max(0, Math.round(Number(editDraft.deliveryChargeOverride) || 0))
                    : editDraft.deliveryMode === 'point'
                      ? (draftPointCalc?.totalCharge ?? 0)
                      : draftHomeDelivery
                  : 0;
                const draftDiscount = isEditOpen
                  ? Math.min(draftSubtotal + draftDelivery, Math.max(0, Math.round(Number(editDraft.discount) || 0)))
                  : 0;
                const draftTotal = Math.max(0, draftSubtotal + draftDelivery - draftDiscount);
                const draftAdvance = isEditOpen
                  ? editDraft.paymentType === 'partial'
                    ? Math.min(draftTotal, Math.max(0, Math.round(Number(editDraft.advanceAmount) || 0)))
                    : computePresetAdvanceAmount(editDraft.paymentType, {
                        totalAmount: draftTotal,
                        deliveryCharge: draftDelivery,
                        currentAdvance: editDraft.advanceAmount,
                      })
                  : 0;
                const draftCourierCod = Math.max(0, draftTotal - draftAdvance);

                const isSelected = selectedIds.has(order.id);
                const isRecentBooked = recentBookedOrderId === order.id;
                const onHold = isOrderOnHold(order);
                const parcelId = getDisplayParcelId(order);

                const cardAccentClass = onHold
                  ? 'border-l-amber-500'
                  : order.status === 'pending'
                    ? 'border-l-amber-400'
                    : order.status === 'confirmed'
                      ? 'border-l-teal-500'
                      : order.status === 'shipped'
                        ? 'border-l-blue-500'
                        : order.status === 'delivered'
                          ? 'border-l-emerald-500'
                          : 'border-l-rose-400';

                const cardHeaderTintClass = onHold
                  ? 'bg-amber-100/85 border-amber-200/90'
                  : order.status === 'pending'
                    ? 'bg-amber-50/90 border-amber-200/70'
                    : order.status === 'confirmed'
                      ? 'bg-teal-50/85 border-teal-200/75'
                      : order.status === 'shipped'
                        ? 'bg-blue-50/85 border-blue-200/75'
                        : order.status === 'delivered'
                          ? 'bg-emerald-50/85 border-emerald-200/75'
                          : 'bg-rose-50/80 border-rose-200/75';

                return (
                  <article
                    key={order.id}
                    className={`overflow-hidden rounded-2xl border border-l-[4px] transition-all ${cardAccentClass} ${
                      isSelected
                        ? 'bg-teal-50/40 border-teal-400 shadow-[0_6px_18px_rgba(13,148,136,0.12)]'
                        : isRecentBooked
                          ? 'bg-white border-teal-400 ring-2 ring-teal-500/35 shadow-[0_8px_24px_rgba(13,148,136,0.14)]'
                          : sfLive?.level === 'high_risk'
                            ? 'bg-white border-rose-200 shadow-[0_1px_4px_rgba(15,23,42,0.05)] hover:border-rose-300 hover:shadow-[0_8px_20px_rgba(15,23,42,0.08)]'
                            : 'bg-white border-slate-200/90 shadow-[0_1px_4px_rgba(15,23,42,0.05)] hover:border-slate-300 hover:shadow-[0_8px_20px_rgba(15,23,42,0.08)]'
                    }`}
                  >
                    {/* Slim Semantic Header Strip with 1-Click Next-Step Shortcut */}
                    <div className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b ${cardHeaderTintClass}`}>
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOrder(order.id)}
                          aria-label={`${order.orderCode} সিলেক্ট করুন`}
                          className="h-3.5 w-3.5 accent-teal-700 rounded cursor-pointer shrink-0 mr-0.5"
                        />
                        {isCourierTab && (
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-extrabold rounded-md tabular-nums ${
                              orderIndex === 0
                                ? 'bg-slate-900 text-teal-300'
                                : 'bg-blue-100 text-blue-900 border border-blue-200'
                            }`}
                            title={
                              order.courierBookedAt
                                ? `কুরিয়ার বুক সময়: ${formatOrderDateTimeBn(order.courierBookedAt)}`
                                : 'বুকিং সিরিয়াল'
                            }
                          >
                            {orderIndex === 0 ? '#1 সর্বশেষ' : `#${orderIndex + 1}`}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopyText(order.orderCode, `ord-${order.id}`)}
                          title="ক্লিক করলে অর্ডার নম্বর কপি হবে"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/80 hover:bg-slate-200/80 border border-slate-200/90 text-xs font-extrabold tracking-tight text-slate-900 font-mono tabular-nums cursor-pointer transition-colors"
                        >
                          <span>{order.orderCode}</span>
                          {copiedKey === `ord-${order.id}` ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-2.5 w-2.5 text-slate-400" />
                          )}
                        </button>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-bold border rounded-md ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        {isRecentBooked && !isCourierTab && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold bg-slate-900 text-teal-300 rounded-md">
                            সদ্য বুক
                          </span>
                        )}
                        {onHold && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold border border-amber-300 bg-amber-100 text-amber-900 rounded-md inline-flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3 text-amber-700" />
                            হোল্ড
                          </span>
                        )}
                        {order.cancelRequested && order.status !== 'cancelled' && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold border border-rose-300 bg-rose-50 text-rose-800 rounded-md inline-flex items-center gap-0.5">
                            <AlertTriangle className="h-3 w-3" />
                            ক্যানসেল অনুরোধ
                          </span>
                        )}
                        {(isCourierTab && order.courierBookedAt
                          ? formatOrderDateTimeBn(order.courierBookedAt)
                          : formatOrderDateTimeBn(order.createdAt)) && (
                          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-600 tabular-nums ml-1">
                            <Clock className="h-3 w-3 text-slate-400" />
                            {isCourierTab && order.courierBookedAt
                              ? `বুক: ${formatOrderDateTimeBn(order.courierBookedAt)}`
                              : formatOrderDateTimeBn(order.createdAt)}
                          </span>
                        )}
                        <span className="hidden md:inline text-[10px] text-slate-500">
                          · {order.source === 'phone_notification'
                            ? 'ফোন'
                            : order.source === 'simulator'
                              ? 'টেস্ট'
                              : 'ম্যানুয়াল'}
                        </span>
                        {savedOrderId === order.id && (
                          <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-0.5">
                            <Check className="h-3 w-3" /> সেভ
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {/* Smart 1-Click Primary Next-Step Shortcut */}
                        {order.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(order.id, 'confirmed')}
                            title="এক ক্লিকে অর্ডার কনফার্ম করুন"
                            className="h-7 px-2.5 text-[11px] font-bold rounded-lg bg-teal-600 hover:bg-teal-700 text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Check className="h-3 w-3" />
                            কনফার্ম
                          </button>
                        )}
                        {order.status === 'confirmed' && (
                          <button
                            type="button"
                            onClick={() => openCourierEditor(order)}
                            title="এক ক্লিকে কুরিয়ারে পাঠানোর প্যানেল খুলুন"
                            className="h-7 px-2.5 text-[11px] font-bold rounded-lg bg-slate-900 hover:bg-slate-800 text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Truck className="h-3 w-3 text-teal-300" />
                            কুরিয়ারে পাঠান
                          </button>
                        )}
                        {order.status === 'shipped' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(order.id, 'delivered')}
                            title="এক ক্লিকে ডেলিভার্ড হিসেবে চিহ্নিত করুন"
                            className="h-7 px-2.5 text-[11px] font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Check className="h-3 w-3" />
                            ডেলিভার্ড
                          </button>
                        )}
                        {order.status === 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(order.id, 'pending')}
                            title="পেন্ডিংয়ে ফেরত আনুন"
                            className="h-7 px-2.5 text-[11px] font-bold border border-amber-300 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            ফেরত
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openFullOrderEditor(order)}
                          title="সম্পূর্ণ অর্ডার এডিট করুন"
                          aria-label="এডিট"
                          className={`h-7 w-7 border rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                            isEditOpen
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white/90 hover:bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {order.status !== 'confirmed' && (
                          <button
                            type="button"
                            onClick={() => openCourierEditor(order)}
                            title="কুরিয়ার ও ট্র্যাকিং প্যানেল"
                            aria-label="কুরিয়ার"
                            className={`h-7 w-7 border rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                              isCourierOpen
                                ? 'bg-teal-700 text-white border-teal-700'
                                : 'bg-white/90 hover:bg-white border-slate-200 text-slate-600 hover:text-teal-700'
                            }`}
                          >
                            <Truck className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <select
                          value={order.status}
                          onChange={(e) =>
                            handleStatusChange(order.id, e.target.value as OrderStatus)
                          }
                          aria-label="অর্ডার স্ট্যাটাস পরিবর্তন"
                          className="h-7 px-1.5 text-[11px] font-medium border border-slate-200 rounded-lg bg-white text-slate-800 cursor-pointer focus:outline-none focus:border-teal-600"
                        >
                          <option value="pending">পেন্ডিং</option>
                          <option value="confirmed">কনফার্মড</option>
                          <option value="shipped">কুরিয়ারে</option>
                          <option value="delivered">ডেলিভার্ড</option>
                          <option value="cancelled">বাতিল</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleDelete(order.id)}
                          title="অর্ডার মুছে ফেলুন"
                          aria-label="অর্ডার মুছে ফেলুন"
                          className="h-7 w-7 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-lg cursor-pointer transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Balanced 50/50 2-Zone Body: Left (Customer Info & Actions) | Right (Full Order Info & Total) */}
                    <div className="grid grid-cols-1 lg:grid-cols-2">
                      {/* Left Zone: Customer, Address & Instant Contact/Tracking Strip */}
                      <div className="px-4 py-3 flex flex-col justify-between gap-2.5 min-w-0">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                            <button
                              type="button"
                              onClick={() => void handleCopyText(order.customerName, `name-${order.id}`)}
                              title="ক্লিক করলে নাম কপি হবে"
                              className="inline-flex flex-wrap items-center gap-1 text-[14px] font-bold text-slate-900 hover:text-teal-700 rounded px-1 -mx-1 hover:bg-teal-50/70 transition-colors cursor-pointer text-left leading-snug"
                            >
                              <span className="break-words">{order.customerName}</span>
                              {copiedKey === `name-${order.id}` && (
                                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 py-0.2 rounded inline-flex items-center gap-0.5 shrink-0">
                                  <Check className="h-2.5 w-2.5" />
                                  কপি
                                </span>
                              )}
                            </button>

                            {orderPhone && orderPhone.length >= 10 && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (openCheckOrderId === order.id) {
                                    setOpenCheckOrderId(null);
                                  } else {
                                    setOpenCheckOrderId(order.id);
                                    void checkCustomerCourierRatio(order.phone);
                                  }
                                }}
                                title="বিস্তারিত কুরিয়ার রেশিও দেখতে ক্লিক করুন"
                                className={`h-5 px-2 rounded-full border text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer tabular-nums transition-colors ${
                                  sfLive?.level === 'safe'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                    : sfLive?.level === 'caution'
                                      ? 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                                      : sfLive?.level === 'high_risk'
                                        ? 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                                        : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                {isChecking && !checked ? (
                                  <>
                                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                    <span>SF...</span>
                                  </>
                                ) : sfLive ? (
                                  <>
                                    <span
                                      className={`h-1.5 w-1.5 rounded-full ${
                                        sfLive.level === 'safe'
                                          ? 'bg-emerald-500'
                                          : sfLive.level === 'caution'
                                            ? 'bg-amber-500'
                                            : 'bg-rose-500'
                                      }`}
                                    />
                                    <span>
                                      {sfLive.label} {sfLive.rate}%
                                      {sfLive.total > 0
                                        ? ` (${sfLive.delivered}/${sfLive.total})`
                                        : ''}
                                    </span>
                                  </>
                                ) : (
                                  <span>{checked ? 'নতুন' : 'রেশিও চেক'}</span>
                                )}
                              </button>
                            )}

                            {order.phone && (
                              <button
                                type="button"
                                onClick={() => void handleCopyText(orderPhone || order.phone, `ph-${order.id}`)}
                                title="ক্লিক করলে মোবাইল নম্বর কপি হবে"
                                className="inline-flex items-center gap-1 text-xs font-semibold font-mono text-slate-800 hover:text-teal-700 px-1.5 py-0.5 rounded-md bg-slate-100 hover:bg-teal-50 border border-slate-200/80 hover:border-teal-200 transition-colors cursor-pointer tabular-nums"
                              >
                                <span>{orderPhone || order.phone}</span>
                                {copiedKey === `ph-${order.id}` && (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                )}
                              </button>
                            )}

                            {labelList.map((tag) => (
                              <span
                                key={tag}
                                className={`px-1.5 py-0.5 text-[10px] font-medium border rounded-md ${
                                  LABEL_BADGE_CLASS[tag] ||
                                  'bg-slate-50 text-slate-600 border-slate-200'
                                }`}
                              >
                                {tag}
                              </span>
                            ))}
                          </div>

                          {cleanAddress && (
                            <button
                              type="button"
                              onClick={() => void handleCopyText(cleanAddress, `addr-${order.id}`)}
                              title="ক্লিক করলে ঠিকানা কপি হবে"
                              className="group w-full text-left flex items-start gap-1.5 text-xs text-slate-600 hover:text-teal-800 px-1 py-0.5 -mx-1 rounded-md hover:bg-teal-50/60 transition-colors cursor-pointer"
                            >
                              <MapPin className="h-3.5 w-3.5 text-slate-400 group-hover:text-teal-600 mt-0.5 shrink-0" />
                              <span className="leading-snug break-words">
                                {cleanAddress}
                                {copiedKey === `addr-${order.id}` && (
                                  <span className="ml-1.5 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 py-0.2 rounded inline-flex items-center gap-0.5 align-middle">
                                    <Check className="h-2.5 w-2.5" />
                                    কপি
                                  </span>
                                )}
                              </span>
                            </button>
                          )}
                        </div>

                        {/* Slim Quick Contact & Courier Tracking Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-100">
                          <div className="flex items-center gap-1">
                            {telUrl && (
                              <a
                                href={telUrl}
                                title="সরাসরি কল করুন"
                                className="h-6.5 px-2 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-800 inline-flex items-center gap-1 text-[11px] font-semibold transition-colors"
                              >
                                <Phone className="h-3 w-3" />
                                কল
                              </a>
                            )}
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="WhatsApp-এ অর্ডারের ডিটেইলস পাঠান"
                                className="h-6.5 px-2 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 inline-flex items-center gap-1 text-[11px] font-semibold transition-colors"
                              >
                                <MessageCircle className="h-3 w-3" />
                                WA
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyText(
                                  buildOrderInvoiceText(order, shopName, products, { plain: true }),
                                  `inv-${order.id}`
                                )
                              }
                              title="ইনভয়েস ফরম্যাটে অর্ডার ডিটেলস কপি করুন"
                              className="h-6.5 px-2 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer transition-colors"
                            >
                              {copiedKey === `inv-${order.id}` ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-600" />
                                  কপি
                                </>
                              ) : (
                                <>
                                  <FileText className="h-3 w-3 text-slate-500" />
                                  ইনভয়েস
                                </>
                              )}
                            </button>
                          </div>

                          {(order.courierName || order.trackingCode || order.consignmentId || order.courierStatus) && (
                            <div className="flex flex-wrap items-center gap-1 text-[10px]">
                              {parcelId ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyText(parcelId, `cn-${order.id}`)}
                                    title="ক্লিক করলে পার্সেল ID কপি হবে"
                                    className="h-6.5 inline-flex items-center gap-1 px-2 rounded-md bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-900 font-bold tabular-nums cursor-pointer"
                                  >
                                    <Truck className="h-3 w-3 text-blue-600" />
                                    <span>#{parcelId}</span>
                                    {copiedKey === `cn-${order.id}` && (
                                      <Check className="h-3 w-3 text-emerald-600" />
                                    )}
                                  </button>
                                  {order.status !== 'delivered' && order.status !== 'cancelled' && (
                                    <button
                                      type="button"
                                      disabled={syncingOrderId === order.id}
                                      onClick={() => void handleSyncOrderTracking(order)}
                                      title="লাইভ কুরিয়ার স্ট্যাটাস আপডেট করুন"
                                      className="h-6.5 w-6.5 inline-flex items-center justify-center rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer disabled:opacity-60"
                                    >
                                      <RefreshCw className={`h-3 w-3 ${syncingOrderId === order.id ? 'animate-spin' : ''}`} />
                                    </button>
                                  )}
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={syncingOrderId === order.id}
                                  onClick={() => void handleSyncOrderTracking(order)}
                                  className="h-6.5 inline-flex items-center gap-1 px-2 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-bold cursor-pointer disabled:opacity-60"
                                >
                                  <RefreshCw className={`h-3 w-3 ${syncingOrderId === order.id ? 'animate-spin' : ''}`} />
                                  {syncingOrderId === order.id ? '...' : 'ID আনুন'}
                                </button>
                              )}
                              {order.courierStatus && (
                                <span className="text-slate-600 font-medium break-words">
                                  {order.courierStatus}
                                </span>
                              )}
                              {resetConfirmOrderId === order.id ? (
                                <span className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-md px-1.5 py-0.5">
                                  <button
                                    type="button"
                                    disabled={resettingCourierId === order.id}
                                    onClick={() => void handleResetCourierOrder(order)}
                                    className="px-1.5 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-semibold cursor-pointer disabled:opacity-60"
                                  >
                                    {resettingCourierId === order.id ? '...' : 'রিসেট'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setResetConfirmOrderId(null)}
                                    className="px-1 py-0.5 bg-white text-slate-600 border border-slate-200 rounded text-[10px] cursor-pointer"
                                  >
                                    না
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setResetConfirmOrderId(order.id)}
                                  title="কুরিয়ারের মার্ক সরিয়ে নতুন অর্ডারে ফেরত আনুন"
                                  className="h-6.5 w-6.5 inline-flex items-center justify-center rounded-md bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 cursor-pointer"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right Zone: Full Order Details (No Truncation) + Subtotal Breakdown + Obsidian Total */}
                      <div className="px-4 py-3 bg-slate-50/90 border-t lg:border-t-0 lg:border-l border-slate-200/80 flex flex-col justify-between gap-2.5 min-w-0">
                        <div className="space-y-1.5 text-xs">
                          {items.map((it, idx) => {
                            const unit = resolveOrderItemUnit(it, products);
                            const qtyLabel = formatOrderItemQty(it.quantity, unit);
                            const lineTotal = Math.round(
                              Math.max(0, Number(it.unitPrice) || 0) *
                                Math.max(0.01, Number(it.quantity) || 0)
                            );
                            return (
                              <div key={idx} className="flex items-start justify-between gap-2.5">
                                <span className="min-w-0 flex-1 text-slate-700 leading-snug break-words">
                                  <span className="font-semibold text-slate-900">{it.productName}</span>
                                  <span className="ml-1.5 inline-block text-[10px] font-bold text-teal-800 bg-teal-50 border border-teal-200/80 rounded px-1.5 py-0.2 whitespace-nowrap align-middle">
                                    {qtyLabel}
                                  </span>
                                </span>
                                {lineTotal > 0 && (
                                  <span className="text-slate-900 font-bold tabular-nums shrink-0 text-xs pt-0.5">
                                    ৳{lineTotal}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {(() => {
                          const itemsSubtotal = items.reduce(
                            (sum, it) =>
                              sum +
                              Math.round(
                                Math.max(0, Number(it.unitPrice) || 0) *
                                  Math.max(0.01, Number(it.quantity) || 0)
                              ),
                            0
                          );
                          return (
                            <div className="space-y-1.5 pt-2 border-t border-slate-200/80">
                              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-slate-600 tabular-nums">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                  {itemsSubtotal > 0 && (
                                    <span>পণ্য <strong className="text-slate-800">৳{itemsSubtotal}</strong></span>
                                  )}
                                  <span className="text-slate-300">·</span>
                                  <span>
                                    {order.deliveryCharge === 0
                                      ? 'ফ্রি ডেলিভারি'
                                      : `ডেলিভারি ৳${order.deliveryCharge}`}
                                    {order.deliveryArea === 'inside_dhaka'
                                      ? ' (ঢাকার ভেতরে)'
                                      : order.deliveryArea === 'outside_dhaka'
                                        ? ' (ঢাকার বাইরে)'
                                        : ''}
                                  </span>
                                  {(order.discount || 0) > 0 && (
                                    <>
                                      <span className="text-slate-300">·</span>
                                      <span className="text-emerald-700 font-semibold">ছাড় -৳{order.discount}</span>
                                    </>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {order.courierDeliveryType === 'point' && (
                                    <span className="px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-semibold">
                                      পয়েন্ট / পাইকারি
                                    </span>
                                  )}
                                  {orderWeightSummary.summaryText && (
                                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[10px] font-semibold">
                                      ওজন: {orderWeightSummary.summaryText}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {order.totalAmount > 0 && (() => {
                                const cardPmt = resolveOrderPaymentBreakdown({
                                  totalAmount: order.totalAmount,
                                  deliveryCharge: order.deliveryCharge,
                                  advanceAmount: order.advanceAmount,
                                  paymentType: order.paymentType,
                                  paymentMethod: order.paymentMethod,
                                  codAmount: order.codAmount,
                                });
                                return (
                                    <div className="bg-slate-900 text-white rounded-xl px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-[11px] font-medium text-slate-300">মোট বিল</span>
                                        {cardPmt.advanceAmount > 0 && (
                                          <>
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 text-[10px] font-semibold">
                                              অ্যাডভান্স ৳{cardPmt.advanceAmount}
                                              {cardPmt.paymentMethod !== 'cod'
                                                ? ` · ${PAYMENT_METHOD_LABELS_BN[cardPmt.paymentMethod]}`
                                                : ''}
                                            </span>
                                            <span
                                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                                cardPmt.isFullPrepaid
                                                  ? 'bg-emerald-400 text-slate-950 border-emerald-300'
                                                  : 'bg-amber-400/20 text-amber-200 border-amber-400/35'
                                              }`}
                                            >
                                              {cardPmt.isFullPrepaid
                                                ? 'ফুল পেমেন্ট · কুরিয়ার ৳0'
                                                : `বাকি ৳${cardPmt.codAmount}`}
                                            </span>
                                          </>
                                        )}
                                      </div>
                                      <span className="text-base font-extrabold text-white">৳{order.totalAmount}</span>
                                    </div>
                                );
                              })()}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Expandable panels & contextual alerts (full card width, zero height when closed) */}
                    {(openCheckOrderId === order.id && !isCourierOpen) ||
                    order.modificationNote ||
                    order.customerProblem ||
                    order.notes ||
                    onHold ||
                    (order.status === 'cancelled' && order.courierHoldReason) ||
                    (order.cancelRequested && order.status !== 'cancelled') ||
                    isEditOpen ||
                    isCourierOpen ? (
                    <div className="px-3.5 pb-3 pt-2.5 border-t border-slate-100 space-y-2.5">
                    {openCheckOrderId === order.id && !isCourierOpen && (
                      <div className="max-w-2xl">{renderCustomerRiskCard(order)}</div>
                    )}

                    {(order.modificationNote || order.customerProblem || order.notes) && (
                      <div className="flex flex-wrap gap-2 text-[11px]">
                        {order.modificationNote && (
                          <p className="text-sky-900 bg-sky-50 border border-sky-200 rounded-lg px-2.5 py-1">
                            আপডেট: {order.modificationNote}
                          </p>
                        )}
                        {order.customerProblem && (
                          <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                            নোট: {order.customerProblem}
                          </p>
                        )}
                        {order.notes && (
                          <p className="text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1">
                            {order.notes}
                          </p>
                        )}
                      </div>
                    )}

                    {onHold && (
                      <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
                            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                            কুরিয়ার পার্সেল হোল্ড / ডেলিভারি সমস্যা
                            {order.courierStatus ? ` · ${order.courierStatus}` : ''}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={syncingOrderId === order.id}
                              onClick={() => void handleSyncOrderTracking(order)}
                              className="h-7 px-2.5 rounded-md bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              <RefreshCw className={`h-3 w-3 ${syncingOrderId === order.id ? 'animate-spin' : ''}`} />
                              {syncingOrderId === order.id ? 'আপডেট হচ্ছে...' : 'স্ট্যাটাস চেক'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleOrderPatch(order.id, {
                                  courierHold: false,
                                  courierHoldReason: '',
                                })
                              }
                              className="h-7 px-2.5 rounded-md bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 text-[11px] font-medium cursor-pointer"
                            >
                              সমাধান হয়েছে
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-amber-900 leading-relaxed">
                          সমস্যা: {order.courierHoldReason || 'কুরিয়ারে পার্সেলটি হোল্ডে আছে — কাস্টমার বা কুরিয়ার হাবে যোগাযোগ করে সমস্যা যাচাই করুন।'}
                        </p>
                      </div>
                    )}

                    {order.status === 'cancelled' && order.courierHoldReason && (
                      <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900">
                        কুরিয়ার রিটার্ন / ক্যানসেল কারণ: {order.courierHoldReason}
                      </div>
                    )}

                    {order.cancelRequested && order.status !== 'cancelled' && (
                      <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl space-y-2 max-w-xl">
                        <p className="text-xs font-medium text-rose-900 flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          কাস্টমার ক্যানসেল অনুরোধ করেছেন
                          {order.cancelReason ? `: "${order.cancelReason}"` : ''}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleOrderPatch(order.id, {
                                cancelRequested: false,
                                cancelReason: '',
                              })
                            }
                            className="h-7 px-2.5 rounded-md bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 text-[11px] font-medium cursor-pointer"
                          >
                            অর্ডার বহাল রাখুন
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleOrderPatch(order.id, {
                                status: 'cancelled',
                                cancelRequested: false,
                                cancelReason: '',
                              })
                            }
                            className="h-7 px-2.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-medium cursor-pointer"
                          >
                            ক্যানসেল নিশ্চিত করুন
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Full Order Editor (customer details + multi-product dropdown + auto delivery/total + problem notes) */}
                    {isEditOpen && (
                      <div className="p-4 bg-slate-50 border border-teal-200 rounded-xl space-y-4">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-semibold text-slate-900">
                            {order.orderCode} — সম্পূর্ণ অর্ডার এডিট করুন
                          </h4>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingOrderId(null);
                              setEditDraft(null);
                            }}
                            className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                          >
                            বন্ধ করুন
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <input
                            type="text"
                            placeholder="কাস্টমারের নাম"
                            value={editDraft.customerName}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, customerName: e.target.value })
                            }
                            className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                          <input
                            type="text"
                            placeholder="মোবাইল নম্বর"
                            value={editDraft.phone}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, phone: e.target.value })
                            }
                            className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                          <select
                            value={editDraft.status}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                status: e.target.value as OrderStatus,
                              })
                            }
                            className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                          >
                            <option value="pending">নতুন / পেন্ডিং (ফিরিয়ে আনুন)</option>
                            <option value="confirmed">কনফার্মড</option>
                            <option value="shipped">কুরিয়ারে / পথে</option>
                            <option value="delivered">ডেলিভার্ড</option>
                            <option value="cancelled">বাতিল</option>
                          </select>
                          <input
                            type="text"
                            placeholder="পূর্ণ ঠিকানা"
                            value={editDraft.address}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, address: e.target.value })
                            }
                            className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs sm:col-span-2"
                          />
                          <select
                            value={editDraft.deliveryArea}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                deliveryArea: e.target.value as 'inside_dhaka' | 'outside_dhaka',
                              })
                            }
                            className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                          >
                            <option value="inside_dhaka">ঢাকার ভেতরে (৳{insideCharge})</option>
                            <option value="outside_dhaka">ঢাকার বাইরে (৳{outsideCharge})</option>
                          </select>
                        </div>

                        {/* Product items editor */}
                        <div className="space-y-2 pt-2 border-t border-slate-200">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-800">
                              অর্ডারের পণ্যসমূহ ({editDraft.items.length}টি)
                            </p>
                            {draftWeightSummary.summaryText && (
                              <span className="px-2 py-0.5 text-[11px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 rounded-md tabular-nums">
                                মোট ওজন: {draftWeightSummary.summaryText}
                              </span>
                            )}
                          </div>

                          <div className="hidden sm:grid grid-cols-12 gap-2 px-2 text-[11px] font-medium text-slate-500">
                            <span className="col-span-5">পণ্যের নাম</span>
                            <span className="col-span-2">পরিমাণ / ওজন</span>
                            <span className="col-span-2">দর (৳/একক)</span>
                            <span className="col-span-2 text-right">মোট</span>
                            <span className="col-span-1" />
                          </div>

                          <div className="space-y-2">
                            {editDraft.items.map((it, idx) => {
                              const unit = resolveOrderItemUnit(it, products);
                              const unitLabel = getOrderUnitLabelBn(unit);
                              const lineTotal = Math.round(
                                Math.max(0, Number(it.unitPrice) || 0) *
                                  Math.max(0.01, Number(it.quantity) || 0)
                              );
                              return (
                                <div
                                  key={idx}
                                  className="grid grid-cols-12 gap-2 items-center bg-white border border-slate-200 rounded-lg p-2"
                                >
                                  <input
                                    type="text"
                                    value={it.productName}
                                    onChange={(e) =>
                                      updateDraftItem(idx, { productName: e.target.value })
                                    }
                                    className="col-span-12 sm:col-span-5 h-8 px-2 text-xs border border-slate-200 rounded"
                                    placeholder="পণ্যের নাম"
                                  />
                                  <div className="col-span-5 sm:col-span-2 flex items-center gap-1">
                                    <input
                                      type="number"
                                      step="any"
                                      min={0.01}
                                      max={999}
                                      value={it.quantity}
                                      onChange={(e) =>
                                        updateDraftItem(idx, {
                                          quantity: Math.max(0.01, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full h-8 px-2 text-xs border border-slate-200 rounded tabular-nums"
                                      placeholder="পরিমাণ"
                                      title={`পরিমাণ (${unitLabel})`}
                                    />
                                    <span className="text-[11px] font-medium text-slate-600 shrink-0">
                                      {unitLabel}
                                    </span>
                                  </div>
                                  <div className="col-span-4 sm:col-span-2 flex items-center gap-1">
                                    <span className="text-[11px] text-slate-400">৳</span>
                                    <input
                                      type="number"
                                      min={0}
                                      step="any"
                                      value={it.unitPrice}
                                      onChange={(e) =>
                                        updateDraftItem(idx, {
                                          unitPrice: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full h-8 px-2 text-xs border border-slate-200 rounded tabular-nums"
                                      placeholder="দর"
                                      title={`দর (৳/${unitLabel})`}
                                    />
                                  </div>
                                  <div className="col-span-2 sm:col-span-2 text-right text-xs font-semibold text-slate-900 tabular-nums">
                                    ৳{lineTotal}
                                  </div>
                                  <div className="col-span-1 flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => removeDraftItem(idx)}
                                      className="p-1.5 text-red-500 hover:bg-red-50 rounded cursor-pointer"
                                      title="পণ্য বাদ দিন"
                                      aria-label="পণ্য বাদ দিন"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Add another product from catalog dropdown (no default selection, shows kg/variant options) */}
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {products.length > 0 && (
                              <>
                                <select
                                  value={editDraft.selectedProductToAdd}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val) handleAddProductToDraftByKey(val);
                                  }}
                                  className="flex-1 min-w-[220px] h-9 px-3 bg-white border border-teal-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-teal-600"
                                >
                                  <option value="">+ পণ্য ও ওজন নির্বাচন করুন (অটো যোগ হবে)...</option>
                                  {productAddOptions.map((opt) => (
                                    <option key={opt.key} value={opt.key}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={handleAddCustomItemToDraft}
                              className="h-9 px-3 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                            >
                              + কাস্টম পণ্য
                            </button>
                          </div>
                        </div>

                        {/* Delivery Mode inside Edit Order */}
                        <div className="p-2.5 bg-white border border-slate-200 rounded-xl space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-700">
                              ডেলিভারির ধরন ও চার্জ
                            </span>
                            <div className="inline-flex p-0.5 bg-slate-100 rounded-lg text-[11px]">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditDraft({
                                    ...editDraft,
                                    deliveryMode: 'home',
                                    courierDeliveryType: 'home',
                                    deliveryChargeOverride: '',
                                  })
                                }
                                className={`h-6 px-2.5 rounded-md font-medium cursor-pointer ${
                                  editDraft.deliveryMode === 'home'
                                    ? 'bg-white text-slate-900 shadow-xs'
                                    : 'text-slate-600'
                                }`}
                              >
                                হোম
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditDraft({
                                    ...editDraft,
                                    deliveryMode: 'point',
                                    courierDeliveryType: 'point',
                                    deliveryChargeOverride: '',
                                  })
                                }
                                className={`h-6 px-2.5 rounded-md font-medium cursor-pointer ${
                                  editDraft.deliveryMode === 'point'
                                    ? 'bg-teal-700 text-white shadow-xs'
                                    : 'text-slate-600'
                                }`}
                              >
                                পয়েন্ট / পাইকারি
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditDraft({
                                    ...editDraft,
                                    deliveryMode: 'custom',
                                    deliveryChargeOverride:
                                      editDraft.deliveryChargeOverride || String(draftDelivery),
                                  })
                                }
                                className={`h-6 px-2.5 rounded-md font-medium cursor-pointer ${
                                  editDraft.deliveryMode === 'custom'
                                    ? 'bg-indigo-600 text-white shadow-xs'
                                    : 'text-slate-600'
                                }`}
                              >
                                কাস্টম
                              </button>
                            </div>
                          </div>
                          {editDraft.deliveryMode === 'point' && draftPointCalc?.breakdownText && (
                            <p className="text-[11px] text-teal-900 bg-teal-50/70 border border-teal-100 rounded-md px-2 py-1 tabular-nums">
                              হিসাব: {draftPointCalc.breakdownText}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <label className="inline-flex items-center gap-1 font-medium text-slate-700">
                              <span>ডেলিভারি চার্জ: ৳</span>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={
                                  editDraft.deliveryChargeOverride !== ''
                                    ? editDraft.deliveryChargeOverride
                                    : draftDelivery
                                }
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    deliveryChargeOverride: e.target.value,
                                  })
                                }
                                className="w-20 h-7 px-2 bg-slate-50 border border-slate-200 rounded-md text-xs font-semibold tabular-nums"
                              />
                            </label>
                            {editDraft.deliveryChargeOverride !== '' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditDraft({ ...editDraft, deliveryChargeOverride: '' })
                                }
                                className="text-[11px] text-teal-700 hover:underline cursor-pointer"
                              >
                                অটো করুন
                              </button>
                            )}
                            {QUICK_DELIVERY_PRESETS.map((amt) => (
                              <button
                                key={amt}
                                type="button"
                                onClick={() =>
                                  setEditDraft({
                                    ...editDraft,
                                    deliveryChargeOverride: String(amt),
                                  })
                                }
                                className="h-6 px-2 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-medium text-slate-700 cursor-pointer tabular-nums"
                              >
                                {amt === 0 ? 'ফ্রি' : `৳${amt}`}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200">
                          <textarea
                            rows={2}
                            placeholder="কাস্টমারের সমস্যার বিস্তারিত / বিশেষ অনুরোধ (যেমন: সাইজ পরিবর্তন, ডেলিভারি সময়)"
                            value={editDraft.customerProblem}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, customerProblem: e.target.value })
                            }
                            className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                          <textarea
                            rows={2}
                            placeholder="অভ্যন্তরীণ নোট"
                            value={editDraft.notes}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, notes: e.target.value })
                            }
                            className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                        </div>

                        {/* Simple Advance & Remaining Courier Bill inside Full Edit */}
                        {(() => {
                          const editDue = formatDueBreakdownText({
                            total: draftTotal,
                            delivery: draftDelivery,
                            advance: draftAdvance,
                          });
                          return (
                            <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex flex-wrap items-center gap-2">
                                  <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                    <span>অ্যাডভান্স জমা</span>
                                    <span className="text-emerald-700">৳</span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={draftTotal}
                                      placeholder="0"
                                      value={draftAdvance > 0 ? draftAdvance : ''}
                                      onChange={(e) => {
                                        const raw = Math.min(
                                          draftTotal,
                                          Math.max(0, Math.round(Number(e.target.value) || 0))
                                        );
                                        setEditDraft({
                                          ...editDraft,
                                          paymentType: inferPaymentType({
                                            totalAmount: draftTotal,
                                            advanceAmount: raw,
                                            deliveryCharge: draftDelivery,
                                          }),
                                          advanceAmount: raw,
                                        });
                                      }}
                                      className="w-24 h-8 px-2 bg-emerald-50 border border-emerald-300 rounded-md text-xs font-bold text-emerald-900 placeholder:text-slate-400 tabular-nums"
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditDraft({
                                        ...editDraft,
                                        paymentType: 'full_prepaid',
                                        advanceAmount: draftTotal,
                                      })
                                    }
                                    className={`h-8 px-3 rounded-md text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap ${
                                      editDue.isFullPaid
                                        ? 'bg-emerald-600 border-emerald-600 text-white'
                                        : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                    }`}
                                  >
                                    ফুল পেমেন্ট (৳0)
                                  </button>
                                  {draftAdvance > 0 && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditDraft({
                                            ...editDraft,
                                            paymentType: 'cod',
                                            advanceAmount: 0,
                                          })
                                        }
                                        className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                                      >
                                        0 করুন
                                      </button>
                                      <select
                                        value={editDraft.paymentMethod}
                                        onChange={(e) =>
                                          setEditDraft({
                                            ...editDraft,
                                            paymentMethod: e.target.value as OrderPaymentMethod,
                                          })
                                        }
                                        className="h-8 px-2 bg-slate-50 border border-slate-200 rounded-md text-xs font-medium"
                                      >
                                        {(['bkash', 'nagad', 'rocket', 'bank', 'cash'] as OrderPaymentMethod[]).map((m) => (
                                          <option key={m} value={m}>
                                            {PAYMENT_METHOD_LABELS_BN[m]}
                                          </option>
                                        ))}
                                      </select>
                                    </>
                                  )}
                                </div>
                                <span
                                  className={`font-bold tabular-nums px-2.5 py-1 rounded-md border ${
                                    editDue.isFullPaid
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                      : 'bg-amber-50 border-amber-200 text-amber-900'
                                  }`}
                                >
                                  {editDue.isFullPaid
                                    ? 'ফুল পেমেন্ট · কুরিয়ারে ৳0'
                                    : `${editDue.label} (কুরিয়ারে যাবে)`}
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700 tabular-nums">
                            {draftWeightSummary.summaryText && (
                              <span className="font-semibold text-teal-800">
                                ওজন: {draftWeightSummary.summaryText}
                              </span>
                            )}
                            <span>
                              সাবটোটাল: <strong>৳{draftSubtotal}</strong> + ডেলিভারি:{' '}
                              <strong>৳{draftDelivery}</strong>
                            </span>
                            <label className="inline-flex items-center gap-1 text-rose-700">
                              <span>− ডিসকাউন্ট: ৳</span>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={editDraft.discount || 0}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    discount: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-20 h-7 px-2 bg-white border border-rose-200 rounded-md text-xs font-semibold text-rose-700 tabular-nums"
                              />
                            </label>
                            <span className="text-sm font-bold text-teal-800">
                              = মোট ৳{draftTotal}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => handleSaveFullEdit(order)}
                            className="h-9 px-4 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                          >
                            {savingEdit ? 'সেভ হচ্ছে...' : 'পরিবর্তন সেভ করুন'}
                          </button>
                        </div>
                      </div>
                    )}

                    {isCourierOpen && (() => {
                      const phoneKeyForPanel = getPhoneCheckKey(order.phone || '');
                      const panelCheck = phoneKeyForPanel ? customerChecks[phoneKeyForPanel] : undefined;
                      const panelChecking = Boolean(phoneKeyForPanel && checkingPhones[phoneKeyForPanel]);
                      const hasSavedCourier = Boolean(
                        order.courierName?.trim() || order.consignmentId?.trim() || order.trackingCode?.trim()
                      );
                      const isManualEditOpen = showManualCourierEditId === order.id;
                      const savedDeliveryLabel =
                        order.courierDeliveryType === 'point' ||
                        /পয়েন্ট ডেলিভারি|পয়েন্ট ডেলিভারি|point delivery/i.test(String(order.courierStatus || ''))
                          ? 'পয়েন্ট ডেলিভারি'
                          : order.courierDeliveryType === 'home'
                            ? 'হোম ডেলিভারি'
                            : '';

                      return (
                      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                        {panelCheck || panelChecking ? (
                          renderCustomerRiskCard(order)
                        ) : phoneKeyForPanel.length >= 10 ? (
                          <div className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex items-center gap-2 text-xs text-slate-600">
                              <ShieldQuestion className="h-4 w-4 text-slate-400 shrink-0" />
                              <span>কাস্টমার কুরিয়ার রেশিও ({phoneKeyForPanel})</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => void checkCustomerCourierRatio(order.phone)}
                              className="h-7 px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              ১-ক্লিকে রেশিও চেক
                            </button>
                          </div>
                        ) : null}
                        {panelCheck?.riskLevel === 'high_risk' && (
                          <div className="p-2.5 rounded-lg bg-rose-100 border border-rose-300 text-xs text-rose-900 font-semibold flex items-center gap-2">
                            <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0" />
                            সতর্কতা: এই কাস্টমারের ক্যানসেল রেশিও অনেক বেশি! ডেলিভারি চার্জ অগ্রিম নিয়ে পাঠানোর আগে যাচাই করুন।
                          </div>
                        )}
                        {/* Simple Advance & Remaining Courier Entry Strip */}
                        {(() => {
                          const dispPmt = resolveOrderDispatchPayment(order);
                          const dispDraftMethod =
                            dispatchPaymentDraft && dispatchPaymentDraft.orderId === order.id
                              ? dispatchPaymentDraft.paymentMethod
                              : dispPmt.paymentMethod !== 'cod'
                                ? dispPmt.paymentMethod
                                : 'bkash';
                          const dispDue = formatDueBreakdownText({
                            total: order.totalAmount || 0,
                            delivery: order.deliveryCharge || 0,
                            advance: dispPmt.advanceAmount,
                          });
                          const savedAdv = resolveOrderPaymentBreakdown({
                            totalAmount: order.totalAmount || 0,
                            deliveryCharge: order.deliveryCharge || 0,
                            advanceAmount: order.advanceAmount,
                            paymentType: order.paymentType,
                            paymentMethod: order.paymentMethod,
                            codAmount: order.codAmount,
                          });
                          const isDirty =
                            dispPmt.advanceAmount !== savedAdv.advanceAmount ||
                            dispPmt.paymentMethod !== savedAdv.paymentMethod;
                          return (
                            <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex flex-wrap items-center gap-2">
                                  <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                    <span>অ্যাডভান্স জমা</span>
                                    <span className="text-emerald-700">৳</span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={order.totalAmount || 0}
                                      placeholder="0"
                                      value={dispPmt.advanceAmount > 0 ? dispPmt.advanceAmount : ''}
                                      onChange={(e) => {
                                        const total = Math.max(0, Math.round(order.totalAmount || 0));
                                        const raw = Math.min(
                                          total,
                                          Math.max(0, Math.round(Number(e.target.value) || 0))
                                        );
                                        setDispatchPaymentDraft({
                                          orderId: order.id,
                                          paymentType: inferPaymentType({
                                            totalAmount: total,
                                            advanceAmount: raw,
                                            deliveryCharge: order.deliveryCharge || 0,
                                          }),
                                          paymentMethod: dispDraftMethod,
                                          advanceAmount: raw,
                                        });
                                      }}
                                      className="w-24 h-8 px-2 bg-emerald-50 border border-emerald-300 rounded-md text-xs font-bold text-emerald-900 placeholder:text-slate-400 tabular-nums"
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDispatchPaymentDraft({
                                        orderId: order.id,
                                        paymentType: 'full_prepaid',
                                        paymentMethod: dispDraftMethod,
                                        advanceAmount: Math.max(0, Math.round(order.totalAmount || 0)),
                                      })
                                    }
                                    className={`h-8 px-3 rounded-md text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap ${
                                      dispDue.isFullPaid
                                        ? 'bg-emerald-600 border-emerald-600 text-white'
                                        : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                    }`}
                                  >
                                    ফুল পেমেন্ট (৳0)
                                  </button>
                                  {dispPmt.advanceAmount > 0 && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDispatchPaymentDraft({
                                            orderId: order.id,
                                            paymentType: 'cod',
                                            paymentMethod: dispDraftMethod,
                                            advanceAmount: 0,
                                          })
                                        }
                                        className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                                      >
                                        0 করুন
                                      </button>
                                      <div className="flex items-center gap-1 flex-wrap">
                                        {(['bkash', 'nagad', 'rocket', 'bank', 'cash'] as OrderPaymentMethod[]).map((m) => (
                                          <button
                                            key={m}
                                            type="button"
                                            onClick={() =>
                                              setDispatchPaymentDraft({
                                                orderId: order.id,
                                                paymentType: dispPmt.paymentType,
                                                paymentMethod: m,
                                                advanceAmount: dispPmt.advanceAmount,
                                              })
                                            }
                                            className={`h-7 px-2 rounded text-[11px] font-medium border cursor-pointer ${
                                              dispDraftMethod === m
                                                ? 'bg-slate-900 border-slate-900 text-white font-semibold'
                                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                                            }`}
                                          >
                                            {PAYMENT_METHOD_LABELS_BN[m]}
                                          </button>
                                        ))}
                                      </div>
                                    </>
                                  )}
                                  {isDirty && (
                                    <button
                                      type="button"
                                      disabled={savingDispatchPaymentId === order.id}
                                      onClick={() => void handleSaveDispatchPayment(order)}
                                      className="h-8 px-3 rounded-md bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                                    >
                                      {savingDispatchPaymentId === order.id ? 'সেভ হচ্ছে...' : 'সেভ করুন'}
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div
                                className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 tabular-nums ${
                                  dispDue.isFullPaid
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                    : 'bg-amber-50/80 border-amber-200 text-amber-950'
                                }`}
                              >
                                <span className="font-medium">
                                  {dispDue.isFullPaid
                                    ? `মোট ৳${order.totalAmount || 0} (পুরো টাকা পেইড) · কাস্টমারের থেকে কোনো টাকা নিতে হবে না`
                                    : `মোট ৳${order.totalAmount || 0} (পণ্য ৳${dispDue.productTotal} + ডেলিভারি ৳${order.deliveryCharge || 0})${
                                        dispPmt.advanceAmount > 0
                                          ? ` − অ্যাডভান্স ৳${dispPmt.advanceAmount} (${PAYMENT_METHOD_LABELS_BN[dispDraftMethod]}) → ${dispDue.label}`
                                          : ''
                                      }`}
                                </span>
                                <span className="text-sm font-extrabold whitespace-nowrap">
                                  কুরিয়ারে যাবে: ৳{dispDue.remaining}
                                </span>
                              </div>
                              {hasSavedCourier && isDirty && (
                                <p className="text-[11px] text-amber-800">
                                  এই অর্ডারটি আগেই কুরিয়ারে বুক হয়েছে — এখানে সেভ করলে হিসাব ঠিক থাকবে, তবে কুরিয়ার পোর্টালেও টাকা আপডেট করে নিন।
                                </p>
                              )}
                            </div>
                          );
                        })()}
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-800">এক ক্লিকে কুরিয়ার API:</span>
                            <select
                              value={dispatchProvider}
                              onChange={(e) =>
                                setDispatchProvider(e.target.value as 'steadfast' | 'pathao' | 'redx')
                              }
                              className="h-8 px-2.5 bg-white border border-slate-200 rounded-md text-xs"
                            >
                              <option value="steadfast">Steadfast</option>
                              <option value="pathao">Pathao</option>
                              <option value="redx">RedX</option>
                            </select>
                            <div
                              role="group"
                              aria-label="ডেলিভারির ধরন নির্বাচন করুন"
                              className="inline-flex p-0.5 bg-slate-200/80 rounded-lg"
                            >
                              <button
                                type="button"
                                onClick={() => setDispatchDeliveryType('home')}
                                className={`h-7 px-2.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                                  dispatchDeliveryType === 'home'
                                    ? 'bg-white text-slate-900 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                হোম ডেলিভারি
                              </button>
                              <button
                                type="button"
                                onClick={() => setDispatchDeliveryType('point')}
                                className={`h-7 px-2.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                                  dispatchDeliveryType === 'point'
                                    ? 'bg-amber-500 text-white shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                পয়েন্ট ডেলিভারি
                              </button>
                            </div>
                            <button
                              type="button"
                              disabled={dispatchingOrderId === order.id}
                              onClick={() => handleDispatchToCourierApi(order)}
                              className="h-8 px-3 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Truck className="h-3.5 w-3.5" />
                              {dispatchingOrderId === order.id
                                ? 'পাঠানো ও সেভ হচ্ছে...'
                                : dispatchDeliveryType === 'point'
                                  ? `পয়েন্ট ডেলিভারিতে পাঠান (COD ৳${resolveOrderDispatchPayment(order).codAmount})`
                                  : `হোম ডেলিভারিতে পাঠান (COD ৳${resolveOrderDispatchPayment(order).codAmount})`}
                            </button>
                          </div>
                          {hasSavedCourier && (
                            <button
                              type="button"
                              disabled={syncingOrderId === order.id}
                              onClick={() => handleSyncOrderTracking(order)}
                              className="h-8 px-3 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw className={`h-3.5 w-3.5 ${syncingOrderId === order.id ? 'animate-spin' : ''}`} />
                              {syncingOrderId === order.id ? 'আপডেট হচ্ছে...' : 'ট্র্যাকিং সিঙ্ক'}
                            </button>
                          )}
                        </div>
                        {courierActionMsg?.id === order.id && (
                          <div
                            className={`text-xs p-2 rounded-md border flex flex-wrap items-center justify-between gap-2 ${
                              courierActionMsg.isError
                                ? 'bg-red-50 border-red-200 text-red-800'
                                : 'bg-teal-50 border-teal-200 text-teal-800'
                            }`}
                          >
                            <span>{courierActionMsg.text}</span>
                            {!courierActionMsg.isError && order.status === 'shipped' && filter !== 'shipped' && (
                              <button
                                type="button"
                                onClick={jumpToShippedOrders}
                                className="h-6 px-2 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold rounded cursor-pointer whitespace-nowrap"
                              >
                                কুরিয়ারে দেখুন
                              </button>
                            )}
                          </div>
                        )}
                        {hasSavedCourier && !isManualEditOpen && (
                          <div className="p-2.5 bg-emerald-50/80 border border-emerald-200 rounded-lg flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-semibold">
                                <Check className="h-3 w-3" />
                                অটো সেভ হয়েছে
                              </span>
                              {order.courierName && (
                                <span className="font-bold text-slate-900">{order.courierName}</span>
                              )}
                              {(() => {
                                const savedPmt = resolveOrderPaymentBreakdown({
                                  totalAmount: order.totalAmount || 0,
                                  deliveryCharge: order.deliveryCharge || 0,
                                  advanceAmount: order.advanceAmount,
                                  paymentType: order.paymentType,
                                  paymentMethod: order.paymentMethod,
                                  codAmount: order.codAmount,
                                });
                                return (
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold border tabular-nums ${
                                      savedPmt.codAmount === 0 && (order.totalAmount || 0) > 0
                                        ? 'bg-emerald-100 border-emerald-300 text-emerald-900'
                                        : 'bg-white border-amber-200 text-amber-900'
                                    }`}
                                  >
                                    {savedPmt.codAmount === 0 && (order.totalAmount || 0) > 0
                                      ? 'COD ৳0 (ফুল পেইড)'
                                      : `COD ৳${savedPmt.codAmount}`}
                                  </span>
                                );
                              })()}
                              {savedDeliveryLabel && (
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                    savedDeliveryLabel === 'পয়েন্ট ডেলিভারি'
                                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                                      : 'bg-white border-slate-200 text-slate-700'
                                  }`}
                                >
                                  {savedDeliveryLabel}
                                </span>
                              )}
                              {order.consignmentId && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyText(order.consignmentId!, `panel-cid-${order.id}`)
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-blue-200 text-blue-900 font-semibold tabular-nums hover:bg-blue-50 cursor-pointer"
                                  title="পার্সেল ID কপি করুন"
                                >
                                  <span>ID: #{order.consignmentId}</span>
                                  {copiedKey === `panel-cid-${order.id}` ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3 text-blue-500" />
                                  )}
                                </button>
                              )}
                              {order.trackingCode && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyText(order.trackingCode!, `panel-trk-${order.id}`)
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 font-medium tabular-nums hover:bg-slate-100 cursor-pointer"
                                  title="ট্র্যাকিং কোড কপি করুন"
                                >
                                  <span>{order.trackingCode}</span>
                                  {copiedKey === `panel-trk-${order.id}` ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3 text-slate-400" />
                                  )}
                                </button>
                              )}
                              {order.courierStatus && (
                                <span className="text-[11px] font-medium text-emerald-900">
                                  · {order.courierStatus}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setCourierDraft({
                                  courierName: order.courierName || '',
                                  trackingCode: order.trackingCode || '',
                                  consignmentId: order.consignmentId || '',
                                  courierStatus: order.courierStatus || '',
                                });
                                setShowManualCourierEditId(order.id);
                              }}
                              className="h-7 px-2.5 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <Pencil className="h-3 w-3" />
                              ম্যানুয়ালি এডিট
                            </button>
                          </div>
                        )}
                        {!hasSavedCourier && !isManualEditOpen && (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span>
                              ডেলিভারির ধরন সিলেক্ট করে পাঠান বাটনে ক্লিক করলেই পার্সেল ID, ট্র্যাকিং ও স্ট্যাটাস অটোমেটিক সেভ হয়ে যাবে।
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowManualCourierEditId(order.id)}
                              className="text-teal-700 hover:text-teal-900 font-medium underline underline-offset-2 cursor-pointer"
                            >
                              ম্যানুয়ালি পার্সেল ID লিখবেন?
                            </button>
                          </div>
                        )}
                        {isManualEditOpen && (
                          <div className="p-2.5 bg-white border border-slate-200 rounded-lg space-y-2">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-slate-700">ম্যানুয়ালি কুরিয়ার তথ্য পরিবর্তন</span>
                              <button
                                type="button"
                                onClick={() => setShowManualCourierEditId(null)}
                                className="text-slate-500 hover:text-slate-900 cursor-pointer"
                              >
                                বন্ধ করুন
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                              <input
                                type="text"
                                placeholder="কুরিয়ারের নাম (Steadfast / Pathao / RedX)"
                                value={courierDraft.courierName}
                                onChange={(e) =>
                                  setCourierDraft({ ...courierDraft, courierName: e.target.value })
                                }
                                className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                              />
                              <input
                                type="text"
                                placeholder="পার্সেল / কনসাইনমেন্ট ID (যেমন: 339924709)"
                                value={courierDraft.consignmentId}
                                onChange={(e) =>
                                  setCourierDraft({ ...courierDraft, consignmentId: e.target.value })
                                }
                                className="h-9 px-3 bg-white border border-blue-300 rounded-lg text-xs font-semibold"
                              />
                              <input
                                type="text"
                                placeholder="কাস্টমার ট্র্যাকিং কোড (ঐচ্ছিক)"
                                value={courierDraft.trackingCode}
                                onChange={(e) =>
                                  setCourierDraft({ ...courierDraft, trackingCode: e.target.value })
                                }
                                className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                              />
                              <input
                                type="text"
                                placeholder="স্ট্যাটাস (যেমন: ট্রানজিটে আছে)"
                                value={courierDraft.courierStatus}
                                onChange={(e) =>
                                  setCourierDraft({ ...courierDraft, courierStatus: e.target.value })
                                }
                                className="h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveCourier(order)}
                                className="h-9 px-3 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                              >
                                কুরিয়ার তথ্য সেভ করুন
                              </button>
                            </div>
                          </div>
                        )}
                        {(order.courierName ||
                          order.trackingCode ||
                          order.consignmentId ||
                          order.courierStatus ||
                          order.status === 'shipped') && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-[11px]">
                            <span className="text-slate-500">
                              ভুল করে কুরিয়ারে বুক করে ফেললে সব কুরিয়ার মার্ক সরিয়ে নতুন অর্ডারে ফেরত আনতে পারবেন।
                            </span>
                            {resetConfirmOrderId === order.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <span className="text-rose-800 font-medium">নিশ্চিত?</span>
                                <button
                                  type="button"
                                  disabled={resettingCourierId === order.id}
                                  onClick={() => void handleResetCourierOrder(order)}
                                  className="h-7 px-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-md font-semibold cursor-pointer disabled:opacity-60"
                                >
                                  {resettingCourierId === order.id ? 'হচ্ছে...' : 'হ্যাঁ, নতুন অর্ডারে ফেরত'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setResetConfirmOrderId(null)}
                                  className="h-7 px-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-md cursor-pointer"
                                >
                                  বাতিল
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setResetConfirmOrderId(order.id)}
                                className="h-7 px-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-md font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" />
                                কুরিয়ার সরিয়ে নতুন অর্ডারে ফেরত
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      );
                    })()}
                    </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="border-b border-slate-200 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              কাস্টমারের শুরু থেকে শেষ চ্যাট ও অর্ডার ইতিহাস
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              অটো-রিপ্লাই সিস্টেম প্রতিটি কাস্টমারের আগের সব কথা, অর্ডার ও কুরিয়ার স্ট্যাটাস মনে রেখেই উত্তর দেয়।
            </p>
          </div>
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={customerSearchQuery}
              onChange={(e) => setCustomerSearchQuery(e.target.value)}
              placeholder="কাস্টমারের নাম, মোবাইল নম্বর বা ঠিকানা খুঁজুন..."
              className="w-full h-10 pl-9 pr-16 bg-slate-50 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors"
            />
            {customerSearchQuery && (
              <button
                type="button"
                onClick={() => setCustomerSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 h-6 px-2 rounded-md bg-slate-200/80 hover:bg-slate-300 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="h-3 w-3" />
                মুছুন
              </button>
            )}
          </div>
          <DateFilterBar
            value={customerDateFilter}
            onChange={setCustomerDateFilter}
            matchCount={filteredCustomers.length}
            countSuffix="জন কাস্টমার"
            compact
          />
          {filteredCustomers.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              {customers.length === 0
                ? 'এখনো কোনো কাস্টমারের কথাবার্তা সংরক্ষিত হয়নি।'
                : customerSearchQuery.trim()
                  ? `"${customerSearchQuery.trim()}" — কোনো কাস্টমার পাওয়া যায়নি।`
                  : 'নির্বাচিত তারিখে কোনো কাস্টমার পাওয়া যায়নি।'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredCustomers.map((cust) => {
                const expanded = expandedCustomerKey === cust.key;
                const custOrders = orders.filter(
                  (o) =>
                    (cust.phone &&
                      o.phone &&
                      o.phone.replace(/\D+/g, '') === cust.phone.replace(/\D+/g, '')) ||
                    o.senderName.trim().toLowerCase() === cust.displayName.trim().toLowerCase() ||
                    o.customerName.trim().toLowerCase() === cust.displayName.trim().toLowerCase()
                );
                const telUrl = buildTelUrl(cust.phone);
                const waPhone = normalizeBdPhone(cust.phone);
                return (
                  <div key={cust.key} className="py-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setExpandedCustomerKey(expanded ? null : cust.key)}
                        className="flex-1 min-w-0 flex items-center justify-between gap-3 text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {cust.displayName}
                              {cust.phone ? ` · ${cust.phone}` : ''}
                            </p>
                            {(() => {
                              const cKey = getPhoneCheckKey(cust.phone || '');
                              const cCheck = cKey.length >= 10 ? customerChecks[cKey] : undefined;
                              if (!cCheck) return null;
                              const rm = RISK_META[cCheck.riskLevel];
                              const sfOk = cCheck.steadfast?.available && cCheck.steadfast.successRate !== null;
                              const label = sfOk ? 'Steadfast' : rm.shortLabel;
                              const rate = sfOk ? cCheck.steadfast.successRate : cCheck.combined.successRate;
                              const del = sfOk ? cCheck.steadfast.delivered : cCheck.combined.totalDelivered;
                              const tot = sfOk
                                ? cCheck.steadfast.delivered + cCheck.steadfast.cancelled
                                : cCheck.combined.totalDecided;
                              return (
                                <span
                                  className={`px-2 py-0.5 text-[10px] font-semibold border rounded-full tabular-nums ${rm.cardClass} ${rm.textClass}`}
                                >
                                  {label}
                                  {rate !== null ? ` ${rate}% (${del}/${tot})` : ''}
                                </span>
                              );
                            })()}
                          </div>
                          <p className="text-xs text-slate-500">
                            {cust.totalMessages} টি মেসেজ · {custOrders.length} টি অর্ডার
                            {cust.address ? ` · ${cust.address}` : ''}
                          </p>
                        </div>
                        {expanded ? (
                          <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                      </button>

                      {cust.phone && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {telUrl && (
                            <a
                              href={telUrl}
                              className="h-7 w-7 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center justify-center"
                              title="কল করুন"
                            >
                              <Phone className="h-3.5 w-3.5" />
                            </a>
                          )}
                          {waPhone && (
                            <a
                              href={`https://wa.me/${waPhone}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-7 w-7 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 inline-flex items-center justify-center"
                              title="WhatsApp-এ মেসেজ দিন"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    {expanded && (
                      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                        {custOrders.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold text-slate-700">
                              অর্ডার ও কুরিয়ার:
                            </p>
                            {custOrders.map((o) => (
                              <p key={o.id} className="text-xs text-slate-700">
                                <span className="font-bold">{o.orderCode}</span> — {o.productName}{' '}
                                × {o.quantity} · {STATUS_META[o.status].label}
                                {o.courierName || o.trackingCode
                                  ? ` (${[o.courierName, o.trackingCode, o.courierStatus]
                                      .filter(Boolean)
                                      .join(', ')})`
                                  : ''}
                              </p>
                            ))}
                          </div>
                        )}
                        <div className="space-y-1.5 max-h-60 overflow-y-auto">
                          <p className="text-[11px] font-semibold text-slate-700">
                            সম্পূর্ণ কথোপকথন:
                          </p>
                          {cust.messages.map((m, idx) => (
                            <div
                              key={idx}
                              className={`text-xs px-2.5 py-1.5 rounded-lg ${
                                m.role === 'customer'
                                  ? 'bg-white border border-slate-200 text-slate-800'
                                  : 'bg-teal-50 border border-teal-100 text-teal-900'
                              }`}
                            >
                              <span className="font-semibold">
                                {m.role === 'customer' ? 'কাস্টমার' : 'রিপ্লাই'}:
                              </span>{' '}
                              {m.text}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
