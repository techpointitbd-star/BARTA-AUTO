import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import {
  formatAuthErrorBn,
  registerWithEmail,
  sendPasswordReset,
  signInWithEmail,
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
  onGoogleSignIn,
}: LoginScreenProps) {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [heroFailed, setHeroFailed] = useState(false);

  const displayedError = localError || cloudError;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setSuccessMsg(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLocalError('সঠিক ইমেইল ঠিকানা লিখুন।');
      return;
    }
    if (mode !== 'reset' && password.length < 6) {
      setLocalError('পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(cleanEmail, password);
      } else if (mode === 'signup') {
        await registerWithEmail(cleanEmail, password);
        setSuccessMsg(
          'অ্যাকাউন্ট তৈরি হয়েছে এবং আপনার ইমেইলে যাচাই লিংক পাঠানো হয়েছে। ইনবক্স/স্প্যাম চেক করে যাচাই সম্পন্ন করুন।'
        );
      } else {
        await sendPasswordReset(cleanEmail);
        setSuccessMsg(
          'পাসওয়ার্ড রিসেট লিংক আপনার ইমেইলে পাঠানো হয়েছে। ইনবক্স চেক করে নতুন পাসওয়ার্ড সেট করুন।'
        );
      }
    } catch (err) {
      setLocalError(formatAuthErrorBn(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleFallback() {
    setLocalError(null);
    setSuccessMsg(null);
    setGoogleBusy(true);
    try {
      await onGoogleSignIn();
    } finally {
      setGoogleBusy(false);
    }
  }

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
            ব্যবসার সব চ্যাট, অর্ডার ও হিসাব — লাইভ ক্লাউডে সবসময় সুরক্ষিত
          </h1>
          <p className="text-base text-slate-300 leading-relaxed max-w-lg">
            ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন। যেকোনো পরিবর্তন সেভ করামাত্রই সরাসরি লাইভ
            সার্ভারে সংরক্ষিত হবে এবং সব অনুমোদিত ডিভাইসে সাথে সাথে দেখা যাবে।
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-sm text-slate-400">
            <span>সরাসরি লাইভ সেভ</span>
            <span aria-hidden="true">·</span>
            <span>রোলভিত্তিক অ্যাক্সেস</span>
            <span aria-hidden="true">·</span>
            <span>পূর্ণ পরিবর্তন লগ</span>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-3 text-xs text-slate-400">
          <span>মালিক ও অনুমোদিত টিমের জন্য সংরক্ষিত ড্যাশবোর্ড</span>
        </div>
      </div>

      {/* Right Clean Auth Panel */}
      <div className="lg:col-span-5 relative flex items-center justify-center p-5 sm:p-10 bg-[#080d17] lg:border-l lg:border-white/[0.06]">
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

        <div className="relative z-10 w-full max-w-md space-y-6 view-enter">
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
              {mode === 'login'
                ? 'লগইন করুন'
                : mode === 'signup'
                  ? 'নতুন টিম অ্যাকাউন্ট'
                  : 'পাসওয়ার্ড রিসেট'}
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              {mode === 'login'
                ? 'আপনার অনুমোদিত ইমেইল এবং পাসওয়ার্ড দিয়ে ড্যাশবোর্ডে প্রবেশ করুন।'
                : mode === 'signup'
                  ? 'মালিকের অনুমোদিত ইমেইল দিয়ে নিজের পাসওয়ার্ড সেট করে নিন।'
                  : 'আপনার ইমেইল লিখুন — রিসেট লিংক পাঠানো হবে।'}
            </p>
          </div>

          <div className="grid grid-cols-2 p-1 bg-white/[0.04] border border-white/[0.08] rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setLocalError(null);
                setSuccessMsg(null);
              }}
              className={`h-9 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              লগইন
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setLocalError(null);
                setSuccessMsg(null);
              }}
              className={`h-9 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                mode === 'signup'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              নতুন অ্যাকাউন্ট
            </button>
          </div>

          {displayedError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 bg-red-500/10 border border-red-400/25 rounded-xl text-xs text-red-200 leading-relaxed"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-300" />
              <span>{displayedError}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-start gap-2.5 p-3.5 bg-emerald-500/10 border border-emerald-400/25 rounded-xl text-xs text-emerald-200 leading-relaxed"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-300" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
                ইমেইল ঠিকানা
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full h-11 pl-10 pr-3.5 bg-[#060a12] border border-white/[0.12] focus:border-teal-400 rounded-xl text-sm text-white placeholder:text-slate-500 outline-none font-mono"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300">
                    পাসওয়ার্ড
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setLocalError(null);
                        setSuccessMsg(null);
                      }}
                      className="text-[11px] text-teal-300 hover:text-teal-200 cursor-pointer"
                    >
                      পাসওয়ার্ড ভুলে গেছেন?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড"
                    className="w-full h-11 pl-10 pr-10 bg-[#060a12] border border-white/[0.12] focus:border-teal-400 rounded-xl text-sm text-white placeholder:text-slate-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || googleBusy}
              className="w-full h-11 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
              <span>
                {mode === 'login'
                  ? busy
                    ? 'প্রবেশ হচ্ছে...'
                    : 'লগইন করুন'
                  : mode === 'signup'
                    ? busy
                      ? 'তৈরি হচ্ছে...'
                      : 'অ্যাকাউন্ট তৈরি করুন'
                    : busy
                      ? 'পাঠানো হচ্ছে...'
                      : 'রিসেট লিংক পাঠান'}
              </span>
            </button>

            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setLocalError(null);
                  setSuccessMsg(null);
                }}
                className="w-full text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                ← লগইনে ফিরে যান
              </button>
            )}
          </form>

          {/* Safe temporary Google fallback so existing owner is never locked out before enabling Email/Password in Firebase Console */}
          <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
            <button
              type="button"
              disabled={busy || googleBusy}
              onClick={() => void handleGoogleFallback()}
              className="w-full h-10 px-4 bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.1] disabled:opacity-60 text-slate-200 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {googleBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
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
              <span>Google দিয়ে প্রবেশ করুন (বিকল্প)</span>
            </button>
            <p className="text-[11px] text-slate-500 text-center leading-relaxed">
              শুধুমাত্র মালিকের অনুমোদিত ইমেইলগুলোই পরিবর্তন করতে পারবে এবং সবার রোল টিম সেটিংস থেকে
              নির্ধারণ করা যাবে।
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
