import {
  Activity,
  Clock,
  Download,
  QrCode,
  Radio,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DeviceSheet } from './components/DeviceSheet';
import { FilePreviewModal, type PreviewTarget } from './components/FilePreviewModal';
import { HistoryView } from './components/HistoryView';
import { IncomingRequestModal } from './components/IncomingRequestModal';
import { PairingPanel } from './components/PairingModal';
import { RadarView } from './components/RadarView';
import { ToastContainer } from './components/ToastContainer';
import { TransferDashboard } from './components/TransferDashboard';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useWebRTCPeer } from './hooks/useWebRTCPeer';
import type {
  ActiveTab,
  FileCategory,
  HistoryRecord,
  PeerDevice,
  TextBeamMessage,
  ToastMessage,
  TransferItem,
  VisibilityMode,
} from './types/transfer';
import {
  clearVault,
  listVaultFiles,
  saveFileToVault,
} from './utils/fileVault';
import {
  detectDeviceIdentity,
  generateId,
  generatePairToken,
  getConnectionNetworkLabel,
  triggerDownload,
} from './utils/format';
import {
  isSoundEnabled,
  playTapSound,
  setSoundEnabled,
} from './utils/sound';
import {
  createBatchZipUrl,
  zipFolderEntries,
  type RelativeFileEntry,
} from './utils/zip';

const STORAGE_DEVICE_NAME = 'droiddrop_device_name_v1';
const STORAGE_HISTORY = 'droiddrop_history_v1';
const STORAGE_VISIBILITY = 'droiddrop_visibility_v1';

const PRESET_DEVICE_NAMES = [
  'Pixel 9 Pro',
  'Galaxy S25 Ultra',
  'OnePlus 13',
  'Xiaomi 15 Ultra',
];

function getInitialHistory(): HistoryRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getInitialVisibility(): VisibilityMode {
  try {
    const raw = localStorage.getItem(STORAGE_VISIBILITY);
    if (raw === 'hidden') return 'hidden';
  } catch {
    // Ignore storage error
  }
  return 'nearby';
}

function DroidDropLogo() {
  return (
    <svg viewBox="0 0 32 32" className="w-7 h-7 shrink-0" aria-hidden="true">
      <rect
        width="32"
        height="32"
        rx="10"
        fill="#0E1114"
        stroke="rgba(93,242,164,0.45)"
        strokeWidth="1.25"
      />
      <circle cx="16" cy="16" r="10.2" fill="none" stroke="rgba(93,242,164,0.22)" strokeWidth="1.1" strokeDasharray="2.2 2.4" />
      <circle cx="16" cy="16" r="6.3" fill="none" stroke="rgba(93,242,164,0.48)" strokeWidth="1.2" />
      <path d="M16 9.3L20.3 16.9H17.4V22.4H14.6V16.9H11.7L16 9.3Z" fill="#5DF2A4" />
      <circle cx="24" cy="9.4" r="1.9" fill="#38BDF8" />
    </svg>
  );
}

export default function App() {
  const deviceMeta = useMemo(() => detectDeviceIdentity(), []);
  const networkLabel = useMemo(() => getConnectionNetworkLabel(), []);

  const [localName, setLocalName] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_DEVICE_NAME) || deviceMeta.name;
    } catch {
      return deviceMeta.name;
    }
  });
  const [visibility, setVisibility] = useState<VisibilityMode>(() => getInitialVisibility());
  const [deviceSheetOpen, setDeviceSheetOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab === 'pair' || tab === 'transfers' || tab === 'history') return tab;
    return 'radar';
  });
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [pairDefaultMode, setPairDefaultMode] = useState<'show' | 'scan'>(() => {
    return new URLSearchParams(window.location.search).get('mode') === 'scan' ? 'scan' : 'show';
  });
  const [expandManualOnOpen, setExpandManualOnOpen] = useState(false);
  const [selectedPeerIds, setSelectedPeerIds] = useState<string[]>([]);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [pairToken, setPairToken] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('join')?.trim() ?? '';
    return /^[a-zA-Z0-9_-]{8,40}$/.test(fromUrl) ? fromUrl : generatePairToken();
  });
  const [pairPin, setPairPin] = useState<string>(() =>
    String(Math.floor(100000 + Math.random() * 900000))
  );

  const [transfers, setTransfers] = useState<TransferItem[]>([]);
  const [textBeams, setTextBeams] = useState<TextBeamMessage[]>([]);
  const [history, setHistory] = useState<HistoryRecord[]>(() => getInitialHistory());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [vaultStats, setVaultStats] = useState<{ count: number; totalBytes: number }>({
    count: 0,
    totalBytes: 0,
  });
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => isSoundEnabled());

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlsRef = useRef<Record<string, string>>({});
  const mimeTypesRef = useRef<Record<string, string>>({});
  const historyRecordedRef = useRef<Set<string>>(new Set());

  const { isInstallable, isInstalled, isIOS, isOnline, offlineReady, install } = usePWAInstall();

  const pushToast = useCallback(
    (title: string, description?: string, tone: ToastMessage['tone'] = 'emerald') => {
      const id = generateId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, title, description, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const recordHistory = useCallback((entry: HistoryRecord) => {
    setHistory((prev) => {
      const next = [entry, ...prev.filter((h) => h.id !== entry.id)].slice(0, 120);
      try {
        localStorage.setItem(STORAGE_HISTORY, JSON.stringify(next));
      } catch {
        // Ignore quota limits
      }
      return next;
    });
  }, []);

  const upsertTransfer = useCallback((item: TransferItem) => {
    if (item.blobUrl) {
      blobUrlsRef.current[item.id] = item.blobUrl;
      setBlobUrls((prev) => ({ ...prev, [item.id]: item.blobUrl! }));
    }
    if (item.fileType) mimeTypesRef.current[item.id] = item.fileType;
    setTransfers((prev) => {
      const exists = prev.some((t) => t.id === item.id);
      if (exists) return prev.map((t) => (t.id === item.id ? { ...t, ...item } : t));
      return [item, ...prev];
    });
  }, []);

  const patchTransfer = useCallback(
    (id: string, patch: Partial<TransferItem>) => {
      if (patch.blobUrl) {
        blobUrlsRef.current[id] = patch.blobUrl;
        setBlobUrls((prev) => ({ ...prev, [id]: patch.blobUrl! }));
      }
      if (patch.fileType) mimeTypesRef.current[id] = patch.fileType;
      setTransfers((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          const updated = { ...item, ...patch };
          if (
            (updated.status === 'completed' ||
              updated.status === 'declined' ||
              updated.status === 'cancelled' ||
              updated.status === 'failed') &&
            !historyRecordedRef.current.has(id)
          ) {
            historyRecordedRef.current.add(id);
            const elapsedSec = Math.max(
              0.08,
              ((updated.completedAt ?? Date.now()) - updated.startedAt) / 1000
            );
            recordHistory({
              id: updated.id,
              fileName: updated.fileName,
              fileSize: updated.fileSize,
              category: updated.category,
              direction: updated.direction,
              peerName: updated.peerName,
              status: updated.status,
              completedAt: updated.completedAt ?? Date.now(),
              avgSpeedBytesPerSec:
                updated.status === 'completed'
                  ? updated.speedBytesPerSec > 0
                    ? updated.speedBytesPerSec
                    : updated.bytesTransferred / elapsedSec
                  : 0,
              checksum: updated.checksum,
              verified: updated.verified,
            });
          }
          return updated;
        })
      );
    },
    [recordHistory]
  );

  const handleTextReceived = useCallback(
    (msg: TextBeamMessage) => {
      setTextBeams((prev) => [msg, ...prev.slice(0, 24)]);
      recordHistory({
        id: msg.id,
        fileName: msg.label,
        fileSize: new Blob([msg.content]).size,
        category: 'text',
        direction: msg.direction,
        peerName: msg.peerName,
        status: 'completed',
        completedAt: msg.timestamp,
        avgSpeedBytesPerSec: 0,
        textContent: msg.content,
      });
    },
    [recordHistory]
  );

  // Restore received files saved offline in IndexedDB vault on mount
  useEffect(() => {
    let active = true;
    listVaultFiles()
      .then((records) => {
        if (!active || records.length === 0) return;
        const restoredUrls: Record<string, string> = {};
        let totalBytes = 0;
        for (const rec of records) {
          const url = URL.createObjectURL(rec.blob);
          restoredUrls[rec.id] = url;
          blobUrlsRef.current[rec.id] = url;
          mimeTypesRef.current[rec.id] = rec.fileType;
          totalBytes += rec.fileSize || rec.blob.size;
        }
        setBlobUrls((prev) => ({ ...restoredUrls, ...prev }));
        setVaultStats({ count: records.length, totalBytes });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Configure webkitdirectory attribute on hidden folder input cleanly
  useEffect(() => {
    const el = folderInputRef.current;
    if (el) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }
  }, []);

  const handleFileReceivedBlob = useCallback(
    (meta: {
      id: string;
      blob: Blob;
      fileName: string;
      fileType: string;
      fileSize: number;
      category: FileCategory;
      peerName: string;
      checksum?: string;
      verified?: boolean;
    }) => {
      saveFileToVault({ ...meta, savedAt: Date.now() }).then((saved) => {
        if (!saved) return;
        setVaultStats((prev) => ({
          count: prev.count + 1,
          totalBytes: prev.totalBytes + meta.fileSize,
        }));
      });
    },
    []
  );

  const webrtc = useWebRTCPeer({
    localName,
    localModel: deviceMeta.model,
    localOs: deviceMeta.osVersion,
    localNetwork: networkLabel,
    visibility,
    pairToken,
    pairPin,
    onTransferUpsert: upsertTransfer,
    onTransferPatch: patchTransfer,
    onFileReceivedBlob: handleFileReceivedBlob,
    onTextReceived: handleTextReceived,
    onToast: pushToast,
  });

  useEffect(() => {
    setSelectedPeerIds((prev) => {
      const valid = prev.filter((id) => webrtc.peers.some((p) => p.id === id));
      if (valid.length === 0 && webrtc.peers.length > 0) {
        return [webrtc.peers[0].id];
      }
      if (valid.length !== prev.length) return valid;
      return prev;
    });
  }, [webrtc.peers]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('join')?.trim() ?? '';
    if (/^[a-zA-Z0-9_-]{8,40}$/.test(fromUrl)) {
      setPairToken(fromUrl);
      pushToast('QR link connected', 'Searching for the paired device…', 'emerald');
    }
  }, [pushToast]);

  const activeThroughputBps = useMemo(() => {
    return transfers
      .filter((t) => t.status === 'transferring')
      .reduce((sum, t) => sum + t.speedBytesPerSec, 0);
  }, [transfers]);

  const activeQueueCount = useMemo(
    () =>
      transfers.filter(
        (t) =>
          t.status === 'transferring' ||
          t.status === 'paused' ||
          t.status === 'queued' ||
          t.status === 'awaiting_accept'
      ).length,
    [transfers]
  );

  const connectedLinkCount = useMemo(
    () => webrtc.peers.filter((p) => p.scope === 'link').length,
    [webrtc.peers]
  );

  const getTargetPeers = useCallback((): PeerDevice[] => {
    const chosen = webrtc.peers.filter((p) => selectedPeerIds.includes(p.id));
    if (chosen.length > 0) return chosen;
    return webrtc.peers.length > 0 ? [webrtc.peers[0]] : [];
  }, [webrtc.peers, selectedPeerIds]);

  const handleTogglePeer = useCallback((peer: PeerDevice) => {
    setSelectedPeerIds((prev) =>
      prev.includes(peer.id) ? prev.filter((id) => id !== peer.id) : [...prev, peer.id]
    );
  }, []);

  const handleSelectAllPeers = useCallback(() => {
    setSelectedPeerIds(webrtc.peers.map((p) => p.id));
  }, [webrtc.peers]);

  const handleClearSelection = useCallback(() => {
    setSelectedPeerIds([]);
  }, []);

  const handleChangeVisibility = useCallback(
    (mode: VisibilityMode) => {
      setVisibility(mode);
      try {
        localStorage.setItem(STORAGE_VISIBILITY, mode);
      } catch {
        // Ignore storage error
      }
      pushToast(
        mode === 'nearby' ? 'Visible to everyone nearby' : 'Hidden from discovery',
        undefined,
        mode === 'hidden' ? 'neutral' : 'emerald'
      );
    },
    [pushToast]
  );

  const handleSaveName = useCallback(
    (nextName: string) => {
      const cleaned = nextName.trim().slice(0, 28) || deviceMeta.name;
      setLocalName(cleaned);
      try {
        localStorage.setItem(STORAGE_DEVICE_NAME, cleaned);
      } catch {
        // Ignore storage error
      }
      pushToast('Device renamed', `Discoverable as ${cleaned}.`, 'neutral');
    },
    [deviceMeta.name, pushToast]
  );

  const handleOpenPairModal = useCallback((mode: 'show' | 'scan' = 'show', manual = false) => {
    setPairDefaultMode(mode);
    setExpandManualOnOpen(manual);
    setPairModalOpen(true);
  }, []);

  const handleCopyText = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        pushToast(`${label} copied`, 'Ready to paste.', 'emerald');
      } catch {
        pushToast('Copy unavailable', 'Select the text manually to copy.', 'amber');
      }
    },
    [pushToast]
  );

  const sendFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const targets = getTargetPeers();
      if (targets.length === 0 && webrtc.rtcState !== 'connected') {
        handleOpenPairModal('show', !isOnline);
        pushToast(
          'Pair a device first',
          isOnline
            ? 'Scan a QR code or open DroidDrop on another device.'
            : 'Use manual handshake to pair over local Wi-Fi.',
          'amber'
        );
        return;
      }

      setPairModalOpen(false);
      setActiveTab('transfers');
      try {
        await webrtc.sendFilesToPeers(files, targets);
      } catch (err) {
        pushToast(
          'Could not start transfer',
          err instanceof Error ? err.message : 'Check peer connection and try again.',
          'amber'
        );
      }
    },
    [getTargetPeers, webrtc, handleOpenPairModal, isOnline, pushToast]
  );

  const handleTriggerFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleTriggerFolderPicker = useCallback(() => {
    folderInputRef.current?.click();
  }, []);

  const sendFolderEntries = useCallback(
    async (entries: RelativeFileEntry[], folderHint?: string) => {
      if (entries.length === 0) return;
      const targets = getTargetPeers();
      if (targets.length === 0 && webrtc.rtcState !== 'connected') {
        handleOpenPairModal('show', !isOnline);
        pushToast('Pair a device first', 'Connect to a device before sending a folder.', 'amber');
        return;
      }
      pushToast('Zipping folder…', `Bundling ${entries.length} file${entries.length === 1 ? '' : 's'} locally.`, 'cyan');
      try {
        const archive = await zipFolderEntries(entries, folderHint);
        await sendFiles([archive]);
      } catch (err) {
        pushToast(
          'Folder zip failed',
          err instanceof Error ? err.message : 'Could not package folder.',
          'amber'
        );
      }
    },
    [getTargetPeers, webrtc.rtcState, handleOpenPairModal, isOnline, pushToast, sendFiles]
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length > 0) sendFiles(files);
  };

  const handleFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (rawFiles.length === 0) return;
    const entries: RelativeFileEntry[] = rawFiles.map((file) => ({
      file,
      relativePath:
        (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
    }));
    const firstPath = entries[0].relativePath;
    const rootFolder = firstPath.includes('/') ? firstPath.split('/')[0] : undefined;
    sendFolderEntries(entries, rootFolder);
  };

  const handleDownloadAllZip = useCallback(
    async (source: 'queue' | 'history') => {
      const items =
        source === 'queue'
          ? transfers
              .filter((t) => t.status === 'completed' && Boolean(t.blobUrl || blobUrlsRef.current[t.id]))
              .map((t) => ({ fileName: t.fileName, blobUrl: (t.blobUrl ?? blobUrlsRef.current[t.id])! }))
          : history
              .filter((h) => h.status === 'completed' && Boolean(blobUrlsRef.current[h.id]))
              .map((h) => ({ fileName: h.fileName, blobUrl: blobUrlsRef.current[h.id] }));

      if (items.length === 0) return;
      pushToast('Creating ZIP…', `Bundling ${items.length} files offline.`, 'cyan');
      try {
        const { url, fileName } = await createBatchZipUrl(items);
        triggerDownload(url, fileName);
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
        pushToast('ZIP ready', fileName, 'emerald');
      } catch {
        pushToast('ZIP failed', 'Could not package files into a ZIP archive.', 'amber');
      }
    },
    [transfers, history, pushToast]
  );

  const handleToggleSound = useCallback(() => {
    setSoundEnabledState((prev) => {
      const next = !prev;
      setSoundEnabled(next);
      if (next) playTapSound();
      pushToast(next ? 'Chimes enabled' : 'Chimes muted', undefined, 'neutral');
      return next;
    });
  }, [pushToast]);

  const handleClearVault = useCallback(async () => {
    await clearVault();
    for (const url of Object.values(blobUrlsRef.current)) {
      URL.revokeObjectURL(url);
    }
    blobUrlsRef.current = {};
    setBlobUrls({});
    setVaultStats({ count: 0, totalBytes: 0 });
    pushToast('Offline vault cleared', 'Saved file copies removed from this browser.', 'neutral');
  }, [pushToast]);

  const switchTab = useCallback((tab: ActiveTab) => {
    setActiveTab(tab);
    playTapSound();
  }, []);

  const handleSendTextBeam = useCallback(
    async (content: string, label: string, kind: 'text' | 'url' | 'wifi') => {
      const targets = getTargetPeers();
      try {
        const deliveredNames = await webrtc.sendTextBeamToPeers(content, label, kind, targets);
        const summary = deliveredNames.length > 1 ? `${deliveredNames.length} devices` : deliveredNames[0];
        const beam: TextBeamMessage = {
          id: generateId('beam'),
          content,
          label,
          kind,
          direction: 'send',
          peerName: summary,
          timestamp: Date.now(),
        };
        setTextBeams((prev) => [beam, ...prev.slice(0, 24)]);
        recordHistory({
          id: beam.id,
          fileName: label,
          fileSize: new Blob([content]).size,
          category: 'text',
          direction: 'send',
          peerName: summary,
          status: 'completed',
          completedAt: beam.timestamp,
          avgSpeedBytesPerSec: 0,
          textContent: content,
        });
        pushToast('Text beamed directly', `Delivered to ${summary}.`, 'cyan');
      } catch (err) {
        pushToast(
          'Could not send text',
          err instanceof Error ? err.message : 'Select a nearby device first.',
          'amber'
        );
      }
    },
    [getTargetPeers, webrtc, recordHistory, pushToast]
  );

  const handleTokenScanned = useCallback(
    (token: string) => {
      setPairToken(token);
      setPairModalOpen(false);
      setActiveTab('radar');
      pushToast('QR scanned', 'Connecting to the paired device…', 'emerald');
    },
    [pushToast]
  );

  const handlePinEntered = useCallback(
    (pin: string) => {
      setPairPin(pin);
      setPairModalOpen(false);
      setActiveTab('radar');
      pushToast('PIN entered', `Linking with device using PIN ${pin.slice(0, 3)} ${pin.slice(3)}…`, 'emerald');
    },
    [pushToast]
  );

  const handleRefreshPin = useCallback(() => {
    const next = String(Math.floor(100000 + Math.random() * 900000));
    setPairPin(next);
    pushToast('New PIN generated', `Share ${next.slice(0, 3)} ${next.slice(3)} to pair.`, 'emerald');
  }, [pushToast]);

  const handleInstallApp = useCallback(() => {
    install().then((accepted) => {
      if (accepted) {
        pushToast('DroidDrop installed', 'Works right from your home screen, even offline.', 'emerald');
      }
    });
  }, [install, pushToast]);

  const handlePause = useCallback(
    (id: string) => {
      webrtc.pauseTransfer(id);
      patchTransfer(id, { status: 'paused', speedBytesPerSec: 0 });
    },
    [webrtc, patchTransfer]
  );

  const handleResume = useCallback(
    (id: string) => {
      webrtc.resumeTransfer(id);
      patchTransfer(id, { status: 'transferring' });
    },
    [webrtc, patchTransfer]
  );

  const handleCancel = useCallback(
    (id: string) => {
      const target = transfers.find((t) => t.id === id);
      webrtc.cancelTransfer(id);
      patchTransfer(id, { status: 'cancelled', speedBytesPerSec: 0, etaSeconds: 0 });
      if (target) pushToast('Transfer cancelled', target.fileName, 'neutral');
    },
    [transfers, webrtc, patchTransfer, pushToast]
  );

  const handleDownloadItem = useCallback(
    (item: TransferItem) => {
      const url = item.blobUrl ?? blobUrlsRef.current[item.id];
      if (!url) return;
      triggerDownload(url, item.fileName);
      pushToast('Saving to device', item.fileName, 'emerald');
    },
    [pushToast]
  );

  const handlePreviewItem = useCallback((item: TransferItem) => {
    const url = item.blobUrl ?? blobUrlsRef.current[item.id];
    if (!url) return;
    setPreviewTarget({
      fileName: item.fileName,
      fileSize: item.fileSize,
      fileType: item.fileType,
      category: item.category,
      blobUrl: url,
      peerName: item.peerName,
      verified: item.verified,
      checksum: item.checksum,
    });
  }, []);

  const handleDownloadRecord = useCallback(
    (record: HistoryRecord) => {
      const existingUrl = blobUrlsRef.current[record.id];
      if (!existingUrl) return;
      triggerDownload(existingUrl, record.fileName);
      pushToast('Saving to device', record.fileName, 'emerald');
    },
    [pushToast]
  );

  const handlePreviewRecord = useCallback((record: HistoryRecord) => {
    const existingUrl = blobUrlsRef.current[record.id];
    if (!existingUrl) return;
    setPreviewTarget({
      fileName: record.fileName,
      fileSize: record.fileSize,
      fileType: mimeTypesRef.current[record.id] ?? '',
      category: record.category,
      blobUrl: existingUrl,
      peerName: record.peerName,
      verified: record.verified,
      checksum: record.checksum,
    });
  }, []);

  const navItems: Array<{ id: ActiveTab; label: string; shortLabel: string; icon: typeof Radio }> = [
    { id: 'radar', label: 'Radar', shortLabel: 'Radar', icon: Radio },
    { id: 'pair', label: 'QR Share', shortLabel: 'QR', icon: QrCode },
    { id: 'transfers', label: 'Queue', shortLabel: 'Queue', icon: Activity },
    { id: 'history', label: 'History', shortLabel: 'History', icon: Clock },
  ];

  return (
    <div className="min-h-dvh bg-[#06080A] text-[#ECF3F0] flex flex-col pb-[88px] md:pb-0">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFolderInputChange}
      />

      {/* Compact Mobile App Bar / 3-Zone Desktop Header */}
      <header className="sticky top-0 z-40 h-[56px] md:h-16 bg-[#06080A]/88 backdrop-blur-xl border-b border-[#DAE8E2]/[0.08] pt-safe shrink-0">
        <div className="max-w-[1280px] h-full mx-auto px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-4 md:gap-8">
          <button
            type="button"
            onClick={() => switchTab('radar')}
            className="flex items-center gap-2.5 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none min-h-[44px]"
          >
            <DroidDropLogo />
            <span className="font-display text-[17px] font-bold tracking-[-0.03em] text-[#ECF3F0] whitespace-nowrap">
              DroidDrop
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => switchTab(item.id)}
                  className={`relative h-16 px-1 text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer flex items-center gap-1.5 ${
                    active ? 'text-[#ECF3F0]' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.id === 'transfers' && activeQueueCount > 0 && (
                    <span className="font-mono tabular-nums text-[11px] text-[#5DF2A4]">
                      ({activeQueueCount})
                    </span>
                  )}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#5DF2A4] rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {isInstallable && !isInstalled && (
              <button
                type="button"
                onClick={handleInstallApp}
                className="haptic-btn hidden sm:flex min-h-[36px] px-3 rounded-xl bg-[#5DF2A4]/[0.14] hover:bg-[#5DF2A4]/[0.22] border border-[#5DF2A4]/35 text-[#5DF2A4] text-xs font-semibold items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Install
              </button>
            )}

            <button
              type="button"
              onClick={() => setDeviceSheetOpen(true)}
              className="haptic-btn min-h-[40px] px-3 rounded-2xl bg-[#0E1114] hover:bg-[#151A1E] border border-[#DAE8E2]/[0.10] text-xs font-medium text-[#ECF3F0] flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer max-w-[168px]"
              aria-label="Open device and offline settings"
            >
              {isOnline ? (
                <Smartphone className="w-3.5 h-3.5 text-[#5DF2A4] shrink-0" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              )}
              <span className="truncate">{localName}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Non-blocking Offline Mode Banner with instant Offline Handshake shortcut */}
      {!isOnline && (
        <div className="bg-amber-400/[0.12] border-b border-amber-400/25 px-3.5 py-2 shrink-0">
          <div className="max-w-[1280px] mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-amber-300 min-w-0">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Offline · {offlineReady ? 'App ready without internet' : 'Cached shell active'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleOpenPairModal('show', true)}
              className="haptic-btn text-[11px] font-semibold text-amber-200 underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Offline Pair
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen App Views with crisp native transitions */}
      <main className="flex-1 flex flex-col">
        {activeTab === 'radar' && (
          <div key="radar" className="animate-view-in flex-1 flex flex-col">
            <RadarView
              localName={localName}
              peers={webrtc.peers}
              selectedPeerIds={selectedPeerIds}
              visibility={visibility}
              wsStatus={webrtc.wsStatus}
              signalError={webrtc.signalError}
              rtcState={webrtc.rtcState}
              locationState={webrtc.locationState}
              isOnline={isOnline}
              activeThroughputBps={activeThroughputBps}
              latencyMs={webrtc.liveLatencyMs}
              textBeams={textBeams}
              pairToken={pairToken}
              onChangeVisibility={handleChangeVisibility}
              onTogglePeer={handleTogglePeer}
              onSelectAllPeers={handleSelectAllPeers}
              onClearSelection={handleClearSelection}
              onTriggerFilePicker={handleTriggerFilePicker}
              onTriggerFolderPicker={handleTriggerFolderPicker}
              onOpenPairModal={() => handleOpenPairModal('show', false)}
              onOpenOfflinePair={() => handleOpenPairModal('show', true)}
              onRefreshDiscovery={webrtc.refreshDiscovery}
              onRequestLocation={webrtc.requestLocationPermission}
              onSendTextBeam={handleSendTextBeam}
              onCopyText={handleCopyText}
              onFilesDropped={sendFiles}
              onFolderDropped={(entries) => sendFolderEntries(entries)}
            />
          </div>
        )}

        {activeTab === 'pair' && (
          <div key="pair" className="animate-view-in flex-1 flex flex-col">
            <PairingPanel
              pairToken={pairToken}
              pairPin={pairPin}
              defaultMode={pairDefaultMode}
              defaultExpandManual={expandManualOnOpen || !isOnline}
              connectedLinkCount={connectedLinkCount}
              rtcState={webrtc.rtcState}
              manualOfferCode={webrtc.manualOfferCode}
              manualAnswerCode={webrtc.manualAnswerCode}
              manualPeerName={webrtc.connectedPeerName}
              isGeneratingSignal={webrtc.isGeneratingSignal}
              onRefreshLink={() => {
                setPairToken(generatePairToken());
                pushToast('QR code refreshed', 'Share the new QR code to connect.', 'emerald');
              }}
              onRefreshPin={handleRefreshPin}
              onPinEntered={handlePinEntered}
              onTokenScanned={handleTokenScanned}
              onCopyText={handleCopyText}
              onGenerateOffer={webrtc.generateManualOffer}
              onAcceptOffer={webrtc.acceptManualOffer}
              onAcceptAnswer={webrtc.acceptManualAnswer}
              onFilesDropped={sendFiles}
              onTriggerFilePicker={handleTriggerFilePicker}
            />
          </div>
        )}

        {activeTab === 'transfers' && (
          <div key="transfers" className="animate-view-in flex-1 flex flex-col">
            <TransferDashboard
              localName={localName}
              hasPeers={webrtc.peers.length > 0 || webrtc.rtcState === 'connected'}
              transfers={transfers}
              onPause={handlePause}
              onResume={handleResume}
              onCancel={handleCancel}
              onClearCompleted={() => {
                setTransfers((prev) =>
                  prev.filter(
                    (t) =>
                      t.status === 'transferring' ||
                      t.status === 'paused' ||
                      t.status === 'queued' ||
                      t.status === 'awaiting_accept'
                  )
                );
              }}
              onTriggerFilePicker={handleTriggerFilePicker}
              onTriggerFolderPicker={handleTriggerFolderPicker}
              onOpenPairModal={() => handleOpenPairModal('show', !isOnline)}
              onDownloadItem={handleDownloadItem}
              onDownloadAllZip={() => handleDownloadAllZip('queue')}
              onPreviewItem={handlePreviewItem}
            />
          </div>
        )}

        {activeTab === 'history' && (
          <div key="history" className="animate-view-in flex-1 flex flex-col">
            <HistoryView
              history={history}
              blobUrls={blobUrls}
              onClearHistory={() => {
                setHistory([]);
                try {
                  localStorage.removeItem(STORAGE_HISTORY);
                } catch {
                  // Ignore
                }
                pushToast('History cleared', 'Local transfer log removed.', 'neutral');
              }}
              onCopyText={handleCopyText}
              onDownloadRecord={handleDownloadRecord}
              onDownloadAllZip={() => handleDownloadAllZip('history')}
              onPreviewRecord={handlePreviewRecord}
              onOpenRadar={() => switchTab('radar')}
            />
          </div>
        )}
      </main>

      {/* Mobile Floating Glass Bottom Dock (keeps sticky height crisp & thumb-friendly) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 px-3.5 pb-safe pointer-events-none"
        aria-label="Mobile navigation"
      >
        <div className="glass-dock pointer-events-auto max-w-[440px] mx-auto mb-1.5 rounded-[26px] grid grid-cols-4 items-center p-1.5 gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`haptic-btn min-h-[50px] flex flex-col items-center justify-center gap-0.5 rounded-[20px] cursor-pointer relative transition-colors ${
                  active
                    ? 'bg-[#5DF2A4]/[0.14] text-[#5DF2A4]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-[19px] h-[19px]" strokeWidth={active ? 2.3 : 1.9} />
                <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
                {item.id === 'transfers' && activeQueueCount > 0 && (
                  <span className="absolute top-1.5 right-[22%] min-w-[16px] h-4 px-1 rounded-full bg-[#5DF2A4] text-[#05140C] text-[9px] font-bold flex items-center justify-center font-mono">
                    {activeQueueCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Device Identity & Offline Access Bottom Sheet */}
      <DeviceSheet
        open={deviceSheetOpen}
        onClose={() => setDeviceSheetOpen(false)}
        localName={localName}
        visibility={visibility}
        isOnline={isOnline}
        offlineReady={offlineReady}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
        soundEnabled={soundEnabled}
        vaultCount={vaultStats.count}
        vaultBytes={vaultStats.totalBytes}
        presetNames={PRESET_DEVICE_NAMES}
        onSaveName={handleSaveName}
        onChangeVisibility={handleChangeVisibility}
        onToggleSound={handleToggleSound}
        onClearVault={handleClearVault}
        onInstallApp={handleInstallApp}
        onOpenOfflinePair={() => handleOpenPairModal('show', true)}
      />

      {/* QR Pairing / Scanner Bottom Sheet (Mobile) / Modal (Desktop) */}
      {pairModalOpen && (
        <PairingPanel
          asModal
          defaultMode={pairDefaultMode}
          defaultExpandManual={expandManualOnOpen}
          onClose={() => setPairModalOpen(false)}
          pairToken={pairToken}
          pairPin={pairPin}
          connectedLinkCount={connectedLinkCount}
          rtcState={webrtc.rtcState}
          manualOfferCode={webrtc.manualOfferCode}
          manualAnswerCode={webrtc.manualAnswerCode}
          manualPeerName={webrtc.connectedPeerName}
          isGeneratingSignal={webrtc.isGeneratingSignal}
          onRefreshLink={() => {
            setPairToken(generatePairToken());
            pushToast('QR code refreshed', 'Share the new QR code to connect.', 'emerald');
          }}
          onRefreshPin={handleRefreshPin}
          onPinEntered={handlePinEntered}
          onTokenScanned={handleTokenScanned}
          onCopyText={handleCopyText}
          onGenerateOffer={webrtc.generateManualOffer}
          onAcceptOffer={webrtc.acceptManualOffer}
          onAcceptAnswer={webrtc.acceptManualAnswer}
          onFilesDropped={sendFiles}
          onTriggerFilePicker={handleTriggerFilePicker}
        />
      )}

      {/* AirDrop / Quick Share Incoming Consent Sheet */}
      <IncomingRequestModal
        fileOffer={webrtc.incomingFileOffer}
        textOffer={webrtc.incomingTextOffer}
        onAcceptFiles={(offer) => {
          webrtc.acceptIncomingFiles(offer);
          setActiveTab('transfers');
        }}
        onDeclineFiles={webrtc.declineIncomingFiles}
        onDismissText={webrtc.dismissIncomingText}
        onCopyText={handleCopyText}
      />

      {/* In-App Media / PDF Lightbox Preview */}
      <FilePreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
