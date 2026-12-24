import { zipSync, type Zippable } from 'fflate';

export interface RelativeFileEntry {
  file: File;
  relativePath: string;
}

function sanitizeArchiveName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[\\/:*?"<>|]+/g, '_').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 64) : fallback;
}

/**
 * Bundles multiple files (such as an entire picked or dropped folder) into a single
 * client-side ZIP File preserving subfolder hierarchy.
 */
export async function zipFolderEntries(
  entries: RelativeFileEntry[],
  folderNameHint?: string
): Promise<File> {
  const map: Zippable = {};
  let detectedRoot = '';

  for (const entry of entries) {
    const cleanPath = entry.relativePath
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .replace(/\.\.\//g, '');
    if (!detectedRoot && cleanPath.includes('/')) {
      detectedRoot = cleanPath.split('/')[0];
    }
    const buf = new Uint8Array(await entry.file.arrayBuffer());
    // Store with light compression (level 0 for already-compressed media, 1 for everything else)
    const isMedia = /\.(jpg|jpeg|png|webp|gif|mp4|mov|webm|mkv|mp3|aac|m4a|zip|rar|7z|apk)$/i.test(
      entry.file.name
    );
    map[cleanPath || entry.file.name] = [buf, { level: isMedia ? 0 : 1 }];
  }

  const zipped = zipSync(map);
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  const baseName = sanitizeArchiveName(folderNameHint || detectedRoot || 'DroidDrop-Folder', 'DroidDrop-Folder');
  return new File([copy], `${baseName}.zip`, { type: 'application/zip' });
}

/**
 * Bundles a list of received Blob entries into a downloadable batch ZIP archive.
 */
export async function createBatchZipUrl(
  items: Array<{ fileName: string; blobUrl: string }>
): Promise<{ url: string; fileName: string }> {
  const map: Zippable = {};
  const usedNames = new Map<string, number>();

  for (const item of items) {
    const res = await fetch(item.blobUrl);
    if (!res.ok) continue;
    const buf = new Uint8Array(await res.arrayBuffer());

    let name = sanitizeArchiveName(item.fileName, 'file');
    const seen = usedNames.get(name) ?? 0;
    usedNames.set(name, seen + 1);
    if (seen > 0) {
      const dot = name.lastIndexOf('.');
      name = dot > 0 ? `${name.slice(0, dot)} (${seen})${name.slice(dot)}` : `${name} (${seen})`;
    }

    map[name] = [buf, { level: 0 }];
  }

  const zipped = zipSync(map);
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  const blob = new Blob([copy], { type: 'application/zip' });
  const dateStamp = new Date().toISOString().slice(0, 10);
  return {
    url: URL.createObjectURL(blob),
    fileName: `DroidDrop-Batch-${dateStamp}.zip`,
  };
}

/**
 * Recursively collects files from drag-and-drop DataTransferItemList, detecting if a
 * folder was dropped so we can preserve directory structure inside a ZIP.
 */
export async function extractDroppedItems(
  dataTransfer: DataTransfer
): Promise<{ files: File[]; folderEntries: RelativeFileEntry[]; hasFolder: boolean }> {
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const fileEntries: RelativeFileEntry[] = [];
  let hasFolder = false;

  const readEntry = (entry: FileSystemEntry, prefix = ''): Promise<void> => {
    return new Promise((resolve) => {
      if (entry.isFile) {
        (entry as FileSystemFileEntry).file(
          (file) => {
            fileEntries.push({
              file,
              relativePath: prefix ? `${prefix}/${file.name}` : file.name,
            });
            resolve();
          },
          () => resolve()
        );
      } else if (entry.isDirectory) {
        hasFolder = true;
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
        const readBatch = () => {
          reader.readEntries(
            async (batch) => {
              if (batch.length === 0) {
                resolve();
                return;
              }
              await Promise.all(batch.map((child) => readEntry(child, nextPrefix)));
              readBatch();
            },
            () => resolve()
          );
        };
        readBatch();
      } else {
        resolve();
      }
    });
  };

  const fsEntries = items
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry));

  if (fsEntries.length > 0) {
    await Promise.all(fsEntries.map((entry) => readEntry(entry)));
    if (hasFolder) {
      return { files: [], folderEntries: fileEntries, hasFolder: true };
    }
    return { files: fileEntries.map((e) => e.file), folderEntries: [], hasFolder: false };
  }

  return {
    files: Array.from(dataTransfer.files),
    folderEntries: [],
    hasFolder: false,
  };
}
