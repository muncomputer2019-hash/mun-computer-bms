import {
  ENABLE_FIREBASE_STORAGE,
  isFirebaseStorageConfigured,
  storage,
} from './firebase';
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import {
  compressCustomerPhoto,
  validateCustomerPhotoFile,
} from '../utils/customerValidation';

export interface CustomerPhotoUploadResult {
  photoStoragePath: string;
  photoDownloadURL: string;
  fileSizeBytes: number;
  mimeType: string;
}

export async function uploadCustomerPhotoToStorage(params: {
  customerId: string;
  file: File | Blob;
  fileName?: string;
  onProgress?: (percent: number) => void;
}): Promise<CustomerPhotoUploadResult> {
  const cleanCustomerId = String(params.customerId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanCustomerId) {
    throw new Error('[invalid-argument] Valid Customer ID is required before uploading customer photograph.');
  }

  const resolvedName =
    params.fileName ||
    (params.file instanceof File ? params.file.name : `profile_${Date.now()}.jpg`);

  const uploadFile = await compressCustomerPhoto(params.file, {
    maxWidth: 800,
    quality: 0.75,
    preferredFileName: resolvedName,
  });

  const validationErr = validateCustomerPhotoFile({
    name: uploadFile.name,
    type: uploadFile.type || 'image/jpeg',
    size: uploadFile.size,
  });
  if (validationErr) {
    throw new Error(validationErr);
  }

  if (ENABLE_FIREBASE_STORAGE && isFirebaseStorageConfigured() && storage) {
    const storagePath = `customers/${cleanCustomerId}/${Date.now()}_${resolvedName}`;
    const storageRef = ref(storage, storagePath);

    return new Promise((resolve, reject) => {
      const uploadTask = uploadBytesResumable(storageRef, uploadFile, {
        contentType: uploadFile.type || 'image/jpeg',
      });

      uploadTask.on(
        'state_changed',
        (snapshot) => {
          const progress = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          params.onProgress?.(progress);
        },
        (error) => {
          reject(error);
        },
        async () => {
          try {
            const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
            resolve({
              photoStoragePath: storagePath,
              photoDownloadURL: downloadURL,
              fileSizeBytes: uploadFile.size,
              mimeType: uploadFile.type || 'image/jpeg',
            });
          } catch (err) {
            reject(err);
          }
        }
      );
    });
  }

  // Graceful local base64 fallback if storage instance is unconfigured
  params.onProgress?.(50);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(uploadFile);
  });
  params.onProgress?.(100);
  return {
    photoStoragePath: `local_fallback/${cleanCustomerId}/${resolvedName}`,
    photoDownloadURL: dataUrl,
    fileSizeBytes: uploadFile.size,
    mimeType: uploadFile.type || 'image/jpeg',
  };
}

export async function deleteCustomerPhotoFromStorage(photoStoragePath?: string | null): Promise<void> {
  if (!photoStoragePath || photoStoragePath.startsWith('local_fallback/')) return;
  if (ENABLE_FIREBASE_STORAGE && isFirebaseStorageConfigured() && storage) {
    try {
      const fileRef = ref(storage, photoStoragePath);
      await deleteObject(fileRef);
    } catch {
      // Ignore deletion errors for non-existent objects
    }
  }
}
