import { auth } from '../firebase';

let activeWorkspaceId = 'default';

export function setActiveWorkspaceId(workspaceId: string): void {
  const safe = workspaceId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  activeWorkspaceId = safe || 'default';
}

export function getActiveWorkspaceId(): string {
  return activeWorkspaceId;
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
  }
  headers.set('X-Workspace-Id', activeWorkspaceId);
  return fetch(input, { ...init, headers });
}
