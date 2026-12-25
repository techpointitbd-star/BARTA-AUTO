import { useEffect, useState } from 'react';
import { Plus, Trash2, ShoppingBag, RefreshCw, X } from 'lucide-react';
import type { Order, OrderStatus, Product } from '../types';

interface OrdersViewProps {
  orders: Order[];
  products: Product[];
  onOrdersChange: (next: Order[]) => void;
}

const STATUS_META: Record<OrderStatus, { label: string; badgeClass: string }> = {
  pending: { label: 'নতুন / পেন্ডিং', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  confirmed: { label: 'কনফার্মড', badgeClass: 'bg-teal-50 text-teal-800 border-teal-200' },
  shipped: { label: 'শিপড / পথে', badgeClass: 'bg-blue-50 text-blue-800 border-blue-200' },
  delivered: { label: 'ডেলিভার্ড', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  cancelled: { label: 'বাতিল', badgeClass: 'bg-red-50 text-red-800 border-red-200' },
};

const FILTER_OPTIONS: { key: 'all' | OrderStatus; label: string }[] = [
  { key: 'all', label: 'সব' },
  { key: 'pending', label: 'পেন্ডিং' },
  { key: 'confirmed', label: 'কনফার্মড' },
  { key: 'shipped', label: 'শিপড' },
  { key: 'delivered', label: 'ডেলিভার্ড' },
  { key: 'cancelled', label: 'বাতিল' },
];

export function OrdersView({ orders, products, onOrdersChange }: OrdersViewProps) {
  const [filter, setFilter] = useState<'all' | OrderStatus>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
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

  // Live poll every 8s so auto-captured WhatsApp/Messenger orders appear immediately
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
  const confirmedCount = orders.filter((o) => o.status === 'confirmed' || o.status === 'shipped').length;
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
          <p className="text-xs text-slate-500">কনফার্মড / পথে</p>
          <p className="mt-1 text-2xl font-bold text-teal-700 tabular-nums">{confirmedCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">মোট বিক্রয় মূল্য</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">৳{revenue}</p>
        </div>
      </section>

      {/* Toolbar */}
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

        {/* Manual order form */}
        {showCreate && (
          <form onSubmit={handleCreateSubmit} className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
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

        {/* Orders list */}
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
              return (
                <div key={order.id} className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 tabular-nums">
                        {order.orderCode}
                      </span>
                      <span className={`px-2 py-0.5 text-[11px] font-medium border rounded-md ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {order.source === 'phone_notification'
                          ? 'অটো-অর্ডার (ফোন)'
                          : order.source === 'simulator'
                            ? 'সিমুলেটর'
                            : 'ম্যানুয়াল'}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900">
                      {order.customerName}
                      {order.phone ? ` · ${order.phone}` : ''}
                    </p>
                    <p className="text-xs text-slate-600">
                      {order.productName} × {order.quantity}
                      {order.totalAmount > 0 ? ` · মোট ৳${order.totalAmount} (ডেলিভারি ৳${order.deliveryCharge})` : ''}
                    </p>
                    {order.address && (
                      <p className="text-xs text-slate-500">{order.address}</p>
                    )}
                    {order.notes && (
                      <p className="text-[11px] text-slate-400">{order.notes}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={order.status}
                      onChange={(e) => handleStatusChange(order.id, e.target.value as OrderStatus)}
                      className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 cursor-pointer"
                    >
                      <option value="pending">নতুন / পেন্ডিং</option>
                      <option value="confirmed">কনফার্মড</option>
                      <option value="shipped">শিপড / পথে</option>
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
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
