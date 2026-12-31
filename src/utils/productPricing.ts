import type { Product } from '../types';
import { digitsToEnglish } from './contact';
import { isProductFreeDelivery, isProductPackageMode } from './delivery';

export type MoqUnit = 'kg' | 'l' | 'pcs';

export interface ProductVariationOption {
  label: string;
  price: number | null;
}

export interface ProductMoqSpec {
  productId: string;
  isMoqManaged: boolean;
  pricingMode: 'unit' | 'package';
  freeDelivery: boolean;
  unit: MoqUnit;
  /** True only for weight-based items (kg / converted g). Liquids (liters) are ALWAYS false. */
  eligibleForMixedWeight: boolean;
  packageQty: number;
  packageLabel: string;
  packagePrice: number;
  moqQty: number;
  moqLabel: string;
  unitPrice: number;
  unitLabelBn: string;
  variations: ProductVariationOption[];
}

export function bnToAsciiDigits(input: string): string {
  return digitsToEnglish(input || '');
}

export function formatNumberBn(n: number): string {
  const rounded = Math.round(n * 1000) / 1000;
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatQtyDisplay(qty: number, unit: MoqUnit): string {
  const rounded = Math.round(qty * 1000) / 1000;
  if (unit === 'kg') {
    if (rounded < 1) {
      return `${Math.round(rounded * 1000)} গ্রাম`;
    }
    return `${rounded} কেজি`;
  }
  if (unit === 'l') {
    if (rounded < 1) {
      return `${Math.round(rounded * 1000)} মিলি`;
    }
    return `${rounded} লিটার`;
  }
  return `${rounded}টি`;
}

export function normalizeBanglaOrthography(text: string): string {
  return bnToAsciiDigits(text || '')
    .toLowerCase()
    .replace(/মুড়ি/g, 'মুড়ি')
    .replace(/চিড়া/g, 'চিড়া')
    .replace(/গাঞ্জিয়া/g, 'গাঞ্জিয়া')
    .replace(/দেশীয়/g, 'দেশীয়')
    .replace(/চিনি\s*কলে/g, 'চিনিকলে')
    .replace(/খাঁটি/g, 'খাটি')
    .replace(/গাওয়া/g, 'গাওয়া')
    .replace(/দেড়/g, 'দেড়')
    .replace(/আড়াই/g, 'আড়াই')
    .replace(/আন্দাজ/g, '');
}

export function parseQtyUnitPhrase(text: string): { qtyBase: number; unit: MoqUnit; label: string } | null {
  const ascii = bnToAsciiDigits(text || '').toLowerCase();
  const m = ascii.match(
    /(\d+(?:\.\d+)?)\s*(কেজি|kg|k\.?g\.?|গ্রাম|gm|g|gram|লিটার|liter|ltr|l|মিলি|ml)/i
  );
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const u = m[2];
  if (/^(কেজি|kg|k\.?g\.?)$/.test(u)) {
    return { qtyBase: num, unit: 'kg', label: formatQtyDisplay(num, 'kg') };
  }
  if (/^(গ্রাম|gm|g|gram)$/.test(u)) {
    const kg = Math.round((num / 1000) * 10000) / 10000;
    return { qtyBase: kg, unit: 'kg', label: formatQtyDisplay(kg, 'kg') };
  }
  if (/^(লিটার|liter|ltr|l)$/.test(u)) {
    return { qtyBase: num, unit: 'l', label: formatQtyDisplay(num, 'l') };
  }
  if (/^(মিলি|ml)$/.test(u)) {
    const ltr = Math.round((num / 1000) * 10000) / 10000;
    return { qtyBase: ltr, unit: 'l', label: formatQtyDisplay(ltr, 'l') };
  }
  return null;
}

export function parseVariantQtyUnit(label: string): { qtyBase: number; unit: MoqUnit } | null {
  const weightOrLiquid = parseQtyUnitPhrase(label);
  if (weightOrLiquid) return { qtyBase: weightOrLiquid.qtyBase, unit: weightOrLiquid.unit };
  const ascii = bnToAsciiDigits(label || '').toLowerCase();
  const countMatch = ascii.match(/(\d+(?:\.\d+)?)\s*(?:পিস|pcs|pc|টা|টি|বোতল|bottle|প্যাকেট|packet|বক্স|box)/i);
  if (countMatch) {
    const qty = Number(countMatch[1]);
    if (Number.isFinite(qty) && qty > 0) return { qtyBase: qty, unit: 'pcs' };
  }
  const dozMatch = ascii.match(/(\d+(?:\.\d+)?)\s*(?:ডজন|dozen)/i);
  if (dozMatch) {
    const qty = Number(dozMatch[1]);
    if (Number.isFinite(qty) && qty > 0) return { qtyBase: qty * 12, unit: 'pcs' };
  }
  return null;
}

export function parseProductMoqSpec(p: Product, defaultMinKg = 0): ProductMoqSpec {
  const meta = `${p.variants || ''} ${p.shortDescription || ''} ${p.name || ''}`;
  const asciiMeta = bnToAsciiDigits(meta);
  const freeDelivery = isProductFreeDelivery(p);
  const explicitUnitModeMatch = asciiMeta.match(
    /(?:^|\|\s*|\s)একক\s*[:\-]\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|gm|g|gram|liter|ltr|l|ml|pcs|bottle|packet)/i
  );
  const pkgMode = isProductPackageMode(p);
  const pricingMode: 'unit' | 'package' = pkgMode ? 'package' : 'unit';

  const pkgMatch = pkgMode ? asciiMeta.match(/প্যাকেজ\s*(?:\/\s*MOQ)?\s*[:\-]\s*([^|।\n]+)/i) : null;
  const moqMatch = asciiMeta.match(/MOQ\s*[:\-]\s*([^|।\n]+)/i);
  const pkgParsed = pkgMatch ? parseQtyUnitPhrase(pkgMatch[1]) : null;
  const moqParsed = moqMatch ? parseQtyUnitPhrase(moqMatch[1]) : null;

  let unitModeUnit: MoqUnit | null = null;
  if (explicitUnitModeMatch) {
    const rawU = explicitUnitModeMatch[1].toLowerCase();
    if (/^(লিটার|মিলি|liter|ltr|l|ml)$/.test(rawU)) unitModeUnit = 'l';
    else if (/^(পিস|বোতল|প্যাকেট|pcs|bottle|packet)$/.test(rawU)) unitModeUnit = 'pcs';
    else unitModeUnit = 'kg';
  }

  const fallbackParsed =
    !pkgParsed && !moqParsed && !unitModeUnit ? parseQtyUnitPhrase(p.variants || p.name || '') : null;

  const isManaged = Boolean(pkgParsed || moqParsed);
  const resolvedPkg = pkgParsed || moqParsed || fallbackParsed;

  const asciiVariantsOnly = bnToAsciiDigits(p.variants || '');
  const varRegex = /(?:ভ্যারিয়েশন|ভেরিয়েন্ট|ভ্যারিয়েন্ট|variants?)\s*[:\-]\s*([^|\n]+)/i;
  const varMatch = asciiVariantsOnly.match(varRegex) || asciiMeta.match(varRegex);
  const variations: ProductVariationOption[] = [];
  if (varMatch) {
    for (const entry of varMatch[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      const m = entry.match(/^(.+?)\s*(?:৳|tk\.?\s*|=\s*৳?)\s*([\d,]+(?:\.\d+)?)\s*(?:টাকা|taka|tk)?$/i);
      if (m) {
        const parsedPrice = Number(m[2].replace(/,/g, ''));
        variations.push({
          label: m[1].replace(/[-–—:\s]+$/, '').trim(),
          price: Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : null,
        });
      } else {
        variations.push({ label: entry, price: null });
      }
    }
  }

  const safeDefaultMinKg =
    Number.isFinite(defaultMinKg) && defaultMinKg > 0 ? Math.round(defaultMinKg * 1000) / 1000 : 0;

  const firstVarUnit =
    variations.map((v) => parseVariantQtyUnit(v.label)?.unit).find((u): u is MoqUnit => Boolean(u)) ||
    null;

  if (pricingMode === 'unit') {
    const unit: MoqUnit =
      unitModeUnit || moqParsed?.unit || fallbackParsed?.unit || firstVarUnit || 'pcs';
    const rawPrice = Math.max(0, Number(p.price) || 0);
    const explicitMoq = moqParsed && moqParsed.qtyBase > 0 ? moqParsed.qtyBase : 0;
    const effectiveMoq = explicitMoq > 0 ? explicitMoq : unit === 'kg' ? safeDefaultMinKg : 0;
    return {
      productId: p.id,
      isMoqManaged: effectiveMoq > 0,
      pricingMode: 'unit',
      freeDelivery,
      unit,
      eligibleForMixedWeight: unit === 'kg',
      packageQty: 1,
      packageLabel: formatQtyDisplay(1, unit),
      packagePrice: rawPrice,
      moqQty: effectiveMoq,
      moqLabel: effectiveMoq > 0 ? formatQtyDisplay(effectiveMoq, unit) : 'নেই',
      unitPrice: rawPrice,
      unitLabelBn: unit === 'kg' ? 'কেজি' : unit === 'l' ? 'লিটার' : 'পিস',
      variations,
    };
  }

  if (!isManaged && !resolvedPkg) {
    return {
      productId: p.id,
      isMoqManaged: false,
      pricingMode: 'unit',
      freeDelivery,
      unit: 'pcs',
      eligibleForMixedWeight: false,
      packageQty: 1,
      packageLabel: '১ পিস',
      packagePrice: Math.max(0, Number(p.price) || 0),
      moqQty: 0,
      moqLabel: 'নেই',
      unitPrice: Math.max(0, Number(p.price) || 0),
      unitLabelBn: 'পিস',
      variations,
    };
  }

  const unit: MoqUnit = resolvedPkg?.unit || 'kg';
  const packageQty = resolvedPkg && resolvedPkg.qtyBase > 0 ? resolvedPkg.qtyBase : 1;
  const packagePrice = Math.max(0, Number(p.price) || 0);
  const moqQty = moqParsed && moqParsed.qtyBase > 0 ? moqParsed.qtyBase : packageQty;

  const explicitUnitMatch = asciiMeta.match(
    /একক\s*(?:মূল্য|দর)\s*[:\-]\s*৳?\s*([\d,]+(?:\.\d+)?)\s*\/\s*(কেজি|kg|লিটার|l|liter)/i
  );
  const exactFormulaPrice = Math.round((packagePrice / packageQty) * 100) / 100;
  const computedUnitPrice =
    explicitUnitMatch &&
    Number(explicitUnitMatch[1].replace(/,/g, '')) > 0 &&
    Math.abs(Number(explicitUnitMatch[1].replace(/,/g, '')) - exactFormulaPrice) <= 2
      ? Number(explicitUnitMatch[1].replace(/,/g, ''))
      : exactFormulaPrice;

  return {
    productId: p.id,
    isMoqManaged: isManaged,
    pricingMode: 'package',
    freeDelivery,
    unit,
    eligibleForMixedWeight: unit === 'kg',
    packageQty,
    packageLabel: formatQtyDisplay(packageQty, unit),
    packagePrice,
    moqQty,
    moqLabel: formatQtyDisplay(moqQty, unit),
    unitPrice: computedUnitPrice,
    unitLabelBn: unit === 'kg' ? 'কেজি' : unit === 'l' ? 'লিটার' : 'পিস',
    variations,
  };
}

/**
 * Resolves exact variant pricing for a product + requested quantity + optional clause text.
 */
export function resolveVariantPriceForCartItem(
  spec: ProductMoqSpec,
  quantity: number,
  clauseText = ''
): { unitPrice: number; lineTotal: number; matchedVariantLabel?: string } {
  const safeQty = Math.max(0.01, Number(quantity) || 1);
  const pricedVars = (spec.variations || []).filter(
    (v) => typeof v.price === 'number' && Number.isFinite(v.price) && v.price > 0
  );

  if (pricedVars.length > 0) {
    // 1. Exact quantity + unit match
    for (const v of pricedVars) {
      const parsed = parseVariantQtyUnit(v.label);
      if (parsed && parsed.unit === spec.unit && Math.abs(parsed.qtyBase - safeQty) < 1e-6) {
        const lineTotal = Math.round(v.price!);
        const unitPrice = Math.round((lineTotal / safeQty) * 100) / 100;
        return { unitPrice, lineTotal, matchedVariantLabel: v.label };
      }
    }

    // 2. Non-numeric text variant match
    const normClause = normalizeBanglaOrthography(clauseText || '').toLowerCase();
    if (normClause) {
      for (const v of pricedVars) {
        const parsed = parseVariantQtyUnit(v.label);
        if (parsed) continue;
        const normLabel = normalizeBanglaOrthography(v.label).toLowerCase();
        if (normLabel.length >= 2 && normClause.includes(normLabel)) {
          const lineTotal = Math.round(v.price! * safeQty);
          return {
            unitPrice: Math.round(v.price! * 100) / 100,
            lineTotal,
            matchedVariantLabel: v.label,
          };
        }
      }
    }

    // 3. Exact integer multiple of a discounted larger pack variant
    let bestMultiple: { unitPrice: number; lineTotal: number; label: string; qtyBase: number } | null = null;
    for (const v of pricedVars) {
      const parsed = parseVariantQtyUnit(v.label);
      if (!parsed || parsed.unit !== spec.unit || parsed.qtyBase <= 0 || parsed.qtyBase >= safeQty) continue;
      const ratio = safeQty / parsed.qtyBase;
      if (Math.abs(ratio - Math.round(ratio)) < 1e-6 && Math.round(ratio) >= 2) {
        const lineTotal = Math.round(v.price! * Math.round(ratio));
        const effUnitPrice = Math.round((lineTotal / safeQty) * 100) / 100;
        if (
          effUnitPrice < spec.unitPrice - 1e-6 &&
          (!bestMultiple || lineTotal < bestMultiple.lineTotal)
        ) {
          bestMultiple = {
            unitPrice: effUnitPrice,
            lineTotal,
            label: `${Math.round(ratio)} × ${v.label}`,
            qtyBase: parsed.qtyBase,
          };
        }
      }
    }
    if (bestMultiple) {
      return {
        unitPrice: bestMultiple.unitPrice,
        lineTotal: bestMultiple.lineTotal,
        matchedVariantLabel: bestMultiple.label,
      };
    }
  }

  return {
    unitPrice: spec.unitPrice,
    lineTotal: Math.round(safeQty * spec.unitPrice),
  };
}
