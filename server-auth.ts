import { adminAuth } from './src/lib/firebase-admin.ts';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export async function verifyFirebaseIdToken(
  token: string
): Promise<VerifiedFirebaseUser | null> {
  if (!token) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.uid || !decoded.email) return null;
    const email = decoded.email.toLowerCase();
    return {
      uid: decoded.uid,
      email,
      emailVerified: decoded.email_verified === true,
      name:
        typeof decoded.name === 'string' && decoded.name.trim()
          ? decoded.name.trim()
          : email.split('@')[0],
    };
  } catch {
    return null;
  }
}
