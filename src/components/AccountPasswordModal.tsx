import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  changeUserPassword,
  formatAuthErrorBn,
  hasPasswordProvider,
  sendPasswordReset,
} from '../firebase';
import type { UserRole } from '../types';

interface AccountPasswordModalProps {
  open: boolean;
  onClose: () => void;
  user: User;
  roleLabel: string;
  userRole: UserRole;
}

export function AccountPasswordModal({
  open,
  onClose,
  user,
  roleLabel,
}: AccountPasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!open) return null;

  const usesPassword = hasPasswordProvider(user);

  function resetAndClose() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setErrorMsg(null);
    setSuccessMsg(null);
    onClose();
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!currentPassword) {
      setErrorMsg('বর্তমান পাসওয়ার্ড লিখুন।');
      return;
    }
    if (newPassword.length < 6) {
      setErrorMsg('নতুন পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('নতুন পাসওয়ার্ড ও নিশ্চিতকরণ পাসওয়ার্ড এক হয়নি।');
      return;
    }
    setBusy(true);
    try {
      await changeUserPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg('আপনার পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে!');
    } catch (err) {
      setErrorMsg(formatAuthErrorBn(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSendPasswordSetupEmail() {
    if (!user.email) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      await sendPasswordReset(user.email);
      setSuccessMsg(
        `আপনার ইমেইল (${user.email})-এ পাসওয়ার্ড সেট/রিসেট করার লিংক পাঠানো হয়েছে। ইনবক্স (বা Spam) খুলে নিজের পাসওয়ার্ড সেট করুন।`
      );
    } catch (err) {
      setErrorMsg(formatAuthErrorBn(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-[#0b1220] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-teal-500/15 border border-teal-400/30 text-teal-300 flex items-center justify-center shrink-0">
              <KeyRound className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold truncate">
                অ্যাকাউন্ট ও পাসওয়ার্ড
              </h2>
              <p className="text-[11px] text-slate-300 truncate">{roleLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="বন্ধ করুন"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/90">
            <Mail className="h-4 w-4 text-slate-500 shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] text-slate-500">লগইন ইমেইল</p>
              <p className="text-xs font-mono font-medium text-slate-900 truncate">
                {user.email || 'অজানা ইমেইল'}
              </p>
            </div>
            {user.emailVerified && (
              <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full shrink-0">
                <ShieldCheck className="h-3 w-3" />
                যাচাইকৃত
              </span>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {usesPassword ? (
            <form onSubmit={(e) => void handleChangePassword(e)} className="space-y-3.5">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  বর্তমান পাসওয়ার্ড
                </label>
                <div className="relative">
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="বর্তমান পাসওয়ার্ড লিখুন"
                    className="w-full h-10 px-3 pr-10 rounded-xl border border-slate-300 focus:border-teal-600 focus:ring-2 focus:ring-teal-500/15 text-sm outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    aria-label="পাসওয়ার্ড দেখুন"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  নতুন পাসওয়ার্ড
                </label>
                <div className="relative">
                  <input
                    type={showNew ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="কমপক্ষে ৬ অক্ষরের নতুন পাসওয়ার্ড"
                    className="w-full h-10 px-3 pr-10 rounded-xl border border-slate-300 focus:border-teal-600 focus:ring-2 focus:ring-teal-500/15 text-sm outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    aria-label="নতুন পাসওয়ার্ড দেখুন"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  নতুন পাসওয়ার্ড নিশ্চিত করুন
                </label>
                <input
                  type={showNew ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="আবার একই নতুন পাসওয়ার্ড লিখুন"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 focus:border-teal-600 focus:ring-2 focus:ring-teal-500/15 text-sm outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                পাসওয়ার্ড পরিবর্তন করুন
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                আপনি বর্তমানে Google দিয়ে লগইন আছেন। এই ইমেইলের জন্য নিজের আলাদা পাসওয়ার্ড সেট করতে নিচের বাটনে ক্লিক করুন — Firebase সরাসরি আপনার ইমেইলে একটি নিরাপদ লিংক পাঠাবে।
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSendPasswordSetupEmail()}
                className="w-full h-10 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                পাসওয়ার্ড সেট লিংক ইমেইলে পাঠান
              </button>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                লিংক না এলে Firebase Console → Authentication → Sign-in method → Email/Password চালু আছে কি না নিশ্চিত করুন।
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
