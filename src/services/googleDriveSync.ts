import type { ShopSnapshot } from './firestoreSync';

const DRIVE_BACKUP_FILE_NAME = 'barta-auto-cloud-backup.json';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive সেশন শেষ হয়েছে — অনুগ্রহ করে পুনরায় ক্লাউড কানেক্ট করুন।') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export interface DriveFileMeta {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
}

export interface DriveLoadResult {
  exists: boolean;
  fileId: string | null;
  modifiedTime: string | null;
  snapshot: ShopSnapshot | null;
}

interface DriveBackupPayload {
  app: 'barta-auto';
  version: 1;
  savedAt: string;
  snapshot: ShopSnapshot;
}

export async function findDriveBackupFile(accessToken: string): Promise<DriveFileMeta | null> {
  const q = encodeURIComponent(`name = '${DRIVE_BACKUP_FILE_NAME}' and trashed = false`);
  const url = `${DRIVE_API_BASE}/files?q=${q}&spaces=drive&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime%20desc&pageSize=5`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401 || res.status === 403) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    throw new Error('Google Drive থেকে ব্যাকআপ ফাইল খোঁজা যায়নি।');
  }
  const data = (await res.json()) as { files?: DriveFileMeta[] };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function loadShopFromGoogleDrive(accessToken: string): Promise<DriveLoadResult> {
  const meta = await findDriveBackupFile(accessToken);
  if (!meta) {
    return { exists: false, fileId: null, modifiedTime: null, snapshot: null };
  }
  const res = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(meta.id)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401 || res.status === 403) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    throw new Error('Google Drive থেকে ব্যাকআপ ডাটা পড়া যায়নি।');
  }
  const parsed = (await res.json()) as Partial<DriveBackupPayload> & Partial<ShopSnapshot>;
  const snap = (parsed && parsed.snapshot ? parsed.snapshot : parsed) as Partial<ShopSnapshot>;
  if (!snap || typeof snap !== 'object' || !snap.settings) {
    return { exists: true, fileId: meta.id, modifiedTime: meta.modifiedTime || null, snapshot: null };
  }
  return {
    exists: true,
    fileId: meta.id,
    modifiedTime: meta.modifiedTime || parsed.savedAt || null,
    snapshot: {
      products: Array.isArray(snap.products) ? snap.products : [],
      settings: snap.settings,
      orders: Array.isArray(snap.orders) ? snap.orders : [],
      escalations: Array.isArray(snap.escalations) ? snap.escalations : [],
      customers: Array.isArray(snap.customers) ? snap.customers : [],
      logs: Array.isArray(snap.logs) ? snap.logs.slice(0, 100) : [],
      phoneBridge: snap.phoneBridge!,
      orderCounter: Math.max(1001, Number(snap.orderCounter) || 1001),
    },
  };
}

export async function saveShopToGoogleDrive(
  accessToken: string,
  snapshot: ShopSnapshot,
  existingFileId?: string | null
): Promise<{ fileId: string; savedAt: string }> {
  // Never store the SaaS multi-tenant workspace registry inside an individual client's Drive
  const clientScopedSnapshot: ShopSnapshot = {
    products: snapshot.products,
    settings: snapshot.settings,
    orders: snapshot.orders,
    escalations: snapshot.escalations,
    customers: snapshot.customers,
    logs: snapshot.logs.slice(0, 100),
    phoneBridge: snapshot.phoneBridge,
    orderCounter: snapshot.orderCounter,
  };
  const savedAt = new Date().toISOString();
  const payload: DriveBackupPayload = {
    app: 'barta-auto',
    version: 1,
    savedAt,
    snapshot: clientScopedSnapshot,
  };
  const bodyJson = JSON.stringify(payload);

  const fileId = existingFileId || (await findDriveBackupFile(accessToken))?.id || null;

  if (fileId) {
    const res = await fetch(
      `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,modifiedTime`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: bodyJson,
      }
    );
    if (res.status === 401 || res.status === 403) {
      throw new DriveAuthError();
    }
    if (!res.ok) {
      throw new Error('Google Drive ব্যাকআপ আপডেট করা যায়নি।');
    }
    const updated = (await res.json()) as { id: string };
    return { fileId: updated.id || fileId, savedAt };
  }

  const boundary = 'barta_auto_drive_boundary';
  const metadata = {
    name: DRIVE_BACKUP_FILE_NAME,
    mimeType: 'application/json',
    description: 'বার্তা অটো — শপের পণ্য, অর্ডার, চ্যাট হিস্টোরি ও সেটিংসের অটোমেটিক ক্লাউড ব্যাকআপ',
  };
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    bodyJson,
    `--${boundary}--`,
  ].join('\r\n');

  const res = await fetch(`${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,modifiedTime`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });
  if (res.status === 401 || res.status === 403) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    throw new Error('Google Drive-এ নতুন ব্যাকআপ ফাইল তৈরি করা যায়নি।');
  }
  const created = (await res.json()) as { id: string };
  return { fileId: created.id, savedAt };
}
