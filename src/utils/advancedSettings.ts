import type { StoreSettings } from '../types';

export const ADVANCED_OPTS_START = '[অ্যাডভান্সড অটোমেশন অপশন]';
export const ADVANCED_OPTS_END = '[/অ্যাডভান্সড অটোমেশন অপশন]';

export type AutoPauseMinutes = 0 | 15 | 30 | 60 | 120 | 1440;

export interface AdvancedAutomationOptions {
  discountEscalationEnabled: boolean;
  discountReplyText: string;
  wholesaleReplyText: string;
  humanTakeoverPauseMinutes: AutoPauseMinutes;
  autoUpdateCustomerNameFromChat: boolean;
  /** Whether smart MOQ enforcement is enabled globally. */
  moqRuleEnabled: boolean;
  /** Default minimum kg for weight-based products without an explicit per-product MOQ (0 = per-product only). */
  moqDefaultMinKg: number;
  /** Combined eligible weight (kg) that unlocks below-MOQ quantities on mixed orders. */
  moqMixedThresholdKg: number;
  /** Strictly more than this many distinct products unlocks flexible low-qty ordering (0 = off, default 2 => 3+ items). */
  moqFreeAfterItemCount: number;
}

export const DEFAULT_DISCOUNT_REPLY =
  'দাম কমানোর বিষয়টি আমাদের এডমিনকে জানানো হয়েছে। এডমিন দ্রুত আপনার সঙ্গে যোগাযোগ করে জানিয়ে দেবেন।';

export const DEFAULT_WHOLESALE_REPLY =
  'আমাদের প্রতিটি পণ্য খুচরা ও পাইকারি উভয়ভাবেই বিক্রি করা হয়। পাইকারি অর্ডার ও বিশেষ মূল্য জানতে আমাদের হটলাইন নম্বরে যোগাযোগ করতে পারেন: 01855663845';

export const DEFAULT_ADVANCED_OPTIONS: AdvancedAutomationOptions = {
  discountEscalationEnabled: true,
  discountReplyText: DEFAULT_DISCOUNT_REPLY,
  wholesaleReplyText: DEFAULT_WHOLESALE_REPLY,
  humanTakeoverPauseMinutes: 30,
  autoUpdateCustomerNameFromChat: true,
  moqRuleEnabled: true,
  moqDefaultMinKg: 0,
  moqMixedThresholdKg: 10,
  moqFreeAfterItemCount: 2,
};

function sanitizePauseMinutes(val: unknown): AutoPauseMinutes {
  const num = Number(val);
  if (num === 0 || num === 15 || num === 30 || num === 60 || num === 120 || num === 1440) {
    return num;
  }
  return 30;
}

function sanitizeNonNegDecimal(val: unknown, fallback: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(max, Math.round(num * 100) / 100);
}

function sanitizeNonNegInt(val: unknown, fallback: number, max: number): number {
  const num = Math.floor(Number(val));
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(max, num);
}

export function parseAdvancedAutomationOptions(
  knowledgeParagraph?: string
): AdvancedAutomationOptions {
  if (!knowledgeParagraph) return { ...DEFAULT_ADVANCED_OPTIONS };
  const startIdx = knowledgeParagraph.indexOf(ADVANCED_OPTS_START);
  const endIdx = knowledgeParagraph.indexOf(ADVANCED_OPTS_END);
  if (startIdx < 0 || endIdx <= startIdx) {
    return { ...DEFAULT_ADVANCED_OPTIONS };
  }
  const block = knowledgeParagraph.slice(startIdx + ADVANCED_OPTS_START.length, endIdx).trim();
  const out: AdvancedAutomationOptions = { ...DEFAULT_ADVANCED_OPTIONS };

  for (const rawLine of block.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    if (key === 'discountEscalationEnabled') {
      out.discountEscalationEnabled = val !== 'false' && val !== '0';
    } else if (key === 'discountReplyText' && val) {
      out.discountReplyText = val.slice(0, 400);
    } else if (key === 'wholesaleReplyText' && val) {
      out.wholesaleReplyText = val.slice(0, 400);
    } else if (key === 'humanTakeoverPauseMinutes') {
      out.humanTakeoverPauseMinutes = sanitizePauseMinutes(val);
    } else if (key === 'autoUpdateCustomerNameFromChat') {
      out.autoUpdateCustomerNameFromChat = val !== 'false' && val !== '0';
    } else if (key === 'moqEnabled' || key === 'moqRuleEnabled') {
      out.moqRuleEnabled = val !== 'false' && val !== '0';
    } else if (key === 'moqMinKg' || key === 'moqDefaultMinKg') {
      out.moqDefaultMinKg = sanitizeNonNegDecimal(val, 0, 100);
    } else if (key === 'moqMixKg' || key === 'moqMixedThresholdKg') {
      const parsed = sanitizeNonNegDecimal(val, 10, 200);
      out.moqMixedThresholdKg = parsed > 0 ? parsed : 10;
    } else if (key === 'moqFreeAfter' || key === 'moqFreeAfterItemCount') {
      out.moqFreeAfterItemCount = sanitizeNonNegInt(val, 2, 50);
    }
  }
  return out;
}

export function upsertAdvancedAutomationOptions(
  knowledgeParagraph: string,
  opts: Partial<AdvancedAutomationOptions>
): string {
  const current = parseAdvancedAutomationOptions(knowledgeParagraph);
  const next: AdvancedAutomationOptions = {
    discountEscalationEnabled:
      opts.discountEscalationEnabled !== undefined
        ? Boolean(opts.discountEscalationEnabled)
        : current.discountEscalationEnabled,
    discountReplyText:
      typeof opts.discountReplyText === 'string' && opts.discountReplyText.trim()
        ? opts.discountReplyText.trim().slice(0, 400)
        : DEFAULT_DISCOUNT_REPLY,
    wholesaleReplyText:
      typeof opts.wholesaleReplyText === 'string' && opts.wholesaleReplyText.trim()
        ? opts.wholesaleReplyText.trim().slice(0, 400)
        : DEFAULT_WHOLESALE_REPLY,
    humanTakeoverPauseMinutes:
      opts.humanTakeoverPauseMinutes !== undefined
        ? sanitizePauseMinutes(opts.humanTakeoverPauseMinutes)
        : current.humanTakeoverPauseMinutes,
    autoUpdateCustomerNameFromChat:
      opts.autoUpdateCustomerNameFromChat !== undefined
        ? Boolean(opts.autoUpdateCustomerNameFromChat)
        : current.autoUpdateCustomerNameFromChat,
    moqRuleEnabled:
      opts.moqRuleEnabled !== undefined ? Boolean(opts.moqRuleEnabled) : current.moqRuleEnabled,
    moqDefaultMinKg:
      opts.moqDefaultMinKg !== undefined
        ? sanitizeNonNegDecimal(opts.moqDefaultMinKg, current.moqDefaultMinKg, 100)
        : current.moqDefaultMinKg,
    moqMixedThresholdKg:
      opts.moqMixedThresholdKg !== undefined
        ? Math.max(0.5, sanitizeNonNegDecimal(opts.moqMixedThresholdKg, current.moqMixedThresholdKg, 200))
        : current.moqMixedThresholdKg,
    moqFreeAfterItemCount:
      opts.moqFreeAfterItemCount !== undefined
        ? sanitizeNonNegInt(opts.moqFreeAfterItemCount, current.moqFreeAfterItemCount, 50)
        : current.moqFreeAfterItemCount,
  };

  const blockRegex = /\[অ্যাডভান্সড অটোমেশন অপশন\][\s\S]*?\[\/অ্যাডভান্সড অটোমেশন অপশন\]/g;
  const stripped = (knowledgeParagraph || '')
    .replace(blockRegex, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const serialized = [
    ADVANCED_OPTS_START,
    `discountEscalationEnabled=${next.discountEscalationEnabled ? 'true' : 'false'}`,
    `humanTakeoverPauseMinutes=${next.humanTakeoverPauseMinutes}`,
    `autoUpdateCustomerNameFromChat=${next.autoUpdateCustomerNameFromChat ? 'true' : 'false'}`,
    `moqEnabled=${next.moqRuleEnabled ? '1' : '0'}`,
    `moqMinKg=${next.moqDefaultMinKg}`,
    `moqMixKg=${next.moqMixedThresholdKg}`,
    `moqFreeAfter=${next.moqFreeAfterItemCount}`,
    `discountReplyText=${next.discountReplyText.replace(/\r?\n/g, ' ')}`,
    `wholesaleReplyText=${next.wholesaleReplyText.replace(/\r?\n/g, ' ')}`,
    ADVANCED_OPTS_END,
  ].join('\n');

  return stripped ? `${stripped}\n\n${serialized}` : serialized;
}

export function getAdvancedOptionsFromSettings(
  settings?: Pick<StoreSettings, 'knowledgeParagraph'> | null
): AdvancedAutomationOptions {
  return parseAdvancedAutomationOptions(settings?.knowledgeParagraph);
}
