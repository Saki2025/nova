import type { FileCategory } from '../types/transfer';

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const value = bytes / Math.pow(k, i);
  const fixed = i === 0 ? 0 : value >= 100 ? 0 : decimals;
  return `${value.toFixed(fixed)} ${sizes[i]}`;
}

export function formatSpeedMBps(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0.0';
  return (bytesPerSec / (1024 * 1024)).toFixed(1);
}

export function formatThroughputMbps(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0';
  return Math.round((bytesPerSec * 8) / 1_000_000).toLocaleString();
}

export function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '< 1s';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  return `${mins}m ${secs.toString().padStart(2, '0')}s`;
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function detectFileCategory(fileName: string, mimeType = ''): FileCategory {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (mimeType.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic', 'dng', 'gif', 'svg'].includes(ext)) {
    return 'image';
  }
  if (mimeType.startsWith('video/') || ['mp4', 'mkv', 'mov', 'webm', 'avi'].includes(ext)) {
    return 'video';
  }
  if (ext === 'apk' || ext === 'aab' || ext === 'xapk' || mimeType === 'application/vnd.android.package-archive') {
    return 'apk';
  }
  if (ext === 'pdf' || mimeType === 'application/pdf') {
    return 'pdf';
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
    return 'archive';
  }
  if (mimeType.startsWith('audio/') || ['mp3', 'flac', 'wav', 'ogg', 'm4a'].includes(ext)) {
    return 'audio';
  }
  return 'document';
}

export function generatePairToken(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateVerificationCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(1000 + (arr[0] % 9000));
}

export function generateId(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const MAX_HASH_BYTES = 128 * 1024 * 1024; // 128 MB cap to protect mobile memory

export async function computeSha256Short(blob: Blob): Promise<string | undefined> {
  if (blob.size > MAX_HASH_BYTES || !crypto?.subtle) return undefined;
  try {
    const buffer = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    const bytes = new Uint8Array(digest);
    return Array.from(bytes.slice(0, 6))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  } catch {
    return undefined;
  }
}

export function detectDeviceIdentity(): { name: string; model: string; osVersion: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const pixelMatch = ua.match(/Pixel\s?\d+(\s?Pro(\s?XL)?)?/i);
  if (pixelMatch) return { name: pixelMatch[0], model: pixelMatch[0], osVersion: 'Android' };
  if (/SM-S93\d/i.test(ua)) return { name: 'Galaxy S25 Ultra', model: 'SM-S938', osVersion: 'Android 15' };
  if (/SM-S92\d/i.test(ua)) return { name: 'Galaxy S24 Ultra', model: 'SM-S928', osVersion: 'Android' };
  if (/SM-F95\d/i.test(ua)) return { name: 'Galaxy Z Fold6', model: 'SM-F956', osVersion: 'Android' };
  if (/OnePlus/i.test(ua)) return { name: 'OnePlus Device', model: 'OnePlus', osVersion: 'Android' };
  if (/Android/i.test(ua)) return { name: 'Android Phone', model: 'Android Chrome', osVersion: 'Android' };
  if (/iPhone/i.test(ua)) return { name: 'iPhone', model: 'iOS Safari', osVersion: 'iOS' };
  if (/iPad/i.test(ua)) return { name: 'iPad', model: 'iPadOS', osVersion: 'iPadOS' };
  if (/Macintosh|Mac OS X/i.test(ua)) return { name: 'Mac', model: 'Desktop Browser', osVersion: 'macOS' };
  if (/Windows/i.test(ua)) return { name: 'Windows PC', model: 'Desktop Browser', osVersion: 'Windows' };
  if (/Linux/i.test(ua)) return { name: 'Linux Workstation', model: 'Desktop Browser', osVersion: 'Linux' };
  return { name: 'Browser Device', model: 'WebRTC Peer', osVersion: 'Web' };
}

export function getConnectionNetworkLabel(): string {
  if (typeof navigator === 'undefined') return 'WebRTC Direct';
  const nav = navigator as unknown as { connection?: { effectiveType?: string; type?: string } };
  const conn = nav.connection;
  if (conn?.type === 'wifi') return 'Wi-Fi';
  if (conn?.type === 'ethernet') return 'Ethernet';
  if (conn?.effectiveType === '4g' || conn?.effectiveType === '5g') return conn.effectiveType.toUpperCase();
  return 'WebRTC Direct';
}

export function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function triggerDownload(url: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function triggerHaptic(pattern: number | number[] = 14): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported vibration APIs
  }
}
