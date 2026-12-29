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

export type UserRole = 'owner' | 'admin' | 'moderator' | 'staff';

export type AiProviderId = 'gemini' | 'openrouter' | 'groq' | 'openai' | 'deepseek';

export interface AiProviderStatus {
  id: AiProviderId;
  label: string;
  configured: boolean;
  model: string;
}

export interface ReplyStats {
  localRepliesCount: number;
  aiRepliesCount: number;
  fallbackRepliesCount: number;
  lastProvider: string;
}

export interface QuickReplyRule {
  id: string;
  keywords: string;
  reply: string;
  enabled: boolean;
}

export interface TeamMember {
  email: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  addedBy: string;
  createdAt: string;
}

export type WorkspaceStatus = 'active' | 'paused' | 'suspended';

export interface WorkspaceSummary {
  id: string;
  name: string;
  ownerEmail: string;
  createdAt: string;
  active: boolean;
  phone?: string;
  planName?: string;
  monthlyFee?: number;
  balanceDue?: number;
  totalPaid?: number;
  lastPaymentAt?: string;
  lastPaymentNote?: string;
  expiresAt?: string;
  reminderDaysBefore?: number;
  autoSuspendOnExpiry?: boolean;
  status?: WorkspaceStatus;
  notes?: string;
  lastReminderSentAt?: string;
  updatedAt?: string;
  accessToken?: string;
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
  zeroTokenEnabled?: boolean;
  quickReplies?: QuickReplyRule[];
  preferredAiOrder?: AiProviderId[];
  updatedAt?: string;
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
  allowMetaBusiness?: boolean;
  allowedPages: string;
  ignoredContacts: string;
  lastPingAt: string | null;
  lastSender: string | null;
  lastApp: string | null;
  updatedAt?: string;
  cloudMetaPageNames?: string[];
}

export interface MetaConnectedPagePublic {
  id: string;
  name: string;
  enabled: boolean;
  subscribed: boolean;
  tokenLast4: string;
  connectedAt: string;
  lastEventAt: string | null;
  lastError: string | null;
}

export interface MetaCloudStatusPayload {
  verifyToken: string;
  verifyTokenFromEnv: boolean;
  webhookPath: string;
  whatsappConfigured: boolean;
  envMessengerConfigured: boolean;
  lastVerifyAt: string | null;
  verifyCount: number;
  lastVerifyError: string | null;
  lastWebhookAt: string | null;
  webhookCount: number;
  lastWebhookObject: string | null;
  lastWebhookPageId: string | null;
  lastWebhookSummary: string | null;
  pages: MetaConnectedPagePublic[];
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
  cancelRequested?: boolean;
  cancelReason?: string;
  modificationNote?: string;
  notes: string;
}

export type EscalationCategory = 'discount' | 'wholesale' | 'both' | 'cancel_request';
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

export interface CustomerInteractionLog {
  id: string;
  text: string;
  createdAt: string;
  channel: 'call' | 'whatsapp' | 'note' | 'order';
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
  notes?: string;
  tags?: string[];
  followUpDate?: string; // YYYY-MM-DD
  followUpNote?: string;
  lastContactedAt?: string;
  interactionLog?: CustomerInteractionLog[];
  aiPausedUntil?: string; // ISO timestamp or 'manual'
  whatsappProfileName?: string;
  nameConfirmedInChat?: boolean;
}

export interface BackupSnapshotInfo {
  filename: string;
  createdAt: string;
  sizeBytes: number;
}

export interface BackupStatusPayload {
  primaryExists: boolean;
  primarySizeBytes: number;
  primaryUpdatedAt: string | null;
  backupCopyExists: boolean;
  backupCopySizeBytes: number;
  backupCopyUpdatedAt: string | null;
  counts: {
    products: number;
    orders: number;
    customers: number;
    escalations: number;
  };
  snapshots: BackupSnapshotInfo[];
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
  userRole?: UserRole;
  authViaShopLink?: boolean;
  authEmail?: string;
  authShopName?: string;
  workspaceId?: string;
  workspaces?: WorkspaceSummary[];
  teamMembers?: TeamMember[];
  aiProviders?: AiProviderStatus[];
  replyStats?: ReplyStats;
}

export type CourierProviderId = 'steadfast' | 'pathao' | 'redx';

export interface CourierProviderPublic {
  id: CourierProviderId;
  label: string;
  enabled: boolean;
  configured: boolean;
  baseUrl: string;
  storeId: string;
  keyLast4: string;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface TelegramConfigPublic {
  enabled: boolean;
  configured: boolean;
  tokenLast4: string;
  chatId: string;
  notifyOnNewOrder: boolean;
  notifyOnCourierDispatch: boolean;
  notifyOnEscalation: boolean;
  lastSentAt: string | null;
  lastError: string | null;
}

export interface IntegrationsStatusPayload {
  defaultCourier: CourierProviderId;
  autoTrackSync: boolean;
  couriers: CourierProviderPublic[];
  telegram: TelegramConfigPublic;
}

