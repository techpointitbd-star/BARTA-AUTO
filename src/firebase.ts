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
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

const DEFAULT_FIRESTORE_DB_ID = 'ai-studio-b2a5c861-ea98-4668-81ce-97180bd5e2cc';
const resolvedDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  DEFAULT_FIRESTORE_DB_ID;

// CRITICAL: Always pass firestoreDatabaseId explicitly (never rely on '(default)')
export const db = getFirestore(app, resolvedDatabaseId);
export const auth = getAuth(app);

// Keep users signed in across reloads/restarts on both mobile and desktop
if (typeof window !== 'undefined') {
  void setPersistence(auth, browserLocalPersistence).catch(() => {});
}

export const googleProvider = new GoogleAuthProvider();
// ALWAYS force Google's saved account chooser instead of dropping into a blank manual email form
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
      displayName: (user.displayName || '').trim() || email.split('@')[0] || 'Google Account',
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

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export const GOOGLE_DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'];
const driveProvider = new GoogleAuthProvider();
driveProvider.setCustomParameters({ prompt: 'select_account' });
for (const scope of GOOGLE_DRIVE_SCOPES) {
  driveProvider.addScope(scope);
}

// Keep Google Drive OAuth access token strictly in memory (never in localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveAccessToken = null;
}

// Standard Google Sign-In with ZERO sensitive scopes.
// Always requests Google Account Chooser (`select_account`) so logged-in emails appear on phone & desktop.
// Passing `loginHintEmail` pre-selects that exact account for fast 1-tap verification.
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

export async function connectGoogleDrive(): Promise<{ accessToken: string; email: string | null }> {
  const currentEmail = auth.currentUser?.email;
  const params: Record<string, string> = { prompt: 'select_account' };
  if (currentEmail) {
    params.login_hint = currentEmail;
  }
  driveProvider.setCustomParameters(params);
  const result = await signInWithPopup(auth, driveProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google Drive অনুমতি পাওয়া যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
  }
  cachedDriveAccessToken = credential.accessToken;
  return { accessToken: credential.accessToken, email: result.user.email };
}

export async function logOutFirebase() {
  cachedDriveAccessToken = null;
  return signOut(auth);
}

export async function signInWithEmail(email: string, password: string) {
  const cleanEmail = email.trim().toLowerCase();
  const result = await signInWithEmailAndPassword(auth, cleanEmail, password);
  return result;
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
      return 'Firebase Console-এ Email/Password লগইন এখনো চালু করা হয়নি। Authentication → Sign-in method → Email/Password চালু করুন (নিচের Google বাটন দিয়ে আপাতত ঢুকতে পারবেন)।';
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
