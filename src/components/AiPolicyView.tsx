import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  FileText,
  FlaskConical,
  PhoneCall,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import type { AiProviderStatus, Product, ReplyStats, StoreSettings } from '../types';
import { apiFetch } from '../utils/api';
import { normalizeBdPhoneLocal } from '../utils/contact';
import {
  type DeliveryTierRule,
  extractDeliveryPolicyParagraph,
  extractDeliveryReplyTemplates,
  parseDeliveryPolicy,
  parseFreeformDeliveryPolicy,
  renderDeliveryReplyTemplate,
  upsertDeliveryPolicyInParagraph,
  upsertDeliveryPolicyParagraph,
  upsertDeliveryReplyTemplates,
} from '../utils/delivery';
import {
  type AutoPauseMinutes,
  parseAdvancedAutomationOptions,
  upsertAdvancedAutomationOptions,
} from '../utils/advancedSettings';

interface AiPolicyViewProps {
  products: Product[];
  settings: StoreSettings;
  onSettingsSaved: (nextSettings: StoreSettings) => void;
  onKnowledgeImported: (nextProducts: Product[], nextSettings: StoreSettings) => void;
  onNavigateCatalog?: () => void;
}

interface DebugMoqResult {
  enabled: boolean;
  verdictCode:
    | 'disabled'
    | 'no_items'
    | 'faq'
    | 'ambiguity'
    | 'accepted'
    | 'mixed_10kg_ok'
    | 'rejected';
  thresholdKg: number;
  normalizedPhone?: string;
  cleanedAddressPreview?: string;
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
  deliveryChargeInside?: number | null;
  deliveryChargeOutside?: number | null;
  deliveryIsFree?: boolean;
  deliveryReasonLabel?: string;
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
  accepted: {
    label: 'গ্রহণযোগ্য (MOQ পূরণ)',
    className: 'text-teal-800 bg-teal-50 border-teal-200',
  },
  mixed_10kg_ok: {
    label: 'গ্রহণযোগ্য (Mixed/একাধিক পণ্য সুবিধা)',
    className: 'text-teal-800 bg-teal-50 border-teal-200',
  },
  rejected: {
    label: 'প্রত্যাখ্যাত (MOQ কম)',
    className: 'text-red-800 bg-red-50 border-red-200',
  },
  ambiguity: {
    label: 'অস্পষ্ট পণ্য (কাস্টমারকে অপশন চাইবে)',
    className: 'text-amber-900 bg-amber-50 border-amber-200',
  },
  faq: {
    label: 'MOQ নীতিমালা FAQ উত্তর',
    className: 'text-sky-900 bg-sky-50 border-sky-200',
  },
  no_items: {
    label: 'পরিমাণসহ কোনো পণ্য শনাক্ত হয়নি (AI সামলাবে)',
    className: 'text-slate-700 bg-slate-100 border-slate-200',
  },
  disabled: {
    label: 'MOQ নিয়ম বর্তমানে বন্ধ',
    className: 'text-slate-700 bg-slate-100 border-slate-200',
  },
};

const QUICK_DEBUG_SAMPLES = [
  {
    label: 'বাংলা ফোন নাম্বার টেস্ট',
    text: 'আমন ফুল চাল ৫ কেজি, আমার নাম রহিম, ০১৮৫৫-৬৬৩ ৮৪৫ মিরপুর ১০ ঢাকা',
  },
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

const INSTRUCTION_SNIPPETS = [
  {
    label: '+ কঠোর ডিসকাউন্ট নিষেধ',
    text: 'কাস্টমার দাম কমাতে বললে অনুমোদন ছাড়া কোনো ডিসকাউন্ট দেবেন না। নম্রভাবে বলুন আমাদের দাম নির্ধারিত এবং বেশি পরিমাণে নিলে টিম যোগাযোগ করবে।',
  },
  {
    label: '+ ১০ কেজি Mixed নিয়ম',
    text: 'একাধিক ওজনভিত্তিক প্রোডাক্ট মিলিয়ে মোট ১০ কেজি হলে প্রতিটি প্রোডাক্ট MOQ-এর কম পরিমাণেও দেওয়া যাবে। সরিষার তেল লিটারভিত্তিক তাই ১০ কেজি ওজনে যুক্ত হবে না।',
  },
  {
    label: '+ সম্পূর্ণ ঠিকানা সংগ্রহ',
    text: 'অর্ডার নিশ্চিত করার আগে অবশ্যই কাস্টমারের নাম, ইংরেজি ফরম্যাটে সঠিক ১১ সংখ্যার মোবাইল নম্বর, সম্পূর্ণ ঠিকানা, জেলা ও থানা সংগ্রহ করুন।',
  },
];

const SAMPLE_DELIVERY_POLICY_PARAGRAPH =
  'ঢাকার ভেতরে ডেলিভারি চার্জ ৭০ টাকা এবং ঢাকার বাইরে ১৩০ টাকা। ০ থেকে ২ কেজি পর্যন্ত ঢাকা ৭০ টাকা ও বাইরে ১৩০ টাকা। ২.০১ থেকে ৫ কেজি হলে ঢাকা ১০০ টাকা ও বাইরে ১৬০ টাকা। ৫ কেজির বেশি হলে ঢাকা ১৪০ টাকা ও বাইরে ২০০ টাকা। ১৫ কেজি বা তার বেশি অথবা ৩০০০ টাকা বা তার বেশি অর্ডারে ডেলিভারি সম্পূর্ণ ফ্রি। ঢাকার ভেতরে ২৪ ঘণ্টায় এবং ঢাকার বাইরে ২-৩ কার্যদিবসের মধ্যে ডেলিভারি পৌঁছে যাবে।';

const HOW_IT_WORKS_ITEMS = [
  {
    title: '১. বাংলা ও এলোমেলো ফোন নম্বর অটো-ইংরেজি',
    desc: 'কাস্টমার ০১৮৫৫-৬৬৩৮৪৫, +৮৮০ ১৮৫৫ ৬৬৩ ৮৪৫ বা কথায় লিখলেও সিস্টেম নিজে থেকেই 01855663845 করে কুরিয়ার ও টেলিগ্রামে পাঠায়।',
  },
  {
    title: '২. একক মূল্য ও প্যাকেজ হিসাব (ভুলমুক্ত)',
    desc: 'প্যাকেজ মূল্য ÷ প্যাকেজ পরিমাণ অনুযায়ী প্রতি কেজি/লিটার দর হিসাব হয়। যেমন ৫০০ গ্রাম ঘি ৳৮০০ মানে সবসময় ৳১,৬০০/কেজি।',
  },
  {
    title: '৩. স্মার্ট MOQ ও ১০ কেজি Mixed রুল',
    desc: 'একক পণ্যে MOQ পূরণ না হলে অর্ডার হবে না; একাধিক ওজনভিত্তিক পণ্য মিলিয়ে ১০ কেজি হলে কম পরিমাণেও অর্ডার নেওয়া হয়।',
  },
  {
    title: '৪. সরিষার তেল (লিটার) আলাদা হিসাব',
    desc: 'তেলের লিটার কখনোই ১০ কেজি ওজনে যোগ করা হয় না—সার্ভার নিজেই তেলের পরিমাণ ও মূল্য আলাদাভাবে দেখায়।',
  },
  {
    title: '৫. ফুল/হাফ ফাইবার অস্পষ্টতা যাচাই',
    desc: 'কাস্টমার শুধু “আমন চাল” বা “গাঞ্জিয়া চাল” লিখলে AI অনুমান না করে দুটি অপশন দামসহ দেখিয়ে নিশ্চিত করে নেয়।',
  },
  {
    title: '৬. কুরিয়ার ট্র্যাকিং ও সর্বশেষ নিয়ম অগ্রাধিকার',
    desc: 'নতুন কোনো নির্দেশনা সেভ করলে আগের চ্যাট মেমরি অটো-রিসেট হয় এবং অর্ডার পাঠানো হলে CN ট্র্যাকিং অনুযায়ী AI আপডেট জানায়।',
  },
];

export function AiPolicyView({
  products,
  settings,
  onSettingsSaved,
  onKnowledgeImported,
  onNavigateCatalog,
}: AiPolicyViewProps) {
  const [paragraphText, setParagraphText] = useState(settings.knowledgeParagraph || '');
  const [isDirty, setIsDirty] = useState(false);

  const [deliveryParagraph, setDeliveryParagraph] = useState(() =>
    extractDeliveryPolicyParagraph(settings.knowledgeParagraph)
  );
  const [deliveryParaDirty, setDeliveryParaDirty] = useState(false);
  const [savingDeliveryPara, setSavingDeliveryPara] = useState(false);
  const deliveryFileInputRef = useRef<HTMLInputElement | null>(null);

  const initialReplyTemplates = extractDeliveryReplyTemplates(settings.knowledgeParagraph);
  const [deliveryStandardReply, setDeliveryStandardReply] = useState(
    initialReplyTemplates.standardReply
  );
  const [deliveryFreeReply, setDeliveryFreeReply] = useState(
    initialReplyTemplates.freeProductReply
  );
  const [deliveryReplyDirty, setDeliveryReplyDirty] = useState(false);
  const [savingDeliveryReply, setSavingDeliveryReply] = useState(false);

  const initialDeliveryPolicy = parseDeliveryPolicy(settings.knowledgeParagraph);
  const [deliveryTiers, setDeliveryTiers] = useState<DeliveryTierRule[]>(initialDeliveryPolicy.tiers);
  const [freeMinWeightKg, setFreeMinWeightKg] = useState(
    initialDeliveryPolicy.freeMinWeightKg !== null ? String(initialDeliveryPolicy.freeMinWeightKg) : ''
  );
  const [freeMinAmount, setFreeMinAmount] = useState(
    initialDeliveryPolicy.freeMinAmount !== null ? String(initialDeliveryPolicy.freeMinAmount) : ''
  );

  const parsedDeliveryPreview = useMemo(
    () => parseFreeformDeliveryPolicy(deliveryParagraph),
    [deliveryParagraph]
  );

  const initialAdvOpts = parseAdvancedAutomationOptions(settings.knowledgeParagraph);
  const [advDiscountEnabled, setAdvDiscountEnabled] = useState(
    initialAdvOpts.discountEscalationEnabled
  );
  const [advDiscountReply, setAdvDiscountReply] = useState(initialAdvOpts.discountReplyText);
  const [advWholesaleReply, setAdvWholesaleReply] = useState(initialAdvOpts.wholesaleReplyText);
  const [advPauseMinutes, setAdvPauseMinutes] = useState<AutoPauseMinutes>(
    initialAdvOpts.humanTakeoverPauseMinutes
  );
  const [advAutoRename, setAdvAutoRename] = useState(
    initialAdvOpts.autoUpdateCustomerNameFromChat
  );
  const [moqRuleEnabled, setMoqRuleEnabled] = useState(initialAdvOpts.moqRuleEnabled);
  const [moqDefaultMinKg, setMoqDefaultMinKg] = useState(String(initialAdvOpts.moqDefaultMinKg));
  const [moqMixedThresholdKg, setMoqMixedThresholdKg] = useState(
    String(initialAdvOpts.moqMixedThresholdKg)
  );
  const [moqFreeAfterItemCount, setMoqFreeAfterItemCount] = useState(
    String(initialAdvOpts.moqFreeAfterItemCount)
  );
  const [advDirty, setAdvDirty] = useState(false);
  const [savingAdv, setSavingAdv] = useState(false);

  const [policyForm, setPolicyForm] = useState({
    shopName: settings.shopName || '',
    deliveryInsideDhaka: String(settings.deliveryInsideDhaka ?? 70),
    deliveryOutsideDhaka: String(settings.deliveryOutsideDhaka ?? 130),
    deliveryTime: settings.deliveryTime || '',
    paymentMethods: settings.paymentMethods || '',
    orderPhone: settings.orderPhone || '',
    replyTone: settings.replyTone || 'friendly',
    fallbackInstruction: settings.fallbackInstruction || '',
    autoReplyEnabled: settings.autoReplyEnabled !== false,
    zeroTokenEnabled: settings.zeroTokenEnabled !== false,
  });
  const [isPolicyDirty, setIsPolicyDirty] = useState(false);

  const [savingInstruction, setSavingInstruction] = useState(false);
  const [parsingInstruction, setParsingInstruction] = useState(false);
  const [resettingMemory, setResettingMemory] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [aiProvidersHealth, setAiProvidersHealth] = useState<AiProviderStatus[]>([]);
  const [aiReplyStats, setAiReplyStats] = useState<ReplyStats | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [loadingDefaultTpl, setLoadingDefaultTpl] = useState(false);
  const [lastSavedAtLabel, setLastSavedAtLabel] = useState<string | null>(null);

  const [debugInput, setDebugInput] = useState('');
  const [debugLoading, setDebugLoading] = useState(false);
  const [debugError, setDebugError] = useState<string | null>(null);
  const [debugResult, setDebugResult] = useState<DebugMoqResult | null>(null);

  async function fetchAiHealth() {
    setLoadingHealth(true);
    try {
      const res = await apiFetch('/api/ai/health');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.aiProviders)) {
        setAiProvidersHealth(data.aiProviders as AiProviderStatus[]);
      }
      if (data.replyStats) {
        setAiReplyStats(data.replyStats as ReplyStats);
      }
    } catch {
      // silent refresh failure
    } finally {
      setLoadingHealth(false);
    }
  }

  useEffect(() => {
    void fetchAiHealth();
  }, []);

  useEffect(() => {
    if (!isDirty) {
      setParagraphText(settings.knowledgeParagraph || '');
      const parsed = parseDeliveryPolicy(settings.knowledgeParagraph);
      setDeliveryTiers(parsed.tiers);
      setFreeMinWeightKg(parsed.freeMinWeightKg !== null ? String(parsed.freeMinWeightKg) : '');
      setFreeMinAmount(parsed.freeMinAmount !== null ? String(parsed.freeMinAmount) : '');
    }
  }, [settings.knowledgeParagraph, isDirty]);

  useEffect(() => {
    if (!deliveryParaDirty) {
      setDeliveryParagraph(extractDeliveryPolicyParagraph(settings.knowledgeParagraph));
    }
  }, [settings.knowledgeParagraph, deliveryParaDirty]);

  useEffect(() => {
    if (!deliveryReplyDirty) {
      const tpl = extractDeliveryReplyTemplates(settings.knowledgeParagraph);
      setDeliveryStandardReply(tpl.standardReply);
      setDeliveryFreeReply(tpl.freeProductReply);
    }
  }, [settings.knowledgeParagraph, deliveryReplyDirty]);

  useEffect(() => {
    if (!advDirty) {
      const parsed = parseAdvancedAutomationOptions(settings.knowledgeParagraph);
      setAdvDiscountEnabled(parsed.discountEscalationEnabled);
      setAdvDiscountReply(parsed.discountReplyText);
      setAdvWholesaleReply(parsed.wholesaleReplyText);
      setAdvPauseMinutes(parsed.humanTakeoverPauseMinutes);
      setAdvAutoRename(parsed.autoUpdateCustomerNameFromChat);
      setMoqRuleEnabled(parsed.moqRuleEnabled);
      setMoqDefaultMinKg(String(parsed.moqDefaultMinKg));
      setMoqMixedThresholdKg(String(parsed.moqMixedThresholdKg));
      setMoqFreeAfterItemCount(String(parsed.moqFreeAfterItemCount));
    }
  }, [settings.knowledgeParagraph, advDirty]);

  useEffect(() => {
    if (!isPolicyDirty) {
      setPolicyForm({
        shopName: settings.shopName || '',
        deliveryInsideDhaka: String(settings.deliveryInsideDhaka ?? 70),
        deliveryOutsideDhaka: String(settings.deliveryOutsideDhaka ?? 130),
        deliveryTime: settings.deliveryTime || '',
        paymentMethods: settings.paymentMethods || '',
        orderPhone: settings.orderPhone || '',
        replyTone: settings.replyTone || 'friendly',
        fallbackInstruction: settings.fallbackInstruction || '',
        autoReplyEnabled: settings.autoReplyEnabled !== false,
        zeroTokenEnabled: settings.zeroTokenEnabled !== false,
      });
    }
  }, [settings, isPolicyDirty]);

  function buildMergedKnowledgeParagraph(): string {
    const parsedMinW = Number(freeMinWeightKg);
    const parsedMinA = Number(freeMinAmount);
    const withDeliveryPara = deliveryParaDirty
      ? upsertDeliveryPolicyParagraph(paragraphText, deliveryParagraph)
      : paragraphText;
    const withDeliveryReply = deliveryReplyDirty
      ? upsertDeliveryReplyTemplates(withDeliveryPara, {
          standardReply: deliveryStandardReply,
          freeProductReply: deliveryFreeReply,
        })
      : withDeliveryPara;
    const withDeliveryRules = upsertDeliveryPolicyInParagraph(withDeliveryReply, {
      tiers: deliveryTiers,
      freeMinWeightKg: Number.isFinite(parsedMinW) && parsedMinW > 0 ? parsedMinW : null,
      freeMinAmount: Number.isFinite(parsedMinA) && parsedMinA > 0 ? parsedMinA : null,
    });
    return upsertAdvancedAutomationOptions(withDeliveryRules, {
      discountEscalationEnabled: advDiscountEnabled,
      discountReplyText: advDiscountReply,
      wholesaleReplyText: advWholesaleReply,
      humanTakeoverPauseMinutes: advPauseMinutes,
      autoUpdateCustomerNameFromChat: advAutoRename,
      moqRuleEnabled,
      moqDefaultMinKg: Math.max(0, Number(moqDefaultMinKg) || 0),
      moqMixedThresholdKg: Math.max(0.5, Number(moqMixedThresholdKg) || 10),
      moqFreeAfterItemCount: Math.max(0, Math.floor(Number(moqFreeAfterItemCount) || 0)),
    });
  }

  async function handleSaveDeliveryReplyTemplates() {
    setSavingDeliveryReply(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch('/api/ai/apply-delivery-reply-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          standardReply: deliveryStandardReply.trim(),
          freeProductReply: deliveryFreeReply.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'ডেলিভারি রিপ্লাই টেমপ্লেট সেভ করা যায়নি।');
      const nextSettings = data.settings as StoreSettings;
      const syncedTpl = extractDeliveryReplyTemplates(nextSettings.knowledgeParagraph);
      setDeliveryReplyDirty(false);
      setDeliveryStandardReply(syncedTpl.standardReply);
      setDeliveryFreeReply(syncedTpl.freeProductReply);
      setParagraphText(nextSettings.knowledgeParagraph || '');
      onSettingsSaved(nextSettings);
      setStatusMsg(
        'ডেলিভারি চার্জ অটো-রিপ্লাই সেভ হয়েছে! এখন কেউ ডেলিভারি চার্জ জিজ্ঞেস করলে আগের দেখা প্রোডাক্ট অনুযায়ী ঠিক এই উত্তরই যাবে।'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setSavingDeliveryReply(false);
    }
  }

  async function handleSaveAdvancedOptions() {
    setSavingAdv(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch('/api/ai/apply-advanced-options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discountEscalationEnabled: advDiscountEnabled,
          discountReplyText: advDiscountReply,
          wholesaleReplyText: advWholesaleReply,
          humanTakeoverPauseMinutes: advPauseMinutes,
          autoUpdateCustomerNameFromChat: advAutoRename,
          moqRuleEnabled,
          moqDefaultMinKg: Math.max(0, Number(moqDefaultMinKg) || 0),
          moqMixedThresholdKg: Math.max(0.5, Number(moqMixedThresholdKg) || 10),
          moqFreeAfterItemCount: Math.max(0, Math.floor(Number(moqFreeAfterItemCount) || 0)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'অ্যাডভান্সড অপশন সেভ করা যায়নি।');
      const nextSettings = data.settings as StoreSettings;
      setAdvDirty(false);
      setIsDirty(false);
      setParagraphText(nextSettings.knowledgeParagraph || '');
      onSettingsSaved(nextSettings);
      setStatusMsg('MOQ/মিক্সড অর্ডার নিয়ম, দাম কমানোর অটো-রিপ্লাই ও হিউম্যান চ্যাট বিরতি সেটিংস সেভ ও চালু হয়েছে!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setSavingAdv(false);
    }
  }

  async function handleDeliveryFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 200 * 1024) {
      setErrorMsg('ফাইলটি অনেক বড়। অনুগ্রহ করে ২০০ KB-এর নিচের .txt বা .md ফাইল আপলোড করুন।');
      return;
    }
    try {
      const content = (await file.text()).trim().slice(0, 4000);
      if (!content) {
        setErrorMsg('আপলোড করা ফাইলটি খালি।');
        return;
      }
      setDeliveryParagraph(content);
      setDeliveryParaDirty(true);
      setErrorMsg(null);
      setStatusMsg(
        `“${file.name}” লোড হয়েছে। নিচের বিশ্লেষণ দেখে “ডেলিভারি পলিসি সেভ ও চালু করুন” বাটনে ক্লিক করুন।`
      );
    } catch {
      setErrorMsg('ফাইলটি পড়া যায়নি। অনুগ্রহ করে সাধারণ টেক্সট (.txt) ফাইল ব্যবহার করুন।');
    }
  }

  async function handleApplyDeliveryParagraph() {
    setSavingDeliveryPara(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch('/api/ai/apply-delivery-policy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: deliveryParagraph.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'ডেলিভারি পলিসি সেভ করা যায়নি।');
      const nextSettings = data.settings as StoreSettings;
      const syncedDeliveryPara = extractDeliveryPolicyParagraph(nextSettings.knowledgeParagraph);
      const syncedStructured = parseDeliveryPolicy(nextSettings.knowledgeParagraph);

      setDeliveryParaDirty(false);
      setIsDirty(false);
      setIsPolicyDirty(false);
      setDeliveryParagraph(syncedDeliveryPara);
      setParagraphText(nextSettings.knowledgeParagraph || '');
      setDeliveryTiers(syncedStructured.tiers);
      setFreeMinWeightKg(
        syncedStructured.freeMinWeightKg !== null ? String(syncedStructured.freeMinWeightKg) : ''
      );
      setFreeMinAmount(
        syncedStructured.freeMinAmount !== null ? String(syncedStructured.freeMinAmount) : ''
      );
      setPolicyForm((prev) => ({
        ...prev,
        deliveryInsideDhaka: String(nextSettings.deliveryInsideDhaka ?? prev.deliveryInsideDhaka),
        deliveryOutsideDhaka: String(nextSettings.deliveryOutsideDhaka ?? prev.deliveryOutsideDhaka),
        deliveryTime: nextSettings.deliveryTime || prev.deliveryTime,
      }));
      onSettingsSaved(nextSettings);

      setStatusMsg(
        deliveryParagraph.trim()
          ? 'ডেলিভারি পলিসি প্যারাগ্রাফ সেভ ও চালু হয়েছে! এখন থেকে কাস্টমারদের ডেলিভারি সংক্রান্ত সব রিপ্লাই ও চার্জ হিসাব সরাসরি এই প্যারাগ্রাফ অনুযায়ী হবে।'
          : 'ডেলিভারি পলিসি প্যারাগ্রাফ মুছে ফেলা হয়েছে। এখন থেকে ডিফল্ট ডেলিভারি সেটিংস কার্যকর থাকবে।'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setSavingDeliveryPara(false);
    }
  }

  async function handleSaveAllPolicyAndInstruction(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setSavingPolicy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const normalizedHotline =
        normalizeBdPhoneLocal(policyForm.orderPhone) || policyForm.orderPhone.trim();
      const mergedParagraph = buildMergedKnowledgeParagraph();
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopName: policyForm.shopName.trim(),
          deliveryInsideDhaka: Number(policyForm.deliveryInsideDhaka) || 0,
          deliveryOutsideDhaka: Number(policyForm.deliveryOutsideDhaka) || 0,
          deliveryTime: policyForm.deliveryTime.trim(),
          paymentMethods: policyForm.paymentMethods.trim(),
          orderPhone: normalizedHotline,
          replyTone: policyForm.replyTone,
          fallbackInstruction: policyForm.fallbackInstruction.trim(),
          knowledgeParagraph: mergedParagraph,
          autoReplyEnabled: policyForm.autoReplyEnabled,
          zeroTokenEnabled: policyForm.zeroTokenEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'পলিসি সেভ করা যায়নি।');
      setIsDirty(false);
      setIsPolicyDirty(false);
      setDeliveryParaDirty(false);
      setParagraphText(data.knowledgeParagraph || '');
      setDeliveryParagraph(extractDeliveryPolicyParagraph(data.knowledgeParagraph));
      setPolicyForm((prev) => ({ ...prev, orderPhone: data.orderPhone || normalizedHotline }));
      onSettingsSaved(data as StoreSettings);
      const nowLabel = new Date().toLocaleTimeString('bn-BD', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setLastSavedAtLabel(nowLabel);
      setStatusMsg(
        `আপডেট হয়েছে (${nowLabel})! সব ডেলিভারি চার্জ ও সর্বশেষ AI নির্দেশনা সাথে সাথে চালু হয়েছে। চালু চ্যাট হিস্ট্রি অক্ষত রাখা হয়েছে।`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setSavingPolicy(false);
    }
  }

  async function handleSaveInstructionOnly() {
    setSavingInstruction(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const mergedParagraph = buildMergedKnowledgeParagraph();
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ knowledgeParagraph: mergedParagraph }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'নির্দেশনা সেভ করা যায়নি।');
      setIsDirty(false);
      setDeliveryParaDirty(false);
      setParagraphText(data.knowledgeParagraph || '');
      setDeliveryParagraph(extractDeliveryPolicyParagraph(data.knowledgeParagraph));
      onSettingsSaved(data as StoreSettings);
      const nowLabel = new Date().toLocaleTimeString('bn-BD', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setLastSavedAtLabel(nowLabel);
      setStatusMsg(
        `আপডেট হয়েছে (${nowLabel})! এখন থেকে AI সাথে সাথে আপনার সর্বশেষ নির্দেশনাই অনুসরণ করবে। আগের কথোপকথনের মেমরি নিরাপদ আছে।`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setSavingInstruction(false);
    }
  }

  async function handleLoadDefaultInstructionsToEditor() {
    setLoadingDefaultTpl(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch('/api/settings/default-instructions');
      const data = await res.json();
      if (!res.ok || typeof data?.instructions !== 'string') {
        throw new Error(data?.error || 'ডিফল্ট নির্দেশনা লোড করা যায়নি।');
      }
      const markerRegex =
        /\[(?:অ্যাডভান্সড অটোমেশন অপশন|ওজনভিত্তিক ডেলিভারি নিয়ম|ডেলিভারি পলিসি প্যারাগ্রাফ|ডেলিভারি চার্জ রিপ্লাই|ফ্রি ডেলিভারি রিপ্লাই)\][\s\S]*?\[\/(?:অ্যাডভান্সড অটোমেশন অপশন|ওজনভিত্তিক ডেলিভারি নিয়ম|ডেলিভারি পলিসি প্যারাগ্রাফ|ডেলিভারি চার্জ রিপ্লাই|ফ্রি ডেলিভারি রিপ্লাই)\]/g;
      const existingMarkers = (paragraphText || '').match(markerRegex) || [];
      const existingPlain = (paragraphText || '').replace(markerRegex, '').trim();
      const mergedText = [
        data.instructions.trim(),
        existingPlain ? `\n\n[আপনার আগের সংরক্ষিত নোট]\n${existingPlain}` : '',
        existingMarkers.length > 0 ? `\n\n${existingMarkers.join('\n\n')}` : '',
      ]
        .filter(Boolean)
        .join('')
        .trim();
      setParagraphText(mergedText);
      setIsDirty(true);
      setStatusMsg(
        'সব বর্তমান নির্দেশনা বক্সে আনা হয়েছে! (কোনো কিছু অটো-ওভাররাইট হয়নি) — ইচ্ছামতো পরিবর্তন করে "আপডেট ও চালু করুন" বাটনে ক্লিক করুন।'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setLoadingDefaultTpl(false);
    }
  }

  async function handleClearCooldowns() {
    setLoadingHealth(true);
    try {
      const res = await apiFetch('/api/ai/clear-cooldowns', { method: 'POST' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.aiProviders)) {
        setAiProvidersHealth(data.aiProviders as AiProviderStatus[]);
        setStatusMsg('AI মডেলের কুলডাউন রিসেট হয়েছে — এখন প্রধান মডেল আবার চেষ্টা করবে।');
      }
    } catch {
      // ignore
    } finally {
      setLoadingHealth(false);
    }
  }

  async function handleParseKnowledge() {
    const clean = paragraphText.trim();
    if (clean.length < 10) {
      setErrorMsg('কমপক্ষে ১০ অক্ষরের প্যারাগ্রাফ লিখুন।');
      return;
    }
    setParsingInstruction(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch('/api/ai/parse-knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'প্যারাগ্রাফ বিশ্লেষণ করা যায়নি।');
      setIsDirty(false);
      setIsPolicyDirty(false);
      if (Array.isArray(data.products) && data.settings) {
        onKnowledgeImported(data.products as Product[], data.settings as StoreSettings);
      }
      setStatusMsg(
        `সফল! প্যারাগ্রাফ থেকে ${data.addedCount || 0}টি নতুন পণ্য যোগ, ${data.updatedCount || 0}টি আপডেট এবং ডেলিভারি/AI নির্দেশনা অটো-সেভ হয়েছে।`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setParsingInstruction(false);
    }
  }

  async function handleResetMemory() {
    setResettingMemory(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch('/api/ai/reset-memory', { method: 'POST' });
      if (!res.ok) throw new Error('মেমরি রিসেট করা যায়নি।');
      setStatusMsg(
        'আগের সব চ্যাট মেমরি মুছে ফেলা হয়েছে! এখন থেকে AI শুধুমাত্র সর্বশেষ সেভ করা নিয়ম ও ক্যাটালগ অনুসরণ করবে।'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setResettingMemory(false);
    }
  }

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
      if (!res.ok) throw new Error(data?.error || 'টেস্ট করা যায়নি।');
      setDebugResult(data as DebugMoqResult);
    } catch (err) {
      setDebugError(err instanceof Error ? err.message : 'সার্ভার ত্রুটি হয়েছে।');
    } finally {
      setDebugLoading(false);
    }
  }

  const hotLinePreview = normalizeBdPhoneLocal(policyForm.orderPhone);

  return (
    <div className="space-y-6">
      {/* Global Feedback Banner */}
      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs sm:text-sm text-red-800">
          <AlertCircle className="h-4.5 w-4.5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && (
        <div className="flex items-start gap-2.5 p-3.5 bg-teal-50 border border-teal-200 rounded-xl text-xs sm:text-sm text-teal-800">
          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 mt-0.5" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* 1. Master AI Instruction Card */}
      <section className="bg-white border border-teal-200 rounded-xl p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-4.5 w-4.5 text-teal-700" />
              AI কীভাবে কাজ করবে — সর্বশেষ নির্দেশনা ও নিয়ম
            </h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              এখানে সর্বশেষ যে নির্দেশনা সেভ করবেন, AI এবং অর্ডার সিস্টেম ঠিক সেটিই স্থায়ীভাবে মেনে চলবে। প্যারাগ্রাফে পণ্য ও ডেলিভারি নিয়ম একসাথে লিখলেও অটোমেটিক সাজিয়ে নেবে।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded px-2 py-1">
              {isDirty
                ? 'অসংরক্ষিত পরিবর্তন আছে'
                : settings.updatedAt
                  ? `সর্বশেষ সেভ: ${new Date(settings.updatedAt).toLocaleString('bn-BD')}`
                  : 'সর্বশেষ নিয়ম সক্রিয়'}
            </span>
            {onNavigateCatalog && (
              <button
                type="button"
                onClick={onNavigateCatalog}
                className="text-[11px] font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded px-2.5 py-1 cursor-pointer"
              >
                প্রোডাক্ট ক্যাটালগ ({products.length}) →
              </button>
            )}
          </div>
        </div>

        {/* Live AI Model Health & Auto-Failover Strip */}
        {aiProvidersHealth.length > 0 && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Activity className="h-3.5 w-3.5 text-teal-700" />
                <span>অটো AI মডেল ফেইলওভার ও লাইভ স্ট্যাটাস</span>
                {aiReplyStats?.lastProvider && (
                  <span className="px-2 py-0.5 text-[10px] font-medium bg-white border border-slate-200 rounded text-slate-700">
                    সর্বশেষ: {aiReplyStats.lastProvider}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {aiProvidersHealth.some((p) => p.status === 'cooldown') && (
                  <button
                    type="button"
                    disabled={loadingHealth}
                    onClick={handleClearCooldowns}
                    className="h-7 px-2.5 text-[11px] font-medium bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-md cursor-pointer"
                  >
                    কুলডাউন রিসেট
                  </button>
                )}
                <button
                  type="button"
                  disabled={loadingHealth}
                  onClick={() => void fetchAiHealth()}
                  className="h-7 px-2.5 text-[11px] font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingHealth ? 'animate-spin' : ''}`} />
                  চেক
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {aiProvidersHealth.map((p) => {
                const isHealthy = p.status === 'healthy';
                const isCooldown = p.status === 'cooldown';
                return (
                  <span
                    key={p.id}
                    title={p.lastError || p.activeModel || p.model}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] border ${
                      isCooldown
                        ? 'bg-amber-50 text-amber-900 border-amber-200'
                        : isHealthy
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                    }`}
                  >
                    <span className="font-semibold">{p.id.toUpperCase()}</span>
                    <span className="opacity-80 truncate max-w-[140px]">
                      {p.activeModel || p.model}
                    </span>
                    {isCooldown && (
                      <span className="tabular-nums font-medium">
                        ({p.cooldownSeconds || 0}s বিরতি)
                      </span>
                    )}
                    {isHealthy && typeof p.lastLatencyMs === 'number' && (
                      <span className="tabular-nums opacity-80">
                        {Math.round(p.lastLatencyMs)}ms
                      </span>
                    )}
                    {!p.configured && <span>(বন্ধ)</span>}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick 1-click instruction snippets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={loadingDefaultTpl}
            onClick={handleLoadDefaultInstructionsToEditor}
            className="px-2.5 py-1 text-[11px] font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <FileText className="h-3 w-3" />
            {loadingDefaultTpl ? 'আনা হচ্ছে...' : 'সব বর্তমান নির্দেশনা বক্সে আনুন'}
          </button>
          {INSTRUCTION_SNIPPETS.map((snip) => (
            <button
              key={snip.label}
              type="button"
              onClick={() => {
                setParagraphText((prev) =>
                  prev.trim() ? `${prev.trim()}\n• ${snip.text}` : snip.text
                );
                setIsDirty(true);
                setStatusMsg(null);
              }}
              className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
            >
              {snip.label}
            </button>
          ))}
        </div>

        <textarea
          rows={11}
          value={paragraphText}
          onChange={(e) => {
            setParagraphText(e.target.value);
            setIsDirty(true);
            setStatusMsg(null);
          }}
          placeholder="এখানে লিখুন AI কীভাবে কাস্টমারের সাথে কথা বলবে, দাম-MOQ-ডেলিভারি নিয়ম কী হবে, কখন অর্ডার কনফার্ম করবে... (সব বর্তমান নির্দেশনা একসাথে দেখতে উপরের 'সব বর্তমান নির্দেশনা বক্সে আনুন' বাটনে ক্লিক করুন)"
          className="w-full p-3.5 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y leading-relaxed"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={resettingMemory}
              onClick={handleResetMemory}
              className="h-9 px-3.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-50 text-amber-900 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {resettingMemory ? 'রিসেট হচ্ছে...' : 'র‍্যাম চ্যাট ক্যাশ রিসেট'}
            </button>
            <span className="text-[11px] text-slate-500 tabular-nums">
              {paragraphText.length.toLocaleString('bn-BD')} / ১৬,০০০ অক্ষর
              {lastSavedAtLabel ? ` · আপডেট: ${lastSavedAtLabel}` : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingInstruction}
              onClick={handleSaveInstructionOnly}
              className="h-9 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {savingInstruction ? 'আপডেট হচ্ছে...' : 'আপডেট ও চালু করুন'}
            </button>
            <button
              type="button"
              disabled={parsingInstruction}
              onClick={handleParseKnowledge}
              className="h-9 px-4 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {parsingInstruction ? 'সাজানো হচ্ছে...' : 'প্যারাগ্রাফ সাজিয়ে পণ্য ও নিয়ম সেভ'}
            </button>
          </div>
        </div>
      </section>

      {/* 1.25 Smart Dynamic MOQ & Mixed Order Rule Builder */}
      <section className="bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 text-white rounded-xl p-5 space-y-4 border border-teal-500/30 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Scale className="h-4.5 w-4.5 text-teal-300" />
              স্মার্ট মিনিমাম অর্ডার (MOQ) ও মিক্সড অর্ডার নিয়ম
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              AI অটো-রিপ্লাই এবং ফ্লোটিং প্রোডাক্ট ক্যালকুলেটর—দুটোই সরাসরি এই নিয়মগুলো অনুসরণ করবে।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg bg-white/10 border border-white/15 text-xs font-medium text-white cursor-pointer">
              <input
                type="checkbox"
                checked={moqRuleEnabled}
                onChange={(e) => {
                  setMoqRuleEnabled(e.target.checked);
                  setAdvDirty(true);
                }}
                className="h-4 w-4 accent-teal-400 rounded"
              />
              {moqRuleEnabled ? 'নিয়ম চালু' : 'নিয়ম বন্ধ'}
            </label>
            <button
              type="button"
              disabled={savingAdv}
              onClick={() => void handleSaveAdvancedOptions()}
              className="h-9 px-4 bg-teal-400 hover:bg-teal-300 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {savingAdv ? 'সেভ হচ্ছে...' : 'MOQ নিয়ম সেভ করুন'}
            </button>
          </div>
        </div>

        <div className={`grid grid-cols-1 md:grid-cols-3 gap-3.5 ${moqRuleEnabled ? '' : 'opacity-60'}`}>
          {/* Rule 1: Default Minimum KG */}
          <div className="bg-white/5 border border-white/10 rounded-xl p-3.5 space-y-2.5">
            <label className="block text-xs font-semibold text-teal-200">
              ১. সাধারণ মিনিমাম কত কেজি নিতে হবে?
            </label>
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={moqDefaultMinKg}
              onChange={(e) => {
                setMoqDefaultMinKg(e.target.value);
                setAdvDirty(true);
              }}
              placeholder="0 = প্রোডাক্টের নিজস্ব MOQ"
              className="w-full h-10 px-3 bg-slate-950/70 border border-white/20 rounded-lg text-sm font-semibold text-white tabular-nums focus:outline-none focus:border-teal-400"
            />
            <div className="flex flex-wrap gap-1.5">
              {[0, 1, 2, 3, 5].map((val) => {
                const active = Number(moqDefaultMinKg) === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setMoqDefaultMinKg(String(val));
                      setAdvDirty(true);
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-teal-400 text-slate-950'
                        : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    {val === 0 ? 'প্রোডাক্ট অনুযায়ী' : `${val} কেজি`}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              প্রোডাক্টের নিজস্ব MOQ থাকলে সেটিই অগ্রাধিকার পাবে; না থাকলে এই মিনিমাম কেজি প্রযোজ্য হবে।
            </p>
          </div>

          {/* Rule 2: Mixed Order Weight Threshold */}
          <div className="bg-white/5 border border-white/10 rounded-xl p-3.5 space-y-2.5">
            <label className="block text-xs font-semibold text-teal-200">
              ২. মোট কত কেজি নিলে MOQ-এর কম নিতে পারবে?
            </label>
            <input
              type="number"
              min="0.5"
              max="200"
              step="0.5"
              value={moqMixedThresholdKg}
              onChange={(e) => {
                setMoqMixedThresholdKg(e.target.value);
                setAdvDirty(true);
              }}
              placeholder="যেমন: 10"
              className="w-full h-10 px-3 bg-slate-950/70 border border-white/20 rounded-lg text-sm font-semibold text-white tabular-nums focus:outline-none focus:border-teal-400"
            />
            <div className="flex flex-wrap gap-1.5">
              {[5, 8, 10, 12, 15, 20].map((val) => {
                const active = Number(moqMixedThresholdKg) === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setMoqMixedThresholdKg(String(val));
                      setAdvDirty(true);
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-teal-400 text-slate-950'
                        : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    {val} কেজি
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              একাধিক ওজনভিত্তিক প্রোডাক্ট মিলিয়ে এই ওজন হলে কম পরিমাণেও অর্ডার করা যাবে (লিটার আলাদা থাকবে)।
            </p>
          </div>

          {/* Rule 3: Flexible Ordering After X Distinct Products */}
          <div className="bg-white/5 border border-teal-400/30 rounded-xl p-3.5 space-y-2.5">
            <label className="block text-xs font-semibold text-teal-200">
              ৩. কতটির বেশি আলাদা প্রোডাক্ট নিলে ইচ্ছামতো কম-বেশি?
            </label>
            <input
              type="number"
              min="0"
              max="50"
              step="1"
              value={moqFreeAfterItemCount}
              onChange={(e) => {
                setMoqFreeAfterItemCount(e.target.value);
                setAdvDirty(true);
              }}
              placeholder="যেমন: 2 (অর্থাৎ ৩+ প্রোডাক্ট)"
              className="w-full h-10 px-3 bg-slate-950/70 border border-teal-400/40 rounded-lg text-sm font-semibold text-white tabular-nums focus:outline-none focus:border-teal-300"
            />
            <div className="flex flex-wrap gap-1.5">
              {[0, 1, 2, 3, 4].map((val) => {
                const active = Math.floor(Number(moqFreeAfterItemCount)) === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setMoqFreeAfterItemCount(String(val));
                      setAdvDirty(true);
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-teal-400 text-slate-950'
                        : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    {val === 0 ? 'বন্ধ' : `${val}টির বেশি`}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-teal-200/90 leading-relaxed">
              {Math.floor(Number(moqFreeAfterItemCount) || 0) > 0
                ? `সক্রিয়: সব মিলিয়ে ${Math.floor(Number(moqFreeAfterItemCount) || 0) + 1}টি বা তার বেশি আলাদা প্রোডাক্ট নিলে ইচ্ছামতো কম-বেশি পরিমাণে অর্ডার করা যাবে।`
                : 'বর্তমানে এই শর্তটি বন্ধ আছে (০ = বন্ধ)।'}
            </p>
          </div>
        </div>

        {/* Live Active Summary Strip */}
        <div className="px-3.5 py-2.5 rounded-lg bg-slate-950/50 border border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-200">
          <span>
            {moqRuleEnabled ? (
              <>
                সক্রিয় নিয়ম:{' '}
                <strong className="text-white">
                  {Number(moqDefaultMinKg) > 0
                    ? `ডিফল্ট মিনিমাম ${Number(moqDefaultMinKg)} কেজি`
                    : 'প্রতিটি প্রোডাক্টের নিজস্ব MOQ'}
                </strong>{' '}
                · মোট{' '}
                <strong className="text-teal-300">
                  {Math.max(0.5, Number(moqMixedThresholdKg) || 10)} কেজি+
                </strong>{' '}
                হলে ছাড়
                {Math.floor(Number(moqFreeAfterItemCount) || 0) > 0 && (
                  <>
                    {' '}
                    · সব মিলিয়ে{' '}
                    <strong className="text-teal-300">
                      {Math.floor(Number(moqFreeAfterItemCount) || 0)}টির বেশি (কমপক্ষে{' '}
                      {Math.floor(Number(moqFreeAfterItemCount) || 0) + 1}টি)
                    </strong>{' '}
                    আলাদা প্রোডাক্ট নিলে ইচ্ছামতো কম-বেশি
                  </>
                )}
              </>
            ) : (
              'MOQ নিয়ম বর্তমানে বন্ধ — কাস্টমার যেকোনো পরিমাণে অর্ডার করতে পারবে।'
            )}
          </span>
          {advDirty && (
            <span className="text-amber-300 font-medium">অসংরক্ষিত পরিবর্তন আছে — সেভ করুন</span>
          )}
        </div>
      </section>

      {/* 1.5 Dedicated Free-Form Delivery Policy Paragraph Editor & Upload */}
      <section className="bg-white border border-teal-200 rounded-xl p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Truck className="h-4.5 w-4.5 text-teal-700" />
              ডেলিভারি পলিসি (প্যারাগ্রাফ লিখে বা আপলোড করুন)
            </h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              আপনার ডেলিভারি চার্জ, ওজনভিত্তিক নিয়ম, ফ্রি ডেলিভারি শর্ত, সাব-আরবান/অগ্রিম পেমেন্ট বা সময় প্যারাগ্রাফ আকারে লিখুন বা .txt ফাইল আপলোড করুন। সেভ করলেই AI ও অটো-রিপ্লাই সরাসরি এই প্যারাগ্রাফ অনুযায়ী উত্তর দেওয়া শুরু করবে।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={deliveryFileInputRef}
              type="file"
              accept=".txt,.md,text/plain"
              onChange={(e) => void handleDeliveryFileUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => deliveryFileInputRef.current?.click()}
              className="h-8 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              .txt আপলোড
            </button>
            <button
              type="button"
              onClick={() => {
                setDeliveryParagraph(SAMPLE_DELIVERY_POLICY_PARAGRAPH);
                setDeliveryParaDirty(true);
                setErrorMsg(null);
              }}
              className="h-8 px-3 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
            >
              নমুনা বসান
            </button>
          </div>
        </div>

        <textarea
          rows={5}
          value={deliveryParagraph}
          onChange={(e) => {
            setDeliveryParagraph(e.target.value);
            setDeliveryParaDirty(true);
            setStatusMsg(null);
          }}
          placeholder="যেমন: ঢাকার ভেতরে ডেলিভারি চার্জ ৭০ টাকা, ঢাকার বাইরে ১৩০ টাকা। ০-২ কেজি ঢাকা ৭০ ও বাইরে ১৩০ টাকা। ২-৫ কেজি ঢাকা ১০০ ও বাইরে ১৬০ টাকা। ৩০০০ টাকা বা ১৫ কেজির বেশি অর্ডারে ডেলিভারি ফ্রি। ঢাকায় ২৪ ঘণ্টা ও বাইরে ২-৩ দিনে ডেলিভারি হয়।"
          className="w-full p-3.5 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y leading-relaxed"
        />

        {deliveryParagraph.trim() && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
            <p className="text-[11px] font-medium text-slate-600">
              প্যারাগ্রাফ থেকে অটো-শনাক্তকৃত হিসাব (এছাড়া পুরো প্যারাগ্রাফটি হুবহু AI রিপ্লাইতে ব্যবহৃত হবে):
            </p>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {parsedDeliveryPreview.insideDhaka !== null && (
                <span className="px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-800 tabular-nums">
                  ঢাকার ভেতরে: ৳{parsedDeliveryPreview.insideDhaka}
                </span>
              )}
              {parsedDeliveryPreview.outsideDhaka !== null && (
                <span className="px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-800 tabular-nums">
                  ঢাকার বাইরে: ৳{parsedDeliveryPreview.outsideDhaka}
                </span>
              )}
              {parsedDeliveryPreview.tiers.length > 0 && (
                <span className="px-2 py-0.5 bg-teal-50 border border-teal-200 rounded text-teal-800 tabular-nums">
                  ওজনভিত্তিক ধাপ: {parsedDeliveryPreview.tiers.length}টি
                </span>
              )}
              {parsedDeliveryPreview.freeMinWeightKg !== null && (
                <span className="px-2 py-0.5 bg-teal-50 border border-teal-200 rounded text-teal-800 tabular-nums">
                  ফ্রি ডেলিভারি: {parsedDeliveryPreview.freeMinWeightKg}+ কেজি
                </span>
              )}
              {parsedDeliveryPreview.freeMinAmount !== null && (
                <span className="px-2 py-0.5 bg-teal-50 border border-teal-200 rounded text-teal-800 tabular-nums">
                  ফ্রি ডেলিভারি: ৳{parsedDeliveryPreview.freeMinAmount}+
                </span>
              )}
              {parsedDeliveryPreview.deliveryTime && (
                <span className="px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-800">
                  সময়: {parsedDeliveryPreview.deliveryTime}
                </span>
              )}
              {parsedDeliveryPreview.insideDhaka === null &&
                parsedDeliveryPreview.outsideDhaka === null &&
                parsedDeliveryPreview.tiers.length === 0 &&
                parsedDeliveryPreview.freeMinWeightKg === null &&
                parsedDeliveryPreview.freeMinAmount === null &&
                !parsedDeliveryPreview.deliveryTime && (
                  <span className="text-slate-500">
                    সংখ্যাভিত্তিক রেট পাওয়া যায়নি, তবে সম্পূর্ণ প্যারাগ্রাফটি হুবহু কাস্টমার রিপ্লাইতে ব্যবহৃত হবে।
                  </span>
                )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-slate-500">
            {deliveryParaDirty
              ? 'অসংরক্ষিত পরিবর্তন আছে — সেভ করলেই চালু হবে।'
              : deliveryParagraph.trim()
                ? 'এই প্যারাগ্রাফটি এখন অটো-রিপ্লাইতে সক্রিয় আছে।'
                : 'বর্তমানে আলাদা ডেলিভারি প্যারাগ্রাফ নেই; নিচের ডিফল্ট নিয়ম চলছে।'}
          </span>
          <div className="flex items-center gap-2">
            {deliveryParagraph.trim() && (
              <button
                type="button"
                disabled={savingDeliveryPara}
                onClick={() => {
                  setDeliveryParagraph('');
                  setDeliveryParaDirty(true);
                }}
                className="h-9 px-3 bg-white hover:bg-red-50 border border-slate-200 text-red-700 text-xs font-medium rounded-lg cursor-pointer"
              >
                মুছুন
              </button>
            )}
            <button
              type="button"
              disabled={savingDeliveryPara}
              onClick={() => void handleApplyDeliveryParagraph()}
              className="h-9 px-4 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {savingDeliveryPara ? 'সেভ হচ্ছে...' : 'ডেলিভারি পলিসি সেভ ও চালু করুন'}
            </button>
          </div>
        </div>
      </section>

      {/* 1.25 Custom Delivery Charge Question Auto-Reply Templates (Product-Aware) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Truck className="h-4.5 w-4.5 text-teal-700" />
              ডেলিভারি চার্জ জিজ্ঞেস করলে কী উত্তর যাবে (প্রোডাক্ট অনুযায়ী)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              কাস্টমার “ডেলিভারি চার্জ কত?” জিজ্ঞেস করলে বট আগে দেখবে সে আগে কোন প্রোডাক্ট দেখছিল বা জানতে চেয়েছিল। সেই প্রোডাক্টে ফ্রি ডেলিভারি থাকলে ফ্রি উত্তর, আর সাধারণ প্রোডাক্ট হলে সাধারণ ডেলিভারি চার্জের উত্তর যাবে।
            </p>
          </div>
          <button
            type="button"
            disabled={savingDeliveryReply}
            onClick={() => void handleSaveDeliveryReplyTemplates()}
            className="h-9 px-4 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            {savingDeliveryReply ? 'সেভ হচ্ছে...' : 'ডেলিভারি রিপ্লাই সেভ করুন'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
          <span className="font-medium">ব্যবহারযোগ্য শর্টকাট (ক্লিক করলে সাধারণ বক্সে বসবে):</span>
          {[
            { tag: '{product}', hint: 'প্রোডাক্টের নাম' },
            { tag: '{inside}', hint: 'ঢাকার ভেতরে চার্জ' },
            { tag: '{outside}', hint: 'ঢাকার বাইরে চার্জ' },
            { tag: '{time}', hint: 'ডেলিভারি সময়' },
          ].map((chip) => (
            <button
              key={chip.tag}
              type="button"
              onClick={() => {
                setDeliveryStandardReply((prev) => (prev ? `${prev} ${chip.tag}` : chip.tag));
                setDeliveryReplyDirty(true);
              }}
              className="px-2 py-0.5 rounded border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 font-mono text-[10px] cursor-pointer"
              title={chip.hint}
            >
              {chip.tag} ({chip.hint})
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              সাধারণ প্রোডাক্ট / সাধারণ ডেলিভারি প্রশ্নের উত্তর
            </label>
            <textarea
              rows={3}
              value={deliveryStandardReply}
              onChange={(e) => {
                setDeliveryStandardReply(e.target.value);
                setDeliveryReplyDirty(true);
              }}
              placeholder="যেমন: ভাইয়া, {product}-এ ডেলিভারি চার্জ ঢাকার ভেতরে {inside}, ঢাকার বাইরে {outside}। সময় লাগে {time}।"
              className="w-full p-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y leading-relaxed"
            />
            <p className="text-[11px] text-slate-500">
              প্রিভিউ:{' '}
              <span className="text-slate-700">
                {renderDeliveryReplyTemplate(
                  deliveryStandardReply ||
                    'ভাইয়া, {product}-এ ডেলিভারি চার্জ ঢাকার ভেতরে {inside}, ঢাকার বাইরে {outside}। সময় লাগে {time}।',
                  {
                    productName: 'কাউনের চাল',
                    insideCharge: Number(policyForm.deliveryInsideDhaka) || 70,
                    outsideCharge: Number(policyForm.deliveryOutsideDhaka) || 130,
                    deliveryTime: policyForm.deliveryTime || '২–৩ কার্যদিবস',
                    isFree: false,
                  }
                )}
              </span>
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              ফ্রি ডেলিভারি প্রোডাক্ট দেখার পর উত্তর
            </label>
            <textarea
              rows={3}
              value={deliveryFreeReply}
              onChange={(e) => {
                setDeliveryFreeReply(e.target.value);
                setDeliveryReplyDirty(true);
              }}
              placeholder="যেমন: ভাইয়া, {product}-এ ডেলিভারি চার্জ সম্পূর্ণ ফ্রি! সময় লাগে {time}।"
              className="w-full p-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y leading-relaxed"
            />
            <p className="text-[11px] text-slate-500">
              প্রিভিউ:{' '}
              <span className="text-emerald-800">
                {renderDeliveryReplyTemplate(
                  deliveryFreeReply ||
                    'ভাইয়া, {product}-এ ডেলিভারি চার্জ সম্পূর্ণ ফ্রি! সময় লাগে {time}।',
                  {
                    productName: 'আমন ফুল ফাইবার লাল চাল',
                    insideCharge: 0,
                    outsideCharge: 0,
                    deliveryTime: policyForm.deliveryTime || '২–৩ কার্যদিবস',
                    isFree: true,
                  }
                )}
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* 1.5 Advanced Automation: Discount Escalation & Human Takeover Pause */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              অ্যাডভান্সড অটোমেশন (দাম কমানো ও হিউম্যান চ্যাট বিরতি)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              কাস্টমার দাম কমাতে চাইলে সরাসরি এডমিনকে জানানোর রিপ্লাই এবং আপনি নিজে চ্যাট করলে AI কতক্ষণ চুপ থাকবে তা ঠিক করুন।
            </p>
          </div>
          <button
            type="button"
            disabled={savingAdv}
            onClick={() => void handleSaveAdvancedOptions()}
            className="h-9 px-4 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            {savingAdv ? 'সেভ হচ্ছে...' : 'অ্যাডভান্সড অপশন সেভ করুন'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={advDiscountEnabled}
                onChange={(e) => {
                  setAdvDiscountEnabled(e.target.checked);
                  setAdvDirty(true);
                }}
                className="h-4 w-4 accent-teal-700 rounded"
              />
              দাম কমানো বা পাইকারি প্রশ্নে সরাসরি এডমিন রিপ্লাই চালু রাখুন
            </label>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              চালু থাকলে “দাম কমান”, “ডিসকাউন্ট”, “কম হবে?” ইত্যাদি মেসেজে AI নিজে দামাদামি করবে না — নিচের রিপ্লাই দিয়ে এডমিনকে নোটিফিকেশন পাঠাবে।
            </p>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer pt-2">
              <input
                type="checkbox"
                checked={advAutoRename}
                onChange={(e) => {
                  setAdvAutoRename(e.target.checked);
                  setAdvDirty(true);
                }}
                className="h-4 w-4 accent-teal-700 rounded"
              />
              চ্যাটে নাম দিলে WhatsApp নাম পরিবর্তন করে আসল নাম সংরক্ষণ করুন
            </label>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              প্রথমে কাস্টমারের WhatsApp নাম সেভ থাকবে; পরে চ্যাটে নিজের নাম দিলে (যেমন “আমার নাম রফিকুল ইসলাম”) আসল নামটি আপডেট হয়ে যাবে এবং পুরোনো WhatsApp নামও রেফারেন্স হিসেবে থাকবে।
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              আপনি নিজে চ্যাট করলে ওই কাস্টমারের AI বিরতি সময়
            </label>
            <select
              value={advPauseMinutes}
              onChange={(e) => {
                setAdvPauseMinutes(Number(e.target.value) as AutoPauseMinutes);
                setAdvDirty(true);
              }}
              className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-teal-600"
            >
              <option value={0}>বন্ধ (স্বয়ংক্রিয় বিরতি নয়)</option>
              <option value={15}>১৫ মিনিট বিরতি</option>
              <option value={30}>৩০ মিনিট বিরতি (প্রস্তাবিত)</option>
              <option value={60}>১ ঘণ্টা বিরতি</option>
              <option value={120}>২ ঘণ্টা বিরতি</option>
              <option value={1440}>২৪ ঘণ্টা বিরতি</option>
            </select>
            <p className="text-[11px] text-slate-500">
              Meta Business Suite-এ আপনি রিপ্লাই দিলে স্বয়ংক্রিয়ভাবে AI বিরতিতে চলে যাবে। যেকোনো সময় CRM বা লগ ট্যাব থেকেও ম্যানুয়ালি চালু/বন্ধ করতে পারবেন।
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              দাম কমানো / ডিসকাউন্ট প্রশ্নে অটো-রিপ্লাই
            </label>
            <textarea
              rows={2}
              value={advDiscountReply}
              onChange={(e) => {
                setAdvDiscountReply(e.target.value);
                setAdvDirty(true);
              }}
              className="w-full p-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y leading-relaxed"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              পাইকারি / হোলসেল প্রশ্নে অটো-রিপ্লাই
            </label>
            <textarea
              rows={2}
              value={advWholesaleReply}
              onChange={(e) => {
                setAdvWholesaleReply(e.target.value);
                setAdvDirty(true);
              }}
              className="w-full p-2.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600 resize-y leading-relaxed"
            />
          </div>
        </div>
      </section>

      {/* 2. Delivery Charge, Payment & Behavior Policy Form */}
      <form
        onSubmit={handleSaveAllPolicyAndInstruction}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Truck className="h-4.5 w-4.5 text-teal-700" />
              ডেলিভারি চার্জ, পেমেন্ট ও অটো-রিপ্লাই পলিসি
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              অর্ডারের ইনভয়েস, কাস্টমার রিপ্লাই ও কুরিয়ার চার্জ সরাসরি এই সেটিংস থেকে হিসাব হয়।
            </p>
          </div>
          <button
            type="submit"
            disabled={savingPolicy}
            className="h-9 px-4 bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Save className="h-4 w-4" />
            {savingPolicy ? 'সেভ হচ্ছে...' : 'সব পলিসি ও নির্দেশনা সেভ করুন'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">দোকানের নাম</label>
            <input
              type="text"
              value={policyForm.shopName}
              onChange={(e) => {
                setPolicyForm({ ...policyForm, shopName: e.target.value });
                setIsPolicyDirty(true);
              }}
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              ডেলিভারি চার্জ — ঢাকার ভেতরে (৳)
            </label>
            <input
              type="number"
              min="0"
              value={policyForm.deliveryInsideDhaka}
              onChange={(e) => {
                setPolicyForm({ ...policyForm, deliveryInsideDhaka: e.target.value });
                setIsPolicyDirty(true);
              }}
              className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              ডেলিভারি চার্জ — ঢাকার বাইরে (৳)
            </label>
            <input
              type="number"
              min="0"
              value={policyForm.deliveryOutsideDhaka}
              onChange={(e) => {
                setPolicyForm({ ...policyForm, deliveryOutsideDhaka: e.target.value });
                setIsPolicyDirty(true);
              }}
              className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">ডেলিভারি সময়</label>
            <input
              type="text"
              value={policyForm.deliveryTime}
              onChange={(e) => {
                setPolicyForm({ ...policyForm, deliveryTime: e.target.value });
                setIsPolicyDirty(true);
              }}
              placeholder="যেমন: ঢাকায় ২৪ ঘণ্টা, বাইরে ২-৩ দিন"
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">পেমেন্ট পদ্ধতি</label>
            <input
              type="text"
              value={policyForm.paymentMethods}
              onChange={(e) => {
                setPolicyForm({ ...policyForm, paymentMethods: e.target.value });
                setIsPolicyDirty(true);
              }}
              placeholder="যেমন: ক্যাশ অন ডেলিভারি, বিকাশ, নগদ"
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              হটলাইন / WhatsApp নম্বর (অটো-ইংরেজি)
            </label>
            <input
              type="text"
              value={policyForm.orderPhone}
              onChange={(e) => {
                setPolicyForm({ ...policyForm, orderPhone: e.target.value });
                setIsPolicyDirty(true);
              }}
              placeholder="০১৮৫৫৬৬৩৮৪৫ বা 01855663845"
              className="w-full h-10 px-3 text-sm tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
            {hotLinePreview && hotLinePreview !== policyForm.orderPhone.trim() && (
              <p className="text-[11px] text-teal-700 mt-1 tabular-nums">
                সেভ হবে ইংরেজি ফরম্যাটে: <strong>{hotLinePreview}</strong>
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-1">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              AI উত্তরের ধরন (Tone)
            </label>
            <select
              value={policyForm.replyTone}
              onChange={(e) => {
                setPolicyForm({
                  ...policyForm,
                  replyTone: e.target.value as StoreSettings['replyTone'],
                });
                setIsPolicyDirty(true);
              }}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            >
              <option value="friendly">বন্ধুত্বপূর্ণ ও স্বাভাবিক বাংলা</option>
              <option value="formal">মার্জিত ও সম্মানজনক বাংলা</option>
              <option value="concise">অত্যন্ত সংক্ষিপ্ত (১–২ লাইন)</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              সংক্ষিপ্ত ফলব্যাক নির্দেশনা (অতিরিক্ত আচরণবিধি)
            </label>
            <input
              type="text"
              value={policyForm.fallbackInstruction}
              onChange={(e) => {
                setPolicyForm({ ...policyForm, fallbackInstruction: e.target.value });
                setIsPolicyDirty(true);
              }}
              placeholder="যেমন: অজানা প্রশ্নের উত্তর বানাবেন না; আমাদের হটলাইনে যোগাযোগ করতে বলুন।"
              className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
          </div>
        </div>

        {/* Weight-Based Delivery Charge Tiers Builder */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-xs sm:text-sm font-semibold text-slate-900">
                ওজনভিত্তিক ডেলিভারি চার্জ নিয়ম (কেজি অনুযায়ী কন্ডিশন)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                যেমন: ০–২ কেজি হলে ঢাকা ৳৭০, বাইরে ৳১৩০; ২.০১–৫ কেজি হলে ঢাকা ৳১০০, বাইরে ৳১৬০। প্রোডাক্ট ট্যাবে যেগুলো &quot;ফ্রি ডেলিভারি&quot; চালু থাকবে, সেগুলোতে সর্বদা চার্জ ৳০ হবে।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {deliveryTiers.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDeliveryTiers([
                      { id: `t-${Date.now()}-1`, minKg: 0, maxKg: 2, insideDhaka: 70, outsideDhaka: 130 },
                      { id: `t-${Date.now()}-2`, minKg: 2.01, maxKg: 5, insideDhaka: 100, outsideDhaka: 160 },
                      { id: `t-${Date.now()}-3`, minKg: 5.01, maxKg: null, insideDhaka: 140, outsideDhaka: 200 },
                    ]);
                    setIsDirty(true);
                    setIsPolicyDirty(true);
                  }}
                  className="h-8 px-2.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-medium rounded-md cursor-pointer"
                >
                  নমুনা নিয়ম লোড
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const lastMax = deliveryTiers.length > 0 ? deliveryTiers[deliveryTiers.length - 1].maxKg : 0;
                  const nextMin = lastMax !== null ? Number((lastMax + 0.01).toFixed(2)) : 0;
                  setDeliveryTiers([
                    ...deliveryTiers,
                    {
                      id: `t-${Date.now()}`,
                      minKg: nextMin,
                      maxKg: null,
                      insideDhaka: Number(policyForm.deliveryInsideDhaka) || 70,
                      outsideDhaka: Number(policyForm.deliveryOutsideDhaka) || 130,
                    },
                  ]);
                  setIsDirty(true);
                  setIsPolicyDirty(true);
                }}
                className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                নতুন ধাপ যোগ
              </button>
            </div>
          </div>

          {deliveryTiers.length > 0 && (
            <div className="space-y-2">
              <div className="hidden sm:grid grid-cols-12 gap-2 px-1 text-[11px] font-medium text-slate-500">
                <span className="col-span-2">সর্বনিম্ন (কেজি)</span>
                <span className="col-span-3">সর্বোচ্চ (খালি = বা বেশি)</span>
                <span className="col-span-3">ঢাকার ভেতরে (৳)</span>
                <span className="col-span-3">ঢাকার বাইরে (৳)</span>
                <span className="col-span-1 text-right">মুছুন</span>
              </div>
              {deliveryTiers.map((tier, idx) => (
                <div
                  key={tier.id || idx}
                  className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center p-2 sm:p-0 bg-white sm:bg-transparent border sm:border-0 border-slate-200 rounded-lg"
                >
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={tier.minKg}
                    onChange={(e) => {
                      const next = [...deliveryTiers];
                      next[idx] = { ...next[idx], minKg: Number(e.target.value) || 0 };
                      setDeliveryTiers(next);
                      setIsDirty(true);
                      setIsPolicyDirty(true);
                    }}
                    placeholder="0"
                    className="sm:col-span-2 h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={tier.maxKg === null ? '' : tier.maxKg}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      const next = [...deliveryTiers];
                      next[idx] = { ...next[idx], maxKg: raw === '' ? null : Number(raw) || 0 };
                      setDeliveryTiers(next);
                      setIsDirty(true);
                      setIsPolicyDirty(true);
                    }}
                    placeholder="খালি = বা তার বেশি"
                    className="sm:col-span-3 h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                  />
                  <input
                    type="number"
                    min="0"
                    value={tier.insideDhaka}
                    onChange={(e) => {
                      const next = [...deliveryTiers];
                      next[idx] = { ...next[idx], insideDhaka: Number(e.target.value) || 0 };
                      setDeliveryTiers(next);
                      setIsDirty(true);
                      setIsPolicyDirty(true);
                    }}
                    placeholder="ঢাকা (৳)"
                    className="sm:col-span-3 h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                  />
                  <input
                    type="number"
                    min="0"
                    value={tier.outsideDhaka}
                    onChange={(e) => {
                      const next = [...deliveryTiers];
                      next[idx] = { ...next[idx], outsideDhaka: Number(e.target.value) || 0 };
                      setDeliveryTiers(next);
                      setIsDirty(true);
                      setIsPolicyDirty(true);
                    }}
                    placeholder="বাইরে (৳)"
                    className="sm:col-span-3 h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setDeliveryTiers(deliveryTiers.filter((_, i) => i !== idx));
                      setIsDirty(true);
                      setIsPolicyDirty(true);
                    }}
                    aria-label="ধাপ মুছে ফেলুন"
                    className="col-span-2 sm:col-span-1 h-9 flex items-center justify-center text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                সর্বনিম্ন কত কেজিতে ফ্রি ডেলিভারি? (ঐচ্ছিক)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={freeMinWeightKg}
                onChange={(e) => {
                  setFreeMinWeightKg(e.target.value);
                  setIsDirty(true);
                  setIsPolicyDirty(true);
                }}
                placeholder="যেমন: 15 (খালি রাখলে বন্ধ)"
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                সর্বনিম্ন কত টাকার অর্ডারে ফ্রি ডেলিভারি? (ঐচ্ছিক)
              </label>
              <input
                type="number"
                min="0"
                value={freeMinAmount}
                onChange={(e) => {
                  setFreeMinAmount(e.target.value);
                  setIsDirty(true);
                  setIsPolicyDirty(true);
                }}
                placeholder="যেমন: 3000 (খালি রাখলে বন্ধ)"
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-md tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-2 text-xs sm:text-sm text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={policyForm.autoReplyEnabled}
              onChange={(e) => {
                setPolicyForm({ ...policyForm, autoReplyEnabled: e.target.checked });
                setIsPolicyDirty(true);
              }}
              className="h-4 w-4 accent-teal-700 rounded"
            />
            <span>অটো-রিপ্লাই চালু রাখুন</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={policyForm.zeroTokenEnabled}
              onChange={(e) => {
                setPolicyForm({ ...policyForm, zeroTokenEnabled: e.target.checked });
                setIsPolicyDirty(true);
              }}
              className="h-4 w-4 accent-teal-700 rounded"
            />
            <span>জিরো-টোকেন দ্রুত উত্তর (লিস্ট/দাম/FAQ/ট্র্যাকিং)</span>
          </label>
        </div>
      </form>

      {/* 3. Live AI Smart Brain Tester (Product, MOQ & Messy Bangla Phone Normalizer) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <FlaskConical className="h-4.5 w-4.5 text-teal-700" />
              AI স্মার্ট ব্রেইন টেস্টার (পণ্য, MOQ ও বাংলা ফোন কনভার্টার)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              কাস্টমার বাংলা বা এলোমেলোভাবে ফোন নাম্বার ও অর্ডার লিখলে সিস্টেম কীভাবে ইংরেজি নম্বরে রূপান্তর করে ও সঠিক হিসাব দেয়—তা এখানে যাচাই করুন।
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
            placeholder="যেমন: আমন ফুল চাল ৫ কেজি, +৮৮০ ১৮৫৫-৬৬৩৮৪৫ মিরপুর ঢাকা"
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
                  <span>
                    যোগ্য ওজন: <strong className="text-slate-900">{debugResult.eligibleWeightKg} কেজি</strong>
                  </span>
                  {debugResult.oilLiters > 0 && (
                    <span>
                      সরিষার তেল (আলাদা):{' '}
                      <strong className="text-amber-800">{debugResult.oilLiters} লিটার</strong>
                    </span>
                  )}
                  <span>
                    সাবটোটাল:{' '}
                    <strong className="text-teal-800">
                      ৳{debugResult.subtotal.toLocaleString('en-US')}
                    </strong>
                  </span>
                  {debugResult.deliveryChargeInside !== null &&
                    debugResult.deliveryChargeInside !== undefined && (
                      <span>
                        ডেলিভারি:{' '}
                        {debugResult.deliveryIsFree ? (
                          <strong className="text-emerald-700">
                            ফ্রি (৳0{debugResult.deliveryReasonLabel ? ` · ${debugResult.deliveryReasonLabel}` : ''})
                          </strong>
                        ) : (
                          <strong className="text-slate-900">
                            ঢাকা ৳{debugResult.deliveryChargeInside}, বাইরে ৳{debugResult.deliveryChargeOutside}
                          </strong>
                        )}
                      </span>
                    )}
                </div>
              )}
            </div>

            {debugResult.normalizedPhone && (
              <div className="flex flex-wrap items-center gap-2 p-2.5 bg-white border border-teal-200 rounded-md text-xs text-slate-700">
                <PhoneCall className="h-4 w-4 text-teal-700 shrink-0" />
                <span>কুরিয়ার-রেডি ইংরেজি নম্বর:</span>
                <strong className="font-mono text-teal-800 tabular-nums">
                  {debugResult.normalizedPhone}
                </strong>
                {debugResult.cleanedAddressPreview && (
                  <span className="text-slate-500 truncate">
                    · ক্লিন টেক্সট: {debugResult.cleanedAddressPreview}
                  </span>
                )}
              </div>
            )}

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

      {/* 4. Clear Guide: How the Smart System Operates */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4.5 w-4.5 text-teal-700" />
          <h2 className="text-base font-semibold text-slate-900">
            সম্পূর্ণ সিস্টেম কীভাবে অটোমেটিক কাজ করে
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {HOW_IT_WORKS_ITEMS.map((item) => (
            <div
              key={item.title}
              className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1"
            >
              <p className="text-xs font-semibold text-slate-900">{item.title}</p>
              <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
