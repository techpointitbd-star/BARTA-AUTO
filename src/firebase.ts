import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);

// Keep users signed in across reloads/restarts on both mobile and desktop
if (typeof window !== 'undefined') {
  void setPersistence(auth, browserLocalPersistence).catch(() => {});
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export interface SavedAccountHint {
  email: string;
  displayName: string;
  photoURL: string | null;
  lastUsedAt: string;
}

const RECENT_ACCOUNTS_KEY = 'barta_recent_google_accounts_v1';

export function readRecentGoogleAccounts(): SavedAccountHint[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(RECENT_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedAccountHint =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as SavedAccountHint).email === 'string' &&
          (item as SavedAccountHint).email.includes('@')
      )
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function rememberGoogleAccount(user: Pick<User, 'email' | 'displayName' | 'photoURL'>): SavedAccountHint[] {
  const email = (user.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return readRecentGoogleAccounts();
  const existing = readRecentGoogleAccounts().filter((a) => a.email.toLowerCase() !== email);
  const next: SavedAccountHint[] = [
    {
      email,
      displayName: (user.displayName || '').trim() || email.split('@')[0] || 'Account',
      photoURL: user.photoURL || null,
      lastUsedAt: new Date().toISOString(),
    },
    ...existing,
  ].slice(0, 6);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(RECENT_ACCOUNTS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function removeRememberedGoogleAccount(emailToRemove: string): SavedAccountHint[] {
  const target = emailToRemove.trim().toLowerCase();
  const next = readRecentGoogleAccounts().filter((a) => a.email.toLowerCase() !== target);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(RECENT_ACCOUNTS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export async function signInWithGoogle(loginHintEmail?: string) {
  const provider = new GoogleAuthProvider();
  const hint = (loginHintEmail || '').trim().toLowerCase();
  const params: Record<string, string> = { prompt: 'select_account' };
  if (hint && hint.includes('@')) {
    params.login_hint = hint;
  }
  provider.setCustomParameters(params);
  const result = await signInWithPopup(auth, provider);
  if (result.user) {
    rememberGoogleAccount(result.user);
  }
  return result;
}

export async function logOutFirebase() {
  return signOut(auth);
}

export async function signInWithEmail(email: string, password: string) {
  const cleanEmail = email.trim().toLowerCase();
  return signInWithEmailAndPassword(auth, cleanEmail, password);
}

export async function registerWithEmail(email: string, password: string) {
  const cleanEmail = email.trim().toLowerCase();
  const result = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  if (result.user && !result.user.emailVerified) {
    await sendEmailVerification(result.user).catch(() => {});
  }
  return result;
}

export async function resendVerificationEmail() {
  if (!auth.currentUser) {
    throw new Error('আগে ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function sendPasswordReset(email: string) {
  const cleanEmail = email.trim().toLowerCase();
  await sendPasswordResetEmail(auth, cleanEmail);
}

export function hasPasswordProvider(user: User | null | undefined): boolean {
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

export async function changeUserPassword(currentPassword: string, newPassword: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('আগে ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।');
  }
  const cred = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, cred);
  await updatePassword(user, newPassword);
}

export function formatAuthErrorBn(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'ইমেইল ও পাসওয়ার্ড লগইন এখনো চালু করা হয়নি — নিচের Google বাটন দিয়ে প্রবেশ করুন।';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়। নতুন অ্যাকাউন্ট হলে “নতুন অ্যাকাউন্ট” ট্যাবে রেজিস্টার করুন।';
    case 'auth/invalid-email':
      return 'সঠিক ইমেইল ঠিকানা লিখুন।';
    case 'auth/email-already-in-use':
      return 'এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট তৈরি করা আছে। “লগইন” ট্যাবে প্রবেশ করুন।';
    case 'auth/weak-password':
      return 'পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।';
    case 'auth/requires-recent-login':
      return 'নিরাপত্তার জন্য আবার লগইন করে তারপর পাসওয়ার্ড পরিবর্তন করুন।';
    case 'auth/too-many-requests':
      return 'অনেকবার ভুল চেষ্টা হয়েছে — কিছুক্ষণ পরে আবার চেষ্টা করুন।';
    case 'auth/network-request-failed':
      return 'ইন্টারনেট সংযোগ পাওয়া যায়নি।';
    default:
      return err instanceof Error && err.message
        ? err.message.slice(0, 180)
        : 'লগইন সম্পন্ন করা যায়নি।';
  }
}
