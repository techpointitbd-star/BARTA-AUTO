import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Minus,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  X,
  AlertTriangle,
} from 'lucide-react';
import type {
  InventoryConfig,
  Product,
  ProfitLossConfig,
  StoreSettings,
  WholesaleConfig,
  WholesalePackOption,
  WholesalePackType,
} from '../types';
import { parseAdvancedAutomationOptions } from '../utils/advancedSettings';
import { computeDeliveryChargePair, isProductFreeDelivery } from '../utils/delivery';
import { suggestProductBuyCost } from '../utils/inventory';
import {
  DEFAULT_PROFIT_LOSS_COURIER_RULES,
  computeSteadfastHomeRate,
  resolveItemUnitCost,
} from '../utils/profitLoss';
import {
  detectCostMismatch,
  resolveUniversalUnitCost,
} from '../utils/costIntegrity';
import {
  getProductPackageInfo,
  parseOrderParagraph,
  type ParsedOrderLine,
  type ParsedOrderResult,
} from '../utils/productIdentity';
import {
  formatNumberBn,
  formatQtyDisplay,
  parseProductMoqSpec,
  parseVariantQtyUnit,
  resolveVariantPriceForCartItem,
  type MoqUnit,
} from '../utils/productPricing';
import {
  DEFAULT_WHOLESALE_COURIERS,
  computeWholesaleCourierCharge,
  formatBdtInt,
  formatCourierRateLabel,
  resolveWholesaleBaseUnitCost,
  resolveWholesaleBaseUnitPrice,
  unitLabelBn,
} from '../utils/wholesale';

interface ProductCalculatorProps {
  products: Product[];
  settings: StoreSettings;
  wholesaleConfig?: WholesaleConfig;
  inventoryConfig?: InventoryConfig;
  financeConfig?: ProfitLossConfig;
}

type CalcMode = 'retail' | 'wholesale';
type CalcDeliveryMode = 'inside' | 'outside' | 'free' | 'custom';
type QuoteStyle = 'short' | 'detailed';
type SubUnitChoice = 'kg' | 'g' | 'l' | 'ml' | 'pcs';

interface WholesaleCalcItem {
  id: string;
  productId: string;
  packId: string;
  productName: string;
  packLabel: string;
  qty: number;
  unit: MoqUnit;
  packQty: number;
  unitPrice: number;
  defaultUnitPrice: number;
  costPrice?: number;
  isCustom?: boolean;
  isLoose?: boolean;
}

interface WholesaleCalcEntry {
  productId: string;
  name: string;
  category: string;
  subtitle: string;
  unit: MoqUnit;
  unitLabel: string;
  baseUnitPrice: number;
  baseUnitCost: number;
  allowLooseQty: boolean;
  minQty: number;
  retailUnitPrice: number | null;
  retailUnitLabel: string;
  packs: WholesalePackOption[];
}

interface CalcCartItem {
  id: string;
  productId: string | null; // null = custom manual item
  name: string;
  unit: MoqUnit;
  quantity: number; // base unit (kg, l, pcs)
  displaySubUnit: SubUnitChoice;
  customTotalOverride: number | null; // manual override for line total
  customUnitCost?: number | null; // optional private manual buying cost per unit
  selectedVariantLabel?: string;
}

const STORAGE_KEY = 'barta_product_calc_v1';

interface SavedCalcState {
  items: CalcCartItem[];
  deliveryMode: CalcDeliveryMode;
  customDelivery: string;
  discountType: 'flat' | 'percent';
  discountValue: string;
  quoteStyle: QuoteStyle;
  customerNote: string;
  showProfitBar?: boolean;
  freeDelZone?: 'inside_dhaka' | 'outside_dhaka';
  wholesaleItems?: WholesaleCalcItem[];
  wsCourierId?: string;
  wsCourierOverride?: string;
  wsDiscountType?: 'flat' | 'percent';
  wsDiscountValue?: string;
  wsAdvance?: string;
  wsNote?: string;
}

function readSavedState(): SavedCalcState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedCalcState>;
    if (!Array.isArray(parsed.items)) return null;
    return {
      items: parsed.items.filter(
        (it) =>
          it &&
          typeof it.id === 'string' &&
          typeof it.name === 'string' &&
          Number.isFinite(Number(it.quantity)) &&
          Number(it.quantity) > 0
      ),
      deliveryMode:
        parsed.deliveryMode === 'outside' ||
        parsed.deliveryMode === 'free' ||
        parsed.deliveryMode === 'custom'
          ? parsed.deliveryMode
          : 'inside',
      customDelivery: typeof parsed.customDelivery === 'string' ? parsed.customDelivery : '',
      discountType: parsed.discountType === 'percent' ? 'percent' : 'flat',
      discountValue: typeof parsed.discountValue === 'string' ? parsed.discountValue : '',
      quoteStyle: parsed.quoteStyle === 'detailed' ? 'detailed' : 'short',
      customerNote: typeof parsed.customerNote === 'string' ? parsed.customerNote : '',
      showProfitBar: parsed.showProfitBar !== false,
      freeDelZone: parsed.freeDelZone === 'inside_dhaka' ? 'inside_dhaka' : 'outside_dhaka',
      wholesaleItems: Array.isArray(parsed.wholesaleItems)
        ? parsed.wholesaleItems.filter(
            (it) =>
              it &&
              typeof it.id === 'string' &&
              typeof it.productName === 'string' &&
              Number.isFinite(Number(it.qty)) &&
              Number(it.qty) > 0
          )
        : [],
      wsCourierId: typeof parsed.wsCourierId === 'string' ? parsed.wsCourierId : '',
      wsCourierOverride:
        typeof parsed.wsCourierOverride === 'string' ? parsed.wsCourierOverride : '',
      wsDiscountType: parsed.wsDiscountType === 'percent' ? 'percent' : 'flat',
      wsDiscountValue: typeof parsed.wsDiscountValue === 'string' ? parsed.wsDiscountValue : '',
      wsAdvance: typeof parsed.wsAdvance === 'string' ? parsed.wsAdvance : '',
      wsNote: typeof parsed.wsNote === 'string' ? parsed.wsNote : '',
    };
  } catch {
    return null;
  }
}

function defaultSubUnit(unit: MoqUnit): SubUnitChoice {
  if (unit === 'kg') return 'kg';
  if (unit === 'l') return 'l';
  return 'pcs';
}

function baseToSubQty(baseQty: number, sub: SubUnitChoice): number {
  if (sub === 'g' || sub === 'ml') return Math.round(baseQty * 1000 * 100) / 100;
  return Math.round(baseQty * 1000) / 1000;
}

function subToBaseQty(subQty: number, sub: SubUnitChoice): number {
  if (sub === 'g' || sub === 'ml') return Math.round((subQty / 1000) * 10000) / 10000;
  return Math.round(subQty * 1000) / 1000;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to textarea copy (needed inside some Android WebViews / HTTP previews)
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function ProductCalculator({
  products,
  settings,
  wholesaleConfig,
  inventoryConfig,
  financeConfig,
}: ProductCalculatorProps) {
  const saved = useMemo(() => readSavedState(), []);
  const [open, setOpen] = useState(false);
  // Always defaults to Retail ("রিটেল") as requested
  const [calcMode, setCalcMode] = useState<CalcMode>('retail');
  const [mobileTab, setMobileTab] = useState<'picker' | 'quote'>('picker');
  const [showProfitBar, setShowProfitBar] = useState<boolean>(saved?.showProfitBar ?? true);
  const [freeDelZone, setFreeDelZone] = useState<'inside_dhaka' | 'outside_dhaka'>(
    saved?.freeDelZone ?? 'outside_dhaka'
  );

  const [items, setItems] = useState<CalcCartItem[]>(saved?.items ?? []);
  const [deliveryMode, setDeliveryMode] = useState<CalcDeliveryMode>(saved?.deliveryMode ?? 'inside');
  const [customDelivery, setCustomDelivery] = useState(saved?.customDelivery ?? '');
  const [discountType, setDiscountType] = useState<'flat' | 'percent'>(saved?.discountType ?? 'flat');
  const [discountValue, setDiscountValue] = useState(saved?.discountValue ?? '');
  const [quoteStyle, setQuoteStyle] = useState<QuoteStyle>(saved?.quoteStyle ?? 'short');
  const [customerNote, setCustomerNote] = useState(saved?.customerNote ?? '');

  // Separate Wholesale cart & checkout state
  const wsCouriers = useMemo(() => {
    const raw = wholesaleConfig?.couriers;
    if (Array.isArray(raw) && raw.length > 0) return raw;
    return DEFAULT_WHOLESALE_COURIERS;
  }, [wholesaleConfig?.couriers]);
  const enabledWsCouriers = useMemo(() => wsCouriers.filter((c) => c.enabled), [wsCouriers]);

  const [wholesaleItems, setWholesaleItems] = useState<WholesaleCalcItem[]>(
    saved?.wholesaleItems ?? []
  );
  const [wsCourierId, setWsCourierId] = useState<string>(
    () => saved?.wsCourierId || wsCouriers.find((c) => c.enabled)?.id || 'none'
  );
  const [wsCourierOverride, setWsCourierOverride] = useState(saved?.wsCourierOverride ?? '');
  const [wsDiscountType, setWsDiscountType] = useState<'flat' | 'percent'>(
    saved?.wsDiscountType ?? 'flat'
  );
  const [wsDiscountValue, setWsDiscountValue] = useState(saved?.wsDiscountValue ?? '');
  const [wsAdvance, setWsAdvance] = useState(saved?.wsAdvance ?? '');
  const [wsNote, setWsNote] = useState(saved?.wsNote ?? '');
  const [wsEditingPriceId, setWsEditingPriceId] = useState<string | null>(null);
  const [wsSearch, setWsSearch] = useState('');
  const [wsCategory, setWsCategory] = useState<string>('ALL');

  const [search, setSearch] = useState('');
  const [onlyInStock, setOnlyInStock] = useState(true);
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [copied, setCopied] = useState(false);
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);

  const [showCustomAdder, setShowCustomAdder] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customQty, setCustomQty] = useState('1');
  const [customUnit, setCustomUnit] = useState<MoqUnit>('kg');
  const [customPrice, setCustomPrice] = useState('');

  // Quick Paragraph / Paste-to-Bill auto-calculator state
  const [showPastePanel, setShowPastePanel] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteResult, setPasteResult] = useState<ParsedOrderResult | null>(null);
  const [customCost, setCustomCost] = useState('');

  const copyTimerRef = useRef<number | null>(null);

  const moqConfig = useMemo(
    () => parseAdvancedAutomationOptions(settings.knowledgeParagraph),
    [settings.knowledgeParagraph]
  );

  // Persist calculator state locally so quotes survive tab switches and refreshes
  useEffect(() => {
    try {
      const payload: SavedCalcState = {
        items,
        deliveryMode,
        customDelivery,
        discountType,
        discountValue,
        quoteStyle,
        customerNote,
        showProfitBar,
        freeDelZone,
        wholesaleItems,
        wsCourierId,
        wsCourierOverride,
        wsDiscountType,
        wsDiscountValue,
        wsAdvance,
        wsNote,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    items,
    deliveryMode,
    customDelivery,
    discountType,
    discountValue,
    quoteStyle,
    customerNote,
    showProfitBar,
    freeDelZone,
    wholesaleItems,
    wsCourierId,
    wsCourierOverride,
    wsDiscountType,
    wsDiscountValue,
    wsAdvance,
    wsNote,
  ]);

  // Close on Escape key
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Lock background scroll while open on mobile
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (onlyInStock && !p.inStock) continue;
      if (p.category?.trim()) set.add(p.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'bn'));
  }, [products, onlyInStock]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (onlyInStock && !p.inStock) return false;
      if (activeCategory !== 'ALL' && (p.category || '').trim() !== activeCategory) return false;
      if (!q) return true;
      return `${p.name} ${p.sku} ${p.category} ${p.variants}`.toLowerCase().includes(q);
    });
  }, [products, onlyInStock, activeCategory, search]);

  // Wholesale catalog entries (available even if AI auto-reply is paused)
  const wholesaleEntries = useMemo<WholesaleCalcEntry[]>(() => {
    const list = wholesaleConfig?.items || [];
    const out: WholesaleCalcEntry[] = [];
    for (const r of list) {
      if (!r.enabled) continue;
      const prod = productMap.get(r.productId);
      const spec = prod ? parseProductMoqSpec(prod, moqConfig.moqDefaultMinKg) : null;
      const activePacks: WholesalePackOption[] =
        Array.isArray(r.packs) && r.packs.length > 0
          ? r.packs.filter((pk) => pk.enabled !== false && pk.sellingPrice > 0)
          : r.wholesalePrice > 0
            ? [
                {
                  id: `legacy-${r.productId}`,
                  label: `${formatNumberBn(r.minQty || 1)} ${unitLabelBn(r.unit)}`,
                  packType: (r.unit === 'l' ? 'jar_loose' : 'loose_sack') as WholesalePackType,
                  packQty: r.minQty || 1,
                  unit: r.unit,
                  sellingPrice: r.wholesalePrice,
                  costPrice: r.costPrice,
                  enabled: true,
                },
              ]
            : [];
      const baseUnitPrice = resolveWholesaleBaseUnitPrice(r);
      const uniHit = resolveUniversalUnitCost(financeConfig, r.productId, r.productName || prod?.name || '');
      const fallbackBaseUnitCost = resolveWholesaleBaseUnitCost(r);
      const baseUnitCost = uniHit.hasUniversalCost ? uniHit.unitCost : fallbackBaseUnitCost;
      const allowLooseQty = r.allowLooseQty !== false && baseUnitPrice > 0;
      if (activePacks.length === 0 && baseUnitPrice <= 0) continue;
      const name = (r.productName || prod?.name || '').trim();
      if (!name) continue;
      const effUnit: MoqUnit = activePacks[0]?.unit || r.unit || spec?.unit || 'kg';
      out.push({
        productId: r.productId,
        name,
        category: (r.category || prod?.category || 'অন্যান্য পণ্য').trim(),
        subtitle: (r.subtitle || '').trim(),
        unit: effUnit,
        unitLabel: unitLabelBn(effUnit),
        baseUnitPrice,
        baseUnitCost,
        allowLooseQty,
        minQty: Math.max(0.5, Number(r.minQty) || 1),
        retailUnitPrice: spec ? spec.unitPrice : null,
        retailUnitLabel: spec ? spec.unitLabelBn : unitLabelBn(effUnit),
        packs: activePacks,
      });
    }
    return out;
  }, [wholesaleConfig?.items, productMap, moqConfig.moqDefaultMinKg, financeConfig]);

  const wsEntryMap = useMemo(() => {
    const map = new Map<string, WholesaleCalcEntry>();
    for (const e of wholesaleEntries) map.set(e.productId, e);
    return map;
  }, [wholesaleEntries]);

  const wsCategories = useMemo(() => {
    const set = new Set<string>();
    for (const e of wholesaleEntries) {
      if (e.category.trim()) set.add(e.category.trim());
    }
    return Array.from(set);
  }, [wholesaleEntries]);

  const filteredWholesaleEntries = useMemo(() => {
    const q = wsSearch.trim().toLowerCase();
    return wholesaleEntries.filter((e) => {
      if (wsCategory !== 'ALL' && e.category !== wsCategory) return false;
      if (!q) return true;
      return `${e.name} ${e.category} ${e.subtitle} ${e.packs.map((pk) => pk.label).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [wholesaleEntries, wsCategory, wsSearch]);

  const resolvePrivateUnitCost = (
    productId: string | null | undefined,
    productName: string,
    channel: 'retail' | 'wholesale'
  ): { unitCost: number; sourceLabel: string } => {
    const resolved = resolveItemUnitCost({
      item: {
        productId: productId || '',
        productName,
        quantity: 1,
        unitPrice: 0,
      },
      channel,
      products,
      wholesaleConfig: wholesaleConfig || null,
      inventoryConfig: inventoryConfig || null,
      costOverrides: financeConfig?.productCostOverrides || {},
      costHistory: financeConfig?.costHistory,
    });
    if (resolved.unitCost > 0) {
      const sourceLabel =
        resolved.source === 'override'
          ? 'কস্টিং ও সোর্সিং'
          : resolved.source === 'inventory'
            ? 'স্টক গড়'
            : resolved.source === 'wholesale'
              ? 'হোলসেল'
              : '';
      return { unitCost: resolved.unitCost, sourceLabel };
    }
    if (inventoryConfig && productId) {
      const recentBuy = suggestProductBuyCost(inventoryConfig, productId);
      if (recentBuy > 0) {
        return { unitCost: recentBuy, sourceLabel: 'সাপ্লায়ার' };
      }
    }
    return { unitCost: 0, sourceLabel: '' };
  };

  const wsTotals = useMemo(() => {
    let subtotal = 0;
    let totalUnits = 0;
    let totalWeightKg = 0;
    let totalCost = 0;
    let knownCostRev = 0;
    let hasAnyCost = false;
    let missingCostCount = 0;
    let costMismatchCount = 0;
    let hasAllCosts = wholesaleItems.length > 0;

    for (const it of wholesaleItems) {
      const qty = Math.max(0, Number(it.qty) || 0);
      const price = Math.max(0, Number(it.unitPrice) || 0);
      const lineRev = qty * price;
      subtotal += lineRev;
      totalUnits += qty;
      if (it.unit === 'kg' || it.unit === 'l') {
        totalWeightKg += qty * (it.packQty || 1);
      }
      const packQty = it.packQty || 1;
      const localPackCost = typeof it.costPrice === 'number' && it.costPrice > 0 ? it.costPrice : 0;
      const uniHit = !it.isCustom
        ? resolveUniversalUnitCost(financeConfig, it.productId, it.productName)
        : { unitCost: 0, effectiveDate: '', matchedHistory: false, hasUniversalCost: false };
      if (uniHit.hasUniversalCost && localPackCost > 0 && packQty > 0) {
        const cmp = detectCostMismatch({
          universalUnitCost: uniHit.unitCost,
          localUnitCost: localPackCost / packQty,
        });
        if (cmp.hasConflict) costMismatchCount += 1;
      }
      // Single source of truth: Costing & Sourcing overrides stale pack cost!
      let packCost = uniHit.hasUniversalCost
        ? Math.round(uniHit.unitCost * packQty * 100) / 100
        : localPackCost;
      if (packCost <= 0 && !it.isCustom) {
        const autoUnit = resolvePrivateUnitCost(it.productId, it.productName, 'wholesale');
        if (autoUnit.unitCost > 0) {
          packCost = Math.round(autoUnit.unitCost * packQty * 100) / 100;
        }
      }
      if (packCost > 0) {
        totalCost += qty * packCost;
        knownCostRev += lineRev;
        hasAnyCost = true;
      } else {
        hasAllCosts = false;
        missingCostCount += 1;
      }
    }

    subtotal = Math.round(subtotal);
    totalCost = Math.round(totalCost);
    totalWeightKg = Math.round(totalWeightKg * 100) / 100;
    const rawDisc = Math.max(0, Number(wsDiscountValue) || 0);
    const discountAmount =
      wsDiscountType === 'percent'
        ? Math.min(subtotal, Math.round((subtotal * Math.min(100, rawDisc)) / 100))
        : Math.min(subtotal, Math.round(rawDisc));
    const afterDisc = Math.max(0, subtotal - discountAmount);

    const isHomeInside = wsCourierId === 'home_inside';
    const isHomeOutside = wsCourierId === 'home_outside';
    const isHomeWeightMode = isHomeInside || isHomeOutside;
    const activeCourier =
      wsCourierId === 'none' || isHomeWeightMode
        ? null
        : enabledWsCouriers.find((c) => c.id === wsCourierId) || null;
    const homeRules = financeConfig?.courierRules || DEFAULT_PROFIT_LOSS_COURIER_RULES;
    const homeRateInfo = isHomeWeightMode && wholesaleItems.length > 0
      ? computeSteadfastHomeRate(
          isHomeInside ? 'inside_dhaka' : 'outside_dhaka',
          homeRules,
          totalWeightKg
        )
      : null;
    const autoCourierCharge = isHomeWeightMode
      ? homeRateInfo?.cost || 0
      : activeCourier
        ? computeWholesaleCourierCharge(activeCourier, totalWeightKg)
        : 0;
    const deliveryCharge =
      wsCourierOverride.trim() !== ''
        ? Math.max(0, Math.round(Number(wsCourierOverride) || 0))
        : autoCourierCharge;

    const grandTotal = afterDisc + deliveryCharge;
    const advance = Math.max(0, Math.min(grandTotal, Math.round(Number(wsAdvance) || 0)));
    const dueAmount = Math.max(0, grandTotal - advance);
    // Real courier subsidy when merchant lowers/waives courier charge below the active courier's actual rate
    const actualCourierCost = isHomeWeightMode || activeCourier ? autoCourierCharge : 0;
    const courierSubsidy = Math.max(0, actualCourierCost - deliveryCharge);
    const courierFormulaText = isHomeWeightMode
      ? `${isHomeInside ? 'হোম (ঢাকার ভেতরে)' : 'হোম (ঢাকার বাইরে)'}${homeRateInfo?.formulaText ? ` · ${homeRateInfo.formulaText}` : ''}`
      : activeCourier
        ? `${activeCourier.label}${totalWeightKg > 0 ? ` · ${formatNumberBn(totalWeightKg)} কেজি` : ''}`
        : '';
    const revBaseBeforeDisc = hasAllCosts ? subtotal : Math.round(knownCostRev);
    const revBaseAfterDisc = hasAllCosts ? afterDisc : Math.round(knownCostRev) - discountAmount;
    const netProfit = hasAnyCost
      ? Math.round(revBaseAfterDisc - totalCost - courierSubsidy)
      : null;
    const marginPercent =
      netProfit !== null && revBaseAfterDisc > 0
        ? Math.round((netProfit / revBaseAfterDisc) * 1000) / 10
        : null;
    const maxSafeTotalDiscount = hasAnyCost
      ? Math.max(0, Math.round(revBaseBeforeDisc - totalCost - courierSubsidy))
      : null;
    const remainingSafeDiscount =
      hasAnyCost && netProfit !== null ? Math.round(netProfit) : null;

    return {
      subtotal,
      totalUnits,
      totalWeightKg,
      discountAmount,
      afterDisc,
      activeCourier,
      isHomeWeightMode,
      isHomeInside,
      isHomeOutside,
      autoCourierCharge,
      deliveryCharge,
      actualCourierCost,
      courierSubsidy,
      courierFormulaText,
      grandTotal,
      advance,
      dueAmount,
      totalCost,
      hasAnyCost,
      hasAllCosts,
      missingCostCount,
      costMismatchCount,
      netProfit,
      marginPercent,
      maxSafeTotalDiscount,
      remainingSafeDiscount,
    };
  }, [
    wholesaleItems,
    wsDiscountType,
    wsDiscountValue,
    wsCourierId,
    enabledWsCouriers,
    wsCourierOverride,
    wsAdvance,
    products,
    wholesaleConfig,
    inventoryConfig,
    financeConfig,
  ]);

  // Formatted copyable WHOLESALE quote message (strictly public — NEVER includes cost/profit!)
  const wsQuoteText = useMemo(() => {
    if (wholesaleItems.length === 0) return '';
    const brand = (settings.shopName || 'FONY BAZAR').trim().toUpperCase();
    const cleanPhone = (settings.orderPhone || '01855663845').replace(/[^\d+]/g, '') || '01855663845';
    const localPhone = cleanPhone.startsWith('880') ? `0${cleanPhone.slice(3)}` : cleanPhone;
    const waNum = localPhone.startsWith('01') ? `88${localPhone}` : cleanPhone;

    const lines: string[] = [`${brand} — পাইকারি কোটেশন:`, ''];
    wholesaleItems.forEach((it, idx) => {
      const lineTotal = Math.round(it.qty * it.unitPrice);
      const isLoose = Boolean(it.isLoose || it.packId.startsWith('loose-'));
      if (isLoose) {
        const uBn = unitLabelBn(it.unit);
        if (quoteStyle === 'detailed') {
          lines.push(
            `${idx + 1}. ${it.productName} (লুজ)\n   ${formatNumberBn(it.qty)} ${uBn} × ${formatBdtInt(it.unitPrice)}/${uBn} = ${formatBdtInt(lineTotal)}`
          );
        } else {
          lines.push(
            `${idx + 1}. ${it.productName} — ${formatNumberBn(it.qty)} ${uBn} × ${formatBdtInt(it.unitPrice)} = ${formatBdtInt(lineTotal)}`
          );
        }
      } else if (quoteStyle === 'detailed') {
        lines.push(
          `${idx + 1}. ${it.productName} (${it.packLabel})\n   ${formatNumberBn(it.qty)} × ${formatBdtInt(it.unitPrice)} = ${formatBdtInt(lineTotal)}`
        );
      } else {
        lines.push(
          `${idx + 1}. ${it.productName} (${it.packLabel}) × ${formatNumberBn(it.qty)} = ${formatBdtInt(lineTotal)}`
        );
      }
    });

    lines.push('');
    lines.push(`পণ্যের মোট: ${formatBdtInt(wsTotals.subtotal)}`);
    if (wsTotals.totalWeightKg > 0) {
      lines.push(`মোট ওজন/পরিমাণ: ${formatNumberBn(wsTotals.totalWeightKg)} কেজি/লিটার`);
    }
    if (wsTotals.discountAmount > 0) {
      lines.push(
        `বিশেষ ছাড়${wsDiscountType === 'percent' ? ` (${wsDiscountValue}%)` : ''}: -${formatBdtInt(wsTotals.discountAmount)}`
      );
    }
    if (wsTotals.isHomeWeightMode) {
      const zoneLabel = wsTotals.isHomeInside ? 'ঢাকার ভেতরে' : 'ঢাকার বাইরে';
      lines.push(
        `হোম ডেলিভারি (${zoneLabel}${wsTotals.totalWeightKg > 0 ? `, ${formatNumberBn(wsTotals.totalWeightKg)} কেজি` : ''}): ${wsTotals.deliveryCharge === 0 ? 'ফ্রি (৳0)' : formatBdtInt(wsTotals.deliveryCharge)}`
      );
    } else if (wsTotals.activeCourier) {
      lines.push(
        `কুরিয়ার (${wsTotals.activeCourier.label}): ${wsTotals.deliveryCharge === 0 && wsCourierOverride.trim() === '0' ? 'ফ্রি (৳0)' : wsTotals.deliveryCharge > 0 ? formatBdtInt(wsTotals.deliveryCharge) : 'আলোচনা সাপেক্ষে'}`
      );
    } else if (wsTotals.deliveryCharge > 0) {
      lines.push(`ডেলিভারি চার্জ: ${formatBdtInt(wsTotals.deliveryCharge)}`);
    } else {
      lines.push('ডেলিভারি: নিজস্ব পিকআপ / কুরিয়ার চার্জ প্রযোজ্য');
    }
    lines.push(`সর্বমোট বিল: ${formatBdtInt(wsTotals.grandTotal)}`);
    if (wsTotals.advance > 0) {
      lines.push(`অগ্রিম জমা: ${formatBdtInt(wsTotals.advance)}`);
      lines.push(`বাকি / কন্ডিশন: ${formatBdtInt(wsTotals.dueAmount)}`);
    }
    if (wsNote.trim()) {
      lines.push('');
      lines.push(wsNote.trim());
    }
    lines.push('');
    lines.push(
      wsTotals.isHomeWeightMode
        ? 'হোম ডেলিভারি — আপনার ঠিকানায় পৌঁছে দেওয়া হবে।'
        : 'সব পাইকারি পয়েন্ট ডেলিভারি — কুরিয়ার অফিস থেকে সংগ্রহ করতে হবে।'
    );
    lines.push(`অর্ডার কনফার্ম করতে যোগাযোগ: ${localPhone} | WhatsApp: https://wa.me/${waNum}`);
    return lines.join('\n');
  }, [wholesaleItems, settings.shopName, settings.orderPhone, quoteStyle, wsTotals, wsDiscountType, wsDiscountValue, wsCourierOverride, wsNote]);

  // Compute every line item with exact shared variant, MOQ pricing & private cost lookup
  const computedItems = useMemo(() => {
    return items.map((item) => {
      const prod = item.productId ? productMap.get(item.productId) : undefined;
      const spec = prod ? parseProductMoqSpec(prod, moqConfig.moqDefaultMinKg) : null;
      const autoPricing = spec
        ? resolveVariantPriceForCartItem(spec, item.quantity, item.selectedVariantLabel || '')
        : { unitPrice: item.customTotalOverride ? item.customTotalOverride / Math.max(0.01, item.quantity) : 0, lineTotal: item.customTotalOverride ?? 0 };
      const isOverridden = item.customTotalOverride !== null && Number.isFinite(item.customTotalOverride);
      const lineTotal = isOverridden ? Math.max(0, Math.round(item.customTotalOverride!)) : autoPricing.lineTotal;
      const effectiveUnitPrice =
        item.quantity > 0 ? Math.round((lineTotal / item.quantity) * 100) / 100 : autoPricing.unitPrice;
      const meetsOwnMoq =
        !spec || !spec.isMoqManaged || item.quantity + 1e-9 >= spec.moqQty;

      // Private merchant cost (NEVER exported in customer quote!)
      const hasManualCost =
        typeof item.customUnitCost === 'number' &&
        Number.isFinite(item.customUnitCost) &&
        item.customUnitCost > 0;
      const autoCost = resolvePrivateUnitCost(
        item.productId,
        item.name,
        'retail'
      );
      const uniHit = resolveUniversalUnitCost(financeConfig, item.productId, item.name);
      const hasManualCostConflict =
        hasManualCost &&
        uniHit.hasUniversalCost &&
        detectCostMismatch({
          universalUnitCost: uniHit.unitCost,
          localUnitCost: item.customUnitCost!,
        }).hasConflict;
      const resolvedUnitCost = hasManualCost ? item.customUnitCost! : autoCost.unitCost;
      const costSourceLabel = hasManualCost ? 'ম্যানুয়াল' : autoCost.sourceLabel;
      const lineCost =
        resolvedUnitCost > 0 ? Math.round(resolvedUnitCost * item.quantity) : null;
      const lineProfit = lineCost !== null ? Math.round(lineTotal - lineCost) : null;

      return {
        ...item,
        product: prod,
        spec,
        autoLineTotal: autoPricing.lineTotal,
        autoUnitPrice: autoPricing.unitPrice,
        matchedVariantLabel: isOverridden ? item.selectedVariantLabel : autoPricing.matchedVariantLabel,
        lineTotal,
        effectiveUnitPrice,
        isOverridden,
        meetsOwnMoq,
        freeDelivery: prod ? isProductFreeDelivery(prod) : false,
        qtyText: formatQtyDisplay(item.quantity, item.unit),
        resolvedUnitCost,
        costSourceLabel,
        hasManualCost,
        hasManualCostConflict,
        lineCost,
        lineProfit,
      };
    });
  }, [items, productMap, moqConfig.moqDefaultMinKg, products, wholesaleConfig, inventoryConfig, financeConfig]);

  const subtotal = useMemo(
    () => computedItems.reduce((sum, it) => sum + it.lineTotal, 0),
    [computedItems]
  );

  const discountAmount = useMemo(() => {
    const num = Math.max(0, Number(discountValue) || 0);
    if (num <= 0 || subtotal <= 0) return 0;
    if (discountType === 'percent') {
      return Math.min(subtotal, Math.round((subtotal * Math.min(100, num)) / 100));
    }
    return Math.min(subtotal, Math.round(num));
  }, [discountType, discountValue, subtotal]);

  const afterDiscount = Math.max(0, subtotal - discountAmount);

  const deliveryPair = useMemo(() => {
    return computeDeliveryChargePair({
      items: computedItems.map((it) => ({
        productId: it.productId,
        productName: it.name,
        quantity: it.quantity,
        unitPrice: it.effectiveUnitPrice,
        unit: it.unit,
        freeDelivery: it.freeDelivery,
      })),
      products,
      settings,
    });
  }, [computedItems, products, settings]);

  const deliveryCharge = useMemo(() => {
    if (computedItems.length === 0) return 0;
    if (deliveryMode === 'free') return 0;
    if (deliveryMode === 'custom') return Math.max(0, Math.round(Number(customDelivery) || 0));
    if (deliveryMode === 'outside') return deliveryPair.outside.charge;
    return deliveryPair.inside.charge;
  }, [computedItems.length, deliveryMode, customDelivery, deliveryPair]);

  const deliveryReasonText = useMemo(() => {
    if (computedItems.length === 0) return '';
    if (deliveryMode === 'free') return 'ফ্রি ডেলিভারি (ম্যানুয়াল)';
    if (deliveryMode === 'custom') return 'কাস্টম ডেলিভারি চার্জ';
    return deliveryMode === 'outside'
      ? deliveryPair.outside.reasonLabel
      : deliveryPair.inside.reasonLabel;
  }, [computedItems.length, deliveryMode, deliveryPair]);

  const grandTotal = afterDiscount + deliveryCharge;

  // Private live profit summary for RETAIL mode (strictly merchant-only — auto-deducts real courier subsidy!)
  const retailProfit = useMemo(() => {
    let totalCost = 0;
    let knownCostRev = 0;
    let parcelWeightKg = 0;
    let hasAnyCost = false;
    let missingCostCount = 0;
    for (const it of computedItems) {
      if (it.unit === 'kg' || it.unit === 'l') {
        parcelWeightKg += Math.max(0, it.quantity);
      }
      if (it.lineCost !== null) {
        totalCost += it.lineCost;
        knownCostRev += it.lineTotal;
        hasAnyCost = true;
      } else {
        missingCostCount += 1;
      }
    }
    parcelWeightKg = Math.round(parcelWeightKg * 1000) / 1000;
    const rules = financeConfig?.courierRules || DEFAULT_PROFIT_LOSS_COURIER_RULES;
    const effectiveCourierZone: 'inside_dhaka' | 'outside_dhaka' =
      deliveryMode === 'inside'
        ? 'inside_dhaka'
        : deliveryMode === 'outside'
          ? 'outside_dhaka'
          : freeDelZone;
    const rateInfo =
      computedItems.length > 0
        ? computeSteadfastHomeRate(effectiveCourierZone, rules, parcelWeightKg)
        : { cost: 0, formulaText: '' };
    const actualCourierCost = rateInfo.cost;
    const courierSubsidy =
      computedItems.length > 0 ? Math.max(0, actualCourierCost - deliveryCharge) : 0;
    const courierZoneNeedsChoice =
      computedItems.length > 0 &&
      (deliveryMode === 'free' || deliveryMode === 'custom' || deliveryCharge === 0);

    const hasAllCosts = computedItems.length > 0 && missingCostCount === 0;
    const revBaseBeforeDisc = hasAllCosts ? subtotal : Math.round(knownCostRev);
    const revBaseAfterDisc = hasAllCosts ? afterDiscount : Math.round(knownCostRev) - discountAmount;
    const netProfit = hasAnyCost
      ? Math.round(revBaseAfterDisc - totalCost - courierSubsidy)
      : null;
    const marginPercent =
      netProfit !== null && revBaseAfterDisc > 0
        ? Math.round((netProfit / revBaseAfterDisc) * 1000) / 10
        : null;
    // Exact discount headroom before product profit (AFTER real courier subsidy!) hits ৳0
    const maxSafeTotalDiscount = hasAnyCost
      ? Math.max(0, Math.round(revBaseBeforeDisc - totalCost - courierSubsidy))
      : null;
    const remainingSafeDiscount =
      hasAnyCost && netProfit !== null ? Math.round(netProfit) : null;

    return {
      totalCost: Math.round(totalCost),
      knownCostRev: Math.round(knownCostRev),
      parcelWeightKg,
      effectiveCourierZone,
      actualCourierCost,
      courierSubsidy,
      courierFormulaText: rateInfo.formulaText,
      courierZoneNeedsChoice,
      hasAnyCost,
      hasAllCosts,
      missingCostCount,
      netProfit,
      marginPercent,
      maxSafeTotalDiscount,
      remainingSafeDiscount,
    };
  }, [
    computedItems,
    afterDiscount,
    discountAmount,
    subtotal,
    deliveryMode,
    deliveryCharge,
    freeDelZone,
    financeConfig?.courierRules,
  ]);

  // Live MOQ & Mixed Order Status (synced with AI নির্দেশনা rules!)
  const moqStatus = useMemo(() => {
    const eligibleWeightKg =
      Math.round(
        computedItems
          .filter((it) => (it.spec ? it.spec.eligibleForMixedWeight : it.unit === 'kg'))
          .reduce((sum, it) => sum + it.quantity, 0) * 1000
      ) / 1000;
    const oilLiters =
      Math.round(
        computedItems
          .filter((it) => it.unit === 'l')
          .reduce((sum, it) => sum + it.quantity, 0) * 1000
      ) / 1000;
    const distinctCount = computedItems.length;
    const belowMoq = computedItems.filter((it) => !it.meetsOwnMoq);
    const thresholdKg = Math.max(0.5, moqConfig.moqMixedThresholdKg || 10);
    const freeAfter = Math.max(0, moqConfig.moqFreeAfterItemCount || 0);
    const remainingKg = Math.max(0, Math.round((thresholdKg - eligibleWeightKg) * 1000) / 1000);
    const remainingItems = freeAfter > 0 ? Math.max(0, freeAfter + 1 - distinctCount) : 0;

    let ok = true;
    let badge = 'MOQ নিয়ম চালু';
    let detail = '';

    if (distinctCount === 0) {
      ok = true;
      badge = 'হিসাব শুরু করুন';
      detail = 'বাম পাশ থেকে প্রোডাক্ট বেছে নিন';
    } else if (!moqConfig.moqRuleEnabled) {
      ok = true;
      badge = 'MOQ নিয়ম বন্ধ';
      detail = 'যেকোনো পরিমাণে অর্ডার নেওয়া যাবে';
    } else if (freeAfter > 0 && distinctCount > freeAfter) {
      ok = true;
      badge = `${distinctCount}টি আলাদা পণ্য (${freeAfter}টির বেশি) — ইচ্ছামতো পরিমাণ!`;
      detail = 'সব মিলিয়ে নির্ধারিত সংখ্যার বেশি পণ্য থাকায় কম-বেশি পরিমাণেও নেওয়া যাবে।';
    } else if (belowMoq.length === 0) {
      ok = true;
      badge = 'MOQ পূরণ হয়েছে';
      detail = 'সব প্রোডাক্টের নিজস্ব সর্বনিম্ন পরিমাণ ঠিক আছে।';
    } else if (distinctCount > 1 && eligibleWeightKg + 1e-9 >= thresholdKg) {
      ok = true;
      badge = `${formatNumberBn(thresholdKg)}+ কেজি Mixed সুবিধা আনলক!`;
      detail = `মোট যোগ্য ওজন ${formatNumberBn(eligibleWeightKg)} কেজি — কম পরিমাণেও নেওয়া যাবে।`;
    } else {
      ok = false;
      badge = 'MOQ-এর চেয়ে কম';
      const tips: string[] = [];
      if (remainingKg > 0) {
        tips.push(`আরও ${formatNumberBn(remainingKg)} কেজি (মোট ${formatNumberBn(thresholdKg)} কেজি)`);
      }
      if (freeAfter > 0 && remainingItems > 0) {
        tips.push(`আরও ${remainingItems}টি আলাদা পণ্য (${freeAfter + 1}+ টি)`);
      }
      detail = `${belowMoq.map((b) => `${b.name} (কমপক্ষে ${b.spec?.moqLabel})`).join(', ')}${tips.length > 0 ? ` • ছাড় পেতে: ${tips.join(' অথবা ')}` : ''}`;
    }

    const weightProgressPct = Math.min(100, Math.round((eligibleWeightKg / thresholdKg) * 100));
    return {
      ok,
      badge,
      detail,
      eligibleWeightKg,
      oilLiters,
      distinctCount,
      thresholdKg,
      freeAfter,
      weightProgressPct,
    };
  }, [computedItems, moqConfig]);

  // Formatted copyable quote message
  const quoteText = useMemo(() => {
    if (computedItems.length === 0) return '';
    const header = settings.shopName?.trim()
      ? `${settings.shopName.trim()} — আপনার পণ্যের হিসাব:`
      : 'আপনার পণ্যের হিসাব:';
    const lines: string[] = [header, ''];

    computedItems.forEach((it, idx) => {
      const unitBn = it.unit === 'kg' ? 'কেজি' : it.unit === 'l' ? 'লিটার' : 'পিস';
      const varNote = it.matchedVariantLabel ? ` (${it.matchedVariantLabel})` : '';
      if (quoteStyle === 'detailed') {
        lines.push(
          `${idx + 1}. ${it.name}${varNote}\n   পরিমাণ: ${it.qtyText} × ৳${formatNumberBn(it.effectiveUnitPrice)}/${unitBn} = ৳${formatNumberBn(it.lineTotal)}`
        );
      } else {
        lines.push(
          `${idx + 1}. ${it.name} — ${it.qtyText} = ৳${formatNumberBn(it.lineTotal)}`
        );
      }
    });

    lines.push('');
    if (discountAmount > 0) {
      lines.push(`পণ্যের মূল্য: ৳${formatNumberBn(subtotal)}`);
      lines.push(
        `ছাড়${discountType === 'percent' ? ` (${discountValue}%)` : ''}: -৳${formatNumberBn(discountAmount)}`
      );
    }

    const deliveryLabel =
      deliveryCharge === 0
        ? 'ডেলিভারি চার্জ: ফ্রি (৳0)'
        : deliveryMode === 'inside'
          ? `ডেলিভারি চার্জ (ঢাকার ভেতরে): ৳${formatNumberBn(deliveryCharge)}`
          : deliveryMode === 'outside'
            ? `ডেলিভারি চার্জ (ঢাকার বাইরে): ৳${formatNumberBn(deliveryCharge)}`
            : `ডেলিভারি চার্জ: ৳${formatNumberBn(deliveryCharge)}`;
    lines.push(deliveryLabel);
    lines.push(`সর্বমোট বিল: ৳${formatNumberBn(grandTotal)}`);

    if (customerNote.trim()) {
      lines.push('');
      lines.push(customerNote.trim());
    }
    lines.push('');
    lines.push('অর্ডার কনফার্ম করতে আপনার নাম, ফোন নাম্বার ও ঠিকানা পাঠিয়ে দিন।');
    return lines.join('\n');
  }, [
    computedItems,
    settings.shopName,
    quoteStyle,
    subtotal,
    discountAmount,
    discountType,
    discountValue,
    deliveryCharge,
    deliveryMode,
    grandTotal,
    customerNote,
  ]);

  function addProduct(
    product: Product,
    preset?: { qty: number; label: string; price: number | null }
  ) {
    const spec = parseProductMoqSpec(product, moqConfig.moqDefaultMinKg);
    const qtyToAdd = preset ? preset.qty : spec.pricingMode === 'package' ? spec.packageQty : 1;
    const varLabel = preset?.label;
    const exactOverride =
      preset && preset.price && preset.price > 0 && !parseVariantQtyUnit(preset.label)
        ? Math.round(preset.price)
        : null;

    setItems((prev) => {
      const existingIdx = prev.findIndex(
        (it) => it.productId === product.id && (!varLabel || it.selectedVariantLabel === varLabel)
      );
      if (existingIdx >= 0 && !preset) {
        const next = [...prev];
        const curr = next[existingIdx];
        const step = curr.unit === 'pcs' ? 1 : curr.quantity < 1 ? 0.5 : 1;
        next[existingIdx] = {
          ...curr,
          quantity: Math.round((curr.quantity + step) * 1000) / 1000,
          customTotalOverride: null,
        };
        return next;
      }
      if (existingIdx >= 0 && preset) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: qtyToAdd,
          displaySubUnit: defaultSubUnit(spec.unit),
          selectedVariantLabel: varLabel,
          customTotalOverride: exactOverride,
        };
        return next;
      }
      const nextItem: CalcCartItem = {
        id: `calc-${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: product.id,
        name: product.name,
        unit: spec.unit,
        quantity: qtyToAdd,
        displaySubUnit: defaultSubUnit(spec.unit),
        selectedVariantLabel: varLabel,
        customTotalOverride: exactOverride,
      };
      return [...prev, nextItem];
    });
  }

  function handleAddCustomItem(e: React.FormEvent) {
    e.preventDefault();
    const nm = customName.trim();
    const q = Math.max(0.01, Number(customQty) || 1);
    const pr = Math.max(0, Math.round(Number(customPrice) || 0));
    const totalCostNum = customCost.trim() ? Math.max(0, Number(customCost) || 0) : 0;
    if (!nm) return;
    setItems((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        productId: null,
        name: nm,
        unit: customUnit,
        quantity: q,
        displaySubUnit: defaultSubUnit(customUnit),
        customTotalOverride: pr,
        customUnitCost: totalCostNum > 0 ? Math.round((totalCostNum / q) * 100) / 100 : null,
      },
    ]);
    setCustomName('');
    setCustomQty('1');
    setCustomPrice('');
    setCustomCost('');
    setShowCustomAdder(false);
    setMobileTab('quote');
  }

  function updateItemQty(id: string, nextBaseQty: number) {
    const safe = Math.max(0.05, Math.round(nextBaseQty * 1000) / 1000);
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        // Clear line total override when qty changes for catalog products so price recalculates automatically
        return {
          ...it,
          quantity: safe,
          customTotalOverride: it.productId ? null : it.customTotalOverride,
          selectedVariantLabel: undefined,
        };
      })
    );
  }

  function updateItemSubUnit(id: string, nextSub: SubUnitChoice) {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, displaySubUnit: nextSub } : it)));
  }

  function applyVariantToItem(id: string, label: string, price: number | null) {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        const parsed = parseVariantQtyUnit(label);
        if (parsed && parsed.unit === it.unit) {
          return {
            ...it,
            quantity: parsed.qtyBase,
            displaySubUnit: parsed.unit === 'kg' && parsed.qtyBase < 1 ? 'g' : parsed.unit === 'l' && parsed.qtyBase < 1 ? 'ml' : defaultSubUnit(it.unit),
            selectedVariantLabel: label,
            customTotalOverride: null,
          };
        }
        return {
          ...it,
          selectedVariantLabel: label,
          customTotalOverride: price && price > 0 ? Math.round(price) : it.customTotalOverride,
        };
      })
    );
  }

  function setItemTotalOverride(id: string, total: number | null) {
    setItems((prev) =>
      prev.map((it) =>
        it.id === id
          ? {
              ...it,
              customTotalOverride:
                total !== null && Number.isFinite(total) ? Math.max(0, Math.round(total)) : null,
            }
          : it
      )
    );
  }

  function setItemManualUnitCost(id: string, unitCost: number | null) {
    setItems((prev) =>
      prev.map((it) =>
        it.id === id
          ? {
              ...it,
              customUnitCost:
                unitCost !== null && Number.isFinite(unitCost) && unitCost > 0
                  ? Math.round(unitCost * 100) / 100
                  : null,
            }
          : it
      )
    );
  }

  function capDiscountToBreakEven() {
    if (calcMode === 'wholesale') {
      const safe = wsTotals.maxSafeTotalDiscount ?? 0;
      setWsDiscountType('flat');
      setWsDiscountValue(safe > 0 ? String(safe) : '');
      return;
    }
    const safe = retailProfit.maxSafeTotalDiscount ?? 0;
    setDiscountType('flat');
    setDiscountValue(safe > 0 ? String(safe) : '');
  }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((it) => it.id !== id));
    if (editingPriceId === id) setEditingPriceId(null);
  }

  function addWholesalePack(entry: WholesaleCalcEntry, pack: WholesalePackOption) {
    setWholesaleItems((prev) => {
      const idx = prev.findIndex(
        (it) => !it.isCustom && it.productId === entry.productId && it.packId === pack.id
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          id: `ws-${entry.productId}-${pack.id}-${Date.now()}`,
          productId: entry.productId,
          packId: pack.id,
          productName: entry.name,
          packLabel: pack.label,
          qty: 1,
          unit: pack.unit,
          packQty: pack.packQty,
          unitPrice: pack.sellingPrice,
          defaultUnitPrice: pack.sellingPrice,
          costPrice: pack.costPrice,
        },
      ];
    });
  }

  function addWholesaleLoose(entry: WholesaleCalcEntry, qty = 5) {
    const safeQty = Math.max(0.5, Math.round(qty * 100) / 100);
    const loosePackId = `loose-${entry.productId}`;
    setWholesaleItems((prev) => {
      const idx = prev.findIndex(
        (it) => !it.isCustom && it.productId === entry.productId && it.packId === loosePackId
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          qty: safeQty,
        };
        return next;
      }
      return [
        ...prev,
        {
          id: `ws-loose-${entry.productId}-${Date.now()}`,
          productId: entry.productId,
          packId: loosePackId,
          productName: entry.name,
          packLabel: `লুজ / প্রতি ${entry.unitLabel}`,
          qty: safeQty,
          unit: entry.unit,
          packQty: 1,
          unitPrice: entry.baseUnitPrice,
          defaultUnitPrice: entry.baseUnitPrice,
          costPrice: entry.baseUnitCost > 0 ? entry.baseUnitCost : undefined,
          isLoose: true,
        },
      ];
    });
  }

  function updateWholesaleItem(id: string, patch: Partial<WholesaleCalcItem>) {
    setWholesaleItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }

  function switchWholesaleItemPack(item: WholesaleCalcItem, nextPackId: string) {
    const entry = wsEntryMap.get(item.productId);
    if (!entry) return;
    if (nextPackId === `loose-${entry.productId}` && entry.baseUnitPrice > 0) {
      const prevTotalUnits = Math.max(1, item.qty * (item.packQty || 1));
      updateWholesaleItem(item.id, {
        packId: `loose-${entry.productId}`,
        packLabel: `লুজ / প্রতি ${entry.unitLabel}`,
        unit: entry.unit,
        packQty: 1,
        qty: Math.round(prevTotalUnits * 100) / 100,
        unitPrice: entry.baseUnitPrice,
        defaultUnitPrice: entry.baseUnitPrice,
        costPrice: entry.baseUnitCost > 0 ? entry.baseUnitCost : undefined,
        isLoose: true,
      });
      return;
    }
    const pk = entry.packs.find((p) => p.id === nextPackId);
    if (!pk) return;
    updateWholesaleItem(item.id, {
      packId: pk.id,
      packLabel: pk.label,
      unit: pk.unit,
      packQty: pk.packQty,
      qty: 1,
      unitPrice: pk.sellingPrice,
      defaultUnitPrice: pk.sellingPrice,
      costPrice: pk.costPrice,
      isLoose: false,
    });
  }

  function removeWholesaleItem(id: string) {
    setWholesaleItems((prev) => prev.filter((it) => it.id !== id));
    if (wsEditingPriceId === id) setWsEditingPriceId(null);
  }

  function runParagraphParse(overrideText?: string) {
    const src = (overrideText ?? pasteText).trim();
    if (!src) {
      setPasteResult(null);
      return;
    }
    const res = parseOrderParagraph({
      text: src,
      mode: calcMode,
      products,
      wholesaleEntries,
      defaultMinKg: moqConfig.moqDefaultMinKg,
    });
    setPasteResult(res);
  }

  function updateParsedLineQty(lineId: string, nextQty: number) {
    if (!pasteResult) return;
    const safeQty = Math.max(0.05, Math.round(nextQty * 1000) / 1000);
    setPasteResult({
      ...pasteResult,
      matched: pasteResult.matched.map((ln) =>
        ln.id === lineId
          ? { ...ln, qty: safeQty, normalizedQty: safeQty, lineTotal: Math.round(safeQty * ln.unitPrice) }
          : ln
      ),
    });
  }

  function removeParsedLine(lineId: string) {
    if (!pasteResult) return;
    setPasteResult({
      matched: pasteResult.matched.filter((ln) => ln.id !== lineId),
      unmatched: pasteResult.unmatched.filter((ln) => ln.id !== lineId),
    });
  }

  function assignUnmatchedLine(line: ParsedOrderLine, targetProductId: string) {
    if (!pasteResult || !targetProductId) return;
    if (calcMode === 'wholesale') {
      const entry = wsEntryMap.get(targetProductId);
      if (!entry) return;
      const unitPrice = entry.baseUnitPrice > 0 ? entry.baseUnitPrice : entry.packs[0]?.sellingPrice || 0;
      const useLoose = entry.allowLooseQty && entry.baseUnitPrice > 0;
      const pk = !useLoose ? entry.packs[0] : null;
      const promoted: ParsedOrderLine = {
        ...line,
        matchedProductId: entry.productId,
        matchedName: entry.name,
        matchedPackId: pk ? pk.id : `loose-${entry.productId}`,
        matchedPackLabel: pk ? pk.label : `লুজ / প্রতি ${entry.unitLabel}`,
        isLoose: !pk,
        unitLabel: pk ? pk.label : entry.unitLabel,
        unitPrice,
        lineTotal: Math.round(line.qty * unitPrice),
        confidence: 100,
      };
      setPasteResult({
        matched: [...pasteResult.matched, promoted],
        unmatched: pasteResult.unmatched.filter((ln) => ln.id !== line.id),
      });
      return;
    }
    const prod = productMap.get(targetProductId);
    if (!prod) return;
    const spec = parseProductMoqSpec(prod, moqConfig.moqDefaultMinKg);
    const pkg = getProductPackageInfo(prod);
    const unitPrice = pkg.isPackage ? Math.round(prod.price) : spec.unitPrice;
    const promoted: ParsedOrderLine = {
      ...line,
      matchedProductId: prod.id,
      matchedName: prod.name,
      matchedPackLabel: pkg.badgeText || null,
      unitLabel: pkg.isPackage ? 'প্যাকেজ' : spec.unitLabelBn,
      unitPrice,
      lineTotal: Math.round(line.qty * unitPrice),
      confidence: 100,
    };
    setPasteResult({
      matched: [...pasteResult.matched, promoted],
      unmatched: pasteResult.unmatched.filter((ln) => ln.id !== line.id),
    });
  }

  function applyParsedLinesToCart(replaceExisting: boolean) {
    if (!pasteResult || pasteResult.matched.length === 0) return;

    if (calcMode === 'wholesale') {
      const nextWs: WholesaleCalcItem[] = replaceExisting ? [] : [...wholesaleItems];
      for (const ln of pasteResult.matched) {
        if (!ln.matchedProductId) continue;
        const entry = wsEntryMap.get(ln.matchedProductId);
        if (!entry) continue;
        const pk = ln.matchedPackId && !ln.isLoose
          ? entry.packs.find((p) => p.id === ln.matchedPackId)
          : undefined;
        const packId = pk ? pk.id : `loose-${entry.productId}`;
        const existingIdx = nextWs.findIndex(
          (it) => !it.isCustom && it.productId === entry.productId && it.packId === packId
        );
        if (existingIdx >= 0) {
          nextWs[existingIdx] = {
            ...nextWs[existingIdx],
            qty: Math.round((nextWs[existingIdx].qty + ln.qty) * 100) / 100,
          };
        } else {
          nextWs.push({
            id: `ws-paste-${entry.productId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            productId: entry.productId,
            packId,
            productName: entry.name,
            packLabel: pk ? pk.label : `লুজ / প্রতি ${entry.unitLabel}`,
            qty: ln.qty,
            unit: pk ? pk.unit : entry.unit,
            packQty: pk ? pk.packQty : 1,
            unitPrice: pk ? pk.sellingPrice : entry.baseUnitPrice,
            defaultUnitPrice: pk ? pk.sellingPrice : entry.baseUnitPrice,
            costPrice: pk ? pk.costPrice : entry.baseUnitCost > 0 ? entry.baseUnitCost : undefined,
            isLoose: !pk,
          });
        }
      }
      setWholesaleItems(nextWs);
    } else {
      const nextRetail: CalcCartItem[] = replaceExisting ? [] : [...items];
      for (const ln of pasteResult.matched) {
        if (!ln.matchedProductId) continue;
        const prod = productMap.get(ln.matchedProductId);
        if (!prod) continue;
        const spec = parseProductMoqSpec(prod, moqConfig.moqDefaultMinKg);
        const existingIdx = nextRetail.findIndex((it) => it.productId === prod.id);
        if (existingIdx >= 0) {
          nextRetail[existingIdx] = {
            ...nextRetail[existingIdx],
            quantity: Math.round((nextRetail[existingIdx].quantity + ln.qty) * 1000) / 1000,
            customTotalOverride: null,
          };
        } else {
          nextRetail.push({
            id: `paste-${prod.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            productId: prod.id,
            name: prod.name,
            quantity: ln.qty,
            unit: spec.unit,
            displaySubUnit: defaultSubUnit(spec.unit),
            selectedVariantLabel: '',
            customTotalOverride: null,
          });
        }
      }
      setItems(nextRetail);
    }

    setShowPastePanel(false);
    setPasteText('');
    setPasteResult(null);
    setMobileTab('quote');
  }

  function handleResetAll() {
    if (calcMode === 'wholesale') {
      setWholesaleItems([]);
      setWsDiscountValue('');
      setWsCourierOverride('');
      setWsAdvance('');
      setWsNote('');
      setWsEditingPriceId(null);
      return;
    }
    setItems([]);
    setDiscountValue('');
    setCustomDelivery('');
    setDeliveryMode('inside');
    setCustomerNote('');
    setEditingPriceId(null);
  }

  async function handleCopyQuote() {
    const text = calcMode === 'wholesale' ? wsQuoteText : quoteText;
    if (!text) return;
    const ok = await copyTextSafe(text);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2600);
    }
  }

  const inStockCount = useMemo(
    () => products.filter((p) => p.inStock).length,
    [products]
  );

  const activeItemCount = calcMode === 'wholesale' ? wholesaleItems.length : items.length;
  const activeGrandTotal = calcMode === 'wholesale' ? wsTotals.grandTotal : grandTotal;

  return (
    <>
      {/* Always-accessible Floating Trigger Button (Web + Mobile + Android WebView) */}
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          if (activeItemCount > 0) setMobileTab('quote');
        }}
        aria-label="প্রোডাক্ট ক্যালকুলেটর খুলুন"
        className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+76px)] right-3.5 lg:bottom-6 lg:right-6 z-40 group flex items-center gap-2.5 h-12 lg:h-13 pl-3 pr-4 rounded-2xl bg-[#0b1220] hover:bg-slate-800 text-white shadow-lg border border-white/[0.12] active:scale-95 transition-all cursor-pointer"
      >
        <span className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300 border border-teal-400/25">
          <Calculator className="h-4 w-4" />
          {activeItemCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-teal-400 text-slate-950 text-[10px] font-bold flex items-center justify-center tabular-nums">
              {activeItemCount}
            </span>
          )}
        </span>
        <span className="flex flex-col items-start leading-tight">
          <span className="text-xs font-semibold tracking-tight whitespace-nowrap">
            ক্যালকুলেটর
          </span>
          {activeItemCount > 0 ? (
            <span className="text-[11px] font-semibold text-teal-200 tabular-nums whitespace-nowrap">
              {calcMode === 'wholesale' ? 'হোলসেল · ' : ''}৳{formatNumberBn(activeGrandTotal)}
            </span>
          ) : (
            <span className="text-[10px] text-slate-300 whitespace-nowrap">
              {calcMode === 'wholesale' ? 'হোলসেল হিসাব' : 'রিটেল হিসাব'}
            </span>
          )}
        </span>
      </button>

      {/* Futuristic Drawer / Modal */}
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end lg:items-center justify-center bg-slate-950/65 backdrop-blur-[3px] p-0 lg:p-5"
          onClick={() => setOpen(false)}
        >
          <div
            className="relative w-full lg:max-w-[1060px] h-[94dvh] lg:h-[88vh] lg:max-h-[820px] bg-slate-50 lg:rounded-2xl rounded-t-2xl shadow-2xl border border-slate-700/30 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header with Retail (default) | Wholesale Mode Switch */}
            <header className="shrink-0 bg-gradient-to-r from-slate-950 via-slate-900 to-teal-950 text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-teal-500/25">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-teal-400/15 ring-1 ring-teal-300/30 flex items-center justify-center text-teal-300 shrink-0">
                  <Calculator className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-semibold tracking-tight truncate flex items-center gap-1.5">
                    স্মার্ট প্রোডাক্ট ক্যালকুলেটর
                    <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-400/15 text-teal-200 text-[10px] font-medium">
                      <Sparkles className="h-3 w-3" /> {calcMode === 'wholesale' ? 'হোলসেল' : 'রিটেল'}
                    </span>
                  </h2>
                  <p className="text-[11px] text-slate-300 truncate tabular-nums">
                    {calcMode === 'wholesale' ? (
                      <>
                        পাইকারি {wholesaleEntries.length}টি পণ্য
                        {wsTotals.totalWeightKg > 0
                          ? ` · ওজন ${formatNumberBn(wsTotals.totalWeightKg)} কেজি/লিটার`
                          : ''}
                        {wholesaleItems.length > 0
                          ? ` · সর্বমোট ${formatBdtInt(wsTotals.grandTotal)}`
                          : ''}
                      </>
                    ) : (
                      <>
                        স্টকে {inStockCount}টি পণ্য · ওজন {formatNumberBn(moqStatus.eligibleWeightKg)} কেজি
                        {moqStatus.oilLiters > 0
                          ? ` · তেল ${formatNumberBn(moqStatus.oilLiters)} লিটার`
                          : ''}
                        {items.length > 0 ? ` · সর্বমোট ৳${formatNumberBn(grandTotal)}` : ''}
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-auto">
                {/* Retail (Default) / Wholesale Switch */}
                <div
                  role="tablist"
                  aria-label="হিসাবের ধরন"
                  className="inline-flex items-center p-0.5 rounded-lg bg-white/10 border border-white/15"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={calcMode === 'retail'}
                    onClick={() => setCalcMode('retail')}
                    className={`h-7 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      calcMode === 'retail'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-200 hover:text-white'
                    }`}
                  >
                    রিটেল{items.length > 0 ? ` (${items.length})` : ''}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={calcMode === 'wholesale'}
                    onClick={() => setCalcMode('wholesale')}
                    className={`h-7 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      calcMode === 'wholesale'
                        ? 'bg-teal-400 text-slate-950 shadow-xs'
                        : 'text-slate-200 hover:text-white'
                    }`}
                  >
                    হোলসেল{wholesaleItems.length > 0 ? ` (${wholesaleItems.length})` : ''}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowPastePanel((v) => !v)}
                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                    showPastePanel
                      ? 'bg-amber-400 text-slate-950 shadow-xs'
                      : 'bg-teal-600 hover:bg-teal-500 text-white'
                  }`}
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  <span>পেস্ট করে হিসাব</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowProfitBar((v) => !v)}
                  title={showProfitBar ? 'লাভ-ক্ষতি প্যানেল লুকান' : 'লাভ-ক্ষতি প্যানেল দেখুন'}
                  aria-label={showProfitBar ? 'লাভ-ক্ষতি প্যানেল লুকান' : 'লাভ-ক্ষতি প্যানেল দেখুন'}
                  className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    showProfitBar
                      ? 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 ring-1 ring-emerald-400/30'
                      : 'bg-white/10 text-slate-300 hover:bg-white/20'
                  }`}
                >
                  {showProfitBar ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">{showProfitBar ? 'লাভ চালু' : 'লাভ লুকানো'}</span>
                </button>
                {activeItemCount > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAll}
                    title="নতুন হিসাব শুরু করুন"
                    className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-100 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">রিসেট</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="ক্যালকুলেটর বন্ধ করুন"
                  className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center cursor-pointer"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
            </header>

            {/* Pinned Merchant-Only Profit & Discount Guard Strip (NEVER included in copied quote) */}
            {showProfitBar &&
              activeItemCount > 0 &&
              (() => {
                const isWs = calcMode === 'wholesale';
                const p = isWs ? wsTotals : retailProfit;
                const appliedDiscount = isWs ? wsTotals.discountAmount : discountAmount;
                const isLoss = p.hasAnyCost && p.netProfit !== null && p.netProfit < 0;
                const isThin =
                  p.hasAnyCost &&
                  p.netProfit !== null &&
                  p.netProfit >= 0 &&
                  (p.marginPercent === null || p.marginPercent < 10);
                const showZoneToggle = !isWs && retailProfit.courierZoneNeedsChoice;

                return (
                  <div
                    className={`shrink-0 border-b px-4 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs tabular-nums transition-colors ${
                      !p.hasAnyCost
                        ? 'bg-slate-100 border-slate-200 text-slate-700'
                        : isLoss
                          ? 'bg-rose-50 border-rose-200 text-rose-950'
                          : isThin
                            ? 'bg-amber-50 border-amber-200 text-amber-950'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold opacity-80">
                        <Lock className="h-3 w-3 shrink-0" />
                        <span>শুধু আপনার জন্য</span>
                      </span>

                      {!p.hasAnyCost ? (
                        <span className="text-[11px] text-slate-600">
                          কেনা খরচ সেট নেই — <strong>কস্টিং ও সোর্সিং</strong> ট্যাবে রেট বসালেই লাইভ লাভ-ক্ষতি দেখাবে।
                        </span>
                      ) : (
                        <>
                          <span className="text-[11px] opacity-85">
                            কেনা{' '}
                            <strong className="font-semibold">
                              ৳{formatNumberBn(p.totalCost)}
                            </strong>
                            {!p.hasAllCosts && (
                              <span className="ml-1 text-amber-800">
                                ({formatNumberBn(p.missingCostCount)}টির খরচ বাকি)
                              </span>
                            )}
                          </span>

                          {isWs && wsTotals.costMismatchCount > 0 && (
                            <span
                              title="হোলসেলের পুরনো খরচের সাথে কস্টিং ও সোর্সিংয়ের রেট মিলছে না — কস্টিং ও সোর্সিংয়ের রেট ধরেই হিসাব করা হচ্ছে"
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold"
                            >
                              <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                              {formatNumberBn(wsTotals.costMismatchCount)}টি কস্টিং থেকে সংশোধিত
                            </span>
                          )}

                          {!isWs && computedItems.some((ci) => ci.hasManualCostConflict) && (
                            <span
                              title="ম্যানুয়াল কেনা দামটি কস্টিং ও সোর্সিংয়ের সাথে মিলছে না"
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold"
                            >
                              <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                              দুই রকম কেনামূল্য
                            </span>
                          )}

                          {p.courierSubsidy > 0 && (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-900"
                              title={p.courierFormulaText}
                            >
                              <Truck className="h-3 w-3 shrink-0 opacity-80" />
                              কুরিয়ার ভর্তুকি -৳{formatNumberBn(p.courierSubsidy)}
                              {!isWs && (
                                <span className="font-normal opacity-80">
                                  ({retailProfit.courierFormulaText})
                                </span>
                              )}
                            </span>
                          )}

                          {showZoneToggle && (
                            <span className="inline-flex items-center rounded-md bg-white/80 border border-slate-300/70 p-0.5 text-[10px] font-semibold">
                              <button
                                type="button"
                                onClick={() => setFreeDelZone('inside_dhaka')}
                                className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                  freeDelZone === 'inside_dhaka'
                                    ? 'bg-slate-900 text-white'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                ঢাকা
                              </button>
                              <button
                                type="button"
                                onClick={() => setFreeDelZone('outside_dhaka')}
                                className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                                  freeDelZone === 'outside_dhaka'
                                    ? 'bg-slate-900 text-white'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                বাইরে
                              </button>
                            </span>
                          )}

                          <span
                            className={`text-xs font-bold inline-flex items-center gap-1 ${
                              isLoss
                                ? 'text-rose-700'
                                : isThin
                                  ? 'text-amber-800'
                                  : 'text-emerald-800'
                            }`}
                          >
                            {isLoss && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
                            {isLoss ? 'ক্ষতি' : 'লাভ'}:{' '}
                            {p.netProfit !== null && p.netProfit >= 0 ? '+' : ''}
                            ৳{formatNumberBn(p.netProfit ?? 0)}
                            {p.marginPercent !== null ? ` (${formatNumberBn(p.marginPercent)}%)` : ''}
                          </span>
                        </>
                      )}
                    </div>

                    {p.hasAnyCost && (
                      <div className="flex flex-wrap items-center gap-2 ml-auto">
                        {isLoss ? (
                          <>
                            <span className="text-[11px] font-semibold text-rose-700">
                              ক্ষতি এড়াতে ছাড় কমান (সর্বোচ্চ ৳{formatNumberBn(p.maxSafeTotalDiscount ?? 0)})
                            </span>
                            {appliedDiscount > 0 && (
                              <button
                                type="button"
                                onClick={capDiscountToBreakEven}
                                className="h-6 px-2 rounded-md bg-rose-700 hover:bg-rose-800 text-white text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                              >
                                নিরাপদ সীমায় আনুন
                              </button>
                            )}
                          </>
                        ) : (
                          <span className="text-[11px] font-medium opacity-90">
                            {appliedDiscount > 0 ? (
                              <>
                                আরও নিরাপদ ছাড়:{' '}
                                <strong className="font-bold">
                                  ৳{formatNumberBn(Math.max(0, p.remainingSafeDiscount ?? 0))}
                                </strong>{' '}
                                <span className="opacity-70">
                                  (মোট ৳{formatNumberBn(p.maxSafeTotalDiscount ?? 0)})
                                </span>
                              </>
                            ) : (
                              <>
                                সর্বোচ্চ নিরাপদ ছাড়:{' '}
                                <strong className="font-bold">
                                  ৳{formatNumberBn(p.maxSafeTotalDiscount ?? 0)}
                                </strong>
                              </>
                            )}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Quick Paragraph Paste-to-Bill Panel (Simple for Retail, Reseller & Wholesale!) */}
            {showPastePanel && (
              <div className="shrink-0 border-b border-teal-200 bg-teal-50/75 px-3 sm:px-5 py-3 space-y-2.5 max-h-[52vh] overflow-y-auto">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <ClipboardPaste className="h-4 w-4 text-teal-700" />
                      কাস্টমারের মেসেজ পেস্ট করুন — সাথে সাথে বিল তৈরি হবে
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      বর্তমান মোড: <strong>{calcMode === 'wholesale' ? 'হোলসেল / পাইকারি' : 'রিটেল / রিসেলার'}</strong> — যেমন: “আটা ৫ কেজি, চাল ১০ কেজি, লাল মুড়ি ২ কেজি”
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPastePanel(false)}
                    className="h-7 w-7 rounded-md hover:bg-teal-100 text-slate-500 inline-flex items-center justify-center cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows={3}
                    value={pasteText}
                    onChange={(e) => {
                      setPasteText(e.target.value);
                      if (!e.target.value.trim()) setPasteResult(null);
                    }}
                    placeholder={"এখানে লিখুন বা পেস্ট করুন...\nআটা ৫ কেজি\nচাল ১০ কেজি\nলাল মুড়ি ২ কেজি"}
                    className="flex-1 rounded-xl border border-teal-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 resize-none"
                  />
                  <div className="flex sm:flex-col gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!pasteText.trim()}
                      onClick={() => runParagraphParse()}
                      className="h-10 sm:flex-1 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      অটো হিসাব করুন
                    </button>
                    {pasteText && (
                      <button
                        type="button"
                        onClick={() => {
                          setPasteText('');
                          setPasteResult(null);
                        }}
                        className="h-9 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-medium cursor-pointer"
                      >
                        মুছুন
                      </button>
                    )}
                  </div>
                </div>

                {pasteResult && (
                  <div className="space-y-2 pt-1">
                    {pasteResult.matched.length > 0 && (
                      <div className="rounded-xl border border-emerald-200 bg-white divide-y divide-slate-100">
                        {pasteResult.matched.map((ln) => (
                          <div
                            key={ln.id}
                            className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-slate-900 truncate">
                                {ln.matchedName}
                                {ln.matchedPackLabel && (
                                  <span className="ml-1.5 text-[10px] font-medium text-teal-700">
                                    ({ln.matchedPackLabel})
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-slate-400 truncate">
                                মেসেজ: {ln.rawText}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 tabular-nums">
                              <input
                                type="number"
                                min="0.05"
                                step="any"
                                value={ln.qty}
                                onChange={(e) =>
                                  updateParsedLineQty(ln.id, Number(e.target.value) || 0.05)
                                }
                                className="w-16 h-7 px-2 rounded-md border border-slate-300 text-center text-xs font-semibold text-slate-900"
                              />
                              <span className="text-[11px] text-slate-500 min-w-[36px]">
                                {ln.unitLabel}
                              </span>
                              <span className="font-bold text-slate-900 min-w-[58px] text-right">
                                ৳{formatNumberBn(ln.lineTotal)}
                              </span>
                              <button
                                type="button"
                                onClick={() => removeParsedLine(ln.id)}
                                className="h-6 w-6 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 inline-flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {pasteResult.unmatched.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-2.5 space-y-1.5">
                        <p className="text-[11px] font-semibold text-amber-900">
                          {formatNumberBn(pasteResult.unmatched.length)}টি লাইন অটো মেলেনি — চাইলে পণ্য বেছে নিন:
                        </p>
                        {pasteResult.unmatched.map((ln) => (
                          <div
                            key={ln.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <span className="text-amber-950 font-medium truncate">
                              “{ln.rawText}”
                            </span>
                            <div className="flex items-center gap-1.5">
                              <select
                                defaultValue=""
                                onChange={(e) => assignUnmatchedLine(ln, e.target.value)}
                                className="h-7 px-2 rounded-md border border-amber-300 bg-white text-[11px] text-slate-800 max-w-[190px]"
                              >
                                <option value="">পণ্য বাছাই করুন...</option>
                                {calcMode === 'wholesale'
                                  ? wholesaleEntries.map((en) => (
                                      <option key={en.productId} value={en.productId}>
                                        {en.name}
                                      </option>
                                    ))
                                  : products.map((pr) => (
                                      <option key={pr.id} value={pr.id}>
                                        {pr.name}
                                      </option>
                                    ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => removeParsedLine(ln.id)}
                                className="h-6 w-6 rounded hover:bg-amber-200/60 text-amber-700 inline-flex items-center justify-center cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {pasteResult.matched.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <p className="text-xs font-bold text-slate-900 tabular-nums">
                          আনুমানিক মোট: ৳
                          {formatNumberBn(
                            pasteResult.matched.reduce((s, ln) => s + ln.lineTotal, 0)
                          )}
                          <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                            ({formatNumberBn(pasteResult.matched.length)}টি পণ্য)
                          </span>
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => applyParsedLinesToCart(false)}
                            className="h-8 px-3.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
                          >
                            বিলে যোগ করুন
                          </button>
                          <button
                            type="button"
                            onClick={() => applyParsedLinesToCart(true)}
                            className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
                          >
                            নতুন বিল হিসেবে বসান
                          </button>
                        </div>
                      </div>
                    )}

                    {pasteResult.matched.length === 0 && pasteResult.unmatched.length === 0 && (
                      <p className="text-xs text-slate-500">
                        কোনো পণ্যের নাম বোঝা যায়নি — যেমন: “আটা ৫ কেজি, চাল ১০ কেজি” এভাবে লিখুন।
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Mobile Tab Switcher */}
            <div className="lg:hidden shrink-0 grid grid-cols-2 bg-white border-b border-slate-200 p-1.5 gap-1.5">
              <button
                type="button"
                onClick={() => setMobileTab('picker')}
                className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  mobileTab === 'picker'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <Package className="h-3.5 w-3.5" />
                পণ্য বাছাই ({calcMode === 'wholesale' ? filteredWholesaleEntries.length : filteredProducts.length})
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('quote')}
                className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  mobileTab === 'quote'
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                হিসাব ও কপি ({activeItemCount})
              </button>
            </div>

            {/* Two-Column Body */}
            {calcMode === 'wholesale' ? (
              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
                {/* WHOLESALE LEFT: Wholesale Products & Lots Picker */}
                <section
                  className={`lg:col-span-5 flex flex-col min-h-0 border-r border-slate-200 bg-white ${
                    mobileTab === 'picker' ? 'flex' : 'hidden lg:flex'
                  }`}
                >
                  <div className="shrink-0 p-3.5 border-b border-slate-100 space-y-2.5">
                    <div className="relative">
                      <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={wsSearch}
                        onChange={(e) => setWsSearch(e.target.value)}
                        placeholder="পাইকারি পণ্য বা বস্তা/প্যাক খুঁজুন..."
                        className="w-full h-9.5 pl-9 pr-8 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-teal-600"
                      />
                      {wsSearch && (
                        <button
                          type="button"
                          onClick={() => setWsSearch('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setWsCategory('ALL')}
                        className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                          wsCategory === 'ALL'
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        সব ({wholesaleEntries.length})
                      </button>
                      {wsCategories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setWsCategory(cat)}
                          className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                            wsCategory === cat
                              ? 'bg-teal-700 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        হোলসেল ট্যাব থেকে স্বয়ংক্রিয়ভাবে যুক্ত
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowCustomAdder((v) => !v)}
                        className="text-[11px] font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        কাস্টম লট
                      </button>
                    </div>

                    {showCustomAdder && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const nm = customName.trim();
                          const q = Math.max(0.5, Number(customQty) || 1);
                          const pr = Math.max(0, Math.round(Number(customPrice) || 0));
                          const cst = customCost.trim()
                            ? Math.max(0, Number(customCost) || 0)
                            : undefined;
                          if (!nm || pr <= 0) return;
                          setWholesaleItems((prev) => [
                            ...prev,
                            {
                              id: `ws-custom-${Date.now()}`,
                              productId: 'custom',
                              packId: 'custom',
                              productName: nm,
                              packLabel: `${formatNumberBn(q)} ${unitLabelBn(customUnit)}`,
                              qty: 1,
                              unit: customUnit,
                              packQty: q,
                              unitPrice: pr,
                              defaultUnitPrice: pr,
                              ...(cst && cst > 0 ? { costPrice: cst } : {}),
                              isCustom: true,
                            },
                          ]);
                          setCustomName('');
                          setCustomQty('1');
                          setCustomPrice('');
                          setCustomCost('');
                          setShowCustomAdder(false);
                          setMobileTab('quote');
                        }}
                        className="p-2.5 bg-teal-50/70 border border-teal-200 rounded-xl space-y-2"
                      >
                        <input
                          type="text"
                          required
                          value={customName}
                          onChange={(e) => setCustomName(e.target.value)}
                          placeholder="পাইকারি আইটেমের নাম"
                          className="w-full h-8 px-2.5 text-xs bg-white border border-teal-200 rounded-lg"
                        />
                        <div className="grid grid-cols-4 gap-1.5">
                          <input
                            type="number"
                            min="0.5"
                            step="any"
                            value={customQty}
                            onChange={(e) => setCustomQty(e.target.value)}
                            placeholder="পরিমাণ"
                            className="h-8 px-2 text-xs bg-white border border-teal-200 rounded-lg tabular-nums"
                          />
                          <select
                            value={customUnit}
                            onChange={(e) => setCustomUnit(e.target.value as MoqUnit)}
                            className="h-8 px-1 text-xs bg-white border border-teal-200 rounded-lg"
                          >
                            <option value="kg">কেজি</option>
                            <option value="l">লিটার</option>
                            <option value="pcs">পিস</option>
                          </select>
                          <input
                            type="number"
                            min="1"
                            required
                            value={customPrice}
                            onChange={(e) => setCustomPrice(e.target.value)}
                            placeholder="বিক্রি ৳"
                            className="h-8 px-2 text-xs bg-white border border-teal-200 rounded-lg tabular-nums"
                          />
                          <input
                            type="number"
                            min="0"
                            value={customCost}
                            onChange={(e) => setCustomCost(e.target.value)}
                            placeholder="খরচ ৳"
                            className="h-8 px-2 text-xs bg-white border border-teal-200 rounded-lg tabular-nums"
                          />
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setShowCustomAdder(false)}
                            className="h-7 px-2.5 text-[11px] text-slate-600 hover:bg-slate-200 rounded-md cursor-pointer"
                          >
                            বাতিল
                          </button>
                          <button
                            type="submit"
                            className="h-7 px-3 text-[11px] font-semibold bg-teal-700 hover:bg-teal-800 text-white rounded-md cursor-pointer"
                          >
                            যোগ করুন
                          </button>
                        </div>
                      </form>
                    )}
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 space-y-2">
                    {filteredWholesaleEntries.length === 0 ? (
                      <div className="text-center py-12 px-4 text-xs text-slate-500 space-y-1">
                        <p className="font-medium text-slate-700">কোনো পাইকারি পণ্য পাওয়া যায়নি</p>
                        <p>পাইকারি / হোলসেল ট্যাব থেকে পণ্য চালু করে দাম বসান।</p>
                      </div>
                    ) : (
                      filteredWholesaleEntries.map((entry) => {
                        const inCartCount = wholesaleItems.filter(
                          (it) => !it.isCustom && it.productId === entry.productId
                        ).length;
                        const firstPack = entry.packs[0];
                        const loosePresets =
                          entry.unit === 'pcs'
                            ? [1, 2, 5, 10, 20, 50]
                            : [2, 3, 5, 10, 15, 20, 25, 50];
                        const activeLoose = wholesaleItems.find(
                          (it) =>
                            !it.isCustom &&
                            it.productId === entry.productId &&
                            (it.isLoose || it.packId === `loose-${entry.productId}`)
                        );
                        return (
                          <div
                            key={entry.productId}
                            className={`rounded-xl border p-3 transition-all ${
                              inCartCount > 0
                                ? 'bg-teal-50/45 border-teal-300'
                                : 'bg-white border-slate-200 hover:border-teal-300'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="min-w-0 flex-1">
                                <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                                  {entry.name}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                  {entry.baseUnitPrice > 0 && (
                                    <span className="font-semibold text-teal-800">
                                      বেস ৳{formatNumberBn(entry.baseUnitPrice)}/{entry.unitLabel}
                                    </span>
                                  )}
                                  {entry.retailUnitPrice !== null && (
                                    <span className="text-slate-400">
                                      · খুচরা ৳{formatNumberBn(entry.retailUnitPrice)}/{entry.retailUnitLabel}
                                    </span>
                                  )}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  entry.allowLooseQty && entry.baseUnitPrice > 0
                                    ? addWholesaleLoose(entry, activeLoose ? activeLoose.qty + 1 : 5)
                                    : firstPack && addWholesalePack(entry, firstPack)
                                }
                                className="shrink-0 h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-teal-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                {inCartCount > 0 ? 'আরও' : 'যোগ'}
                              </button>
                            </div>

                            {/* Quick Loose Weight Chips (2/3/5/10/15/20/25/50 kg etc.) */}
                            {entry.allowLooseQty && entry.baseUnitPrice > 0 && (
                              <div className="mt-2 space-y-1">
                                <span className="block text-[10px] font-medium text-slate-500">
                                  যেকোনো পরিমাণ (লুজ রেট):
                                </span>
                                <div className="flex flex-wrap gap-1">
                                  {loosePresets.map((q) => {
                                    const isActiveQty = activeLoose?.qty === q;
                                    return (
                                      <button
                                        key={q}
                                        type="button"
                                        onClick={() => addWholesaleLoose(entry, q)}
                                        title={`${formatNumberBn(q)} ${entry.unitLabel} = ${formatBdtInt(q * entry.baseUnitPrice)}`}
                                        className={`h-6 px-2 rounded-md text-[10px] font-semibold tabular-nums cursor-pointer border transition-colors ${
                                          isActiveQty
                                            ? 'bg-indigo-600 border-indigo-600 text-white'
                                            : 'bg-indigo-50/70 border-indigo-200/70 text-indigo-900 hover:bg-indigo-100'
                                        }`}
                                      >
                                        {formatNumberBn(q)} {entry.unitLabel}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Fixed Packs / Sacks (25kg/30kg/50kg/jar etc.) */}
                            {entry.packs.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {entry.packs.map((pk) => {
                                  const perUnit =
                                    pk.packQty > 0
                                      ? Math.round((pk.sellingPrice / pk.packQty) * 100) / 100
                                      : pk.sellingPrice;
                                  const active = wholesaleItems.find(
                                    (it) =>
                                      !it.isCustom &&
                                      it.productId === entry.productId &&
                                      it.packId === pk.id
                                  );
                                  return (
                                    <button
                                      key={pk.id}
                                      type="button"
                                      onClick={() => addWholesalePack(entry, pk)}
                                      className={`px-2 py-1 rounded-md text-[10px] font-medium tabular-nums cursor-pointer transition-colors border ${
                                        active
                                          ? 'bg-teal-700 border-teal-700 text-white'
                                          : 'bg-slate-100 border-transparent hover:bg-teal-100 text-slate-700 hover:text-teal-900'
                                      }`}
                                      title={`৳${formatNumberBn(perUnit)}/${unitLabelBn(pk.unit)}`}
                                    >
                                      {pk.label} · {formatBdtInt(pk.sellingPrice)}
                                      {active ? ` (${formatNumberBn(active.qty)})` : ''}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>

                {/* WHOLESALE RIGHT: Selected Lots + Courier + Discount + Copy Quotation */}
                <section
                  className={`lg:col-span-7 flex flex-col min-h-0 bg-slate-50 ${
                    mobileTab === 'quote' ? 'flex' : 'hidden lg:flex'
                  }`}
                >
                  <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
                    {wholesaleItems.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 px-4 text-center space-y-2">
                        <Calculator className="h-8 w-8 mx-auto text-slate-300" />
                        <p className="text-sm font-semibold text-slate-700">
                          হোলসেল হিসাব এখনো খালি
                        </p>
                        <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                          বাম পাশ থেকে ৩-৪টি বা যেকোনো পাইকারি পণ্য/বস্তা/জার বেছে নিন — কুরিয়ার চার্জ, ছাড় ও মোট হিসাব একসাথে তৈরি হবে।
                        </p>
                        <button
                          type="button"
                          onClick={() => setMobileTab('picker')}
                          className="lg:hidden mt-2 h-9 px-4 bg-slate-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          পণ্য বাছাই করুন
                        </button>
                      </div>
                    ) : (
                      <>
                        {/* Wholesale Line Items */}
                        <div className="space-y-2.5">
                          {wholesaleItems.map((it) => {
                            const entry = !it.isCustom ? wsEntryMap.get(it.productId) : undefined;
                            const lineTotal = Math.round(it.qty * it.unitPrice);
                            const packQty = it.packQty || 1;
                            const uniHit = !it.isCustom
                              ? resolveUniversalUnitCost(financeConfig, it.productId, it.productName)
                              : { unitCost: 0, effectiveDate: '', matchedHistory: false, hasUniversalCost: false };
                            const localPackCost =
                              typeof it.costPrice === 'number' && it.costPrice > 0
                                ? it.costPrice
                                : 0;
                            let effectivePackCost = uniHit.hasUniversalCost
                              ? Math.round(uniHit.unitCost * packQty * 100) / 100
                              : localPackCost;
                            if (effectivePackCost <= 0 && !it.isCustom) {
                              const autoUnit = resolvePrivateUnitCost(
                                it.productId,
                                it.productName,
                                'wholesale'
                              );
                              if (autoUnit.unitCost > 0) {
                                effectivePackCost =
                                  Math.round(autoUnit.unitCost * packQty * 100) / 100;
                              }
                            }
                            const lineProfit =
                              effectivePackCost > 0
                                ? Math.round((it.unitPrice - effectivePackCost) * it.qty)
                                : null;
                            const isEdited = it.unitPrice !== it.defaultUnitPrice;

                            return (
                              <div
                                key={it.id}
                                className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                                      {it.productName}
                                    </p>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-slate-500">
                                      <span>{it.packLabel}</span>
                                      {isEdited && (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-medium">
                                          ম্যানুয়াল দাম
                                        </span>
                                      )}
                                      {showProfitBar && lineProfit !== null && (
                                        <span
                                          className={`inline-flex items-center gap-0.5 tabular-nums font-medium ${
                                            lineProfit < 0 ? 'text-rose-700' : 'text-emerald-700'
                                          }`}
                                        >
                                          <Lock className="h-2.5 w-2.5" />
                                          {lineProfit < 0 ? 'ক্ষতি ' : 'লাভ '}
                                          {lineProfit >= 0 ? `+${formatBdtInt(lineProfit)}` : formatBdtInt(lineProfit)}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setWsEditingPriceId(wsEditingPriceId === it.id ? null : it.id)
                                      }
                                      className="h-7 px-2 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-900 text-xs font-bold tabular-nums inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      {formatBdtInt(lineTotal)}
                                      <Pencil className="h-3 w-3 text-slate-500" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => removeWholesaleItem(it.id)}
                                      className="h-7 w-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        it.qty <= 1
                                          ? removeWholesaleItem(it.id)
                                          : updateWholesaleItem(it.id, { qty: Math.max(1, it.qty - 1) })
                                      }
                                      className="h-8 w-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center justify-center cursor-pointer"
                                    >
                                      <Minus className="h-3.5 w-3.5" />
                                    </button>
                                    <input
                                      type="number"
                                      min="0.5"
                                      step="any"
                                      value={it.qty}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        if (Number.isFinite(v) && v > 0) {
                                          updateWholesaleItem(it.id, { qty: v });
                                        }
                                      }}
                                      className="w-16 h-8 px-2 text-center text-xs font-semibold tabular-nums border border-slate-200 rounded-lg"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => updateWholesaleItem(it.id, { qty: it.qty + 1 })}
                                      className="h-8 w-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center justify-center cursor-pointer"
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                    </button>
                                    <span className="text-[11px] text-slate-500 px-1">
                                      {it.isLoose || it.packId.startsWith('loose-')
                                        ? `${unitLabelBn(it.unit)} (৳${formatNumberBn(it.unitPrice)}/${unitLabelBn(it.unit)})`
                                        : 'লট/প্যাক'}
                                    </span>
                                  </div>

                                  {entry && (entry.packs.length > 0 || entry.allowLooseQty) && (
                                    <select
                                      value={it.packId}
                                      onChange={(e) => switchWholesaleItemPack(it, e.target.value)}
                                      className="h-8 px-2 text-[11px] bg-slate-50 border border-slate-200 rounded-lg max-w-[200px]"
                                    >
                                      {entry.allowLooseQty && entry.baseUnitPrice > 0 && (
                                        <option value={`loose-${entry.productId}`}>
                                          লুজ / প্রতি {entry.unitLabel} — {formatBdtInt(entry.baseUnitPrice)}
                                        </option>
                                      )}
                                      {entry.packs.map((pk) => (
                                        <option key={pk.id} value={pk.id}>
                                          {pk.label} — {formatBdtInt(pk.sellingPrice)}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                </div>

                                {/* Inline quick weight presets for loose wholesale items */}
                                {(it.isLoose || it.packId.startsWith('loose-')) && (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {(it.unit === 'pcs' ? [1, 2, 5, 10, 20, 50] : [2, 3, 5, 10, 15, 20, 25, 50]).map((q) => (
                                      <button
                                        key={q}
                                        type="button"
                                        onClick={() => updateWholesaleItem(it.id, { qty: q })}
                                        className={`h-6 px-2 rounded-md text-[10px] font-semibold tabular-nums cursor-pointer border transition-colors ${
                                          it.qty === q
                                            ? 'bg-slate-900 border-slate-900 text-white'
                                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                                        }`}
                                      >
                                        {formatNumberBn(q)} {unitLabelBn(it.unit)}
                                      </button>
                                    ))}
                                  </div>
                                )}

                                {wsEditingPriceId === it.id && (
                                  <div className="p-2.5 bg-amber-50/70 border border-amber-200 rounded-lg flex flex-wrap items-end gap-2">
                                    <div className="flex-1 min-w-[140px]">
                                      <label className="block text-[10px] font-medium text-amber-900 mb-1">
                                        {it.isLoose || it.packId.startsWith('loose-')
                                          ? `প্রতি ${unitLabelBn(it.unit)} দাম (৳)`
                                          : 'প্রতি লটের দাম (৳)'}
                                      </label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={it.unitPrice}
                                        onChange={(e) =>
                                          updateWholesaleItem(it.id, {
                                            unitPrice: Math.max(0, Number(e.target.value) || 0),
                                          })
                                        }
                                        className="w-full h-8 px-2.5 text-xs font-semibold tabular-nums bg-white border border-amber-300 rounded-md"
                                      />
                                    </div>
                                    {isEdited && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateWholesaleItem(it.id, {
                                            unitPrice: it.defaultUnitPrice,
                                          })
                                        }
                                        className="h-8 px-2.5 text-[11px] font-medium text-teal-800 hover:underline cursor-pointer"
                                      >
                                        আসল দামে ফিরুন ({formatBdtInt(it.defaultUnitPrice)})
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {/* Courier Point & Weight-Based Home Delivery, Discount & Advance */}
                        <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                                <Truck className="h-3.5 w-3.5 text-teal-700" />
                                ডেলিভারি চার্জ
                                {wsTotals.totalWeightKg > 0 && (
                                  <span className="text-[10px] font-medium text-slate-500 tabular-nums">
                                    ({formatNumberBn(wsTotals.totalWeightKg)} কেজি)
                                  </span>
                                )}
                              </span>
                              {(wsTotals.activeCourier || wsTotals.isHomeWeightMode) && wsTotals.autoCourierCharge > 0 && (
                                <div className="flex items-center gap-1.5">
                                  {wsCourierOverride.trim() !== '' && (
                                    <button
                                      type="button"
                                      onClick={() => setWsCourierOverride('')}
                                      className="text-[10px] font-medium text-teal-700 hover:underline cursor-pointer"
                                    >
                                      অটো (৳{formatNumberBn(wsTotals.autoCourierCharge)})
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setWsCourierOverride(
                                        wsTotals.deliveryCharge === 0 ? '' : '0'
                                      )
                                    }
                                    className={`h-6 px-2 rounded-md text-[10px] font-semibold border cursor-pointer transition-colors ${
                                      wsTotals.deliveryCharge === 0
                                        ? 'bg-slate-900 border-slate-900 text-white'
                                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                    }`}
                                  >
                                    ফ্রি (৳0)
                                  </button>
                                </div>
                              )}
                            </div>
                            <div className="grid grid-cols-12 gap-2">
                              <select
                                value={wsCourierId}
                                onChange={(e) => {
                                  setWsCourierId(e.target.value);
                                  setWsCourierOverride('');
                                }}
                                className="col-span-8 h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                              >
                                <option value="home_outside">
                                  হোম ডেলিভারি — ঢাকার বাইরে (ওজন অনুযায়ী)
                                </option>
                                <option value="home_inside">
                                  হোম ডেলিভারি — ঢাকার ভেতরে (ওজন অনুযায়ী)
                                </option>
                                {enabledWsCouriers.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    পয়েন্ট: {c.label} ({formatCourierRateLabel(c)})
                                  </option>
                                ))}
                                <option value="none">নিজস্ব পিকআপ / কুরিয়ার ছাড়া</option>
                              </select>
                              <input
                                type="number"
                                min="0"
                                value={
                                  wsCourierOverride !== ''
                                    ? wsCourierOverride
                                    : wsTotals.autoCourierCharge
                                }
                                onChange={(e) => setWsCourierOverride(e.target.value)}
                                className="col-span-4 h-9 px-2.5 text-right text-xs font-semibold tabular-nums border border-slate-200 rounded-lg"
                                title="প্রয়োজনে ডেলিভারি চার্জ বদলান"
                              />
                            </div>
                            {showProfitBar && wsTotals.courierSubsidy > 0 && (
                              <p className="text-[11px] font-medium text-amber-800 inline-flex items-center gap-1 tabular-nums">
                                <Lock className="h-3 w-3 shrink-0" />
                                আসল কুরিয়ার বিল ৳{formatNumberBn(wsTotals.actualCourierCost)} — ৳
                                {formatNumberBn(wsTotals.courierSubsidy)} লাভ থেকে কাটা হচ্ছে
                              </p>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                ছাড় (ঐচ্ছিক)
                              </label>
                              <div className="flex gap-1">
                                <select
                                  value={wsDiscountType}
                                  onChange={(e) =>
                                    setWsDiscountType(e.target.value as 'flat' | 'percent')
                                  }
                                  className="h-8.5 px-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                                >
                                  <option value="flat">৳</option>
                                  <option value="percent">%</option>
                                </select>
                                <input
                                  type="number"
                                  min="0"
                                  value={wsDiscountValue}
                                  onChange={(e) => setWsDiscountValue(e.target.value)}
                                  placeholder="0"
                                  className="w-full h-8.5 px-2 text-xs tabular-nums border border-slate-200 rounded-lg"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                অগ্রিম জমা (৳)
                              </label>
                              <input
                                type="number"
                                min="0"
                                value={wsAdvance}
                                onChange={(e) => setWsAdvance(e.target.value)}
                                placeholder="0"
                                className="w-full h-8.5 px-2.5 text-xs tabular-nums border border-slate-200 rounded-lg"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                বাড়তি নোট
                              </label>
                              <input
                                type="text"
                                value={wsNote}
                                onChange={(e) => setWsNote(e.target.value)}
                                placeholder="যেমন: ২ দিনে বুকিং"
                                className="w-full h-8.5 px-2.5 text-xs border border-slate-200 rounded-lg"
                              />
                            </div>
                          </div>
                        </div>

                        {/* Copyable Wholesale Quote Preview */}
                        <div className="bg-slate-950 text-slate-100 rounded-xl p-3.5 space-y-2.5 border border-teal-500/25">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-teal-300">
                              পাইকারি কোটেশন প্রিভিউ (খরচ ও লাভ গোপন)
                            </span>
                            <div className="flex items-center gap-1 bg-white/10 p-0.5 rounded-lg">
                              <button
                                type="button"
                                onClick={() => setQuoteStyle('short')}
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                  quoteStyle === 'short'
                                    ? 'bg-teal-400 text-slate-950'
                                    : 'text-slate-300 hover:text-white'
                                }`}
                              >
                                সংক্ষিপ্ত
                              </button>
                              <button
                                type="button"
                                onClick={() => setQuoteStyle('detailed')}
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                  quoteStyle === 'detailed'
                                    ? 'bg-teal-400 text-slate-950'
                                    : 'text-slate-300 hover:text-white'
                                }`}
                              >
                                বিস্তারিত
                              </button>
                            </div>
                          </div>
                          <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-slate-100 select-all">
                            {wsQuoteText}
                          </pre>
                        </div>
                      </>
                    )}
                  </div>

                  <footer className="shrink-0 bg-white border-t border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        পণ্য {formatBdtInt(wsTotals.subtotal)}
                        {wsTotals.discountAmount > 0
                          ? ` · ছাড় -${formatBdtInt(wsTotals.discountAmount)}`
                          : ''}
                        {wholesaleItems.length > 0 && wsTotals.deliveryCharge > 0
                          ? ` · কুরিয়ার ${formatBdtInt(wsTotals.deliveryCharge)}`
                          : ''}
                        {wsTotals.advance > 0
                          ? ` · বাকি ${formatBdtInt(wsTotals.dueAmount)}`
                          : ''}
                      </p>
                      <p className="text-lg font-bold text-slate-950 tabular-nums leading-tight">
                        মোট {formatBdtInt(wsTotals.grandTotal)}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={wholesaleItems.length === 0}
                      onClick={() => void handleCopyQuote()}
                      className={`h-11 px-5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shrink-0 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        copied
                          ? 'bg-emerald-600 text-white'
                          : 'bg-gradient-to-r from-teal-700 to-teal-600 hover:from-teal-800 hover:to-teal-700 text-white shadow-sm'
                      }`}
                    >
                      {copied ? (
                        <>
                          <Check className="h-4 w-4" />
                          কপি হয়েছে!
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" />
                          কোটেশন কপি করুন
                        </>
                      )}
                    </button>
                  </footer>
                </section>
              </div>
            ) : (
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              {/* LEFT: Product Catalog Picker */}
              <section
                className={`lg:col-span-5 flex flex-col min-h-0 border-r border-slate-200 bg-white ${
                  mobileTab === 'picker' ? 'flex' : 'hidden lg:flex'
                }`}
              >
                <div className="shrink-0 p-3.5 border-b border-slate-100 space-y-2.5">
                  <div className="relative">
                    <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="পণ্যের নাম, SKU বা ক্যাটাগরি খুঁজুন..."
                      className="w-full h-9.5 pl-9 pr-8 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-teal-600"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setActiveCategory('ALL')}
                        className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                          activeCategory === 'ALL'
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        সব ({products.filter((p) => !onlyInStock || p.inStock).length})
                      </button>
                      {categories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setActiveCategory(cat)}
                          className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                            activeCategory === cat
                              ? 'bg-teal-700 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyInStock}
                        onChange={(e) => setOnlyInStock(e.target.checked)}
                        className="h-3.5 w-3.5 accent-teal-700 rounded"
                      />
                      শুধু স্টকে থাকা পণ্য
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowCustomAdder((v) => !v)}
                      className="text-[11px] font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      কাস্টম আইটেম
                    </button>
                  </div>

                  {showCustomAdder && (
                    <form
                      onSubmit={handleAddCustomItem}
                      className="p-2.5 bg-teal-50/70 border border-teal-200 rounded-xl space-y-2"
                    >
                      <input
                        type="text"
                        required
                        value={customName}
                        onChange={(e) => setCustomName(e.target.value)}
                        placeholder="আইটেমের নাম (যেমন: বিশেষ প্যাকেজিং)"
                        className="w-full h-8 px-2.5 text-xs bg-white border border-teal-200 rounded-lg focus:outline-none focus:border-teal-600"
                      />
                      <div className="grid grid-cols-4 gap-1.5">
                        <input
                          type="number"
                          min="0.05"
                          step="any"
                          value={customQty}
                          onChange={(e) => setCustomQty(e.target.value)}
                          placeholder="পরিমাণ"
                          className="h-8 px-2 text-xs bg-white border border-teal-200 rounded-lg tabular-nums"
                        />
                        <select
                          value={customUnit}
                          onChange={(e) => setCustomUnit(e.target.value as MoqUnit)}
                          className="h-8 px-1 text-xs bg-white border border-teal-200 rounded-lg"
                        >
                          <option value="kg">কেজি</option>
                          <option value="l">লিটার</option>
                          <option value="pcs">পিস</option>
                        </select>
                        <input
                          type="number"
                          min="0"
                          value={customPrice}
                          onChange={(e) => setCustomPrice(e.target.value)}
                          placeholder="বিক্রি ৳"
                          className="h-8 px-2 text-xs bg-white border border-teal-200 rounded-lg tabular-nums"
                        />
                        <input
                          type="number"
                          min="0"
                          value={customCost}
                          onChange={(e) => setCustomCost(e.target.value)}
                          placeholder="খরচ ৳"
                          className="h-8 px-2 text-xs bg-white border border-teal-200 rounded-lg tabular-nums"
                        />
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowCustomAdder(false)}
                          className="h-7 px-2.5 text-[11px] text-slate-600 hover:bg-slate-200 rounded-md cursor-pointer"
                        >
                          বাতিল
                        </button>
                        <button
                          type="submit"
                          className="h-7 px-3 text-[11px] font-semibold bg-teal-700 hover:bg-teal-800 text-white rounded-md cursor-pointer"
                        >
                          যোগ করুন
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* Product List */}
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {filteredProducts.length === 0 ? (
                    <div className="text-center py-12 text-xs text-slate-500">
                      কোনো পণ্য পাওয়া যায়নি।
                    </div>
                  ) : (
                    filteredProducts.map((p) => {
                      const spec = parseProductMoqSpec(p, moqConfig.moqDefaultMinKg);
                      const pkgInfo = getProductPackageInfo(p);
                      const inCartCount = items.filter((it) => it.productId === p.id).length;
                      return (
                        <div
                          key={p.id}
                          className={`rounded-xl border p-3 transition-all ${
                            inCartCount > 0
                              ? 'bg-teal-50/45 border-teal-300'
                              : 'bg-white border-slate-200 hover:border-teal-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                                  {p.name}
                                </p>
                                {!p.inStock && (
                                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                                    স্টক নেই
                                  </span>
                                )}
                                {pkgInfo.isPackage && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-violet-100 text-violet-800">
                                    {pkgInfo.includesDelivery ? 'প্যাকেজ · ডেলিভারি সহ' : 'প্যাকেজ'}
                                  </span>
                                )}
                                {!pkgInfo.isPackage && spec.freeDelivery && (
                                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                    ফ্রি ডেলিভারি
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                                <span className="font-semibold text-teal-800">
                                  {pkgInfo.isPackage
                                    ? `৳${formatNumberBn(Math.round(p.price))}/প্যাকেজ`
                                    : `৳${formatNumberBn(spec.unitPrice)}/${spec.unitLabelBn}`}
                                </span>
                                {spec.pricingMode === 'package' && !pkgInfo.isPackage && (
                                  <span>
                                    ({spec.packageLabel} ৳{formatNumberBn(spec.packagePrice)})
                                  </span>
                                )}
                                {spec.isMoqManaged && (
                                  <span className="text-slate-600">· MOQ {spec.moqLabel}</span>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => addProduct(p)}
                              className="shrink-0 h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-teal-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              {inCartCount > 0 ? 'আরও' : 'যোগ'}
                            </button>
                          </div>

                          {/* 1-Tap Variation Chips */}
                          {spec.variations.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {spec.variations.map((v) => {
                                const parsedVar = parseVariantQtyUnit(v.label);
                                return (
                                  <button
                                    key={v.label}
                                    type="button"
                                    onClick={() => {
                                      addProduct(p, {
                                        qty:
                                          parsedVar && parsedVar.unit === spec.unit
                                            ? parsedVar.qtyBase
                                            : 1,
                                        label: v.label,
                                        price: v.price,
                                      });
                                    }}
                                    className="px-2 py-1 rounded-md bg-slate-100 hover:bg-teal-100 text-slate-700 hover:text-teal-900 text-[10px] font-medium tabular-nums cursor-pointer transition-colors"
                                  >
                                    {v.label}
                                    {v.price ? ` · ৳${formatNumberBn(v.price)}` : ''}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </section>

              {/* RIGHT: Basket + MOQ Rule Gauge + Delivery + Copyable Quote */}
              <section
                className={`lg:col-span-7 flex flex-col min-h-0 bg-slate-50 ${
                  mobileTab === 'quote' ? 'flex' : 'hidden lg:flex'
                }`}
              >
                <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
                  {/* Live MOQ Rule Gauge */}
                  <div
                    className={`rounded-xl border p-3 space-y-2 ${
                      items.length === 0
                        ? 'bg-white border-slate-200'
                        : moqStatus.ok
                          ? 'bg-emerald-50/80 border-emerald-200'
                          : 'bg-amber-50 border-amber-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold inline-flex items-center gap-1.5 ${
                          items.length === 0
                            ? 'text-slate-700'
                            : moqStatus.ok
                              ? 'text-emerald-800'
                              : 'text-amber-900'
                        }`}
                      >
                        {items.length === 0 ? (
                          <Scale className="h-3.5 w-3.5 text-teal-700" />
                        ) : moqStatus.ok ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                        )}
                        {moqStatus.badge}
                      </span>
                      <div className="flex items-center gap-2 text-[11px] font-medium text-slate-700 tabular-nums">
                        <span>আলাদা পণ্য: {moqStatus.distinctCount}</span>
                        <span>·</span>
                        <span>
                          ওজন: {formatNumberBn(moqStatus.eligibleWeightKg)}/{formatNumberBn(moqStatus.thresholdKg)} কেজি
                        </span>
                      </div>
                    </div>
                    {moqConfig.moqRuleEnabled && items.length > 0 && (
                      <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            moqStatus.ok ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                          style={{
                            width: `${moqStatus.ok ? 100 : moqStatus.weightProgressPct}%`,
                          }}
                        />
                      </div>
                    )}
                    {moqStatus.detail && (
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {moqStatus.detail}
                      </p>
                    )}
                  </div>

                  {/* Empty State */}
                  {computedItems.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 px-4 text-center space-y-2">
                      <Calculator className="h-8 w-8 mx-auto text-slate-300" />
                      <p className="text-sm font-semibold text-slate-700">
                        হিসাব এখনো খালি
                      </p>
                      <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                        পণ্য বাছাই করে ওজন/পরিমাণ বসান। দাম চাইলে ইচ্ছামতো পরিবর্তন করে এক ক্লিকেই কাস্টমারকে পাঠানোর লিস্ট কপি করতে পারবেন।
                      </p>
                      <button
                        type="button"
                        onClick={() => setMobileTab('picker')}
                        className="lg:hidden mt-2 h-9 px-4 bg-slate-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
                      >
                        পণ্য বাছাই করুন
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Line Items */}
                      <div className="space-y-2.5">
                        {computedItems.map((it) => {
                          const subQty = baseToSubQty(it.quantity, it.displaySubUnit);
                          const step =
                            it.displaySubUnit === 'g' || it.displaySubUnit === 'ml'
                              ? 250
                              : it.unit === 'pcs'
                                ? 1
                                : 0.5;
                          const quickPresets =
                            it.unit === 'kg'
                              ? [
                                  { label: '৫০০g', qty: 0.5 },
                                  { label: '১kg', qty: 1 },
                                  { label: '২kg', qty: 2 },
                                  { label: '৫kg', qty: 5 },
                                  { label: '১০kg', qty: 10 },
                                ]
                              : it.unit === 'l'
                                ? [
                                    { label: '৫০০ml', qty: 0.5 },
                                    { label: '১L', qty: 1 },
                                    { label: '২L', qty: 2 },
                                    { label: '৫L', qty: 5 },
                                  ]
                                : [
                                    { label: '১টি', qty: 1 },
                                    { label: '২টি', qty: 2 },
                                    { label: '৩টি', qty: 3 },
                                    { label: '৫টি', qty: 5 },
                                  ];

                          return (
                            <div
                              key={it.id}
                              className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                                    {it.name}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-slate-500">
                                    <span className="tabular-nums">
                                      দর: ৳{formatNumberBn(it.effectiveUnitPrice)}/
                                      {it.unit === 'kg' ? 'কেজি' : it.unit === 'l' ? 'লিটার' : 'পিস'}
                                    </span>
                                    {it.matchedVariantLabel && !it.isOverridden && (
                                      <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 font-medium">
                                        {it.matchedVariantLabel}
                                      </span>
                                    )}
                                    {it.isOverridden && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-medium">
                                        ম্যানুয়াল দাম
                                      </span>
                                    )}
                                    {!it.meetsOwnMoq && moqConfig.moqRuleEnabled && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">
                                        MOQ {it.spec?.moqLabel}
                                      </span>
                                    )}
                                    {showProfitBar &&
                                      (it.lineProfit !== null ? (
                                        <span
                                          className={`inline-flex items-center gap-0.5 tabular-nums font-medium ${
                                            it.lineProfit < 0 ? 'text-rose-700' : 'text-emerald-700'
                                          }`}
                                          title={`কেনা: ৳${formatNumberBn(it.lineCost ?? 0)}${it.costSourceLabel ? ` (${it.costSourceLabel})` : ''}`}
                                        >
                                          <Lock className="h-2.5 w-2.5" />
                                          {it.lineProfit < 0 ? 'ক্ষতি ' : 'লাভ '}
                                          {it.lineProfit >= 0
                                            ? `+৳${formatNumberBn(it.lineProfit)}`
                                            : `-৳${formatNumberBn(Math.abs(it.lineProfit))}`}
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setEditingPriceId(it.id)}
                                          className="inline-flex items-center gap-0.5 text-amber-700 hover:underline cursor-pointer"
                                        >
                                          <Lock className="h-2.5 w-2.5" />
                                          খরচ দিন
                                        </button>
                                      ))}
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingPriceId(editingPriceId === it.id ? null : it.id)
                                    }
                                    title="দাম পরিবর্তন করুন"
                                    className="h-7 px-2 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-900 text-xs font-bold tabular-nums inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    ৳{formatNumberBn(it.lineTotal)}
                                    <Pencil className="h-3 w-3 text-slate-500" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeItem(it.id)}
                                    aria-label="মুছে ফেলুন"
                                    className="h-7 w-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Quantity / Weight Stepper & Unit Switch */}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateItemQty(
                                        it.id,
                                        subToBaseQty(Math.max(step, subQty - step), it.displaySubUnit)
                                      )
                                    }
                                    className="h-8 w-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center justify-center cursor-pointer"
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </button>
                                  <input
                                    type="number"
                                    min="0.01"
                                    step="any"
                                    value={subQty}
                                    onChange={(e) => {
                                      const val = Number(e.target.value);
                                      if (Number.isFinite(val) && val > 0) {
                                        updateItemQty(it.id, subToBaseQty(val, it.displaySubUnit));
                                      }
                                    }}
                                    className="w-18 h-8 px-2 text-center text-xs font-semibold tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateItemQty(
                                        it.id,
                                        subToBaseQty(subQty + step, it.displaySubUnit)
                                      )
                                    }
                                    className="h-8 w-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center justify-center cursor-pointer"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>

                                  {it.unit === 'kg' && (
                                    <select
                                      value={it.displaySubUnit}
                                      onChange={(e) =>
                                        updateItemSubUnit(it.id, e.target.value as SubUnitChoice)
                                      }
                                      className="h-8 px-2 text-[11px] font-medium bg-slate-50 border border-slate-200 rounded-lg"
                                    >
                                      <option value="kg">কেজি</option>
                                      <option value="g">গ্রাম</option>
                                    </select>
                                  )}
                                  {it.unit === 'l' && (
                                    <select
                                      value={it.displaySubUnit}
                                      onChange={(e) =>
                                        updateItemSubUnit(it.id, e.target.value as SubUnitChoice)
                                      }
                                      className="h-8 px-2 text-[11px] font-medium bg-slate-50 border border-slate-200 rounded-lg"
                                    >
                                      <option value="l">লিটার</option>
                                      <option value="ml">মিলি</option>
                                    </select>
                                  )}
                                  {it.unit === 'pcs' && (
                                    <span className="text-[11px] font-medium text-slate-500 px-1">
                                      পিস
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-1">
                                  {quickPresets.map((pr) => (
                                    <button
                                      key={pr.label}
                                      type="button"
                                      onClick={() => updateItemQty(it.id, pr.qty)}
                                      className={`px-1.5 py-1 rounded text-[10px] font-medium tabular-nums cursor-pointer ${
                                        Math.abs(it.quantity - pr.qty) < 1e-6
                                          ? 'bg-teal-700 text-white'
                                          : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                                      }`}
                                    >
                                      {pr.label}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {/* Optional Product Variants Switch */}
                              {it.spec && it.spec.variations.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {it.spec.variations.map((v) => (
                                    <button
                                      key={v.label}
                                      type="button"
                                      onClick={() => applyVariantToItem(it.id, v.label, v.price)}
                                      className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer border ${
                                        it.matchedVariantLabel === v.label
                                          ? 'bg-teal-50 border-teal-400 text-teal-900'
                                          : 'bg-white border-slate-200 text-slate-600 hover:border-teal-300'
                                      }`}
                                    >
                                      {v.label}
                                      {v.price ? ` · ৳${formatNumberBn(v.price)}` : ''}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {/* Editable Price & Private Cost Override Bar */}
                              {editingPriceId === it.id && (
                                <div className="p-2.5 bg-amber-50/70 border border-amber-200 rounded-lg grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <div>
                                    <label className="block text-[10px] font-medium text-amber-900 mb-1">
                                      একক দর বসান (৳/{it.unit === 'kg' ? 'কেজি' : it.unit === 'l' ? 'লিটার' : 'পিস'})
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="any"
                                      value={it.effectiveUnitPrice}
                                      onChange={(e) => {
                                        const rate = Number(e.target.value);
                                        if (Number.isFinite(rate) && rate >= 0) {
                                          setItemTotalOverride(it.id, Math.round(rate * it.quantity));
                                        }
                                      }}
                                      className="w-full h-8 px-2.5 text-xs font-semibold tabular-nums bg-white border border-amber-300 rounded-md"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-medium text-amber-900 mb-1 flex items-center justify-between gap-1">
                                      <span>মোট দাম (৳)</span>
                                      {it.isOverridden && it.productId && (
                                        <button
                                          type="button"
                                          onClick={() => setItemTotalOverride(it.id, null)}
                                          className="text-teal-700 hover:underline cursor-pointer"
                                        >
                                          রিসেট
                                        </button>
                                      )}
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      value={it.lineTotal}
                                      onChange={(e) => {
                                        const tot = Number(e.target.value);
                                        if (Number.isFinite(tot) && tot >= 0) {
                                          setItemTotalOverride(it.id, tot);
                                        }
                                      }}
                                      className="w-full h-8 px-2.5 text-xs font-semibold tabular-nums bg-white border border-amber-300 rounded-md"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-medium text-slate-700 mb-1 flex items-center justify-between gap-1">
                                      <span className="inline-flex items-center gap-0.5">
                                        <Lock className="h-2.5 w-2.5" />
                                        কেনা খরচ/একক (গোপন)
                                      </span>
                                      {it.hasManualCost && (
                                        <button
                                          type="button"
                                          onClick={() => setItemManualUnitCost(it.id, null)}
                                          className="text-teal-700 hover:underline cursor-pointer"
                                        >
                                          অটো
                                        </button>
                                      )}
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="any"
                                      value={it.resolvedUnitCost > 0 ? it.resolvedUnitCost : ''}
                                      placeholder="কেনা ৳"
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        if (raw.trim() === '') {
                                          setItemManualUnitCost(it.id, null);
                                          return;
                                        }
                                        const v = Number(raw);
                                        if (Number.isFinite(v) && v >= 0) {
                                          setItemManualUnitCost(it.id, v > 0 ? v : null);
                                        }
                                      }}
                                      className="w-full h-8 px-2.5 text-xs font-semibold tabular-nums bg-white border border-slate-300 rounded-md"
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Delivery & Discount Controls */}
                      <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                              <Truck className="h-3.5 w-3.5 text-teal-700" />
                              ডেলিভারি চার্জ
                            </span>
                            {deliveryReasonText && (
                              <span className="text-[10px] font-medium text-teal-700">
                                {deliveryReasonText}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                            {(
                              [
                                {
                                  key: 'inside',
                                  label: `ঢাকা ৳${formatNumberBn(deliveryPair.inside.charge)}`,
                                },
                                {
                                  key: 'outside',
                                  label: `বাইরে ৳${formatNumberBn(deliveryPair.outside.charge)}`,
                                },
                                { key: 'free', label: 'ফ্রি (৳0)' },
                                { key: 'custom', label: 'কাস্টম' },
                              ] as Array<{ key: CalcDeliveryMode; label: string }>
                            ).map((opt) => (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => setDeliveryMode(opt.key)}
                                className={`h-8 px-2 rounded-lg text-[11px] font-semibold tabular-nums cursor-pointer border transition-colors ${
                                  deliveryMode === opt.key
                                    ? 'bg-slate-900 border-slate-900 text-white'
                                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                          {deliveryMode === 'custom' && (
                            <input
                              type="number"
                              min="0"
                              value={customDelivery}
                              onChange={(e) => setCustomDelivery(e.target.value)}
                              placeholder="কাস্টম ডেলিভারি চার্জ (৳)"
                              className="w-full h-9 px-3 text-xs font-semibold tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                            />
                          )}
                          {showProfitBar && retailProfit.courierSubsidy > 0 && (
                            <p className="text-[11px] font-medium text-amber-800 inline-flex flex-wrap items-center gap-1 tabular-nums">
                              <Lock className="h-3 w-3 shrink-0" />
                              আসল কুরিয়ার বিল ৳{formatNumberBn(retailProfit.actualCourierCost)} (
                              {retailProfit.courierFormulaText}) —{' '}
                              <strong className="font-semibold">
                                ৳{formatNumberBn(retailProfit.courierSubsidy)}
                              </strong>{' '}
                              আপনার লাভ থেকে কাটা হচ্ছে
                            </p>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              বিশেষ ছাড় / ডিসকাউন্ট (ঐচ্ছিক)
                            </label>
                            <div className="flex gap-1.5">
                              <select
                                value={discountType}
                                onChange={(e) =>
                                  setDiscountType(e.target.value as 'flat' | 'percent')
                                }
                                className="h-8.5 px-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                              >
                                <option value="flat">৳</option>
                                <option value="percent">%</option>
                              </select>
                              <input
                                type="number"
                                min="0"
                                value={discountValue}
                                onChange={(e) => setDiscountValue(e.target.value)}
                                placeholder={discountType === 'percent' ? 'যেমন: 5' : 'যেমন: 50'}
                                className="flex-1 h-8.5 px-2.5 text-xs tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              বাড়তি নোট (ঐচ্ছিক)
                            </label>
                            <input
                              type="text"
                              value={customerNote}
                              onChange={(e) => setCustomerNote(e.target.value)}
                              placeholder="যেমন: ঢাকার ভেতরে ২৪ ঘণ্টায় ডেলিভারি"
                              className="w-full h-8.5 px-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Formatted Copyable Quote Preview */}
                      <div className="bg-slate-950 text-slate-100 rounded-xl p-3.5 space-y-2.5 border border-teal-500/25">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-teal-300">
                            কাস্টমারকে পাঠানোর লিস্ট প্রিভিউ
                          </span>
                          <div className="flex items-center gap-1 bg-white/10 p-0.5 rounded-lg">
                            <button
                              type="button"
                              onClick={() => setQuoteStyle('short')}
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                quoteStyle === 'short'
                                  ? 'bg-teal-400 text-slate-950'
                                  : 'text-slate-300 hover:text-white'
                              }`}
                            >
                              সংক্ষিপ্ত
                            </button>
                            <button
                              type="button"
                              onClick={() => setQuoteStyle('detailed')}
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                quoteStyle === 'detailed'
                                  ? 'bg-teal-400 text-slate-950'
                                  : 'text-slate-300 hover:text-white'
                              }`}
                            >
                              বিস্তারিত
                            </button>
                          </div>
                        </div>
                        <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-slate-100 select-all">
                          {quoteText}
                        </pre>
                      </div>
                    </>
                  )}
                </div>

                {/* Sticky Summary & Instant Copy Footer */}
                <footer className="shrink-0 bg-white border-t border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      পণ্য ৳{formatNumberBn(subtotal)}
                      {discountAmount > 0 ? ` · ছাড় -৳${formatNumberBn(discountAmount)}` : ''}
                      {computedItems.length > 0
                        ? ` · ডেলিভারি ${deliveryCharge === 0 ? 'ফ্রি' : `৳${formatNumberBn(deliveryCharge)}`}`
                        : ''}
                    </p>
                    <p className="text-lg font-bold text-slate-950 tabular-nums leading-tight">
                      মোট ৳{formatNumberBn(grandTotal)}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={computedItems.length === 0}
                    onClick={() => void handleCopyQuote()}
                    className={`h-11 px-5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shrink-0 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      copied
                        ? 'bg-emerald-600 text-white'
                        : 'bg-gradient-to-r from-teal-700 to-teal-600 hover:from-teal-800 hover:to-teal-700 text-white shadow-sm'
                    }`}
                  >
                    {copied ? (
                      <>
                        <Check className="h-4 w-4" />
                        কপি হয়েছে!
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        লিস্ট কপি করুন
                      </>
                    )}
                  </button>
                </footer>
              </section>
            </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
