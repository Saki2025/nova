import {
  Check,
  Copy,
  EyeOff,
  FolderUp,
  Lock,
  MapPin,
  MessageSquareText,
  QrCode,
  RefreshCw,
  Send,
  Smartphone,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { LocationPermissionState, PeerDevice, TextBeamMessage, VisibilityMode } from '../types/transfer';
import { formatThroughputMbps } from '../utils/format';
import { extractDroppedItems, type RelativeFileEntry } from '../utils/zip';
import { TextBeamPanel } from './TextBeamPanel';

function formatApproxDistance(meters?: number): string | null {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return null;
  if (meters >= 1000) return `~${(meters / 1000).toFixed(1)} km`;
  return `~${meters} m`;
}

interface RadarViewProps {
  localName: string;
  peers: PeerDevice[];
  selectedPeerIds: string[];
  visibility: VisibilityMode;
  wsStatus: 'connecting' | 'online' | 'offline';
  signalError?: string | null;
  rtcState: 'idle' | 'connecting' | 'connected' | 'failed';
  locationState: LocationPermissionState;
  isOnline: boolean;
  activeThroughputBps: number;
  latencyMs: number;
  textBeams: TextBeamMessage[];
  pairToken: string;
  onChangeVisibility: (mode: VisibilityMode) => void;
  onTogglePeer: (peer: PeerDevice) => void;
  onSelectAllPeers: () => void;
  onClearSelection: () => void;
  onTriggerFilePicker: () => void;
  onTriggerFolderPicker: () => void;
  onOpenPairModal: () => void;
  onOpenOfflinePair: () => void;
  onRefreshDiscovery: () => void;
  onRequestLocation: () => void;
  onSendTextBeam: (content: string, label: string, kind: 'text' | 'url' | 'wifi') => Promise<void>;
  onCopyText: (text: string, label: string) => void;
  onFilesDropped: (files: File[]) => void;
  onFolderDropped: (entries: RelativeFileEntry[]) => void;
}

export function RadarView({
  localName,
  peers,
  selectedPeerIds,
  visibility,
  wsStatus,
  signalError,
  rtcState,
  locationState,
  isOnline,
  activeThroughputBps,
  latencyMs,
  textBeams,
  pairToken,
  onChangeVisibility,
  onTogglePeer,
  onSelectAllPeers,
  onClearSelection,
  onTriggerFilePicker,
  onTriggerFolderPicker,
  onOpenPairModal,
  onOpenOfflinePair,
  onRefreshDiscovery,
  onRequestLocation,
  onSendTextBeam,
  onCopyText,
  onFilesDropped,
  onFolderDropped,
}: RadarViewProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [mobileBeamOpen, setMobileBeamOpen] = useState(false);

  const selectedPeers = peers.filter((p) => selectedPeerIds.includes(p.id));
  const targetPeers = selectedPeers.length > 0 ? selectedPeers : peers.length > 0 ? [peers[0]] : [];
  const connectedCount = peers.filter((p) => p.connectionState === 'connected').length;
  const allSelected = peers.length > 0 && selectedPeers.length === peers.length;

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?join=${pairToken}`
      : '';

  const sendLabel =
    targetPeers.length > 1 ? `Send to ${targetPeers.length}` : 'Send Files';

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const result = await extractDroppedItems(e.dataTransfer);
    if (result.hasFolder && result.folderEntries.length > 0) {
      onFolderDropped(result.folderEntries);
    } else if (result.files.length > 0) {
      onFilesDropped(result.files);
    }
  };

  return (
    <section
      className="relative w-full max-w-[1280px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-3 sm:pt-5 pb-4 sm:pb-6 flex-1 flex flex-col"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Desktop Header Row (compact on mobile so Radar dominates above the fold) */}
      <div className="hidden lg:flex lg:items-end lg:justify-between gap-4 mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium mb-1">
            <span className={wsStatus === 'online' ? 'text-[#5DF2A4]' : 'text-amber-400'}>
              {!isOnline
                ? 'Offline Mode'
                : wsStatus === 'online'
                  ? 'Radar Live'
                  : wsStatus === 'connecting'
                    ? 'Scanning…'
                    : 'Reconnecting…'}
            </span>
            <span className="text-zinc-600" aria-hidden="true">·</span>
            <span className="text-zinc-400">Encrypted WebRTC</span>
            <span className="text-zinc-600" aria-hidden="true">·</span>
            <span className="text-zinc-400">Multi-device Quick Share</span>
          </div>
          <h1 className="font-display text-[clamp(1.75rem,2.6vw,2.25rem)] font-bold tracking-[-0.03em] text-[#ECF3F0] leading-tight [text-wrap:balance]">
            Drop straight to nearby phones
          </h1>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div
            className="flex items-center gap-1 p-1 rounded-xl bg-[#0E1114] border border-[#DAE8E2]/[0.09]"
            role="group"
            aria-label="Device discovery visibility"
          >
            {(
              [
                { id: 'nearby', label: 'Everyone', icon: Wifi },
                { id: 'hidden', label: 'Hidden', icon: EyeOff },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = visibility === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeVisibility(opt.id)}
                  className={`haptic-btn min-h-[36px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#192026] text-[#5DF2A4] border border-[#5DF2A4]/30'
                      : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={targetPeers.length === 0 && rtcState !== 'connected'}
            onClick={onTriggerFolderPicker}
            className="haptic-btn min-h-[44px] px-3.5 rounded-xl bg-[#151A1E] hover:bg-[#1D242A] disabled:opacity-40 disabled:cursor-not-allowed border border-[#DAE8E2]/[0.12] text-[#ECF3F0] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            title="Zip and send an entire folder"
          >
            <FolderUp className="w-3.5 h-3.5 text-[#5DF2A4]" />
            Folder
          </button>

          <button
            type="button"
            disabled={targetPeers.length === 0 && rtcState !== 'connected'}
            onClick={onTriggerFilePicker}
            className="haptic-btn min-h-[44px] px-5 rounded-xl bg-[#5DF2A4] hover:bg-[#7FF6B8] disabled:opacity-40 disabled:cursor-not-allowed text-[#05140C] text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 shadow-[0_0_26px_rgba(93,242,164,0.22)]"
          >
            <Upload className="w-3.5 h-3.5" />
            {sendLabel}
          </button>
        </div>
      </div>

      {/* Main Layout: Full-bleed Instrument Stage on mobile, 12-col Split on Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-stretch flex-1">
        {/* Precision Bearing Radar Dial */}
        <div
          className={`lg:col-span-8 relative rounded-[28px] lg:rounded-3xl overflow-hidden transition-colors duration-200 flex flex-col justify-between min-h-[395px] sm:min-h-[460px] ${
            isDragging
              ? 'bg-[#0C1F17] border border-[#5DF2A4]/70'
              : 'instrument-panel'
          }`}
        >
          {/* Ambient radial gradient + hardware dot matrix */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: isOnline
                ? 'radial-gradient(circle at 50% 48%, rgba(93, 242, 164, 0.14) 0%, rgba(56, 189, 248, 0.045) 38%, rgba(6, 8, 10, 0) 70%)'
                : 'radial-gradient(circle at 50% 48%, rgba(251, 191, 36, 0.1) 0%, rgba(6, 8, 10, 0) 64%)',
            }}
          />
          <div className="pointer-events-none absolute inset-0 field-dots opacity-55" />

          {isDragging && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#06080A]/80 backdrop-blur-sm">
              <div className="px-6 py-5 rounded-2xl border border-dashed border-[#5DF2A4] bg-[#5DF2A4]/[0.10] text-center">
                <Upload className="w-7 h-7 text-[#5DF2A4] mx-auto mb-2" />
                <p className="text-sm font-semibold text-[#ECF3F0]">
                  {targetPeers.length > 1
                    ? `Release to send to ${targetPeers.length} devices`
                    : targetPeers.length === 1
                      ? `Release to send to ${targetPeers[0].name}`
                      : 'Pair a device first'}
                </p>
                <p className="text-xs text-[#86F4B8]/85 mt-1">
                  Encrypted peer-to-peer broadcast
                </p>
              </div>
            </div>
          )}

          {/* Dial Top Bar */}
          <div className="relative z-10 flex items-center justify-between px-4 sm:px-5 pt-4 gap-2">
            <div className="flex items-center gap-2 text-xs text-zinc-400 min-w-0">
              {!isOnline ? (
                <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Wifi
                  className={`w-3.5 h-3.5 shrink-0 ${
                    visibility === 'hidden' ? 'text-zinc-500' : 'text-[#5DF2A4]'
                  }`}
                />
              )}
              <span className="truncate font-medium">
                {!isOnline
                  ? 'Offline · Local Wi-Fi ready'
                  : wsStatus === 'offline'
                    ? 'Radar disconnected'
                    : wsStatus === 'connecting'
                      ? 'Connecting to radar…'
                      : peers.length > 1
                        ? `${selectedPeers.length} of ${peers.length} selected`
                        : rtcState === 'connected'
                          ? 'Direct link encrypted'
                          : visibility === 'hidden'
                            ? 'Hidden from nearby phones'
                            : peers.length === 1
                              ? '1 device nearby'
                              : locationState === 'granted'
                                ? 'Live · GPS & Wi-Fi radar'
                                : 'Live · Same Wi-Fi only'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {peers.length > 1 && (
                <button
                  type="button"
                  onClick={allSelected ? onClearSelection : onSelectAllPeers}
                  className="min-h-[32px] px-2 text-xs font-medium text-zinc-300 hover:text-[#5DF2A4] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {allSelected ? 'Clear' : 'All'}
                </button>
              )}
              <button
                type="button"
                onClick={onRequestLocation}
                disabled={locationState === 'requesting'}
                className={`haptic-btn min-h-[34px] px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  locationState === 'granted'
                    ? 'bg-[#0C291C]/90 border-[#5DF2A4]/40 text-[#5DF2A4]'
                    : locationState === 'denied'
                      ? 'bg-rose-500/[0.12] border-rose-400/35 text-rose-300'
                      : 'bg-[#151A1E]/90 hover:bg-[#1D242A] border-[#38BDF8]/35 text-[#7DD3FC]'
                }`}
                aria-label="Enable GPS nearby discovery"
                title={
                  locationState === 'granted'
                    ? 'GPS nearby discovery active — tap to refresh location'
                    : 'Allow location to find nearby phones across Wi-Fi and mobile data'
                }
              >
                <MapPin className={`w-3.5 h-3.5 ${locationState === 'requesting' ? 'animate-pulse' : ''}`} />
                <span className="hidden sm:inline">
                  {locationState === 'granted'
                    ? 'GPS On'
                    : locationState === 'requesting'
                      ? 'Locating…'
                      : locationState === 'denied'
                        ? 'Blocked'
                        : 'Location'}
                </span>
              </button>
              <button
                type="button"
                onClick={onRefreshDiscovery}
                className="haptic-btn min-w-[34px] min-h-[34px] rounded-xl bg-[#151A1E]/90 hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-zinc-300 hover:text-[#5DF2A4] flex items-center justify-center cursor-pointer"
                aria-label="Refresh nearby discovery"
                title="Refresh nearby devices"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${wsStatus === 'connecting' ? 'animate-spin text-[#5DF2A4]' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onOpenPairModal}
                className="haptic-btn min-h-[34px] px-3 rounded-xl bg-[#151A1E]/90 hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-xs font-semibold text-[#5DF2A4] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5" />
                QR
              </button>
            </div>
          </div>

          {/* Interactive Precision Bearing Radar Stage */}
          <div className="relative z-10 flex-1 min-h-[300px] sm:min-h-[340px] w-full flex items-center justify-center my-1">
            {/* Outer bearing tick ring (signature motif) */}
            <div className="pointer-events-none absolute w-[286px] h-[286px] sm:w-[390px] sm:h-[390px] rounded-full bearing-ring opacity-80" />
            {/* Cardinal degree markers */}
            <span className="pointer-events-none hidden sm:block absolute top-4 left-1/2 -translate-x-1/2 text-[10px] font-mono tabular-nums text-zinc-600">
              000°
            </span>
            <span className="pointer-events-none hidden sm:block absolute bottom-4 left-1/2 -translate-x-1/2 text-[10px] font-mono tabular-nums text-zinc-600">
              180°
            </span>
            <span className="pointer-events-none hidden sm:block absolute left-5 top-1/2 -translate-y-1/2 text-[10px] font-mono tabular-nums text-zinc-600">
              270°
            </span>
            <span className="pointer-events-none hidden sm:block absolute right-5 top-1/2 -translate-y-1/2 text-[10px] font-mono tabular-nums text-zinc-600">
              090°
            </span>

            {/* Precision concentric circles */}
            <div className="pointer-events-none absolute w-[150px] h-[150px] sm:w-[204px] sm:h-[204px] rounded-full border border-[#5DF2A4]/[0.16]" />
            <div className="pointer-events-none absolute w-[234px] h-[234px] sm:w-[316px] sm:h-[316px] rounded-full border border-[#DAE8E2]/[0.07]" />
            <div className="pointer-events-none absolute w-[314px] h-[314px] sm:w-[432px] sm:h-[432px] rounded-full border border-[#DAE8E2]/[0.045]" />

            {visibility !== 'hidden' && isOnline && (
              <>
                <div
                  className="pointer-events-none absolute left-1/2 top-1/2 w-[310px] h-[310px] sm:w-[420px] sm:h-[420px] rounded-full border border-[#5DF2A4]/35 animate-radar-wave"
                  style={{ animationDelay: '0s' }}
                />
                <div
                  className="pointer-events-none absolute left-1/2 top-1/2 w-[310px] h-[310px] sm:w-[420px] sm:h-[420px] rounded-full border border-[#38BDF8]/25 animate-radar-wave"
                  style={{ animationDelay: '1.4s' }}
                />
                <div
                  className="pointer-events-none absolute left-1/2 top-1/2 w-[310px] h-[310px] sm:w-[420px] sm:h-[420px] rounded-full border border-[#5DF2A4]/[0.20] animate-radar-wave"
                  style={{ animationDelay: '2.8s' }}
                />
                <div
                  className="pointer-events-none absolute left-1/2 top-1/2 w-[290px] h-[290px] sm:w-[392px] sm:h-[392px] rounded-full animate-radar-sweep opacity-55"
                  style={{
                    background:
                      'conic-gradient(from 0deg, rgba(93, 242, 164, 0.22) 0deg, rgba(56, 189, 248, 0.08) 26deg, rgba(93, 242, 164, 0) 64deg, rgba(93, 242, 164, 0) 360deg)',
                  }}
                />
              </>
            )}

            {/* Fine crosshairs */}
            <div className="pointer-events-none absolute left-1/2 top-8 bottom-8 w-px bg-gradient-to-b from-transparent via-[#DAE8E2]/[0.06] to-transparent" />
            <div className="pointer-events-none absolute top-1/2 left-8 right-8 h-px bg-gradient-to-r from-transparent via-[#DAE8E2]/[0.06] to-transparent" />

            {/* Local Device Center Hub */}
            <div className="relative z-20 flex flex-col items-center">
              <button
                type="button"
                onClick={() => (targetPeers.length > 0 ? onTriggerFilePicker() : onOpenPairModal())}
                className={`haptic-btn group relative w-[72px] h-[72px] sm:w-[82px] sm:h-[82px] rounded-[24px] bg-[#0B0F12] border flex items-center justify-center cursor-pointer ${
                  isOnline
                    ? 'border-[#5DF2A4]/60 shadow-[0_0_46px_rgba(93,242,164,0.28)]'
                    : 'border-amber-400/55 shadow-[0_0_36px_rgba(251,191,36,0.18)]'
                }`}
                title={targetPeers.length > 0 ? 'Select files to send' : 'Open QR Share'}
              >
                <div className="absolute inset-[5px] rounded-[18px] border border-white/[0.06] pointer-events-none" />
                <Smartphone
                  className={`w-7 h-7 sm:w-8 sm:h-8 group-hover:scale-105 transition-transform ${
                    isOnline ? 'text-[#5DF2A4]' : 'text-amber-300'
                  }`}
                />
                <span className="sr-only">This device {localName}</span>
              </button>
              <span className="mt-2.5 text-xs font-semibold text-[#ECF3F0] whitespace-nowrap bg-[#06080A]/80 px-2.5 py-0.5 rounded-lg border border-[#DAE8E2]/[0.10]">
                {localName}
              </span>
              <span className="text-[10px] text-zinc-400 mt-0.5 whitespace-nowrap">
                You · {visibility === 'hidden' ? 'Hidden' : 'Discoverable'}
              </span>
            </div>

            {/* Orbiting multi-select peers */}
            {peers.map((peer, index) => {
              const rad = (peer.orbitAngle * Math.PI) / 180;
              const xPct = 50 + Math.cos(rad) * (peer.orbitRadius * 0.92);
              const yPct = 50 + Math.sin(rad) * (peer.orbitRadius * 0.88);
              const isSelected = selectedPeerIds.includes(peer.id);
              const isConnected = peer.connectionState === 'connected';
              const isCyan = peer.accentColor === 'cyan';

              return (
                <button
                  key={peer.id}
                  type="button"
                  onClick={() => onTogglePeer(peer)}
                  aria-pressed={isSelected}
                  className="animate-float-node absolute z-20 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group cursor-pointer focus-visible:outline-none min-w-[60px] min-h-[60px]"
                  style={{
                    left: `${Math.max(16, Math.min(84, xPct))}%`,
                    top: `${Math.max(17, Math.min(83, yPct))}%`,
                    animationDelay: `${index * 0.85}s`,
                  }}
                >
                  <div
                    className={`haptic-btn relative w-[52px] h-[52px] sm:w-[58px] sm:h-[58px] rounded-[18px] flex items-center justify-center border transition-all duration-200 ${
                      isSelected
                        ? isCyan
                          ? 'bg-[#082433]/90 border-[#38BDF8] shadow-[0_0_28px_rgba(56,189,248,0.36)]'
                          : 'bg-[#0C291C]/90 border-[#5DF2A4] shadow-[0_0_28px_rgba(93,242,164,0.36)]'
                        : 'bg-[#13181C]/95 border-[#DAE8E2]/[0.14] group-hover:border-[#5DF2A4]/50'
                    }`}
                  >
                    <Smartphone
                      className={`w-5 h-5 sm:w-[22px] sm:h-[22px] ${
                        isSelected || isConnected
                          ? isCyan
                            ? 'text-[#38BDF8]'
                            : 'text-[#5DF2A4]'
                          : 'text-zinc-200'
                      }`}
                    />
                    {isSelected && (
                      <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#5DF2A4] text-[#05140C] flex items-center justify-center shadow-md">
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 text-center pointer-events-none">
                    <div className="text-[11px] font-semibold text-[#ECF3F0] whitespace-nowrap bg-[#06080A]/85 px-2 py-0.5 rounded-md border border-[#DAE8E2]/[0.08]">
                      {peer.name}
                    </div>
                    <div className="text-[10px] text-zinc-400 mt-0.5 whitespace-nowrap">
                      {isSelected
                        ? 'Selected'
                        : isConnected
                          ? 'Paired'
                          : formatApproxDistance(peer.distanceMeters) || 'Tap'}
                    </div>
                  </div>
                </button>
              );
            })}

            {/* Empty / Offline / Location Permission guidance */}
            {peers.length === 0 && (
              <div className="absolute bottom-3 left-3 right-3 z-20 flex justify-center">
                <div className="bg-[#06080A]/90 border border-[#DAE8E2]/[0.10] rounded-2xl px-3.5 py-2.5 backdrop-blur-md flex items-center gap-3 max-w-md w-full justify-between">
                  <p className="text-[11px] sm:text-xs text-zinc-300 leading-snug">
                    {!isOnline
                      ? 'No internet? Open PIN Pairing to connect directly over local Wi-Fi.'
                      : wsStatus === 'offline'
                        ? signalError || 'Could not reach nearby radar. Tap refresh or pair with PIN.'
                        : locationState === 'denied'
                          ? 'Location is blocked. Allow it in browser settings — or pair with PIN/QR.'
                          : locationState !== 'granted'
                            ? 'Allow Location so phones nearby show up even across Wi-Fi & 5G.'
                            : 'GPS radar is live. Open DroidDrop on another nearby phone — or pair with PIN.'}
                  </p>
                  {!isOnline || wsStatus === 'offline' ? (
                    <button
                      type="button"
                      onClick={onOpenOfflinePair}
                      className="haptic-btn min-h-[36px] px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#1A1202] text-[11px] font-bold whitespace-nowrap cursor-pointer shrink-0"
                    >
                      Pair PIN
                    </button>
                  ) : locationState !== 'granted' && locationState !== 'unavailable' ? (
                    <button
                      type="button"
                      disabled={locationState === 'requesting'}
                      onClick={onRequestLocation}
                      className="haptic-btn min-h-[36px] px-3 rounded-xl bg-[#38BDF8] hover:bg-[#7DD3FC] disabled:opacity-60 text-[#03131E] text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      {locationState === 'requesting' ? 'Allow…' : 'Allow GPS'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onCopyText(shareUrl, 'Share link')}
                      className="haptic-btn min-h-[36px] px-3 rounded-xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.10] text-[#ECF3F0] text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
                    >
                      <Copy className="w-3 h-3 text-[#5DF2A4]" />
                      Copy link
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Live Readout Strip */}
          <div className="relative z-10 grid grid-cols-4 gap-2 px-4 sm:px-5 py-3 bg-[#090C0F]/90 border-t border-[#DAE8E2]/[0.08]">
            <div>
              <p className="text-[10px] sm:text-[11px] text-zinc-500">Speed</p>
              <p className="text-xs sm:text-sm font-semibold font-mono tabular-nums text-[#ECF3F0] mt-0.5 truncate">
                {formatThroughputMbps(activeThroughputBps)}
                <span className="text-[10px] font-normal text-zinc-500 ml-0.5 hidden sm:inline">Mbps</span>
              </p>
            </div>
            <div>
              <p className="text-[10px] sm:text-[11px] text-zinc-500">Ping</p>
              <p className="text-xs sm:text-sm font-semibold font-mono tabular-nums text-[#ECF3F0] mt-0.5 truncate">
                {latencyMs > 0 ? `${latencyMs}ms` : '—'}
              </p>
            </div>
            <div>
              <p className="text-[10px] sm:text-[11px] text-zinc-500">Cipher</p>
              <p className="text-xs sm:text-sm font-semibold text-[#5DF2A4] mt-0.5 flex items-center gap-1 whitespace-nowrap">
                <Lock className="w-3 h-3 shrink-0" />
                <span>DTLS</span>
              </p>
            </div>
            <div>
              <p className="text-[10px] sm:text-[11px] text-zinc-500">Nearby</p>
              <p className="text-xs sm:text-sm font-semibold font-mono tabular-nums text-[#ECF3F0] mt-0.5 truncate">
                {peers.length}
                {connectedCount > 0 && (
                  <span className="text-[10px] text-[#5DF2A4] font-normal ml-1 hidden sm:inline">
                    ({connectedCount})
                  </span>
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Mobile Thumb-Zone Action Deck (sits cleanly above floating bottom dock) */}
        <div className="lg:hidden space-y-2.5">
          {peers.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5 -mx-1 px-1">
              {peers.map((peer) => {
                const isSelected = selectedPeerIds.includes(peer.id);
                return (
                  <button
                    key={peer.id}
                    type="button"
                    onClick={() => onTogglePeer(peer)}
                    className={`haptic-btn min-h-[44px] px-3.5 rounded-2xl border flex items-center gap-2 shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-[#0C291C] border-[#5DF2A4]/55 text-[#ECF3F0]'
                        : 'bg-[#0E1114] border-[#DAE8E2]/[0.10] text-zinc-300'
                    }`}
                  >
                    <Smartphone className={`w-4 h-4 ${isSelected ? 'text-[#5DF2A4]' : 'text-zinc-400'}`} />
                    <span className="text-xs font-semibold whitespace-nowrap">{peer.name}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#5DF2A4]" />}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-[1fr_auto_auto_auto] gap-2">
            <button
              type="button"
              onClick={targetPeers.length > 0 || rtcState === 'connected' ? onTriggerFilePicker : onOpenPairModal}
              className="haptic-btn min-h-[52px] px-4 rounded-2xl bg-[#5DF2A4] hover:bg-[#7FF6B8] text-[#05140C] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer shadow-[0_8px_28px_rgba(93,242,164,0.22)] whitespace-nowrap"
            >
              {targetPeers.length > 0 || rtcState === 'connected' ? (
                <>
                  <Send className="w-4 h-4" />
                  {sendLabel}
                </>
              ) : (
                <>
                  <QrCode className="w-4 h-4" />
                  {isOnline ? 'Pair / QR' : 'Offline Pair'}
                </>
              )}
            </button>

            <button
              type="button"
              disabled={targetPeers.length === 0 && rtcState !== 'connected'}
              onClick={onTriggerFolderPicker}
              className="haptic-btn min-w-[50px] min-h-[52px] px-2.5 rounded-2xl bg-[#13181C] disabled:opacity-40 border border-[#DAE8E2]/[0.12] text-[#5DF2A4] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
              aria-label="Send folder as ZIP"
            >
              <FolderUp className="w-[19px] h-[19px]" />
              <span className="text-[10px] font-medium">Folder</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileBeamOpen(true)}
              className="haptic-btn min-w-[50px] min-h-[52px] px-2.5 rounded-2xl bg-[#13181C] border border-[#DAE8E2]/[0.12] text-[#38BDF8] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
              aria-label="Open Text Beam"
            >
              <MessageSquareText className="w-[19px] h-[19px]" />
              <span className="text-[10px] font-medium">Beam</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeVisibility(visibility === 'nearby' ? 'hidden' : 'nearby')}
              className={`haptic-btn min-w-[50px] min-h-[52px] px-2.5 rounded-2xl border flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                visibility === 'hidden'
                  ? 'bg-[#192026] border-white/15 text-zinc-300'
                  : 'bg-[#13181C] border-[#DAE8E2]/[0.12] text-[#5DF2A4]'
              }`}
              aria-label="Toggle visibility"
            >
              {visibility === 'hidden' ? (
                <>
                  <EyeOff className="w-[19px] h-[19px]" />
                  <span className="text-[10px] font-medium">Hidden</span>
                </>
              ) : (
                <>
                  <Wifi className="w-[19px] h-[19px]" />
                  <span className="text-[10px] font-medium">Live</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Desktop Right Rail */}
        <div className="hidden lg:flex lg:col-span-4 flex-col gap-5">
          <div className="instrument-panel rounded-3xl p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-medium text-zinc-400">
                  {targetPeers.length > 1 ? `Recipients (${targetPeers.length})` : 'Target device'}
                </span>
                {peers.length > 1 && (
                  <button
                    type="button"
                    onClick={allSelected ? onClearSelection : onSelectAllPeers}
                    className="text-xs font-medium text-[#5DF2A4] hover:underline cursor-pointer"
                  >
                    {allSelected ? 'Clear all' : 'Select all'}
                  </button>
                )}
              </div>

              {targetPeers.length > 0 ? (
                <>
                  <div className="space-y-2.5 max-h-[140px] overflow-y-auto pr-1">
                    {targetPeers.map((peer) => (
                      <div key={peer.id} className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-[#5DF2A4]/[0.12] border border-[#5DF2A4]/25 flex items-center justify-center shrink-0">
                          <Smartphone className="w-4 h-4 text-[#5DF2A4]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h2 className="text-sm font-semibold text-[#ECF3F0] truncate">
                            {peer.name}
                          </h2>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {peer.scope === 'link'
                              ? 'QR link'
                              : peer.matchedBy === 'location'
                                ? `Nearby GPS${formatApproxDistance(peer.distanceMeters) ? ` (${formatApproxDistance(peer.distanceMeters)})` : ''}`
                                : `Same Wi-Fi${formatApproxDistance(peer.distanceMeters) ? ` (${formatApproxDistance(peer.distanceMeters)})` : ''}`}{' '}
                            ·{' '}
                            <span className={peer.connectionState === 'connected' ? 'text-[#5DF2A4]' : 'text-zinc-400'}>
                              {peer.connectionState === 'connected' ? 'Paired' : 'Ready'}
                            </span>
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 mt-4">
                    <button
                      type="button"
                      onClick={onTriggerFilePicker}
                      className="haptic-btn min-h-[44px] px-3 rounded-xl bg-[#5DF2A4] hover:bg-[#7FF6B8] text-[#05140C] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {sendLabel}
                    </button>
                    <button
                      type="button"
                      onClick={onOpenPairModal}
                      className="haptic-btn min-h-[44px] px-3 rounded-xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-[#ECF3F0] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[#5DF2A4]" />
                      QR / Scan
                    </button>
                  </div>
                </>
              ) : (
                <div className="py-3 text-center">
                  <p className="font-display text-base font-semibold text-[#ECF3F0]">Ready to pair</p>
                  <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                    {isOnline
                      ? 'Scan a QR code with another phone to link across any network.'
                      : 'No internet connection. Use manual handshake over local Wi-Fi.'}
                  </p>
                  <button
                    type="button"
                    onClick={isOnline ? onOpenPairModal : onOpenOfflinePair}
                    className="haptic-btn mt-4 w-full min-h-[42px] px-4 rounded-xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-[#ECF3F0] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5 text-[#5DF2A4]" />
                    {isOnline ? 'Show or Scan QR' : 'Open Offline Handshake'}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="instrument-panel rounded-3xl p-5 flex-1 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <MessageSquareText className="w-4 h-4 text-[#38BDF8]" />
                <h2 className="font-display text-sm font-semibold text-[#ECF3F0]">Text Beam</h2>
              </div>
              <span className="text-[11px] text-zinc-500">
                {targetPeers.length > 1 ? `To ${targetPeers.length} devices` : 'Direct'}
              </span>
            </div>
            <TextBeamPanel
              targetPeers={targetPeers}
              recentBeams={textBeams}
              onSend={onSendTextBeam}
              onCopy={onCopyText}
            />
          </div>
        </div>
      </div>

      {/* Mobile Native Bottom Sheet for Instant Text Beam */}
      {mobileBeamOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end justify-center bg-black/72 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileBeamOpen(false);
          }}
        >
          <div
            className="animate-sheet-up w-full rounded-t-[28px] bg-[#0E1114] border-t border-x border-[#DAE8E2]/[0.12] p-5 pb-safe max-h-[85dvh] overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label="Send text beam"
          >
            <div className="w-10 h-1 rounded-full bg-white/18 mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <MessageSquareText className="w-5 h-5 text-[#38BDF8]" />
                <h2 className="font-display text-lg font-bold text-[#ECF3F0]">Text Beam</h2>
              </div>
              <button
                type="button"
                onClick={() => setMobileBeamOpen(false)}
                className="haptic-btn min-w-[40px] min-h-[40px] rounded-xl bg-[#151A1E] border border-[#DAE8E2]/[0.10] text-zinc-300 flex items-center justify-center cursor-pointer"
                aria-label="Close Text Beam"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <TextBeamPanel
              targetPeers={targetPeers}
              recentBeams={textBeams}
              onSend={onSendTextBeam}
              onCopy={onCopyText}
            />
          </div>
        </div>
      )}
    </section>
  );
}
