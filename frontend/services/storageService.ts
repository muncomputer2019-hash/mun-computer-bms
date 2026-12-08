import { ENABLE_FIREBASE_STORAGE, isFirebaseStorageConfigured } from './firebase';
import { assertAllowedStorageFolder } from './firestoreAccess';

export interface UploadedCloudAttachment {
  storagePath: string;
  downloadUrl: string;
  fileSizeBytes: number;
  mimeType: string;
}

export const STORAGE_NOT_ENABLED_CODE = 'STORAGE_NOT_ENABLED';
export const STORAGE_NOT_ENABLED_MESSAGE =
  '[STORAGE_NOT_ENABLED] Firebase Storage is disabled in this environment. File uploads and cloud binary downloads are disabled until Firebase Storage is activated.';

const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function sanitizeSegment(raw: string, fallback = 'item'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

export function createStorageNotEnabledError(detail?: string): Error {
  const err = new Error(detail ? `${STORAGE_NOT_ENABLED_MESSAGE} (${detail})` : STORAGE_NOT_ENABLED_MESSAGE);
  (err as Error & { code?: string }).code = STORAGE_NOT_ENABLED_CODE;
  return err;
}

export async function uploadAttachmentToFirebaseStorage(params: {
  file?: File | null;
  base64?: string;
  folder: string;
  fileName: string;
  contentType?: string;
  imageOnly?: boolean;
}): Promise<UploadedCloudAttachment> {
  if (!ENABLE_FIREBASE_STORAGE || !isFirebaseStorageConfigured()) {
    throw createStorageNotEnabledError('upload');
  }

  const maxBytes = params.imageOnly ? MAX_IMAGE_BYTES : MAX_DOCUMENT_BYTES;
  const allowedMimes = params.imageOnly ? ALLOWED_IMAGE_MIME_TYPES : ALLOWED_DOCUMENT_MIME_TYPES;
  const resolvedMime = (params.contentType || params.file?.type || 'application/pdf').toLowerCase();
  const resolvedSize = params.file?.size || 0;

  if (!params.file) {
    throw new Error('[invalid-argument] Select a valid file attachment to upload.');
  }
  if (resolvedSize <= 0 || resolvedSize > maxBytes) {
    throw new Error('[invalid-argument] File size exceeds upload limit.');
  }
  if (!allowedMimes.has(resolvedMime)) {
    throw new Error(`[invalid-argument] Unsupported file type (${resolvedMime}).`);
  }

  const safeFolder = params.folder
    .split('/')
    .filter(Boolean)
    .map((seg) => sanitizeSegment(seg))
    .join('/');
  assertAllowedStorageFolder(safeFolder || 'documents');

  throw createStorageNotEnabledError('upload');
}

export async function uploadImageAssetToFirebaseStorage(params: {
  file: File;
  folder: string;
  assetKey: string;
}): Promise<UploadedCloudAttachment> {
  return uploadAttachmentToFirebaseStorage({
    file: params.file,
    folder: params.folder,
    fileName: `${sanitizeSegment(params.assetKey)}_${params.file.name}`,
    contentType: params.file.type || 'image/png',
    imageOnly: true,
  });
}

export async function resolveStorageDownloadUrl(
  _storagePath?: string | null,
  _fallbackUrl?: string | null
): Promise<string | null> {
  if (!ENABLE_FIREBASE_STORAGE || !isFirebaseStorageConfigured()) {
    return null;
  }
  return null;
}

export async function downloadCloudAttachment(_params: {
  storageUrl?: string | null;
  storagePath?: string | null;
  fileName: string;
  fallbackBase64?: string | null;
  fallbackMimeType?: string;
}): Promise<boolean> {
  throw createStorageNotEnabledError('download');
}
