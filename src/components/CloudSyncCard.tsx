import { Cloud, CloudOff, LogOut, RefreshCw } from 'lucide-react';
import type { User } from 'firebase/auth';

interface CloudSyncCardProps {
  user: User | null;
  authReady: boolean;
  syncing: boolean;
  syncError: string | null;
  lastSyncedLabel: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onManualSync: () => void;
}

export function CloudSyncCard({
  user,
  authReady,
  syncing,
  syncError,
  lastSyncedLabel,
  onSignIn,
  onSignOut,
  onManualSync,
}: CloudSyncCardProps) {
  if (!authReady) {
    return (
      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-500">
        ক্লাউড সংযোগ যাচাই হচ্ছে...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800">
          <CloudOff className="h-3.5 w-3.5 text-slate-500 shrink-0" />
          <span>ক্লাউড ব্যাকআপ বন্ধ</span>
        </div>
        <p className="text-[11px] text-slate-500 leading-snug">
          আপডেটে ডাটা মুছে যাওয়া রোধে Google অ্যাকাউন্ট সংযুক্ত করুন।
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="w-full h-8 px-2.5 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-medium rounded-lg cursor-pointer transition-colors"
        >
          Google দিয়ে ব্যাকআপ চালু করুন
        </button>
        {syncError && <p className="text-[11px] text-red-600 leading-snug">{syncError}</p>}
      </div>
    );
  }

  return (
    <div className="p-3 bg-teal-50/70 border border-teal-200 rounded-xl space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-teal-900 min-w-0">
          <Cloud className="h-3.5 w-3.5 text-teal-700 shrink-0" />
          <span className="truncate">ক্লাউড ব্যাকআপ চালু</span>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer shrink-0"
          title="সাইন আউট"
          aria-label="সাইন আউট"
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="text-[10px] text-teal-800/80 truncate">{user.email}</p>
      {lastSyncedLabel && (
        <p className="text-[10px] text-teal-900/70">সর্বশেষ সেভ: {lastSyncedLabel}</p>
      )}
      <button
        type="button"
        onClick={onManualSync}
        disabled={syncing}
        className="w-full h-7 px-2 bg-white hover:bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-medium rounded-md inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
      >
        <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
        {syncing ? 'সিঙ্ক হচ্ছে...' : 'এখনই সিঙ্ক করুন'}
      </button>
      {syncError && <p className="text-[11px] text-red-600 leading-snug">{syncError}</p>}
    </div>
  );
}
