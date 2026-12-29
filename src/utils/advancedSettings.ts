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
}

export const DEFAULT_DISCOUNT_REPLY =
  'জি ভাইয়া, দাম কমানোর বিষয়টি আমাদের এডমিনকে জানানো হয়েছে। এডমিন দ্রুত আপনার সাথে যোগাযোগ করে জানিয়ে দেবেন।';

export const DEFAULT_WHOLESALE_REPLY =
  'জি ভাইয়া, পাইকারি বা হোলসেল দামের বিষয়টি আমাদের এডমিনকে জানানো হয়েছে। এডমিন দ্রুত আপনার সাথে যোগাযোগ করে বিস্তারিত জানিয়ে দেবেন।';

export const DEFAULT_ADVANCED_OPTIONS: AdvancedAutomationOptions = {
  discountEscalationEnabled: true,
  discountReplyText: DEFAULT_DISCOUNT_REPLY,
  wholesaleReplyText: DEFAULT_WHOLESALE_REPLY,
  humanTakeoverPauseMinutes: 30,
  autoUpdateCustomerNameFromChat: true,
};

function sanitizePauseMinutes(val: unknown): AutoPauseMinutes {
  const num = Number(val);
  if (num === 0 || num === 15 || num === 30 || num === 60 || num === 120 || num === 1440) {
    return num;
  }
  return 30;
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
