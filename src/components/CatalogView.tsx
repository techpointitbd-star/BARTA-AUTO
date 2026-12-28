import { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  Sparkles,
  CheckCircle2,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  Tag,
  Truck,
} from 'lucide-react';
import type { Product, StoreSettings } from '../types';
import { ProductThumbnail } from './ProductThumbnail';
import { apiFetch } from '../utils/api';
import { digitsToEnglish } from '../utils/contact';
import { isProductFreeDelivery, isProductPackageMode } from '../utils/delivery';

interface CatalogViewProps {
  products: Product[];
  onProductsChange: (next: Product[]) => void;
  onDeleteProduct?: (id: string) => void;
  onKnowledgeImported?: (nextProducts: Product[], nextSettings: StoreSettings) => void;
  onNavigateAiPolicy?: () => void;
}

interface VariationRow {
  label: string;
  price: string;
}

interface ProductFormState {
  name: string;
  sku: string;
  category: string;
  price: string;
  stock: string;
  inStock: boolean;
  pricingMode: 'unit' | 'package';
  freeDelivery: boolean;
  variants: string;
  shortDescription: string;
  pkgQty: string;
  pkgUnit: 'কেজি' | 'গ্রাম' | 'লিটার' | 'পিস';
  moqQty: string;
  variationRows: VariationRow[];
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  sku: '',
  category: 'সাধারণ',
  price: '',
  stock: '10',
  inStock: true,
  pricingMode: 'unit',
  freeDelivery: false,
  variants: '',
  shortDescription: '',
  pkgQty: '1',
  pkgUnit: 'কেজি',
  moqQty: '',
  variationRows: [],
};

function normalizeUnitChoice(u?: string): ProductFormState['pkgUnit'] {
  const low = (u || '').toLowerCase();
  if (low === 'গ্রাম' || low === 'g' || low === 'gm' || low === 'gram') return 'গ্রাম';
  if (low === 'লিটার' || low === 'l' || low === 'ltr' || low === 'liter') return 'লিটার';
  if (low === 'পিস' || low === 'pcs' || low === 'pc') return 'পিস';
  return 'কেজি';
}

function parseVariantsMetadata(raw: string, shortDescription?: string): {
  pricingMode: 'unit' | 'package';
  freeDelivery: boolean;
  pkgQty: string;
  pkgUnit: 'কেজি' | 'গ্রাম' | 'লিটার' | 'পিস';
  moqQty: string;
  variationRows: VariationRow[];
  extraText: string;
} {
  let pkgQty = '1';
  let pkgUnit: 'কেজি' | 'গ্রাম' | 'লিটার' | 'পিস' = 'কেজি';
  let moqQty = '';
  const variationRows: VariationRow[] = [];
  const remainingParts: string[] = [];

  const freeDelivery = isProductFreeDelivery({ variants: raw, shortDescription: shortDescription || '' });
  const pricingMode: 'unit' | 'package' = isProductPackageMode({
    variants: raw,
    shortDescription: shortDescription || '',
  })
    ? 'package'
    : 'unit';

  const parts = (raw || '')
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    if (/^(ফ্রি\s*ডেলিভারি|ডেলিভারি\s*ফ্রি|free\s*delivery)$/i.test(part)) {
      continue;
    }
    const unitModeMatch = part.match(/^একক:\s*(কেজি|গ্রাম|লিটার|পিস|kg|g|l|pcs)$/i);
    if (unitModeMatch) {
      pkgUnit = normalizeUnitChoice(unitModeMatch[1]);
      continue;
    }
    const pkgMatch = part.match(/^প্যাকেজ:\s*([\d.০-৯]+)\s*(কেজি|গ্রাম|লিটার|পিস|kg|g|l|pcs)?$/i);
    if (pkgMatch) {
      pkgQty = digitsToEnglish(pkgMatch[1]);
      pkgUnit = normalizeUnitChoice(pkgMatch[2]);
      continue;
    }
    const moqMatch = part.match(/^MOQ:\s*([\d.০-৯]+)\s*(কেজি|গ্রাম|লিটার|পিস|kg|g|l|pcs)?$/i);
    if (moqMatch) {
      moqQty = digitsToEnglish(moqMatch[1]);
      if (moqMatch[2] && !parts.some((x) => /^প্যাকেজ:|^একক:/i.test(x))) {
        pkgUnit = normalizeUnitChoice(moqMatch[2]);
      }
      continue;
    }
    const varMatch = part.match(/^ভ্যারিয়েশন:\s*(.+)$/i);
    if (varMatch) {
      const items = varMatch[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const item of items) {
        const m = item.match(/^(.+?)\s*(?:৳|Tk\.?\s*)([\d.০-৯]+)$/i);
        if (m) {
          variationRows.push({ label: m[1].trim(), price: digitsToEnglish(m[2].trim()) });
        } else {
          variationRows.push({ label: item, price: '' });
        }
      }
      continue;
    }
    if (/^একক\s*(?:দর|মূল্য):/i.test(part) || /^লিটারভিত্তিক/i.test(part)) {
      continue;
    }
    remainingParts.push(part);
  }

  return {
    pricingMode,
    freeDelivery,
    pkgQty,
    pkgUnit,
    moqQty,
    variationRows,
    extraText: remainingParts.join(' | '),
  };
}

function computeNormalizedUnitPrice(
  price: number,
  pkgQty: number,
  pkgUnit: ProductFormState['pkgUnit']
): { unitPrice: number; baseUnit: 'কেজি' | 'লিটার' | 'পিস'; eligibleForMixed: boolean } {
  const baseQty = pkgUnit === 'গ্রাম' ? pkgQty / 1000 : pkgQty;
  const baseUnit: 'কেজি' | 'লিটার' | 'পিস' =
    pkgUnit === 'গ্রাম' || pkgUnit === 'কেজি'
      ? 'কেজি'
      : pkgUnit === 'লিটার'
        ? 'লিটার'
        : 'পিস';
  const safeBase = baseQty > 0 ? baseQty : 1;
  return {
    unitPrice: Math.round((price / safeBase) * 100) / 100,
    baseUnit,
    eligibleForMixed: baseUnit === 'কেজি',
  };
}

function summarizeProductMoq(product: Product): {
  pricingMode: 'unit' | 'package';
  freeDelivery: boolean;
  isManaged: boolean;
  packageLabel: string;
  moqLabel: string;
  unitLabel: string;
  unitPriceText: string;
  eligibleForMixed: boolean;
  variationsCount: number;
  extraNotes: string;
} {
  const meta = parseVariantsMetadata(product.variants || '', product.shortDescription || '');
  const asciiRaw = digitsToEnglish(`${product.variants || ''} ${product.shortDescription || ''}`);
  const pkgMatch =
    meta.pricingMode === 'package'
      ? asciiRaw.match(/প্যাকেজ\s*(?:\/\s*MOQ)?\s*[:\-]\s*([\d.]+)\s*(কেজি|গ্রাম|লিটার|পিস|kg|g|l|pcs)/i)
      : null;
  const moqMatch = asciiRaw.match(
    /MOQ\s*[:\-]\s*([\d.]+)\s*(কেজি|গ্রাম|লিটার|পিস|kg|g|l|pcs)/i
  );

  if (meta.pricingMode === 'unit') {
    const unitLabel = meta.pkgUnit === 'গ্রাম' ? 'কেজি' : meta.pkgUnit;
    return {
      pricingMode: 'unit',
      freeDelivery: meta.freeDelivery,
      isManaged: Boolean(moqMatch),
      packageLabel: '',
      moqLabel: moqMatch ? `${moqMatch[1]} ${normalizeUnitChoice(moqMatch[2])}` : '',
      unitLabel,
      unitPriceText: `৳${Number(product.price || 0).toLocaleString('en-US')}/${unitLabel}`,
      eligibleForMixed: unitLabel === 'কেজি',
      variationsCount: meta.variationRows.length,
      extraNotes: meta.extraText,
    };
  }

  if (!pkgMatch && !moqMatch) {
    return {
      pricingMode: 'unit',
      freeDelivery: meta.freeDelivery,
      isManaged: false,
      packageLabel: '',
      moqLabel: '',
      unitLabel: meta.pkgUnit,
      unitPriceText: `৳${Number(product.price || 0).toLocaleString('en-US')}`,
      eligibleForMixed: false,
      variationsCount: meta.variationRows.length,
      extraNotes: meta.extraText,
    };
  }

  const pQty = pkgMatch ? Number(pkgMatch[1]) : Number(moqMatch![1]);
  const pUnit = normalizeUnitChoice(pkgMatch ? pkgMatch[2] : moqMatch![2]);
  const mQty = moqMatch ? Number(moqMatch[1]) : pQty;
  const mUnit = normalizeUnitChoice(moqMatch ? moqMatch[2] : pUnit);
  const norm = computeNormalizedUnitPrice(Number(product.price) || 0, pQty > 0 ? pQty : 1, pUnit);

  return {
    pricingMode: 'package',
    freeDelivery: meta.freeDelivery,
    isManaged: true,
    packageLabel: `${pQty} ${pUnit}`,
    moqLabel: `${mQty} ${mUnit}`,
    unitLabel: norm.baseUnit,
    unitPriceText: `৳${norm.unitPrice.toLocaleString('en-US')}/${norm.baseUnit}`,
    eligibleForMixed: norm.eligibleForMixed,
    variationsCount: meta.variationRows.length,
    extraNotes: meta.extraText,
  };
}

function buildVariantsString(form: ProductFormState): string {
  const tokens: string[] = [];
  if (form.freeDelivery) {
    tokens.push('ফ্রি ডেলিভারি');
  }

  const pPrice = Number(form.price);
  const mQty = Number(form.moqQty);

  if (form.pricingMode === 'package') {
    const pQty = Number(form.pkgQty);
    let isLiquid = form.pkgUnit === 'লিটার';
    if (Number.isFinite(pQty) && pQty > 0) {
      tokens.push(`প্যাকেজ: ${pQty} ${form.pkgUnit}`);
      if (Number.isFinite(pPrice) && pPrice > 0) {
        const norm = computeNormalizedUnitPrice(pPrice, pQty, form.pkgUnit);
        tokens.push(`একক মূল্য: ৳${norm.unitPrice}/${norm.baseUnit}`);
        isLiquid = norm.baseUnit === 'লিটার';
      }
    }
    if (Number.isFinite(mQty) && mQty > 0) {
      tokens.push(`MOQ: ${mQty} ${form.pkgUnit}`);
    }
    if (isLiquid) {
      tokens.push('লিটারভিত্তিক');
    }
  } else {
    // Unit-first default mode: NOT a package!
    tokens.push(`একক: ${form.pkgUnit}`);
    if (Number.isFinite(mQty) && mQty > 0) {
      tokens.push(`MOQ: ${mQty} ${form.pkgUnit}`);
    }
    if (form.pkgUnit === 'লিটার') {
      tokens.push('লিটারভিত্তিক');
    }
  }

  const cleanVars = form.variationRows
    .map((r) => ({ label: r.label.trim(), price: r.price.trim() }))
    .filter((r) => r.label.length > 0);
  if (cleanVars.length > 0) {
    const joined = cleanVars
      .map((r) => (r.price ? `${r.label} ৳${r.price}` : r.label))
      .join(', ');
    tokens.push(`ভ্যারিয়েশন: ${joined}`);
  }
  if (form.variants.trim()) {
    tokens.push(form.variants.trim());
  }
  // Keep strictly within Firestore security rule bound (<= 200 chars)
  return tokens.join(' | ').slice(0, 200);
}

export function CatalogView({
  products,
  onProductsChange,
  onDeleteProduct,
  onKnowledgeImported,
  onNavigateAiPolicy,
}: CatalogViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in' | 'out'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Quick Paragraph -> Auto Product Importer inside Products tab
  const [importOpen, setImportOpen] = useState(false);
  const [paragraphText, setParagraphText] = useState('');
  const [importing, setImporting] = useState(false);
  const [applyingFony, setApplyingFony] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Bulk product actions state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category?.trim()) set.add(p.category.trim());
    }
    return Array.from(set).sort();
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category?.trim() !== categoryFilter) return false;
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
        p.variants.toLowerCase().includes(q) ||
        p.shortDescription.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, stockFilter]);

  async function handleImportParagraph() {
    const clean = paragraphText.trim();
    if (clean.length < 10) {
      setImportError('কমপক্ষে ১০ অক্ষরের প্রোডাক্ট প্যারাগ্রাফ লিখুন।');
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
      if (!res.ok) throw new Error(data?.error || 'প্যারাগ্রাফ বিশ্লেষণ করা যায়নি।');
      if (onKnowledgeImported && Array.isArray(data.products) && data.settings) {
        onKnowledgeImported(data.products as Product[], data.settings as StoreSettings);
      } else if (Array.isArray(data.products)) {
        onProductsChange(data.products as Product[]);
      }
      setParagraphText('');
      setImportStatus(
        `সফল! নতুন ${data.addedCount || 0}টি পণ্য যোগ হয়েছে এবং ${data.updatedCount || 0}টি আপডেট হয়েছে।`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setImporting(false);
    }
  }

  async function handleApplyFonyBazar() {
    setApplyingFony(true);
    setImportError(null);
    setImportStatus(null);
    try {
      const res = await apiFetch('/api/catalog/apply-fony-bazar', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Fony Bazar ক্যাটালগ লোড করা যায়নি।');
      if (onKnowledgeImported && Array.isArray(data.products) && data.settings) {
        onKnowledgeImported(data.products as Product[], data.settings as StoreSettings);
      } else if (Array.isArray(data.products)) {
        onProductsChange(data.products as Product[]);
      }
      setImportStatus(
        `Fony Bazar-এর ${data.count || 14}টি পণ্য, সঠিক একক মূল্য এবং MOQ নিয়ম সফলভাবে লোড হয়েছে!`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setApplyingFony(false);
    }
  }

  function openCreateModal() {
    setEditingProduct(null);
    setForm(EMPTY_FORM);
    setError(null);
    setModalOpen(true);
  }

  function openEditModal(product: Product) {
    setEditingProduct(product);
    const meta = parseVariantsMetadata(product.variants || '', product.shortDescription || '');
    setForm({
      name: product.name,
      sku: product.sku,
      category: product.category,
      price: String(product.price),
      stock: String(product.stock),
      inStock: product.inStock,
      pricingMode: meta.pricingMode,
      freeDelivery: meta.freeDelivery,
      variants: meta.extraText,
      shortDescription: product.shortDescription,
      pkgQty: meta.pkgQty,
      pkgUnit: meta.pkgUnit,
      moqQty: meta.moqQty,
      variationRows: meta.variationRows,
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
        variants: buildVariantsString(form),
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
      if (!res.ok) throw new Error(data?.error || 'সংরক্ষণ করা যায়নি।');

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
        setSelectedIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    } finally {
      setDeletingId(null);
    }
  }

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((p) => selectedIds.has(p.id));

  function toggleSelectAllFiltered() {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const p of filtered) next.delete(p.id);
      } else {
        for (const p of filtered) next.add(p.id);
      }
      return next;
    });
  }

  function toggleSelectProduct(id: string) {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function runBulkUpdate(patch: {
    category?: string;
    inStock?: boolean;
    freeDelivery?: boolean;
  }) {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setBulkNotice(null);
    setConfirmBulkDelete(false);
    try {
      const res = await apiFetch('/api/products/bulk-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'বাল্ক আপডেট ব্যর্থ হয়েছে।');
      if (Array.isArray(data.products)) {
        onProductsChange(data.products as Product[]);
      }
      const label = patch.category
        ? `ক্যাটাগরি "${patch.category}"`
        : patch.freeDelivery === true
          ? 'ফ্রি ডেলিভারি চালু'
          : patch.freeDelivery === false
            ? 'ফ্রি ডেলিভারি বন্ধ'
            : patch.inStock === true
              ? 'স্টকে আছে'
              : 'স্টক আউট';
      setBulkNotice({
        text: `${data.updatedCount || ids.length}টি পণ্যে ${label} সফলভাবে প্রয়োগ হয়েছে।`,
      });
      if (patch.category) setBulkCategory('');
    } catch (err) {
      setBulkNotice({
        text: err instanceof Error ? err.message : 'বাল্ক আপডেট ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setBulkBusy(false);
    }
  }

  async function runBulkDelete() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setBulkNotice(null);
    try {
      const res = await apiFetch('/api/products/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'বাল্ক ডিলিট ব্যর্থ হয়েছে।');
      const deletedIds: string[] = Array.isArray(data.deletedIds) ? data.deletedIds : ids;
      if (Array.isArray(data.products)) {
        onProductsChange(data.products as Product[]);
      } else {
        const delSet = new Set(deletedIds);
        onProductsChange(products.filter((p) => !delSet.has(p.id)));
      }
      for (const delId of deletedIds) {
        onDeleteProduct?.(delId);
      }
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
      setBulkNotice({
        text: `${data.deletedCount ?? deletedIds.length}টি প্রোডাক্ট সফলভাবে মুছে ফেলা হয়েছে।`,
      });
    } catch (err) {
      setBulkNotice({
        text: err instanceof Error ? err.message : 'বাল্ক ডিলিট ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Compact Header Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <div>
          <h2 className="text-sm sm:text-base font-semibold text-slate-900">
            মোট প্রোডাক্ট: {products.length}টি
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            ম্যানুয়ালি প্রোডাক্ট, প্যাকেজ, MOQ ও ভ্যারিয়েশন যোগ করুন অথবা প্যারাগ্রাফ পেস্ট করে অটো সাজিয়ে নিন।
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onNavigateAiPolicy && (
            <button
              type="button"
              onClick={onNavigateAiPolicy}
              className="h-9 px-3.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              AI নির্দেশনা ও পলিসি
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className="h-9 px-3.5 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            প্যারাগ্রাফ থেকে অটো অ্যাড
            {importOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="h-9 px-4 bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            নতুন প্রোডাক্ট
          </button>
        </div>
      </div>

      {/* Collapsible Paragraph Auto-Import Panel */}
      {importOpen && (
        <section className="bg-white border border-teal-200 rounded-xl p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-teal-700" />
              প্যারাগ্রাফ লিখে অটোমেটিক প্রোডাক্ট সাজিয়ে নিন
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              যেকোনো প্যারাগ্রাফ বা তালিকা পেস্ট করুন—AI নিজে থেকেই পণ্যের নাম, দাম, প্যাকেজ/ওজন ও বিবরণ আলাদা করে ক্যাটালগে সেভ করে দেবে।
            </p>
          </div>
          <textarea
            rows={5}
            value={paragraphText}
            onChange={(e) => {
              setParagraphText(e.target.value);
              setImportStatus(null);
            }}
            placeholder="যেমন: আমাদের আমন ফুল ফাইবার লাল চাল ৫ কেজি ৬৫০ টাকা, খাঁটি গাওয়া ঘি ৫০০ গ্রাম ৮০০ টাকা, সরিষার তেল ১ লিটার ৩০০ টাকা..."
            className="w-full p-3 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y leading-relaxed"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={applyingFony}
              onClick={handleApplyFonyBazar}
              className="h-9 px-3.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {applyingFony ? 'লোড হচ্ছে...' : 'Fony Bazar ১৪টি পণ্য লোড করুন'}
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={handleImportParagraph}
              className="h-9 px-4 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {importing ? 'সাজানো হচ্ছে...' : 'অটোমেটিক সাজিয়ে প্রোডাক্ট যোগ করুন'}
            </button>
          </div>
        </section>
      )}

      {importError && (
        <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{importError}</span>
        </div>
      )}
      {importStatus && (
        <div className="flex items-start gap-2 p-3 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{importStatus}</span>
        </div>
      )}

      {/* Search & Filters Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[210px] max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="নাম, SKU, ভ্যারিয়েন্ট বা বিবরণ দিয়ে খুঁজুন..."
              className="w-full h-10 pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
            />
          </div>

          {categories.length > 0 && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 px-3 text-xs sm:text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-teal-600"
            >
              <option value="all">সব ক্যাটাগরি</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          )}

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
      </div>

      {/* Contextual Bulk Action Bar */}
      {bulkNotice && (
        <div
          className={`flex items-start justify-between gap-2 p-3 rounded-xl text-xs border ${
            bulkNotice.isError
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-teal-50 border-teal-200 text-teal-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {bulkNotice.isError ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            {bulkNotice.text}
          </span>
          <button
            type="button"
            onClick={() => setBulkNotice(null)}
            className="text-current/70 hover:text-current cursor-pointer"
            aria-label="বার্তা বন্ধ করুন"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="bg-slate-900 text-white rounded-xl p-3.5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold tabular-nums">
              {selectedIds.size}টি প্রোডাক্ট সিলেক্ট করা হয়েছে
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedIds(new Set());
                setConfirmBulkDelete(false);
              }}
              className="text-[11px] text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              সিলেকশন বাদ দিন
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                list="catalog-bulk-categories"
                value={bulkCategory}
                onChange={(e) => setBulkCategory(e.target.value)}
                placeholder="নতুন ক্যাটাগরি লিখুন বা বাছুন"
                className="h-8 px-2.5 text-xs bg-white text-slate-900 rounded-lg border border-slate-300 w-44"
              />
              <datalist id="catalog-bulk-categories">
                {categories.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
              <button
                type="button"
                disabled={bulkBusy || !bulkCategory.trim()}
                onClick={() => void runBulkUpdate({ category: bulkCategory.trim() })}
                className="h-8 px-3 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                <Tag className="h-3.5 w-3.5" />
                ক্যাটাগরি বদলান
              </button>
            </div>

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulkUpdate({ freeDelivery: true })}
              className="h-8 px-2.5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-[11px] font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer"
            >
              <Truck className="h-3.5 w-3.5" />
              ফ্রি ডেলিভারি চালু
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulkUpdate({ freeDelivery: false })}
              className="h-8 px-2.5 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-[11px] font-medium rounded-lg cursor-pointer"
            >
              ফ্রি ডেলিভারি বন্ধ
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulkUpdate({ inStock: true })}
              className="h-8 px-2.5 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-[11px] font-medium rounded-lg cursor-pointer"
            >
              স্টকে আছে
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulkUpdate({ inStock: false })}
              className="h-8 px-2.5 bg-amber-700 hover:bg-amber-600 disabled:opacity-50 text-white text-[11px] font-medium rounded-lg cursor-pointer"
            >
              স্টক আউট
            </button>

            <div className="flex items-center gap-1.5 sm:ml-auto">
              {confirmBulkDelete ? (
                <>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkDelete()}
                    className="h-8 px-3 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    {bulkBusy ? 'মুছে ফেলা হচ্ছে...' : `নিশ্চিত মুছুন (${selectedIds.size})`}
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
                  className="h-8 px-3 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  বাল্ক ডিলিট
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-base font-medium text-slate-900">কোনো প্রোডাক্ট পাওয়া যায়নি</p>
            <p className="text-sm text-slate-500">
              অটো-রিপ্লাই সিস্টেম এই তালিকা থেকেই দাম, প্যাকেজ, একক মূল্য ও স্টক পড়ে কাস্টমারকে উত্তর দেয়।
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
                  <th className="py-3 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      aria-label="সব প্রোডাক্ট সিলেক্ট করুন"
                      className="h-4 w-4 accent-teal-700 rounded cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-4">প্রোডাক্ট ও ধরন</th>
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
                  const moq = summarizeProductMoq(product);
                  const isSelected = selectedIds.has(product.id);
                  return (
                    <tr
                      key={product.id}
                      className={`transition-colors ${
                        isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-3.5 pl-4 pr-2 w-10 align-middle">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectProduct(product.id)}
                          aria-label={`${product.name} সিলেক্ট করুন`}
                          className="h-4 w-4 accent-teal-700 rounded cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-4 min-w-[260px] max-w-[420px]">
                        <div className="flex items-start gap-3">
                          <ProductThumbnail src={product.imageUrl} alt={product.name} />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 truncate">{product.name}</p>
                            {moq.pricingMode === 'package' && moq.isManaged ? (
                              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed tabular-nums">
                                <span className="font-medium text-slate-700">প্যাকেজ: {moq.packageLabel}</span>
                                {' · '}
                                <span className="font-semibold text-teal-800">{moq.unitPriceText}</span>
                                {' · '}
                                <span>MOQ {moq.moqLabel}</span>
                                {' · '}
                                <span
                                  className={
                                    moq.eligibleForMixed ? 'text-slate-500' : 'text-amber-700 font-medium'
                                  }
                                >
                                  {moq.eligibleForMixed ? '১০ কেজি Mixed যোগ্য' : 'লিটার (আলাদা হিসাব)'}
                                </span>
                                {moq.freeDelivery && (
                                  <>
                                    {' · '}
                                    <span className="font-semibold text-emerald-700">ফ্রি ডেলিভারি</span>
                                  </>
                                )}
                                {moq.variationsCount > 0 ? ` · ${moq.variationsCount}টি ভ্যারিয়েশন` : ''}
                              </p>
                            ) : (
                              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed tabular-nums">
                                <span className="font-semibold text-teal-800">{moq.unitPriceText}</span>
                                {' · '}
                                <span>{product.category}</span>
                                {moq.moqLabel ? ` · MOQ ${moq.moqLabel}` : ''}
                                {moq.freeDelivery && (
                                  <>
                                    {' · '}
                                    <span className="font-semibold text-emerald-700">ফ্রি ডেলিভারি</span>
                                  </>
                                )}
                                {moq.variationsCount > 0 ? ` · ${moq.variationsCount}টি ভ্যারিয়েশন` : ''}
                                {moq.extraNotes ? ` · ${moq.extraNotes}` : ''}
                              </p>
                            )}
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

      {/* Add / Edit Product Modal */}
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
                  placeholder="যেমন: আমন ফুল ফাইবার লাল চাল"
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
                    placeholder="FB-01"
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">ক্যাটাগরি</label>
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              {/* Pricing Mode Toggle: Unit-First Default vs Optional Package */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800">মূল্যের ধরন</p>
                  <div className="inline-flex p-0.5 bg-slate-200/80 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, pricingMode: 'unit', pkgQty: '1' })}
                      className={`px-3 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                        form.pricingMode === 'unit'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      একক অনুযায়ী (ডিফল্ট)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          pricingMode: 'package',
                          pkgQty: form.pkgQty && Number(form.pkgQty) > 0 ? form.pkgQty : '1',
                        })
                      }
                      className={`px-3 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                        form.pricingMode === 'package'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      প্যাকেজ হিসেবে (ঐচ্ছিক)
                    </button>
                  </div>
                </div>

                {form.pricingMode === 'package' && Number(form.price) > 0 && Number(form.pkgQty) > 0 && (() => {
                  const norm = computeNormalizedUnitPrice(
                    Number(form.price),
                    Number(form.pkgQty),
                    form.pkgUnit
                  );
                  return (
                    <p className="text-[11px] font-semibold text-teal-800 tabular-nums">
                      অটো হিসাবকৃত একক মূল্য: ৳{norm.unitPrice.toLocaleString('en-US')}/{norm.baseUnit}
                      {norm.baseUnit === 'লিটার' ? ' (১০ কেজি ওজনে যুক্ত নয়)' : ''}
                    </p>
                  );
                })()}

                <div className={form.pricingMode === 'package' ? 'grid grid-cols-3 gap-2.5' : 'grid grid-cols-2 gap-2.5'}>
                  {form.pricingMode === 'package' && (
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">প্যাকেজ পরিমাণ</label>
                      <input
                        type="number"
                        step="0.05"
                        min="0.05"
                        value={form.pkgQty}
                        onChange={(e) => setForm({ ...form, pkgQty: e.target.value })}
                        className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg tabular-nums"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      {form.pricingMode === 'package' ? 'একক' : 'বিক্রয়ের একক'}
                    </label>
                    <select
                      value={form.pkgUnit}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          pkgUnit: e.target.value as ProductFormState['pkgUnit'],
                        })
                      }
                      className="w-full h-9 px-2 text-xs bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="কেজি">কেজি</option>
                      <option value="গ্রাম">গ্রাম</option>
                      <option value="লিটার">লিটার</option>
                      <option value="পিস">পিস</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      সর্বনিম্ন অর্ডার (MOQ · ঐচ্ছিক)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      value={form.moqQty}
                      onChange={(e) => setForm({ ...form, moqQty: e.target.value })}
                      placeholder="খালি = কোনো শর্ত নেই"
                      className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    {form.pricingMode === 'package'
                      ? 'প্যাকেজ মূল্য (টাকা) *'
                      : `প্রতি ${form.pkgUnit} মূল্য (টাকা) *`}
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    placeholder={form.pricingMode === 'package' ? '650' : '150'}
                    className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">স্টক সংখ্যা</label>
                  <input
                    type="number"
                    min="0"
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              {/* Per-Product Free Delivery Option */}
              <label className="flex items-start gap-2.5 p-3 bg-emerald-50/70 border border-emerald-200 rounded-lg text-xs sm:text-sm text-emerald-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.freeDelivery}
                  onChange={(e) => setForm({ ...form, freeDelivery: e.target.checked })}
                  className="h-4 w-4 mt-0.5 accent-emerald-700 rounded shrink-0"
                />
                <span>
                  <strong className="font-semibold">এই প্রোডাক্টে ডেলিভারি ফ্রি</strong>
                  <span className="block text-[11px] text-emerald-800 mt-0.5">
                    চালু করলে এই প্রোডাক্টসহ অর্ডারে ডেলিভারি চার্জ ৳0 ধরা হবে। বন্ধ থাকলে AI নির্দেশনা ও পলিসি ট্যাবের ডিফল্ট/ওজনভিত্তিক নিয়ম প্রযোজ্য হবে।
                  </span>
                </span>
              </label>

              {/* Dynamic Variation Rows Builder */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800">ভ্যারিয়েশন (প্যাকেজ / সাইজ / ওজন)</p>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        variationRows: [...form.variationRows, { label: '', price: '' }],
                      })
                    }
                    className="h-7 px-2.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    ভ্যারিয়েশন যোগ
                  </button>
                </div>
                {form.variationRows.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    একাধিক সাইজ/প্যাকেজ/কালার থাকলে “ভ্যারিয়েশন যোগ” বাটনে ক্লিক করে আলাদা দামসহ যুক্ত করুন।
                  </p>
                ) : (
                  <div className="space-y-2">
                    {form.variationRows.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={row.label}
                          onChange={(e) => {
                            const next = [...form.variationRows];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setForm({ ...form, variationRows: next });
                          }}
                          placeholder="যেমন: ২ কেজি / ৫০০ গ্রাম / লাল"
                          className="col-span-6 h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
                        />
                        <input
                          type="number"
                          min="0"
                          value={row.price}
                          onChange={(e) => {
                            const next = [...form.variationRows];
                            next[idx] = { ...next[idx], price: e.target.value };
                            setForm({ ...form, variationRows: next });
                          }}
                          placeholder="দাম (৳)"
                          className="col-span-4 h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              variationRows: form.variationRows.filter((_, i) => i !== idx),
                            })
                          }
                          className="col-span-2 h-8 text-[11px] text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                        >
                          বাদ
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  অতিরিক্ত নোট / কালার / বিবরণী (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={form.variants}
                  onChange={(e) => setForm({ ...form, variants: e.target.value })}
                  placeholder="যেমন: খাঁটি দেশি / প্রিমিয়াম প্যাকেট"
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  সংক্ষিপ্ত বিবরণ ও গুণগত তথ্য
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
