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
export const DELIVERY_PARA_START = '[ডেলিভারি পলিসি প্যারাগ্রাফ]';
export const DELIVERY_PARA_END = '[/ডেলিভারি পলিসি প্যারাগ্রাফ]';
export const DELIVERY_REPLY_START = '[ডেলিভারি চার্জ রিপ্লাই]';
export const DELIVERY_REPLY_END = '[/ডেলিভারি চার্জ রিপ্লাই]';
export const FREE_DELIVERY_REPLY_START = '[ফ্রি ডেলিভারি রিপ্লাই]';
export const FREE_DELIVERY_REPLY_END = '[/ফ্রি ডেলিভারি রিপ্লাই]';

export interface DeliveryReplyTemplates {
  standardReply: string;
  freeProductReply: string;
}

export interface ParsedFreeformDeliveryPolicy {
  insideDhaka: number | null;
  outsideDhaka: number | null;
  deliveryTime: string | null;
  tiers: DeliveryTierRule[];
  freeMinWeightKg: number | null;
  freeMinAmount: number | null;
}

/** Extracts the raw merchant-written delivery policy paragraph (if saved). */
export function extractDeliveryPolicyParagraph(knowledgeParagraph?: string): string {
  if (!knowledgeParagraph) return '';
  const startIdx = knowledgeParagraph.indexOf(DELIVERY_PARA_START);
  const endIdx = knowledgeParagraph.indexOf(DELIVERY_PARA_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    return knowledgeParagraph.slice(startIdx + DELIVERY_PARA_START.length, endIdx).trim();
  }
  return '';
}

/** Stores or removes the free-form delivery policy paragraph inside knowledgeParagraph (keeps Firestore schema unchanged). */
export function upsertDeliveryPolicyParagraph(
  knowledgeParagraph: string,
  deliveryParagraph: string
): string {
  const raw = (knowledgeParagraph || '').trim();
  const blockRegex = /\[ডেলিভারি পলিসি প্যারাগ্রাফ\][\s\S]*?\[\/ডেলিভারি পলিসি প্যারাগ্রাফ\]/g;
  const stripped = raw.replace(blockRegex, '').replace(/\n{3,}/g, '\n\n').trim();
  const clean = (deliveryParagraph || '').trim();
  if (!clean) return stripped;
  const wrapped = `${DELIVERY_PARA_START}\n${clean}\n${DELIVERY_PARA_END}`;
  return stripped ? `${stripped}\n\n${wrapped}` : wrapped;
}

function extractMarkerBlock(text: string | undefined, start: string, end: string): string {
  if (!text) return '';
  const startIdx = text.indexOf(start);
  const endIdx = text.indexOf(end);
  if (startIdx >= 0 && endIdx > startIdx) {
    return text.slice(startIdx + start.length, endIdx).trim();
  }
  return '';
}

function upsertMarkerBlock(
  text: string,
  start: string,
  end: string,
  value: string
): string {
  const raw = (text || '').trim();
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blockRegex = new RegExp(`${esc(start)}[\\s\\S]*?${esc(end)}`, 'g');
  const stripped = raw.replace(blockRegex, '').replace(/\n{3,}/g, '\n\n').trim();
  const clean = (value || '').trim();
  if (!clean) return stripped;
  const wrapped = `${start}\n${clean}\n${end}`;
  return stripped ? `${stripped}\n\n${wrapped}` : wrapped;
}

export function extractDeliveryReplyTemplates(knowledgeParagraph?: string): DeliveryReplyTemplates {
  return {
    standardReply: extractMarkerBlock(knowledgeParagraph, DELIVERY_REPLY_START, DELIVERY_REPLY_END),
    freeProductReply: extractMarkerBlock(
      knowledgeParagraph,
      FREE_DELIVERY_REPLY_START,
      FREE_DELIVERY_REPLY_END
    ),
  };
}

export function upsertDeliveryReplyTemplates(
  knowledgeParagraph: string,
  templates: Partial<DeliveryReplyTemplates>
): string {
  let next = knowledgeParagraph || '';
  if (templates.standardReply !== undefined) {
    next = upsertMarkerBlock(
      next,
      DELIVERY_REPLY_START,
      DELIVERY_REPLY_END,
      templates.standardReply.slice(0, 700)
    );
  }
  if (templates.freeProductReply !== undefined) {
    next = upsertMarkerBlock(
      next,
      FREE_DELIVERY_REPLY_START,
      FREE_DELIVERY_REPLY_END,
      templates.freeProductReply.slice(0, 700)
    );
  }
  return next;
}

export function renderDeliveryReplyTemplate(
  template: string,
  ctx: {
    productName?: string | null;
    insideCharge: number;
    outsideCharge: number;
    deliveryTime: string;
    isFree?: boolean;
  }
): string {
  const pName = (ctx.productName || '').trim();
  const insideStr = ctx.isFree ? 'ফ্রি' : `৳${Math.round(ctx.insideCharge)}`;
  const outsideStr = ctx.isFree ? 'ফ্রি' : `৳${Math.round(ctx.outsideCharge)}`;
  const timeStr = (ctx.deliveryTime || '').trim() || '২–৩ কার্যদিবস';
  const statusStr = ctx.isFree ? 'ফ্রি ডেলিভারি' : 'ডেলিভারি চার্জ প্রযোজ্য';

  let out = (template || '').trim();
  if (!pName) {
    // Gracefully remove "{product}-এ" / "{product} এর" / "{product}:" style fragments when no product is in context
    out = out
      .replace(/\{product\}\s*(?:-?এ|-?এর|এর|তে|সম্বন্ধে|:|-)?\s*/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  } else {
    out = out.replace(/\{product\}/gi, pName);
  }

  return out
    .replace(/\{inside\}/gi, insideStr)
    .replace(/\{outside\}/gi, outsideStr)
    .replace(/\{time\}/gi, timeStr)
    .replace(/\{status\}/gi, statusStr)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function parseMoneyValue(raw: string): number | null {
  const clean = digitsToEnglish(raw || '').replace(/,/g, '').trim();
  if (/^(ফ্রি|বিনামূল্যে|free|০|0)$/i.test(clean)) return 0;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/**
 * Deterministically parses a free-form Bengali/English delivery policy paragraph
 * into structured inside/outside Dhaka charges, weight tiers, free-delivery thresholds, and delivery time.
 */
export function parseFreeformDeliveryPolicy(text: string): ParsedFreeformDeliveryPolicy {
  const result: ParsedFreeformDeliveryPolicy = {
    insideDhaka: null,
    outsideDhaka: null,
    deliveryTime: null,
    tiers: [],
    freeMinWeightKg: null,
    freeMinAmount: null,
  };
  const raw = (text || '').trim();
  if (!raw) return result;

  // Split by newlines, Bangla danda (।), or semicolons while keeping original text for deliveryTime
  const rawClauses = raw
    .split(/[\n।;]+/)
    .map((s) => s.replace(/^[•\-*]\s*/, '').trim())
    .filter(Boolean);

  for (let i = 0; i < rawClauses.length; i++) {
    const origClause = rawClauses[i];
    const clause = digitsToEnglish(origClause);
    const low = clause.toLowerCase();

    // 1. Free delivery by minimum order amount (e.g., "৩০০০ টাকা বা তার বেশি অর্ডারে ডেলিভারি সম্পূর্ণ ফ্রি")
    const freeAmtMatch = clause.match(
      /(?:৳|tk\.?\s*)?([\d,]+)\s*(?:টাকা|taka|tk|৳)(?:\s*(?:বা\s*তার\s*বেশি|এর\s*বেশি|বা\s*বেশি|উপরে|\+|or\s*more|above))?[^।\n]{0,35}(?:ফ্রি\s*ডেলিভারি|ডেলিভারি(?:\s*চার্জ)?\s*(?:সম্পূর্ণ\s*|একদম\s*|পুরোপুরি\s*)?ফ্রি|free\s*delivery)/i
    );
    let matchedFreeThreshold = false;
    if (freeAmtMatch) {
      const amt = Number(freeAmtMatch[1].replace(/,/g, ''));
      if (Number.isFinite(amt) && amt >= 100 && (result.freeMinAmount === null || amt < result.freeMinAmount)) {
        result.freeMinAmount = Math.round(amt);
        matchedFreeThreshold = true;
      }
    }

    // 2. Free delivery by minimum weight (e.g., "১৫ কেজি বা তার বেশি অর্ডারে ডেলিভারি সম্পূর্ণ ফ্রি")
    const freeWtMatch = clause.match(
      /([\d.]+)\s*(?:কেজি|kg)(?:\s*(?:বা\s*তার\s*বেশি|এর\s*বেশি|বা\s*বেশি|উপরে|\+|or\s*more|above))?[^।\n]{0,55}(?:ফ্রি\s*ডেলিভারি|ডেলিভারি(?:\s*চার্জ)?\s*(?:সম্পূর্ণ\s*|একদম\s*|পুরোপুরি\s*)?(?:ফ্রি|০|0|নেই)|free\s*delivery)/i
    );
    if (freeWtMatch && !/(ঢাকা|বাইরে|inside|outside)/i.test(clause)) {
      const kg = Number(freeWtMatch[1]);
      if (Number.isFinite(kg) && kg > 0 && kg <= 200) {
        result.freeMinWeightKg = Math.round(kg * 1000) / 1000;
        matchedFreeThreshold = true;
      }
    }
    if (matchedFreeThreshold) continue;

    // 3. Weight-range tier (e.g. "০-২ কেজি: ঢাকা ৭০, বাইরে ১৩০", "2 থেকে 5 কেজি হলে ঢাকার ভেতরে ১০০ ও বাইরে ১৬০ টাকা", "5 কেজির বেশি হলে ঢাকায় ১৪০, বাইরে ২০০")
    const rangeMatch = clause.match(
      /([\d.]+)\s*(?:কেজি|kg)?\s*(?:-|–|—|থেকে|to)\s*([\d.]+)\s*(?:কেজি|kg)/i
    );
    const upToMatch = !rangeMatch
      ? clause.match(/([\d.]+)\s*(?:কেজি|kg)\s*(?:পর্যন্ত|up\s*to|নিচে|কম)/i)
      : null;
    const plusMatch =
      !rangeMatch && !upToMatch
        ? clause.match(/([\d.]+)\s*(?:কেজি|kg)র?\s*(?:\+|এর\s*বেশি|বা\s*তার\s*বেশি|বেশি|উপরে|above|plus)/i) ||
          clause.match(/([\d.]+)\s*\+\s*(?:কেজি|kg)/i)
        : null;

    const insideInClause = clause.match(
      /(?:ঢাকার\s*ভেতরে|ঢাকা\s*সিটি(?:র\s*ভেতরে)?|ঢাকা\s*মেট্রো|ঢাকায়|ঢাকায়|ঢাকা|inside\s*dhaka|dhaka)\s*[:\-]?\s*(?:ডেলিভারি\s*(?:চার্জ|ফি|খরচ)\s*)?(?:হলে\s*)?(?:৳|tk\.?\s*)?(ফ্রি|বিনামূল্যে|free|[\d,]+)(?!\s*(?:-|–|—)?\s*(?:[\d.]+\s*)?(?:ঘণ্টা|ঘন্টা|দিন|কার্যদিবস|hours?|days?|কেজি|kg|গ্রাম|gm))\s*(?:টাকা|taka|tk|৳)?/i
    );
    const outsideInClause = clause.match(
      /(?:ঢাকার\s*বাইরে|বাইরে|outside\s*dhaka|outside)\s*[:\-]?\s*(?:ডেলিভারি\s*(?:চার্জ|ফি|খরচ)\s*)?(?:হলে\s*)?(?:৳|tk\.?\s*)?(ফ্রি|বিনামূল্যে|free|[\d,]+)(?!\s*(?:-|–|—)?\s*(?:[\d.]+\s*)?(?:ঘণ্টা|ঘন্টা|দিন|কার্যদিবস|hours?|days?|কেজি|kg|গ্রাম|gm))\s*(?:টাকা|taka|tk|৳)?/i
    );

    if ((rangeMatch || upToMatch || plusMatch) && (insideInClause || outsideInClause)) {
      const minKg = rangeMatch
        ? Math.max(0, Number(rangeMatch[1]) || 0)
        : upToMatch
          ? 0
          : Math.max(0, Number(plusMatch![1]) || 0);
      const maxKg = rangeMatch
        ? Number(rangeMatch[2])
        : upToMatch
          ? Number(upToMatch[1])
          : null;
      const inVal = insideInClause ? parseMoneyValue(insideInClause[1]) : null;
      const outVal = outsideInClause ? parseMoneyValue(outsideInClause[1]) : null;
      if (inVal !== null || outVal !== null) {
        result.tiers.push({
          id: `para-tier-${i + 1}`,
          minKg: Math.round(minKg * 1000) / 1000,
          maxKg: maxKg !== null && Number.isFinite(maxKg) ? Math.round(maxKg * 1000) / 1000 : null,
          insideDhaka: inVal ?? outVal ?? 0,
          outsideDhaka: outVal ?? inVal ?? 0,
        });
        continue;
      }
    }

    // 4. General default Dhaka inside / outside charges (when not a weight tier and not a pure delivery-time clause!)
    const isTimeOnlyClause =
      /(ঘণ্টা|ঘন্টা|দিন|days?|hours?|কার্যদিবস|পৌঁছে|পৌছাবে|পাবেন)/i.test(low) &&
      !/(৳|টাকা|taka|tk|ফ্রি|free)/i.test(clause);

    if (!rangeMatch && !upToMatch && !plusMatch && !isTimeOnlyClause) {
      if (insideInClause && result.insideDhaka === null) {
        const val = parseMoneyValue(insideInClause[1]);
        if (val !== null) result.insideDhaka = val;
      }
      if (outsideInClause && result.outsideDhaka === null) {
        const val = parseMoneyValue(outsideInClause[1]);
        if (val !== null) result.outsideDhaka = val;
      }
    }

    // 5. Delivery time extraction
    if (
      result.deliveryTime === null &&
      /(ঘণ্টা|ঘন্টা|দিন|days?|hours?|কার্যদিবস|পৌঁছে|পৌছাবে|পাবেন)/i.test(low) &&
      !/(ফ্রি\s*ডেলিভারি|৳|টাকা)/i.test(clause)
    ) {
      result.deliveryTime = origClause.replace(/^সময়\s*[:\-]\s*/i, '').trim().slice(0, 140);
    }
  }

  result.tiers.sort((a, b) => a.minKg - b.minKg);
  return result;
}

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
  if (/(?:^|\|\s*|\s)একক\s*[:\-]\s*(?:কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|g|l|ml|pcs|bottle|packet)/i.test(hay)) {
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

  const tiers: DeliveryTierRule[] = [];
  let freeMinWeightKg: number | null = null;
  let freeMinAmount: number | null = null;

  const lines = section.trim()
    ? section
        .split('\n')
        .map((l) => digitsToEnglish(l).replace(/^[•\-*]\s*/, '').trim())
        .filter(Boolean)
    : [];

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

  // If no explicit tier/threshold in structured block, fall back seamlessly to the free-form delivery paragraph!
  const freePara = extractDeliveryPolicyParagraph(knowledgeParagraph);
  if (freePara) {
    const parsedFree = parseFreeformDeliveryPolicy(freePara);
    return {
      tiers: tiers.length > 0 ? tiers : parsedFree.tiers,
      freeMinWeightKg: freeMinWeightKg ?? parsedFree.freeMinWeightKg,
      freeMinAmount: freeMinAmount ?? parsedFree.freeMinAmount,
    };
  }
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
  const text = digitsToEnglish(
    `${product?.variants || ''} ${product?.shortDescription || ''} ${product?.name || ''} ${it.productName || ''}`
  ).toLowerCase();
  const explicitUnit = text.match(
    /(?:^|\|\s*|\s)একক\s*[:\-]\s*(কেজি|গ্রাম|লিটার|মিলি|পিস|বোতল|প্যাকেট|kg|gm|g|gram|liter|ltr|l|ml|pcs|bottle|packet)/i
  );
  if (explicitUnit) {
    const u = explicitUnit[1];
    if (/^(লিটার|মিলি|liter|ltr|l|ml)$/.test(u)) return 'l';
    if (/^(পিস|বোতল|প্যাকেট|pcs|bottle|packet)$/.test(u)) return 'pcs';
    return 'kg';
  }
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
  const freePara = extractDeliveryPolicyParagraph(settings.knowledgeParagraph);
  if (freePara) {
    return freePara;
  }
  const policy = parseDeliveryPolicy(settings.knowledgeParagraph);
  const lines: string[] = [
    `ঢাকার ভেতরে ৳${settings.deliveryInsideDhaka}, ঢাকার বাইরে ৳${settings.deliveryOutsideDhaka}`,
  ];
  for (const t of policy.tiers) {
    const range = t.maxKg === null ? `${t.minKg}+ কেজি` : `${t.minKg}–${t.maxKg} কেজি`;
    lines.push(
      `${range}: ঢাকার ভেতরে ${t.insideDhaka === 0 ? 'ফ্রি' : `৳${t.insideDhaka}`}, বাইরে ${t.outsideDhaka === 0 ? 'ফ্রি' : `৳${t.outsideDhaka}`}`
    );
  }
  if (policy.freeMinWeightKg !== null) {
    lines.push(`${policy.freeMinWeightKg} কেজি বা তার বেশি অর্ডারে ডেলিভারি ফ্রি`);
  }
  if (policy.freeMinAmount !== null) {
    lines.push(`৳${policy.freeMinAmount} বা তার বেশি অর্ডারে ডেলিভারি ফ্রি`);
  }
  return lines.join('\n');
}

export const DEFAULT_POINT_MURI_RATE = 8;
export const DEFAULT_POINT_GENERAL_RATE = 5;
export const DEFAULT_POINT_MIN_WHOLESALE_KG = 25;
export const DEFAULT_POINT_MURI_KEYWORDS = 'মুড়ি,মুড়ি,muri,পuffed rice';

export interface PointWholesaleDeliveryResult {
  totalCharge: number;
  muriKg: number;
  muriRatePerKg: number;
  muriCharge: number;
  generalKg: number;
  generalRatePerKg: number;
  generalCharge: number;
  totalKg: number;
  otherUnitCount: number;
  isSmallOrder: boolean;
  breakdownParts: string[];
  breakdownText: string;
}

export function isMuriDeliveryItem(
  itemName: string,
  product?: Product,
  muriKeywords = DEFAULT_POINT_MURI_KEYWORDS
): boolean {
  const hay = `${itemName || ''} ${product?.name || ''} ${product?.category || ''}`.toLowerCase();
  const tokens = muriKeywords
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.some((kw) => hay.includes(kw))) return true;
  return /মুড়ি|মুড়ি|\bmuri\b|পuffed\s*rice/i.test(hay);
}

export function calculatePointWholesaleDelivery(params: {
  items: DeliveryLineItemInput[];
  products: Product[];
  muriRatePerKg?: number;
  generalRatePerKg?: number;
  muriKeywords?: string;
  minWholesaleKg?: number;
}): PointWholesaleDeliveryResult {
  const muriRatePerKg =
    typeof params.muriRatePerKg === 'number' &&
    Number.isFinite(params.muriRatePerKg) &&
    params.muriRatePerKg >= 0
      ? Math.round(params.muriRatePerKg * 100) / 100
      : DEFAULT_POINT_MURI_RATE;
  const generalRatePerKg =
    typeof params.generalRatePerKg === 'number' &&
    Number.isFinite(params.generalRatePerKg) &&
    params.generalRatePerKg >= 0
      ? Math.round(params.generalRatePerKg * 100) / 100
      : DEFAULT_POINT_GENERAL_RATE;
  const minWholesaleKg =
    typeof params.minWholesaleKg === 'number' && params.minWholesaleKg > 0
      ? params.minWholesaleKg
      : DEFAULT_POINT_MIN_WHOLESALE_KG;

  let muriKg = 0;
  let generalKg = 0;
  let otherUnitCount = 0;

  for (const it of params.items) {
    const qty = Math.max(0, Number(it.quantity) || 0);
    if (qty <= 0) continue;
    const matched = resolveItemProduct(it, params.products);
    const unit = inferUnitFromProductOrName(it, matched);
    if (unit === 'kg') {
      if (isMuriDeliveryItem(it.productName || '', matched, params.muriKeywords)) {
        muriKg += qty;
      } else {
        generalKg += qty;
      }
    } else {
      otherUnitCount += qty;
    }
  }

  muriKg = Math.round(muriKg * 1000) / 1000;
  generalKg = Math.round(generalKg * 1000) / 1000;
  const totalKg = Math.round((muriKg + generalKg) * 1000) / 1000;
  const muriCharge = Math.round(muriKg * muriRatePerKg);
  const generalCharge = Math.round(generalKg * generalRatePerKg);
  const totalCharge = muriCharge + generalCharge;

  const breakdownParts: string[] = [];
  if (muriKg > 0) {
    breakdownParts.push(`মুড়ি ${muriKg} কেজি × ৳${muriRatePerKg} = ৳${muriCharge}`);
  }
  if (generalKg > 0) {
    breakdownParts.push(`অন্যান্য ${generalKg} কেজি × ৳${generalRatePerKg} = ৳${generalCharge}`);
  }
  const breakdownText =
    breakdownParts.length === 1
      ? breakdownParts[0]
      : breakdownParts.length > 1
        ? `${breakdownParts.join(' + ')} = ৳${totalCharge}`
        : otherUnitCount > 0
          ? 'কেজিভিত্তিক পণ্য নেই — কাস্টম চার্জ বসান'
          : '';

  return {
    totalCharge,
    muriKg,
    muriRatePerKg,
    muriCharge,
    generalKg,
    generalRatePerKg,
    generalCharge,
    totalKg,
    otherUnitCount,
    isSmallOrder: totalKg > 0 && totalKg < minWholesaleKg,
    breakdownParts,
    breakdownText,
  };
}

