import type { Product, StoreSettings } from '../types';
import { digitsToEnglish } from './contact';

export interface DeliveryTierRule {
  id: string;
  minKg: number;
  maxKg: number | null;
  insideDhaka: number;
  outsideDhaka: number;
}

export interface DeliveryPolicyConfig {
  tiers: DeliveryTierRule[];
  freeMinWeightKg: number | null;
  freeMinAmount: number | null;
}

export interface DeliveryChargeResult {
  charge: number;
  isFree: boolean;
  reason:
    | 'empty'
    | 'free_product'
    | 'free_min_amount'
    | 'free_min_weight'
    | 'weight_tier'
    | 'default';
  reasonLabel: string;
  matchedTier: DeliveryTierRule | null;
  eligibleWeightKg: number;
}

export interface DeliveryChargePairResult {
  inside: DeliveryChargeResult;
  outside: DeliveryChargeResult;
  eligibleWeightKg: number;
  subtotal: number;
  isFree: boolean;
  reasonLabel: string;
}

export const DELIVERY_BLOCK_START = '[ওজনভিত্তিক ডেলিভারি নিয়ম]';
export const DELIVERY_BLOCK_END = '[/ওজনভিত্তিক ডেলিভারি নিয়ম]';

export function isProductFreeDelivery(p?: Pick<Product, 'variants' | 'shortDescription'> | null): boolean {
  if (!p) return false;
  const hay = `${p.variants || ''} ${p.shortDescription || ''}`.toLowerCase();
  if (/(ডেলিভারি\s*চার্জ\s*(প্রযোজ্য|লাগবে)|ফ্রি\s*ডেলিভারি\s*(নয়|না|বন্ধ))/i.test(hay)) {
    return false;
  }
  return /(ফ্রি\s*ডেলিভারি|ডেলিভারি\s*ফ্রি|free\s*delivery)/i.test(hay);
}

export function isProductPackageMode(p?: Pick<Product, 'variants' | 'shortDescription'> | null): boolean {
  if (!p) return false;
  const hay = digitsToEnglish(`${p.variants || ''} ${p.shortDescription || ''}`);
  if (/(?:^|\|\s*|\s)একক\s*[:\-]\s*(?:কেজি|গ্রাম|লিটার|পিস|kg|g|l|pcs)/i.test(hay)) {
    return false;
  }
  return /প্যাকেজ\s*(?:\/\s*MOQ)?\s*[:\-]\s*[\d.]+/i.test(hay);
}

export function parseDeliveryPolicy(knowledgeParagraph?: string): DeliveryPolicyConfig {
  const empty: DeliveryPolicyConfig = { tiers: [], freeMinWeightKg: null, freeMinAmount: null };
  if (!knowledgeParagraph) return empty;

  const startIdx = knowledgeParagraph.indexOf(DELIVERY_BLOCK_START);
  const endIdx = knowledgeParagraph.indexOf(DELIVERY_BLOCK_END);
  const section =
    startIdx >= 0 && endIdx > startIdx
      ? knowledgeParagraph.slice(startIdx + DELIVERY_BLOCK_START.length, endIdx)
      : '';

  if (!section.trim()) return empty;

  const tiers: DeliveryTierRule[] = [];
  let freeMinWeightKg: number | null = null;
  let freeMinAmount: number | null = null;

  const lines = section
    .split('\n')
    .map((l) => digitsToEnglish(l).replace(/^[•\-*]\s*/, '').trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const freeWeightMatch = line.match(/ফ্রি\s*ডেলিভারি\s*\(\s*সর্বনিম্ন\s*ওজন\s*\)\s*[:\-]\s*([\d.]+)/i);
    if (freeWeightMatch) {
      const val = Number(freeWeightMatch[1]);
      if (Number.isFinite(val) && val > 0) freeMinWeightKg = Math.round(val * 1000) / 1000;
      continue;
    }

    const freeAmountMatch = line.match(/ফ্রি\s*ডেলিভারি\s*\(\s*সর্বনিম্ন\s*বিল\s*\)\s*[:\-]\s*৳?\s*([\d,]+(?:\.\d+)?)/i);
    if (freeAmountMatch) {
      const val = Number(freeAmountMatch[1].replace(/,/g, ''));
      if (Number.isFinite(val) && val > 0) freeMinAmount = Math.round(val);
      continue;
    }

    // Tier line: "0-2 কেজি: ঢাকা ৳70, বাইরে ৳130" or "10+ কেজি: ঢাকা ৳0, বাইরে ৳0"
    const tierMatch = line.match(
      /^([\d.]+)\s*(?:(?:-|–|—|থেকে)\s*([\d.]+)|\+|এর\s*বেশি)?\s*(?:কেজি|kg)\s*[:\-]\s*(?:ঢাকা|ঢাকার\s*ভেতরে)\s*৳?\s*([\d,]+)\s*[,|]\s*(?:বাইরে|ঢাকার\s*বাইরে)\s*৳?\s*([\d,]+)/i
    );
    if (tierMatch) {
      const minKg = Math.max(0, Number(tierMatch[1]) || 0);
      const maxKg = tierMatch[2] !== undefined ? Number(tierMatch[2]) : null;
      const insideDhaka = Math.max(0, Math.round(Number(tierMatch[3].replace(/,/g, '')) || 0));
      const outsideDhaka = Math.max(0, Math.round(Number(tierMatch[4].replace(/,/g, '')) || 0));
      tiers.push({
        id: `tier-${i + 1}`,
        minKg: Math.round(minKg * 1000) / 1000,
        maxKg: maxKg !== null && Number.isFinite(maxKg) ? Math.round(maxKg * 1000) / 1000 : null,
        insideDhaka,
        outsideDhaka,
      });
    }
  }

  tiers.sort((a, b) => a.minKg - b.minKg);
  return { tiers, freeMinWeightKg, freeMinAmount };
}

export function formatDeliveryPolicyBlock(policy: DeliveryPolicyConfig): string {
  const lines: string[] = [];
  const cleanTiers = policy.tiers
    .filter((t) => Number.isFinite(t.minKg) && t.minKg >= 0)
    .sort((a, b) => a.minKg - b.minKg);

  for (const t of cleanTiers) {
    const range = t.maxKg === null ? `${t.minKg}+ কেজি` : `${t.minKg}-${t.maxKg} কেজি`;
    lines.push(`• ${range}: ঢাকা ৳${Math.max(0, Math.round(t.insideDhaka))}, বাইরে ৳${Math.max(0, Math.round(t.outsideDhaka))}`);
  }
  if (policy.freeMinWeightKg !== null && policy.freeMinWeightKg > 0) {
    lines.push(`• ফ্রি ডেলিভারি (সর্বনিম্ন ওজন): ${policy.freeMinWeightKg} কেজি`);
  }
  if (policy.freeMinAmount !== null && policy.freeMinAmount > 0) {
    lines.push(`• ফ্রি ডেলিভারি (সর্বনিম্ন বিল): ৳${Math.round(policy.freeMinAmount)}`);
  }

  if (lines.length === 0) return '';
  return `${DELIVERY_BLOCK_START}\n${lines.join('\n')}\n${DELIVERY_BLOCK_END}`;
}

export function upsertDeliveryPolicyInParagraph(
  paragraph: string,
  policy: DeliveryPolicyConfig
): string {
  const raw = (paragraph || '').trim();
  const blockRegex = /\[ওজনভিত্তিক ডেলিভারি নিয়ম\][\s\S]*?\[\/ওজনভিত্তিক ডেলিভারি নিয়ম\]/g;
  const stripped = raw.replace(blockRegex, '').replace(/\n{3,}/g, '\n\n').trim();
  const nextBlock = formatDeliveryPolicyBlock(policy);
  if (!nextBlock) return stripped;
  return stripped ? `${stripped}\n\n${nextBlock}` : nextBlock;
}

export interface DeliveryLineItemInput {
  productId?: string | null;
  productName?: string;
  quantity: number;
  unitPrice: number;
  unit?: 'kg' | 'l' | 'pcs';
  freeDelivery?: boolean;
}

function resolveItemProduct(
  it: DeliveryLineItemInput,
  products: Product[]
): Product | undefined {
  if (it.productId) {
    const byId = products.find((p) => p.id === it.productId);
    if (byId) return byId;
  }
  const name = (it.productName || '').trim().toLowerCase();
  if (name) {
    return products.find((p) => p.name.trim().toLowerCase() === name);
  }
  return undefined;
}

function inferUnitFromProductOrName(
  it: DeliveryLineItemInput,
  product?: Product
): 'kg' | 'l' | 'pcs' {
  if (it.unit) return it.unit;
  const text = digitsToEnglish(`${product?.variants || ''} ${product?.name || ''} ${it.productName || ''}`).toLowerCase();
  if (/(লিটার|liter|ltr|মিলি|ml|লিটারভিত্তিক)/i.test(text)) return 'l';
  if (/(কেজি|kg|গ্রাম|gm|gram)/i.test(text)) return 'kg';
  return 'pcs';
}

export function computeDeliveryCharge(params: {
  items: DeliveryLineItemInput[];
  products: Product[];
  deliveryArea: 'inside_dhaka' | 'outside_dhaka' | 'unknown';
  settings: Pick<StoreSettings, 'deliveryInsideDhaka' | 'deliveryOutsideDhaka' | 'knowledgeParagraph'>;
}): DeliveryChargeResult {
  const { items, products, deliveryArea, settings } = params;
  const subtotal = items.reduce(
    (sum, it) => sum + Math.max(0, Number(it.unitPrice) || 0) * Math.max(0, Number(it.quantity) || 0),
    0
  );

  if (items.length === 0 || subtotal <= 0) {
    return {
      charge: 0,
      isFree: true,
      reason: 'empty',
      reasonLabel: '',
      matchedTier: null,
      eligibleWeightKg: 0,
    };
  }

  let hasFreeProduct = false;
  let eligibleWeightKg = 0;

  for (const it of items) {
    const matched = resolveItemProduct(it, products);
    if (it.freeDelivery || isProductFreeDelivery(matched)) {
      hasFreeProduct = true;
    }
    const unit = inferUnitFromProductOrName(it, matched);
    if (unit === 'kg') {
      eligibleWeightKg += Math.max(0, Number(it.quantity) || 0);
    }
  }
  eligibleWeightKg = Math.round(eligibleWeightKg * 1000) / 1000;

  if (hasFreeProduct) {
    return {
      charge: 0,
      isFree: true,
      reason: 'free_product',
      reasonLabel: 'ফ্রি ডেলিভারি (ফ্রি ডেলিভারি পণ্য)',
      matchedTier: null,
      eligibleWeightKg,
    };
  }

  const policy = parseDeliveryPolicy(settings.knowledgeParagraph);

  if (policy.freeMinAmount !== null && subtotal >= policy.freeMinAmount) {
    return {
      charge: 0,
      isFree: true,
      reason: 'free_min_amount',
      reasonLabel: `ফ্রি ডেলিভারি (৳${policy.freeMinAmount}+ অর্ডার)`,
      matchedTier: null,
      eligibleWeightKg,
    };
  }

  if (policy.freeMinWeightKg !== null && eligibleWeightKg + 1e-9 >= policy.freeMinWeightKg) {
    return {
      charge: 0,
      isFree: true,
      reason: 'free_min_weight',
      reasonLabel: `ফ্রি ডেলিভারি (${policy.freeMinWeightKg}+ কেজি অর্ডার)`,
      matchedTier: null,
      eligibleWeightKg,
    };
  }

  const isInside = deliveryArea === 'inside_dhaka';
  if (policy.tiers.length > 0 && eligibleWeightKg > 0) {
    const tier = policy.tiers.find(
      (t) =>
        eligibleWeightKg + 1e-9 >= t.minKg &&
        (t.maxKg === null || eligibleWeightKg <= t.maxKg + 1e-9)
    );
    if (tier) {
      const charge = Math.max(0, Math.round(isInside ? tier.insideDhaka : tier.outsideDhaka));
      const rangeText = tier.maxKg === null ? `${tier.minKg}+ কেজি` : `${tier.minKg}–${tier.maxKg} কেজি`;
      return {
        charge,
        isFree: charge === 0,
        reason: 'weight_tier',
        reasonLabel:
          charge === 0 ? `ফ্রি ডেলিভারি (${rangeText})` : `ওজনভিত্তিক চার্জ (${rangeText})`,
        matchedTier: tier,
        eligibleWeightKg,
      };
    }
  }

  const defaultCharge = Math.max(
    0,
    Math.round(isInside ? settings.deliveryInsideDhaka : settings.deliveryOutsideDhaka)
  );
  return {
    charge: defaultCharge,
    isFree: defaultCharge === 0,
    reason: 'default',
    reasonLabel: defaultCharge === 0 ? 'ফ্রি ডেলিভারি' : 'ডিফল্ট ডেলিভারি চার্জ',
    matchedTier: null,
    eligibleWeightKg,
  };
}

export function computeDeliveryChargePair(params: {
  items: DeliveryLineItemInput[];
  products: Product[];
  settings: Pick<StoreSettings, 'deliveryInsideDhaka' | 'deliveryOutsideDhaka' | 'knowledgeParagraph'>;
}): DeliveryChargePairResult {
  const inside = computeDeliveryCharge({ ...params, deliveryArea: 'inside_dhaka' });
  const outside = computeDeliveryCharge({ ...params, deliveryArea: 'outside_dhaka' });
  const subtotal = Math.round(
    params.items.reduce(
      (sum, it) => sum + Math.max(0, Number(it.unitPrice) || 0) * Math.max(0, Number(it.quantity) || 0),
      0
    )
  );
  return {
    inside,
    outside,
    eligibleWeightKg: inside.eligibleWeightKg,
    subtotal,
    isFree: inside.isFree && outside.isFree,
    reasonLabel: inside.reasonLabel || outside.reasonLabel,
  };
}

export function formatDeliveryPolicySummaryBn(
  settings: Pick<StoreSettings, 'deliveryInsideDhaka' | 'deliveryOutsideDhaka' | 'knowledgeParagraph'>
): string {
  const policy = parseDeliveryPolicy(settings.knowledgeParagraph);
  const lines: string[] = [
    `• ডিফল্ট: ঢাকার ভেতরে ৳${settings.deliveryInsideDhaka}, ঢাকার বাইরে ৳${settings.deliveryOutsideDhaka}`,
  ];
  for (const t of policy.tiers) {
    const range = t.maxKg === null ? `${t.minKg}+ কেজি` : `${t.minKg}–${t.maxKg} কেজি`;
    lines.push(
      `• ${range}: ঢাকার ভেতরে ${t.insideDhaka === 0 ? 'ফ্রি' : `৳${t.insideDhaka}`}, বাইরে ${t.outsideDhaka === 0 ? 'ফ্রি' : `৳${t.outsideDhaka}`}`
    );
  }
  if (policy.freeMinWeightKg !== null) {
    lines.push(`• ${policy.freeMinWeightKg} কেজি বা তার বেশি অর্ডারে ডেলিভারি ফ্রি`);
  }
  if (policy.freeMinAmount !== null) {
    lines.push(`• ৳${policy.freeMinAmount} বা তার বেশি অর্ডারে ডেলিভারি ফ্রি`);
  }
  return lines.join('\n');
}
