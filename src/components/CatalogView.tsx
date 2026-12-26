import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Pencil, Trash2, X, AlertCircle, Sparkles, CheckCircle2 } from 'lucide-react';
import type { Product, StoreSettings } from '../types';
import { ProductThumbnail } from './ProductThumbnail';
import { apiFetch } from '../utils/api';

interface CatalogViewProps {
  products: Product[];
  knowledgeParagraph?: string;
  onProductsChange: (next: Product[]) => void;
  onDeleteProduct?: (id: string) => void;
  onKnowledgeImported?: (nextProducts: Product[], nextSettings: StoreSettings) => void;
}

interface ProductFormState {
  name: string;
  sku: string;
  category: string;
  price: string;
  stock: string;
  inStock: boolean;
  variants: string;
  shortDescription: string;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  sku: '',
  category: 'গ্যাজেট ও ইলেকট্রনিক্স',
  price: '',
  stock: '10',
  inStock: true,
  variants: '',
  shortDescription: '',
};

export function CatalogView({
  products,
  knowledgeParagraph = '',
  onProductsChange,
  onDeleteProduct,
  onKnowledgeImported,
}: CatalogViewProps) {
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'in' | 'out'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [paragraphText, setParagraphText] = useState(knowledgeParagraph);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    if (knowledgeParagraph && !paragraphText) {
      setParagraphText(knowledgeParagraph);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knowledgeParagraph]);

  async function handleImportParagraph() {
    const clean = paragraphText.trim();
    if (clean.length < 10) {
      setImportError('কমপক্ষে ১০ অক্ষরের একটি প্যারাগ্রাফ লিখুন।');
      return;
    }
    setImporting(true);
    setImportError(null);
    setImportStatus(null);
    try {
      const res = await apiFetch('/api/ai/parse-knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'প্যারাগ্রাফ বিশ্লেষণ করা যায়নি।');
      }
      if (onKnowledgeImported && Array.isArray(data.products) && data.settings) {
        onKnowledgeImported(data.products as Product[], data.settings as StoreSettings);
      } else if (Array.isArray(data.products)) {
        onProductsChange(data.products as Product[]);
      }
      setImportStatus(
        `সফল! নতুন ${data.addedCount || 0} টি পণ্য যোগ হয়েছে, ${data.updatedCount || 0} টি আপডেট হয়েছে এবং আপনার আচরণবিধি ও ডেলিভারি নিয়ম সেভ হয়ে গেছে (ফোন অ্যাপ ও ওয়েবসাইট উভয় জায়গায়)।`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setImporting(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesFilter =
        stockFilter === 'all'
          ? true
          : stockFilter === 'in'
            ? p.inStock && p.stock > 0
            : !p.inStock || p.stock <= 0;
      if (!matchesFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.shortDescription.toLowerCase().includes(q)
      );
    });
  }, [products, search, stockFilter]);

  function openCreateModal() {
    setEditingProduct(null);
    setForm(EMPTY_FORM);
    setError(null);
    setModalOpen(true);
  }

  function openEditModal(product: Product) {
    setEditingProduct(product);
    setForm({
      name: product.name,
      sku: product.sku,
      category: product.category,
      price: String(product.price),
      stock: String(product.stock),
      inStock: product.inStock,
      variants: product.variants,
      shortDescription: product.shortDescription,
    });
    setError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.name.trim() || !form.price.trim()) {
      setError('প্রোডাক্টের নাম এবং মূল্য অবশ্যই দিতে হবে।');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        sku: form.sku.trim(),
        category: form.category.trim(),
        price: Number(form.price),
        stock: Number(form.stock || 0),
        inStock: form.inStock,
        variants: form.variants.trim(),
        shortDescription: form.shortDescription.trim(),
      };

      const url = editingProduct ? `/api/products/${editingProduct.id}` : '/api/products';
      const method = editingProduct ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'সংরক্ষণ করা যায়নি।');
      }

      if (editingProduct) {
        onProductsChange(products.map((p) => (p.id === data.id ? data : p)));
      } else {
        onProductsChange([data, ...products]);
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStock(product: Product) {
    const nextInStock = !product.inStock;
    const nextStock = nextInStock && product.stock === 0 ? 5 : product.stock;
    try {
      const res = await apiFetch(`/api/products/${product.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inStock: nextInStock, stock: nextStock }),
      });
      if (!res.ok) return;
      const updated = (await res.json()) as Product;
      onProductsChange(products.map((p) => (p.id === updated.id ? updated : p)));
    } catch {
      // ignore transient toggle error
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      const res = await apiFetch(`/api/products/${id}`, { method: 'DELETE' });
      if (res.ok) {
        onProductsChange(products.filter((p) => p.id !== id));
        onDeleteProduct?.(id);
      }
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Smart Paragraph Import */}
      <section className="bg-white border border-teal-200 rounded-xl p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-teal-700" />
              এক প্যারাগ্রাফে সব পণ্য ও নিয়ম সেটআপ করুন
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              আলাদা করে ফর্ম পূরণের দরকার নেই — আপনার পণ্য, দাম, স্টক, সাইজ/কালার, ডেলিভারি চার্জ ও কাস্টমারের সাথে কথা বলার ধরন সাধারণ বাংলায় লিখে দিন।
            </p>
          </div>
        </div>
        <textarea
          rows={4}
          value={paragraphText}
          onChange={(e) => setParagraphText(e.target.value)}
          placeholder="উদাহরণ: আমাদের দোকানের নাম টেকপয়েন্ট। প্রিমিয়াম হুডি দাম ৮৫০ টাকা (সাইজ M, L, XL, স্টক ২০টি)। স্মার্টওয়াচ ২৪৫০ টাকা। ঢাকার ভেতরে ডেলিভারি ৭০ টাকা, বাইরে ১৩০ টাকা। কাস্টমারকে সবসময় আপনি বলে সম্মান দিয়ে কথা বলবে এবং দাম কমবে না জানাবে।"
          className="w-full p-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y"
        />
        {importError && (
          <div className="flex items-start gap-2 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{importError}</span>
          </div>
        )}
        {importStatus && (
          <div className="flex items-start gap-2 p-2.5 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{importStatus}</span>
          </div>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            disabled={importing}
            onClick={handleImportParagraph}
            className="h-9 px-4 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {importing ? 'বিশ্লেষণ করা হচ্ছে...' : 'অটোমেটিক সাজিয়ে সেভ করুন'}
          </button>
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="নাম, SKU বা বিবরণ দিয়ে খুঁজুন..."
              className="w-full h-10 pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setStockFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                stockFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              সব ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setStockFilter('in')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                stockFilter === 'in'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              স্টকে আছে
            </button>
            <button
              type="button"
              onClick={() => setStockFilter('out')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                stockFilter === 'out'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              স্টক আউট
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="h-10 px-4 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          নতুন প্রোডাক্ট
        </button>
      </div>

      {/* Data table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-base font-medium text-slate-900">কোনো প্রোডাক্ট পাওয়া যায়নি</p>
            <p className="text-sm text-slate-500">
              অটো-রিপ্লাই সিস্টেম এই তালিকা থেকেই দাম, স্টক ও বিবরণ পড়ে কাস্টমারকে উত্তর দেয়।
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-2 px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              প্রথম প্রোডাক্ট যোগ করুন
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">প্রোডাক্ট</th>
                  <th className="py-3 px-4 whitespace-nowrap">SKU</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">মূল্য</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">স্টক</th>
                  <th className="py-3 px-4 whitespace-nowrap">অবস্থা</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((product) => {
                  const available = product.inStock && product.stock > 0;
                  return (
                    <tr
                      key={product.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3.5 px-4 min-w-[260px] max-w-[380px]">
                        <div className="flex items-start gap-3">
                          <ProductThumbnail src={product.imageUrl} alt={product.name} />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 truncate">{product.name}</p>
                            <p className="text-xs text-slate-500 mt-0.5 truncate">
                              {product.category}
                              {product.variants ? ` · ${product.variants}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {product.sku}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900 text-right tabular-nums whitespace-nowrap">
                        ৳{product.price.toLocaleString('en-US')}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 text-right tabular-nums whitespace-nowrap">
                        {product.stock} টি
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleStock(product)}
                          className={`text-xs font-medium hover:underline cursor-pointer ${
                            available ? 'text-teal-700' : 'text-amber-700'
                          }`}
                        >
                          {available ? 'স্টকে আছে' : 'স্টক আউট'}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(product)}
                            aria-label={`${product.name} সম্পাদনা`}
                            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(product.id)}
                            disabled={deletingId === product.id}
                            aria-label={`${product.name} মুছে ফেলুন`}
                            className="p-2 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editingProduct ? 'প্রোডাক্ট আপডেট করুন' : 'নতুন প্রোডাক্ট যোগ করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {error && (
                <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  প্রোডাক্টের নাম *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="যেমন: ম্যাট ব্ল্যাক স্মার্টওয়াচ Pro S9"
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">SKU কোড</label>
                  <input
                    type="text"
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    placeholder="SW-S9-BLK"
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    ক্যাটাগরি
                  </label>
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    মূল্য (টাকা) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    placeholder="2450"
                    className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    স্টক সংখ্যা
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  কালার / সাইজ / ভ্যারিয়েন্ট
                </label>
                <input
                  type="text"
                  value={form.variants}
                  onChange={(e) => setForm({ ...form, variants: e.target.value })}
                  placeholder="যেমন: কালার: কালো, সাদা | সাইজ: M, L, XL"
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  সংক্ষিপ্ত বিবরণ ও ওয়ারেন্টি তথ্য
                </label>
                <textarea
                  rows={3}
                  value={form.shortDescription}
                  onChange={(e) => setForm({ ...form, shortDescription: e.target.value })}
                  placeholder="এই বিবরণ থেকেই অটো-রিপ্লাই তৈরি হবে..."
                  className="w-full p-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-none"
                />
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.inStock}
                  onChange={(e) => setForm({ ...form, inStock: e.target.checked })}
                  className="h-4 w-4 accent-teal-700 rounded"
                />
                <span>বর্তমানে স্টকে বিক্রয়ের জন্য উপলব্ধ</span>
              </label>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:bg-slate-300 cursor-pointer"
                >
                  {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
