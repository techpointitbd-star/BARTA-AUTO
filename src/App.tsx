import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Smartphone,
  ShoppingBag,
  Handshake,
  MessageSquareText,
  Package,
  History,
  BookOpen,
  Menu,
  X,
  AlertCircle,
  Users,
  ShieldCheck,
  LogOut,
  Lock,
  Truck,
  Sparkles,
  BarChart3,
  ContactRound,
  Boxes,
  Warehouse,
  LayoutDashboard,
  Search,
  TrendingUp,
  MailCheck,
  RefreshCw,
  KeyRound,
} from 'lucide-react';
import {
  auth,
  clearDriveAccessToken,
  formatAuthErrorBn,
  logOutFirebase,
  rememberGoogleAccount,
  resendVerificationEmail,
  signInWithGoogle,
} from './firebase';
import {
  apiFetch,
  clearShopAccessToken,
  extractShopTokenFromInput,
  getShopAccessToken,
  setShopAccessToken,
} from './utils/api';
import {
  DEMO_PRODUCT_IDS,
  computeHashesFromSnapshot,
  createEmptyHashes,
  deleteFirestoreDoc,
  hasRealShopData,
  loadShopFromFirestore,
  loadWholesaleFromFirestore,
  loadInventoryFromFirestore,
  loadFinanceFromFirestore,
  loadAuditLogsFromFirestore,
  loadIntegrationsFromFirestore,
  pushSnapshotDiffToFirestore,
  saveWholesaleToFirestoreDetailed,
  saveInventoryToFirestoreDetailed,
  saveFinanceToFirestoreDetailed,
  saveAuditLogsToFirestore,
  saveIntegrationsToFirestore,
  subscribeToLiveShopUpdates,
  syncTeamMembersToFirestore,
  safeDocId,
  type ShopSnapshot,
  type SyncHashes,
} from './services/firestoreSync';
import type {
  AiProviderStatus,
  BootstrapPayload,
  CustomerProfile,
  Escalation,
  IntegrationReadiness,
  Order,
  PhoneBridgeConfig,
  Product,
  ReplyLog,
  ReplyStats,
  StoreSettings,
  TeamMember,
  UserRole,
  WholesaleConfig,
  InventoryConfig,
  ProfitLossConfig,
  AuditLogEntry,
  WorkspaceSummary,
} from './types';
import { DEFAULT_WHOLESALE_CONFIG, normalizeWholesaleConfig } from './utils/wholesale';
import { DEFAULT_INVENTORY_CONFIG, normalizeInventoryConfig } from './utils/inventory';
import {
  DEFAULT_PROFIT_LOSS_CONFIG,
  normalizeProfitLossConfig,
} from './utils/profitLoss';
import { PhoneBridgeView } from './components/PhoneBridgeView';
import { OrdersView } from './components/OrdersView';
import { EscalationsView } from './components/EscalationsView';
import { SimulatorView } from './components/SimulatorView';
import { CatalogView } from './components/CatalogView';
import { AiPolicyView } from './components/AiPolicyView';
import { LogsView } from './components/LogsView';
import { SetupGuideView } from './components/SetupGuideView';
import { TeamSaasView } from './components/TeamSaasView';
import { IntegrationsView } from './components/IntegrationsView';
import { ReportsView } from './components/ReportsView';
import { CrmView } from './components/CrmView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProductCalculator } from './components/ProductCalculator';
import { WholesaleView } from './components/WholesaleView';
import { InventoryView } from './components/InventoryView';
import { ProfitLossView } from './components/ProfitLossView';
import { LoginScreen } from './components/LoginScreen';
import { CommandOverview } from './components/CommandOverview';
import { CommandPalette } from './components/CommandPalette';
import { AuditLogModal } from './components/AuditLogModal';
import { AccountPasswordModal } from './components/AccountPasswordModal';

type TabKey =
  | 'overview'
  | 'phone'
  | 'orders'
  | 'reports'
  | 'profit-loss'
  | 'crm'
  | 'escalations'
  | 'simulator'
  | 'catalog'
  | 'wholesale'
  | 'inventory'
  | 'ai-policy'
  | 'integrations'
  | 'logs'
  | 'setup'
  | 'team';

const ROLE_SHORT_LABELS: Record<UserRole, string> = {
  owner: 'মালিক (Owner)',
  admin: 'অ্যাডমিন',
  moderator: 'মডারেটর',
  staff: 'স্টাফ',
};

type NavGroupKey = 'home' | 'operations' | 'catalog' | 'automation';

const NAV_GROUP_LABELS: Record<NavGroupKey, string> = {
  home: 'প্রধান',
  operations: 'অপারেশন ও বিক্রি',
  catalog: 'পণ্য ও সাপ্লায়ার',
  automation: 'অটোমেশন ও সিস্টেম',
};

const NAV_ITEMS: {
  key: TabKey;
  label: string;
  title: string;
  group: NavGroupKey;
  icon: typeof MessageSquareText;
  minRole: UserRole;
}[] = [
  {
    key: 'overview',
    label: 'কমান্ড সেন্টার',
    title: 'কমান্ড সেন্টার',
    group: 'home',
    icon: LayoutDashboard,
    minRole: 'staff',
  },
  {
    key: 'orders',
    label: 'অর্ডার ও হিস্ট্রি',
    title: 'অর্ডার ও কুরিয়ার',
    group: 'operations',
    icon: ShoppingBag,
    minRole: 'staff',
  },
  {
    key: 'escalations',
    label: 'দামাদামি ও ক্যানসেল',
    title: 'দামাদামি ও হোলসেল',
    group: 'operations',
    icon: Handshake,
    minRole: 'staff',
  },
  {
    key: 'crm',
    label: 'কাস্টমার CRM',
    title: 'কাস্টমার CRM',
    group: 'operations',
    icon: ContactRound,
    minRole: 'staff',
  },
  {
    key: 'reports',
    label: 'রিপোর্ট ও বাকি',
    title: 'রিপোর্ট ও বাকি হিসাব',
    group: 'operations',
    icon: BarChart3,
    minRole: 'staff',
  },
  {
    key: 'profit-loss',
    label: 'লাভ-ক্ষতি',
    title: 'লাভ-ক্ষতি (P&L)',
    group: 'operations',
    icon: TrendingUp,
    minRole: 'admin',
  },
  {
    key: 'catalog',
    label: 'প্রোডাক্ট ক্যাটালগ',
    title: 'প্রোডাক্ট ক্যাটালগ',
    group: 'catalog',
    icon: Package,
    minRole: 'admin',
  },
  {
    key: 'wholesale',
    label: 'পাইকার / হোলসেল',
    title: 'পাইকার ও হোলসেল',
    group: 'catalog',
    icon: Boxes,
    minRole: 'staff',
  },
  {
    key: 'inventory',
    label: 'ইনভেন্টরি ও সাপ্লায়ার',
    title: 'ইনভেন্টরি ও সাপ্লায়ার',
    group: 'catalog',
    icon: Warehouse,
    minRole: 'staff',
  },
  {
    key: 'phone',
    label: 'ফোন কানেক্ট',
    title: 'ফোন ও Android অ্যাপ',
    group: 'automation',
    icon: Smartphone,
    minRole: 'admin',
  },
  {
    key: 'ai-policy',
    label: 'AI নির্দেশনা ও পলিসি',
    title: 'AI নিয়ম ও অটোমেশন',
    group: 'automation',
    icon: Sparkles,
    minRole: 'admin',
  },
  {
    key: 'simulator',
    label: 'রিপ্লাই টেস্টার',
    title: 'রিপ্লাই টেস্টার',
    group: 'automation',
    icon: MessageSquareText,
    minRole: 'moderator',
  },
  {
    key: 'integrations',
    label: 'কুরিয়ার ও টেলিগ্রাম',
    title: 'কুরিয়ার ও টেলিগ্রাম',
    group: 'automation',
    icon: Truck,
    minRole: 'admin',
  },
  {
    key: 'team',
    label: 'টিম ও SaaS',
    title: 'টিম ও SaaS',
    group: 'automation',
    icon: Users,
    minRole: 'admin',
  },
  {
    key: 'logs',
    label: 'রিপ্লাই লগ',
    title: 'অটো-রিপ্লাই লগ',
    group: 'automation',
    icon: History,
    minRole: 'staff',
  },
  {
    key: 'setup',
    label: 'দোকানের তথ্য',
    title: 'দোকানের তথ্য',
    group: 'automation',
    icon: BookOpen,
    minRole: 'admin',
  },
];

const ROLE_RANK: Record<UserRole, number> = {
  staff: 1,
  moderator: 2,
  admin: 3,
  owner: 4,
};

const LOCAL_SETTINGS_BACKUP_KEY = 'barta_auto_saved_settings_v1';

function isDefaultShopName(name: string | undefined): boolean {
  const s = (name || '').trim();
  return !s || s === 'টেকপয়েন্ট শপ বিডি' || s === 'বার্তা অটো' || s === 'বার্তা অটো শপ';
}

function isCustomizedSettings(s: StoreSettings | null | undefined): boolean {
  if (!s) return false;
  return Boolean(
    !isDefaultShopName(s.shopName) ||
      (s.orderPhone && s.orderPhone.trim() && s.orderPhone.trim() !== '01700-000000') ||
      (s.knowledgeParagraph && s.knowledgeParagraph.trim()) ||
      (Array.isArray(s.quickReplies) && s.quickReplies.length > 0)
  );
}

function readLocalSettingsBackup(): StoreSettings | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(LOCAL_SETTINGS_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoreSettings;
    return isCustomizedSettings(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalSettingsBackup(s: StoreSettings): void {
  try {
    if (typeof window === 'undefined' || !isCustomizedSettings(s)) return;
    window.localStorage.setItem(LOCAL_SETTINGS_BACKUP_KEY, JSON.stringify(s));
  } catch {
    // ignore storage quota errors
  }
}

type TombstoneBucket = 'products' | 'orders' | 'escalations';
interface DeletedTombstones {
  products: Set<string>;
  orders: Set<string>;
  escalations: Set<string>;
}

function createEmptyTombstones(): DeletedTombstones {
  return {
    products: new Set(),
    orders: new Set(),
    escalations: new Set(),
  };
}

function tombstoneStorageKey(uid: string): string {
  return `barta_deleted_ids_v1_${uid}`;
}

function readDeletedTombstones(uid: string): DeletedTombstones {
  const out = createEmptyTombstones();
  try {
    if (typeof window === 'undefined' || !uid) return out;
    const raw = window.localStorage.getItem(tombstoneStorageKey(uid));
    if (!raw) return out;
    const parsed = JSON.parse(raw) as Partial<Record<TombstoneBucket, unknown>>;
    for (const bucket of ['products', 'orders', 'escalations'] as const) {
      if (Array.isArray(parsed[bucket])) {
        for (const id of parsed[bucket] as unknown[]) {
          if (typeof id === 'string' && id.trim()) out[bucket].add(id.trim());
        }
      }
    }
  } catch {
    // ignore corrupt localStorage
  }
  return out;
}

function writeDeletedTombstones(uid: string, t: DeletedTombstones): void {
  try {
    if (typeof window === 'undefined' || !uid) return;
    window.localStorage.setItem(
      tombstoneStorageKey(uid),
      JSON.stringify({
        products: Array.from(t.products).slice(-500),
        orders: Array.from(t.orders).slice(-500),
        escalations: Array.from(t.escalations).slice(-500),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreSettings>({
    shopName: 'বার্তা অটো',
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
    deliveryTime: 'ঢাকার ভেতরে ২৪ ঘণ্টা এবং ঢাকার বাইরে ২–৩ কার্যদিবস',
    paymentMethods: 'ক্যাশ অন ডেলিভারি, বিকাশ এবং নগদ',
    orderPhone: '',
    replyTone: 'friendly',
    fallbackInstruction: '',
    knowledgeParagraph: '',
    autoReplyEnabled: true,
  });
  const [logs, setLogs] = useState<ReplyLog[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [customers, setCustomers] = useState<CustomerProfile[]>([]);
  const [wholesaleConfig, setWholesaleConfig] = useState<WholesaleConfig>(() => ({
    ...DEFAULT_WHOLESALE_CONFIG,
  }));
  const latestWholesaleRef = useRef<WholesaleConfig>(wholesaleConfig);
  useEffect(() => {
    latestWholesaleRef.current = wholesaleConfig;
  }, [wholesaleConfig]);
  const [inventoryConfig, setInventoryConfig] = useState<InventoryConfig>(() => ({
    ...DEFAULT_INVENTORY_CONFIG,
  }));
  const latestInventoryRef = useRef<InventoryConfig>(inventoryConfig);
  useEffect(() => {
    latestInventoryRef.current = inventoryConfig;
  }, [inventoryConfig]);
  const [financeConfig, setFinanceConfig] = useState<ProfitLossConfig>(() =>
    normalizeProfitLossConfig(DEFAULT_PROFIT_LOSS_CONFIG)
  );
  const latestFinanceRef = useRef<ProfitLossConfig>(financeConfig);
  useEffect(() => {
    latestFinanceRef.current = financeConfig;
  }, [financeConfig]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLogOpen, setAuditLogOpen] = useState(false);
  const [auditLogsLoading, setAuditLogsLoading] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [pendingCloudAreas, setPendingCloudAreas] = useState<string[]>([]);
  const [integrationsReloadKey, setIntegrationsReloadKey] = useState(0);
  const [readiness, setReadiness] = useState<IntegrationReadiness>({
    whatsappConfigured: false,
    messengerConfigured: false,
    verifyTokenConfigured: false,
    notificationSecretConfigured: false,
  });
  const [phoneBridge, setPhoneBridge] = useState<PhoneBridgeConfig>({
    enabled: true,
    pairingToken: '',
    ignoreGroups: true,
    cooldownSeconds: 0,
    allowWhatsapp: false,
    allowWhatsappBusiness: true,
    allowMessenger: false,
    allowMetaBusiness: true,
    allowedPages: '',
    ignoredContacts: '',
    lastPingAt: null,
    lastSender: null,
    lastApp: null,
  });
  const [orderCounter, setOrderCounter] = useState<number>(1001);
  const [serverRevision, setServerRevision] = useState<number>(0);
  const [userRole, setUserRole] = useState<UserRole>('staff');
  const [userRoleLoaded, setUserRoleLoaded] = useState<boolean>(false);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [aiProviders, setAiProviders] = useState<AiProviderStatus[]>([]);
  const [replyStats, setReplyStats] = useState<ReplyStats>({
    localRepliesCount: 0,
    aiRepliesCount: 0,
    fallbackRepliesCount: 0,
    lastProvider: '',
  });
  const [accessDeniedMessage, setAccessDeniedMessage] = useState<string | null>(null);

  // Firebase persistent live cloud state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [shopOwnerUid, setShopOwnerUid] = useState<string>('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [shopSession, setShopSession] = useState<{
    workspaceId: string;
    shopName: string;
    ownerEmail: string;
  } | null>(null);
  const [shopLinkInput, setShopLinkInput] = useState('');
  const [shopLinkBusy, setShopLinkBusy] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [, setCloudNotice] = useState<string | null>(null);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string | null>(null);
  const hydratedForUidRef = useRef<string | null>(null);
  const cloudVerifiedRef = useRef<boolean>(false);
  const syncHashesRef = useRef<SyncHashes>(createEmptyHashes());
  const latestSnapshotRef = useRef<ShopSnapshot | null>(null);
  const lastPushedRevRef = useRef<number>(-1);
  const lastPushedDigestRef = useRef<string>('');
  const hydrateRetryCountRef = useRef<number>(0);
  const pushInFlightRef = useRef<boolean>(false);
  const pendingPushRef = useRef<boolean>(false);
  const hydratingRef = useRef<boolean>(false);
  const pendingDeletesRef = useRef<DeletedTombstones>(createEmptyTombstones());
  const syncedAuditIdsRef = useRef<Set<string>>(new Set());

  const isAuthenticated = Boolean(authUser || shopSession);
  const isShopLinkSession = Boolean(!authUser && shopSession);
  const effectiveOwnerUid = shopOwnerUid || (userRole === 'owner' ? authUser?.uid || '' : '');
  const isEmailUnverified = Boolean(authUser && !authUser.emailVerified && !isShopLinkSession);
  const activeEmailLabel = authUser?.email || shopSession?.ownerEmail || '';

  // Auto-detect ?access=shop_... Magic Login Link once on mount & strip it from the URL bar
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const rawAccess = params.get('access');
    if (!rawAccess) return;
    const token = extractShopTokenFromInput(rawAccess);
    params.delete('access');
    const cleanSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    if (!token) {
      setCloudError('লগইন লিংকটি সঠিক নয়। অনুগ্রহ করে অ্যাডমিনের কাছ থেকে সঠিক লিংক নিন।');
      return;
    }
    setShopAccessToken(token);
    setShopSession({ workspaceId: 'pending', shopName: 'লোড হচ্ছে...', ownerEmail: '' });
  }, []);

  // Track Firebase Auth readiness first
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (user) {
        rememberGoogleAccount(user);
        clearShopAccessToken();
        setShopSession(null);
        setAccessDeniedMessage(null);
        setVerifyMsg(null);
        setUserRoleLoaded(false);
        if (user.emailVerified) {
          setLoading(true);
        } else {
          setLoading(false);
        }
      } else {
        clearDriveAccessToken();
        setUserRoleLoaded(false);
        setShopOwnerUid('');
        setVerifyMsg(null);
        hydratedForUidRef.current = null;
        cloudVerifiedRef.current = false;
        syncHashesRef.current = createEmptyHashes();
        lastPushedRevRef.current = -1;
        lastPushedDigestRef.current = '';
        hydrateRetryCountRef.current = 0;
        pendingDeletesRef.current = createEmptyTombstones();
        syncedAuditIdsRef.current = new Set();
        setLastSyncedLabel(null);
        setCloudNotice(null);
        if (!getShopAccessToken()) {
          setLoading(false);
        }
      }
    });
    return unsub;
  }, []);

  // Load dashboard data ONLY after verified Firebase Sign-In OR verified Magic Shop Link
  useEffect(() => {
    if (!authReady || (!authUser && !shopSession)) return;
    if (authUser && !authUser.emailVerified && !shopSession) return;
    let active = true;
    async function load(isBackground = false) {
      if (isBackground && (hydratingRef.current || pushInFlightRef.current)) return;
      if (isBackground && typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await apiFetch('/api/bootstrap');
        if (res.status === 403) {
          const errJson = await res.json().catch(() => ({}));
          if (!active) return;
          setAccessDeniedMessage(
            errJson?.error ||
              'আপনার এই Google ইমেইলটি এখনো এই দোকানে অনুমোদিত নয়। অ্যাডমিনের সাথে যোগাযোগ করুন।'
          );
          if (!isBackground) setLoading(false);
          return;
        }
        if (res.status === 401) {
          const errJson = await res.json().catch(() => ({}));
          if (!active) return;
          if (!authUser && getShopAccessToken()) {
            clearShopAccessToken();
            setShopSession(null);
            setCloudError(
              errJson?.error || 'লগইন লিংকটি অবৈধ বা রিসেট করা হয়েছে। অ্যাডমিনের কাছ থেকে নতুন লিংক নিন।'
            );
          } else {
            setError('লগইন সেশন মেয়াদোত্তীর্ণ হয়েছে — অনুগ্রহ করে পুনরায় লগইন করুন।');
          }
          if (!isBackground) setLoading(false);
          return;
        }
        if (!res.ok) {
          throw new Error('সার্ভার থেকে তথ্য লোড করা যায়নি।');
        }
        const data = (await res.json()) as BootstrapPayload;
        if (!active) return;
        // CRITICAL SAFETY: Never let an in-flight bootstrap poll overwrite freshly hydrated/saved settings!
        if (isBackground && (hydratingRef.current || pushInFlightRef.current)) return;
        setAccessDeniedMessage(null);
        setCloudError(null);
        if (data.authViaShopLink && data.workspaceId) {
          setShopSession({
            workspaceId: data.workspaceId,
            shopName: data.authShopName || data.settings.shopName || 'শপ ড্যাশবোর্ড',
            ownerEmail: data.authEmail || '',
          });
        }
        const localBackup = readLocalSettingsBackup();
        const serverIsDefault = !isCustomizedSettings(data.settings);
        const effectiveSettings =
          serverIsDefault && localBackup ? localBackup : data.settings;
        if (isCustomizedSettings(data.settings)) {
          writeLocalSettingsBackup(data.settings);
        }
        const tombstones = pendingDeletesRef.current;
        const safeProducts = data.products.filter(
          (p) => !tombstones.products.has(p.id) && !tombstones.products.has(safeDocId(p.id))
        );
        const serverIsDemoOnly =
          safeProducts.length === 0 || safeProducts.every((p) => DEMO_PRODUCT_IDS.has(p.id));
        const existingHasRealProducts = Boolean(
          latestSnapshotRef.current?.products.some((p) => !DEMO_PRODUCT_IDS.has(p.id))
        );
        const shouldSkipServerProducts =
          isBackground && cloudVerifiedRef.current && serverIsDemoOnly && existingHasRealProducts;
        if (!shouldSkipServerProducts) {
          setProducts(safeProducts);
        }
        setSettings((prev) => {
          const prevCustom = isCustomizedSettings(prev);
          const nextCustom = isCustomizedSettings(effectiveSettings);
          if (prevCustom && !nextCustom) return prev;
          if (
            prev.updatedAt &&
            effectiveSettings.updatedAt &&
            prev.updatedAt > effectiveSettings.updatedAt
          ) {
            return prev;
          }
          return effectiveSettings;
        });
        setLogs(data.logs);
        const safeOrders = Array.isArray(data.orders)
          ? data.orders.filter(
              (o) => !tombstones.orders.has(o.id) && !tombstones.orders.has(safeDocId(o.id))
            )
          : [];
        if (Array.isArray(data.orders)) {
          setOrders(safeOrders);
        }
        const safeEscalations = Array.isArray(data.escalations)
          ? data.escalations.filter(
              (e) =>
                !tombstones.escalations.has(e.id) && !tombstones.escalations.has(safeDocId(e.id))
            )
          : [];
        if (Array.isArray(data.escalations)) {
          setEscalations(safeEscalations);
        }
        if (Array.isArray(data.customers)) {
          setCustomers(data.customers);
        }
        setReadiness(data.readiness);
        if (data.phoneBridge) {
          setPhoneBridge(data.phoneBridge);
        }
        if (data.ownerUid && typeof data.ownerUid === 'string') {
          setShopOwnerUid(data.ownerUid);
        }
        if (data.userRole) {
          setUserRole(data.userRole);
          setUserRoleLoaded(true);
          if (data.userRole === 'owner' && authUser?.uid && !data.ownerUid) {
            setShopOwnerUid(authUser.uid);
          }
        }
        if (Array.isArray(data.teamMembers)) {
          setTeamMembers(data.teamMembers);
        }
        if (Array.isArray(data.workspaces)) {
          setWorkspaces(data.workspaces);
        }
        if (Array.isArray(data.aiProviders)) {
          setAiProviders(data.aiProviders);
        }
        if (data.replyStats) {
          setReplyStats(data.replyStats);
        }
        if (data.wholesaleConfig) {
          const incomingWs = normalizeWholesaleConfig(data.wholesaleConfig);
          setWholesaleConfig((prev) => {
            if (
              isBackground &&
              prev.updatedAt &&
              incomingWs.updatedAt &&
              prev.updatedAt > incomingWs.updatedAt
            ) {
              return prev;
            }
            if (
              isBackground &&
              prev.items.length > 0 &&
              incomingWs.items.length === 0 &&
              !incomingWs.updatedAt
            ) {
              return prev;
            }
            return incomingWs;
          });
        }
        if (data.inventoryConfig) {
          const incomingInv = normalizeInventoryConfig(data.inventoryConfig);
          setInventoryConfig((prev) => {
            if (
              isBackground &&
              prev.updatedAt &&
              incomingInv.updatedAt &&
              prev.updatedAt > incomingInv.updatedAt
            ) {
              return prev;
            }
            const prevHasData =
              prev.suppliers.length > 0 ||
              prev.purchases.length > 0 ||
              prev.movements.length > 0 ||
              prev.returns.length > 0 ||
              prev.itemStates.length > 0 ||
              (prev.orderPurchases?.length || 0) > 0;
            const nextHasData =
              incomingInv.suppliers.length > 0 ||
              incomingInv.purchases.length > 0 ||
              incomingInv.movements.length > 0 ||
              incomingInv.returns.length > 0 ||
              incomingInv.itemStates.length > 0 ||
              (incomingInv.orderPurchases?.length || 0) > 0;
            if (isBackground && prevHasData && !nextHasData && !incomingInv.updatedAt) {
              return prev;
            }
            return incomingInv;
          });
        }
        if (data.financeConfig) {
          const incomingFinance = normalizeProfitLossConfig(data.financeConfig);
          setFinanceConfig((prev) => {
            if (
              isBackground &&
              prev.updatedAt &&
              incomingFinance.updatedAt &&
              prev.updatedAt > incomingFinance.updatedAt
            ) {
              return prev;
            }
            return incomingFinance;
          });
        }
        if (Array.isArray(data.auditLogs)) {
          setAuditLogs(data.auditLogs);
        }
        const nextCounter = typeof data.orderCounter === 'number' ? data.orderCounter : 1001;
        setOrderCounter(nextCounter);
        const nextRev = typeof data.revision === 'number' ? data.revision : 0;
        setServerRevision(nextRev);
        latestSnapshotRef.current = {
          products:
            shouldSkipServerProducts && latestSnapshotRef.current
              ? latestSnapshotRef.current.products
              : safeProducts,
          settings: effectiveSettings,
          orders: safeOrders,
          escalations: safeEscalations,
          customers: Array.isArray(data.customers) ? data.customers : [],
          logs: data.logs,
          phoneBridge: data.phoneBridge,
          orderCounter: nextCounter,
          workspaces: Array.isArray(data.workspaces) ? data.workspaces : [],
          teamMembers: Array.isArray(data.teamMembers) ? data.teamMembers : [],
        };
        if (!isBackground) setError(null);
      } catch (err) {
        if (!active || isBackground) return;
        setError(err instanceof Error ? err.message : 'সংযোগে সমস্যা হয়েছে।');
      } finally {
        if (active && !isBackground) setLoading(false);
      }
    }
    load(false);
    // Real-time two-way sync: pull updates made from the Android app or teammates every 6s
    const timer = setInterval(() => load(true), 6000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [authReady, authUser, shopSession?.workspaceId]);

  const runCloudPush = useCallback(async (uid: string, force = false): Promise<boolean> => {
    const snap = latestSnapshotRef.current;
    if (!snap) return true;
    if (pushInFlightRef.current) {
      pendingPushRef.current = true;
      return true;
    }
    if (!cloudVerifiedRef.current || !uid) return false;

    // Never push an empty/demo snapshot to create/overwrite permanent cloud storage!
    if (!hasRealShopData(snap) && !syncHashesRef.current.shopExists) {
      return true;
    }

    const digest = JSON.stringify({
      products: snap.products,
      settings: snap.settings,
      orders: snap.orders,
      escalations: snap.escalations,
      customers: snap.customers,
      phoneBridge: snap.phoneBridge,
      orderCounter: snap.orderCounter,
      workspaces: snap.workspaces || [],
      teamMembers: snap.teamMembers || [],
    });
    if (!force && digest === lastPushedDigestRef.current && syncHashesRef.current.shopExists) {
      return true;
    }
    pushInFlightRef.current = true;
    setCloudSyncing(true);
    setCloudError(null);
    try {
      const { wroteCount, nextHashes, failedSubs } = await pushSnapshotDiffToFirestore(
        uid,
        snap,
        syncHashesRef.current,
        {
          products: pendingDeletesRef.current.products,
          orders: pendingDeletesRef.current.orders,
          escalations: pendingDeletesRef.current.escalations,
        }
      );
      syncHashesRef.current = nextHashes;
      lastPushedRevRef.current = serverRevision;
      if (failedSubs.length > 0) {
        const subLabels: Record<string, string> = {
          shop: 'সেটিংস ও AI নির্দেশনা',
          products: 'প্রোডাক্ট',
          orders: 'অর্ডার',
          escalations: 'এস্কেলেশন',
          customers: 'কাস্টমার/CRM',
          logs: 'রিপ্লাই লগ',
        };
        const labelList = failedSubs.map((s) => subLabels[s] || s).join(', ');
        setPendingCloudAreas((prev) => Array.from(new Set([...prev, ...failedSubs])));
        setCloudError(`এখনো ক্লাউডে সেভ হয়নি: ${labelList} — অনুগ্রহ করে আবার চেষ্টা করুন।`);
      } else {
        lastPushedDigestRef.current = digest;
        setPendingCloudAreas((prev) =>
          prev.filter(
            (a) =>
              !['shop', 'products', 'orders', 'escalations', 'customers', 'logs'].includes(a)
          )
        );
        if (wroteCount > 0 || !lastSyncedLabel) {
          setLastSyncedLabel(
            new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
          );
        }
        return true;
      }
      return false;
    } catch (err) {
      setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'shop'])));
      setCloudError(
        err instanceof Error && err.message.includes('permission')
          ? 'ক্লাউড অনুমতি পাওয়া যায়নি — ইমেইল ভেরিফাইড মালিক অ্যাকাউন্ট ব্যবহার করুন।'
          : 'ক্লাউডে সেভ করতে সমস্যা হয়েছে — এখনো ক্লাউডে ব্যাকআপ নিশ্চিত হয়নি।'
      );
      return false;
    } finally {
      pushInFlightRef.current = false;
      setCloudSyncing(false);
      if (pendingPushRef.current) {
        pendingPushRef.current = false;
        void runCloudPush(uid, true);
      }
    }
  }, [serverRevision, lastSyncedLabel]);

  const pushAllToCloud = useCallback(
    async (uid: string, silentIfClean = false) => {
      if (isShopLinkSession || !uid) {
        return;
      }
      setCloudSyncing(true);
      try {
        const coreOk = await runCloudPush(uid, true);
        const canManage = ROLE_RANK[userRole] >= ROLE_RANK.admin;
        const [wsR, invR, finR] = canManage
          ? await Promise.all([
              saveWholesaleToFirestoreDetailed(uid, latestWholesaleRef.current),
              saveInventoryToFirestoreDetailed(uid, latestInventoryRef.current),
              saveFinanceToFirestoreDetailed(uid, latestFinanceRef.current),
            ])
          : [{ ok: true as const }, { ok: true as const }, { ok: true as const }];
        const fails: string[] = [];
        const nextPending: string[] = [];
        if (!coreOk) {
          fails.push('মূল শপ/অর্ডার');
          nextPending.push('shop');
        }
        if (!wsR.ok) {
          fails.push(`পাইকারি (${wsR.error || 'ত্রুটি'})`);
          nextPending.push('wholesale');
        }
        if (!invR.ok) {
          fails.push(`ইনভেন্টরি (${invR.error || 'ত্রুটি'})`);
          nextPending.push('inventory');
        }
        if (!finR.ok) {
          fails.push(`লাভ-ক্ষতি (${finR.error || 'ত্রুটি'})`);
          nextPending.push('finance');
        }
        const unsyncedAudits = auditLogs
          .filter((a) => a.id && !syncedAuditIdsRef.current.has(a.id))
          .slice(0, 30);
        if (unsyncedAudits.length > 0 && ROLE_RANK[userRole] >= ROLE_RANK.moderator) {
          const audR = await saveAuditLogsToFirestore(uid, unsyncedAudits);
          if (!audR.ok) {
            fails.push('পরিবর্তন লগ');
            nextPending.push('auditLogs');
          } else {
            for (const entry of unsyncedAudits) {
              syncedAuditIdsRef.current.add(entry.id);
            }
          }
        }
        if (fails.length > 0) {
          setPendingCloudAreas(nextPending);
          setCloudError(`এখনো ক্লাউডে সেভ হয়নি: ${fails.join(', ')}`);
        } else {
          setPendingCloudAreas([]);
          setCloudError(null);
          if (!silentIfClean) {
            setCloudNotice('সব তথ্য লাইভ Firebase ক্লাউডে সেভ হয়েছে!');
          }
          setLastSyncedLabel(
            new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
          );
        }
      } finally {
        setCloudSyncing(false);
      }
    },
    [isShopLinkSession, userRole, runCloudPush, auditLogs]
  );

  // Automatic background retry every 15s whenever any module is waiting to sync to Firebase
  useEffect(() => {
    if (!authReady || !authUser?.emailVerified || isShopLinkSession || !effectiveOwnerUid) return;
    if (pendingCloudAreas.length === 0) return;
    const retryTimer = setInterval(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (pushInFlightRef.current) return;
      void pushAllToCloud(effectiveOwnerUid, true);
    }, 15000);
    return () => clearInterval(retryTimer);
  }, [authReady, authUser, isShopLinkSession, effectiveOwnerUid, pendingCloudAreas.length, pushAllToCloud]);

  const backupIntegrationsToCloud = useCallback(
    async (uid: string, onlyIfConfigured = false): Promise<boolean> => {
      try {
        const res = await apiFetch('/api/integrations/export-for-cloud');
        if (!res.ok) return false;
        const data = (await res.json()) as {
          couriers?: Record<string, unknown>;
          telegram?: Record<string, unknown>;
          updatedAt?: string;
          hasConfigured?: boolean;
        };
        if (!data?.couriers || !data?.telegram) return false;
        if (onlyIfConfigured && !data.hasConfigured) return false;
        return await saveIntegrationsToFirestore(uid, {
          couriers: data.couriers,
          telegram: data.telegram,
          updatedAt: data.updatedAt,
        });
      } catch {
        return false;
      }
    },
    []
  );

  const hydrateFromCloud = useCallback(
    async (uid: string, mode: 'merge' | 'restore', showSuccessNotice = false) => {
      hydratingRef.current = true;
      setCloudSyncing(true);
      setCloudError(null);
      if (showSuccessNotice) setCloudNotice(null);

      try {
        if (mode === 'restore') {
          pendingDeletesRef.current = createEmptyTombstones();
          writeDeletedTombstones(uid, pendingDeletesRef.current);
        } else {
          pendingDeletesRef.current = readDeletedTombstones(uid);
        }
        const activeTombstones = pendingDeletesRef.current;

        const canManage = ROLE_RANK[userRole] >= ROLE_RANK.admin;
        const isPrimaryOwner = userRole === 'owner';

        const [res, cloudWs, cloudInv, cloudFin, cloudAudit, cloudInt] = await Promise.all([
          loadShopFromFirestore(uid),
          loadWholesaleFromFirestore(uid),
          loadInventoryFromFirestore(uid),
          canManage ? loadFinanceFromFirestore(uid) : Promise.resolve(null),
          canManage ? loadAuditLogsFromFirestore(uid) : Promise.resolve([]),
          isPrimaryOwner ? loadIntegrationsFromFirestore(uid) : Promise.resolve(null),
        ]);
        for (const a of cloudAudit) {
          if (a.id) syncedAuditIdsRef.current.add(a.id);
        }
        const cloudHasData = res.exists && hasRealShopData(res.snapshot);

        if (cloudHasData && res.snapshot) {
          // Clean any tombstoned items that may still linger in Firestore from an interrupted delete before Publish
          const filteredCloudProducts = res.snapshot.products.filter((p) => {
            const isDeleted =
              activeTombstones.products.has(p.id) ||
              activeTombstones.products.has(safeDocId(p.id));
            if (isDeleted) void deleteFirestoreDoc(uid, 'products', p.id).catch(() => {});
            return !isDeleted;
          });
          const filteredCloudOrders = res.snapshot.orders.filter((o) => {
            const isDeleted =
              activeTombstones.orders.has(o.id) || activeTombstones.orders.has(safeDocId(o.id));
            if (isDeleted) void deleteFirestoreDoc(uid, 'orders', o.id).catch(() => {});
            return !isDeleted;
          });
          const filteredCloudEscalations = res.snapshot.escalations.filter((e) => {
            const isDeleted =
              activeTombstones.escalations.has(e.id) ||
              activeTombstones.escalations.has(safeDocId(e.id));
            if (isDeleted) void deleteFirestoreDoc(uid, 'escalations', e.id).catch(() => {});
            return !isDeleted;
          });
          const cleanedCloudSnap: ShopSnapshot = {
            ...res.snapshot,
            products: filteredCloudProducts,
            orders: filteredCloudOrders,
            escalations: filteredCloudEscalations,
          };

          // ALWAYS restore cloud products authoritatively & send tombstones — guarantees deleted products NEVER come back after Publish!
          const hydrateRes = await apiFetch('/api/sync/hydrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...cleanedCloudSnap,
              mode,
              replaceProducts: true,
              deletedProductIds: Array.from(activeTombstones.products),
              deletedOrderIds: Array.from(activeTombstones.orders),
              ...(cloudWs ? { wholesaleConfig: cloudWs } : {}),
              ...(cloudInv ? { inventoryConfig: cloudInv } : {}),
              ...(cloudFin ? { financeConfig: cloudFin } : {}),
              ...(cloudAudit.length > 0 ? { auditLogs: cloudAudit } : {}),
              ...(cloudInt ? { integrations: cloudInt } : {}),
            }),
          });
          if (!hydrateRes.ok) {
            throw new Error('ক্লাউড ডাটা সার্ভারে রিস্টোর করা যায়নি।');
          }
          setIntegrationsReloadKey((k) => k + 1);
          if (!cloudInt) {
            void backupIntegrationsToCloud(uid, true);
          }
          const hydrated = (await hydrateRes.json()) as BootstrapPayload;
          if (isCustomizedSettings(hydrated.settings)) {
            writeLocalSettingsBackup(hydrated.settings);
          }
          setProducts(hydrated.products);
          setSettings(hydrated.settings);
          setLogs(hydrated.logs);
          if (Array.isArray(hydrated.orders)) setOrders(hydrated.orders);
          if (Array.isArray(hydrated.escalations)) setEscalations(hydrated.escalations);
          if (Array.isArray(hydrated.customers)) setCustomers(hydrated.customers);
          if (Array.isArray(hydrated.workspaces)) setWorkspaces(hydrated.workspaces);
          if (Array.isArray(hydrated.teamMembers)) setTeamMembers(hydrated.teamMembers);
          if (hydrated.phoneBridge) setPhoneBridge(hydrated.phoneBridge);
          if (hydrated.wholesaleConfig) {
            const normWs = normalizeWholesaleConfig(hydrated.wholesaleConfig);
            setWholesaleConfig(normWs);
            if (!cloudWs && (normWs.items.length > 0 || normWs.updatedAt)) {
              void saveWholesaleToFirestoreDetailed(uid, normWs).then((r) => {
                if (!r.ok) {
                  setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'wholesale'])));
                  setCloudError(`পাইকারি তালিকা এখনো ক্লাউডে সেভ হয়নি: ${r.error || ''}`);
                }
              });
            }
          } else if (cloudWs) {
            setWholesaleConfig(cloudWs);
          }
          if (hydrated.inventoryConfig) {
            const normInv = normalizeInventoryConfig(hydrated.inventoryConfig);
            setInventoryConfig(normInv);
            const hasInvData =
              normInv.suppliers.length > 0 ||
              normInv.purchases.length > 0 ||
              normInv.movements.length > 0 ||
              normInv.returns.length > 0 ||
              normInv.itemStates.length > 0 ||
              (normInv.orderPurchases?.length || 0) > 0 ||
              Boolean(normInv.updatedAt);
            if (!cloudInv && hasInvData) {
              void saveInventoryToFirestoreDetailed(uid, normInv).then((r) => {
                if (!r.ok) {
                  setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'inventory'])));
                  setCloudError(`ইনভেন্টরি এখনো ক্লাউডে সেভ হয়নি: ${r.error || ''}`);
                }
              });
            }
          } else if (cloudInv) {
            setInventoryConfig(cloudInv);
          }
          if (hydrated.financeConfig) {
            const normFin = normalizeProfitLossConfig(hydrated.financeConfig);
            setFinanceConfig(normFin);
            const hasFinData =
              Object.keys(normFin.dailyEntries || {}).length > 0 ||
              Object.keys(normFin.orderOverrides || {}).length > 0 ||
              Object.keys(normFin.productCostOverrides || {}).length > 0 ||
              Boolean(normFin.updatedAt);
            if (!cloudFin && hasFinData) {
              void saveFinanceToFirestoreDetailed(uid, normFin).then((r) => {
                if (!r.ok) {
                  setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'finance'])));
                  setCloudError(`লাভ-ক্ষতির হিসাব এখনো ক্লাউডে সেভ হয়নি: ${r.error || ''}`);
                }
              });
            }
          } else if (cloudFin) {
            setFinanceConfig(cloudFin);
          }
          if (Array.isArray(hydrated.auditLogs)) {
            setAuditLogs(hydrated.auditLogs);
          } else if (cloudAudit.length > 0) {
            setAuditLogs(cloudAudit);
          }
          const nextC = typeof hydrated.orderCounter === 'number' ? hydrated.orderCounter : 1001;
          setOrderCounter(nextC);
          const nextR = typeof hydrated.revision === 'number' ? hydrated.revision : 0;
          setServerRevision(nextR);
          const mergedSnap: ShopSnapshot = {
            products: hydrated.products,
            settings: hydrated.settings,
            orders: Array.isArray(hydrated.orders) ? hydrated.orders : [],
            escalations: Array.isArray(hydrated.escalations) ? hydrated.escalations : [],
            customers: Array.isArray(hydrated.customers) ? hydrated.customers : [],
            logs: hydrated.logs,
            phoneBridge: hydrated.phoneBridge,
            orderCounter: nextC,
            workspaces: Array.isArray(hydrated.workspaces) ? hydrated.workspaces : [],
            teamMembers: Array.isArray(hydrated.teamMembers) ? hydrated.teamMembers : [],
          };
          latestSnapshotRef.current = mergedSnap;
          // Seed additive diff hashes from verified cloud snapshot — never let defaults overwrite saved cloud settings!
          syncHashesRef.current = computeHashesFromSnapshot(cleanedCloudSnap);
          const cloudDigest = JSON.stringify({
            products: cleanedCloudSnap.products,
            settings: cleanedCloudSnap.settings,
            orders: cleanedCloudSnap.orders,
            escalations: cleanedCloudSnap.escalations,
            customers: cleanedCloudSnap.customers,
            phoneBridge: cleanedCloudSnap.phoneBridge,
            orderCounter: cleanedCloudSnap.orderCounter,
            workspaces: cleanedCloudSnap.workspaces || [],
            teamMembers: cleanedCloudSnap.teamMembers || [],
          });
          const mergedDigest = JSON.stringify({
            products: mergedSnap.products,
            settings: mergedSnap.settings,
            orders: mergedSnap.orders,
            escalations: mergedSnap.escalations,
            customers: mergedSnap.customers,
            phoneBridge: mergedSnap.phoneBridge,
            orderCounter: mergedSnap.orderCounter,
            workspaces: mergedSnap.workspaces || [],
            teamMembers: mergedSnap.teamMembers || [],
          });
          lastPushedDigestRef.current = mergedDigest;
          cloudVerifiedRef.current = true;
          hydrateRetryCountRef.current = 0;
          lastPushedRevRef.current = nextR;
          // If server had strictly newer items OR user edited something while hydrating, save cleanly once
          if (pendingPushRef.current || (mode === 'merge' && mergedDigest !== cloudDigest)) {
            pendingPushRef.current = false;
            void runCloudPush(uid, true);
          }
          setLastSyncedLabel(
            new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
          );
          if (showSuccessNotice) {
            setCloudNotice(
              `ফিরিয়ে আনা হয়েছে: ${hydrated.products.length} টি পণ্য, ${(hydrated.orders || []).length} টি অর্ডার, ${(hydrated.customers || []).length} টি চ্যাট`
            );
          }
        } else {
          // Brand-new empty Firestore account — only push when real shop data exists!
          cloudVerifiedRef.current = true;
          hydrateRetryCountRef.current = 0;
          syncHashesRef.current.shopExists = res.exists;
          if (latestSnapshotRef.current && hasRealShopData(latestSnapshotRef.current)) {
            await runCloudPush(uid, true);
          }
          if (!cloudWs && latestWholesaleRef.current.items.length > 0) {
            void saveWholesaleToFirestoreDetailed(uid, latestWholesaleRef.current).then((r) => {
              if (!r.ok) {
                setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'wholesale'])));
                setCloudError(`পাইকারি তালিকা এখনো ক্লাউডে সেভ হয়নি: ${r.error || ''}`);
              }
            });
          } else if (cloudWs) {
            setWholesaleConfig(cloudWs);
          }
          const localInv = latestInventoryRef.current;
          const localHasInv =
            localInv.suppliers.length > 0 ||
            localInv.purchases.length > 0 ||
            localInv.movements.length > 0 ||
            localInv.returns.length > 0 ||
            localInv.itemStates.length > 0 ||
            (localInv.orderPurchases?.length || 0) > 0;
          if (!cloudInv && localHasInv) {
            void saveInventoryToFirestoreDetailed(uid, localInv).then((r) => {
              if (!r.ok) {
                setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'inventory'])));
                setCloudError(`ইনভেন্টরি এখনো ক্লাউডে সেভ হয়নি: ${r.error || ''}`);
              }
            });
          } else if (cloudInv) {
            setInventoryConfig(cloudInv);
          }
          const localFin = latestFinanceRef.current;
          const localHasFin =
            Object.keys(localFin.dailyEntries || {}).length > 0 ||
            Object.keys(localFin.orderOverrides || {}).length > 0 ||
            Object.keys(localFin.productCostOverrides || {}).length > 0 ||
            Boolean(localFin.updatedAt);
          if (!cloudFin && localHasFin) {
            void saveFinanceToFirestoreDetailed(uid, localFin).then((r) => {
              if (!r.ok) {
                setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'finance'])));
                setCloudError(`লাভ-ক্ষতির হিসাব এখনো ক্লাউডে সেভ হয়নি: ${r.error || ''}`);
              }
            });
          } else if (cloudFin) {
            setFinanceConfig(cloudFin);
          }
          if (cloudAudit.length > 0) {
            setAuditLogs(cloudAudit);
          }
          if (cloudInt) {
            await apiFetch('/api/sync/hydrate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mode, integrations: cloudInt }),
            }).catch(() => {});
            setIntegrationsReloadKey((k) => k + 1);
          } else if (syncHashesRef.current.shopExists) {
            void backupIntegrationsToCloud(uid, true);
          }
          if (showSuccessNotice) {
            setCloudNotice('ক্লাউডে এখনো কোনো পুরোনো ব্যাকআপ পাওয়া যায়নি — নতুন ডাটা যোগ করলেই অটো-সেভ হবে।');
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
          setCloudError('ক্লাউড অনুমতি পাওয়া যায়নি — অনুগ্রহ করে সঠিক Google ইমেইল দিয়ে লগইন করুন।');
        } else if (hydrateRetryCountRef.current < 3) {
          // Auto-retry transient errors after Publish so real data always comes back automatically
          const attempt = hydrateRetryCountRef.current + 1;
          hydrateRetryCountRef.current = attempt;
          const delayMs = attempt === 1 ? 1200 : attempt === 2 ? 2500 : 5000;
          setCloudError(`ক্লাউড থেকে ডাটা পুনরুদ্ধারের চেষ্টা চলছে (${attempt}/3)...`);
          setTimeout(() => {
            void hydrateFromCloud(uid, mode, showSuccessNotice);
          }, delayMs);
        } else {
          setCloudError('ক্লাউড ডাটা লোড করা যায়নি — ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।');
        }
      } finally {
        hydratingRef.current = false;
        setCloudSyncing(false);
      }
    },
    [userRole, runCloudPush, backupIntegrationsToCloud]
  );

  // Initial safe live cloud restore/merge on verified sign-in — wait for userRoleLoaded & effectiveOwnerUid FIRST!
  useEffect(() => {
    if (!authReady || !authUser?.emailVerified || !userRoleLoaded || loading || accessDeniedMessage) return;
    if (!effectiveOwnerUid) return;
    if (hydratedForUidRef.current === effectiveOwnerUid) return;
    hydratedForUidRef.current = effectiveOwnerUid;
    void hydrateFromCloud(effectiveOwnerUid, 'merge', false);
  }, [authReady, authUser, userRoleLoaded, loading, accessDeniedMessage, effectiveOwnerUid, hydrateFromCloud]);

  // Sync team members list to /shops/{ownerId}/members/{email} so Firestore rules enforce roles live
  useEffect(() => {
    if (!authReady || !authUser?.emailVerified || isShopLinkSession) return;
    if (userRole !== 'owner' || !effectiveOwnerUid || !cloudVerifiedRef.current) return;
    if (teamMembers.length === 0) return;
    void syncTeamMembersToFirestore(effectiveOwnerUid, teamMembers);
  }, [authReady, authUser, isShopLinkSession, userRole, effectiveOwnerUid, teamMembers]);

  // Real-time live Firebase listener (onSnapshot) for ALL shop data across devices
  useEffect(() => {
    if (!authReady || !authUser?.emailVerified || isShopLinkSession || accessDeniedMessage) return;
    if (!effectiveOwnerUid || !userRoleLoaded) return;
    const canReadFinance = ROLE_RANK[userRole] >= ROLE_RANK.admin;
    const stampLive = () =>
      setLastSyncedLabel(
        new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
      );
    const unsub = subscribeToLiveShopUpdates(effectiveOwnerUid, canReadFinance, {
      onShopRoot: (incoming) => {
        if (!cloudVerifiedRef.current || pushInFlightRef.current || hydratingRef.current) return;
        setSettings((prev) => {
          if (
            prev.updatedAt &&
            incoming.settings.updatedAt &&
            prev.updatedAt > incoming.settings.updatedAt
          ) {
            return prev;
          }
          if (isCustomizedSettings(incoming.settings)) {
            writeLocalSettingsBackup(incoming.settings);
          }
          return incoming.settings;
        });
        setPhoneBridge((prev) => {
          if (
            prev.updatedAt &&
            incoming.phoneBridge.updatedAt &&
            prev.updatedAt > incoming.phoneBridge.updatedAt
          ) {
            return prev;
          }
          return incoming.phoneBridge;
        });
        setOrderCounter((prev) => Math.max(prev, incoming.orderCounter));
        if (incoming.workspaces.length > 0) setWorkspaces(incoming.workspaces);
        if (incoming.teamMembers.length > 0) setTeamMembers(incoming.teamMembers);
        syncHashesRef.current.shop = JSON.stringify({
          settings: incoming.settings,
          phoneBridge: incoming.phoneBridge,
          orderCounter: incoming.orderCounter,
          workspaces: incoming.workspaces,
          teamMembers: incoming.teamMembers,
        });
        stampLive();
      },
      onProducts: (incomingProducts) => {
        if (!cloudVerifiedRef.current || pushInFlightRef.current || hydratingRef.current) return;
        const tomb = pendingDeletesRef.current.products;
        const filtered = incomingProducts.filter(
          (p) => !tomb.has(p.id) && !tomb.has(safeDocId(p.id))
        );
        if (filtered.length === 0) return;
        setProducts((prev) => {
          const prevJson = JSON.stringify(prev);
          const nextJson = JSON.stringify(filtered);
          if (prevJson === nextJson) return prev;
          return filtered;
        });
        const nextMap = new Map<string, string>();
        for (const p of filtered) {
          nextMap.set(safeDocId(p.id), JSON.stringify(p));
        }
        syncHashesRef.current.products = nextMap;
        stampLive();
      },
      onOrders: (incomingOrders) => {
        if (!cloudVerifiedRef.current || pushInFlightRef.current || hydratingRef.current) return;
        const tomb = pendingDeletesRef.current.orders;
        const filtered = incomingOrders.filter(
          (o) => !tomb.has(o.id) && !tomb.has(safeDocId(o.id))
        );
        setOrders((prev) => {
          const prevJson = JSON.stringify(prev);
          const nextJson = JSON.stringify(filtered);
          if (prevJson === nextJson) return prev;
          return filtered;
        });
        const nextMap = new Map<string, string>();
        for (const o of filtered) {
          nextMap.set(safeDocId(o.id), JSON.stringify(o));
        }
        syncHashesRef.current.orders = nextMap;
        stampLive();
      },
      onEscalations: (incomingEsc) => {
        if (!cloudVerifiedRef.current || pushInFlightRef.current || hydratingRef.current) return;
        const tomb = pendingDeletesRef.current.escalations;
        const filtered = incomingEsc.filter(
          (e) => !tomb.has(e.id) && !tomb.has(safeDocId(e.id))
        );
        setEscalations((prev) => {
          const prevJson = JSON.stringify(prev);
          const nextJson = JSON.stringify(filtered);
          if (prevJson === nextJson) return prev;
          return filtered;
        });
        const nextMap = new Map<string, string>();
        for (const e of filtered) {
          nextMap.set(safeDocId(e.id), JSON.stringify(e));
        }
        syncHashesRef.current.escalations = nextMap;
      },
      onCustomers: (incomingCust) => {
        if (!cloudVerifiedRef.current || pushInFlightRef.current || hydratingRef.current) return;
        setCustomers((prev) => {
          const prevJson = JSON.stringify(prev);
          const nextJson = JSON.stringify(incomingCust);
          if (prevJson === nextJson) return prev;
          return incomingCust;
        });
        const nextMap = new Map<string, string>();
        for (const c of incomingCust) {
          nextMap.set(safeDocId(c.key), JSON.stringify(c));
        }
        syncHashesRef.current.customers = nextMap;
      },
      onWholesale: (incomingWs) => {
        setWholesaleConfig((prev) => {
          if (prev.updatedAt && incomingWs.updatedAt && prev.updatedAt > incomingWs.updatedAt) {
            return prev;
          }
          return incomingWs;
        });
        stampLive();
      },
      onInventory: (incomingInv) => {
        setInventoryConfig((prev) => {
          if (prev.updatedAt && incomingInv.updatedAt && prev.updatedAt > incomingInv.updatedAt) {
            return prev;
          }
          return incomingInv;
        });
        stampLive();
      },
      onFinance: (incomingFin) => {
        setFinanceConfig((prev) => {
          if (prev.updatedAt && incomingFin.updatedAt && prev.updatedAt > incomingFin.updatedAt) {
            return prev;
          }
          return incomingFin;
        });
      },
      onAuditLogs: (rows) => {
        for (const r of rows) {
          if (r.id) syncedAuditIdsRef.current.add(r.id);
        }
        setAuditLogs((prev) => {
          const map = new Map<string, AuditLogEntry>();
          for (const item of [...rows, ...prev]) {
            if (item.id && !map.has(item.id)) map.set(item.id, item);
          }
          return Array.from(map.values())
            .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
            .slice(0, 300);
        });
      },
    });
    return unsub;
  }, [authReady, authUser, isShopLinkSession, accessDeniedMessage, effectiveOwnerUid, userRoleLoaded, userRole]);

  // Automatic background re-sync whenever internet reconnects (zero manual clicks)
  useEffect(() => {
    if (!authReady || !authUser?.emailVerified || !userRoleLoaded || !effectiveOwnerUid) return;
    const onOnline = () => {
      void hydrateFromCloud(effectiveOwnerUid, 'merge', false);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [authReady, authUser, userRoleLoaded, effectiveOwnerUid, hydrateFromCloud]);

  // Flush pending cloud save immediately before tab closes / publishes / hides
  useEffect(() => {
    if (!authReady || !authUser?.emailVerified || !userRoleLoaded || !effectiveOwnerUid) return;
    if (ROLE_RANK[userRole] < ROLE_RANK.moderator) return;
    const flushNow = () => {
      if (cloudVerifiedRef.current && latestSnapshotRef.current) {
        void runCloudPush(effectiveOwnerUid, false);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [authReady, authUser, userRoleLoaded, effectiveOwnerUid, userRole, runCloudPush]);

  // Keep latestSnapshotRef synced with immediate local UI mutations too
  useEffect(() => {
    if (loading) return;
    latestSnapshotRef.current = {
      products,
      settings,
      orders,
      escalations,
      customers,
      logs,
      phoneBridge,
      orderCounter,
      workspaces,
      teamMembers,
    };
  }, [loading, products, settings, orders, escalations, customers, logs, phoneBridge, orderCounter, workspaces, teamMembers]);

  // Flush explicit user edits immediately (0ms wait!) so Publishing right after saving NEVER loses anything
  const flushSnapshotPatchNow = useCallback(
    (patch: Partial<ShopSnapshot>) => {
      const base = latestSnapshotRef.current || {
        products,
        settings,
        orders,
        escalations,
        customers,
        logs,
        phoneBridge,
        orderCounter,
        workspaces,
        teamMembers,
      };
      latestSnapshotRef.current = { ...base, ...patch };
      if (authUser?.emailVerified && effectiveOwnerUid && ROLE_RANK[userRole] >= ROLE_RANK.moderator) {
        if (cloudVerifiedRef.current) {
          void runCloudPush(effectiveOwnerUid, true);
        } else {
          // Queue instead of dropping edits made during initial hydration right after Publish!
          pendingPushRef.current = true;
        }
      }
    },
    [
      authUser,
      effectiveOwnerUid,
      userRole,
      products,
      settings,
      orders,
      escalations,
      customers,
      logs,
      phoneBridge,
      orderCounter,
      workspaces,
      teamMembers,
      runCloudPush,
    ]
  );

  // Instant debounced auto-push (500ms) on ANY real content change — never waits for 6s polling!
  useEffect(() => {
    if (!authReady || !authUser?.emailVerified || !userRoleLoaded || loading || accessDeniedMessage) return;
    if (!effectiveOwnerUid || ROLE_RANK[userRole] < ROLE_RANK.moderator) return;
    if (!cloudVerifiedRef.current) return;
    if (hydratedForUidRef.current !== effectiveOwnerUid) return;
    const digest = JSON.stringify({
      products,
      settings,
      orders,
      escalations,
      customers,
      phoneBridge,
      orderCounter,
      workspaces,
      teamMembers,
    });
    if (digest === lastPushedDigestRef.current && lastPushedRevRef.current === serverRevision) {
      return;
    }
    const timer = setTimeout(() => {
      void runCloudPush(effectiveOwnerUid, false);
    }, 500);
    return () => clearTimeout(timer);
  }, [
    authReady,
    authUser,
    userRoleLoaded,
    loading,
    accessDeniedMessage,
    effectiveOwnerUid,
    userRole,
    serverRevision,
    products,
    settings,
    orders,
    escalations,
    customers,
    phoneBridge,
    orderCounter,
    workspaces,
    teamMembers,
    runCloudPush,
  ]);

  const handleExplicitCloudDelete = useCallback(
    async (sub: 'products' | 'orders' | 'escalations', id: string): Promise<boolean> => {
      if (!authUser?.emailVerified || !effectiveOwnerUid) return true;
      const hashedId = safeDocId(id);
      // 1. Register persistent tombstone & clear hash SYNCHRONOUSLY before any push can fire
      pendingDeletesRef.current[sub].add(id);
      pendingDeletesRef.current[sub].add(hashedId);
      writeDeletedTombstones(effectiveOwnerUid, pendingDeletesRef.current);
      syncHashesRef.current[sub].delete(hashedId);
      try {
        await deleteFirestoreDoc(effectiveOwnerUid, sub, id);
        return true;
      } catch {
        try {
          await new Promise((r) => setTimeout(r, 700));
          await deleteFirestoreDoc(effectiveOwnerUid, sub, id);
          return true;
        } catch {
          setCloudError(
            'ক্লাউড ডাটাবেস থেকে স্থায়ীভাবে মুছতে সমস্যা হয়েছে — ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'
          );
          return false;
        }
      }
    },
    [authUser, effectiveOwnerUid]
  );

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => ROLE_RANK[userRole] >= ROLE_RANK[item.minRole]
  );

  // Redirect moderators/staff automatically if active tab requires higher role
  useEffect(() => {
    if (loading || !isAuthenticated || accessDeniedMessage) return;
    const current = NAV_ITEMS.find((item) => item.key === activeTab);
    if (current && ROLE_RANK[userRole] < ROLE_RANK[current.minRole]) {
      setActiveTab('orders');
    }
  }, [loading, isAuthenticated, accessDeniedMessage, userRole, activeTab]);

  // Global Ctrl+K / Cmd+K shortcut for instant Command Palette launcher
  useEffect(() => {
    if (!isAuthenticated || accessDeniedMessage) return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAuthenticated, accessDeniedMessage]);

  async function handleCloudSignIn(loginHintEmail?: string) {
    setCloudError(null);
    setError(null);
    try {
      await signInWithGoogle(loginHintEmail);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked') {
        setCloudError(
          'ব্রাউজার পপআপ ব্লক করেছে। পপআপ অনুমতি চালু করে আবার চেষ্টা করুন অথবা ইমেইল ও পাসওয়ার্ড ব্যবহার করুন।'
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setCloudError('লগইন উইন্ডো বন্ধ করা হয়েছে। আবার অ্যাকাউন্ট বেছে নিন।');
      } else {
        setCloudError(formatAuthErrorBn(err));
      }
    }
  }

  async function handleResendVerification() {
    setVerifyBusy(true);
    setVerifyMsg(null);
    try {
      await resendVerificationEmail();
      setVerifyMsg('যাচাই লিংক আবার পাঠানো হয়েছে — ইমেইল ইনবক্স (বা Spam) চেক করুন।');
    } catch (err) {
      setVerifyMsg(formatAuthErrorBn(err));
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleCheckVerification() {
    setVerifyBusy(true);
    setVerifyMsg(null);
    try {
      if (auth.currentUser) {
        await auth.currentUser.reload();
        if (auth.currentUser.emailVerified) {
          await auth.currentUser.getIdToken(true);
          setAuthUser(auth.currentUser);
          setLoading(true);
          setVerifyMsg(null);
        } else {
          setVerifyMsg('এখনো ইমেইল ভেরিফাই হয়নি। ইমেইলের লিংকে ক্লিক করে আবার চেষ্টা করুন।');
        }
      }
    } catch (err) {
      setVerifyMsg(formatAuthErrorBn(err));
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleShopLinkSubmit(e: React.FormEvent) {
    e.preventDefault();
    const token = extractShopTokenFromInput(shopLinkInput);
    if (!token) {
      setCloudError('সঠিক শপ লগইন লিংক পেস্ট করুন (যেমন: https://.../?access=shop_...)।');
      return;
    }
    setShopLinkBusy(true);
    setCloudError(null);
    setError(null);
    setShopAccessToken(token);
    try {
      const res = await apiFetch('/api/bootstrap');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        clearShopAccessToken();
        setCloudError(data?.error || 'লগইন লিংকটি অবৈধ বা মেয়াদ শেষ হয়ে গেছে।');
        return;
      }
      setShopLinkInput('');
      setAccessDeniedMessage(null);
      setLoading(true);
      setShopSession({
        workspaceId: data.workspaceId || 'shop',
        shopName: data.authShopName || data.settings?.shopName || 'শপ ড্যাশবোর্ড',
        ownerEmail: data.authEmail || '',
      });
    } catch {
      clearShopAccessToken();
      setCloudError('সার্ভারে সংযোগ করা যায়নি — পুনরায় চেষ্টা করুন।');
    } finally {
      setShopLinkBusy(false);
    }
  }

  async function handleCloudSignOut() {
    clearShopAccessToken();
    setShopSession(null);
    setAccessDeniedMessage(null);
    setCloudError(null);
    setLoading(false);
    try {
      if (auth.currentUser) {
        await logOutFirebase();
      }
    } catch {
      // ignore sign-out error
    }
  }

  async function handleClearLogs() {
    const res = await apiFetch('/api/logs', { method: 'DELETE' });
    if (res.ok) {
      setLogs([]);
    }
  }

  function handleSelectTab(tab: TabKey) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  // Show loading splash while checking auth session
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#060a12] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="h-9 w-9 mx-auto rounded-full border-2 border-teal-400 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-300">সুরক্ষিত সংযোগ যাচাই হচ্ছে...</p>
        </div>
      </div>
    );
  }

  // Strict Login Gate: Futuristic Obsidian Split Login with saved Google account chooser
  if (!isAuthenticated) {
    return (
      <LoginScreen
        cloudError={cloudError}
        shopLinkInput={shopLinkInput}
        shopLinkBusy={shopLinkBusy}
        onShopLinkInputChange={setShopLinkInput}
        onShopLinkSubmit={handleShopLinkSubmit}
        onGoogleSignIn={handleCloudSignIn}
      />
    );
  }

  // Strict Email Verification Gate for Email/Password accounts (required by Firestore security rules)
  if (isEmailUnverified) {
    return (
      <div className="min-h-screen bg-[#060a12] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#0b1220] rounded-2xl border border-teal-400/25 p-7 text-center space-y-5 shadow-2xl">
          <div className="h-12 w-12 mx-auto rounded-2xl bg-teal-500/15 border border-teal-400/30 text-teal-300 flex items-center justify-center">
            <MailCheck className="h-6 w-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-lg font-semibold text-white">ইমেইল যাচাই করুন</h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              নিরাপদ লাইভ Firebase অ্যাক্সেসের জন্য আপনার ইমেইলে পাঠানো যাচাই লিংকে ক্লিক করুন।
            </p>
            {activeEmailLabel && (
              <p className="text-xs font-mono text-teal-200 bg-white/[0.04] border border-white/[0.08] rounded-xl py-2.5 px-3 break-all">
                {activeEmailLabel}
              </p>
            )}
            {verifyMsg && (
              <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-400/25 rounded-xl py-2 px-3">
                {verifyMsg}
              </p>
            )}
          </div>
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={verifyBusy}
              onClick={() => void handleCheckVerification()}
              className="w-full h-10 px-5 bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${verifyBusy ? 'animate-spin' : ''}`} />
              যাচাই হয়েছে — প্রবেশ করুন
            </button>
            <button
              type="button"
              disabled={verifyBusy}
              onClick={() => void handleResendVerification()}
              className="w-full h-10 px-5 bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-white text-xs font-medium rounded-xl cursor-pointer disabled:opacity-60"
            >
              আবার যাচাই লিংক পাঠান
            </button>
            <button
              type="button"
              onClick={() => void handleCloudSignOut()}
              className="w-full h-9 text-xs text-slate-400 hover:text-rose-300 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              অন্য অ্যাকাউন্টে লগইন করুন
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Unauthorized / suspended / expired account gate (403)
  if (accessDeniedMessage) {
    return (
      <div className="min-h-screen bg-[#060a12] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#0b1220] rounded-2xl border border-rose-400/25 p-7 text-center space-y-5">
          <div className="h-12 w-12 mx-auto rounded-2xl bg-rose-500/15 border border-rose-400/30 text-rose-300 flex items-center justify-center">
            <Lock className="h-6 w-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-lg font-semibold text-white">অনুমতি প্রয়োজন</h1>
            <p className="text-sm text-slate-300 leading-relaxed">{accessDeniedMessage}</p>
            {activeEmailLabel && (
              <p className="text-xs font-mono text-slate-200 bg-white/[0.04] border border-white/[0.08] rounded-xl py-2.5 px-3">
                {activeEmailLabel}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleCloudSignOut()}
            className="h-10 px-5 bg-white hover:bg-slate-100 text-slate-950 text-sm font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            অন্য অ্যাকাউন্টে লগইন করুন
          </button>
        </div>
      </div>
    );
  }

  const activeNav =
    visibleNavItems.find((item) => item.key === activeTab) ?? visibleNavItems[0] ?? NAV_ITEMS[0];

  const todayDhakaBadge = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const openEscCount = escalations.filter((e) => e.status === 'open').length;
  const dueCrmCount = customers.filter((c) => c.followUpDate && c.followUpDate <= todayDhakaBadge).length;
  const teamAlertCount = (() => {
    if (userRole !== 'owner' || isShopLinkSession) return 0;
    const [ty, tm, td] = todayDhakaBadge.split('-').map(Number);
    const todayMs = Date.UTC(ty, tm - 1, td);
    return workspaces.filter((ws) => {
      if (ws.id === 'main-shop') return false;
      if ((ws.balanceDue || 0) > 0) return true;
      if (ws.expiresAt && /^\d{4}-\d{2}-\d{2}$/.test(ws.expiresAt)) {
        const [ey, em, ed] = ws.expiresAt.split('-').map(Number);
        const daysLeft = Math.round((Date.UTC(ey, em - 1, ed) - todayMs) / 86400000);
        return daysLeft <= (ws.reminderDaysBefore ?? 7);
      }
      return false;
    }).length;
  })();

  const groupedOrder: NavGroupKey[] = ['home', 'operations', 'catalog', 'automation'];

  function renderNavBadge(key: TabKey) {
    if (key === 'escalations' && openEscCount > 0) {
      return (
        <span className="text-[11px] font-mono font-semibold text-rose-300 tabular-nums shrink-0">
          {openEscCount}
        </span>
      );
    }
    if (key === 'crm' && dueCrmCount > 0) {
      return (
        <span className="text-[11px] font-mono font-semibold text-teal-300 tabular-nums shrink-0">
          {dueCrmCount}
        </span>
      );
    }
    if (key === 'team' && teamAlertCount > 0) {
      return (
        <span className="text-[11px] font-mono font-semibold text-amber-300 tabular-nums shrink-0">
          {teamAlertCount}
        </span>
      );
    }
    return null;
  }

  return (
    <div className="min-h-screen workspace-canvas text-slate-900 flex">
      {/* Desktop Obsidian Glass Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[#0b1220] text-slate-200 border-r border-slate-800/80 sticky top-0 h-screen">
        <div className="h-16 px-5 border-b border-white/[0.06] flex items-center">
          <button
            type="button"
            onClick={() => handleSelectTab('overview')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer"
          >
            <div className="h-8 w-8 rounded-lg bg-teal-500/15 border border-teal-400/30 text-teal-300 flex items-center justify-center shrink-0">
              <ShieldCheck className="h-4.5 w-4.5" strokeWidth={1.75} />
            </div>
            <span className="font-display text-base font-semibold tracking-tight text-white">
              বার্তা অটো
            </span>
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto obsidian-scroll">
          {groupedOrder.map((groupKey) => {
            const items = visibleNavItems.filter((item) => item.group === groupKey);
            if (items.length === 0) return null;
            return (
              <div key={groupKey} className="space-y-1">
                <p className="px-3 pb-1 text-[11px] font-medium text-slate-400/80">
                  {NAV_GROUP_LABELS[groupKey]}
                </p>
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleSelectTab(item.key)}
                      className={`w-full h-9 px-3 rounded-lg flex items-center gap-2.5 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-white/[0.1] text-white'
                          : 'text-slate-300/90 hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${active ? 'text-teal-300' : 'text-slate-400'}`}
                        strokeWidth={1.75}
                      />
                      <span className="truncate flex-1 text-left">{item.label}</span>
                      {renderNavBadge(item.key)}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-white/[0.06] space-y-2.5">
          {authUser && !isShopLinkSession && (
            <div className="px-3 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      cloudError || pendingCloudAreas.length > 0
                        ? 'bg-amber-400'
                        : cloudSyncing
                          ? 'bg-teal-300 animate-pulse'
                          : 'bg-emerald-400'
                    }`}
                  />
                  <span className="text-[11px] font-medium text-slate-200 truncate">
                    {cloudError || pendingCloudAreas.length > 0
                      ? 'সিঙ্ক বাকি আছে'
                      : cloudSyncing
                        ? 'লাইভ সেভ হচ্ছে...'
                        : 'লাইভ Firebase চালু'}
                  </span>
                </div>
                {lastSyncedLabel && !cloudError && pendingCloudAreas.length === 0 && (
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    {lastSyncedLabel}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {(cloudError || pendingCloudAreas.length > 0) && effectiveOwnerUid && (
                  <button
                    type="button"
                    disabled={cloudSyncing}
                    onClick={() => void pushAllToCloud(effectiveOwnerUid)}
                    className="flex-1 h-7 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-amber-200 text-[11px] font-medium cursor-pointer disabled:opacity-60"
                  >
                    এখনই সেভ
                  </button>
                )}
                {ROLE_RANK[userRole] >= ROLE_RANK.admin && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuditLogOpen(true);
                      setAuditLogsLoading(true);
                      void apiFetch('/api/audit-logs')
                        .then((r) => (r.ok ? r.json() : null))
                        .then((d) => {
                          if (d && Array.isArray(d.auditLogs)) {
                            setAuditLogs(d.auditLogs);
                          }
                        })
                        .catch(() => {})
                        .finally(() => setAuditLogsLoading(false));
                    }}
                    className="flex-1 h-7 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <History className="h-3 w-3 shrink-0" />
                    পরিবর্তন লগ
                  </button>
                )}
              </div>
            </div>
          )}
          <PWAInstallButton variant="dark" />
          <div className="pt-1 px-1 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-white truncate">
                {isShopLinkSession && shopSession?.shopName ? shopSession.shopName : settings.shopName}
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                {(() => {
                  const matched = teamMembers.find(
                    (m) => m.email.trim().toLowerCase() === activeEmailLabel.trim().toLowerCase()
                  );
                  return matched?.displayName
                    ? `${matched.displayName} · ${ROLE_SHORT_LABELS[userRole]}`
                    : `${ROLE_SHORT_LABELS[userRole]}${activeEmailLabel ? ` · ${activeEmailLabel}` : ''}`;
                })()}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {authUser && !isShopLinkSession && (
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(true)}
                  title="পাসওয়ার্ড পরিবর্তন"
                  aria-label="পাসওয়ার্ড পরিবর্তন"
                  className="h-8 w-8 rounded-lg bg-white/[0.05] hover:bg-teal-500/20 text-slate-300 hover:text-teal-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCloudSignOut()}
                title="সাইন-আউট"
                aria-label="সাইন-আউট"
                className="h-8 w-8 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Obsidian Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[84vw] bg-[#0b1220] text-slate-200 h-full border-r border-slate-800 flex flex-col">
            <div className="h-16 px-5 border-b border-white/[0.06] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-teal-500/15 border border-teal-400/30 text-teal-300 flex items-center justify-center">
                  <ShieldCheck className="h-4.5 w-4.5" strokeWidth={1.75} />
                </div>
                <span className="font-display text-base font-semibold tracking-tight text-white whitespace-nowrap">
                  বার্তা অটো
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
                aria-label="মেনু বন্ধ করুন"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto obsidian-scroll">
              {groupedOrder.map((groupKey) => {
                const items = visibleNavItems.filter((item) => item.group === groupKey);
                if (items.length === 0) return null;
                return (
                  <div key={groupKey} className="space-y-1">
                    <p className="px-3 pb-1 text-[11px] font-medium text-slate-400/80">
                      {NAV_GROUP_LABELS[groupKey]}
                    </p>
                    {items.map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => handleSelectTab(item.key)}
                          className={`w-full h-10 px-3 rounded-lg flex items-center gap-3 text-sm font-medium whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-white/[0.1] text-white'
                              : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${active ? 'text-teal-300' : 'text-slate-400'}`}
                            strokeWidth={1.75}
                          />
                          <span className="flex-1 text-left truncate">{item.label}</span>
                          {renderNavBadge(item.key)}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/[0.06] space-y-3">
              {authUser && !isShopLinkSession && (
                <div className="px-3 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        cloudError || pendingCloudAreas.length > 0
                          ? 'bg-amber-400'
                          : cloudSyncing
                            ? 'bg-teal-300 animate-pulse'
                            : 'bg-emerald-400'
                      }`}
                    />
                    <span className="text-[11px] font-medium text-slate-200 truncate">
                      {cloudError || pendingCloudAreas.length > 0
                        ? 'সিঙ্ক বাকি আছে'
                        : cloudSyncing
                          ? 'লাইভ সেভ হচ্ছে...'
                          : 'লাইভ Firebase চালু'}
                    </span>
                  </div>
                  {(cloudError || pendingCloudAreas.length > 0) && effectiveOwnerUid && (
                    <button
                      type="button"
                      disabled={cloudSyncing}
                      onClick={() => void pushAllToCloud(effectiveOwnerUid)}
                      className="h-7 px-2.5 rounded-lg bg-amber-500/20 border border-amber-400/30 text-amber-200 text-[11px] font-medium cursor-pointer shrink-0"
                    >
                      এখনই সেভ
                    </button>
                  )}
                </div>
              )}
              <PWAInstallButton variant="dark" />
              {authUser && !isShopLinkSession && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setPasswordModalOpen(true);
                  }}
                  className="w-full h-9 px-3 border border-white/[0.1] bg-white/[0.05] text-slate-200 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  অ্যাকাউন্ট ও পাসওয়ার্ড
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCloudSignOut()}
                className="w-full h-9 px-3 border border-rose-400/25 bg-rose-500/10 text-rose-200 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                সাইন-আউট ({ROLE_SHORT_LABELS[userRole]})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-6 lg:px-8 bg-white border-b border-slate-200/90 flex items-center justify-between gap-4 sticky top-0 z-40 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer"
              aria-label="মেনু খুলুন"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0 text-sm">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap shrink-0">
                {NAV_GROUP_LABELS[activeNav.group]}
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="font-display text-base font-semibold text-slate-900 truncate">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {ROLE_RANK[userRole] >= ROLE_RANK.admin && (
              <button
                type="button"
                onClick={() => {
                  setAuditLogOpen(true);
                  setAuditLogsLoading(true);
                  void apiFetch('/api/audit-logs')
                    .then((r) => (r.ok ? r.json() : null))
                    .then((d) => {
                      if (d && Array.isArray(d.auditLogs)) {
                        setAuditLogs(d.auditLogs);
                      }
                    })
                    .catch(() => {})
                    .finally(() => setAuditLogsLoading(false));
                }}
                className="h-9 px-3 bg-slate-100/90 hover:bg-slate-200/80 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="পরিবর্তন লগ"
              >
                <History className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">পরিবর্তন লগ</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="h-9 px-3 bg-slate-100/90 hover:bg-slate-200/80 text-slate-600 text-xs font-medium rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">দ্রুত খুঁজুন</span>
              <span className="hidden md:inline font-mono text-[10px] text-slate-400">⌘K</span>
            </button>

            <button
              type="button"
              onClick={() =>
                handleSelectTab(activeTab === 'orders' ? 'overview' : 'orders')
              }
              className="h-9 px-4 bg-[#0b1220] hover:bg-slate-800 text-white text-xs font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {activeTab === 'orders' ? 'কমান্ড সেন্টার' : 'অর্ডার'}
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 pb-28 lg:pb-24">
          {(cloudError || pendingCloudAreas.length > 0) && (
            <div className="mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-amber-50 border border-amber-300 rounded-xl text-sm text-amber-950 shadow-2xs">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" />
                <div className="min-w-0">
                  <p className="font-bold text-amber-900">
                    ক্লাউড ব্যাকআপ সতর্কবার্তা — কিছু তথ্য এখনো ক্লাউডে সেভ হয়নি!
                  </p>
                  <p className="text-xs text-amber-800 mt-0.5 break-words">
                    {cloudError || `বাকি অংশ: ${pendingCloudAreas.join(', ')}`}
                  </p>
                </div>
              </div>
              {authUser?.emailVerified && !isShopLinkSession && effectiveOwnerUid && (
                <button
                  type="button"
                  disabled={cloudSyncing}
                  onClick={() => {
                    void pushAllToCloud(effectiveOwnerUid);
                  }}
                  className="shrink-0 h-9 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {cloudSyncing ? 'সেভ হচ্ছে...' : 'এখনই ক্লাউডে সেভ করুন'}
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="mb-6 flex items-start gap-2.5 p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800">
              <AlertCircle className="h-4.5 w-4.5 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="space-y-6">
              <div className="h-44 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="h-28 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
                <div className="h-28 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
                <div className="h-28 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
                <div className="h-28 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
              </div>
              <div className="h-72 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
            </div>
          ) : activeTab === 'overview' ? (
            <CommandOverview
              shopName={isShopLinkSession && shopSession?.shopName ? shopSession.shopName : settings.shopName}
              userRole={userRole}
              orders={orders}
              products={products}
              customers={customers}
              escalations={escalations}
              phoneBridge={phoneBridge}
              replyStats={replyStats}
              settings={settings}
              onNavigate={(tab) => handleSelectTab(tab)}
              onOpenCommandPalette={() => setCommandOpen(true)}
              onSettingsChange={(nextSettings) => {
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ settings: nextSettings });
              }}
              onPhoneBridgeChange={(nextPb) => {
                setPhoneBridge(nextPb);
                flushSnapshotPatchNow({ phoneBridge: nextPb });
              }}
            />
          ) : activeTab === 'phone' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <PhoneBridgeView
              phoneBridge={phoneBridge}
              logs={logs}
              onPhoneBridgeChange={(nextPb) => {
                setPhoneBridge(nextPb);
                flushSnapshotPatchNow({ phoneBridge: nextPb });
              }}
              onLogAdded={(log) =>
                setLogs((prev) =>
                  prev.some((existing) => existing.id === log.id) ? prev : [log, ...prev]
                )
              }
            />
          ) : activeTab === 'orders' ? (
            <OrdersView
              orders={orders}
              products={products}
              customers={customers}
              settings={settings}
              onOrdersChange={(nextOrders) => {
                setOrders(nextOrders);
                flushSnapshotPatchNow({ orders: nextOrders });
              }}
              onDeleteOrder={(id) => handleExplicitCloudDelete('orders', id)}
            />
          ) : activeTab === 'reports' ? (
            <ReportsView
              orders={orders}
              products={products}
              escalations={escalations}
              customers={customers}
              shopName={settings.shopName}
              onNavigateTab={(tab) => handleSelectTab(tab)}
            />
          ) : activeTab === 'profit-loss' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <ProfitLossView
              orders={orders}
              products={products}
              wholesaleConfig={wholesaleConfig}
              inventoryConfig={inventoryConfig}
              settings={settings}
              financeConfig={financeConfig}
              onFinanceSaved={async (next, auditEntry) => {
                const norm = normalizeProfitLossConfig(next);
                setFinanceConfig(norm);
                if (auditEntry) {
                  setAuditLogs((prev) => [auditEntry, ...prev].slice(0, 300));
                }
                if (!authUser?.emailVerified || isShopLinkSession || !effectiveOwnerUid) {
                  const errMsg = 'ক্লাউডে সেভ করতে ভেরিফাইড ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।';
                  setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'finance'])));
                  setCloudError(`লাভ-ক্ষতির হিসাব এখনো ক্লাউডে সেভ হয়নি: ${errMsg}`);
                  return { ok: false, error: errMsg };
                }
                const res = await saveFinanceToFirestoreDetailed(effectiveOwnerUid, norm);
                if (auditEntry) {
                  void saveAuditLogsToFirestore(effectiveOwnerUid, [auditEntry]).then((ar) => {
                    if (ar.ok && auditEntry.id) syncedAuditIdsRef.current.add(auditEntry.id);
                  });
                }
                if (!res.ok) {
                  setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'finance'])));
                  setCloudError(`লাভ-ক্ষতির হিসাব এখনো ক্লাউডে সেভ হয়নি: ${res.error || ''}`);
                } else {
                  setPendingCloudAreas((prev) => prev.filter((a) => a !== 'finance'));
                  setLastSyncedLabel(
                    new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
                  );
                }
                return res;
              }}
            />
          ) : activeTab === 'crm' ? (
            <CrmView
              userRole={userRole}
              orders={orders}
              products={products}
              settings={settings}
              onOrderCreated={(created) => {
                setOrders((prev) => {
                  const exists = prev.some((o) => o.id === created.id);
                  return exists
                    ? prev.map((o) => (o.id === created.id ? created : o))
                    : [created, ...prev];
                });
              }}
              onNavigateToOrders={() => setActiveTab('orders')}
              onCustomersUpdated={(nextCustomers) => {
                setCustomers(nextCustomers);
              }}
              onBackupRestored={(payload) => {
                if (authUser) {
                  for (const p of payload.products) {
                    pendingDeletesRef.current.products.delete(p.id);
                    pendingDeletesRef.current.products.delete(safeDocId(p.id));
                  }
                  for (const o of payload.orders) {
                    pendingDeletesRef.current.orders.delete(o.id);
                    pendingDeletesRef.current.orders.delete(safeDocId(o.id));
                  }
                  for (const e of payload.escalations) {
                    pendingDeletesRef.current.escalations.delete(e.id);
                    pendingDeletesRef.current.escalations.delete(safeDocId(e.id));
                  }
                  if (effectiveOwnerUid) {
                    writeDeletedTombstones(effectiveOwnerUid, pendingDeletesRef.current);
                  }
                }
                setProducts(payload.products);
                setSettings(payload.settings);
                writeLocalSettingsBackup(payload.settings);
                setOrders(payload.orders);
                setEscalations(payload.escalations);
                setCustomers(payload.customers);
                flushSnapshotPatchNow({
                  products: payload.products,
                  settings: payload.settings,
                  orders: payload.orders,
                  escalations: payload.escalations,
                  customers: payload.customers,
                });
                setServerRevision((r) => r + 1);
              }}
            />
          ) : activeTab === 'escalations' ? (
            <EscalationsView
              escalations={escalations}
              settings={settings}
              onEscalationsChange={(nextEsc) => {
                setEscalations(nextEsc);
                flushSnapshotPatchNow({ escalations: nextEsc });
              }}
              onDeleteEscalation={(id) => handleExplicitCloudDelete('escalations', id)}
            />
          ) : activeTab === 'wholesale' ? (
            <WholesaleView
              products={products}
              settings={settings}
              wholesaleConfig={wholesaleConfig}
              userRole={userRole}
              onWholesaleSaved={async (next, auditEntry) => {
                setWholesaleConfig(next);
                if (auditEntry) {
                  setAuditLogs((prev) => [auditEntry, ...prev].slice(0, 300));
                }
                if (!authUser?.emailVerified || isShopLinkSession || !effectiveOwnerUid) {
                  const errMsg = 'ক্লাউডে সেভ করতে ভেরিফাইড ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।';
                  setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'wholesale'])));
                  setCloudError(`পাইকারি তালিকা এখনো ক্লাউডে সেভ হয়নি: ${errMsg}`);
                  return { ok: false, error: errMsg };
                }
                const res = await saveWholesaleToFirestoreDetailed(effectiveOwnerUid, next);
                if (auditEntry) {
                  void saveAuditLogsToFirestore(effectiveOwnerUid, [auditEntry]).then((ar) => {
                    if (ar.ok && auditEntry.id) syncedAuditIdsRef.current.add(auditEntry.id);
                  });
                }
                if (!res.ok) {
                  setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'wholesale'])));
                  setCloudError(`পাইকারি তালিকা এখনো ক্লাউডে সেভ হয়নি: ${res.error || ''}`);
                } else {
                  setPendingCloudAreas((prev) => prev.filter((a) => a !== 'wholesale'));
                  setLastSyncedLabel(
                    new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
                  );
                }
                return res;
              }}
            />
          ) : activeTab === 'inventory' ? (
            <InventoryView
              products={products}
              orders={orders}
              inventoryConfig={inventoryConfig}
              userRole={userRole}
              shopName={settings.shopName}
              shopPhone={settings.orderPhone}
              onInventorySaved={async (next) => {
                const prevInv = inventoryConfig;
                setInventoryConfig(next);
                const auditEntry: AuditLogEntry = {
                  id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                  timestamp: new Date().toISOString(),
                  area: 'inventory',
                  action: 'updated',
                  actorEmail: activeEmailLabel,
                  actorRole: userRole,
                  summary: 'ইনভেন্টরি ও সাপ্লায়ার তথ্য আপডেট হয়েছে',
                  beforeSummary: `সাপ্লায়ার: ${prevInv.suppliers.length}, ক্রয়: ${prevInv.purchases.length}, পেমেন্ট: ${prevInv.payments.length}, অর্ডার-ক্রয়: ${(prevInv.orderPurchases || []).length}`,
                  afterSummary: `সাপ্লায়ার: ${next.suppliers.length}, ক্রয়: ${next.purchases.length}, পেমেন্ট: ${next.payments.length}, অর্ডার-ক্রয়: ${(next.orderPurchases || []).length}`,
                };
                setAuditLogs((prev) => [auditEntry, ...prev].slice(0, 300));
                if (!authUser?.emailVerified || isShopLinkSession || !effectiveOwnerUid) {
                  const errMsg = 'ক্লাউডে সেভ করতে ভেরিফাইড ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।';
                  setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'inventory'])));
                  setCloudError(`ইনভেন্টরি এখনো ক্লাউডে সেভ হয়নি: ${errMsg}`);
                  return false;
                }
                const res = await saveInventoryToFirestoreDetailed(effectiveOwnerUid, next);
                void saveAuditLogsToFirestore(effectiveOwnerUid, [auditEntry]).then((ar) => {
                  if (ar.ok && auditEntry.id) syncedAuditIdsRef.current.add(auditEntry.id);
                });
                if (!res.ok) {
                  setPendingCloudAreas((prev) => Array.from(new Set([...prev, 'inventory'])));
                  setCloudError(`ইনভেন্টরি এখনো ক্লাউডে সেভ হয়নি: ${res.error || ''}`);
                  return false;
                }
                setPendingCloudAreas((prev) => prev.filter((a) => a !== 'inventory'));
                setLastSyncedLabel(
                  new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
                );
                return true;
              }}
            />
          ) : activeTab === 'simulator' && ROLE_RANK[userRole] >= ROLE_RANK.moderator ? (
            <SimulatorView
              products={products}
              settings={settings}
              logs={logs}
              phoneBridge={phoneBridge}
              onLogAdded={(log) => setLogs((prev) => [log, ...prev])}
              onNavigatePhone={() => handleSelectTab('phone')}
              onNavigateCatalog={() => handleSelectTab('catalog')}
            />
          ) : activeTab === 'catalog' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <CatalogView
              products={products}
              onProductsChange={(nextProducts) => {
                setProducts(nextProducts);
                flushSnapshotPatchNow({ products: nextProducts });
              }}
              onDeleteProduct={(id) => handleExplicitCloudDelete('products', id)}
              onKnowledgeImported={(nextProducts, nextSettings) => {
                if (effectiveOwnerUid) {
                  for (const p of nextProducts) {
                    pendingDeletesRef.current.products.delete(p.id);
                    pendingDeletesRef.current.products.delete(safeDocId(p.id));
                  }
                  writeDeletedTombstones(effectiveOwnerUid, pendingDeletesRef.current);
                }
                setProducts(nextProducts);
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ products: nextProducts, settings: nextSettings });
              }}
              onNavigateAiPolicy={() => handleSelectTab('ai-policy')}
            />
          ) : activeTab === 'ai-policy' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <AiPolicyView
              products={products}
              settings={settings}
              onSettingsSaved={(nextSettings) => {
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ settings: nextSettings });
              }}
              onKnowledgeImported={(nextProducts, nextSettings) => {
                if (effectiveOwnerUid) {
                  for (const p of nextProducts) {
                    pendingDeletesRef.current.products.delete(p.id);
                    pendingDeletesRef.current.products.delete(safeDocId(p.id));
                  }
                  writeDeletedTombstones(effectiveOwnerUid, pendingDeletesRef.current);
                }
                setProducts(nextProducts);
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ products: nextProducts, settings: nextSettings });
              }}
              onNavigateCatalog={() => handleSelectTab('catalog')}
            />
          ) : activeTab === 'integrations' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <IntegrationsView
              reloadKey={integrationsReloadKey}
              onIntegrationsSaved={
                authUser?.emailVerified && !isShopLinkSession && userRole === 'owner' && effectiveOwnerUid
                  ? () => backupIntegrationsToCloud(effectiveOwnerUid, false)
                  : undefined
              }
            />
          ) : activeTab === 'team' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <TeamSaasView
              settings={settings}
              teamMembers={teamMembers}
              workspaces={workspaces}
              aiProviders={aiProviders}
              replyStats={replyStats}
              currentRole={userRole}
              isShopLinkSession={isShopLinkSession}
              onSettingsSaved={(nextSettings) => {
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ settings: nextSettings });
              }}
              onTeamMembersChange={(nextTeam) => {
                setTeamMembers(nextTeam);
                flushSnapshotPatchNow({ teamMembers: nextTeam });
              }}
              onWorkspacesChange={(nextWs, nextTeam) => {
                setWorkspaces(nextWs);
                const patch: Partial<ShopSnapshot> = { workspaces: nextWs };
                if (Array.isArray(nextTeam)) {
                  setTeamMembers(nextTeam);
                  patch.teamMembers = nextTeam;
                }
                flushSnapshotPatchNow(patch);
                setServerRevision((r) => r + 1);
              }}
            />
          ) : activeTab === 'logs' ? (
            <LogsView logs={logs} onClearLogs={handleClearLogs} />
          ) : ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <SetupGuideView
              settings={settings}
              readiness={readiness}
              onSettingsSaved={(nextSettings) => {
                setSettings(nextSettings);
                writeLocalSettingsBackup(nextSettings);
                flushSnapshotPatchNow({ settings: nextSettings });
              }}
            />
          ) : (
            <OrdersView
              orders={orders}
              products={products}
              customers={customers}
              settings={settings}
              onOrdersChange={setOrders}
            />
          )}
        </main>
      </div>

      {/* Compact Mobile Bottom Quick Navigation (<= 15% viewport height) */}
      <nav
        aria-label="মোবাইল দ্রুত নেভিগেশন"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-[#0b1220]/95 backdrop-blur-xl border-t border-white/[0.08] grid grid-cols-4 px-1"
      >
        {[
          { key: 'overview' as const, label: 'হোম', icon: LayoutDashboard },
          { key: 'orders' as const, label: 'অর্ডার', icon: ShoppingBag },
          { key: 'reports' as const, label: 'রিপোর্ট', icon: BarChart3 },
        ].map((nav) => {
          const Icon = nav.icon;
          const active = activeTab === nav.key;
          return (
            <button
              key={nav.key}
              type="button"
              onClick={() => handleSelectTab(nav.key)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                active ? 'text-teal-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={1.75} />
              <span className="whitespace-nowrap">{nav.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
        >
          <Menu className="h-4 w-4" strokeWidth={1.75} />
          <span className="whitespace-nowrap">মেনু</span>
        </button>
      </nav>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        navItems={visibleNavItems.map((item) => ({
          key: item.key,
          label: item.label,
          title: item.title,
          group: NAV_GROUP_LABELS[item.group],
          icon: item.icon,
        }))}
        orders={orders}
        products={products}
        customers={customers}
        onNavigate={(tab) => handleSelectTab(tab)}
      />

      <ProductCalculator products={products} settings={settings} />
      <AuditLogModal
        open={auditLogOpen}
        onClose={() => setAuditLogOpen(false)}
        logs={auditLogs}
        teamMembers={teamMembers}
        loading={auditLogsLoading}
        onRefresh={() => {
          setAuditLogsLoading(true);
          void apiFetch('/api/audit-logs')
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d && Array.isArray(d.auditLogs)) {
                setAuditLogs(d.auditLogs);
              }
            })
            .catch(() => {})
            .finally(() => setAuditLogsLoading(false));
        }}
      />
      {authUser && !isShopLinkSession && (
        <AccountPasswordModal
          open={passwordModalOpen}
          onClose={() => setPasswordModalOpen(false)}
          user={authUser}
          roleLabel={ROLE_SHORT_LABELS[userRole]}
          userRole={userRole}
        />
      )}
      <OfflineIndicator />
    </div>
  );
}
