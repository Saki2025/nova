import { deflateSync, inflateSync } from 'fflate';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  FileCategory,
  IncomingFileOffer,
  IncomingOfferFile,
  IncomingTextOffer,
  LocationPermissionState,
  PeerDevice,
  TextBeamMessage,
  TransferItem,
  VisibilityMode,
} from '../types/transfer';
import {
  computeSha256Short,
  detectFileCategory,
  generateId,
  generateVerificationCode,
  triggerHaptic,
} from '../utils/format';
import { playCompleteSound, playConnectSound, playIncomingSound } from '../utils/sound';

const CHUNK_SIZE = 64 * 1024;
const MAX_BUFFERED_AMOUNT = 4 * 1024 * 1024;

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

function getRtcConfig(): RTCConfiguration {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { iceServers: [] };
  }
  return ICE_SERVERS;
}

interface RawServerPeer {
  id: string;
  name: string;
  model: string;
  osVersion: string;
  networkType: string;
  scope: 'nearby' | 'link';
  matchedBy?: 'wifi' | 'location' | 'link';
  distanceMeters?: number;
}

interface DataControlMessage {
  type:
    | 'peer:hello'
    | 'ping'
    | 'pong'
    | 'file:offer'
    | 'file:accept'
    | 'file:decline'
    | 'file:meta'
    | 'file:complete'
    | 'file:pause'
    | 'file:resume'
    | 'file:cancel'
    | 'text:beam';
  batchId?: string;
  verificationCode?: string;
  files?: IncomingOfferFile[];
  transferId?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  checksum?: string;
  content?: string;
  label?: string;
  kind?: 'text' | 'url' | 'wifi';
  peerName?: string;
  ts?: number;
}

interface PendingOutgoingBatch {
  batchId: string;
  targetPeerId: string;
  targetPeerName: string;
  entries: Array<{
    transferId: string;
    file: File;
    checksum?: string;
    previewUrl?: string;
  }>;
}

interface ActiveIncomingFile {
  transferId: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  peerId: string;
  peerName: string;
  chunks: ArrayBuffer[];
  receivedBytes: number;
  startedAt: number;
  lastTickAt: number;
  lastTickBytes: number;
  checksum?: string;
}

interface SendControlState {
  paused: boolean;
  cancelled: boolean;
}

interface PeerSession {
  peerId: string;
  peerName: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  pendingIce: RTCIceCandidateInit[];
  openWaiters: Array<{ resolve: () => void; reject: (err: Error) => void }>;
  activeIncoming: ActiveIncomingFile | null;
  latencyMs: number;
  connected: boolean;
  isManual?: boolean;
}

interface UseWebRTCPeerOptions {
  localName: string;
  localModel: string;
  localOs: string;
  localNetwork: string;
  visibility: VisibilityMode;
  pairToken: string;
  pairPin: string;
  onTransferUpsert: (item: TransferItem) => void;
  onTransferPatch: (id: string, patch: Partial<TransferItem>) => void;
  onFileReceivedBlob?: (meta: {
    id: string;
    blob: Blob;
    fileName: string;
    fileType: string;
    fileSize: number;
    category: FileCategory;
    peerName: string;
    checksum?: string;
    verified?: boolean;
  }) => void;
  onTextReceived: (msg: TextBeamMessage) => void;
  onToast: (title: string, description?: string, tone?: 'emerald' | 'cyan' | 'amber' | 'neutral') => void;
}

function deterministicAngle(peerId: string, index: number): { angle: number; radius: number } {
  let hash = 0;
  for (let i = 0; i < peerId.length; i++) {
    hash = (hash * 31 + peerId.charCodeAt(i)) >>> 0;
  }
  const baseAngles = [38, 148, 222, 318, 92, 270];
  const angle = (baseAngles[index % baseAngles.length] + (hash % 24) - 12 + 360) % 360;
  const radius = 32 + (hash % 10);
  return { angle, radius };
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 4000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    }, timeoutMs);
    const check = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', check);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', check);
  });
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
  const norm = padded + '='.repeat((4 - (padded.length % 4)) % 4);
  const binary = atob(norm);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function compactSdp(sdp?: string): string {
  if (!sdp) return '';
  return sdp
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      // Drop redundant TCP ICE candidates and optional non-essential lines to shrink QR density
      if (line.startsWith('a=candidate:') && /\btcp\b/i.test(line)) return false;
      if (line.startsWith('a=extmap-allow-mixed')) return false;
      if (line.startsWith('a=msid-semantic:')) return false;
      return true;
    })
    .join('\r\n') + '\r\n';
}

function encodeSDP(sdp: RTCSessionDescriptionInit, peerName: string, peerId: string): string {
  const payload = JSON.stringify({
    t: sdp.type,
    s: compactSdp(sdp.sdp),
    n: peerName,
    i: peerId,
  });
  const compressed = deflateSync(new TextEncoder().encode(payload), { level: 9 });
  return `DD1:${bytesToBase64Url(compressed)}`;
}

function decodeSDP(code: string): { sdp: RTCSessionDescriptionInit; peerName: string; peerId: string } {
  const cleaned = code.trim().replace(/\s+/g, '');
  let parsed: Record<string, unknown>;
  if (cleaned.startsWith('DD1:')) {
    const raw = inflateSync(base64UrlToBytes(cleaned.slice(4)));
    parsed = JSON.parse(new TextDecoder().decode(raw)) as Record<string, unknown>;
    if (typeof parsed.t === 'string' && typeof parsed.s === 'string') {
      return {
        sdp: { type: parsed.t as RTCSdpType, sdp: parsed.s },
        peerName: typeof parsed.n === 'string' ? parsed.n : 'Remote Device',
        peerId: typeof parsed.i === 'string' ? parsed.i : generateId('peer'),
      };
    }
  } else {
    const bytes = base64UrlToBytes(cleaned);
    parsed = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  }
  const sdpObj = parsed?.sdp as RTCSessionDescriptionInit | undefined;
  if (!sdpObj?.type || !sdpObj?.sdp) {
    throw new Error('Invalid pairing code format.');
  }
  return {
    sdp: sdpObj,
    peerName: typeof parsed.peerName === 'string' ? parsed.peerName : 'Remote Device',
    peerId: typeof parsed.peerId === 'string' ? parsed.peerId : generateId('peer'),
  };
}

export function useWebRTCPeer({
  localName,
  localModel,
  localOs,
  localNetwork,
  visibility,
  pairToken,
  pairPin,
  onTransferUpsert,
  onTransferPatch,
  onFileReceivedBlob,
  onTextReceived,
  onToast,
}: UseWebRTCPeerOptions) {
  const [wsStatus, setWsStatus] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const [signalError, setSignalError] = useState<string | null>(null);
  const [peers, setPeers] = useState<PeerDevice[]>([]);
  const [connectedPeerIds, setConnectedPeerIds] = useState<string[]>([]);
  const [connectedPeerName, setConnectedPeerName] = useState<string | null>(null);
  const [liveLatencyMs, setLiveLatencyMs] = useState<number>(0);

  const [incomingFileOffer, setIncomingFileOffer] = useState<IncomingFileOffer | null>(null);
  const [incomingTextOffer, setIncomingTextOffer] = useState<IncomingTextOffer | null>(null);

  const [manualOfferCode, setManualOfferCode] = useState<string>('');
  const [manualAnswerCode, setManualAnswerCode] = useState<string>('');
  const [isGeneratingSignal, setIsGeneratingSignal] = useState(false);
  const [locationState, setLocationState] = useState<LocationPermissionState>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'idle' : 'unavailable'
  );

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectNowRef = useRef<(() => void) | null>(null);
  const locationRef = useRef<{ lat: number; lng: number; accuracy: number } | null>(null);
  const geoWatchIdRef = useRef<number | null>(null);
  const sessionsRef = useRef<Map<string, PeerSession>>(new Map());
  const selfIdRef = useRef<string>('');
  const manualPeerIdRef = useRef<string | null>(null);
  const pendingBatchesRef = useRef<Map<string, PendingOutgoingBatch>>(new Map());
  const sendStatesRef = useRef<Map<string, SendControlState>>(new Map());
  const transferPeerMapRef = useRef<Map<string, string>>(new Map());
  const knownPeerIdsRef = useRef<Set<string>>(new Set());

  const identityRef = useRef({ localName, localModel, localOs, localNetwork, visibility, pairToken, pairPin });
  const callbacksRef = useRef({ onTransferUpsert, onTransferPatch, onFileReceivedBlob, onTextReceived, onToast });

  const syncConnectedSnapshot = useCallback(() => {
    const ids: string[] = [];
    let bestLatency = 0;
    let firstPeerName: string | null = null;
    for (const session of sessionsRef.current.values()) {
      if (session.connected && session.dc?.readyState === 'open') {
        ids.push(session.peerId);
        if (!firstPeerName) firstPeerName = session.peerName;
        if (session.latencyMs > 0 && (bestLatency === 0 || session.latencyMs < bestLatency)) {
          bestLatency = session.latencyMs;
        }
      }
    }
    setConnectedPeerIds(ids);
    setLiveLatencyMs(bestLatency);
    setConnectedPeerName(firstPeerName);
    setPeers((prev) =>
      prev.map((p) => {
        const s = sessionsRef.current.get(p.id);
        if (!s) return { ...p, connectionState: 'discovered' };
        return {
          ...p,
          connectionState: s.connected ? 'connected' : 'connecting',
          latencyMs: s.latencyMs,
        };
      })
    );
  }, []);

  useEffect(() => {
    identityRef.current = { localName, localModel, localOs, localNetwork, visibility, pairToken, pairPin };
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'register',
          name: localName,
          model: localModel,
          osVersion: localOs,
          networkType: localNetwork,
          visibility,
          pairToken,
          pin: pairPin,
          ...(locationRef.current ? { location: locationRef.current } : {}),
        })
      );
    } else if (!ws || ws.readyState === WebSocket.CLOSED) {
      reconnectNowRef.current?.();
    }
  }, [localName, localModel, localOs, localNetwork, visibility, pairToken, pairPin]);

  const sendLocationToServer = useCallback((coords: { lat: number; lng: number; accuracy: number }) => {
    locationRef.current = coords;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'location', ...coords }));
    } else {
      reconnectNowRef.current?.();
    }
  }, []);

  const stopGeoWatch = useCallback(() => {
    if (geoWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(geoWatchIdRef.current);
      geoWatchIdRef.current = null;
    }
  }, []);

  const startGeoWatch = useCallback(
    (showPromptFeedback: boolean) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setLocationState('unavailable');
        if (showPromptFeedback) {
          callbacksRef.current.onToast(
            'Location unavailable',
            'Your browser does not support GPS discovery. Use same Wi-Fi or QR code.',
            'amber'
          );
        }
        return;
      }

      if (showPromptFeedback) setLocationState('requesting');
      stopGeoWatch();

      const onSuccess = (pos: GeolocationPosition) => {
        setLocationState('granted');
        sendLocationToServer({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
      };

      const onError = (err: GeolocationPositionError) => {
        if (err.code === err.PERMISSION_DENIED) {
          setLocationState('denied');
          stopGeoWatch();
          if (showPromptFeedback) {
            callbacksRef.current.onToast(
              'Location blocked',
              'Allow location access in browser settings to find nearby phones across networks.',
              'amber'
            );
          }
          return;
        }
        // Fallback to faster network/coarse location if high-accuracy GPS times out indoors
        navigator.geolocation.getCurrentPosition(
          onSuccess,
          () => {
            if (showPromptFeedback && !locationRef.current) {
              setLocationState('idle');
              callbacksRef.current.onToast(
                'Location timed out',
                'Try again or scan a QR code to connect directly.',
                'amber'
              );
            }
          },
          { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 }
        );
      };

      navigator.geolocation.getCurrentPosition(onSuccess, onError, {
        enableHighAccuracy: true,
        timeout: 12_000,
        maximumAge: 20_000,
      });

      geoWatchIdRef.current = navigator.geolocation.watchPosition(
        onSuccess,
        (watchErr) => {
          if (watchErr.code === watchErr.PERMISSION_DENIED) {
            setLocationState('denied');
            stopGeoWatch();
          }
        },
        { enableHighAccuracy: false, timeout: 20_000, maximumAge: 30_000 }
      );
    },
    [sendLocationToServer, stopGeoWatch]
  );

  // Automatically resume GPS discovery if user already granted permission in a previous visit
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationState('unavailable');
      return;
    }
    let active = true;
    let statusObj: PermissionStatus | null = null;
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (!active) return;
          statusObj = status;
          if (status.state === 'granted') {
            startGeoWatch(false);
          } else if (status.state === 'denied') {
            setLocationState('denied');
          }
          status.onchange = () => {
            if (!active) return;
            if (status.state === 'granted') {
              startGeoWatch(false);
            } else if (status.state === 'denied') {
              setLocationState('denied');
              stopGeoWatch();
            }
          };
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
      if (statusObj) statusObj.onchange = null;
      stopGeoWatch();
    };
  }, [startGeoWatch, stopGeoWatch]);

  const requestLocationPermission = useCallback(() => {
    startGeoWatch(true);
  }, [startGeoWatch]);

  useEffect(() => {
    callbacksRef.current = { onTransferUpsert, onTransferPatch, onFileReceivedBlob, onTextReceived, onToast };
  }, [onTransferUpsert, onTransferPatch, onFileReceivedBlob, onTextReceived, onToast]);

  const sendControlToPeer = useCallback((peerId: string, msg: DataControlMessage): boolean => {
    const dc = sessionsRef.current.get(peerId)?.dc;
    if (dc && dc.readyState === 'open') {
      dc.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }, []);

  const streamBatchFiles = useCallback(async (batch: PendingOutgoingBatch) => {
    const session = sessionsRef.current.get(batch.targetPeerId);
    const dc = session?.dc;
    if (!dc || dc.readyState !== 'open') return;

    for (const entry of batch.entries) {
      const control: SendControlState = { paused: false, cancelled: false };
      sendStatesRef.current.set(entry.transferId, control);
      const startedAt = Date.now();

      callbacksRef.current.onTransferPatch(entry.transferId, {
        status: 'transferring',
        startedAt,
      });

      dc.send(
        JSON.stringify({
          type: 'file:meta',
          transferId: entry.transferId,
          fileName: entry.file.name,
          fileSize: entry.file.size,
          fileType: entry.file.type || 'application/octet-stream',
          checksum: entry.checksum,
        } satisfies DataControlMessage)
      );

      let offset = 0;
      let lastTickAt = startedAt;
      let lastTickBytes = 0;

      while (offset < entry.file.size) {
        if (control.cancelled) {
          dc.send(JSON.stringify({ type: 'file:cancel', transferId: entry.transferId } satisfies DataControlMessage));
          callbacksRef.current.onTransferPatch(entry.transferId, { status: 'cancelled', speedBytesPerSec: 0 });
          sendStatesRef.current.delete(entry.transferId);
          break;
        }
        while (control.paused && !control.cancelled) {
          await new Promise((r) => setTimeout(r, 120));
        }
        if (control.cancelled) {
          dc.send(JSON.stringify({ type: 'file:cancel', transferId: entry.transferId } satisfies DataControlMessage));
          callbacksRef.current.onTransferPatch(entry.transferId, { status: 'cancelled', speedBytesPerSec: 0 });
          sendStatesRef.current.delete(entry.transferId);
          break;
        }

        if (dc.readyState !== 'open') {
          callbacksRef.current.onTransferPatch(entry.transferId, {
            status: 'failed',
            speedBytesPerSec: 0,
            error: 'Connection interrupted.',
          });
          sendStatesRef.current.delete(entry.transferId);
          return;
        }

        if (dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
          await new Promise<void>((resolve) => {
            const onLow = () => {
              dc.removeEventListener('bufferedamountlow', onLow);
              resolve();
            };
            dc.addEventListener('bufferedamountlow', onLow);
          });
        }

        const slice = entry.file.slice(offset, Math.min(offset + CHUNK_SIZE, entry.file.size));
        const buffer = await slice.arrayBuffer();
        dc.send(buffer);
        offset += buffer.byteLength;

        const now = Date.now();
        if (now - lastTickAt >= 90 || offset >= entry.file.size) {
          const dt = Math.max(0.05, (now - lastTickAt) / 1000);
          const db = offset - lastTickBytes;
          const speed = Math.max(0, db / dt);
          const remaining = Math.max(0, entry.file.size - offset);
          lastTickAt = now;
          lastTickBytes = offset;
          callbacksRef.current.onTransferPatch(entry.transferId, {
            bytesTransferred: offset,
            speedBytesPerSec: speed,
            etaSeconds: speed > 0 ? remaining / speed : 0,
            progress: entry.file.size > 0 ? Math.min(99.8, (offset / entry.file.size) * 100) : 100,
          });
        }
      }

      if (!control.cancelled) {
        dc.send(JSON.stringify({ type: 'file:complete', transferId: entry.transferId } satisfies DataControlMessage));
        const elapsedSec = Math.max(0.08, (Date.now() - startedAt) / 1000);
        callbacksRef.current.onTransferPatch(entry.transferId, {
          status: 'completed',
          bytesTransferred: entry.file.size,
          progress: 100,
          etaSeconds: 0,
          speedBytesPerSec: entry.file.size / elapsedSec,
          completedAt: Date.now(),
          verified: Boolean(entry.checksum),
        });
        sendStatesRef.current.delete(entry.transferId);
      }
    }

    triggerHaptic([16, 40, 16]);
    callbacksRef.current.onToast('Sent directly', `Delivered to ${batch.targetPeerName}.`, 'emerald');
  }, []);

  const attachDataChannel = useCallback(
    (session: PeerSession, dc: RTCDataChannel) => {
      session.dc = dc;
      dc.binaryType = 'arraybuffer';
      dc.bufferedAmountLowThreshold = MAX_BUFFERED_AMOUNT / 2;

      dc.onopen = () => {
        session.connected = true;
        dc.send(
          JSON.stringify({
            type: 'peer:hello',
            peerName: identityRef.current.localName,
          } satisfies DataControlMessage)
        );
        dc.send(JSON.stringify({ type: 'ping', ts: performance.now() } satisfies DataControlMessage));
        syncConnectedSnapshot();
        playConnectSound();
        triggerHaptic(18);
        const waiters = session.openWaiters.splice(0);
        waiters.forEach((w) => w.resolve());
      };

      dc.onclose = () => {
        session.connected = false;
        session.activeIncoming = null;
        const waiters = session.openWaiters.splice(0);
        waiters.forEach((w) => w.reject(new Error('Peer connection closed.')));
        syncConnectedSnapshot();
      };

      dc.onerror = () => {
        session.connected = false;
        const waiters = session.openWaiters.splice(0);
        waiters.forEach((w) => w.reject(new Error('WebRTC DataChannel error.')));
        syncConnectedSnapshot();
      };

      dc.onmessage = async (event) => {
        if (typeof event.data === 'string') {
          let msg: DataControlMessage;
          try {
            msg = JSON.parse(event.data) as DataControlMessage;
          } catch {
            return;
          }

          if (msg.type === 'peer:hello' && msg.peerName) {
            session.peerName = msg.peerName;
            setPeers((prev) =>
              prev.map((p) => (p.id === session.peerId ? { ...p, name: msg.peerName! } : p))
            );
            syncConnectedSnapshot();
          } else if (msg.type === 'ping' && typeof msg.ts === 'number') {
            dc.send(JSON.stringify({ type: 'pong', ts: msg.ts } satisfies DataControlMessage));
          } else if (msg.type === 'pong' && typeof msg.ts === 'number') {
            session.latencyMs = Math.max(1, Math.round(performance.now() - msg.ts));
            syncConnectedSnapshot();
          } else if (msg.type === 'file:offer' && msg.batchId && Array.isArray(msg.files) && msg.files.length > 0) {
            triggerHaptic([20, 50, 20]);
            const totalBytes = msg.files.reduce((sum, f) => sum + (f.fileSize || 0), 0);
            for (const f of msg.files) {
              transferPeerMapRef.current.set(f.transferId, session.peerId);
            }
            setIncomingFileOffer({
              batchId: msg.batchId,
              peerId: session.peerId,
              peerName: session.peerName,
              verificationCode: msg.verificationCode || generateVerificationCode(),
              files: msg.files,
              totalBytes,
              receivedAt: Date.now(),
            });
            playIncomingSound();
            triggerHaptic([14, 30, 14]);
          } else if (msg.type === 'file:accept' && msg.batchId) {
            const batch = pendingBatchesRef.current.get(msg.batchId);
            if (batch) {
              pendingBatchesRef.current.delete(msg.batchId);
              callbacksRef.current.onToast(
                'Accepted',
                `${batch.targetPeerName} accepted your transfer.`,
                'emerald'
              );
              streamBatchFiles(batch);
            }
          } else if (msg.type === 'file:decline' && msg.batchId) {
            const batch = pendingBatchesRef.current.get(msg.batchId);
            if (batch) {
              pendingBatchesRef.current.delete(msg.batchId);
              for (const entry of batch.entries) {
                callbacksRef.current.onTransferPatch(entry.transferId, {
                  status: 'declined',
                  speedBytesPerSec: 0,
                  etaSeconds: 0,
                });
              }
              callbacksRef.current.onToast(
                'Transfer declined',
                `${batch.targetPeerName} declined the request.`,
                'amber'
              );
            }
          } else if (msg.type === 'file:meta' && msg.transferId && msg.fileName) {
            const now = Date.now();
            transferPeerMapRef.current.set(msg.transferId, session.peerId);
            session.activeIncoming = {
              transferId: msg.transferId,
              fileName: msg.fileName,
              fileSize: msg.fileSize ?? 0,
              fileType: msg.fileType || 'application/octet-stream',
              peerId: session.peerId,
              peerName: session.peerName,
              chunks: [],
              receivedBytes: 0,
              startedAt: now,
              lastTickAt: now,
              lastTickBytes: 0,
              checksum: msg.checksum,
            };
            callbacksRef.current.onTransferPatch(msg.transferId, {
              status: 'transferring',
              startedAt: now,
            });
          } else if (msg.type === 'file:complete' && session.activeIncoming) {
            const done = session.activeIncoming;
            session.activeIncoming = null;
            const blob = new Blob(done.chunks, { type: done.fileType });
            const blobUrl = URL.createObjectURL(blob);
            const isImage = done.fileType.startsWith('image/');
            const elapsedSec = Math.max(0.08, (Date.now() - done.startedAt) / 1000);
            const computedHash = await computeSha256Short(blob);
            const verified = Boolean(done.checksum && computedHash && done.checksum === computedHash);

            callbacksRef.current.onTransferPatch(done.transferId, {
              status: 'completed',
              bytesTransferred: blob.size,
              progress: 100,
              etaSeconds: 0,
              speedBytesPerSec: blob.size / elapsedSec,
              completedAt: Date.now(),
              blobUrl,
              previewUrl: isImage ? blobUrl : undefined,
              checksum: computedHash ?? done.checksum,
              verified,
            });
            callbacksRef.current.onFileReceivedBlob?.({
              id: done.transferId,
              blob,
              fileName: done.fileName,
              fileType: done.fileType,
              fileSize: blob.size,
              category: detectFileCategory(done.fileName, done.fileType),
              peerName: done.peerName,
              checksum: computedHash ?? done.checksum,
              verified,
            });
            playCompleteSound();
            triggerHaptic([16, 40, 16]);
            callbacksRef.current.onToast(
              'File received',
              verified
                ? `${done.fileName} saved offline & SHA-256 verified.`
                : `${done.fileName} saved offline for preview or download.`,
              'emerald'
            );
          } else if (msg.type === 'file:pause' && msg.transferId) {
            const s = sendStatesRef.current.get(msg.transferId);
            if (s) s.paused = true;
            callbacksRef.current.onTransferPatch(msg.transferId, { status: 'paused', speedBytesPerSec: 0 });
          } else if (msg.type === 'file:resume' && msg.transferId) {
            const s = sendStatesRef.current.get(msg.transferId);
            if (s) s.paused = false;
            callbacksRef.current.onTransferPatch(msg.transferId, { status: 'transferring' });
          } else if (msg.type === 'file:cancel' && msg.transferId) {
            const s = sendStatesRef.current.get(msg.transferId);
            if (s) s.cancelled = true;
            if (session.activeIncoming?.transferId === msg.transferId) session.activeIncoming = null;
            callbacksRef.current.onTransferPatch(msg.transferId, { status: 'cancelled', speedBytesPerSec: 0 });
          } else if (msg.type === 'text:beam' && msg.content) {
            triggerHaptic(18);
            const beam: TextBeamMessage = {
              id: generateId('beam'),
              content: msg.content,
              label: msg.label || 'Shared Snippet',
              kind: msg.kind || 'text',
              direction: 'receive',
              peerName: session.peerName,
              timestamp: Date.now(),
            };
            callbacksRef.current.onTextReceived(beam);
            setIncomingTextOffer({
              id: beam.id,
              peerId: session.peerId,
              peerName: session.peerName,
              content: beam.content,
              label: beam.label,
              kind: beam.kind,
              timestamp: beam.timestamp,
            });
          }
          return;
        }

        const incoming = session.activeIncoming;
        if (!incoming) return;
        const buf = event.data as ArrayBuffer;
        incoming.chunks.push(buf);
        incoming.receivedBytes += buf.byteLength;
        const now = Date.now();
        if (now - incoming.lastTickAt >= 90 || incoming.receivedBytes >= incoming.fileSize) {
          const dt = Math.max(0.05, (now - incoming.lastTickAt) / 1000);
          const db = incoming.receivedBytes - incoming.lastTickBytes;
          const speed = Math.max(0, db / dt);
          const remaining = Math.max(0, incoming.fileSize - incoming.receivedBytes);
          const progress = incoming.fileSize > 0 ? Math.min(99.8, (incoming.receivedBytes / incoming.fileSize) * 100) : 100;
          incoming.lastTickAt = now;
          incoming.lastTickBytes = incoming.receivedBytes;
          callbacksRef.current.onTransferPatch(incoming.transferId, {
            bytesTransferred: incoming.receivedBytes,
            speedBytesPerSec: speed,
            etaSeconds: speed > 0 ? remaining / speed : 0,
            progress,
          });
        }
      };
    },
    [streamBatchFiles, syncConnectedSnapshot]
  );

  const createSession = useCallback(
    (peerId: string, peerName: string, useWebSocket = true, isManual = false): PeerSession => {
      const existing = sessionsRef.current.get(peerId);
      if (existing) {
        try {
          existing.pc.close();
        } catch {
          // Ignore close error
        }
        sessionsRef.current.delete(peerId);
      }

      const pc = new RTCPeerConnection(getRtcConfig());
      const session: PeerSession = {
        peerId,
        peerName,
        pc,
        dc: null,
        pendingIce: [],
        openWaiters: [],
        activeIncoming: null,
        latencyMs: 0,
        connected: false,
        isManual,
      };
      sessionsRef.current.set(peerId, session);

      pc.onicecandidate = (e) => {
        if (!e.candidate || !useWebSocket) return;
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'rtc:ice',
              targetId: peerId,
              candidate: e.candidate.toJSON(),
            })
          );
        } else if (selfIdRef.current) {
          fetch('/api/signal', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fromId: selfIdRef.current,
              type: 'rtc:ice',
              targetId: peerId,
              candidate: e.candidate.toJSON(),
            }),
          }).catch(() => undefined);
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          session.connected = false;
          const waiters = session.openWaiters.splice(0);
          waiters.forEach((w) => w.reject(new Error(`Connection failed with ${session.peerName}.`)));
          syncConnectedSnapshot();
        } else if (pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
          session.connected = false;
          syncConnectedSnapshot();
        }
      };

      return session;
    },
    [syncConnectedSnapshot]
  );

  // Hybrid Real-Time Signaling: WebSocket /ws primary + automatic HTTPS /api/sync fallback
  useEffect(() => {
    let disposed = false;
    let reconnectTimer: number | undefined;
    let heartbeatTimer: number | undefined;
    let wsFallbackTimer: number | undefined;
    let httpPollTimer: number | undefined;
    let httpSyncInFlight = false;
    let attempt = 0;

    const sendSignalPayload = async (payload: Record<string, unknown>) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
        return;
      }
      if (!selfIdRef.current) return;
      await fetch('/api/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromId: selfIdRef.current, ...payload }),
      }).catch(() => undefined);
    };

    const applyPresence = (rawList: RawServerPeer[]) => {
      const prevKnown = knownPeerIdsRef.current;
      const nextKnown = new Set<string>();
      const mapped: PeerDevice[] = rawList.map((raw, idx) => {
        nextKnown.add(raw.id);
        const { angle, radius } = deterministicAngle(raw.id, idx);
        const existingSession = sessionsRef.current.get(raw.id);
        if (!prevKnown.has(raw.id)) {
          triggerHaptic(10);
          callbacksRef.current.onToast(
            'Device nearby',
            `${raw.name} appeared on your radar.`,
            raw.scope === 'link' ? 'emerald' : 'cyan'
          );
        }
        return {
          id: raw.id,
          name: raw.name,
          model: raw.model,
          osVersion: raw.osVersion,
          networkType: raw.networkType,
          scope: raw.scope,
          matchedBy: raw.matchedBy,
          distanceMeters: raw.distanceMeters,
          latencyMs: existingSession?.latencyMs ?? 0,
          orbitAngle: angle,
          orbitRadius: radius,
          connectionState: existingSession?.connected
            ? 'connected'
            : existingSession
              ? 'connecting'
              : 'discovered',
          accentColor: raw.scope === 'link' ? 'emerald' : idx % 2 === 0 ? 'emerald' : 'cyan',
        };
      });
      knownPeerIdsRef.current = nextKnown;
      setPeers(mapped);
    };

    const handleSignalMessage = async (msg: Record<string, unknown>) => {
      if (msg.type === 'welcome' && typeof msg.selfId === 'string') {
        selfIdRef.current = msg.selfId;
      } else if (msg.type === 'presence:sync' && Array.isArray(msg.peers)) {
        applyPresence(msg.peers as RawServerPeer[]);
      } else if (msg.type === 'rtc:offer' && typeof msg.fromId === 'string' && msg.sdp) {
        const fromId = msg.fromId;
        const fromName = typeof msg.fromName === 'string' ? msg.fromName : 'Nearby Device';
        const session = createSession(fromId, fromName, true);
        session.pc.ondatachannel = (e) => {
          attachDataChannel(session, e.channel);
        };
        await session.pc.setRemoteDescription(msg.sdp as RTCSessionDescriptionInit);
        for (const cand of session.pendingIce.splice(0)) {
          await session.pc.addIceCandidate(cand).catch(() => undefined);
        }
        const answer = await session.pc.createAnswer();
        await session.pc.setLocalDescription(answer);
        await sendSignalPayload({ type: 'rtc:answer', targetId: fromId, sdp: answer });
        syncConnectedSnapshot();
      } else if (msg.type === 'rtc:answer' && typeof msg.fromId === 'string' && msg.sdp) {
        const session = sessionsRef.current.get(msg.fromId);
        if (session && session.pc.signalingState === 'have-local-offer') {
          await session.pc.setRemoteDescription(msg.sdp as RTCSessionDescriptionInit);
          for (const cand of session.pendingIce.splice(0)) {
            await session.pc.addIceCandidate(cand).catch(() => undefined);
          }
        }
      } else if (msg.type === 'rtc:ice' && typeof msg.fromId === 'string' && msg.candidate) {
        const session = sessionsRef.current.get(msg.fromId);
        const cand = msg.candidate as RTCIceCandidateInit;
        if (session) {
          if (session.pc.remoteDescription) {
            await session.pc.addIceCandidate(cand).catch(() => undefined);
          } else {
            session.pendingIce.push(cand);
          }
        }
      } else if (msg.type === 'signal:error' && typeof msg.error === 'string') {
        callbacksRef.current.onToast('Connection issue', msg.error, 'amber');
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const session = sessionsRef.current.get(targetId);
        if (session) {
          const waiters = session.openWaiters.splice(0);
          waiters.forEach((w) => w.reject(new Error(msg.error as string)));
          sessionsRef.current.delete(targetId);
          syncConnectedSnapshot();
        }
      }
    };

    const stopHttpPolling = () => {
      if (httpPollTimer) {
        window.clearInterval(httpPollTimer);
        httpPollTimer = undefined;
      }
    };

    const runHttpSync = async () => {
      if (disposed || httpSyncInFlight) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setWsStatus('offline');
        return;
      }
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        stopHttpPolling();
        return;
      }
      httpSyncInFlight = true;
      try {
        const id = identityRef.current;
        const res = await fetch('/api/sync', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            peerId: selfIdRef.current || undefined,
            name: id.localName,
            model: id.localModel,
            osVersion: id.localOs,
            networkType: id.localNetwork,
            visibility: id.visibility,
            pairToken: id.pairToken,
            pin: id.pairPin,
            ...(locationRef.current ? { location: locationRef.current } : {}),
          }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            throw new Error('Sign in required on this private preview URL. Publish the app or use an offline text code.');
          }
          if (res.status === 404) {
            throw new Error('Radar server unavailable on this URL (404). Open the live URL or use an offline text code.');
          }
          throw new Error(`Radar server returned HTTP ${res.status}.`);
        }
        if (!contentType.includes('application/json')) {
          throw new Error('Sign in required on this private preview URL. Publish the app or use an offline text code.');
        }
        const data = (await res.json()) as {
          selfId?: string;
          peers?: RawServerPeer[];
          messages?: Array<Record<string, unknown>>;
        };
        if (disposed) return;
        if (typeof data.selfId === 'string') selfIdRef.current = data.selfId;
        setSignalError(null);
        setWsStatus('online');
        if (Array.isArray(data.peers)) applyPresence(data.peers);
        if (Array.isArray(data.messages)) {
          for (const queued of data.messages) {
            await handleSignalMessage(queued);
          }
        }
      } catch (err) {
        const wsState: number | undefined = wsRef.current?.readyState;
        if (!disposed && wsState !== WebSocket.OPEN) {
          setSignalError(err instanceof Error ? err.message : 'Could not reach nearby radar.');
          setWsStatus('offline');
        }
      } finally {
        httpSyncInFlight = false;
      }
    };

    const startHttpPolling = () => {
      if (disposed || httpPollTimer) return;
      runHttpSync();
      httpPollTimer = window.setInterval(runHttpSync, 1500);
    };

    const connectWs = () => {
      if (disposed) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setWsStatus('offline');
        return;
      }
      if (!httpPollTimer) setWsStatus('connecting');
      if (wsFallbackTimer) window.clearTimeout(wsFallbackTimer);
      // If WebSocket upgrade stalls or is blocked by a proxy, activate HTTPS polling immediately
      wsFallbackTimer = window.setTimeout(() => {
        if (!disposed && wsRef.current?.readyState !== WebSocket.OPEN) {
          startHttpPolling();
        }
      }, 1200);

      let ws: WebSocket;
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      } catch {
        startHttpPolling();
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsFallbackTimer) window.clearTimeout(wsFallbackTimer);
        stopHttpPolling();
        attempt = 0;
        setSignalError(null);
        setWsStatus('online');
        const id = identityRef.current;
        ws.send(
          JSON.stringify({
            type: 'register',
            name: id.localName,
            model: id.localModel,
            osVersion: id.localOs,
            networkType: id.localNetwork,
            visibility: id.visibility,
            pairToken: id.pairToken,
            pin: id.pairPin,
            ...(locationRef.current ? { location: locationRef.current } : {}),
          })
        );
        if (heartbeatTimer) window.clearInterval(heartbeatTimer);
        heartbeatTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'heartbeat' }));
          }
        }, 18_000);
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }
        await handleSignalMessage(msg);
      };

      ws.onclose = () => {
        if (wsFallbackTimer) window.clearTimeout(wsFallbackTimer);
        if (heartbeatTimer) window.clearInterval(heartbeatTimer);
        if (disposed) return;
        startHttpPolling();
        const delay = Math.min(12_000, 1500 * Math.pow(1.6, attempt));
        attempt += 1;
        reconnectTimer = window.setTimeout(connectWs, delay);
      };

      ws.onerror = () => {
        // onclose handles HTTP fallback and WS retry
      };
    };

    const reconnectOrRegister = () => {
      if (disposed) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        stopHttpPolling();
        setWsStatus('offline');
        return;
      }
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        const id = identityRef.current;
        ws.send(
          JSON.stringify({
            type: 'register',
            name: id.localName,
            model: id.localModel,
            osVersion: id.localOs,
            networkType: id.localNetwork,
            visibility: id.visibility,
            pairToken: id.pairToken,
            pin: id.pairPin,
            ...(locationRef.current ? { location: locationRef.current } : {}),
          })
        );
        ws.send(JSON.stringify({ type: 'heartbeat' }));
        return;
      }
      runHttpSync();
      attempt = 0;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        connectWs();
      }
    };

    reconnectNowRef.current = reconnectOrRegister;

    const handleOnline = () => reconnectOrRegister();
    const handleOffline = () => {
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      stopHttpPolling();
      setWsStatus('offline');
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        reconnectOrRegister();
      }
    };
    const handlePageHide = () => {
      if (selfIdRef.current && wsRef.current?.readyState !== WebSocket.OPEN) {
        try {
          navigator.sendBeacon?.(
            '/api/leave',
            new Blob([JSON.stringify({ peerId: selfIdRef.current })], { type: 'application/json' })
          );
        } catch {
          // Ignore beacon errors
        }
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    connectWs();

    return () => {
      disposed = true;
      reconnectNowRef.current = null;
      handlePageHide();
      stopHttpPolling();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (wsFallbackTimer) window.clearTimeout(wsFallbackTimer);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (heartbeatTimer) window.clearInterval(heartbeatTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [attachDataChannel, createSession, syncConnectedSnapshot]);

  const refreshDiscovery = useCallback(() => {
    reconnectNowRef.current?.();
  }, []);

  // Real RTT ping loop across all open peer sessions
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = performance.now();
      for (const session of sessionsRef.current.values()) {
        if (session.dc?.readyState === 'open') {
          session.dc.send(JSON.stringify({ type: 'ping', ts: now } satisfies DataControlMessage));
        }
      }
    }, 3000);
    return () => window.clearInterval(id);
  }, []);

  const ensureConnectedToPeer = useCallback(
    async (peer: PeerDevice): Promise<PeerSession> => {
      const existing = sessionsRef.current.get(peer.id);
      if (existing?.dc?.readyState === 'open') {
        return existing;
      }

      const ws = wsRef.current;
      const hasWs = ws && ws.readyState === WebSocket.OPEN;
      if (!hasWs && !selfIdRef.current) {
        throw new Error('Signaling server is offline. Reconnecting…');
      }

      const session = createSession(peer.id, peer.name, true);
      const dc = session.pc.createDataChannel('droiddrop-data', { ordered: true });
      attachDataChannel(session, dc);
      syncConnectedSnapshot();

      const offer = await session.pc.createOffer();
      await session.pc.setLocalDescription(offer);
      if (hasWs) {
        ws.send(JSON.stringify({ type: 'rtc:offer', targetId: peer.id, sdp: offer }));
      } else {
        const res = await fetch('/api/signal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fromId: selfIdRef.current,
            type: 'rtc:offer',
            targetId: peer.id,
            sdp: offer,
          }),
        });
        if (!res.ok) {
          throw new Error(`Could not signal ${peer.name}.`);
        }
      }

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          reject(new Error(`Timed out connecting to ${peer.name}.`));
        }, 14_000);

        session.openWaiters.push({
          resolve: () => {
            window.clearTimeout(timeout);
            resolve();
          },
          reject: (err) => {
            window.clearTimeout(timeout);
            reject(err);
          },
        });
      });

      return session;
    },
    [attachDataChannel, createSession, syncConnectedSnapshot]
  );

  // Send files to ONE OR MULTIPLE selected devices simultaneously!
  const sendFilesToPeers = useCallback(
    async (files: File[], targetPeers: PeerDevice[]) => {
      if (files.length === 0) return;

      // Also support manual offline session if no radar peers selected
      let destinations = targetPeers;
      if (destinations.length === 0) {
        const manualSession = Array.from(sessionsRef.current.values()).find(
          (s) => s.isManual && s.dc?.readyState === 'open'
        );
        if (manualSession) {
          destinations = [
            {
              id: manualSession.peerId,
              name: manualSession.peerName,
              model: 'Direct Device',
              osVersion: 'WebRTC',
              networkType: 'Direct',
              scope: 'link',
              latencyMs: manualSession.latencyMs,
              orbitAngle: 0,
              orbitRadius: 34,
              connectionState: 'connected',
              accentColor: 'emerald',
            },
          ];
        } else if (peers.length > 0) {
          destinations = [peers[0]];
        }
      }

      if (destinations.length === 0) {
        throw new Error('Select at least one nearby device first.');
      }

      // Compute SHA-256 checksums once per file and reuse across all targets
      const preparedFiles = await Promise.all(
        files.map(async (file) => ({
          file,
          checksum: await computeSha256Short(file),
          previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
        }))
      );

      const results = await Promise.allSettled(
        destinations.map(async (peer) => {
          const session = await ensureConnectedToPeer(peer).catch((err) => {
            const manual = sessionsRef.current.get(peer.id);
            if (manual?.dc?.readyState === 'open') return manual;
            throw err;
          });

          const batchId = generateId('batch');
          const verificationCode = generateVerificationCode();
          const now = Date.now();

          const entries: PendingOutgoingBatch['entries'] = [];
          const offerFiles: IncomingOfferFile[] = [];

          for (const prep of preparedFiles) {
            const transferId = generateId('tx');
            transferPeerMapRef.current.set(transferId, session.peerId);
            entries.push({
              transferId,
              file: prep.file,
              checksum: prep.checksum,
              previewUrl: prep.previewUrl,
            });
            offerFiles.push({
              transferId,
              fileName: prep.file.name,
              fileSize: prep.file.size,
              fileType: prep.file.type || 'application/octet-stream',
              category: detectFileCategory(prep.file.name, prep.file.type),
              checksum: prep.checksum,
            });

            callbacksRef.current.onTransferUpsert({
              id: transferId,
              batchId,
              fileName: prep.file.name,
              fileSize: prep.file.size,
              fileType: prep.file.type || 'application/octet-stream',
              category: detectFileCategory(prep.file.name, prep.file.type),
              direction: 'send',
              peerId: session.peerId,
              peerName: session.peerName,
              status: 'awaiting_accept',
              bytesTransferred: 0,
              speedBytesPerSec: 0,
              etaSeconds: 0,
              progress: 0,
              startedAt: now,
              previewUrl: prep.previewUrl,
              checksum: prep.checksum,
            });
          }

          pendingBatchesRef.current.set(batchId, {
            batchId,
            targetPeerId: session.peerId,
            targetPeerName: session.peerName,
            entries,
          });

          const sent = sendControlToPeer(session.peerId, {
            type: 'file:offer',
            batchId,
            verificationCode,
            files: offerFiles,
          });

          if (!sent) {
            pendingBatchesRef.current.delete(batchId);
            throw new Error(`Could not deliver offer to ${peer.name}.`);
          }

          return { peerName: session.peerName, verificationCode };
        })
      );

      const okCount = results.filter((r) => r.status === 'fulfilled').length;
      const failCount = results.length - okCount;

      if (okCount === 0) {
        const firstErr = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        throw new Error(
          firstErr?.reason instanceof Error ? firstErr.reason.message : 'Could not connect to selected devices.'
        );
      }

      if (okCount === 1) {
        const one = results.find(
          (r): r is PromiseFulfilledResult<{ peerName: string; verificationCode: string }> =>
            r.status === 'fulfilled'
        )!;
        callbacksRef.current.onToast(
          'Waiting for acceptance',
          `Sent request to ${one.value.peerName} · Code ${one.value.verificationCode}`,
          'cyan'
        );
      } else {
        callbacksRef.current.onToast(
          `Sent to ${okCount} devices`,
          failCount > 0 ? `${failCount} device could not be reached.` : 'Waiting for recipients to accept.',
          'cyan'
        );
      }
    },
    [peers, ensureConnectedToPeer, sendControlToPeer]
  );

  const acceptIncomingFiles = useCallback(
    (offer: IncomingFileOffer) => {
      const now = Date.now();
      for (const f of offer.files) {
        transferPeerMapRef.current.set(f.transferId, offer.peerId);
        callbacksRef.current.onTransferUpsert({
          id: f.transferId,
          batchId: offer.batchId,
          fileName: f.fileName,
          fileSize: f.fileSize,
          fileType: f.fileType,
          category: f.category,
          direction: 'receive',
          peerId: offer.peerId,
          peerName: offer.peerName,
          status: 'queued',
          bytesTransferred: 0,
          speedBytesPerSec: 0,
          etaSeconds: 0,
          progress: 0,
          startedAt: now,
          checksum: f.checksum,
        });
      }
      sendControlToPeer(offer.peerId, { type: 'file:accept', batchId: offer.batchId });
      setIncomingFileOffer(null);
      triggerHaptic(14);
    },
    [sendControlToPeer]
  );

  const declineIncomingFiles = useCallback(
    (offer: IncomingFileOffer) => {
      sendControlToPeer(offer.peerId, { type: 'file:decline', batchId: offer.batchId });
      setIncomingFileOffer(null);
      callbacksRef.current.onToast('Request declined', `Declined files from ${offer.peerName}.`, 'neutral');
    },
    [sendControlToPeer]
  );

  // Send text beam to multiple selected peers at once
  const sendTextBeamToPeers = useCallback(
    async (
      content: string,
      label: string,
      kind: 'text' | 'url' | 'wifi',
      targetPeers: PeerDevice[]
    ): Promise<string[]> => {
      let destinations = targetPeers;
      if (destinations.length === 0) {
        const manualSession = Array.from(sessionsRef.current.values()).find(
          (s) => s.isManual && s.dc?.readyState === 'open'
        );
        if (manualSession) {
          sendControlToPeer(manualSession.peerId, { type: 'text:beam', content, label, kind });
          return [manualSession.peerName];
        }
        if (peers.length > 0) destinations = [peers[0]];
      }

      if (destinations.length === 0) {
        throw new Error('Select a nearby device first to beam text.');
      }

      const deliveredTo: string[] = [];
      await Promise.allSettled(
        destinations.map(async (peer) => {
          const session = await ensureConnectedToPeer(peer);
          if (sendControlToPeer(session.peerId, { type: 'text:beam', content, label, kind })) {
            deliveredTo.push(session.peerName);
          }
        })
      );

      if (deliveredTo.length === 0) {
        throw new Error('Could not send text to selected devices.');
      }
      triggerHaptic(12);
      return deliveredTo;
    },
    [peers, ensureConnectedToPeer, sendControlToPeer]
  );

  // Optional Offline Manual SDP Offer/Answer fallback
  const generateManualOffer = useCallback(async () => {
    setIsGeneratingSignal(true);
    try {
      const peerId = generateId('manual-peer');
      manualPeerIdRef.current = peerId;
      const session = createSession(peerId, 'Direct Device', false, true);
      const dc = session.pc.createDataChannel('droiddrop-data', { ordered: true });
      attachDataChannel(session, dc);
      const offer = await session.pc.createOffer();
      await session.pc.setLocalDescription(offer);
      const gatherTimeout = typeof navigator !== 'undefined' && !navigator.onLine ? 1200 : 3500;
      await waitForIceGathering(session.pc, gatherTimeout);
      const encoded = encodeSDP(
        session.pc.localDescription ?? offer,
        identityRef.current.localName,
        selfIdRef.current || generateId('node')
      );
      setManualOfferCode(encoded);
      setManualAnswerCode('');
      return encoded;
    } finally {
      setIsGeneratingSignal(false);
    }
  }, [attachDataChannel, createSession]);

  const acceptManualOffer = useCallback(
    async (offerCode: string) => {
      setIsGeneratingSignal(true);
      try {
        const { sdp, peerName, peerId } = decodeSDP(offerCode);
        manualPeerIdRef.current = peerId;
        const session = createSession(peerId, peerName, false, true);
        session.pc.ondatachannel = (e) => {
          attachDataChannel(session, e.channel);
        };
        await session.pc.setRemoteDescription(sdp);
        const answer = await session.pc.createAnswer();
        await session.pc.setLocalDescription(answer);
        const gatherTimeout = typeof navigator !== 'undefined' && !navigator.onLine ? 1200 : 3500;
        await waitForIceGathering(session.pc, gatherTimeout);
        const encoded = encodeSDP(
          session.pc.localDescription ?? answer,
          identityRef.current.localName,
          selfIdRef.current || generateId('node')
        );
        setManualAnswerCode(encoded);
        return encoded;
      } finally {
        setIsGeneratingSignal(false);
      }
    },
    [attachDataChannel, createSession]
  );

  const acceptManualAnswer = useCallback(async (answerCode: string) => {
    const manualId = manualPeerIdRef.current;
    const session = manualId ? sessionsRef.current.get(manualId) : undefined;
    if (!session) throw new Error('Create an offer code first.');
    const { sdp, peerName } = decodeSDP(answerCode);
    session.peerName = peerName;
    await session.pc.setRemoteDescription(sdp);
  }, []);

  const pauseTransfer = useCallback(
    (transferId: string) => {
      const s = sendStatesRef.current.get(transferId);
      if (s) s.paused = true;
      const peerId = transferPeerMapRef.current.get(transferId);
      if (peerId) sendControlToPeer(peerId, { type: 'file:pause', transferId });
    },
    [sendControlToPeer]
  );

  const resumeTransfer = useCallback(
    (transferId: string) => {
      const s = sendStatesRef.current.get(transferId);
      if (s) s.paused = false;
      const peerId = transferPeerMapRef.current.get(transferId);
      if (peerId) sendControlToPeer(peerId, { type: 'file:resume', transferId });
    },
    [sendControlToPeer]
  );

  const cancelTransfer = useCallback(
    (transferId: string) => {
      const s = sendStatesRef.current.get(transferId);
      if (s) s.cancelled = true;
      const peerId = transferPeerMapRef.current.get(transferId);
      if (peerId) sendControlToPeer(peerId, { type: 'file:cancel', transferId });
      for (const [batchId, batch] of pendingBatchesRef.current.entries()) {
        if (batch.entries.some((e) => e.transferId === transferId)) {
          batch.entries = batch.entries.filter((e) => e.transferId !== transferId);
          if (batch.entries.length === 0) pendingBatchesRef.current.delete(batchId);
        }
      }
    },
    [sendControlToPeer]
  );

  const rtcState: 'idle' | 'connecting' | 'connected' =
    connectedPeerIds.length > 0
      ? 'connected'
      : peers.some((p) => p.connectionState === 'connecting')
        ? 'connecting'
        : 'idle';

  return {
    wsStatus,
    signalError,
    peers,
    connectedPeerIds,
    connectedPeerName,
    rtcState,
    liveLatencyMs,
    incomingFileOffer,
    incomingTextOffer,
    manualOfferCode,
    manualAnswerCode,
    isGeneratingSignal,
    locationState,
    requestLocationPermission,
    sendFilesToPeers,
    acceptIncomingFiles,
    declineIncomingFiles,
    dismissIncomingText: () => setIncomingTextOffer(null),
    sendTextBeamToPeers,
    generateManualOffer,
    acceptManualOffer,
    acceptManualAnswer,
    pauseTransfer,
    resumeTransfer,
    cancelTransfer,
    refreshDiscovery,
  };
}
