import { auth } from '../firebase';

let activeWorkspaceId = 'default';
// Held strictly in JS memory (never persisted in localStorage/sessionStorage)
let shopAccessToken: string | null = null;

export function setActiveWorkspaceId(workspaceId: string): void {
  const safe = workspaceId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  activeWorkspaceId = safe || 'default';
}

export function getActiveWorkspaceId(): string {
  return activeWorkspaceId;
}

export function extractShopTokenFromInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^shop_[a-fA-F0-9]{24,96}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    const param = parsed.searchParams.get('access')?.trim() || '';
    if (/^shop_[a-fA-F0-9]{24,96}$/.test(param)) {
      return param;
    }
  } catch {
    // not a full URL; check query pattern safely
    const match = trimmed.match(/[?&]access=(shop_[a-fA-F0-9]{24,96})/);
    if (match?.[1]) return match[1];
  }
  return null;
}

export function setShopAccessToken(token: string | null): void {
  if (!token) {
    shopAccessToken = null;
    return;
  }
  const safe = extractShopTokenFromInput(token);
  shopAccessToken = safe;
}

export function getShopAccessToken(): string | null {
  return shopAccessToken;
}

export function clearShopAccessToken(): void {
  shopAccessToken = null;
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (auth.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken();
      headers.set('Authorization', `Bearer ${idToken}`);
    } catch {
      // let server reject unauthenticated request if token refresh fails
    }
  } else if (shopAccessToken) {
    headers.set('Authorization', `Bearer ${shopAccessToken}`);
  }
  headers.set('X-Workspace-Id', activeWorkspaceId);
  return fetch(input, { ...init, headers });
}
