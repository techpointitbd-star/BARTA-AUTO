import { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type { User } from 'firebase/auth';

interface CloudSyncCardProps {
  user: User | null;
  authReady: boolean;
  syncing: boolean;
  syncError: string | null;
  syncNotice?: string | null;
  lastSyncedLabel: string | null;
  /** 'drive' = client's own Google Drive cloud; 'firebase' = main owner's Firestore */
  cloudMode: 'drive' | 'firebase';
  driveConnected: boolean;
  onConnectDrive: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onManualSync: () => void;
  onRestoreFromCloud?: () => void;
  variant?: 'light' | 'dark';
}

export function CloudSyncCard({
  user,
  authReady,
  syncing,
  syncError,
  syncNotice,
  lastSyncedLabel,
  cloudMode,
  driveConnected,
  onConnectDrive,
  onSignIn,
  onRestoreFromCloud,
  variant = 'light',
}: CloudSyncCardProps) {
  const [confirmRestore, setConfirmRestore] = useState(false);
  const dark = variant === 'dark';

  if (!authReady) {
    return (
      <div
        className={`p-3 rounded-xl text-[11px] flex items-center gap-2 border ${
          dark
            ? 'bg-white/[0.04] border-white/[0.08] text-slate-300'
            : 'bg-slate-50 border-slate-200 text-slate-500'
        }`}
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
        <span>ক্লাউড সংযোগ হচ্ছে...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div
        className={`p-3 rounded-xl border space-y-2 ${
          dark
            ? 'bg-white/[0.04] border-white/[0.08]'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div
          className={`flex items-center gap-1.5 text-xs font-medium ${
            dark ? 'text-slate-200' : 'text-slate-800'
          }`}
        >
          <CloudOff className={`h-3.5 w-3.5 shrink-0 ${dark ? 'text-slate-400' : 'text-slate-500'}`} />
          <span>অটো-ক্লাউড বন্ধ</span>
        </div>
        <button
          type="button"
          onClick={onSignIn}
          className="w-full h-8 px-2.5 bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-medium rounded-lg cursor-pointer transition-colors"
        >
          ক্লাউড কানেক্ট করুন
        </button>
      </div>
    );
  }

  // Client shop mode: uses the client's OWN personal Google Drive (zero load on owner's Firebase!)
  if (cloudMode === 'drive' && !driveConnected) {
    return (
      <div
        className={`p-3 rounded-xl border space-y-2 ${
          dark
            ? 'bg-teal-500/10 border-teal-400/25'
            : 'bg-teal-50/70 border-teal-200'
        }`}
      >
        <div
          className={`flex items-center gap-1.5 text-xs font-semibold ${
            dark ? 'text-teal-200' : 'text-teal-950'
          }`}
        >
          <HardDrive className={`h-3.5 w-3.5 shrink-0 ${dark ? 'text-teal-300' : 'text-teal-700'}`} />
          <span>নিজের ক্লাউড কানেক্ট</span>
        </div>
        <p className={`text-[10px] leading-snug ${dark ? 'text-slate-300' : 'text-slate-600'}`}>
          কোনো আলাদা অ্যাকাউন্ট লাগবে না — এক ক্লিকে আপনার নিজের Google Drive-এ সব ডাটা অটো-সেভ হবে।
        </p>
        {syncError && (
          <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
            {syncError}
          </p>
        )}
        <button
          type="button"
          onClick={onConnectDrive}
          disabled={syncing}
          className="w-full h-8 px-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-[11px] font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          {syncing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Cloud className="h-3.5 w-3.5" />
          )}
          ক্লাউড কানেক্ট করুন
        </button>
      </div>
    );
  }

  return (
    <div
      className={`p-3 rounded-xl border space-y-1.5 ${
        dark
          ? syncError
            ? 'bg-amber-500/10 border-amber-400/30'
            : 'bg-white/[0.04] border-white/[0.08]'
          : syncError
            ? 'bg-amber-50 border-amber-200'
            : 'bg-emerald-50/70 border-emerald-200'
      }`}
    >
      <div
        className={`flex items-center gap-1.5 text-xs font-semibold min-w-0 ${
          dark ? 'text-white' : 'text-slate-900'
        }`}
      >
        {syncing ? (
          <Loader2 className={`h-3.5 w-3.5 animate-spin shrink-0 ${dark ? 'text-teal-300' : 'text-teal-700'}`} />
        ) : syncError ? (
          <Cloud className={`h-3.5 w-3.5 shrink-0 ${dark ? 'text-amber-300' : 'text-amber-700'}`} />
        ) : cloudMode === 'drive' ? (
          <HardDrive className={`h-3.5 w-3.5 shrink-0 ${dark ? 'text-teal-300' : 'text-emerald-700'}`} />
        ) : (
          <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${dark ? 'text-teal-300' : 'text-emerald-700'}`} />
        )}
        <span className="truncate">
          {syncing
            ? 'অটো-সিঙ্ক হচ্ছে...'
            : syncError
              ? 'পুনরায় সংযোগ প্রয়োজন'
              : cloudMode === 'drive'
                ? 'Google Drive চালু'
                : 'ক্লাউড সিঙ্ক চালু'}
        </span>
      </div>
      <p className={`text-[10px] leading-snug ${dark ? 'text-slate-400' : 'text-slate-600'}`}>
        {syncError
          ? syncError
          : syncNotice
            ? syncNotice
            : lastSyncedLabel
              ? `${cloudMode === 'drive' ? 'আপনার Google Drive-এ সেভ হয়েছে' : 'সব ডাটা স্বয়ংক্রিয়ভাবে সেভ হচ্ছে'} · ${lastSyncedLabel}`
              : cloudMode === 'drive'
                ? 'সব পরিবর্তন আপনার Google Drive-এ সেভ হবে'
                : 'সব পরিবর্তন নিজে থেকেই সেভ হবে'}
      </p>

      {syncError && cloudMode === 'drive' && (
        <button
          type="button"
          onClick={onConnectDrive}
          disabled={syncing}
          className="mt-1 w-full h-7 px-2 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-medium rounded-md inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
        >
          <Cloud className="h-3 w-3" />
          ক্লাউড কানেক্ট করুন
        </button>
      )}

      {syncError && cloudMode === 'firebase' && onRestoreFromCloud && (
        <button
          type="button"
          onClick={onRestoreFromCloud}
          disabled={syncing}
          className="mt-1 w-full h-7 px-2 bg-white hover:bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-medium rounded-md inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
          আবার চেষ্টা করুন
        </button>
      )}

      {/* Explicit user confirmation before overwriting local state from Drive backup */}
      {cloudMode === 'drive' && driveConnected && !syncError && onRestoreFromCloud && (
        confirmRestore ? (
          <div
            className={`pt-1.5 space-y-1.5 border-t ${
              dark ? 'border-white/[0.08]' : 'border-emerald-200/80'
            }`}
          >
            <p
              className={`text-[10px] font-medium leading-snug ${
                dark ? 'text-slate-200' : 'text-slate-700'
              }`}
            >
              আপনার Google Drive-এর পুরোনো ব্যাকআপ দিয়ে বর্তমান ডাটা রিস্টোর করবেন?
            </p>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={syncing}
                onClick={() => {
                  setConfirmRestore(false);
                  onRestoreFromCloud();
                }}
                className="flex-1 h-7 bg-teal-600 hover:bg-teal-500 text-white text-[10px] font-semibold rounded-md cursor-pointer"
              >
                নিশ্চিত রিস্টোর
              </button>
              <button
                type="button"
                onClick={() => setConfirmRestore(false)}
                className={`h-7 px-2.5 text-[10px] font-medium rounded-md cursor-pointer border ${
                  dark
                    ? 'bg-white/[0.05] border-white/[0.12] text-slate-200'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                বাতিল
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={syncing}
            onClick={() => setConfirmRestore(true)}
            className={`mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium cursor-pointer disabled:opacity-50 ${
              dark
                ? 'text-teal-300 hover:text-teal-200'
                : 'text-teal-800 hover:text-teal-950'
            }`}
          >
            <RotateCcw className="h-3 w-3" />
            Drive থেকে রিস্টোর
          </button>
        )
      )}
    </div>
  );
}
