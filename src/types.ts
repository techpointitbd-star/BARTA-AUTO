export type Platform = 'whatsapp' | 'messenger' | 'notification';

export type ReplyDeliveryStatus = 'simulated' | 'sent' | 'logged' | 'failed';

export interface Product {
  id: string;
  name: string;
  sku: string;
  category: string;
  price: number;
  stock: number;
  inStock: boolean;
  shortDescription: string;
  variants: string;
  imageUrl?: string;
}

export interface StoreSettings {
  shopName: string;
  deliveryInsideDhaka: number;
  deliveryOutsideDhaka: number;
  deliveryTime: string;
  paymentMethods: string;
  orderPhone: string;
  replyTone: 'friendly' | 'formal' | 'concise';
  fallbackInstruction: string;
  knowledgeParagraph?: string;
  autoReplyEnabled: boolean;
}

export interface ReplyLog {
  id: string;
  timestamp: string;
  platform: Platform;
  source: 'simulator' | 'meta_webhook' | 'phone_notification';
  senderName: string;
  customerMessage: string;
  replyMessage: string;
  matchedProductId: string | null;
  matchedProductName: string | null;
  intent: string;
  latencyMs: number;
  status: ReplyDeliveryStatus;
  errorMessage?: string;
}

export interface IntegrationReadiness {
  whatsappConfigured: boolean;
  messengerConfigured: boolean;
  verifyTokenConfigured: boolean;
  notificationSecretConfigured: boolean;
}

export interface PhoneBridgeConfig {
  enabled: boolean;
  pairingToken: string;
  ignoreGroups: boolean;
  cooldownSeconds: number;
  allowWhatsapp: boolean;
  allowWhatsappBusiness: boolean;
  allowMessenger: boolean;
  allowedPages: string;
  ignoredContacts: string;
  lastPingAt: string | null;
  lastSender: string | null;
  lastApp: string | null;
}

export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

export interface OrderItem {
  productId: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
}

export interface Order {
  id: string;
  orderCode: string;
  createdAt: string;
  updatedAt?: string;
  platform: Platform;
  source: 'phone_notification' | 'simulator' | 'manual';
  senderName: string;
  customerName: string;
  phone: string;
  address: string;
  productId: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  items?: OrderItem[];
  deliveryArea?: 'inside_dhaka' | 'outside_dhaka';
  deliveryCharge: number;
  totalAmount: number;
  status: OrderStatus;
  courierName?: string;
  trackingCode?: string;
  courierStatus?: string;
  customerProblem?: string;
  notes: string;
}

export type EscalationCategory = 'discount' | 'wholesale' | 'both';
export type EscalationStatus = 'open' | 'contacted' | 'resolved';

export interface Escalation {
  id: string;
  createdAt: string;
  updatedAt?: string;
  platform: Platform;
  source: 'phone_notification' | 'simulator' | 'meta_webhook';
  senderName: string;
  phone: string;
  category: EscalationCategory;
  customerMessage: string;
  replyMessage: string;
  matchedProductName: string | null;
  status: EscalationStatus;
  teamNote: string;
}

export interface CustomerHistoryMessage {
  role: 'customer' | 'assistant';
  text: string;
  timestamp: string;
  mediaType?: 'text' | 'image' | 'voice' | 'video';
}

export interface CustomerProfile {
  key: string;
  displayName: string;
  platform: Platform;
  phone: string;
  address: string;
  firstSeenAt: string;
  lastSeenAt: string;
  totalMessages: number;
  messages: CustomerHistoryMessage[];
}

export interface BootstrapPayload {
  products: Product[];
  settings: StoreSettings;
  logs: ReplyLog[];
  orders: Order[];
  escalations?: Escalation[];
  customers?: CustomerProfile[];
  readiness: IntegrationReadiness;
  phoneBridge: PhoneBridgeConfig;
  orderCounter?: number;
  revision?: number;
}
