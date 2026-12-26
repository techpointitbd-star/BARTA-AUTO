import type { Escalation, Order, OrderItem, OrderStatus } from '../types';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'নতুন / পেন্ডিং',
  confirmed: 'কনফার্মড',
  shipped: 'কুরিয়ারে / পথে',
  delivered: 'ডেলিভার্ড',
  cancelled: 'বাতিল',
};

export function normalizeBdPhone(phone: string): string {
  const digits = (phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('880') && digits.length >= 13) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits;
}

export function buildTelUrl(phone: string): string {
  const digits = (phone || '').replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : '';
}

export function getEffectiveOrderItems(order: Order): OrderItem[] {
  if (Array.isArray(order.items) && order.items.length > 0) {
    return order.items;
  }
  return [
    {
      productId: order.productId,
      productName: order.productName || 'পণ্য',
      quantity: Math.max(1, Number(order.quantity) || 1),
      unitPrice: Math.max(0, Number(order.unitPrice) || 0),
    },
  ];
}

export function buildWhatsAppOrderUrl(order: Order, shopName?: string): string {
  const waPhone = normalizeBdPhone(order.phone);
  if (!waPhone) return '';
  const items = getEffectiveOrderItems(order);
  const subtotal = items.reduce(
    (sum, it) => sum + Math.max(0, Number(it.unitPrice) || 0) * Math.max(1, Number(it.quantity) || 1),
    0
  );
  const itemLines = items.map((it, idx) => {
    const qty = Math.max(1, Number(it.quantity) || 1);
    const price = Math.max(0, Number(it.unitPrice) || 0);
    const pricePart = price > 0 ? `   ${qty} × ৳${price} = ৳${price * qty}` : `   পরিমাণ: ${qty}টি`;
    return `${idx + 1}. ${it.productName}\n${pricePart}`;
  });
  const courierParts = [
    order.courierName ? `কুরিয়ার: ${order.courierName}` : '',
    order.trackingCode ? `ট্র্যাকিং: ${order.trackingCode}` : '',
    order.courierStatus ? order.courierStatus : '',
  ].filter(Boolean);
  const areaLabel = order.deliveryArea === 'inside_dhaka' ? 'ঢাকার ভেতরে' : 'ঢাকার বাইরে';

  const sections = [
    shopName
      ? `আসসালামু আলাইকুম! ${shopName} থেকে আপনার অর্ডারের বিস্তারিত:`
      : 'আসসালামু আলাইকুম! আপনার অর্ডারের বিস্তারিত:',
    '',
    `🧾 অর্ডার নং: ${order.orderCode}`,
    `📌 স্ট্যাটাস: ${ORDER_STATUS_LABELS[order.status] || order.status}`,
    `👤 নাম: ${order.customerName}`,
    order.phone ? `📞 মোবাইল: ${order.phone}` : '',
    order.address ? `📍 ঠিকানা: ${order.address}` : '',
    '',
    '📦 অর্ডারকৃত পণ্য:',
    '',
    itemLines.join('\n\n'),
    '',
    '──────────────',
    subtotal > 0 ? `পণ্যের মূল্য: ৳${subtotal}` : '',
    order.deliveryCharge > 0 ? `ডেলিভারি চার্জ (${areaLabel}): ৳${order.deliveryCharge}` : '',
    order.totalAmount > 0 ? `মোট বিল: ৳${order.totalAmount}` : '',
    courierParts.length ? `🚚 ${courierParts.join(' | ')}` : '',
    order.customerProblem ? `📝 বিশেষ নোট/সমস্যা: ${order.customerProblem}` : '',
    '',
    'কোনো পরিবর্তন বা প্রশ্ন থাকলে রিপ্লাই করুন। ধন্যবাদ!',
  ];

  const message = sections
    .filter((line, idx, arr) => (line === '' ? idx > 0 && arr[idx - 1] !== '' : true))
    .join('\n')
    .trim();

  return `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppEscalationUrl(esc: Escalation, shopName?: string): string {
  const waPhone = normalizeBdPhone(esc.phone);
  if (!waPhone) return '';
  if (esc.category === 'cancel_request') {
    const message = [
      `আসসালামু আলাইকুম ${esc.senderName}!`,
      shopName ? `${shopName} থেকে যোগাযোগ করছি।` : 'আমাদের টিম থেকে যোগাযোগ করছি।',
      `আপনার অর্ডার ক্যানসেল সংক্রান্ত মেসেজটি পেয়েছি${
        esc.matchedProductName ? ` (${esc.matchedProductName})` : ''
      }।`,
      'কোনো সমস্যা বা পরিবর্তনের প্রয়োজন থাকলে জানাতে পারেন — আমরা সাহায্য করতে প্রস্তুত।',
    ].join('\n');
    return `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
  }
  const topic =
    esc.category === 'wholesale'
      ? 'হোলসেল / পাইকারি মূল্য'
      : esc.category === 'both'
        ? 'হোলসেল ও বিশেষ ডিসকাউন্ট'
        : 'বিশেষ দাম / ডিসকাউন্ট';
  const message = [
    `আসসালামু আলাইকুম ${esc.senderName}!`,
    shopName ? `${shopName} থেকে যোগাযোগ করছি।` : 'আমাদের টিম থেকে যোগাযোগ করছি।',
    `আপনার ${topic} সংক্রান্ত মেসেজটি পেয়েছি${
      esc.matchedProductName ? ` (${esc.matchedProductName})` : ''
    }।`,
    'আপনি কয় পিস নিতে চান জানালে আমরা আপনার জন্য সেরা দামটি জানিয়ে দেবো।',
  ].join('\n');

  return `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
}
