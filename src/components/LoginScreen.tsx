import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronRight,
  Link2,
  Loader2,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  readRecentGoogleAccounts,
  removeRememberedGoogleAccount,
  type SavedAccountHint,
} from '../firebase';

interface LoginScreenProps {
  cloudError: string | null;
  shopLinkInput: string;
  shopLinkBusy: boolean;
  onShopLinkInputChange: (val: string) => void;
  onShopLinkSubmit: (e: FormEvent) => void;
  onGoogleSignIn: (loginHintEmail?: string) => Promise<void>;
}

const HERO_IMAGE_PATH = '/src/assets/images/login_obsidian_hero_1798643286243.jpg';

export function LoginScreen({
  cloudError,
  shopLinkInput,
  shopLinkBusy,
  onShopLinkInputChange,
  onShopLinkSubmit,
  onGoogleSignIn,
}: LoginScreenProps) {
  const [authTab, setAuthTab] = useState<'google' | 'link'>('google');
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountHint[]>(() =>
    readRecentGoogleAccounts()
  );
  const [emailInput, setEmailInput] = useState<string>('');
  const [showEmailHint, setShowEmailHint] = useState<boolean>(false);
  const [signingInTarget, setSigningInTarget] = useState<string | null>(null);
  const [heroFailed, setHeroFailed] = useState(false);

  async function triggerGoogle(hint?: string) {
    const key = hint ? hint.toLowerCase() : '__chooser__';
    setSigningInTarget(key);
    try {
      await onGoogleSignIn(hint);
    } finally {
      setSigningInTarget(null);
      setSavedAccounts(readRecentGoogleAccounts());
    }
  }

  function handleRemoveSaved(email: string) {
    setSavedAccounts(removeRememberedGoogleAccount(email));
  }

  function handleEmailHintSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = emailInput.trim().toLowerCase();
    void triggerGoogle(cleaned.includes('@') ? cleaned : undefined);
  }

  const isBusy = signingInTarget !== null || shopLinkBusy;

  return (
    <div className="min-h-screen bg-[#060a12] text-slate-100 grid lg:grid-cols-12 overflow-x-hidden">
      {/* Left Architectural Showcase Panel (Desktop) */}
      <div className="hidden lg:flex lg:col-span-7 relative flex-col justify-between p-12 overflow-hidden bg-[#060a12]">
        {!heroFailed && (
          <img
            src={HERO_IMAGE_PATH}
            alt="বার্তা অটো আর্কিটেকচারাল ব্যাকড্রপ"
            referrerPolicy="no-referrer"
            onError={() => setHeroFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-75"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-tr from-[#060a12] via-[#060a12]/70 to-[#0f766e]/20"
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-teal-500/15 border border-teal-400/30 text-teal-300 flex items-center justify-center">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <span className="font-display text-lg font-semibold tracking-tight text-white">
            বার্তা অটো
          </span>
        </div>

        <div className="relative z-10 max-w-xl space-y-6">
          <h1 className="font-display text-4xl xl:text-5xl font-semibold tracking-tight text-white leading-[1.18]">
            ব্যবসার সব চ্যাট, অর্ডার ও কুরিয়ার — এক স্মার্ট কমান্ড সেন্টারে
          </h1>
          <p className="text-base text-slate-300 leading-relaxed max-w-lg">
            WhatsApp Business ও Meta Business Suite অটো-রিপ্লাই, যাচাইকৃত অর্ডার কনফার্মেশন,
            ইনভেন্টরি ও সাপ্লায়ার হিসাব পরিচালনা করুন দ্রুত ও নির্ভুলভাবে।
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-sm text-slate-400">
            <span>দ্রুত Google অ্যাকাউন্ট নির্বাচন</span>
            <span aria-hidden="true">·</span>
            <span>সুরক্ষিত ক্লাউড সিঙ্ক</span>
            <span aria-hidden="true">·</span>
            <span>স্মার্ট অর্ডার যাচাই</span>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-3 text-xs text-slate-400">
          <span>মালিক ও অনুমোদিত টিমের জন্য সংরক্ষিত ড্যাশবোর্ড</span>
        </div>
      </div>

      {/* Right Clean Auth Panel */}
      <div className="lg:col-span-5 relative flex items-center justify-center p-5 sm:p-10 bg-[#080d17] lg:border-l lg:border-white/[0.06]">
        {/* Mobile subtle architectural backdrop */}
        {!heroFailed && (
          <img
            src={HERO_IMAGE_PATH}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => setHeroFailed(true)}
            className="lg:hidden absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
          />
        )}
        <div className="lg:hidden absolute inset-0 bg-gradient-to-b from-[#060a12]/80 via-[#080d17]/95 to-[#080d17] pointer-events-none" />

        <div className="relative z-10 w-full max-w-md space-y-7 view-enter">
          <div className="space-y-2">
            <div className="lg:hidden flex items-center gap-2.5 mb-5">
              <div className="h-9 w-9 rounded-xl bg-teal-500/15 border border-teal-400/30 text-teal-300 flex items-center justify-center">
                <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <span className="font-display text-lg font-semibold tracking-tight text-white">
                বার্তা অটো
              </span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              ড্যাশবোর্ডে প্রবেশ করুন
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              আপনার ফোনে বা কম্পিউটারে লগইন থাকা Google ইমেইলটি বেছে নিয়ে সরাসরি প্রবেশ করুন।
            </p>
          </div>

          {/* Segmented Switch: Google Sign-In vs Magic Shop Link */}
          <div className="grid grid-cols-2 p-1 bg-white/[0.04] border border-white/[0.08] rounded-xl">
            <button
              type="button"
              onClick={() => setAuthTab('google')}
              className={`h-9 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                authTab === 'google'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Google অ্যাকাউন্ট
            </button>
            <button
              type="button"
              onClick={() => setAuthTab('link')}
              className={`h-9 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                authTab === 'link'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              শপ লগইন লিংক
            </button>
          </div>

          {cloudError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 bg-red-500/10 border border-red-400/25 rounded-xl text-xs text-red-200 leading-relaxed"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-300" />
              <span>{cloudError}</span>
            </div>
          )}

          {authTab === 'google' ? (
            <div className="space-y-4">
              {/* Saved 1-Tap Google Account Cards (when previously used on this device) */}
              {savedAccounts.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-400">
                    আগে ব্যবহৃত অ্যাকাউন্ট — ট্যাপ করলেই লগইন হবে
                  </p>
                  <div className="space-y-2">
                    {savedAccounts.map((acc) => {
                      const isThisBusy = signingInTarget === acc.email.toLowerCase();
                      const initials = (acc.displayName || acc.email).slice(0, 1).toUpperCase();
                      return (
                        <div
                          key={acc.email}
                          className="group flex items-center gap-2 p-1.5 pr-2 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] rounded-xl transition-colors"
                        >
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void triggerGoogle(acc.email)}
                            className="flex-1 min-w-0 flex items-center gap-3 p-1.5 text-left cursor-pointer disabled:opacity-60"
                          >
                            {acc.photoURL ? (
                              <img
                                src={acc.photoURL}
                                alt={acc.displayName}
                                referrerPolicy="no-referrer"
                                className="h-9 w-9 rounded-full object-cover shrink-0 bg-slate-800"
                              />
                            ) : (
                              <div className="h-9 w-9 rounded-full bg-teal-600/30 border border-teal-400/30 text-teal-200 flex items-center justify-center text-sm font-semibold shrink-0">
                                {initials}
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-white truncate">
                                {acc.displayName}
                              </p>
                              <p className="text-xs text-slate-400 truncate font-mono">
                                {acc.email}
                              </p>
                            </div>
                            {isThisBusy ? (
                              <Loader2 className="h-4 w-4 text-teal-300 animate-spin shrink-0" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-slate-500 group-hover:text-teal-300 shrink-0 transition-colors" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRemoveSaved(acc.email)}
                            aria-label={`${acc.email} তালিকা থেকে সরান`}
                            className="h-7 w-7 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-200 hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Primary Google Account Chooser (ALWAYS passes prompt: select_account) */}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void triggerGoogle()}
                className="w-full h-12 px-4 bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-900 text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-3 transition-colors cursor-pointer whitespace-nowrap"
              >
                {signingInTarget === '__chooser__' ? (
                  <Loader2 className="h-5 w-5 animate-spin text-slate-700 shrink-0" />
                ) : (
                  <svg className="h-5 w-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                )}
                <span>
                  {savedAccounts.length > 0
                    ? 'অন্য Google অ্যাকাউন্ট বেছে নিন'
                    : 'Google অ্যাকাউন্ট বেছে লগইন করুন'}
                </span>
              </button>

              {/* Browser-Autofill Email Hint Launcher (suggests device emails & auto-verifies via login_hint) */}
              {!showEmailHint ? (
                <button
                  type="button"
                  onClick={() => setShowEmailHint(true)}
                  className="w-full h-10 px-3 text-xs font-medium text-teal-300 hover:text-teal-200 border border-white/[0.08] hover:border-teal-400/30 bg-white/[0.02] rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  <span>ইমেইল সাজেস্ট করে দ্রুত যাচাই করুন</span>
                </button>
              ) : (
                <form
                  onSubmit={handleEmailHintSubmit}
                  className="p-3.5 bg-white/[0.03] border border-white/[0.08] rounded-xl space-y-2.5"
                >
                  <label
                    htmlFor="barta-email-hint"
                    className="block text-xs font-medium text-slate-300"
                  >
                    আপনার ইমেইল সিলেক্ট করুন বা লিখুন
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="barta-email-hint"
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="username email"
                      list="barta-saved-email-suggestions"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="name@gmail.com"
                      className="flex-1 min-w-0 h-10 px-3 bg-[#060a12] border border-white/[0.12] focus:border-teal-400 rounded-lg text-sm text-white placeholder:text-slate-500 outline-none font-mono"
                    />
                    <datalist id="barta-saved-email-suggestions">
                      {savedAccounts.map((acc) => (
                        <option key={acc.email} value={acc.email}>
                          {acc.displayName}
                        </option>
                      ))}
                    </datalist>
                    <button
                      type="submit"
                      disabled={isBusy || !emailInput.trim().includes('@')}
                      className="h-10 px-4 bg-teal-600 hover:bg-teal-500 disabled:bg-white/[0.08] disabled:text-slate-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      <span>যাচাই</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    ইমেইলটি সিলেক্ট করলেই Google সরাসরি ওই অ্যাকাউন্টে যাচাই করে লগইন সম্পন্ন করবে।
                  </p>
                </form>
              )}

              <p className="text-xs text-slate-400 leading-relaxed pt-1">
                ফোনে সরাসরি Chrome বা Safari ব্রাউজারে খুললে ডিভাইসে লগইন থাকা সব Gmail তালিকা
                স্বয়ংক্রিয়ভাবে দেখাবে।
              </p>
            </div>
          ) : (
            <form onSubmit={onShopLinkSubmit} className="space-y-3.5">
              <div className="space-y-2">
                <label
                  htmlFor="barta-shop-link"
                  className="block text-xs font-medium text-slate-300"
                >
                  অ্যাডমিনের পাঠানো শপ লগইন লিংক
                </label>
                <div className="relative">
                  <Link2 className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="barta-shop-link"
                    type="text"
                    value={shopLinkInput}
                    onChange={(e) => onShopLinkInputChange(e.target.value)}
                    placeholder="https://.../?access=shop_..."
                    className="w-full h-11 pl-10 pr-3.5 bg-[#060a12] border border-white/[0.12] focus:border-teal-400 rounded-xl text-sm text-white placeholder:text-slate-500 outline-none font-mono"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={shopLinkBusy || !shopLinkInput.trim()}
                className="w-full h-11 bg-teal-600 hover:bg-teal-500 disabled:bg-white/[0.08] disabled:text-slate-500 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {shopLinkBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowRight className="h-4 w-4" />
                )}
                <span>{shopLinkBusy ? 'যাচাই হচ্ছে...' : 'লিংক দিয়ে প্রবেশ করুন'}</span>
              </button>
              <p className="text-xs text-slate-400 leading-relaxed">
                নতুন শপ মালিকরা অ্যাডমিনের পাঠানো লিংকে ট্যাপ করলেই কোনো Google ভেরিফিকেশন ছাড়াই
                সরাসরি প্রবেশ করতে পারবেন।
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
