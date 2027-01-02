import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownWideNarrow,
  ArrowRight,
  ArrowUpNarrowWide,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GripVertical,
  ImagePlus,
  Link2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Truck,
  Warehouse,
  X,
} from 'lucide-react';
import type {
  InventoryConfig,
  InventoryStockMode,
  Product,
  ProfitLossConfig,
  StoreSettings,
} from '../types';
import { ProductThumbnail } from './ProductThumbnail';
import { BulkActionDock } from './BulkActionDock';
import { apiFetch } from '../utils/api';
import { digitsToEnglish } from '../utils/contact';
import { isProductFreeDelivery, isProductPackageMode } from '../utils/delivery';
import { normalizeInventoryConfig } from '../utils/inventory';
import { getDhakaDateKey, getUniversalCostAtDate } from '../utils/profitLoss';

interface CatalogViewProps {
  products: Product[];
  financeConfig?: ProfitLossConfig;
  inventoryConfig?: InventoryConfig;
  onInventorySaved?: (next: InventoryConfig) => Promise<boolean | void> | void;
  onUpdateUniversalCost?: (input: {
    costKey: string;
    unitCost: number;
    effectiveDate?: string;
    baselineCost?: number;
    note?: string;
  }) => Promise<boolean> | boolean | void;
  onProductsChange: (next: Product[]) => void;
  onDeleteProduct?: (id: string) => void | Promise<boolean>;
  onKnowledgeImported?: (nextProducts: Product[], nextSettings: StoreSettings) => void;
  onNavigateAiPolicy?: () => void;
}

type UnitChoice = 'কেজি' | 'গ্রাম' | 'লিটার' | 'মিলি' | 'পিস' | 'বোতল' | 'প্যাকেট';

const UNIT_OPTIONS: UnitChoice[] = ['কেজি', 'গ্রাম', 'লিটার', 'মিলি', 'পিস', 'বোতল', 'প্যাকেট'];

interface VariationRow {
  label: string;
  price: string;
}

interface ProductFormState {
  name: string;
  price: string;
  pkgQty: string;
  pkgUnit: UnitChoice;
  category: string;
  stock: string;
  sku: string;
  shortDescription: string;
  variationRows: VariationRow[];
  pricingMode: 'unit' | 'package';
  moqQty: string;
  freeDelivery: boolean;
  inStock: boolean;
  extraNotes: string;
  images: string[];
  imageUrlInput: string;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  price: '',
  pkgQty: '1',
  pkgUnit: 'কেজি',
  category: 'সাধারণ',
  stock: '50',
  sku: '',
  shortDescription: '',
  variationRows: [],
  pricingMode: 'unit',
  moqQty: '',
  freeDelivery: false,
  inStock: true,
  extraNotes: '',
  images: [],
  imageUrlInput: '',
};

const MAX_PRODUCT_IMAGES = 4;

function getProductImageList(p: Product): string[] {
  const list = Array.isArray(p.images) ? p.images : [];
  const merged = [p.imageUrl, ...list]
    .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    .map((u) => u.trim());
  return Array.from(new Set(merged)).slice(0, MAX_PRODUCT_IMAGES);
}

async function compressProductImageFile(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('সঠিক ছবি ফাইল নির্বাচন করুন।'));
    image.src = rawDataUrl;
  });

  const maxDim = 720;
  let w = img.naturalWidth || img.width || maxDim;
  let h = img.naturalHeight || img.height || maxDim;
  if (w > maxDim || h > maxDim) {
    const ratio = Math.min(maxDim / w, maxDim / h);
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl.slice(0, 145000);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  let out = canvas.toDataURL('image/jpeg', 0.8);
  if (out.length > 110000) {
    out = canvas.toDataURL('image/jpeg', 0.62);
  }
  if (out.length > 135000) {
    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = Math.max(1, Math.round(w * 0.72));
    smallCanvas.height = Math.max(1, Math.round(h * 0.72));
    const sCtx = smallCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
      sCtx.drawImage(img, 0, 0, smallCanvas.width, smallCanvas.height);
      out = smallCanvas.toDataURL('image/jpeg', 0.6);
    }
  }
  return out;
}

const QUICK_VARIANT_PRESETS: Record<'weight' | 'liquid' | 'count', string[]> = {
  weight: ['৫০০ গ্রাম', '১ কেজি', '২ কেজি', '৫ কেজি'],
  liquid: ['২৫০ মিলি', '৫০০ মিলি', '১ লিটার', '২ লিটার'],
  count: ['১ পিস', '৩ পিস', '৬ পিস', '১২ পিস'],
};

const VARIANT_MAX_CHARS = 200;
const DESC_MAX_CHARS = 500;

function normalizeUnitChoice(u?: string): UnitChoice {
  const low = (u || '').toLowerCase();
  if (low === 'গ্রাম' || low === 'g' || low === 'gm' || low === 'gram') return 'গ্রাম';
  if (low === 'লিটার' || low === 'l' || low === 'ltr' || low === 'liter') return 'লিটার';
  if (low === 'মিলি' || low === 'ml') return 'মিলি';
  if (low === 'বোতল' || low === 'bottle') return 'বোতল';
  if (low === 'প্যাকেট' || low === 'packet') return 'প্যাকেট';
  if (low === 'পিস' || low === 'pcs' || low === 'pc') return 'পিস';
  return 'কেজি';
}

function getUnitPresetGroup(unit: UnitChoice): 'weight' | 'liquid' | 'count' {
  if (unit === 'কেজি' || unit === 'গ্রাম') return 'weight';
  if (unit === 'লিটার' || unit === 'মিলি') return 'liquid';
  return 'count';
}

function computeNormalizedUnitPrice(
  price: number,
  pkgQty: number,
  pkgUnit: UnitChoice
): { unitPrice: number; baseUnit: 'কেজি' | 'লিটার' | 'পিস'; eligibleForMixed: boolean } {
  let baseQty = pkgQty;
  let baseUnit: 'কেজি' | 'লিটার' | 'পিস' = 'পিস';

  if (pkgUnit === 'গ্রাম') {
    baseQty = pkgQty / 1000;
    baseUnit = 'কেজি';
  } else if (pkgUnit === 'কেজি') {
    baseUnit = 'কেজি';
  } else if (pkgUnit === 'মিলি') {
    baseQty = pkgQty / 1000;
    baseUnit = 'লিটার';
  } else if (pkgUnit === 'লিটার') {
    baseUnit = 'লিটার';
  } else {
    baseUnit = 'পিস';
  }

  const safeBase = baseQty > 0 ? baseQty : 1;
  return {
    unitPrice: Math.round((price / safeBase) * 100) / 100,
    baseUnit,
    eligibleForMixed: baseUnit === 'কেজি',
  };
}

function parseVariantsMetadata(
  raw: string,
  shortDescription?: string
): {
  pricingMode: 'unit' | 'package';
  freeDelivery: boolean;
  pkgQty: string;
  pkgUnit: UnitChoice;
  moqQty: string;
  variationRows: VariationRow[];
  extraText: string;
} {
  let pkgQty = '1';
  let pkgUnit: UnitChoice = 'কেজি';
  let moqQty = '';
  const variationRows: VariationRow[] = [];
  const remainingParts: string[] = [];

  const freeDelivery = isProductFreeDelivery({
    variants: raw,
    shortDescription: shortDescription || '',
  });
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
    const unitModeMatch = part.match(
      /^একক:\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|g|l|ml|pcs|bottle|packet)$/i
    );
    if (unitModeMatch) {
      pkgUnit = normalizeUnitChoice(unitModeMatch[1]);
      continue;
    }
    const pkgMatch = part.match(
      /^প্যাকেজ:\s*([\d.০-৯]+)\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|g|l|ml|pcs|bottle|packet)?$/i
    );
    if (pkgMatch) {
      pkgQty = digitsToEnglish(pkgMatch[1]);
      pkgUnit = normalizeUnitChoice(pkgMatch[2]);
      continue;
    }
    const moqMatch = part.match(
      /^MOQ:\s*([\d.০-৯]+)\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|g|l|ml|pcs|bottle|packet)?$/i
    );
    if (moqMatch) {
      moqQty = digitsToEnglish(moqMatch[1]);
      if (moqMatch[2] && !parts.some((x) => /^প্যাকেজ:|^একক:/i.test(x))) {
        pkgUnit = normalizeUnitChoice(moqMatch[2]);
      }
      continue;
    }
    const varMatch = part.match(/^(?:ভ্যারিয়েশন|ভেরিয়েন্ট|ভ্যারিয়েন্ট|variants?)\s*[:\-]\s*(.+)$/i);
    if (varMatch) {
      const items = varMatch[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const item of items) {
        const m = item.match(/^(.+?)\s*(?:৳|tk\.?\s*|=\s*৳?)\s*([\d,০-৯.]+)\s*(?:টাকা|taka|tk)?$/i);
        if (m) {
          variationRows.push({
            label: m[1].replace(/[-–—:\s]+$/, '').trim(),
            price: digitsToEnglish(m[2].replace(/,/g, '').trim()),
          });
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

function summarizeProduct(product: Product): {
  pricingMode: 'unit' | 'package';
  freeDelivery: boolean;
  qtyUnitText: string;
  unitPriceText: string;
  moqLabel: string;
  eligibleForMixed: boolean;
  isLiquid: boolean;
  variations: VariationRow[];
  extraNotes: string;
} {
  const meta = parseVariantsMetadata(product.variants || '', product.shortDescription || '');
  const asciiRaw = digitsToEnglish(`${product.variants || ''} ${product.shortDescription || ''}`);
  const pkgMatch =
    meta.pricingMode === 'package'
      ? asciiRaw.match(
          /প্যাকেজ\s*(?:\/\s*MOQ)?\s*[:\-]\s*([\d.]+)\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|g|l|ml|pcs|bottle|packet)/i
        )
      : null;
  const moqMatch = asciiRaw.match(
    /MOQ\s*[:\-]\s*([\d.]+)\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|g|l|ml|pcs|bottle|packet)/i
  );

  if (meta.pricingMode === 'package' && (pkgMatch || moqMatch)) {
    const pQty = pkgMatch ? Number(pkgMatch[1]) : Number(moqMatch![1]);
    const pUnit = normalizeUnitChoice(pkgMatch ? pkgMatch[2] : moqMatch![2]);
    const mQty = moqMatch ? Number(moqMatch[1]) : pQty;
    const mUnit = normalizeUnitChoice(moqMatch ? moqMatch[2] : pUnit);
    const norm = computeNormalizedUnitPrice(
      Number(product.price) || 0,
      pQty > 0 ? pQty : 1,
      pUnit
    );
    return {
      pricingMode: 'package',
      freeDelivery: meta.freeDelivery,
      qtyUnitText: `${pQty} ${pUnit}`,
      unitPriceText: `৳${norm.unitPrice.toLocaleString('en-US')}/${norm.baseUnit}`,
      moqLabel: `${mQty} ${mUnit}`,
      eligibleForMixed: norm.eligibleForMixed,
      isLiquid: norm.baseUnit === 'লিটার',
      variations: meta.variationRows,
      extraNotes: meta.extraText,
    };
  }

  const unitLabel = meta.pkgUnit;
  const isLiquid = unitLabel === 'লিটার' || unitLabel === 'মিলি';
  return {
    pricingMode: 'unit',
    freeDelivery: meta.freeDelivery,
    qtyUnitText: `${Number(meta.pkgQty) > 0 ? meta.pkgQty : 1} ${unitLabel}`,
    unitPriceText: `৳${Number(product.price || 0).toLocaleString('en-US')}/${unitLabel}`,
    moqLabel: moqMatch ? `${moqMatch[1]} ${normalizeUnitChoice(moqMatch[2])}` : '',
    eligibleForMixed: unitLabel === 'কেজি' || unitLabel === 'গ্রাম',
    isLiquid,
    variations: meta.variationRows,
    extraNotes: meta.extraText,
  };
}

function buildVariantsString(form: ProductFormState): string {
  const tokens: string[] = [];
  if (form.freeDelivery) {
    tokens.push('ফ্রি ডেলিভারি');
  }

  const pPrice = Number(digitsToEnglish(form.price));
  const rawQty = Number(digitsToEnglish(form.pkgQty));
  const pQty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1;
  const mQty = Number(digitsToEnglish(form.moqQty));

  const cleanVars = form.variationRows
    .map((r) => ({
      label: r.label.trim(),
      price: digitsToEnglish(r.price).trim(),
    }))
    .filter((r) => r.label.length > 0);

  // Automatically treat as package when qty != 1 or unit is gram/ml, or when merchant enables package/MOQ mode
  const usePackageMode =
    form.pricingMode === 'package' ||
    pQty !== 1 ||
    form.pkgUnit === 'গ্রাম' ||
    form.pkgUnit === 'মিলি';

  if (usePackageMode) {
    const norm = computeNormalizedUnitPrice(pPrice || 0, pQty, form.pkgUnit);
    tokens.push(`প্যাকেজ: ${pQty} ${form.pkgUnit}`);
    if (cleanVars.length === 0 && Number.isFinite(pPrice) && pPrice > 0) {
      tokens.push(`একক মূল্য: ৳${norm.unitPrice}/${norm.baseUnit}`);
    }
    if (Number.isFinite(mQty) && mQty > 0) {
      tokens.push(`MOQ: ${mQty} ${form.pkgUnit}`);
    }
    if (norm.baseUnit === 'লিটার') {
      tokens.push('লিটারভিত্তিক');
    }
  } else {
    tokens.push(`একক: ${form.pkgUnit}`);
    if (Number.isFinite(mQty) && mQty > 0) {
      tokens.push(`MOQ: ${mQty} ${form.pkgUnit}`);
    }
    if (form.pkgUnit === 'লিটার') {
      tokens.push('লিটারভিত্তিক');
    }
  }

  if (cleanVars.length > 0) {
    const joined = cleanVars
      .map((r) => (r.price ? `${r.label} ৳${r.price}` : r.label))
      .join(', ');
    tokens.push(`ভেরিয়েন্ট: ${joined}`);
  }
  if (form.extraNotes.trim()) {
    tokens.push(form.extraNotes.trim());
  }
  return tokens.join(' | ');
}

function buildLiveReplyPreview(form: ProductFormState): string {
  const name = form.name.trim() || 'আপনার প্রোডাক্ট';
  const cleanVars = form.variationRows
    .map((r) => ({ label: r.label.trim(), price: digitsToEnglish(r.price).trim() }))
    .filter((r) => r.label.length > 0);
  const deliveryLine = form.freeDelivery
    ? 'সাথে ডেলিভারি একদম ফ্রি।'
    : 'ডেলিভারি ঢাকার ভেতরে ৳70, বাইরে ৳130।';

  if (cleanVars.length > 0) {
    const lines = cleanVars.map((v) =>
      v.price ? `• ${v.label} — ৳${Number(v.price).toLocaleString('en-US')}` : `• ${v.label}`
    );
    return [
      `জি ভাইয়া, ${name}-এর এই ভেরিয়েন্টগুলো আছে:`,
      ...lines,
      deliveryLine,
      'কোনটা নেবেন, পরিমাণ, ঠিকানা আর ফোন নাম্বারটা জানালেই অর্ডার করে দিচ্ছি।',
    ].join('\n');
  }

  const price = Number(digitsToEnglish(form.price)) || 0;
  const qty = Number(digitsToEnglish(form.pkgQty)) || 1;
  const priceLine =
    qty !== 1 || form.pkgUnit === 'গ্রাম' || form.pkgUnit === 'মিলি'
      ? `${qty} ${form.pkgUnit} ৳${price.toLocaleString('en-US')}`
      : `প্রতি ${form.pkgUnit} ৳${price.toLocaleString('en-US')}`;

  return [
    `জি ভাইয়া, ${name} ${priceLine}। ${deliveryLine}`,
    'নিতে চাইলে পরিমাণ, ঠিকানা আর ফোন নাম্বারটা দিন।',
  ].join('\n');
}

export function CatalogView({
  products,
  financeConfig,
  inventoryConfig,
  onInventorySaved,
  onUpdateUniversalCost,
  onProductsChange,
  onDeleteProduct,
  onKnowledgeImported,
  onNavigateAiPolicy,
}: CatalogViewProps) {
  const todayDhaka = useMemo(() => getDhakaDateKey(new Date()), []);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in' | 'out'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [universalCostInput, setUniversalCostInput] = useState('');
  const [universalCostDate, setUniversalCostDate] = useState(todayDhaka);
  const [initialUniversalCost, setInitialUniversalCost] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [draggedVariantIdx, setDraggedVariantIdx] = useState<number | null>(null);
  const [dragOverVariantIdx, setDragOverVariantIdx] = useState<number | null>(null);
  const allowVariantDragRef = useRef(false);

  // Collapsible paragraph importer
  const [importOpen, setImportOpen] = useState(false);
  const [paragraphText, setParagraphText] = useState('');
  const [importing, setImporting] = useState(false);
  const [applyingFony, setApplyingFony] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Bulk actions
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkSupplierId, setBulkSupplierId] = useState('');
  const [bulkPriceMode, setBulkPriceMode] = useState<'pct_add' | 'pct_sub' | 'fix_add' | 'fix_sub' | 'set'>('pct_add');
  const [bulkPriceValue, setBulkPriceValue] = useState('');
  const [bulkStockMode, setBulkStockMode] = useState<'add' | 'subtract' | 'set'>('add');
  const [bulkStockValue, setBulkStockValue] = useState('');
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

  const stats = useMemo(() => {
    let inStockCount = 0;
    let withVariantsCount = 0;
    let freeDeliveryCount = 0;
    for (const p of products) {
      if (p.inStock && p.stock > 0) inStockCount++;
      const s = summarizeProduct(p);
      if (s.variations.length > 0) withVariantsCount++;
      if (s.freeDelivery) freeDeliveryCount++;
    }
    return {
      total: products.length,
      inStockCount,
      withVariantsCount,
      freeDeliveryCount,
    };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category?.trim() !== categoryFilter) return false;
      const matchesStock =
        stockFilter === 'all'
          ? true
          : stockFilter === 'in'
            ? p.inStock && p.stock > 0
            : !p.inStock || p.stock <= 0;
      if (!matchesStock) return false;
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

  const builtVariantsPreview = useMemo(() => buildVariantsString(form), [form]);
  const variantsLength = builtVariantsPreview.length;
  const replyPreview = useMemo(() => buildLiveReplyPreview(form), [form]);
  const unitPresetGroup = getUnitPresetGroup(form.pkgUnit);

  const liveUnitCalc = useMemo(() => {
    const price = Number(digitsToEnglish(form.price));
    const qty = Number(digitsToEnglish(form.pkgQty));
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0) return null;
    if (qty === 1 && form.pkgUnit !== 'গ্রাম' && form.pkgUnit !== 'মিলি') return null;
    return computeNormalizedUnitPrice(price, qty, form.pkgUnit);
  }, [form.price, form.pkgQty, form.pkgUnit]);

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
        `Fony Bazar-এর ${data.count || 14}টি পণ্য, সঠিক একক মূল্য এবং MOQ নিয়ম সফলভাবে লোড হয়েছে।`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setApplyingFony(false);
    }
  }

  function openCreateModal() {
    setEditingProduct(null);
    setForm({
      ...EMPTY_FORM,
      category: categoryFilter !== 'all' ? categoryFilter : categories[0] || 'সাধারণ',
    });
    setUniversalCostInput('');
    setUniversalCostDate(todayDhaka);
    setInitialUniversalCost(0);
    setError(null);
    setModalOpen(true);
  }

  function openEditModal(product: Product) {
    setEditingProduct(product);
    const meta = parseVariantsMetadata(product.variants || '', product.shortDescription || '');
    const activeCost = getUniversalCostAtDate(financeConfig, product.id, product.name, todayDhaka);
    const invCost =
      inventoryConfig?.itemStates?.find((s) => s.productId === product.id)?.avgCostPrice || 0;
    const baseCost = activeCost?.unitCost || (invCost > 0 ? invCost : 0);
    setForm({
      name: product.name,
      price: String(product.price),
      pkgQty: meta.pkgQty,
      pkgUnit: meta.pkgUnit,
      category: product.category || 'সাধারণ',
      stock: String(product.stock),
      sku: product.sku || '',
      shortDescription: product.shortDescription || '',
      variationRows: meta.variationRows,
      pricingMode: meta.pricingMode,
      moqQty: meta.moqQty,
      freeDelivery: meta.freeDelivery,
      inStock: product.inStock,
      extraNotes: meta.extraText,
      images: getProductImageList(product),
      imageUrlInput: '',
    });
    setUniversalCostInput(baseCost > 0 ? String(baseCost) : '');
    setUniversalCostDate(todayDhaka);
    setInitialUniversalCost(baseCost);
    setError(null);
    setModalOpen(true);
  }

  async function handleProductPhotoFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const remaining = MAX_PRODUCT_IMAGES - form.images.length;
    if (remaining <= 0) {
      setError(`সর্বোচ্চ ${MAX_PRODUCT_IMAGES}টি ছবি যোগ করা যাবে।`);
      return;
    }
    const files = Array.from(fileList).slice(0, remaining);
    try {
      const compressed = await Promise.all(files.map((f) => compressProductImageFile(f)));
      setForm((prev) => ({
        ...prev,
        images: Array.from(new Set([...prev.images, ...compressed])).slice(0, MAX_PRODUCT_IMAGES),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ছবি প্রসেস করা যায়নি।');
    }
  }

  function handleAddImageUrl() {
    const raw = form.imageUrlInput.trim();
    if (!raw) return;
    if (!/^(https?:\/\/|\/uploads\/)/i.test(raw)) {
      setError('সঠিক ছবির URL দিন (https://... দিয়ে শুরু)।');
      return;
    }
    if (form.images.length >= MAX_PRODUCT_IMAGES) {
      setError(`সর্বোচ্চ ${MAX_PRODUCT_IMAGES}টি ছবি যোগ করা যাবে।`);
      return;
    }
    setError(null);
    setForm((prev) => ({
      ...prev,
      images: Array.from(new Set([...prev.images, raw])).slice(0, MAX_PRODUCT_IMAGES),
      imageUrlInput: '',
    }));
  }

  function normalizeVariantLabel(text: string): string {
    return digitsToEnglish(text).trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function addPresetVariant(label: string) {
    const target = normalizeVariantLabel(label);
    if (form.variationRows.some((r) => normalizeVariantLabel(r.label) === target)) return;
    setForm({
      ...form,
      variationRows: [...form.variationRows, { label, price: '' }],
    });
  }

  function moveVariantRow(fromIdx: number, toIdx: number) {
    setForm((prev) => {
      if (
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= prev.variationRows.length ||
        toIdx >= prev.variationRows.length ||
        fromIdx === toIdx
      ) {
        return prev;
      }
      const next = [...prev.variationRows];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, variationRows: next };
    });
  }

  function getVariantSortMeta(row: VariationRow): {
    isEmpty: boolean;
    group: number;
    value: number;
    price: number;
  } {
    const cleanLabel = normalizeVariantLabel(row.label);
    const parsedPrice = Number(digitsToEnglish(row.price).replace(/,/g, ''));
    const price = Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : Number.POSITIVE_INFINITY;
    if (!cleanLabel) {
      return { isEmpty: true, group: 99, value: Number.POSITIVE_INFINITY, price };
    }

    const unitMatch = cleanLabel.match(
      /(\d+(?:\.\d+)?)\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|প্যাক|bottle|packet|piece|liter|litre|kilo|gram|pack|pcs|ltr|gm|ml|pc|kg|g|l)(?=$|[\s,\-–—\/()৳])/i
    );
    if (unitMatch) {
      const num = Number(unitMatch[1]);
      const unit = unitMatch[2].toLowerCase();
      if (unit === 'গ্রাম' || unit === 'g' || unit === 'gm' || unit === 'gram') {
        return { isEmpty: false, group: 1, value: num, price };
      }
      if (unit === 'কেজি' || unit === 'kg' || unit === 'kilo') {
        return { isEmpty: false, group: 1, value: num * 1000, price };
      }
      if (unit === 'মিলি' || unit === 'ml') {
        return { isEmpty: false, group: 2, value: num, price };
      }
      if (unit === 'লিটার' || unit === 'l' || unit === 'ltr' || unit === 'liter' || unit === 'litre') {
        return { isEmpty: false, group: 2, value: num * 1000, price };
      }
      if (unit === 'পিস' || unit === 'pc' || unit === 'pcs' || unit === 'piece') {
        return { isEmpty: false, group: 3, value: num, price };
      }
      if (unit === 'বোতল' || unit === 'bottle') {
        return { isEmpty: false, group: 4, value: num, price };
      }
      return { isEmpty: false, group: 5, value: num, price };
    }

    const numMatch = cleanLabel.match(/(\d+(?:\.\d+)?)/);
    if (numMatch) {
      return { isEmpty: false, group: 6, value: Number(numMatch[1]), price };
    }

    return {
      isEmpty: false,
      group: 9,
      value: Number.isFinite(price) ? price : Number.POSITIVE_INFINITY,
      price,
    };
  }

  function sortVariantRows(direction: 'asc' | 'desc') {
    setForm((prev) => {
      const dir = direction === 'asc' ? 1 : -1;
      const indexed = prev.variationRows.map((row, idx) => ({
        row,
        idx,
        meta: getVariantSortMeta(row),
      }));
      indexed.sort((a, b) => {
        if (a.meta.isEmpty !== b.meta.isEmpty) return a.meta.isEmpty ? 1 : -1;
        if (a.meta.group !== b.meta.group) return a.meta.group - b.meta.group;
        if (a.meta.value !== b.meta.value) {
          const aFinite = Number.isFinite(a.meta.value);
          const bFinite = Number.isFinite(b.meta.value);
          if (aFinite !== bFinite) return aFinite ? -1 : 1;
          return (a.meta.value - b.meta.value) * dir;
        }
        if (a.meta.price !== b.meta.price) {
          const aFinite = Number.isFinite(a.meta.price);
          const bFinite = Number.isFinite(b.meta.price);
          if (aFinite !== bFinite) return aFinite ? -1 : 1;
          return (a.meta.price - b.meta.price) * dir;
        }
        return a.idx - b.idx;
      });
      return { ...prev, variationRows: indexed.map((item) => item.row) };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const cleanName = form.name.trim();
    const numericPrice = Number(digitsToEnglish(form.price));
    if (!cleanName) {
      setError('প্রোডাক্টের নাম লিখুন।');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice < 0 || !form.price.trim()) {
      setError('সঠিক দাম (৳) লিখুন।');
      return;
    }
    if (variantsLength > VARIANT_MAX_CHARS) {
      setError(
        `ভেরিয়েন্ট তথ্য ${VARIANT_MAX_CHARS} অক্ষরের মধ্যে রাখুন (এখন ${variantsLength} অক্ষর)। ছোট নাম লিখুন বা অতিরিক্ত নোট সংক্ষিপ্ত করুন।`
      );
      return;
    }

    setSaving(true);
    try {
      const cleanImages = form.images.slice(0, MAX_PRODUCT_IMAGES);
      const payload = {
        name: cleanName,
        sku: form.sku.trim(),
        category: form.category.trim() || 'সাধারণ',
        price: Math.round(numericPrice),
        stock: Math.max(0, Math.round(Number(digitsToEnglish(form.stock)) || 0)),
        inStock: form.inStock,
        variants: builtVariantsPreview.slice(0, VARIANT_MAX_CHARS),
        shortDescription: form.shortDescription.trim().slice(0, DESC_MAX_CHARS),
        imageUrl: cleanImages[0] || '',
        images: cleanImages,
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

      // Sync universal date-effective buying/production cost (never alters past orders!)
      if (onUpdateUniversalCost && data?.id) {
        const cleanCost = Number(digitsToEnglish(universalCostInput.trim()));
        const nextCost =
          universalCostInput.trim() !== '' && Number.isFinite(cleanCost) && cleanCost > 0
            ? Math.round(cleanCost * 100) / 100
            : 0;
        if (Math.abs(nextCost - initialUniversalCost) > 1e-6) {
          await onUpdateUniversalCost({
            costKey: data.id,
            unitCost: nextCost,
            effectiveDate: universalCostDate || todayDhaka,
            baselineCost: initialUniversalCost,
          });
        }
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
        await onDeleteProduct?.(id);
        onProductsChange(products.filter((p) => p.id !== id));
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
    priceAdjustMode?: 'percent' | 'fixed' | 'set';
    priceAdjustValue?: number;
    stockAdjustMode?: 'add' | 'subtract' | 'set';
    stockAdjustValue?: number;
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
        ? `ক্যাটাগরি “${patch.category}”`
        : patch.priceAdjustMode
          ? 'দাম সমন্বয়'
          : patch.stockAdjustMode
            ? 'স্টক সমন্বয়'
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
      if (patch.priceAdjustMode) setBulkPriceValue('');
      if (patch.stockAdjustMode) setBulkStockValue('');
    } catch (err) {
      setBulkNotice({
        text: err instanceof Error ? err.message : 'বাল্ক আপডেট ব্যর্থ হয়েছে।',
        isError: true,
      });
    } finally {
      setBulkBusy(false);
    }
  }

  async function runBulkSourcing(
    patch: { stockMode?: InventoryStockMode; defaultSupplierId?: string },
    label: string
  ) {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setBulkNotice(null);
    setConfirmBulkDelete(false);
    try {
      const res = await apiFetch('/api/inventory/bulk-stock-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productIds: ids,
          ...patch,
          resetOutOfStock: patch.stockMode === 'supplier' ? true : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'সোর্সিং আপডেট ব্যর্থ হয়েছে।');
      if (data?.inventoryConfig && onInventorySaved) {
        await onInventorySaved(normalizeInventoryConfig(data.inventoryConfig));
      }
      setBulkNotice({
        text: `${data.updatedCount || ids.length}টি পণ্য · ${label} সফলভাবে সেট হয়েছে।`,
      });
    } catch (err) {
      setBulkNotice({
        text: err instanceof Error ? err.message : 'সোর্সিং আপডেট ব্যর্থ হয়েছে।',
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
      await Promise.all(deletedIds.map((delId) => onDeleteProduct?.(delId)));
      if (Array.isArray(data.products)) {
        onProductsChange(data.products as Product[]);
      } else {
        const delSet = new Set(deletedIds);
        onProductsChange(products.filter((p) => !delSet.has(p.id)));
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
      {/* Header & Unboxed Summary Metrics */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900">প্রোডাক্ট ক্যাটালগ</h2>
          <p className="text-xs text-slate-500 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>মোট {stats.total}টি পণ্য</span>
            <span aria-hidden="true">·</span>
            <span>স্টকে {stats.inStockCount}টি</span>
            <span aria-hidden="true">·</span>
            <span>ভেরিয়েন্টযুক্ত {stats.withVariantsCount}টি</span>
            <span aria-hidden="true">·</span>
            <span>ফ্রি ডেলিভারি {stats.freeDeliveryCount}টি</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onNavigateAiPolicy && (
            <button
              type="button"
              onClick={onNavigateAiPolicy}
              className="h-9 px-3.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              AI ও ডেলিভারি পলিসি
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className="h-9 px-3.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-teal-700" />
            প্যারাগ্রাফ থেকে অটো অ্যাড
            {importOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="h-9 px-4 bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            নতুন প্রোডাক্ট
          </button>
        </div>
      </div>

      {/* Collapsible Paragraph Auto-Import Panel */}
      {importOpen && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              প্যারাগ্রাফ পেস্ট করে অটোমেটিক প্রোডাক্ট যোগ
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              পণ্যের তালিকা লিখে দিন—নাম, দাম, ওজন/পরিমাণ ও বিবরণ আলাদা হয়ে ক্যাটালগে সেভ হবে।
            </p>
          </div>
          <textarea
            rows={4}
            value={paragraphText}
            onChange={(e) => {
              setParagraphText(e.target.value);
              setImportStatus(null);
            }}
            placeholder="যেমন: আমন ফুল ফাইবার লাল চাল ৫ কেজি ৬৫০ টাকা, খাঁটি গাওয়া ঘি ৫০০ গ্রাম ৮০০ টাকা, সরিষার তেল ১ লিটার ৩০০ টাকা..."
            className="w-full p-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y leading-relaxed"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={applyingFony}
              onClick={handleApplyFonyBazar}
              className="h-9 px-3.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {applyingFony ? 'লোড হচ্ছে...' : 'Fony Bazar ১৪টি পণ্য লোড করুন'}
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={handleImportParagraph}
              className="h-9 px-4 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {importing ? 'সাজানো হচ্ছে...' : 'সাজিয়ে যোগ করুন'}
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
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="নাম, ভেরিয়েন্ট, ক্যাটাগরি বা বিবরণ দিয়ে খুঁজুন..."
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

      {/* Mobile select-all helper */}
      {filtered.length > 0 && (
        <div className="flex md:hidden items-center justify-between px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleSelectAllFiltered}
              className="h-4 w-4 accent-teal-700 rounded"
            />
            <span>
              {allFilteredSelected
                ? `সব ${filtered.length}টি সিলেক্ট আছে`
                : `সব সিলেক্ট (${filtered.length})`}
            </span>
          </label>
        </div>
      )}

      {/* Clean Data Grid Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-base font-medium text-slate-900">কোনো প্রোডাক্ট পাওয়া যায়নি</p>
            <p className="text-sm text-slate-500">
              এখানে প্রোডাক্ট, দাম, পরিমাণ, একক ও ভেরিয়েন্ট যোগ করলে AI সরাসরি সেই অনুযায়ী কাস্টমারকে উত্তর দেবে।
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-2 px-4 py-2 bg-teal-700 text-white text-xs font-medium rounded-lg hover:bg-teal-800 cursor-pointer"
            >
              প্রথম প্রোডাক্ট যোগ করুন
            </button>
          </div>
        ) : (
          <>
            {/* Mobile-First Card View (Zero Sideways Scrolling on Phone) */}
            <div className="md:hidden divide-y divide-slate-200">
              {filtered.map((product) => {
                const available = product.inStock && product.stock > 0;
                const info = summarizeProduct(product);
                const isSelected = selectedIds.has(product.id);
                const imgs = getProductImageList(product);
                const cHit = getUniversalCostAtDate(
                  financeConfig,
                  product.id,
                  product.name,
                  todayDhaka
                );
                const invC =
                  inventoryConfig?.itemStates?.find((s) => s.productId === product.id)
                    ?.avgCostPrice || 0;
                const shownCost = cHit?.unitCost || invC;

                return (
                  <div
                    key={product.id}
                    className={`p-3.5 space-y-3 transition-colors ${
                      isSelected ? 'bg-teal-50/50' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectProduct(product.id)}
                        aria-label={`${product.name} সিলেক্ট করুন`}
                        className="h-5 w-5 mt-1 accent-teal-700 rounded cursor-pointer shrink-0"
                      />
                      <div className="relative shrink-0">
                        <ProductThumbnail src={imgs[0]} alt={product.name} />
                        {imgs.length > 1 && (
                          <span className="absolute -bottom-1 -right-1 px-1 rounded bg-slate-900 text-white text-[10px] font-semibold tabular-nums border border-white">
                            +{imgs.length - 1}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold text-sm text-slate-900 leading-snug">
                            {product.name}
                          </p>
                          <div className="text-right shrink-0 tabular-nums">
                            <span className="font-bold text-sm text-slate-900">
                              ৳{product.price.toLocaleString('en-US')}
                            </span>
                            {shownCost > 0 && (
                              <span className="flex items-center justify-end gap-0.5 text-[10px] text-slate-500">
                                <Lock className="w-2.5 h-2.5" />
                                কেনা ৳{shownCost.toLocaleString('en-US')}
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {product.category || 'সাধারণ'}
                          <span aria-hidden="true"> · </span>
                          {info.qtyUnitText}
                          {info.pricingMode === 'package' && info.unitPriceText ? (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="text-teal-700">{info.unitPriceText}</span>
                            </>
                          ) : null}
                        </p>
                        {info.variations.length > 0 && (
                          <p className="text-xs text-teal-800 leading-relaxed tabular-nums line-clamp-2">
                            {info.variations
                              .map((v) =>
                                v.price
                                  ? `${v.label} ৳${Number(v.price).toLocaleString('en-US')}`
                                  : v.label
                              )
                              .join(' · ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => toggleStock(product)}
                        className={`h-9 px-3 rounded-lg text-xs font-semibold tabular-nums cursor-pointer ${
                          available
                            ? 'bg-teal-50 text-teal-800 border border-teal-200/70'
                            : 'bg-amber-50 text-amber-800 border border-amber-200/70'
                        }`}
                      >
                        {available ? `স্টকে আছে (${product.stock})` : 'স্টক আউট'}
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(product)}
                          className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          সম্পাদনা
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(product.id)}
                          disabled={deletingId === product.id}
                          aria-label={`${product.name} মুছে ফেলুন`}
                          className="h-9 w-9 rounded-lg border border-slate-200 text-slate-500 hover:text-red-700 hover:bg-red-50 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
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
                  <th className="py-3 px-4">প্রোডাক্ট ও ভেরিয়েন্ট</th>
                  <th className="py-3 px-4 whitespace-nowrap">পরিমাণ ও একক</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">দাম</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">স্টক</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((product) => {
                  const available = product.inStock && product.stock > 0;
                  const info = summarizeProduct(product);
                  const isSelected = selectedIds.has(product.id);
                  return (
                    <tr
                      key={product.id}
                      className={`transition-colors ${
                        isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-3.5 pl-4 pr-2 w-10 align-top">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectProduct(product.id)}
                          aria-label={`${product.name} সিলেক্ট করুন`}
                          className="h-4 w-4 mt-1 accent-teal-700 rounded cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-4 min-w-[270px] max-w-[460px]">
                        <div className="flex items-start gap-3">
                          {(() => {
                            const imgs = getProductImageList(product);
                            return (
                              <div className="relative shrink-0">
                                <ProductThumbnail src={imgs[0]} alt={product.name} />
                                {imgs.length > 1 && (
                                  <span className="absolute -bottom-1 -right-1 px-1 py-0.2 rounded bg-slate-900 text-white text-[10px] font-semibold tabular-nums border border-white">
                                    +{imgs.length - 1}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                          <div className="min-w-0 space-y-1">
                            <p className="font-medium text-slate-900 truncate">{product.name}</p>
                            <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                              <span>{product.category || 'সাধারণ'}</span>
                              {product.sku && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-[11px]">{product.sku}</span>
                                </>
                              )}
                              {info.moqLabel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>MOQ {info.moqLabel}</span>
                                </>
                              )}
                              {info.freeDelivery && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-emerald-700">ফ্রি ডেলিভারি</span>
                                </>
                              )}
                            </p>
                            {info.variations.length > 0 && (
                              <p className="text-xs text-teal-800 leading-relaxed tabular-nums">
                                <span className="font-medium text-slate-600">ভেরিয়েন্ট: </span>
                                {info.variations
                                  .map((v) =>
                                    v.price
                                      ? `${v.label} ৳${Number(v.price).toLocaleString('en-US')}`
                                      : v.label
                                  )
                                  .join(' · ')}
                              </p>
                            )}
                            {product.shortDescription && (
                              <p className="text-xs text-slate-500 line-clamp-1">
                                {product.shortDescription}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap text-xs text-slate-700 tabular-nums">
                        <span className="font-medium text-slate-900">{info.qtyUnitText}</span>
                        {info.isLiquid && (
                          <span className="block text-[11px] text-amber-700 mt-0.5">
                            লিটারভিত্তিক
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap tabular-nums">
                        <span className="font-semibold text-slate-900">
                          ৳{product.price.toLocaleString('en-US')}
                        </span>
                        {info.pricingMode === 'package' && (
                          <span className="block text-[11px] text-teal-700 mt-0.5">
                            {info.unitPriceText}
                          </span>
                        )}
                        {(() => {
                          const cHit = getUniversalCostAtDate(
                            financeConfig,
                            product.id,
                            product.name,
                            todayDhaka
                          );
                          const invC =
                            inventoryConfig?.itemStates?.find((s) => s.productId === product.id)
                              ?.avgCostPrice || 0;
                          const shownCost = cHit?.unitCost || invC;
                          if (!shownCost || shownCost <= 0) return null;
                          return (
                            <span
                              className="inline-flex items-center gap-0.5 text-[10px] text-slate-500 mt-0.5"
                              title="শুধু আপনার জন্য (কেনা/তৈরির খরচ)"
                            >
                              <Lock className="w-2.5 h-2.5" />
                              কেনা ৳{shownCost.toLocaleString('en-US')}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap tabular-nums">
                        <span className="block text-xs text-slate-700">{product.stock} টি</span>
                        <button
                          type="button"
                          onClick={() => toggleStock(product)}
                          className={`text-[11px] font-medium hover:underline cursor-pointer mt-0.5 ${
                            available ? 'text-teal-700' : 'text-amber-700'
                          }`}
                        >
                          {available ? 'স্টকে আছে' : 'স্টক আউট'}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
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
          </>
        )}
      </div>

      {selectedIds.size > 0 && <div className="h-32" />}

      <BulkActionDock
        count={selectedIds.size}
        unitLabel="টি পণ্য"
        busy={bulkBusy}
        totalFilteredCount={filtered.length}
        allFilteredSelected={allFilteredSelected}
        onSelectAllFiltered={toggleSelectAllFiltered}
        onClear={() => {
          setSelectedIds(new Set());
          setConfirmBulkDelete(false);
        }}
        quickActions={
          <>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulkSourcing({ stockMode: 'supplier' }, 'সাপ্লায়ার স্টক')}
              className="h-8 px-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Truck className="h-3.5 w-3.5" />
              <span>সাপ্লায়ার</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulkSourcing({ stockMode: 'own' }, 'নিজের স্টক')}
              className="h-8 px-2.5 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Warehouse className="h-3.5 w-3.5" />
              <span>নিজের</span>
            </button>
          </>
        }
      >
        {/* Category switch */}
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            list="catalog-bulk-categories"
            value={bulkCategory}
            onChange={(e) => setBulkCategory(e.target.value)}
            placeholder="নতুন ক্যাটাগরি"
            className="h-8 px-2.5 text-xs bg-white text-slate-900 rounded-lg border border-slate-300 w-36"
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
            className="h-8 px-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Tag className="h-3.5 w-3.5" />
            বদলান
          </button>
        </div>

        {/* Supplier assign */}
        {inventoryConfig && inventoryConfig.suppliers.length > 0 && (
          <div className="flex items-center gap-1.5">
            <select
              value={bulkSupplierId}
              onChange={(e) => setBulkSupplierId(e.target.value)}
              className="h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white focus:outline-none max-w-[155px]"
            >
              <option value="">সাপ্লায়ার বাছাই...</option>
              {inventoryConfig.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={bulkBusy || !bulkSupplierId}
              onClick={() => {
                const supName =
                  inventoryConfig.suppliers.find((s) => s.id === bulkSupplierId)?.name ||
                  'সাপ্লায়ার';
                void runBulkSourcing(
                  { stockMode: 'supplier', defaultSupplierId: bulkSupplierId },
                  `সাপ্লায়ার: ${supName}`
                );
              }}
              className="h-8 px-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[11px] font-semibold rounded-lg whitespace-nowrap cursor-pointer"
            >
              বসান
            </button>
          </div>
        )}

        {/* Bulk price adjust */}
        <div className="flex items-center gap-1.5">
          <select
            value={bulkPriceMode}
            onChange={(e) =>
              setBulkPriceMode(
                e.target.value as 'pct_add' | 'pct_sub' | 'fix_add' | 'fix_sub' | 'set'
              )
            }
            className="h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white focus:outline-none"
          >
            <option value="pct_add">দাম +%</option>
            <option value="pct_sub">দাম −%</option>
            <option value="fix_add">দাম +৳</option>
            <option value="fix_sub">দাম −৳</option>
            <option value="set">দাম সেট</option>
          </select>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            value={bulkPriceValue}
            onChange={(e) => setBulkPriceValue(e.target.value)}
            placeholder={bulkPriceMode.startsWith('pct') ? '%' : '৳'}
            className="w-18 h-8 px-2 rounded-lg bg-white text-slate-900 text-xs font-semibold tabular-nums"
          />
          <button
            type="button"
            disabled={bulkBusy || !bulkPriceValue || Number(bulkPriceValue) <= 0}
            onClick={() => {
              const val = Number(bulkPriceValue);
              if (!Number.isFinite(val) || val <= 0) return;
              if (bulkPriceMode === 'pct_add') {
                void runBulkUpdate({ priceAdjustMode: 'percent', priceAdjustValue: val });
              } else if (bulkPriceMode === 'pct_sub') {
                void runBulkUpdate({ priceAdjustMode: 'percent', priceAdjustValue: -val });
              } else if (bulkPriceMode === 'fix_add') {
                void runBulkUpdate({ priceAdjustMode: 'fixed', priceAdjustValue: val });
              } else if (bulkPriceMode === 'fix_sub') {
                void runBulkUpdate({ priceAdjustMode: 'fixed', priceAdjustValue: -val });
              } else {
                void runBulkUpdate({ priceAdjustMode: 'set', priceAdjustValue: val });
              }
            }}
            className="h-8 px-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-semibold rounded-lg whitespace-nowrap cursor-pointer"
          >
            দাম প্রয়োগ
          </button>
        </div>

        {/* Bulk stock adjust */}
        <div className="flex items-center gap-1.5">
          <select
            value={bulkStockMode}
            onChange={(e) =>
              setBulkStockMode(e.target.value as 'add' | 'subtract' | 'set')
            }
            className="h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white focus:outline-none"
          >
            <option value="add">স্টক +</option>
            <option value="subtract">স্টক −</option>
            <option value="set">স্টক =</option>
          </select>
          <input
            type="number"
            inputMode="numeric"
            min="0"
            value={bulkStockValue}
            onChange={(e) => setBulkStockValue(e.target.value)}
            placeholder="টি"
            className="w-16 h-8 px-2 rounded-lg bg-white text-slate-900 text-xs font-semibold tabular-nums"
          />
          <button
            type="button"
            disabled={bulkBusy || !bulkStockValue || Number(bulkStockValue) < 0}
            onClick={() => {
              const val = Number(bulkStockValue);
              if (!Number.isFinite(val) || val < 0) return;
              void runBulkUpdate({ stockAdjustMode: bulkStockMode, stockAdjustValue: val });
            }}
            className="h-8 px-2.5 bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-white text-[11px] font-semibold rounded-lg whitespace-nowrap cursor-pointer"
          >
            স্টক প্রয়োগ
          </button>
        </div>

        <button
          type="button"
          disabled={bulkBusy}
          onClick={() => void runBulkUpdate({ freeDelivery: true })}
          className="h-8 px-2.5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-[11px] font-medium rounded-lg whitespace-nowrap cursor-pointer"
        >
          ফ্রি ডেলিভারি চালু
        </button>
        <button
          type="button"
          disabled={bulkBusy}
          onClick={() => void runBulkUpdate({ freeDelivery: false })}
          className="h-8 px-2.5 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-[11px] font-medium rounded-lg whitespace-nowrap cursor-pointer"
        >
          ফ্রি বন্ধ
        </button>
        <button
          type="button"
          disabled={bulkBusy}
          onClick={() => void runBulkUpdate({ inStock: true })}
          className="h-8 px-2.5 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-[11px] font-medium rounded-lg whitespace-nowrap cursor-pointer"
        >
          স্টকে আছে
        </button>
        <button
          type="button"
          disabled={bulkBusy}
          onClick={() => void runBulkUpdate({ inStock: false })}
          className="h-8 px-2.5 bg-amber-700 hover:bg-amber-600 disabled:opacity-50 text-white text-[11px] font-medium rounded-lg whitespace-nowrap cursor-pointer"
        >
          স্টক আউট
        </button>

        <div className="flex items-center gap-1.5 ml-auto">
          {confirmBulkDelete ? (
            <>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void runBulkDelete()}
                className="h-8 px-3 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
              >
                {bulkBusy ? 'মুছে ফেলা হচ্ছে...' : `নিশ্চিত মুছুন (${selectedIds.size})`}
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setConfirmBulkDelete(false)}
                className="h-8 px-2.5 bg-slate-700 hover:bg-slate-600 text-white text-xs rounded-lg whitespace-nowrap cursor-pointer"
              >
                না
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setConfirmBulkDelete(true)}
              className="h-8 px-3 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              মুছুন
            </button>
          )}
        </div>
      </BulkActionDock>

      {/* Redesigned Add / Edit Product Modal (Bottom Sheet on Phone) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingProduct ? 'প্রোডাক্ট আপডেট করুন' : 'নতুন প্রোডাক্ট যোগ করুন'}
            className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl w-full max-w-2xl max-h-[94dvh] sm:max-h-[92vh] overflow-y-auto pb-[env(safe-area-inset-bottom,0px)] sm:pb-0"
          >
            <div className="sticky top-0 z-10 bg-white px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {editingProduct ? 'প্রোডাক্ট সম্পাদনা করুন' : 'নতুন প্রোডাক্ট যোগ করুন'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ভেরিয়েন্ট যুক্ত করলে AI কাস্টমারকে বলে দেবে এই প্রোডাক্টের কী কী অপশন আছে।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="বন্ধ করুন"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5">
              {error && (
                <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Step 1: Product Name */}
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                  ১. প্রোডাক্টের নাম *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="যেমন: আমন ফুল ফাইবার লাল চাল বা খাঁটি গাওয়া ঘি"
                  className="w-full h-10 px-3.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              {/* Step 2: Price, Quantity, Unit */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800">২. দাম, পরিমাণ (কোয়ান্টিটি) ও একক</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">মূল দাম (৳) *</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={form.price}
                      onChange={(e) => setForm({ ...form, price: e.target.value })}
                      placeholder="যেমন: 650"
                      className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">পরিমাণ / কোয়ান্টিটি</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.05"
                      value={form.pkgQty}
                      onChange={(e) => setForm({ ...form, pkgQty: e.target.value })}
                      placeholder="1"
                      className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">একক</label>
                    <select
                      value={form.pkgUnit}
                      onChange={(e) =>
                        setForm({ ...form, pkgUnit: e.target.value as UnitChoice })
                      }
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    >
                      {UNIT_OPTIONS.map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {liveUnitCalc && (
                  <p className="text-xs text-teal-700 font-medium tabular-nums">
                    হিসাবকৃত একক মূল্য: ৳{liveUnitCalc.unitPrice.toLocaleString('en-US')}/{liveUnitCalc.baseUnit}
                    {liveUnitCalc.baseUnit === 'লিটার' ? ' (১০ কেজি Mixed ওজনে যুক্ত হবে না)' : ''}
                  </p>
                )}

                {onUpdateUniversalCost && (
                  <div className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                        <Lock className="w-3 h-3 text-slate-500" />
                        সার্বজনীন কেনা / তৈরির খরচ (গোপন · কাস্টমার দেখবে না)
                      </span>
                      {(() => {
                        const cNum = Number(digitsToEnglish(universalCostInput));
                        const pUnit =
                          liveUnitCalc?.unitPrice ??
                          (Number(digitsToEnglish(form.price)) || 0);
                        if (!universalCostInput.trim() || !Number.isFinite(cNum) || cNum <= 0 || pUnit <= 0) {
                          return null;
                        }
                        const diff = Math.round((pUnit - cNum) * 100) / 100;
                        return (
                          <span
                            className={`text-[11px] font-semibold tabular-nums ${
                              diff < 0 ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            প্রতি এককে {diff < 0 ? 'ক্ষতি' : 'লাভ'} ৳{Math.abs(diff).toLocaleString('en-US')}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-1">
                          প্রতি এককের খরচ (৳/{liveUnitCalc?.baseUnit || form.pkgUnit})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={universalCostInput}
                          onChange={(e) => setUniversalCostInput(e.target.value)}
                          placeholder="যেমন: 480"
                          className="w-full h-9 px-2.5 text-xs font-semibold tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-1">
                          কোন তারিখ থেকে কার্যকর?
                        </label>
                        <input
                          type="date"
                          value={universalCostDate}
                          onChange={(e) => setUniversalCostDate(e.target.value || todayDhaka)}
                          className="w-full h-9 px-2.5 text-xs font-semibold tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-500">
                      এখান থেকে সেভ করলেই ক্যালকুলেটর, হোলসেল ও লাভ-ক্ষতিতে অটো যুক্ত হবে — আগের অর্ডারের রেট বদলাবে না।
                    </p>
                  </div>
                )}
              </div>

              {/* Step 3: Category, Stock, SKU */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800">৩. ক্যাটাগরি ও স্টক</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">ক্যাটাগরি</label>
                    <input
                      type="text"
                      list="product-category-list"
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                      placeholder="যেমন: চাল, ঘি ও তেল"
                      className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                    <datalist id="product-category-list">
                      {categories.map((cat) => (
                        <option key={cat} value={cat} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">স্টক সংখ্যা</label>
                    <input
                      type="number"
                      min="0"
                      value={form.stock}
                      onChange={(e) => setForm({ ...form, stock: e.target.value })}
                      className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">SKU কোড (ঐচ্ছিক)</label>
                    <input
                      type="text"
                      value={form.sku}
                      onChange={(e) => setForm({ ...form, sku: e.target.value })}
                      placeholder="FB-01"
                      className="w-full h-10 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
              </div>

              {/* Step 4: Product Description */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-800">
                    ৪. প্রোডাক্ট ডেসক্রিপশন
                  </label>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {form.shortDescription.length}/{DESC_MAX_CHARS}
                  </span>
                </div>
                <textarea
                  rows={3}
                  maxLength={DESC_MAX_CHARS}
                  value={form.shortDescription}
                  onChange={(e) => setForm({ ...form, shortDescription: e.target.value })}
                  placeholder="প্রোডাক্টের গুণগত মান, স্বাদ, উপকারিতা বা ব্যবহারবিধি সংক্ষেপে লিখুন..."
                  className="w-full p-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y leading-relaxed"
                />
              </div>

              {/* Step 4.5: Product Photos (Auto-sent with AI Reply) */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      প্রোডাক্টের ছবি ({form.images.length}/{MAX_PRODUCT_IMAGES})
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      কাস্টমার পণ্যের নাম বললে বা ছবি দেখতে চাইলে AI উত্তরের সাথে এই ছবিগুলো অটো পাঠিয়ে দেবে।
                    </p>
                  </div>
                  <label className="h-8 px-3 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer">
                    <ImagePlus className="h-3.5 w-3.5" />
                    ছবি আপলোড
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        void handleProductPhotoFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {form.images.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {form.images.map((imgSrc, idx) => (
                      <div
                        key={`${idx}-${imgSrc.slice(0, 28)}`}
                        className="relative group rounded-lg border border-slate-200 bg-slate-50 overflow-hidden aspect-square"
                      >
                        <img
                          src={imgSrc}
                          alt={`পণ্য ছবি ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        {idx === 0 && (
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-teal-700 text-white text-[10px] font-semibold">
                            প্রধান
                          </span>
                        )}
                        <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                          {idx > 0 && (
                            <button
                              type="button"
                              title="প্রধান ছবি করুন"
                              onClick={() => {
                                const reordered = [imgSrc, ...form.images.filter((_, i) => i !== idx)];
                                setForm({ ...form, images: reordered });
                              }}
                              className="h-6 w-6 rounded bg-slate-900/75 hover:bg-slate-900 text-white flex items-center justify-center cursor-pointer"
                            >
                              <Star className="h-3 w-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="ছবি সরান"
                            onClick={() =>
                              setForm({
                                ...form,
                                images: form.images.filter((_, i) => i !== idx),
                              })
                            }
                            className="h-6 w-6 rounded bg-rose-600/85 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Link2 className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="url"
                      value={form.imageUrlInput}
                      onChange={(e) => setForm({ ...form, imageUrlInput: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddImageUrl();
                        }
                      }}
                      placeholder="অথবা ছবির HTTPS লিংক পেস্ট করে যোগ করুন..."
                      className="w-full h-9 pl-8 pr-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!form.imageUrlInput.trim() || form.images.length >= MAX_PRODUCT_IMAGES}
                    onClick={handleAddImageUrl}
                    className="h-9 px-3 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    লিংক যোগ
                  </button>
                </div>
              </div>

              {/* Step 5: Dynamic Variants Builder */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      ৫. প্রোডাক্টের ভেরিয়েন্ট (একাধিক অপশন ও দাম)
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      যেমন: ৫০০ গ্রাম ৳৩০০, ১ কেজি ৳৫৮০ বা ফুল ফাইবার / হাফ ফাইবার — কাস্টমার জিজ্ঞেস করলে AI এগুলোই বলে দেবে।
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        variationRows: [...form.variationRows, { label: '', price: '' }],
                      })
                    }
                    className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    ভেরিয়েন্ট যোগ
                  </button>
                </div>

                {/* Quick 1-click variant presets & sorting */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 mr-1">দ্রুত যোগ:</span>
                    {QUICK_VARIANT_PRESETS[unitPresetGroup].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => addPresetVariant(preset)}
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap cursor-pointer"
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>
                  {form.variationRows.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => sortVariantRows('asc')}
                        title="ছোট প্যাকেজ থেকে বড় প্যাকেজ সাজান"
                        className="h-7 px-2.5 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <ArrowUpNarrowWide className="h-3.5 w-3.5" />
                        ছোট → বড়
                      </button>
                      <button
                        type="button"
                        onClick={() => sortVariantRows('desc')}
                        title="বড় প্যাকেজ থেকে ছোট প্যাকেজ সাজান"
                        className="h-7 px-2.5 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                        বড় → ছোট
                      </button>
                    </div>
                  )}
                </div>

                {form.variationRows.length > 0 && (
                  <div className="space-y-2">
                    {form.variationRows.map((row, idx) => {
                      const isDragging = draggedVariantIdx === idx;
                      const isDragOver = dragOverVariantIdx === idx && draggedVariantIdx !== idx;
                      return (
                        <div
                          key={idx}
                          draggable={form.variationRows.length > 1}
                          onDragStart={(e) => {
                            if (!allowVariantDragRef.current) {
                              e.preventDefault();
                              return;
                            }
                            allowVariantDragRef.current = false;
                            setDraggedVariantIdx(idx);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', String(idx));
                          }}
                          onDragOver={(e) => {
                            if (draggedVariantIdx === null || draggedVariantIdx === idx) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverVariantIdx !== idx) setDragOverVariantIdx(idx);
                          }}
                          onDragLeave={() => {
                            if (dragOverVariantIdx === idx) setDragOverVariantIdx(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const from =
                              draggedVariantIdx !== null
                                ? draggedVariantIdx
                                : Number(e.dataTransfer.getData('text/plain'));
                            if (Number.isInteger(from) && from !== idx) {
                              moveVariantRow(from, idx);
                            }
                            allowVariantDragRef.current = false;
                            setDraggedVariantIdx(null);
                            setDragOverVariantIdx(null);
                          }}
                          onDragEnd={() => {
                            allowVariantDragRef.current = false;
                            setDraggedVariantIdx(null);
                            setDragOverVariantIdx(null);
                          }}
                          className={`flex items-center gap-1.5 sm:gap-2 p-1 rounded-lg transition-colors ${
                            isDragging
                              ? 'opacity-50 bg-slate-100'
                              : isDragOver
                                ? 'bg-teal-50 ring-2 ring-teal-500/40'
                                : 'bg-transparent'
                          }`}
                        >
                          {form.variationRows.length > 1 && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <span
                                title="টেনে উপরে বা নিচে সরান"
                                onMouseDown={() => {
                                  allowVariantDragRef.current = true;
                                }}
                                onMouseUp={() => {
                                  allowVariantDragRef.current = false;
                                }}
                                className="hidden sm:inline-flex items-center justify-center h-9 w-5 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing select-none"
                              >
                                <GripVertical className="h-4 w-4" />
                              </span>
                              <div className="flex flex-col">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => moveVariantRow(idx, idx - 1)}
                                  aria-label="উপরে নিন"
                                  title="উপরে নিন"
                                  className="h-4 w-5 inline-flex items-center justify-center rounded-t text-slate-500 hover:text-slate-900 hover:bg-slate-200 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ChevronUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === form.variationRows.length - 1}
                                  onClick={() => moveVariantRow(idx, idx + 1)}
                                  aria-label="নিচে নিন"
                                  title="নিচে নিন"
                                  className="h-4 w-5 inline-flex items-center justify-center rounded-b text-slate-500 hover:text-slate-900 hover:bg-slate-200 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ChevronDown className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                          <input
                            type="text"
                            value={row.label}
                            onChange={(e) => {
                              const next = [...form.variationRows];
                              next[idx] = { ...next[idx], label: e.target.value };
                              setForm({ ...form, variationRows: next });
                            }}
                            placeholder="যেমন: ৫০০ গ্রাম / ১ কেজি / ফুল ফাইবার"
                            className="flex-1 min-w-0 h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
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
                            className="w-24 sm:w-28 shrink-0 h-9 px-2.5 sm:px-3 text-xs bg-white border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:border-teal-600"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setForm({
                                ...form,
                                variationRows: form.variationRows.filter((_, i) => i !== idx),
                              })
                            }
                            aria-label="ভেরিয়েন্ট বাদ দিন"
                            title="ভেরিয়েন্ট বাদ দিন"
                            className="h-9 px-2 sm:px-2.5 shrink-0 text-xs text-red-600 hover:bg-red-50 rounded-lg inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5 sm:hidden" />
                            <span className="hidden sm:inline">বাদ</span>
                          </button>
                        </div>
                      );
                    })}
                    {form.variationRows.length > 1 && (
                      <p className="text-[11px] text-slate-500">
                        তীর চিহ্ন বা ড্র্যাগ করে যেকোনো প্যাকেজ উপরে-নিচে সাজান — AI কাস্টমারকে ঠিক এই ক্রমেই উত্তর দেবে।
                      </p>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>সংরক্ষিত ভেরিয়েন্ট তথ্য</span>
                  <span
                    className={`tabular-nums font-medium ${
                      variantsLength > VARIANT_MAX_CHARS ? 'text-red-700' : 'text-slate-600'
                    }`}
                  >
                    {variantsLength}/{VARIANT_MAX_CHARS} অক্ষর
                  </span>
                </div>

                {/* Live WhatsApp reply preview */}
                <div className="pt-2">
                  <p className="text-[11px] font-medium text-slate-600 mb-1.5">
                    কাস্টমারকে AI যেভাবে উত্তর দেবে (প্রিভিউ)
                  </p>
                  <pre className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
                    {replyPreview}
                  </pre>
                </div>
              </div>

              {/* Step 6: Delivery, Stock, MOQ & Extra Notes */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-sm text-slate-800">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.inStock}
                      onChange={(e) => setForm({ ...form, inStock: e.target.checked })}
                      className="h-4 w-4 accent-teal-700 rounded"
                    />
                    <span>স্টকে বিক্রয়ের জন্য উপলব্ধ</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.freeDelivery}
                      onChange={(e) => setForm({ ...form, freeDelivery: e.target.checked })}
                      className="h-4 w-4 accent-emerald-700 rounded"
                    />
                    <span>এই প্রোডাক্টে ডেলিভারি ফ্রি</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.pricingMode === 'package'}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          pricingMode: e.target.checked ? 'package' : 'unit',
                        })
                      }
                      className="h-4 w-4 accent-teal-700 rounded"
                    />
                    <span>প্যাকেজ / MOQ নিয়ম</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                      placeholder={`খালি = কোনো শর্ত নেই (${form.pkgUnit})`}
                      className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      অতিরিক্ত নোট (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={form.extraNotes}
                      onChange={(e) => setForm({ ...form, extraNotes: e.target.value })}
                      placeholder="যেমন: খাঁটি দেশি / প্রিমিয়াম প্যাকেট"
                      className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-10 px-4 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={saving || variantsLength > VARIANT_MAX_CHARS}
                  className="h-10 px-5 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:bg-slate-300 cursor-pointer"
                >
                  {saving ? 'সংরক্ষণ হচ্ছে...' : editingProduct ? 'আপডেট করুন' : 'প্রোডাক্ট সেভ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
