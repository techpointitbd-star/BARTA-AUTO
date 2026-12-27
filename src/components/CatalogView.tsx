import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  X,
  AlertCircle,
  Sparkles,
  CheckCircle2,
  Save,
  RotateCcw,
  FlaskConical,
  Send,
} from 'lucide-react';
import type { Product, StoreSettings } from '../types';
import { ProductThumbnail } from './ProductThumbnail';
import { apiFetch } from '../utils/api';

interface CatalogViewProps {
  products: Product[];
  knowledgeParagraph?: string;
  settingsUpdatedAt?: string;
  onProductsChange: (next: Product[]) => void;
  onDeleteProduct?: (id: string) => void;
  onSettingsSaved?: (nextSettings: StoreSettings) => void;
  onKnowledgeImported?: (nextProducts: Product[], nextSettings: StoreSettings) => void;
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
  variants: '',
  shortDescription: '',
  pkgQty: '1',
  pkgUnit: 'কেজি',
  moqQty: '1',
  variationRows: [],
};

function parseVariantsMetadata(raw: string): {
  pkgQty: string;
  pkgUnit: 'কেজি' | 'গ্রাম' | 'লিটার' | 'পিস';
  moqQty: string;
  variationRows: VariationRow[];
  extraText: string;
} {
  let pkgQty = '1';
  let pkgUnit: 'কেজি' | 'গ্রাম' | 'লিটার' | 'পিস' = 'কেজি';
  let moqQty = '1';
  const variationRows: VariationRow[] = [];
  const remainingParts: string[] = [];

  const parts = (raw || '')
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    const pkgMatch = part.match(/^প্যাকেজ:\s*([\d.]+)\s*(কেজি|গ্রাম|লিটার|পিস|kg|g|l|pcs)?$/i);
    if (pkgMatch) {
      pkgQty = pkgMatch[1];
      const u = (pkgMatch[2] || '').toLowerCase();
      if (u === 'গ্রাম' || u === 'g') pkgUnit = 'গ্রাম';
      else if (u === 'লিটার' || u === 'l') pkgUnit = 'লিটার';
      else if (u === 'পিস' || u === 'pcs') pkgUnit = 'পিস';
      else pkgUnit = 'কেজি';
      continue;
    }
    const moqMatch = part.match(/^MOQ:\s*([\d.]+)/i);
    if (moqMatch) {
      moqQty = moqMatch[1];
      continue;
    }
    const varMatch = part.match(/^ভ্যারিয়েশন:\s*(.+)$/i);
    if (varMatch) {
      const items = varMatch[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const item of items) {
        const m = item.match(/^(.+?)\s*(?:৳|Tk\.?\s*)([\d.]+)$/i);
        if (m) {
          variationRows.push({ label: m[1].trim(), price: m[2].trim() });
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

  return { pkgQty, pkgUnit, moqQty, variationRows, extraText: remainingParts.join(' | ') };
}

function bnToAsciiDigitsLocal(input: string): string {
  const map: Record<string, string> = {
    '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
    '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
  };
  return (input || '').replace(/[০-৯]/g, (d) => map[d] || d);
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
  isManaged: boolean;
  packageLabel: string;
  moqLabel: string;
  unitPriceText: string;
  eligibleForMixed: boolean;
  extraNotes: string;
} {
  const meta = parseVariantsMetadata(product.variants || '');
  const asciiRaw = bnToAsciiDigitsLocal(`${product.variants || ''} ${product.shortDescription || ''}`);
  const pkgMatch = asciiRaw.match(/প্যাকেজ\s*(?:\/\s*MOQ)?\s*[:\-]\s*([\d.]+)\s*(কেজি|গ্রাম|লিটার|পিস|kg|g|l|pcs)/i);
  const moqMatch = asciiRaw.match(/MOQ\s*[:\-]\s*([\d.]+)\s*(কেজি|গ্রাম|লিটার|পিস|kg|g|l|pcs)/i);

  if (!pkgMatch && !moqMatch) {
    return {
      isManaged: false,
      packageLabel: '',
      moqLabel: '',
      unitPriceText: '',
      eligibleForMixed: false,
      extraNotes: meta.extraText,
    };
  }

  const normalizeUnit = (u?: string): ProductFormState['pkgUnit'] => {
    const low = (u || '').toLowerCase();
    if (low === 'গ্রাম' || low === 'g') return 'গ্রাম';
    if (low === 'লিটার' || low === 'l') return 'লিটার';
    if (low === 'পিস' || low === 'pcs') return 'পিস';
    return 'কেজি';
  };

  const pQty = pkgMatch ? Number(pkgMatch[1]) : Number(moqMatch![1]);
  const pUnit = normalizeUnit(pkgMatch ? pkgMatch[2] : moqMatch![2]);
  const mQty = moqMatch ? Number(moqMatch[1]) : pQty;
  const mUnit = normalizeUnit(moqMatch ? moqMatch[2] : pUnit);
  const norm = computeNormalizedUnitPrice(Number(product.price) || 0, pQty > 0 ? pQty : 1, pUnit);

  return {
    isManaged: true,
    packageLabel: `${pQty} ${pUnit}`,
    moqLabel: `${mQty} ${mUnit}`,
    unitPriceText: `৳${norm.unitPrice.toLocaleString('en-US')}/${norm.baseUnit}`,
    eligibleForMixed: norm.eligibleForMixed,
    extraNotes: meta.extraText,
  };
}

function buildVariantsString(form: ProductFormState): string {
  const tokens: string[] = [];
  const pQty = Number(form.pkgQty);
  const pPrice = Number(form.price);
  let isLiquid = form.pkgUnit === 'লিটার';

  if (Number.isFinite(pQty) && pQty > 0) {
    tokens.push(`প্যাকেজ: ${pQty} ${form.pkgUnit}`);
    if (Number.isFinite(pPrice) && pPrice > 0) {
      const norm = computeNormalizedUnitPrice(pPrice, pQty, form.pkgUnit);
      tokens.push(`একক মূল্য: ৳${norm.unitPrice}/${norm.baseUnit}`);
      isLiquid = norm.baseUnit === 'লিটার';
    }
  }
  const mQty = Number(form.moqQty);
  if (Number.isFinite(mQty) && mQty > 0) {
    tokens.push(`MOQ: ${mQty} ${form.pkgUnit}`);
  }
  if (isLiquid) {
    tokens.push('লিটারভিত্তিক (১০ কেজি ওজনে যুক্ত হয় না)');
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
  return tokens.join(' | ').slice(0, 480);
}

interface DebugMoqResult {
  enabled: boolean;
  verdictCode: 'disabled' | 'no_items' | 'faq' | 'ambiguity' | 'accepted' | 'mixed_10kg_ok' | 'rejected';
  thresholdKg: number;
  items: Array<{
    productId: string;
    productName: string;
    rawQtyText: string;
    quantity: number;
    unitPrice: number;
    unitLabelBn: string;
    lineTotal: number;
    meetsOwnMoq: boolean;
    moqLabel: string;
    eligibleForMixedWeight: boolean;
  }>;
  eligibleWeightKg: number;
  oilLiters: number;
  subtotal: number;
  remainingKgForMixedRule: number;
  accepted: boolean | null;
  reason: string | null;
  ambiguities: Array<{ groupLabel: string; options: string[] }>;
  suggestedReply: string | null;
}

const VERDICT_META: Record<
  DebugMoqResult['verdictCode'],
  { label: string; className: string }
> = {
  accepted: { label: 'গ্রহণযোগ্য (MOQ পূরণ)', className: 'text-teal-800 bg-teal-50 border-teal-200' },
  mixed_10kg_ok: { label: 'গ্রহণযোগ্য (১০ কেজি+ Mixed সুবিধা)', className: 'text-teal-800 bg-teal-50 border-teal-200' },
  rejected: { label: 'প্রত্যাখ্যাত (MOQ কম)', className: 'text-red-800 bg-red-50 border-red-200' },
  ambiguity: { label: 'অস্পষ্ট পণ্য (কাস্টমারকে অপশন চাইবে)', className: 'text-amber-900 bg-amber-50 border-amber-200' },
  faq: { label: 'MOQ নীতিমালা FAQ উত্তর', className: 'text-sky-900 bg-sky-50 border-sky-200' },
  no_items: { label: 'পরিমাণসহ কোনো পণ্য শনাক্ত হয়নি (AI সামলাবে)', className: 'text-slate-700 bg-slate-100 border-slate-200' },
  disabled: { label: 'MOQ নিয়ম বর্তমানে বন্ধ', className: 'text-slate-700 bg-slate-100 border-slate-200' },
};

const QUICK_DEBUG_SAMPLES = [
  {
    label: '১০ কেজি Mixed টেস্ট',
    text: 'আমন ফুল চাল ৪ কেজি আর টেপা বোরো ৩ কেজি আর লাল চিনি ৩ কেজি',
  },
  {
    label: 'তেল আলাদা নিয়ম টেস্ট',
    text: 'আমন ফুল চাল ৪ কেজি + লাল চিনি ৪ কেজি + সরিষার তেল ৩ লিটার',
  },
  {
    label: 'ফুল/হাফ যাচাই টেস্ট',
    text: 'আমন চাল ৩ কেজি দাম কত?',
  },
];

export function CatalogView({
  products,
  knowledgeParagraph = '',
  settingsUpdatedAt = '',
  onProductsChange,
  onDeleteProduct,
  onSettingsSaved,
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
  const [isInstructionDirty, setIsInstructionDirty] = useState(false);
  const [importing, setImporting] = useState(false);
  const [savingInstruction, setSavingInstruction] = useState(false);
  const [applyingFony, setApplyingFony] = useState(false);
  const [resettingMemory, setResettingMemory] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Live Smart Brain (Product & MOQ) Debugger state
  const [debugInput, setDebugInput] = useState('');
  const [debugLoading, setDebugLoading] = useState(false);
  const [debugError, setDebugError] = useState<string | null>(null);
  const [debugResult, setDebugResult] = useState<DebugMoqResult | null>(null);

  async function runMoqDebug(sampleText?: string) {
    const msg = (sampleText ?? debugInput).trim();
    if (!msg) {
      setDebugError('যাচাই করতে একটি কাস্টমার মেসেজ লিখুন।');
      return;
    }
    if (sampleText) setDebugInput(sampleText);
    setDebugLoading(true);
    setDebugError(null);
    try {
      const res = await apiFetch('/api/ai/debug-moq', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'টেস্ট করা যায়নি।');
      }
      setDebugResult(data as DebugMoqResult);
    } catch (err) {
      setDebugError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setDebugLoading(false);
    }
  }

  // Always show the latest saved AI instruction unless the user is actively editing
  useEffect(() => {
    if (!isInstructionDirty) {
      setParagraphText(knowledgeParagraph);
    }
  }, [knowledgeParagraph, isInstructionDirty]);

  async function handleSaveInstructionOnly() {
    const clean = paragraphText.trim();
    setSavingInstruction(true);
    setImportError(null);
    setImportStatus(null);
    try {
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ knowledgeParagraph: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'নির্দেশনা সেভ করা যায়নি।');
      }
      setIsInstructionDirty(false);
      setParagraphText(data.knowledgeParagraph || '');
      onSettingsSaved?.(data as StoreSettings);
      setImportStatus(
        'সর্বশেষ AI নির্দেশনা সফলভাবে সেভ হয়েছে! এখন থেকে অটো-রিপ্লাই ও অর্ডার যাচাইয়ে এই সর্বশেষ নিয়মটিই কার্যকর হবে।'
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setSavingInstruction(false);
    }
  }

  async function handleResetAiMemory() {
    setResettingMemory(true);
    setImportError(null);
    setImportStatus(null);
    try {
      const res = await apiFetch('/api/ai/reset-memory', { method: 'POST' });
      if (!res.ok) throw new Error('মেমরি রিসেট করা যায়নি।');
      setImportStatus(
        'আগের সব চ্যাট মেমরি মুছে ফেলা হয়েছে! এখন থেকে AI শুধুমাত্র সর্বশেষ সেভ করা নির্দেশনা ও ক্যাটালগ অনুসরণ করবে।'
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setResettingMemory(false);
    }
  }

  async function handleApplyFonyBazar() {
    setApplyingFony(true);
    setImportError(null);
    setImportStatus(null);
    try {
      const res = await apiFetch('/api/catalog/apply-fony-bazar', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Fony Bazar ক্যাটালগ লোড করা যায়নি।');
      }
      if (onKnowledgeImported && Array.isArray(data.products) && data.settings) {
        onKnowledgeImported(data.products as Product[], data.settings as StoreSettings);
      } else if (Array.isArray(data.products)) {
        onProductsChange(data.products as Product[]);
      }
      setIsInstructionDirty(false);
      if (data.settings?.knowledgeParagraph) {
        setParagraphText(data.settings.knowledgeParagraph);
      }
      setImportStatus(
        `Fony Bazar-এর ${data.count || 14}টি পণ্য, সঠিক একক মূল্য এবং স্মার্ট MOQ নিয়ম সফলভাবে সেভ হয়েছে!`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setApplyingFony(false);
    }
  }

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
      setIsInstructionDirty(false);
      if (onKnowledgeImported && Array.isArray(data.products) && data.settings) {
        onKnowledgeImported(data.products as Product[], data.settings as StoreSettings);
      } else if (Array.isArray(data.products)) {
        onProductsChange(data.products as Product[]);
      }
      setImportStatus(
        `সফল! নতুন ${data.addedCount || 0} টি পণ্য যোগ হয়েছে, ${data.updatedCount || 0} টি আপডেট হয়েছে এবং আপনার সর্বশেষ নির্দেশনা ও ডেলিভারি নিয়ম সেভ হয়ে গেছে।`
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
    const meta = parseVariantsMetadata(product.variants || '');
    setForm({
      name: product.name,
      sku: product.sku,
      category: product.category,
      price: String(product.price),
      stock: String(product.stock),
      inStock: product.inStock,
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
      {/* Latest Saved AI Instruction & Smart Paragraph Setup */}
      <section className="bg-white border border-teal-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-teal-700" />
              AI-এর সর্বশেষ সেভ করা নির্দেশনা ও নিয়ম
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              এখানে সর্বশেষ যে নিয়মটি সেভ করবেন, AI এবং অর্ডার সিস্টেম ঠিক সেই সর্বশেষ নিয়মটিই স্থায়ীভাবে অনুসরণ করবে। পরে যেকোনো সময় পরিবর্তন করে সেভ করলেই নতুন নিয়ম চালু হবে।
            </p>
          </div>
          <div className="flex flex-col items-start sm:items-end gap-1 shrink-0">
            <span className="text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded px-2 py-0.5">
              {isInstructionDirty
                ? 'অসংরক্ষিত পরিবর্তন আছে'
                : knowledgeParagraph.trim()
                  ? settingsUpdatedAt
                    ? `সর্বশেষ সেভ: ${new Date(settingsUpdatedAt).toLocaleString('bn-BD')}`
                    : 'সর্বশেষ নির্দেশনা সক্রিয়'
                  : 'এখনো নির্দেশনা সেভ হয়নি'}
            </span>
          </div>
        </div>
        <textarea
          rows={8}
          value={paragraphText}
          onChange={(e) => {
            setParagraphText(e.target.value);
            setIsInstructionDirty(true);
            setImportStatus(null);
          }}
          placeholder="আপনার দোকানের নিয়ম, MOQ নীতিমালা, ডেলিভারি চার্জ ও কাস্টমারের সাথে কথা বলার নির্দেশনা এখানে লিখে সেভ করুন..."
          className="w-full p-3 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y leading-relaxed"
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={applyingFony}
              onClick={handleApplyFonyBazar}
              className="h-9 px-3.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {applyingFony ? 'লোড হচ্ছে...' : 'Fony Bazar ১৪টি পণ্য ও MOQ লোড করুন'}
            </button>
            <button
              type="button"
              disabled={resettingMemory}
              onClick={handleResetAiMemory}
              className="h-9 px-3.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-50 text-amber-900 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {resettingMemory ? 'রিসেট হচ্ছে...' : 'আগের চ্যাট মেমরি ভুলে নতুন নিয়ম চালু'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingInstruction}
              onClick={handleSaveInstructionOnly}
              className="h-9 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {savingInstruction ? 'সেভ হচ্ছে...' : 'শুধু নির্দেশনা সেভ করুন'}
            </button>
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
        </div>
      </section>

      {/* AI Smart Brain Tester (Live Product & MOQ Debugger) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-teal-700" />
              AI স্মার্ট ব্রেইন টেস্টার (পণ্য, একক মূল্য ও MOQ যাচাই)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              কাস্টমার যেভাবে মেসেজ লিখতে পারে তা লিখে সাথে সাথে দেখুন সিস্টেম কীভাবে পণ্য, একক মূল্য, তেলের আলাদা হিসাব ও MOQ সিদ্ধান্ত নিচ্ছে।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_DEBUG_SAMPLES.map((s) => (
              <button
                key={s.label}
                type="button"
                disabled={debugLoading}
                onClick={() => void runMoqDebug(s.text)}
                className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer disabled:opacity-50"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runMoqDebug();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={debugInput}
            onChange={(e) => setDebugInput(e.target.value)}
            placeholder="যেমন: আমন ফুল চাল ৩ কেজি আর লাল চিনি ২ কেজি আর সরিষার তেল ২ লিটার"
            className="flex-1 h-10 px-3.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            disabled={debugLoading}
            className="h-10 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            {debugLoading ? 'যাচাই হচ্ছে...' : 'যাচাই করুন'}
          </button>
        </form>

        {debugError && (
          <div className="flex items-start gap-2 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{debugError}</span>
          </div>
        )}

        {debugResult && (
          <div className="border border-slate-200 rounded-lg bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold px-2.5 py-1 border rounded-md ${VERDICT_META[debugResult.verdictCode].className}`}
              >
                {VERDICT_META[debugResult.verdictCode].label}
              </span>
              {debugResult.items.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700 tabular-nums">
                  <span>যোগ্য ওজন: <strong className="text-slate-900">{debugResult.eligibleWeightKg} কেজি</strong></span>
                  {debugResult.oilLiters > 0 && (
                    <span>সরিষার তেল (আলাদা): <strong className="text-amber-800">{debugResult.oilLiters} লিটার</strong></span>
                  )}
                  <span>সাবটোটাল: <strong className="text-teal-800">৳{debugResult.subtotal.toLocaleString('en-US')}</strong></span>
                </div>
              )}
            </div>

            {debugResult.items.length > 0 && (
              <div className="overflow-x-auto bg-white border border-slate-200 rounded-md">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2 px-3">শনাক্তকৃত পণ্য</th>
                      <th className="py-2 px-3 whitespace-nowrap">পরিমাণ</th>
                      <th className="py-2 px-3 whitespace-nowrap text-right">একক মূল্য</th>
                      <th className="py-2 px-3 whitespace-nowrap text-right">মোট</th>
                      <th className="py-2 px-3 whitespace-nowrap">MOQ ও হিসাব</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {debugResult.items.map((it) => (
                      <tr key={it.productId}>
                        <td className="py-2 px-3 font-medium text-slate-900">{it.productName}</td>
                        <td className="py-2 px-3 tabular-nums text-slate-700">{it.rawQtyText}</td>
                        <td className="py-2 px-3 tabular-nums text-right text-slate-700">
                          ৳{it.unitPrice.toLocaleString('en-US')}/{it.unitLabelBn}
                        </td>
                        <td className="py-2 px-3 tabular-nums text-right font-semibold text-slate-900">
                          ৳{it.lineTotal.toLocaleString('en-US')}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span className={it.meetsOwnMoq ? 'text-teal-700' : 'text-amber-700'}>
                            {it.meetsOwnMoq ? `MOQ পূর্ণ (${it.moqLabel})` : `MOQ কম (${it.moqLabel})`}
                          </span>
                          <span className="text-slate-400"> · </span>
                          <span className={it.eligibleForMixedWeight ? 'text-slate-600' : 'text-amber-800'}>
                            {it.eligibleForMixedWeight ? 'ওজনে যোগ্য' : 'লিটার (আলাদা)'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {debugResult.suggestedReply && (
              <div className="bg-white border border-slate-200 rounded-md p-3">
                <p className="text-[11px] font-medium text-slate-500 mb-1.5">কাস্টমার যে উত্তরটি পাবে:</p>
                <p className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                  {debugResult.suggestedReply}
                </p>
              </div>
            )}
          </div>
        )}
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
                  const moq = summarizeProductMoq(product);
                  return (
                    <tr
                      key={product.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3.5 px-4 min-w-[260px] max-w-[400px]">
                        <div className="flex items-start gap-3">
                          <ProductThumbnail src={product.imageUrl} alt={product.name} />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 truncate">{product.name}</p>
                            {moq.isManaged ? (
                              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed tabular-nums">
                                <span className="font-medium text-slate-700">{moq.packageLabel}</span>
                                {' · '}
                                <span className="font-semibold text-teal-800">{moq.unitPriceText}</span>
                                {' · '}
                                <span>MOQ {moq.moqLabel}</span>
                                {' · '}
                                <span className={moq.eligibleForMixed ? 'text-slate-500' : 'text-amber-700 font-medium'}>
                                  {moq.eligibleForMixed ? '১০ কেজি Mixed যোগ্য' : 'লিটার (আলাদা হিসাব)'}
                                </span>
                              </p>
                            ) : (
                              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                {product.category}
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
                  placeholder="যেমন: আপনার পণ্যের নাম"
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
                    placeholder="PRD-001"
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

              {/* Structured Package & MOQ Builder */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800">প্যাকেজ ও MOQ বিল্ডার</p>
                  {Number(form.price) > 0 && Number(form.pkgQty) > 0 && (() => {
                    const norm = computeNormalizedUnitPrice(Number(form.price), Number(form.pkgQty), form.pkgUnit);
                    return (
                      <span className="text-[11px] font-semibold text-teal-800 tabular-nums">
                        একক মূল্য: ৳{norm.unitPrice.toLocaleString('en-US')}/{norm.baseUnit}
                        {norm.baseUnit === 'লিটার' ? ' (ওজনে যুক্ত নয়)' : ''}
                      </span>
                    );
                  })()}
                </div>
                <div className="grid grid-cols-3 gap-2.5">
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
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">একক</label>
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
                    <label className="block text-[11px] text-slate-600 mb-1">সর্বনিম্ন অর্ডার (MOQ)</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.05"
                      value={form.moqQty}
                      onChange={(e) => setForm({ ...form, moqQty: e.target.value })}
                      className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                </div>
              </div>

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
