import { useEffect, useState } from 'react';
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
} from 'lucide-react';
import type { CustomerProfile, Order, OrderStatus, Product } from '../types';

interface OrdersViewProps {
  orders: Order[];
  products: Product[];
  customers?: CustomerProfile[];
  onOrdersChange: (next: Order[]) => void;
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

export function OrdersView({
  orders,
  products,
  customers = [],
  onOrdersChange,
}: OrdersViewProps) {
  const [subTab, setSubTab] = useState<'orders' | 'customers'>('orders');
  const [filter, setFilter] = useState<'all' | OrderStatus>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingCourierId, setEditingCourierId] = useState<string | null>(null);
  const [courierDraft, setCourierDraft] = useState({
    courierName: '',
    trackingCode: '',
    courierStatus: '',
  });
  const [savedOrderId, setSavedOrderId] = useState<string | null>(null);
  const [expandedCustomerKey, setExpandedCustomerKey] = useState<string | null>(null);

  const [form, setForm] = useState({
    customerName: '',
    phone: '',
    address: '',
    productId: products[0]?.id || '',
    productName: '',
    quantity: 1,
    deliveryArea: 'inside_dhaka' as 'inside_dhaka' | 'outside_dhaka',
    notes: '',
  });

  async function refreshOrders() {
    setRefreshing(true);
    try {
      const res = await fetch('/api/orders');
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

  async function handleStatusChange(orderId: string, status: OrderStatus) {
    const res = await fetch(`/api/orders/${orderId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as Order;
    onOrdersChange(orders.map((o) => (o.id === updated.id ? updated : o)));
  }

  function openCourierEditor(order: Order) {
    if (editingCourierId === order.id) {
      setEditingCourierId(null);
      return;
    }
    setEditingCourierId(order.id);
    setCourierDraft({
      courierName: order.courierName || '',
      trackingCode: order.trackingCode || '',
      courierStatus: order.courierStatus || '',
    });
  }

  async function handleSaveCourier(order: Order) {
    const nextStatus: OrderStatus =
      order.status === 'pending' || order.status === 'confirmed'
        ? courierDraft.trackingCode.trim() || courierDraft.courierName.trim()
          ? 'shipped'
          : order.status
        : order.status;
    const res = await fetch(`/api/orders/${order.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: nextStatus,
        courierName: courierDraft.courierName.trim(),
        trackingCode: courierDraft.trackingCode.trim(),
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

  async function handleDelete(orderId: string) {
    const res = await fetch(`/api/orders/${orderId}`, { method: 'DELETE' });
    if (!res.ok) return;
    onOrdersChange(orders.filter((o) => o.id !== orderId));
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.customerName.trim() && !form.phone.trim()) return;
    setSaving(true);
    try {
      const chosenProduct = products.find((p) => p.id === form.productId);
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: form.customerName.trim(),
          phone: form.phone.trim(),
          address: form.address.trim(),
          productId: chosenProduct?.id || null,
          productName: form.productName.trim() || chosenProduct?.name || 'পণ্য',
          quantity: Number(form.quantity) || 1,
          deliveryArea: form.deliveryArea,
          notes: form.notes.trim(),
        }),
      });
      if (!res.ok) return;
      const created = (await res.json()) as Order;
      onOrdersChange([created, ...orders]);
      setShowCreate(false);
      setForm({
        customerName: '',
        phone: '',
        address: '',
        productId: products[0]?.id || '',
        productName: '',
        quantity: 1,
        deliveryArea: 'inside_dhaka',
        notes: '',
      });
    } finally {
      setSaving(false);
    }
  }

  const filtered = filter === 'all' ? orders : orders.filter((o) => o.status === filter);
  const pendingCount = orders.filter((o) => o.status === 'pending').length;
  const shippedCount = orders.filter((o) => o.status === 'confirmed' || o.status === 'shipped').length;
  const revenue = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);

  return (
    <div className="space-y-6">
      {/* KPI summary */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">মোট অর্ডার</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{orders.length}</p>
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFilter(opt.key)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                    filter === opt.key
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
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

          {showCreate && (
            <form
              onSubmit={handleCreateSubmit}
              className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm"
            >
              <input
                type="text"
                placeholder="কাস্টমারের নাম"
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs"
                required
              />
              <input
                type="text"
                placeholder="মোবাইল নম্বর"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs"
              />
              <select
                value={form.productId}
                onChange={(e) => setForm({ ...form, productId: e.target.value })}
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs bg-white"
              >
                <option value="">অন্যান্য পণ্য (নিচে লিখুন)</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (৳{p.price})
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="পূর্ণ ঠিকানা"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs sm:col-span-2"
              />
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                  className="w-20 h-9 px-2 border border-slate-200 rounded-lg text-xs"
                />
                <select
                  value={form.deliveryArea}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      deliveryArea: e.target.value as 'inside_dhaka' | 'outside_dhaka',
                    })
                  }
                  className="flex-1 h-9 px-2 border border-slate-200 rounded-lg text-xs bg-white"
                >
                  <option value="inside_dhaka">ঢাকার ভেতরে</option>
                  <option value="outside_dhaka">ঢাকার বাইরে</option>
                </select>
              </div>
              <input
                type="text"
                placeholder="নোট (ঐচ্ছিক)"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="h-9 px-3 border border-slate-200 rounded-lg text-xs sm:col-span-2"
              />
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                {saving ? 'সেভ হচ্ছে...' : 'অর্ডার যোগ করুন'}
              </button>
            </form>
          )}

          {filtered.length === 0 ? (
            <div className="py-12 text-center space-y-2 text-slate-500">
              <ShoppingBag className="h-8 w-8 mx-auto text-slate-300" />
              <p className="text-sm font-medium text-slate-700">এখনো কোনো অর্ডার নেই</p>
              <p className="text-xs">
                কাস্টমার হোয়াটসঅ্যাপ বা মেসেঞ্জারে ফোন নম্বর ও ঠিকানা দিলেই এখানে স্বয়ংক্রিয়ভাবে অর্ডার তৈরি হয়ে যাবে।
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filtered.map((order) => {
                const meta = STATUS_META[order.status];
                const isCourierOpen = editingCourierId === order.id;
                return (
                  <div key={order.id} className="py-4 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 tabular-nums">
                            {order.orderCode}
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[11px] font-medium border rounded-md ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {order.source === 'phone_notification'
                              ? 'অটো-অর্ডার (ফোন)'
                              : order.source === 'simulator'
                                ? 'সিমুলেটর'
                                : 'ম্যানুয়াল'}
                          </span>
                          {savedOrderId === order.id && (
                            <span className="text-[11px] text-teal-700 inline-flex items-center gap-0.5">
                              <Check className="h-3 w-3" /> সেভ হয়েছে
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-slate-900">
                          {order.customerName}
                          {order.phone ? ` · ${order.phone}` : ''}
                        </p>
                        <p className="text-xs text-slate-600">
                          {order.productName} × {order.quantity}
                          {order.totalAmount > 0
                            ? ` · মোট ৳${order.totalAmount} (ডেলিভারি ৳${order.deliveryCharge})`
                            : ''}
                        </p>
                        {order.address && (
                          <p className="text-xs text-slate-500">{order.address}</p>
                        )}
                        {(order.courierName || order.trackingCode || order.courierStatus) && (
                          <p className="text-xs text-blue-700 font-medium flex flex-wrap items-center gap-1.5">
                            <Truck className="h-3.5 w-3.5" />
                            <span>
                              {[
                                order.courierName,
                                order.trackingCode ? `ট্র্যাকিং: ${order.trackingCode}` : '',
                                order.courierStatus,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </p>
                        )}
                        {order.notes && <p className="text-[11px] text-slate-400">{order.notes}</p>}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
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

                    {isCourierOpen && (
                      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-4 gap-2.5">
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
                          placeholder="ট্র্যাকিং কোড / কনসাইনমেন্ট আইডি"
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
          {customers.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              এখনো কোনো কাস্টমারের কথাবার্তা সংরক্ষিত হয়নি।
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {customers.map((cust) => {
                const expanded = expandedCustomerKey === cust.key;
                const custOrders = orders.filter(
                  (o) =>
                    (cust.phone && o.phone && o.phone.replace(/\D+/g, '') === cust.phone.replace(/\D+/g, '')) ||
                    o.senderName.trim().toLowerCase() === cust.displayName.trim().toLowerCase() ||
                    o.customerName.trim().toLowerCase() === cust.displayName.trim().toLowerCase()
                );
                return (
                  <div key={cust.key} className="py-3.5 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setExpandedCustomerKey(expanded ? null : cust.key)}
                      className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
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

                    {expanded && (
                      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                        {custOrders.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold text-slate-700">অর্ডার ও কুরিয়ার:</p>
                            {custOrders.map((o) => (
                              <p key={o.id} className="text-xs text-slate-700">
                                <span className="font-bold">{o.orderCode}</span> — {o.productName} × {o.quantity} ·{' '}
                                {STATUS_META[o.status].label}
                                {o.courierName || o.trackingCode
                                  ? ` (${[o.courierName, o.trackingCode, o.courierStatus].filter(Boolean).join(', ')})`
                                  : ''}
                              </p>
                            ))}
                          </div>
                        )}
                        <div className="space-y-1.5 max-h-60 overflow-y-auto">
                          <p className="text-[11px] font-semibold text-slate-700">সম্পূর্ণ কথোপকথন:</p>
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
