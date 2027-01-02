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
  Coins,
} from 'lucide-react';
import {
  auth,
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
  recordUniversalCostUpdate,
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
import { CostingSourcingView } from './components/CostingSourcingView';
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
  | 'costing'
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
    key: 'costing',
    label: 'কস্টিং ও সোর্সিং',
    title: 'কস্টিং ও সোর্সিং হাব',
    group: 'catalog',
    icon: Coins,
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
  const [inventoryConfig, setInventoryConfig] = useState<InventoryConfig>(() => ({
    ...DEFAULT_INVENTORY_CONFIG,
  }));
  const [financeConfig, setFinanceConfig] = useState<ProfitLossConfig>(() =>
    normalizeProfitLossConfig(DEFAULT_PROFIT_LOSS_CONFIG)
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLogOpen, setAuditLogOpen] = useState(false);
  const [auditLogsLoading, setAuditLogsLoading] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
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
  const [userRole, setUserRole] = useState<UserRole>('staff');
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

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [shopSession, setShopSession] = useState<{
    workspaceId: string;
    shopName: string;
    ownerEmail: string;
  } | null>(null);
  const [shopLinkInput, setShopLinkInput] = useState('');
  const [shopLinkBusy, setShopLinkBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const serverRevisionRef = useRef<number>(0);

  const isAuthenticated = Boolean(authUser || shopSession);
  const isShopLinkSession = Boolean(!authUser && shopSession);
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

  // Track Firebase Auth readiness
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
        if (user.emailVerified) {
          setLoading(true);
        } else {
          setLoading(false);
        }
      } else {
        setVerifyMsg(null);
        serverRevisionRef.current = 0;
        if (!getShopAccessToken()) {
          setLoading(false);
        }
      }
    });
    return unsub;
  }, []);

  const applyBootstrapPayload = useCallback((data: BootstrapPayload) => {
    setAccessDeniedMessage(null);
    setCloudError(null);
    if (data.authViaShopLink && data.workspaceId) {
      setShopSession({
        workspaceId: data.workspaceId,
        shopName: data.authShopName || data.settings.shopName || 'শপ ড্যাশবোর্ড',
        ownerEmail: data.authEmail || '',
      });
    }
    setProducts(Array.isArray(data.products) ? data.products : []);
    setSettings(data.settings);
    setLogs(Array.isArray(data.logs) ? data.logs : []);
    if (Array.isArray(data.orders)) setOrders(data.orders);
    if (Array.isArray(data.escalations)) setEscalations(data.escalations);
    if (Array.isArray(data.customers)) setCustomers(data.customers);
    setReadiness(data.readiness);
    if (data.phoneBridge) setPhoneBridge(data.phoneBridge);
    if (data.userRole) setUserRole(data.userRole);
    if (Array.isArray(data.teamMembers)) setTeamMembers(data.teamMembers);
    if (Array.isArray(data.workspaces)) setWorkspaces(data.workspaces);
    if (Array.isArray(data.aiProviders)) setAiProviders(data.aiProviders);
    if (data.replyStats) setReplyStats(data.replyStats);
    if (data.wholesaleConfig) {
      setWholesaleConfig(normalizeWholesaleConfig(data.wholesaleConfig));
    }
    if (data.inventoryConfig) {
      setInventoryConfig(normalizeInventoryConfig(data.inventoryConfig));
    }
    if (data.financeConfig) {
      setFinanceConfig(normalizeProfitLossConfig(data.financeConfig));
    }
    if (Array.isArray(data.auditLogs)) {
      setAuditLogs(data.auditLogs);
    }
    if (typeof data.orderCounter === 'number') {
      setOrderCounter(data.orderCounter);
    }
    if (typeof data.revision === 'number') {
      serverRevisionRef.current = Math.max(serverRevisionRef.current, data.revision);
    }
  }, []);

  const handleUpdateUniversalCost = useCallback(
    async (input: {
      costKey: string;
      unitCost: number;
      effectiveDate?: string;
      baselineCost?: number;
      note?: string;
    }) => {
      const nextFin = recordUniversalCostUpdate(financeConfig, input);
      setFinanceConfig(nextFin);
      try {
        const res = await apiFetch('/api/finance', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextFin),
        });
        if (!res.ok) return false;
        const data = await res.json();
        if (data?.financeConfig) {
          setFinanceConfig(normalizeProfitLossConfig(data.financeConfig));
        }
        if (data?.auditEntry) {
          setAuditLogs((prev) => [data.auditEntry, ...prev].slice(0, 300));
        }
        return true;
      } catch {
        return false;
      }
    },
    [financeConfig]
  );

  // Load initial data ONCE on verified login + subscribe to live SSE revision pushes (zero 6s polling / zero buffering)
  useEffect(() => {
    if (!authReady || (!authUser && !shopSession)) return;
    if (authUser && !authUser.emailVerified && !shopSession) return;

    let active = true;
    let refreshTimer: number | null = null;
    let sseAbort: AbortController | null = null;
    let reconnectTimer: number | null = null;

    async function loadBootstrap(isBackground = false) {
      try {
        const res = await apiFetch('/api/bootstrap');
        if (!active) return;
        if (res.status === 403) {
          const errJson = await res.json().catch(() => ({}));
          setAccessDeniedMessage(
            errJson?.error ||
              'আপনার এই অ্যাকাউন্টটি এখনো এই দোকানে অনুমোদিত নয়। অ্যাডমিনের সাথে যোগাযোগ করুন।'
          );
          if (!isBackground) setLoading(false);
          return;
        }
        if (res.status === 401) {
          const errJson = await res.json().catch(() => ({}));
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
        applyBootstrapPayload(data);
        if (!isBackground) setError(null);
      } catch (err) {
        if (!active || isBackground) return;
        setError(err instanceof Error ? err.message : 'সংযোগে সমস্যা হয়েছে।');
      } finally {
        if (active && !isBackground) setLoading(false);
      }
    }

    function scheduleSilentRefresh() {
      if (!active) return;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        void loadBootstrap(true);
      }, 150);
    }

    async function connectLiveEvents(backoffMs = 1500) {
      if (!active) return;
      sseAbort = new AbortController();
      try {
        const res = await apiFetch('/api/events', { signal: sseAbort.signal });
        if (!active) return;
        if (!res.ok || !res.body) {
          throw new Error(`SSE status ${res.status}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let currentBackoff = 1500;
        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const line = frame
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!line) continue;
            const rawJson = line.slice(5).trim();
            if (!rawJson) continue;
            try {
              const parsed = JSON.parse(rawJson) as { type?: string; revision?: number };
              if (
                typeof parsed.revision === 'number' &&
                parsed.revision > serverRevisionRef.current
              ) {
                serverRevisionRef.current = parsed.revision;
                if (parsed.type === 'revision') {
                  scheduleSilentRefresh();
                }
              }
            } catch {
              // ignore malformed SSE frame
            }
          }
        }
        if (active) {
          reconnectTimer = window.setTimeout(() => void connectLiveEvents(currentBackoff), currentBackoff);
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const nextBackoff = Math.min(15000, backoffMs * 2);
        reconnectTimer = window.setTimeout(() => void connectLiveEvents(nextBackoff), backoffMs);
      }
    }

    const onOnline = () => {
      void loadBootstrap(true);
    };
    window.addEventListener('online', onOnline);

    void loadBootstrap(false).then(() => {
      if (active) void connectLiveEvents();
    });

    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      sseAbort?.abort();
    };
  }, [authReady, authUser, shopSession?.workspaceId, applyBootstrapPayload]);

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
              নিরাপদ অ্যাকাউন্ট যাচাইয়ের জন্য আপনার ইমেইলে পাঠানো যাচাই লিংকে ক্লিক করুন।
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
                          className={`w-full h-11 px-3 rounded-xl flex items-center gap-3 text-sm font-medium whitespace-nowrap cursor-pointer ${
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
            <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] border-t border-white/[0.06] space-y-3">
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
        <header className="h-14 sm:h-16 px-3 sm:px-6 lg:px-8 bg-white border-b border-slate-200/90 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-40 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden h-10 w-10 -ml-1 flex items-center justify-center text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-xl cursor-pointer shrink-0"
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

        <main className="flex-1 w-full max-w-7xl mx-auto px-3 py-4 sm:p-6 lg:p-8 pb-[calc(env(safe-area-inset-bottom,0px)+140px)] lg:pb-24">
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
              onSettingsChange={(nextSettings) => setSettings(nextSettings)}
              onPhoneBridgeChange={(nextPb) => setPhoneBridge(nextPb)}
            />
          ) : activeTab === 'phone' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <PhoneBridgeView
              phoneBridge={phoneBridge}
              logs={logs}
              onPhoneBridgeChange={(nextPb) => setPhoneBridge(nextPb)}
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
              onOrdersChange={(nextOrders) => setOrders(nextOrders)}
            />
          ) : activeTab === 'reports' ? (
            <ReportsView
              orders={orders}
              products={products}
              escalations={escalations}
              customers={customers}
              financeConfig={financeConfig}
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
                return { ok: true };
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
                setProducts(payload.products);
                setSettings(payload.settings);
                setOrders(payload.orders);
                setEscalations(payload.escalations);
                setCustomers(payload.customers);
              }}
            />
          ) : activeTab === 'escalations' ? (
            <EscalationsView
              escalations={escalations}
              settings={settings}
              onEscalationsChange={(nextEsc) => setEscalations(nextEsc)}
            />
          ) : activeTab === 'wholesale' ? (
            <WholesaleView
              products={products}
              settings={settings}
              wholesaleConfig={wholesaleConfig}
              financeConfig={financeConfig}
              userRole={userRole}
              onUpdateUniversalCost={handleUpdateUniversalCost}
              onNavigateCosting={() => handleSelectTab('costing')}
              onWholesaleSaved={async (next, auditEntry) => {
                setWholesaleConfig(next);
                if (auditEntry) {
                  setAuditLogs((prev) => [auditEntry, ...prev].slice(0, 300));
                }
                return { ok: true };
              }}
            />
          ) : activeTab === 'inventory' ? (
            <InventoryView
              products={products}
              orders={orders}
              inventoryConfig={inventoryConfig}
              financeConfig={financeConfig}
              userRole={userRole}
              shopName={settings.shopName}
              shopPhone={settings.orderPhone}
              onInventorySaved={async (next) => {
                setInventoryConfig(next);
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
              financeConfig={financeConfig}
              inventoryConfig={inventoryConfig}
              onInventorySaved={async (next) => {
                setInventoryConfig(next);
                return true;
              }}
              onUpdateUniversalCost={handleUpdateUniversalCost}
              onProductsChange={(nextProducts) => setProducts(nextProducts)}
              onKnowledgeImported={(nextProducts, nextSettings) => {
                setProducts(nextProducts);
                setSettings(nextSettings);
              }}
              onNavigateAiPolicy={() => handleSelectTab('ai-policy')}
            />
          ) : activeTab === 'costing' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <CostingSourcingView
              products={products}
              financeConfig={financeConfig}
              inventoryConfig={inventoryConfig}
              wholesaleConfig={wholesaleConfig}
              userRole={userRole}
              onProductsChange={(nextProducts) => setProducts(nextProducts)}
              onWholesaleSaved={(nextWs, auditEntry) => {
                setWholesaleConfig(nextWs);
                if (auditEntry) {
                  setAuditLogs((prev) => [auditEntry, ...prev].slice(0, 300));
                }
              }}
              onFinanceSaved={async (next, auditEntry) => {
                const norm = normalizeProfitLossConfig(next);
                setFinanceConfig(norm);
                if (auditEntry) {
                  setAuditLogs((prev) => [auditEntry, ...prev].slice(0, 300));
                }
                return { ok: true };
              }}
              onInventorySaved={async (next) => {
                setInventoryConfig(next);
                return true;
              }}
              onNavigateTab={(tab) => handleSelectTab(tab)}
            />
          ) : activeTab === 'ai-policy' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <AiPolicyView
              products={products}
              settings={settings}
              onSettingsSaved={(nextSettings) => setSettings(nextSettings)}
              onKnowledgeImported={(nextProducts, nextSettings) => {
                setProducts(nextProducts);
                setSettings(nextSettings);
              }}
              onNavigateCatalog={() => handleSelectTab('catalog')}
            />
          ) : activeTab === 'integrations' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <IntegrationsView reloadKey={integrationsReloadKey} />
          ) : activeTab === 'team' && ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <TeamSaasView
              settings={settings}
              teamMembers={teamMembers}
              workspaces={workspaces}
              aiProviders={aiProviders}
              replyStats={replyStats}
              currentRole={userRole}
              isShopLinkSession={isShopLinkSession}
              onSettingsSaved={(nextSettings) => setSettings(nextSettings)}
              onTeamMembersChange={(nextTeam) => setTeamMembers(nextTeam)}
              onWorkspacesChange={(nextWs, nextTeam) => {
                setWorkspaces(nextWs);
                if (Array.isArray(nextTeam)) {
                  setTeamMembers(nextTeam);
                }
              }}
            />
          ) : activeTab === 'logs' ? (
            <LogsView logs={logs} onClearLogs={handleClearLogs} />
          ) : ROLE_RANK[userRole] >= ROLE_RANK.admin ? (
            <SetupGuideView
              settings={settings}
              readiness={readiness}
              onSettingsSaved={(nextSettings) => setSettings(nextSettings)}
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

      {/* Compact Role-Aware 5-Slot Mobile Bottom Quick Dock */}
      <nav
        aria-label="মোবাইল দ্রুত নেভিগেশন"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0b1220]/96 backdrop-blur-xl border-t border-white/[0.08] grid grid-cols-5 px-1 pb-[env(safe-area-inset-bottom,0px)]"
      >
        {(ROLE_RANK[userRole] >= ROLE_RANK.admin
          ? [
              { key: 'overview' as const, label: 'হোম', icon: LayoutDashboard },
              { key: 'orders' as const, label: 'অর্ডার', icon: ShoppingBag },
              { key: 'costing' as const, label: 'কস্টিং', icon: Coins },
              { key: 'profit-loss' as const, label: 'লাভ-ক্ষতি', icon: TrendingUp },
            ]
          : [
              { key: 'overview' as const, label: 'হোম', icon: LayoutDashboard },
              { key: 'orders' as const, label: 'অর্ডার', icon: ShoppingBag },
              { key: 'reports' as const, label: 'রিপোর্ট', icon: BarChart3 },
              { key: 'inventory' as const, label: 'স্টক', icon: Warehouse },
            ]
        ).map((nav) => {
          const Icon = nav.icon;
          const active = activeTab === nav.key;
          return (
            <button
              key={nav.key}
              type="button"
              onClick={() => handleSelectTab(nav.key)}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[58px] text-[10.5px] font-medium transition-colors cursor-pointer ${
                active ? 'text-teal-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              {active && (
                <span className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-teal-400" />
              )}
              <Icon className="h-4.5 w-4.5" strokeWidth={active ? 2.1 : 1.75} />
              <span className="whitespace-nowrap truncate max-w-full px-0.5">{nav.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 min-h-[58px] text-[10.5px] font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
        >
          <Menu className="h-4.5 w-4.5" strokeWidth={1.75} />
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

      <ProductCalculator
        products={products}
        settings={settings}
        wholesaleConfig={wholesaleConfig}
        inventoryConfig={inventoryConfig}
        financeConfig={financeConfig}
      />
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
