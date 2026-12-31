import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Minus,
  PackagePlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CustomerProfile,
  Order,
  OrderPaymentMethod,
  Product,
  StoreSettings,
} from '../types';
import { apiFetch } from '../utils/api';
import {
  cleanCustomerNameAndPhone,
  normalizeBdPhoneLocal,
  summarizeOrderWeight,
} from '../utils/contact';
import {
  DEFAULT_POINT_GENERAL_RATE,
  DEFAULT_POINT_MURI_RATE,
  calculatePointWholesaleDelivery,
  computeDeliveryCharge,
} from '../utils/delivery';
import {
  PAYMENT_METHOD_LABELS_BN,
  formatDueBreakdownText,
  inferPaymentType,
} from '../utils/payment';
import { parseProductMoqSpec } from '../utils/productPricing';

const POINT_MURI_RATE_KEY = 'barta_point_muri_rate';
const POINT_GENERAL_RATE_KEY = 'barta_point_general_rate';
const QUICK_DELIVERY_PRESETS = [0, 100, 150, 200];

function readSavedRate(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null || raw.trim() === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  } catch {
    return fallback;
  }
}

interface DraftOrderItem {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
}

interface CrmQuickOrderModalProps {
  customer: CustomerProfile;
  defaultDeliveryMode: 'home' | 'point';
  products: Product[];
  settings?: StoreSettings;
  onClose: () => void;
  onOrderCreated: (order: Order, nextFollowUpTag?: boolean) => void;
}

export function CrmQuickOrderModal({
  customer,
  defaultDeliveryMode,
  products,
  settings,
  onClose,
  onOrderCreated,
}: CrmQuickOrderModalProps) {
  const cleaned = cleanCustomerNameAndPhone(
    customer.displayName,
    customer.phone,
    customer.whatsappProfileName
  );
  const insideCharge = settings?.deliveryInsideDhaka ?? 80;
  const outsideCharge = settings?.deliveryOutsideDhaka ?? 120;
  const pointMuriRate = useMemo(
    () => readSavedRate(POINT_MURI_RATE_KEY, DEFAULT_POINT_MURI_RATE),
    []
  );
  const pointGeneralRate = useMemo(
    () => readSavedRate(POINT_GENERAL_RATE_KEY, DEFAULT_POINT_GENERAL_RATE),
    []
  );

  const [customerName, setCustomerName] = useState(
    cleaned.nameIsPlaceholder ? '' : cleaned.displayName
  );
  const [phone, setPhone] = useState(cleaned.phone || '');
  const [address, setAddress] = useState(customer.address || '');
  const [deliveryMode, setDeliveryMode] = useState<'home' | 'point'>(defaultDeliveryMode);
  const [deliveryArea, setDeliveryArea] = useState<'inside_dhaka' | 'outside_dhaka'>('outside_dhaka');
  const [deliveryOverride, setDeliveryOverride] = useState('');
  const [discount, setDiscount] = useState('');
  const [notes, setNotes] = useState('');
  const [advanceInput, setAdvanceInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<OrderPaymentMethod>('bkash');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const defaultProd = products[0];
  const [items, setItems] = useState<DraftOrderItem[]>([
    {
      id: `item_${Date.now()}`,
      productId: defaultProd?.id || '',
      productName: defaultProd?.name || '',
      quantity: defaultDeliveryMode === 'point' ? 25 : 1,
      unitPrice: defaultProd?.price || 0,
    },
  ]);

  const effectiveItems = useMemo(
    () =>
      items.map((it) => ({
        productId: it.productId || null,
        productName: it.productName.trim() || 'পণ্য',
        quantity: Math.max(0.01, Number(it.quantity) || 1),
        unitPrice: Math.max(0, Number(it.unitPrice) || 0),
      })),
    [items]
  );

  const subtotal = useMemo(
    () =>
      Math.round(
        effectiveItems.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0)
      ),
    [effectiveItems]
  );

  const homeCalc = useMemo(
    () =>
      computeDeliveryCharge({
        items: effectiveItems,
        products,
        deliveryArea,
        settings: {
          deliveryInsideDhaka: insideCharge,
          deliveryOutsideDhaka: outsideCharge,
          knowledgeParagraph: settings?.knowledgeParagraph || '',
        },
      }),
    [effectiveItems, products, deliveryArea, insideCharge, outsideCharge, settings]
  );

  const pointCalc = useMemo(
    () =>
      calculatePointWholesaleDelivery({
        items: effectiveItems,
        products,
        muriRatePerKg: pointMuriRate,
        generalRatePerKg: pointGeneralRate,
      }),
    [effectiveItems, products, pointMuriRate, pointGeneralRate]
  );

  const hasOverride = deliveryOverride.trim() !== '';
  const deliveryCharge = hasOverride
    ? Math.max(0, Math.round(Number(deliveryOverride) || 0))
    : deliveryMode === 'point'
      ? pointCalc.totalCharge
      : homeCalc.charge;

  const discountAmount = Math.min(
    subtotal + deliveryCharge,
    Math.max(0, Math.round(Number(discount) || 0))
  );
  const totalAmount = Math.max(0, subtotal + deliveryCharge - discountAmount);
  const advanceAmount = Math.min(
    totalAmount,
    Math.max(0, Math.round(Number(advanceInput) || 0))
  );
  const dueInfo = formatDueBreakdownText({
    total: totalAmount,
    delivery: deliveryCharge,
    advance: advanceAmount,
  });
  const weightSummary = summarizeOrderWeight(effectiveItems, products);

  function addItemRow() {
    const first = products[0];
    setItems((prev) => [
      ...prev,
      {
        id: `item_${Date.now()}_${prev.length}`,
        productId: first?.id || '',
        productName: first?.name || '',
        quantity: deliveryMode === 'point' ? 25 : 1,
        unitPrice: first?.price || 0,
      },
    ]);
  }

  function updateItem(idx: number, patch: Partial<DraftOrderItem>) {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  function removeItem(idx: number) {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  }

  function handleSelectProduct(idx: number, prodId: string) {
    const found = products.find((p) => p.id === prodId);
    if (!found) {
      updateItem(idx, { productId: '', productName: '', unitPrice: 0 });
      return;
    }
    const moq = parseProductMoqSpec(found);
    const defaultQty =
      deliveryMode === 'point'
        ? Math.max(25, moq.moqQty || 25)
        : 1;
    updateItem(idx, {
      productId: found.id,
      productName: found.name,
      unitPrice: found.price,
      quantity: items[idx]?.quantity > 1 ? items[idx].quantity : defaultQty,
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const normPhone = normalizeBdPhoneLocal(phone) || phone.trim();
    if (!customerName.trim() && !normPhone) {
      setError('কাস্টমারের নাম বা মোবাইল নম্বর অন্তত একটি লিখুন।');
      return;
    }
    const validItems = effectiveItems.filter((it) => it.productName.trim().length > 0);
    if (validItems.length === 0) {
      setError('কমপক্ষে একটি পণ্য সিলেক্ট করুন।');
      return;
    }
    setSaving(true);
    try {
      const paymentType = inferPaymentType({
        totalAmount,
        advanceAmount,
        deliveryCharge,
      });
      const res = await apiFetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: customer.platform === 'messenger' ? 'messenger' : 'whatsapp',
          customerName: customerName.trim() || cleaned.displayName,
          phone: normPhone,
          address: address.trim(),
          deliveryArea,
          deliveryCharge,
          courierDeliveryType: deliveryMode,
          discount: discountAmount,
          paymentType,
          paymentMethod: advanceAmount > 0 ? paymentMethod : 'cod',
          advanceAmount,
          items: validItems,
          productId: validItems[0].productId || undefined,
          productName: validItems[0].productName,
          quantity: validItems[0].quantity,
          notes:
            [
              deliveryMode === 'point' ? 'পয়েন্ট ডেলিভারি (পাইকারি)' : '',
              'CRM কল থেকে অর্ডার কনভার্ট',
              notes.trim(),
            ]
              .filter(Boolean)
              .join(' | '),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'অর্ডার তৈরি করা যায়নি।');
      }
      const created = data as Order;
      // Log conversion into CRM history (non-blocking if fails)
      const orderSummary = validItems
        .map((it) => `${it.productName} ×${it.quantity}`)
        .join(', ');
      void apiFetch(`/api/crm/customers/${encodeURIComponent(customer.key)}/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'order',
          text: `কল থেকে অর্ডার কনভার্ট: ${created.orderCode} (${orderSummary}) — মোট ৳${created.totalAmount}${
            advanceAmount > 0 ? `, অ্যাডভান্স ৳${advanceAmount}` : ''
          }${deliveryMode === 'point' ? ' · পয়েন্ট ডেলিভারি' : ''}`,
          displayName: customerName.trim() || cleaned.displayName,
          phone: normPhone,
          address: address.trim(),
        }),
      }).catch(() => {});

      onOrderCreated(created, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'অর্ডার সেভ করতে ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="CRM থেকে নতুন অর্ডার করুন"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden my-auto">
        <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-lg bg-teal-400/20 border border-teal-400/35 text-teal-300 flex items-center justify-center shrink-0">
              <PackagePlus className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold truncate">
                অর্ডারে কনভার্ট করুন — {cleaned.displayName}
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                {deliveryMode === 'point'
                  ? 'পাইকার / পয়েন্ট ডেলিভারি অর্ডার'
                  : 'নরমাল হোম ডেলিভারি অর্ডার'}{' '}
                · সরাসরি অর্ডার লিস্টে যোগ হবে
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            aria-label="বন্ধ করুন"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left Side: Customer & Products */}
          <div className="lg:col-span-7 p-4 sm:p-5 space-y-4 max-h-[72vh] overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  কাস্টমারের নাম
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="নাম লিখুন"
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  মোবাইল নম্বর
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono focus:bg-white focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  সম্পূর্ণ ঠিকানা
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="থানা, জেলা বা পয়েন্ট ডেলিভারি হাবের নাম"
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Delivery Mode Switch */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">ডেলিভারির ধরন</span>
                <div className="inline-flex p-0.5 rounded-lg bg-slate-200/80 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setDeliveryMode('home');
                      setDeliveryOverride('');
                    }}
                    className={`h-7 px-3 rounded-md font-medium cursor-pointer transition-colors ${
                      deliveryMode === 'home'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    হোম (নরমাল)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeliveryMode('point');
                      setDeliveryOverride('');
                    }}
                    className={`h-7 px-3 rounded-md font-medium cursor-pointer transition-colors ${
                      deliveryMode === 'point'
                        ? 'bg-teal-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    পয়েন্ট / পাইকারি
                  </button>
                </div>
              </div>

              {deliveryMode === 'home' ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setDeliveryArea('inside_dhaka');
                      setDeliveryOverride('');
                    }}
                    className={`h-8 px-3 rounded-lg border font-medium cursor-pointer tabular-nums ${
                      deliveryArea === 'inside_dhaka'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    ঢাকার ভেতরে · ৳{insideCharge}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeliveryArea('outside_dhaka');
                      setDeliveryOverride('');
                    }}
                    className={`h-8 px-3 rounded-lg border font-medium cursor-pointer tabular-nums ${
                      deliveryArea === 'outside_dhaka'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    ঢাকার বাইরে · ৳{outsideCharge}
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-teal-900 tabular-nums space-y-1">
                  <p>
                    {pointCalc.breakdownText ||
                      `মুড়ি ৳${pointMuriRate}/কেজি · চাল/অন্যান্য ৳${pointGeneralRate}/কেজি`}
                  </p>
                  {pointCalc.isSmallOrder && (
                    <p className="text-amber-800 inline-flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      ওজন কম ({pointCalc.totalKg} কেজি) — চাইলে ডানপাশে কাস্টম চার্জ বসান।
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Product List */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  পণ্য নির্বাচন ({items.length})
                </span>
                <button
                  type="button"
                  onClick={addItemRow}
                  className="h-7 px-2.5 rounded-md bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  আরও পণ্য
                </button>
              </div>

              <div className="space-y-2">
                {items.map((it, idx) => (
                  <div
                    key={it.id}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <select
                        value={it.productId}
                        onChange={(e) => handleSelectProduct(idx, e.target.value)}
                        className="flex-1 h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs"
                      >
                        <option value="">— পণ্য সিলেক্ট করুন —</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (৳{p.price})
                          </option>
                        ))}
                      </select>
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeItem(idx)}
                          className="h-9 w-9 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center cursor-pointer shrink-0"
                          aria-label="পণ্য বাদ দিন"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-5 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateItem(idx, {
                              quantity: Math.max(1, Math.round((it.quantity - 1) * 100) / 100),
                            })
                          }
                          className="h-8 w-8 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          value={it.quantity}
                          onChange={(e) =>
                            updateItem(idx, {
                              quantity: Math.max(0.01, Number(e.target.value) || 1),
                            })
                          }
                          className="w-full h-8 px-2 bg-white border border-slate-200 rounded-lg text-center text-xs font-bold tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateItem(idx, {
                              quantity: Math.round((it.quantity + 1) * 100) / 100,
                            })
                          }
                          className="h-8 w-8 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <label className="col-span-4 flex items-center gap-1 text-[11px] text-slate-600">
                        <span>দর ৳</span>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={it.unitPrice}
                          onChange={(e) =>
                            updateItem(idx, {
                              unitPrice: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full h-8 px-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold tabular-nums"
                        />
                      </label>
                      <div className="col-span-3 text-right text-xs font-bold text-slate-900 tabular-nums">
                        ৳{Math.round(it.unitPrice * it.quantity)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                অর্ডার নোট (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="যেমন: কাস্টমার বিকেলে ফোন দিতে বলেছেন..."
                className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Right Side: Obsidian Live Receipt & Simple Advance Entry */}
          <div className="lg:col-span-5 bg-slate-900 text-white p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3.5 text-xs">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-300">অর্ডার সারাংশ</h4>
                {weightSummary.summaryText && (
                  <span className="text-[11px] text-teal-300 tabular-nums">
                    {weightSummary.summaryText}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-400">পণ্যের মোট</span>
                <span className="font-semibold tabular-nums">৳{subtotal}</span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-400">ডেলিভারি</span>
                    {hasOverride && (
                      <button
                        type="button"
                        onClick={() => setDeliveryOverride('')}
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
                      value={hasOverride ? deliveryOverride : deliveryCharge}
                      onChange={(e) => setDeliveryOverride(e.target.value)}
                      className="w-20 h-8 px-2 bg-slate-800 border border-slate-700 focus:border-teal-400 rounded-lg text-right text-xs font-semibold text-white tabular-nums focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {QUICK_DELIVERY_PRESETS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setDeliveryOverride(String(amt))}
                      className={`flex-1 h-6.5 rounded text-[10px] font-medium cursor-pointer tabular-nums ${
                        hasOverride && Number(deliveryOverride) === amt
                          ? 'bg-teal-400 text-slate-950 font-semibold'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {amt === 0 ? 'ফ্রি' : `৳${amt}`}
                    </button>
                  ))}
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
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                    className="w-20 h-8 px-2 bg-slate-800 border border-slate-700 focus:border-rose-400 rounded-lg text-right text-xs font-semibold text-rose-300 placeholder:text-slate-600 tabular-nums focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3.5 border-t border-white/10 space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-slate-400">সর্বমোট বিল</span>
                <span className="text-2xl font-bold tabular-nums">৳{totalAmount}</span>
              </div>

              {/* Simple Advance & Remaining */}
              <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label className="text-slate-300 font-medium whitespace-nowrap">অ্যাডভান্স জমা</label>
                  <div className="flex items-center gap-1">
                    <span className="text-emerald-300">৳</span>
                    <input
                      type="number"
                      min={0}
                      max={totalAmount}
                      placeholder="0"
                      value={advanceAmount > 0 ? advanceAmount : ''}
                      onChange={(e) => {
                        const raw = Math.min(
                          totalAmount,
                          Math.max(0, Math.round(Number(e.target.value) || 0))
                        );
                        setAdvanceInput(raw > 0 ? String(raw) : '0');
                      }}
                      className="w-24 h-8 px-2 bg-slate-900 border border-slate-600 focus:border-emerald-400 rounded-lg text-right text-xs font-bold text-emerald-300 placeholder:text-slate-500 tabular-nums focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAdvanceInput(String(totalAmount))}
                    className={`flex-1 h-7 px-2 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                      dueInfo.isFullPaid
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-slate-900 text-emerald-300 border border-emerald-500/40 hover:bg-slate-700'
                    }`}
                  >
                    ফুল পেমেন্ট (৳0)
                  </button>
                  {advanceAmount > 0 && (
                    <button
                      type="button"
                      onClick={() => setAdvanceInput('0')}
                      className="h-7 px-2 rounded-md bg-slate-900 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer whitespace-nowrap"
                    >
                      0 করুন
                    </button>
                  )}
                </div>
                {advanceAmount > 0 && (
                  <div className="flex items-center gap-1 flex-wrap">
                    {(['bkash', 'nagad', 'rocket', 'bank', 'cash'] as OrderPaymentMethod[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPaymentMethod(m)}
                        className={`h-6 px-2 rounded text-[10px] font-medium cursor-pointer ${
                          paymentMethod === m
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

              {error && <p className="text-[11px] text-rose-300">{error}</p>}

              <button
                type="submit"
                disabled={saving}
                className="w-full h-11 bg-teal-400 hover:bg-teal-300 disabled:opacity-60 text-slate-950 text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? 'অর্ডার তৈরি হচ্ছে...' : 'অর্ডার কনফার্ম ও সেভ করুন'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
