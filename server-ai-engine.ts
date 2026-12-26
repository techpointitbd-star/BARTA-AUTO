import type {
  AiProviderId,
  AiProviderStatus,
  Order,
  Product,
  StoreSettings,
} from './src/types';

export function getAiProvidersStatus(): AiProviderStatus[] {
  return [
    {
      id: 'gemini',
      label: 'Google Gemini (প্রধান)',
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      model: 'gemini-3.5-flash-lite',
    },
    {
      id: 'openrouter',
      label: 'OpenRouter (ফ্রি/ব্যাকআপ)',
      configured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      model: process.env.OPENROUTER_MODEL?.trim() || 'google/gemini-2.0-flash-lite-001',
    },
    {
      id: 'groq',
      label: 'Groq Llama (অতি দ্রুত)',
      configured: Boolean(process.env.GROQ_API_KEY?.trim()),
      model: process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
    },
    {
      id: 'openai',
      label: 'OpenAI GPT',
      configured: Boolean(process.env.OPENAI_API_KEY?.trim()),
      model: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
    },
    {
      id: 'deepseek',
      label: 'DeepSeek',
      configured: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
      model: process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat',
    },
  ];
}

export function bnDigitsToAscii(input: string): string {
  const map: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  return input.replace(/[০-৯]/g, (d) => map[d] || d);
}

export function detectCancelRequest(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return /(ক্যানসেল|ক্যান্সেল|বাতিল|নিব\s*না|নেব\s*না|লাগবে\s*না|চাই\s*না|বাদ\s*দিন|বাদ\s*দেন|অর্ডার.*বন্ধ|cancel\s*(order|it|please|koren|kore)?|don'?t\s*want|no\s*need|nibona|nebona|lagbe\s*na|bad\s*den|chai\s*na)/i.test(
    lower
  );
}

export function detectQuantityChange(text: string): number | null {
  const ascii = bnDigitsToAscii(text || '').toLowerCase();
  // Match explicit correction like "5 kg na 3 kg", "3 ta kore den", "change kore 2 kg", "update to 4"
  const replaceMatch = ascii.match(
    /(?:না|na|নয়|noy|বদলে|bodole|পরিবর্তে|instead|change\s*(?:to|kore)?|update\s*(?:to|kore)?|make\s*it)\s*[^\d]{0,12}(\d{1,2})\s*(?:কেজি|kg|পিস|pcs|pc|টা|টি|ta|ti|বক্স|box|বোতল|bottle|জোড়া|pair|ডজন)?/i
  );
  if (replaceMatch) {
    const qty = Number(replaceMatch[1]);
    if (Number.isInteger(qty) && qty >= 1 && qty <= 99) return qty;
  }

  // Match "3 কেজি নিব" / "2 ta kore den" when user explicitly mentions updating order
  if (/(চেঞ্জ|বদল|আপডেট|পরিবর্তন|করে\s*দেন|করে\s*দিন|change|update|modify|edit|kore\s*den|kore\s*din|নতুন\s*করে)/i.test(ascii)) {
    const qtyMatch = ascii.match(
      /(\d{1,2})\s*(?:কেজি|kg|পিস|pcs|pc|টা|টি|ta|ti|বক্স|box|বোতল|bottle|জোড়া|pair)/i
    );
    if (qtyMatch) {
      const qty = Number(qtyMatch[1]);
      if (Number.isInteger(qty) && qty >= 1 && qty <= 99) return qty;
    }
  }
  return null;
}

export function formatSpacedCatalogReply(products: Product[], settings: StoreSettings): string {
  if (products.length === 0) {
    return `${settings.shopName}-এ এখন কোনো প্রোডাক্ট যুক্ত নেই।`;
  }
  const items = products.slice(0, 12).map((p, idx) => {
    const stockText = p.inStock && p.stock > 0 ? 'স্টকে আছে' : 'স্টক আউট';
    return `${idx + 1}. ${p.name}\n   দাম: ৳${p.price} | ${stockText}`;
  });
  return [
    `আমাদের বর্তমান প্রোডাক্ট ও দাম:`,
    '',
    items.join('\n\n'),
    '',
    `ডেলিভারি চার্জ: ঢাকার ভেতরে ৳${settings.deliveryInsideDhaka}, বাইরে ৳${settings.deliveryOutsideDhaka}।`,
    'অর্ডার করতে পণ্যের নাম, পরিমাণ, ঠিকানা ও মোবাইল নম্বর দিন।',
  ].join('\n');
}

function formatSingleProductReply(p: Product, settings: StoreSettings): string {
  const stockText = p.inStock && p.stock > 0 ? `স্টকে আছে (${p.stock}টি)` : 'বর্তমানে স্টক আউট';
  const lines = [
    p.name,
    `দাম: ৳${p.price}`,
    `স্ট্যাটাস: ${stockText}`,
    p.variants ? `ভ্যারিয়েন্ট: ${p.variants}` : '',
    p.shortDescription ? `বিবরণ: ${p.shortDescription}` : '',
    '',
    `ডেলিভারি: ঢাকার ভেতরে ৳${settings.deliveryInsideDhaka}, বাইরে ৳${settings.deliveryOutsideDhaka} (${settings.deliveryTime})`,
    'অর্ডার করতে আপনার নাম, ঠিকানা ও মোবাইল নম্বর দিন।',
  ].filter((l, i, arr) => (l === '' ? i > 0 && arr[i - 1] !== '' : true));
  return lines.join('\n');
}

const ORDER_STATUS_BN: Record<Order['status'], string> = {
  pending: 'নতুন / পেন্ডিং (কনফার্মের অপেক্ষায়)',
  confirmed: 'কনফার্মড',
  shipped: 'কুরিয়ারে পাঠানো হয়েছে / পথে আছে',
  delivered: 'ডেলিভার্ড',
  cancelled: 'বাতিল',
};

export interface LocalReplyMatch {
  reply: string;
  matchedProductId: string | null;
  matchedProductName: string | null;
  intent: string;
}

export function tryLocalZeroTokenReply(params: {
  message: string;
  products: Product[];
  settings: StoreSettings;
  customerOrders: Order[];
  alreadyGreeted: boolean;
}): LocalReplyMatch | null {
  const { message, products, settings, customerOrders, alreadyGreeted } = params;
  if (settings.zeroTokenEnabled === false) return null;

  const raw = (message || '').trim();
  if (!raw || raw.length > 260) return null;
  const lower = raw.toLowerCase();

  // Do NOT intercept messages with a phone number (likely ordering!), cancel requests, quantity updates, or bargaining/wholesale
  if (/01[3-9]\d{8}/.test(raw.replace(/[\s-]/g, ''))) return null;
  if (detectCancelRequest(raw)) return null;
  if (detectQuantityChange(raw) !== null) return null;
  if (/(কমান|ডিসকাউন্ট|discount|দামাদামি|দরদাম|হোলসেল|পাইকারি|wholesale|paikari|bulk|কম\s*দাম|kom\s*dam|last\s*price)/i.test(lower)) {
    return null;
  }
  // Do NOT intercept explicit order-placement intent containing address keywords
  if (/(অর্ডার\s*(করব|করতে|কনফার্ম|নিব)|order\s*(confirm|korbo|korte)|ঠিকানা|address)/i.test(lower)) {
    return null;
  }

  // 1. Custom Merchant Quick-Reply FAQs (highest priority, 0 AI tokens)
  const rules = Array.isArray(settings.quickReplies) ? settings.quickReplies : [];
  for (const rule of rules) {
    if (!rule.enabled || !rule.keywords?.trim() || !rule.reply?.trim()) continue;
    const tokens = rule.keywords
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 2);
    if (tokens.some((t) => lower.includes(t))) {
      return {
        reply: rule.reply.trim(),
        matchedProductId: null,
        matchedProductName: null,
        intent: 'অটো FAQ (০ টোকেন)',
      };
    }
  }

  // 2. Order status / tracking check (0 AI tokens)
  const orderCodeMatch = raw.match(/ORD-\d+/i);
  if (
    orderCodeMatch ||
    /(আমার\s*অর্ডার|অর্ডারের?\s*(অবস্থা|স্ট্যাটাস|আপডেট)|কোথায়\s*আছে|ট্র্যাকিং|tracking|kobe\s*pabo|amar\s*order)/i.test(
      lower
    )
  ) {
    const target = orderCodeMatch
      ? customerOrders.find((o) => o.orderCode.toUpperCase() === orderCodeMatch[0].toUpperCase())
      : customerOrders[0];
    if (target) {
      const lines = [
        `আপনার অর্ডারের সর্বশেষ তথ্য:`,
        '',
        `অর্ডার নং: ${target.orderCode}`,
        `স্ট্যাটাস: ${ORDER_STATUS_BN[target.status]}`,
        `পণ্য: ${target.productName} (${target.quantity}টি)`,
        `মোট বিল: ৳${target.totalAmount}`,
        target.courierName ? `কুরিয়ার: ${target.courierName}` : '',
        target.trackingCode ? `ট্র্যাকিং কোড: ${target.trackingCode}` : '',
        target.courierStatus ? `আপডেট: ${target.courierStatus}` : '',
      ].filter((l, i, arr) => (l === '' ? i > 0 && arr[i - 1] !== '' : true));
      return {
        reply: lines.join('\n'),
        matchedProductId: target.productId,
        matchedProductName: target.productName,
        intent: 'অর্ডার ট্র্যাকিং (০ টোকেন)',
      };
    }
  }

  // 3. Simple pure greeting (only when message is purely a greeting)
  if (
    /^(hi+|hello+|hey+|hlw|assalamu?\s*alaikum|salam|আসসালামু\s*আলাইকুম|সালাম|হ্যালো|হাই|হেলো|কেমন\s*আছেন)[!.,?\s।]*$/i.test(
      raw
    )
  ) {
    if (alreadyGreeted) {
      return {
        reply: 'জি, বলুন — কোন প্রোডাক্ট সম্পর্কে জানতে চান বা অর্ডার করবেন?',
        matchedProductId: null,
        matchedProductName: null,
        intent: 'সাধারণ প্রশ্ন (০ টোকেন)',
      };
    }
    const isSalam = /(salam|salaam|আসসালামু|সালাম)/i.test(raw);
    return {
      reply: isSalam
        ? 'ওয়ালাইকুম আসসালাম! কোন প্রোডাক্টের দাম বা তথ্য জানতে চান?'
        : `হ্যালো! ${settings.shopName}-এ কোন প্রোডাক্ট সম্পর্কে জানতে চান?`,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'অভিবাদন (০ টোকেন)',
    };
  }

  // 4. Full catalog / price list request
  if (
    /(সব\s*প্রোডাক্ট|প্রোডাক্ট\s*লিস্ট|লিস্ট\s*দেন|দামের?\s*তালিকা|ক্যাটালগ|কি\s*কি\s*আছে|কি\s*কি\s*পণ্য|price\s*list|catalog|all\s*products?|list\s*den|ki\s*ki\s*ache)/i.test(
      lower
    )
  ) {
    return {
      reply: formatSpacedCatalogReply(products, settings),
      matchedProductId: null,
      matchedProductName: null,
      intent: 'প্রোডাক্ট লিস্ট (০ টোকেন)',
    };
  }

  // 5. Specific product name / SKU lookup (requires distinctive word match)
  const isPriceOrStockQuery =
    /(দাম|প্রাইস|কত|price|dam|koto|স্টক|আছে|stock|ache|available|বিস্তারিত|ডিটেইল|details)/i.test(
      lower
    );
  if (isPriceOrStockQuery && products.length > 0) {
    let bestProduct: Product | null = null;
    let bestScore = 0;
    for (const p of products) {
      let score = 0;
      const pNameLower = p.name.toLowerCase();
      if (p.sku && lower.includes(p.sku.toLowerCase())) score += 10;
      if (lower.includes(pNameLower)) score += 10;
      const words = pNameLower
        .split(/[\s\-_|/]+/)
        .filter((w) => w.length >= 3 && !['pro', 'lite', 'new', 'and', 'for'].includes(w));
      for (const w of words) {
        if (lower.includes(w)) score += 3;
      }
      if (score > bestScore) {
        bestScore = score;
        bestProduct = p;
      }
    }
    if (bestProduct && bestScore >= 3) {
      return {
        reply: formatSingleProductReply(bestProduct, settings),
        matchedProductId: bestProduct.id,
        matchedProductName: bestProduct.name,
        intent: 'দাম ও স্টক (০ টোকেন)',
      };
    }
  }

  // 6. Delivery charge / time / payment / phone number
  if (/(ডেলিভারি\s*(চার্জ|ফি|খরচ|কত|সময়)|delivery\s*(charge|fee|cost|time)|ঢাকার\s*(ভেতরে|বাইরে)|কবে\s*পাব)/i.test(lower)) {
    return {
      reply: [
        'ডেলিভারি চার্জ ও সময়:',
        `• ঢাকার ভেতরে: ৳${settings.deliveryInsideDhaka}`,
        `• ঢাকার বাইরে: ৳${settings.deliveryOutsideDhaka}`,
        `• সময়: ${settings.deliveryTime}`,
      ].join('\n'),
      matchedProductId: null,
      matchedProductName: null,
      intent: 'ডেলিভারি তথ্য (০ টোকেন)',
    };
  }

  if (/(পেমেন্ট|বিকাশ|নগদ|ক্যাশ\s*অন|payment|bkash|nagad|cod|cash\s*on)/i.test(lower)) {
    return {
      reply: `পেমেন্ট পদ্ধতি: ${settings.paymentMethods}।`,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'পেমেন্ট তথ্য (০ টোকেন)',
    };
  }

  if (/(ফোন\s*নম্বর|নাম্বার\s*দেন|কল\s*করব|phone\s*number|contact\s*number|number\s*den)/i.test(lower)) {
    return {
      reply: `আমাদের যোগাযোগের নম্বর: ${settings.orderPhone}।`,
      matchedProductId: null,
      matchedProductName: null,
      intent: 'যোগাযোগ তথ্য (০ টোকেন)',
    };
  }

  return null;
}

export async function callOpenAiCompatibleProvider(params: {
  provider: Exclude<AiProviderId, 'gemini'>;
  systemInstruction: string;
  userMessage: string;
}): Promise<string> {
  const { provider, systemInstruction, userMessage } = params;
  const config: Record<
    Exclude<AiProviderId, 'gemini'>,
    { apiKey: string | undefined; endpoint: string; model: string }
  > = {
    openrouter: {
      apiKey: process.env.OPENROUTER_API_KEY?.trim(),
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      model: process.env.OPENROUTER_MODEL?.trim() || 'google/gemini-2.0-flash-lite-001',
    },
    groq: {
      apiKey: process.env.GROQ_API_KEY?.trim(),
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      model: process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
    },
    openai: {
      apiKey: process.env.OPENAI_API_KEY?.trim(),
      endpoint: 'https://api.openai.com/v1/chat/completions',
      model: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
    },
    deepseek: {
      apiKey: process.env.DEEPSEEK_API_KEY?.trim(),
      endpoint: 'https://api.deepseek.com/chat/completions',
      model: process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat',
    },
  };

  const target = config[provider];
  if (!target.apiKey) {
    throw new Error(`${provider} API key not configured`);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const resp = await fetch(target.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${target.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: target.model,
        temperature: 0.3,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `${systemInstruction}\n\nIMPORTANT: Return ONLY valid JSON with keys: reply (string), matchedProductId (string|null), matchedProductName (string|null), intent (string), escalationCategory ("none"|"discount"|"wholesale"|"both"|"cancel_request"), orderDraft ({action:"none"|"create"|"modify"|"cancel_request", shouldCreateOrder:boolean, targetOrderCode:string|null, customerName:string|null, phone:string|null, address:string|null, quantity:number|null, deliveryArea:"inside_dhaka"|"outside_dhaka"|"unknown", cancelReason:string|null}|null).`,
          },
          { role: 'user', content: userMessage },
        ],
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`${provider} HTTP ${resp.status}: ${errBody.slice(0, 140)}`);
    }
    const data = (await resp.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error(`${provider} returned empty reply`);
    return content;
  } finally {
    clearTimeout(timer);
  }
}
