import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Package,
  Search,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import type { CustomerProfile, Order, Product } from '../types';
import type { OverviewTargetTab } from './CommandOverview';

interface CommandNavEntry {
  key: OverviewTargetTab;
  label: string;
  title: string;
  group: string;
  icon: typeof ShoppingBag;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: CommandNavEntry[];
  orders: Order[];
  products: Product[];
  customers: CustomerProfile[];
  onNavigate: (tab: OverviewTargetTab) => void;
}

export function CommandPalette({
  open,
  onClose,
  navItems,
  orders,
  products,
  customers,
  onNavigate,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      const timer = setTimeout(() => inputRef.current?.focus(), 30);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();

  const results = useMemo(() => {
    const matchedNav = navItems
      .filter(
        (n) =>
          !q ||
          n.label.toLowerCase().includes(q) ||
          n.title.toLowerCase().includes(q) ||
          n.group.toLowerCase().includes(q)
      )
      .slice(0, q ? 6 : 8);

    const matchedOrders = q
      ? orders
          .filter(
            (o) =>
              o.orderCode.toLowerCase().includes(q) ||
              o.customerName.toLowerCase().includes(q) ||
              (o.phone || '').includes(q) ||
              o.productName.toLowerCase().includes(q)
          )
          .slice(0, 5)
      : [];

    const matchedProducts = q
      ? products
          .filter(
            (p) =>
              p.name.toLowerCase().includes(q) ||
              (p.category || '').toLowerCase().includes(q)
          )
          .slice(0, 4)
      : [];

    const matchedCustomers = q
      ? customers
          .filter(
            (c) =>
              c.displayName.toLowerCase().includes(q) ||
              (c.phone || '').includes(q)
          )
          .slice(0, 4)
      : [];

    return { matchedNav, matchedOrders, matchedProducts, matchedCustomers };
  }, [q, navItems, orders, products, customers]);

  if (!open) return null;

  const hasAny =
    results.matchedNav.length > 0 ||
    results.matchedOrders.length > 0 ||
    results.matchedProducts.length > 0 ||
    results.matchedCustomers.length > 0;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[10vh] px-4 bg-slate-950/60 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="দ্রুত সার্চ ও কমান্ড প্লেট"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden view-enter"
      >
        <div className="flex items-center gap-3 px-4 h-14 border-b border-slate-200">
          <Search className="h-4.5 w-4.5 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="যেকোনো ট্যাব, অর্ডার কোড, নাম, ফোন বা পণ্য খুঁজুন..."
            className="flex-1 min-w-0 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="h-7 w-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2.5 space-y-3">
          {!hasAny && (
            <p className="py-8 text-center text-sm text-slate-500">
              “{query}” এর সাথে কোনো ফলাফল পাওয়া যায়নি।
            </p>
          )}

          {results.matchedNav.length > 0 && (
            <div className="space-y-1">
              <p className="px-2.5 pt-1 text-[11px] font-medium text-slate-400">
                মডিউল ও পেজ
              </p>
              {results.matchedNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      onNavigate(item.key);
                      onClose();
                    }}
                    className="w-full px-3 h-10 rounded-xl hover:bg-slate-100 flex items-center gap-3 text-left transition-colors cursor-pointer"
                  >
                    <Icon className="h-4 w-4 text-slate-500 shrink-0" strokeWidth={1.75} />
                    <span className="text-sm font-medium text-slate-900 truncate flex-1">
                      {item.label}
                    </span>
                    <span className="text-xs text-slate-400 shrink-0">{item.group}</span>
                  </button>
                );
              })}
            </div>
          )}

          {results.matchedOrders.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-slate-100">
              <p className="px-2.5 pt-1 text-[11px] font-medium text-slate-400">অর্ডারসমূহ</p>
              {results.matchedOrders.map((order) => (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => {
                    onNavigate('orders');
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ShoppingBag className="h-4 w-4 text-teal-600 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {order.orderCode} · {order.customerName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">{order.productName}</p>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-semibold text-slate-700 tabular-nums shrink-0">
                    ৳{Math.round(Number(order.totalAmount) || 0)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.matchedProducts.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-slate-100">
              <p className="px-2.5 pt-1 text-[11px] font-medium text-slate-400">প্রোডাক্ট</p>
              {results.matchedProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onNavigate('catalog');
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Package className="h-4 w-4 text-slate-500 shrink-0" />
                    <span className="text-sm font-medium text-slate-900 truncate">{p.name}</span>
                  </div>
                  <span className="text-xs font-mono text-slate-600 tabular-nums shrink-0">
                    ৳{p.price}
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.matchedCustomers.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-slate-100">
              <p className="px-2.5 pt-1 text-[11px] font-medium text-slate-400">কাস্টমার</p>
              {results.matchedCustomers.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => {
                    onNavigate('crm');
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Users className="h-4 w-4 text-slate-500 shrink-0" />
                    <span className="text-sm font-medium text-slate-900 truncate">
                      {c.displayName}
                    </span>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span>যেকোনো সময় Ctrl+K বা ⌘K চাপুন</span>
          <span>ESC দিয়ে বন্ধ</span>
        </div>
      </div>
    </div>
  );
}
