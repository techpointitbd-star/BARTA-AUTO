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
} from 'lucide-react';
import type {
  CustomerProfile,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  StoreSettings,
} from '../types';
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
import { computeDeliveryCharge } from '../utils/delivery';
import { parseProductMoqSpec, parseVariantQtyUnit } from '../utils/productPricing';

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

const FILTER_OPTIONS: { key: 'all' | OrderStatus; label: string }[] = [
  { key: 'all', label: 'সব' },
  { key: 'pending', label: 'পেন্ডিং' },
  { key: 'confirmed', label: 'কনফার্মড' },
  { key: 'shipped', label: 'কুরিয়ারে' },
  { key: 'delivered', label: 'ডেলিভার্ড' },
  { key: 'cancelled', label: 'বাতিল' },
];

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
  status: OrderStatus;
  customerProblem: string;
  notes: string;
  discount: number;
  items: OrderItem[];
  selectedProductToAdd: string;
}

interface CustomerCourierCheck {
  phone: string;
  checkedAt: string;
  riskLevel: 'new' | 'safe' | 'caution' | 'high_risk';
  combined: {
    totalDelivered: number;
    totalCancelled: number;
    totalDecided: number;
    successRate: number | null;
    cancelRate: number | null;
  };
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
    message?: string;
  };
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

function orderMatchesSearch(order: Order, rawQuery: string): boolean {
  const qNorm = normalizeSearchDigits(rawQuery).trim().toLowerCase();
  if (!qNorm) return true;
  const qDigits = qNorm.replace(/\D+/g, '');
  const haystack = [
    order.orderCode,
    order.customerName,
    order.senderName,
    order.phone,
    order.address,
    order.trackingCode,
    order.consignmentId,
    order.courierName,
    order.productName,
    ...(Array.isArray(order.items) ? order.items.map((it) => it.productName) : []),
  ]
    .filter(Boolean)
    .map((v) => normalizeSearchDigits(String(v)).toLowerCase())
    .join(' ');
  if (haystack.includes(qNorm)) return true;
  if (qDigits.length >= 3) {
    const phoneDigits = normalizeSearchDigits(order.phone || '').replace(/\D+/g, '');
    const parcelDigits = normalizeSearchDigits(`${order.consignmentId || ''} ${order.trackingCode || ''}`).replace(/\D+/g, '');
    if (phoneDigits.includes(qDigits) || parcelDigits.includes(qDigits)) return true;
  }
  return false;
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
        const qty =
          parsed && parsed.unit === spec.unit && parsed.qtyBase > 0 ? parsed.qtyBase : 1;
        const total = Math.round(v.price!);
        const unitPrice = Math.round((total / qty) * 100) / 100;
        const rateHint =
          qty !== 1 ? ` (৳${unitPrice}/${spec.unitLabelBn})` : '';
        options.push({
          key: `${p.id}::var::${i}`,
          productId: p.id,
          productName: p.name,
          quantity: qty,
          unitPrice,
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
        label: `${p.name} — ${spec.packageLabel} · ৳${spec.packagePrice}${rateHint}${stockNote}`,
        groupName: p.name,
      });
    } else {
      options.push({
        key: `${p.id}::unit`,
        productId: p.id,
        productName: p.name,
        quantity: 1,
        unitPrice: spec.unitPrice,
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
  const [filter, setFilter] = useState<'all' | OrderStatus>('all');
  const [dateFilter, setDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [productFilter, setProductFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [customerDateFilter, setCustomerDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);
  const [refreshing, setRefreshing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingCourierId, setEditingCourierId] = useState<string | null>(null);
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
  const [expandedCustomerKey, setExpandedCustomerKey] = useState<string | null>(null);
  const [dispatchProvider, setDispatchProvider] = useState<'steadfast' | 'pathao' | 'redx'>('steadfast');
  const [dispatchDeliveryType, setDispatchDeliveryType] = useState<'home' | 'point'>('home');
  const [dispatchingOrderId, setDispatchingOrderId] = useState<string | null>(null);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);
  const [resetConfirmOrderId, setResetConfirmOrderId] = useState<string | null>(null);
  const [resettingCourierId, setResettingCourierId] = useState<string | null>(null);
  const [courierActionMsg, setCourierActionMsg] = useState<{ id: string; text: string; isError?: boolean } | null>(null);
  const [customerChecks, setCustomerChecks] = useState<Record<string, CustomerCourierCheck>>({});
  const [checkingPhones, setCheckingPhones] = useState<Record<string, boolean>>({});
  const [checkErrors, setCheckErrors] = useState<Record<string, string>>({});
  const [openCheckOrderId, setOpenCheckOrderId] = useState<string | null>(null);

  // Bulk order actions state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState<OrderStatus>('confirmed');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkSummary, setBulkSummary] = useState<{
    title: string;
    isError?: boolean;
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
  const [createDeliveryOverride, setCreateDeliveryOverride] = useState('');
  const [createDiscount, setCreateDiscount] = useState('');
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

  useEffect(() => {
    const timer = setInterval(refreshOrders, 8000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      setCustomerChecks((prev) => ({ ...prev, [phoneKey]: data as CustomerCourierCheck }));
    } catch (err) {
      setCheckErrors((prev) => ({
        ...prev,
        [phoneKey]: err instanceof Error ? err.message : 'চেক করতে সমস্যা হয়েছে।',
      }));
    } finally {
      setCheckingPhones((prev) => ({ ...prev, [phoneKey]: false }));
    }
  }

  async function handleOrderPatch(orderId: string, patch: Partial<Order>) {
    const res = await apiFetch(`/api/orders/${orderId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as Order;
    onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
    setSavedOrderId(updated.id);
    setTimeout(() => setSavedOrderId(null), 1800);
  }

  async function handleStatusChange(orderId: string, status: OrderStatus) {
    await handleOrderPatch(orderId, { status });
  }

  function openCourierEditor(order: Order) {
    setEditingOrderId(null);
    setEditDraft(null);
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
    if (order.phone && getPhoneCheckKey(order.phone).length >= 10) {
      void checkCustomerCourierRatio(order.phone);
    }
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
    setEditingOrderId(order.id);
    setEditDraft({
      customerName: order.customerName,
      phone: order.phone,
      address: order.address,
      deliveryArea: order.deliveryArea || 'outside_dhaka',
      status: order.status,
      customerProblem: order.customerProblem || '',
      notes: order.notes || '',
      discount: Math.max(0, Math.round(Number(order.discount) || 0)),
      items: getEffectiveOrderItems(order).map((it) => ({ ...it })),
      selectedProductToAdd: '',
    });
  }

  function handleAddProductToDraft() {
    if (!editDraft || !editDraft.selectedProductToAdd) return;
    const option = productAddOptions.find((opt) => opt.key === editDraft.selectedProductToAdd);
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
      const res = await apiFetch(`/api/orders/${order.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: editDraft.customerName.trim() || order.customerName,
          phone: normalizeBdPhoneLocal(editDraft.phone.trim()) || editDraft.phone.trim(),
          address: editDraft.address.trim(),
          deliveryArea: editDraft.deliveryArea,
          status: editDraft.status,
          customerProblem: editDraft.customerProblem.trim(),
          notes: editDraft.notes.trim(),
          discount: Math.max(0, Math.round(Number(editDraft.discount) || 0)),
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
    const updated = (await res.json()) as Order;
    onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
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

  async function handleDispatchToCourierApi(order: Order) {
    setDispatchingOrderId(order.id);
    setCourierActionMsg(null);
    try {
      const res = await apiFetch(`/api/orders/${order.id}/dispatch-courier`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: dispatchProvider, deliveryType: dispatchDeliveryType }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'কুরিয়ারে পাঠাতে সমস্যা হয়েছে।');
      }
      if (data.order) {
        const updated = data.order as Order;
        const typeLabel = dispatchDeliveryType === 'point' ? 'পয়েন্ট ডেলিভারি' : 'হোম ডেলিভারি';
        onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
        setCourierDraft({
          courierName: updated.courierName || '',
          trackingCode: updated.trackingCode || '',
          consignmentId: updated.consignmentId || '',
          courierStatus: updated.courierStatus || '',
        });
        setCourierActionMsg({
          id: order.id,
          text: updated.consignmentId
            ? `সফলভাবে ${updated.courierName} (${typeLabel})-এ পাঠানো হয়েছে! পার্সেল ID: #${updated.consignmentId}`
            : `সফলভাবে ${updated.courierName} (${typeLabel})-এ পাঠানো হয়েছে!`,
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
        if (!foundPid) {
          setEditingCourierId(updated.id);
          setCourierActionMsg({
            id: order.id,
            text: `স্ট্যাটাস: ${updated.courierStatus}। Steadfast API থেকে পুরোনো পার্সেল ID পাওয়া যায়নি — নিচের বক্সে সরাসরি বসিয়ে সেভ করুন।`,
            isError: true,
          });
        } else {
          setCourierActionMsg({
            id: order.id,
            text: `আপডেট হয়েছে! পার্সেল ID: #${foundPid} · স্ট্যাটাস: ${updated.courierStatus}`,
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
      const typeLabel = dispatchDeliveryType === 'point' ? 'পয়েন্ট ডেলিভারি' : 'হোম ডেলিভারি';
      setBulkSummary({
        title: `বাল্ক কুরিয়ার (${typeLabel}): সফল ${succeeded.length}টি · স্কিপ ${skipped.length}টি · ব্যর্থ ${failed.length}টি`,
        isError: failed.length > 0 && succeeded.length === 0,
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
    setCreateDeliveryOverride('');
    setCreateDiscount('');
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

  function addCatalogItemToCreate() {
    if (!createAddProductId) return;
    const option = productAddOptions.find((opt) => opt.key === createAddProductId);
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
    return [
      {
        productId: chosen?.id || null,
        productName: name || 'পণ্য',
        quantity: Math.max(0.05, Number(form.quantity) || 1),
        unitPrice: Math.max(0, Number(chosen?.price) || 0),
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
  const hasDeliveryOverride = createDeliveryOverride.trim() !== '';
  const createDeliveryCharge = hasDeliveryOverride
    ? Math.max(0, Math.round(Number(createDeliveryOverride) || 0))
    : createDeliveryCalc.charge;
  const createDiscountAmount = Math.min(
    createSubtotal + createDeliveryCharge,
    Math.max(0, Math.round(Number(createDiscount) || 0))
  );
  const createTotalAmount = Math.max(0, createSubtotal + createDeliveryCharge - createDiscountAmount);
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
      if (hasDeliveryOverride) {
        payload.deliveryCharge = createDeliveryCharge;
      }
      if (createDiscountAmount > 0) {
        payload.discount = createDiscountAmount;
      }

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

  const statusCounts: Record<'all' | OrderStatus, number> = {
    all: dateFilteredOrders.length,
    pending: dateFilteredOrders.filter((o) => o.status === 'pending').length,
    confirmed: dateFilteredOrders.filter((o) => o.status === 'confirmed').length,
    shipped: dateFilteredOrders.filter((o) => o.status === 'shipped').length,
    delivered: dateFilteredOrders.filter((o) => o.status === 'delivered').length,
    cancelled: dateFilteredOrders.filter((o) => o.status === 'cancelled').length,
  };

  const trimmedSearch = searchQuery.trim();
  const statusFiltered =
    filter === 'all'
      ? dateFilteredOrders
      : dateFilteredOrders.filter((o) => o.status === filter);
  const filtered = trimmedSearch
    ? statusFiltered.filter((o) => orderMatchesSearch(o, trimmedSearch))
    : statusFiltered;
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
              কুরিয়ার কাস্টমার রেশিও ({phoneKey})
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
            onClick={() => void checkCustomerCourierRatio(order.phone, true)}
            className="h-7 px-2.5 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
            {isLoading ? 'চেক হচ্ছে...' : 'রিফ্রেশ'}
          </button>
        </div>

        {errorText && (
          <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2.5 py-1.5">
            {errorText}
          </p>
        )}

        {check && (
          <>
            {rate !== null && rate !== undefined && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums">
                  <span className="text-emerald-800">
                    ডেলিভারি সফল: {rate}% ({check.combined.totalDelivered}টি)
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
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className="p-2 bg-white/80 border border-slate-200/80 rounded-lg space-y-0.5">
                <p className="font-semibold text-slate-800">Steadfast গ্লোবাল হিস্ট্রি</p>
                {check.steadfast.available ? (
                  <p className="text-slate-700 tabular-nums">
                    মোট <strong>{check.steadfast.totalParcels}</strong> · ডেলিভার্ড{' '}
                    <strong className="text-emerald-700">{check.steadfast.delivered}</strong> · ক্যানসেল{' '}
                    <strong className="text-rose-700">{check.steadfast.cancelled}</strong>
                    {check.steadfast.successRate !== null ? ` (${check.steadfast.successRate}%)` : ''}
                  </p>
                ) : (
                  <p className="text-slate-500">
                    {check.steadfast.message || 'Steadfast থেকে তথ্য পাওয়া যায়নি।'}
                  </p>
                )}
              </div>

              <div className="p-2 bg-white/80 border border-slate-200/80 rounded-lg space-y-0.5">
                <p className="font-semibold text-slate-800">আমাদের শপের হিস্ট্রি</p>
                {check.shopHistory.totalOrders > 0 ? (
                  <p className="text-slate-700 tabular-nums">
                    মোট <strong>{check.shopHistory.totalOrders}</strong> · ডেলিভার্ড{' '}
                    <strong className="text-emerald-700">{check.shopHistory.delivered}</strong> · ক্যানসেল{' '}
                    <strong className="text-rose-700">{check.shopHistory.cancelled}</strong>
                    {check.shopHistory.inTransit > 0 ? ` · পথে ${check.shopHistory.inTransit}` : ''}
                    {check.shopHistory.totalSpent > 0 ? ` · ৳${check.shopHistory.totalSpent}` : ''}
                  </p>
                ) : (
                  <p className="text-slate-500">আমাদের শপে এটি প্রথম অর্ডার।</p>
                )}
              </div>
            </div>
          </>
        )}

        {!check && isLoading && (
          <p className="text-[11px] text-slate-500">Steadfast ও শপের ডাটা যাচাই করা হচ্ছে...</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI summary */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">মোট অর্ডার</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{dateFilteredOrders.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">নতুন / পেন্ডিং</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">{pendingCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">কনফার্মড / কুরিয়ারে</p>
          <p className="mt-1 text-2xl font-bold text-teal-700 tabular-nums">{shippedCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">মোট বিক্রয় মূল্য</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">৳{revenue}</p>
        </div>
      </section>

      {/* Sub-tabs: Orders vs Customer History */}
      <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg">
        <button
          type="button"
          onClick={() => setSubTab('orders')}
          className={`h-9 px-4 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
            subTab === 'orders' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          অর্ডার ও কুরিয়ার ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('customers')}
          className={`h-9 px-4 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
            subTab === 'customers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          কাস্টমার হিস্ট্রি ({customers.length})
        </button>
      </div>

      {subTab === 'orders' ? (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          {/* Instant Search Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="নাম, মোবাইল নম্বর (শেষের ৪ ডিজিটও চলবে), অর্ডার কোড, পার্সেল ID বা ঠিকানা খুঁজুন..."
                className="w-full h-10 pl-9 pr-20 bg-slate-50 focus:bg-white border border-slate-200 focus:border-teal-600 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="সার্চ ক্লিয়ার করুন"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 h-6 px-2 rounded-md bg-slate-200/80 hover:bg-slate-300 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  মুছুন
                </button>
              ) : (
                <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 bg-white border border-slate-200 rounded absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                  /
                </kbd>
              )}
            </div>
            {hiddenSearchMatchesCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setDateFilter(DEFAULT_DATE_FILTER);
                  setProductFilter('all');
                }}
                className="h-10 px-3 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                সব অর্ডার থেকে দেখুন ({hiddenSearchMatchesCount}টি)
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFilter(opt.key)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                    filter === opt.key
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums leading-none ${
                      filter === opt.key
                        ? 'bg-white/20 text-white'
                        : 'bg-white text-slate-500 border border-slate-200/80'
                    }`}
                  >
                    {statusCounts[opt.key]}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={productFilter}
                onChange={(e) => setProductFilter(e.target.value)}
                className="h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 focus:outline-none focus:border-teal-600"
              >
                <option value="all">সব প্রোডাক্ট</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={refreshOrders}
                disabled={refreshing}
                className="h-9 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                রিফ্রেশ
              </button>
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="h-9 px-3.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                {showCreate ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {showCreate ? 'বন্ধ করুন' : 'নতুন অর্ডার'}
              </button>
            </div>
          </div>

          <DateFilterBar
            value={dateFilter}
            onChange={setDateFilter}
            matchCount={filtered.length}
            countSuffix="টি অর্ডার"
            compact
          />

          {showCreate && (
            <form
              onSubmit={handleCreateSubmit}
              className="pt-4 border-t border-slate-200 space-y-4 text-sm"
            >
              {/* Paragraph-to-order auto parser */}
              <div className="bg-teal-50/70 border border-teal-200 rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-teal-900">
                    <FileText className="h-4 w-4 text-teal-700" />
                    <span>প্যারাগ্রাফ / মেসেজ পেস্ট করে অটো-অর্ডার</span>
                    {parseUsedAi && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-teal-200 text-[10px] font-medium text-teal-800">
                        <Sparkles className="h-3 w-3" />
                        স্মার্ট এক্সট্রাকশন
                      </span>
                    )}
                  </div>
                  {(paragraphText || createItems.length > 0) && (
                    <button
                      type="button"
                      onClick={resetCreateForm}
                      className="text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      ফর্ম ক্লিয়ার করুন
                    </button>
                  )}
                </div>
                <textarea
                  rows={3}
                  value={paragraphText}
                  onChange={(e) => setParagraphText(e.target.value)}
                  placeholder={`কাস্টমারের মেসেজ এখানে পেস্ট করুন...\nউদাহরণ: নাম: রহিম, ফোন: 01711223344, ঠিকানা: মিরপুর ১০, ঢাকা, কাউনের চাল ৫ কেজি, মধু ১ কেজি`}
                  className="w-full px-3 py-2 bg-white border border-teal-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-teal-800/80">
                    নাম, ফোন, ঠিকানা ও প্রোডাক্ট আলাদা করে ক্যাটালগ দাম ও ডেলিভারি চার্জসহ নির্ভুল হিসাব করে দেবে।
                  </p>
                  <button
                    type="button"
                    onClick={handleParseParagraph}
                    disabled={parsingParagraph}
                    className="h-8 px-3.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {parsingParagraph ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {parsingParagraph ? 'হিসাব করা হচ্ছে...' : 'তথ্য বের করে হিসাব করুন'}
                  </button>
                </div>
                {parseError && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                    {parseError}
                  </p>
                )}
                {parseWarnings.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 space-y-0.5">
                    {parseWarnings.map((w, i) => (
                      <p key={i} className="text-[11px] text-amber-900 flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                        <span>{w}</span>
                      </p>
                    ))}
                  </div>
                )}
              </div>

              {/* Contact & address fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <input
                  type="text"
                  placeholder="কাস্টমারের নাম"
                  value={form.customerName}
                  onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                  className="h-9 px-3 border border-slate-200 rounded-lg text-xs"
                  required={!form.phone.trim()}
                />
                <input
                  type="text"
                  placeholder="মোবাইল নম্বর"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="h-9 px-3 border border-slate-200 rounded-lg text-xs"
                />
                <select
                  value={form.deliveryArea}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      deliveryArea: e.target.value as 'inside_dhaka' | 'outside_dhaka',
                    })
                  }
                  className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white"
                >
                  <option value="inside_dhaka">ঢাকার ভেতরে (ডিফল্ট ৳{insideCharge})</option>
                  <option value="outside_dhaka">ঢাকার বাইরে (ডিফল্ট ৳{outsideCharge})</option>
                </select>
                <input
                  type="text"
                  placeholder="পূর্ণ ঠিকানা"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="h-9 px-3 border border-slate-200 rounded-lg text-xs sm:col-span-2 lg:col-span-2"
                />
                <input
                  type="text"
                  placeholder="কাস্টমারের সমস্যা / বিশেষ নোট (ঐচ্ছিক)"
                  value={form.customerProblem}
                  onChange={(e) => setForm({ ...form, customerProblem: e.target.value })}
                  className="h-9 px-3 border border-slate-200 rounded-lg text-xs"
                />
                <input
                  type="text"
                  placeholder="অর্ডার নোট (ঐচ্ছিক)"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="h-9 px-3 border border-slate-200 rounded-lg text-xs sm:col-span-2 lg:col-span-3"
                />
              </div>

              {/* Products / Multi-item editor */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800">
                    অর্ডারকৃত প্রোডাক্ট ({effectiveCreateItems.length})
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value={createAddProductId}
                      onChange={(e) => setCreateAddProductId(e.target.value)}
                      className="h-8 px-2 bg-white border border-slate-200 rounded-lg text-[11px] max-w-[260px]"
                    >
                      <option value="">পণ্য ও ওজন/পরিমাণ নির্বাচন করুন...</option>
                      {productAddOptions.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={addCatalogItemToCreate}
                      disabled={!createAddProductId}
                      className="h-8 px-2.5 bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-200 text-slate-800 text-[11px] font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      যোগ করুন
                    </button>
                    <button
                      type="button"
                      onClick={addCustomItemToCreate}
                      className="h-8 px-2.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-medium rounded-lg cursor-pointer"
                    >
                      + কাস্টম পণ্য
                    </button>
                  </div>
                </div>

                {createItems.length === 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      value={form.productId}
                      onChange={(e) => setForm({ ...form, productId: e.target.value })}
                      className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white sm:col-span-2"
                    >
                      <option value="">অন্যান্য পণ্য (পাশে লিখুন)</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (৳{p.price})
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-2">
                      {!form.productId && (
                        <input
                          type="text"
                          placeholder="পণ্যের নাম"
                          value={form.productName}
                          onChange={(e) => setForm({ ...form, productName: e.target.value })}
                          className="flex-1 h-9 px-2.5 border border-slate-200 rounded-lg text-xs bg-white"
                        />
                      )}
                      <input
                        type="number"
                        step="any"
                        min={0.01}
                        max={500}
                        value={form.quantity}
                        onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                        className="w-24 h-9 px-2 border border-slate-200 rounded-lg text-xs bg-white"
                        title="পরিমাণ"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {createItems.map((item, idx) => {
                      const lineTotal = Math.round(
                        (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)
                      );
                      return (
                        <div
                          key={`${item.productId || 'custom'}-${idx}`}
                          className="grid grid-cols-12 gap-2 items-center bg-white border border-slate-200 rounded-lg p-2"
                        >
                          <input
                            type="text"
                            value={item.productName}
                            onChange={(e) =>
                              updateCreateItem(idx, { productName: e.target.value })
                            }
                            placeholder="পণ্যের নাম"
                            className="col-span-12 sm:col-span-5 h-8 px-2.5 border border-slate-200 rounded-md text-xs"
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
                              className="w-full h-8 px-2 border border-slate-200 rounded-md text-xs tabular-nums"
                              title="পরিমাণ / কেজি"
                            />
                            <span className="text-[11px] font-medium text-slate-500 shrink-0">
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
                              className="w-full h-8 px-2 border border-slate-200 rounded-md text-xs tabular-nums"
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
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              title="আইটেম বাদ দিন"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Calculation Summary & Submit */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3.5">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div>
                    <p className="text-[11px] text-slate-500">পণ্যের মোট</p>
                    <p className="font-semibold text-slate-900 tabular-nums">
                      ৳{createSubtotal}
                      {createWeightSummary.summaryText && (
                        <span className="ml-1.5 text-[11px] font-medium text-teal-700">
                          ({createWeightSummary.summaryText})
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div>
                      <p className="text-[11px] text-slate-500">
                        ডেলিভারি চার্জ
                        {hasDeliveryOverride ? (
                          <button
                            type="button"
                            onClick={() => setCreateDeliveryOverride('')}
                            className="ml-1.5 text-teal-700 hover:underline cursor-pointer"
                          >
                            (অটো করুন)
                          </button>
                        ) : (
                          <span className="ml-1 text-[10px] text-slate-400">
                            {parseDeliveryReason && createDeliveryCalc.reason === 'default'
                              ? ''
                              : createDeliveryCalc.reasonLabel
                                ? `(${createDeliveryCalc.reasonLabel})`
                                : ''}
                          </span>
                        )}
                      </p>
                      <div className="flex items-center gap-1 mt-0.5">
                        <span className="text-slate-400">৳</span>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={hasDeliveryOverride ? createDeliveryOverride : createDeliveryCharge}
                          onChange={(e) => setCreateDeliveryOverride(e.target.value)}
                          className="w-20 h-7 px-2 border border-slate-200 rounded-md text-xs font-semibold tabular-nums"
                          title="ইচ্ছেমতো ডেলিভারি চার্জ পরিবর্তন করুন"
                        />
                      </div>
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">ডিসকাউন্ট (-)</p>
                    <div className="flex items-center gap-1 mt-0.5">
                      <span className="text-rose-500 font-semibold">-৳</span>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        placeholder="0"
                        value={createDiscount}
                        onChange={(e) => setCreateDiscount(e.target.value)}
                        className="w-20 h-7 px-2 border border-rose-200 rounded-md text-xs font-semibold text-rose-700 tabular-nums focus:outline-none focus:border-rose-500"
                        title="ডিসকাউন্ট / ছাড়ের পরিমাণ (টাকা)"
                      />
                    </div>
                  </div>
                  <div className="pl-3 border-l border-slate-200">
                    <p className="text-[11px] text-slate-500">সর্বমোট বিল</p>
                    <p className="text-base font-bold text-teal-800 tabular-nums">
                      ৳{createTotalAmount}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {createError && (
                    <p className="text-xs text-red-700">{createError}</p>
                  )}
                  <button
                    type="submit"
                    disabled={saving}
                    className="h-9 px-5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg cursor-pointer shrink-0"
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
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold">{bulkSummary.title}</p>
                <button
                  type="button"
                  onClick={() => setBulkSummary(null)}
                  className="text-current/70 hover:text-current cursor-pointer"
                  aria-label="বন্ধ করুন"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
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
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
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
                  className="text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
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
            <div className="py-12 text-center space-y-2.5 text-slate-500">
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
            <div className="divide-y divide-slate-100">
              {filtered.map((order) => {
                const meta = STATUS_META[order.status];
                const isCourierOpen = editingCourierId === order.id;
                const isEditOpen = editingOrderId === order.id && editDraft !== null;
                const items = getEffectiveOrderItems(order);
                const orderWeightSummary = summarizeOrderWeight(items, products);
                const telUrl = buildTelUrl(order.phone);
                const waUrl = buildWhatsAppOrderUrl(order, shopName, products);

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
                const draftDelivery = isEditOpen
                  ? draftSubtotal > 0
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
                    : 0
                  : 0;
                const draftDiscount = isEditOpen
                  ? Math.min(draftSubtotal + draftDelivery, Math.max(0, Math.round(Number(editDraft.discount) || 0)))
                  : 0;
                const draftTotal = Math.max(0, draftSubtotal + draftDelivery - draftDiscount);

                return (
                  <div
                    key={order.id}
                    className={`py-4 space-y-3 rounded-lg transition-colors ${
                      selectedIds.has(order.id) ? 'bg-teal-50/40 px-2 -mx-2' : ''
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(order.id)}
                            onChange={() => toggleSelectOrder(order.id)}
                            aria-label={`${order.orderCode} সিলেক্ট করুন`}
                            className="h-4 w-4 accent-teal-700 rounded cursor-pointer shrink-0"
                          />
                          <span className="text-xs font-bold text-slate-900 tabular-nums">
                            {order.orderCode}
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[11px] font-medium border rounded-md ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          {order.cancelRequested && order.status !== 'cancelled' && (
                            <span className="px-2 py-0.5 text-[11px] font-semibold border border-rose-300 bg-rose-100 text-rose-900 rounded-md inline-flex items-center gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              ক্যানসেল অনুরোধ (পেন্ডিং)
                            </span>
                          )}
                          <span className="text-[11px] text-slate-500">
                            {order.source === 'phone_notification'
                              ? 'অটো-অর্ডার (ফোন)'
                              : order.source === 'simulator'
                                ? 'লাইভ টেস্ট'
                                : 'ম্যানুয়াল'}
                          </span>
                          {formatOrderDateTimeBn(order.createdAt) && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-slate-600 bg-slate-100 rounded-md tabular-nums">
                              <Clock className="h-3 w-3 text-slate-400" />
                              {formatOrderDateTimeBn(order.createdAt)}
                            </span>
                          )}
                          {savedOrderId === order.id && (
                            <span className="text-[11px] text-teal-700 inline-flex items-center gap-0.5">
                              <Check className="h-3 w-3" /> সেভ হয়েছে
                            </span>
                          )}
                        </div>

                        {/* Customer name, auto-labels, phone & instant Call / WhatsApp buttons */}
                        {(() => {
                          const orderPhone = normalizeBdPhoneLocal(order.phone || '');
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
                            labels.add(sameCustOrderCount >= 2 ? 'রিপিট কাস্টমার' : 'নতুন কাস্টমার');
                          }
                          if (sameCustOrderCount >= 4) labels.add('VIP');
                          const labelList = Array.from(labels).slice(0, 3);
                          return (
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-slate-900">
                                {order.customerName}
                                {order.phone ? ` · ${order.phone}` : ''}
                              </p>
                              {labelList.map((tag) => (
                                <span
                                  key={tag}
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded ${
                                    LABEL_BADGE_CLASS[tag] ||
                                    'bg-slate-100 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  {tag}
                                </span>
                              ))}
                              {order.phone && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyText(orderPhone || order.phone, `ph-${order.id}`)}
                                  title="মোবাইল নম্বর কপি করুন"
                                  className="h-7 px-2 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                                >
                                  {copiedKey === `ph-${order.id}` ? (
                                    <>
                                      <Check className="h-3 w-3 text-emerald-600" />
                                      নম্বর কপি হয়েছে
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3 text-slate-500" />
                                      নম্বর কপি
                                    </>
                                  )}
                                </button>
                              )}
                              {telUrl && (
                                <a
                                  href={telUrl}
                                  title="সরাসরি কল করুন"
                                  className="h-7 px-2 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-800 inline-flex items-center gap-1 text-[11px] font-medium"
                                >
                                  <Phone className="h-3.5 w-3.5" />
                                  কল
                                </a>
                              )}
                              {waUrl && (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="WhatsApp-এ অর্ডারের ডিটেইলস পাঠান"
                                  className="h-7 px-2 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 inline-flex items-center gap-1 text-[11px] font-medium"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                  WhatsApp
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
                                title="সুন্দর ইনভয়েস আকারে অর্ডার ডিটেলস কপি করুন"
                                className="h-7 px-2 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                              >
                                {copiedKey === `inv-${order.id}` ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                    কপি হয়েছে
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5 text-slate-600" />
                                    অর্ডার ডিটেলস কপি
                                  </>
                                )}
                              </button>
                              {orderPhone && orderPhone.length >= 10 && (() => {
                                const checkKey = getPhoneCheckKey(order.phone);
                                const checked = customerChecks[checkKey];
                                const isChecking = Boolean(checkingPhones[checkKey]);
                                const riskMeta = checked ? RISK_META[checked.riskLevel] : null;
                                return (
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
                                    title="কুরিয়ারে পাঠানোর আগে কাস্টমারের ডেলিভারি/ক্যানসেল রেশিও চেক করুন"
                                    className={`h-7 px-2 rounded-md border inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${
                                      riskMeta
                                        ? `${riskMeta.cardClass} ${riskMeta.textClass}`
                                        : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                                    }`}
                                  >
                                    {isChecking ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : checked?.riskLevel === 'safe' ? (
                                      <ShieldCheck className="h-3.5 w-3.5" />
                                    ) : checked?.riskLevel === 'high_risk' || checked?.riskLevel === 'caution' ? (
                                      <ShieldAlert className="h-3.5 w-3.5" />
                                    ) : (
                                      <ShieldQuestion className="h-3.5 w-3.5" />
                                    )}
                                    {checked
                                      ? `${riskMeta!.shortLabel}${
                                          checked.combined.successRate !== null
                                            ? ` ${checked.combined.successRate}%`
                                            : ''
                                        }`
                                      : 'রেশিও চেক'}
                                  </button>
                                );
                              })()}
                            </div>
                          );
                        })()}

                        {openCheckOrderId === order.id && !isCourierOpen && (
                          <div className="pt-1 max-w-xl">{renderCustomerRiskCard(order)}</div>
                        )}

                        {/* Line items list */}
                        <div className="space-y-0.5 text-xs text-slate-700">
                          {items.map((it, idx) => {
                            const unit = resolveOrderItemUnit(it, products);
                            const qtyLabel = formatOrderItemQty(it.quantity, unit);
                            const lineTotal = Math.round(
                              Math.max(0, Number(it.unitPrice) || 0) *
                                Math.max(0.01, Number(it.quantity) || 0)
                            );
                            return (
                              <p key={idx}>
                                • {it.productName} — <span className="font-medium text-slate-900">{qtyLabel}</span>
                                {lineTotal > 0 ? ` (৳${lineTotal})` : ''}
                              </p>
                            );
                          })}
                          {(order.totalAmount > 0 || orderWeightSummary.summaryText) && (
                            <p className="font-semibold text-slate-900 pt-0.5 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
                              {order.totalAmount > 0 && (
                                <span>
                                  মোট: ৳{order.totalAmount}{' '}
                                  <span className="font-normal text-slate-500">
                                    ({order.deliveryCharge === 0 ? 'ফ্রি ডেলিভারি' : `ডেলিভারি ৳${order.deliveryCharge}`}
                                    {order.deliveryArea === 'inside_dhaka'
                                      ? ' · ঢাকার ভেতরে'
                                      : order.deliveryArea === 'outside_dhaka'
                                        ? ' · ঢাকার বাইরে'
                                        : ''}
                                    {(order.discount || 0) > 0 ? ` · ডিসকাউন্ট -৳${order.discount}` : ''}
                                    )
                                  </span>
                                </span>
                              )}
                              {orderWeightSummary.summaryText && (
                                <span className="px-1.5 py-0.5 text-[11px] font-medium bg-teal-50 text-teal-800 border border-teal-200 rounded">
                                  মোট ওজন: {orderWeightSummary.summaryText}
                                </span>
                              )}
                            </p>
                          )}
                        </div>

                        {order.address && (
                          <p className="text-xs text-slate-500">
                            ঠিকানা: {order.address.replace(/^(?:(?:ডেলিভারি\s*ঠিকানা|ঠিকানা|address)\s*[:\-–=]?\s+)+/i, '')}
                          </p>
                        )}
                        {order.modificationNote && (
                          <p className="text-xs text-sky-900 bg-sky-50 border border-sky-200 rounded-md px-2.5 py-1.5 inline-block">
                            পরিমাণ আপডেট: {order.modificationNote}
                          </p>
                        )}
                        {order.cancelRequested && order.status !== 'cancelled' && (
                          <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg space-y-2 max-w-xl">
                            <p className="text-xs font-medium text-rose-900 flex items-center gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              কাস্টমার ক্যানসেল অনুরোধ করেছেন (অর্ডার এখনো পেন্ডিং আছে)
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
                        {order.customerProblem && (
                          <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5 inline-block">
                            সমস্যা / নোট: {order.customerProblem}
                          </p>
                        )}
                        {(order.courierName || order.trackingCode || order.consignmentId || order.courierStatus) && (() => {
                          const parcelId = getDisplayParcelId(order);
                          return (
                            <div className="text-xs text-blue-700 font-medium flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1">
                                <Truck className="h-3.5 w-3.5" />
                                {order.courierName || 'কুরিয়ার'}
                              </span>
                              {parcelId ? (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyText(parcelId, `cn-${order.id}`)}
                                  title="পার্সেল / কনসাইনমেন্ট ID কপি করুন"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-900 font-bold tabular-nums cursor-pointer"
                                >
                                  পার্সেল ID: #{parcelId}
                                  {copiedKey === `cn-${order.id}` ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3 text-blue-600" />
                                  )}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={syncingOrderId === order.id}
                                  onClick={() => void handleSyncOrderTracking(order)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                                >
                                  <RefreshCw className={`h-3 w-3 ${syncingOrderId === order.id ? 'animate-spin' : ''}`} />
                                  {syncingOrderId === order.id ? 'আনা হচ্ছে...' : 'পার্সেল ID আনুন'}
                                </button>
                              )}
                              {order.courierStatus && (
                                <span className="text-slate-500">· {order.courierStatus}</span>
                              )}
                              {resetConfirmOrderId === order.id ? (
                                <span className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 text-[11px]">
                                  <span className="text-rose-800 font-medium">নতুন অর্ডারে ফেরত?</span>
                                  <button
                                    type="button"
                                    disabled={resettingCourierId === order.id}
                                    onClick={() => void handleResetCourierOrder(order)}
                                    className="px-1.5 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-semibold cursor-pointer disabled:opacity-60"
                                  >
                                    {resettingCourierId === order.id ? 'হচ্ছে...' : 'হ্যাঁ'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setResetConfirmOrderId(null)}
                                    className="px-1.5 py-0.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded text-[10px] cursor-pointer"
                                  >
                                    না
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setResetConfirmOrderId(order.id)}
                                  title="ভুল করে কুরিয়ারে চলে গেলে কুরিয়ারের সব তথ্য সরিয়ে নতুন/পেন্ডিং অর্ডারে ফেরত আনুন"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-medium cursor-pointer"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  কুরিয়ার বাতিল → নতুন
                                </button>
                              )}
                            </div>
                          );
                        })()}
                        {order.notes && <p className="text-[11px] text-slate-400">{order.notes}</p>}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {order.status === 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(order.id, 'pending')}
                            className="h-8 px-2.5 text-xs font-medium border border-amber-300 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            ফিরিয়ে আনুন
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openFullOrderEditor(order)}
                          className="h-8 px-2.5 text-xs font-medium border border-teal-200 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          এডিট
                        </button>
                        <button
                          type="button"
                          onClick={() => openCourierEditor(order)}
                          className="h-8 px-2.5 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Truck className="h-3.5 w-3.5" />
                          কুরিয়ার
                        </button>
                        <select
                          value={order.status}
                          onChange={(e) =>
                            handleStatusChange(order.id, e.target.value as OrderStatus)
                          }
                          className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 cursor-pointer"
                        >
                          <option value="pending">নতুন / পেন্ডিং</option>
                          <option value="confirmed">কনফার্মড</option>
                          <option value="shipped">কুরিয়ারে / পথে</option>
                          <option value="delivered">ডেলিভার্ড</option>
                          <option value="cancelled">বাতিল</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleDelete(order.id)}
                          className="h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-red-600 border border-slate-200 rounded-lg cursor-pointer"
                          aria-label="অর্ডার মুছে ফেলুন"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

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
                                  onChange={(e) =>
                                    setEditDraft({
                                      ...editDraft,
                                      selectedProductToAdd: e.target.value,
                                    })
                                  }
                                  className="flex-1 min-w-[220px] h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-teal-600"
                                >
                                  <option value="">পণ্য ও ওজন/পরিমাণ নির্বাচন করুন...</option>
                                  {productAddOptions.map((opt) => (
                                    <option key={opt.key} value={opt.key}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={handleAddProductToDraft}
                                  disabled={!editDraft.selectedProductToAdd}
                                  className="h-9 px-3.5 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  পণ্য যোগ করুন
                                </button>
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

                    {isCourierOpen && (
                      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                        {renderCustomerRiskCard(order)}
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
                                ? 'পাঠানো হচ্ছে...'
                                : dispatchDeliveryType === 'point'
                                  ? 'পয়েন্ট ডেলিভারিতে পাঠান'
                                  : 'হোম ডেলিভারিতে পাঠান'}
                            </button>
                          </div>
                          {order.trackingCode && (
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
                            className={`text-xs p-2 rounded-md border ${
                              courierActionMsg.isError
                                ? 'bg-red-50 border-red-200 text-red-800'
                                : 'bg-teal-50 border-teal-200 text-teal-800'
                            }`}
                          >
                            {courierActionMsg.text}
                          </div>
                        )}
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
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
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
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {cust.displayName}
                            {cust.phone ? ` · ${cust.phone}` : ''}
                          </p>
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
