import type { FileCategory } from '../types/transfer';

const DB_NAME = 'droiddrop_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'files';
const MAX_SINGLE_FILE_BYTES = 150 * 1024 * 1024; // 150 MB safety cap per file

export interface VaultFileRecord {
  id: string;
  blob: Blob;
  fileName: string;
  fileType: string;
  fileSize: number;
  category: FileCategory;
  peerName: string;
  savedAt: number;
  checksum?: string;
  verified?: boolean;
}

function openVault(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveFileToVault(record: VaultFileRecord): Promise<boolean> {
  if (record.blob.size > MAX_SINGLE_FILE_BYTES) return false;
  const db = await openVault();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function listVaultFiles(): Promise<VaultFileRecord[]> {
  const db = await openVault();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const items = Array.isArray(req.result) ? (req.result as VaultFileRecord[]) : [];
        items.sort((a, b) => b.savedAt - a.savedAt);
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

export async function clearVault(): Promise<boolean> {
  const db = await openVault();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function getVaultStats(): Promise<{ count: number; totalBytes: number }> {
  const files = await listVaultFiles();
  return {
    count: files.length,
    totalBytes: files.reduce((sum, f) => sum + (f.fileSize || f.blob?.size || 0), 0),
  };
}
