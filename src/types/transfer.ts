export type ActiveTab = 'radar' | 'pair' | 'transfers' | 'history';

export type VisibilityMode = 'nearby' | 'hidden';

export type PeerConnectionState = 'discovered' | 'connecting' | 'connected';

export type FileCategory = 'image' | 'video' | 'apk' | 'pdf' | 'archive' | 'audio' | 'document' | 'text';

export type LocationPermissionState = 'idle' | 'requesting' | 'granted' | 'denied' | 'unavailable';

export interface PeerDevice {
  id: string;
  name: string;
  model: string;
  osVersion: string;
  networkType: string;
  scope: 'nearby' | 'link';
  matchedBy?: 'wifi' | 'location' | 'link';
  distanceMeters?: number;
  latencyMs: number;
  orbitAngle: number;
  orbitRadius: number;
  connectionState: PeerConnectionState;
  accentColor: 'emerald' | 'cyan';
}

export type TransferDirection = 'send' | 'receive';

export type TransferStatus =
  | 'awaiting_accept'
  | 'queued'
  | 'transferring'
  | 'paused'
  | 'completed'
  | 'declined'
  | 'cancelled'
  | 'failed';

export interface TransferItem {
  id: string;
  batchId?: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  category: FileCategory;
  direction: TransferDirection;
  peerId: string;
  peerName: string;
  status: TransferStatus;
  bytesTransferred: number;
  speedBytesPerSec: number;
  etaSeconds: number;
  progress: number;
  startedAt: number;
  completedAt?: number;
  blobUrl?: string;
  previewUrl?: string;
  checksum?: string;
  verified?: boolean;
  error?: string;
}

export interface IncomingOfferFile {
  transferId: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  category: FileCategory;
  checksum?: string;
}

export interface IncomingFileOffer {
  batchId: string;
  peerId: string;
  peerName: string;
  verificationCode: string;
  files: IncomingOfferFile[];
  totalBytes: number;
  receivedAt: number;
}

export interface TextBeamMessage {
  id: string;
  content: string;
  label: string;
  kind: 'text' | 'url' | 'wifi';
  direction: TransferDirection;
  peerName: string;
  timestamp: number;
}

export interface IncomingTextOffer {
  id: string;
  peerId: string;
  peerName: string;
  content: string;
  label: string;
  kind: 'text' | 'url' | 'wifi';
  timestamp: number;
}

export interface HistoryRecord {
  id: string;
  fileName: string;
  fileSize: number;
  category: FileCategory;
  direction: TransferDirection;
  peerName: string;
  status: 'completed' | 'declined' | 'cancelled' | 'failed';
  completedAt: number;
  avgSpeedBytesPerSec: number;
  textContent?: string;
  checksum?: string;
  verified?: boolean;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'emerald' | 'cyan' | 'amber' | 'neutral';
}
