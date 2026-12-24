import {
  Check,
  Download,
  EyeOff,
  HardDrive,
  Share,
  Smartphone,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { VisibilityMode } from '../types/transfer';
import { formatBytes } from '../utils/format';

interface DeviceSheetProps {
  open: boolean;
  onClose: () => void;
  localName: string;
  visibility: VisibilityMode;
  isOnline: boolean;
  offlineReady: boolean;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  soundEnabled: boolean;
  vaultCount: number;
  vaultBytes: number;
  presetNames: string[];
  onSaveName: (name: string) => void;
  onChangeVisibility: (mode: VisibilityMode) => void;
  onToggleSound: () => void;
  onClearVault: () => void;
  onInstallApp: () => void;
  onOpenOfflinePair: () => void;
}

export function DeviceSheet({
  open,
  onClose,
  localName,
  visibility,
  isOnline,
  offlineReady,
  isInstallable,
  isInstalled,
  isIOS,
  soundEnabled,
  vaultCount,
  vaultBytes,
  presetNames,
  onSaveName,
  onChangeVisibility,
  onToggleSound,
  onClearVault,
  onInstallApp,
  onOpenOfflinePair,
}: DeviceSheetProps) {
  const [draft, setDraft] = useState(localName);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(localName);
      setShowIOSGuide(false);
    }
  }, [open, localName]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/72 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="animate-sheet-up sm:animate-modal-in w-full sm:max-w-[430px] max-h-[90dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[24px] bg-[#0E1114] border border-[#DAE8E2]/[0.12] p-5 sm:p-6 shadow-2xl shadow-black/90 pb-safe"
        role="dialog"
        aria-modal="true"
        aria-label="Device settings and offline access"
      >
        <div className="w-10 h-1 rounded-full bg-white/18 mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#5DF2A4]/[0.12] border border-[#5DF2A4]/30 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-[#5DF2A4]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-[#ECF3F0] tracking-[-0.02em] truncate">
                This device
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                {isOnline ? 'Online' : 'Offline'} · {offlineReady ? 'Saved for offline' : 'Caching app…'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="haptic-btn min-w-[40px] min-h-[40px] rounded-xl bg-[#151A1E] border border-[#DAE8E2]/[0.10] text-zinc-300 flex items-center justify-center cursor-pointer"
            aria-label="Close device sheet"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Device Name Editor */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveName(draft);
            onClose();
          }}
          className="mb-4"
        >
          <label
            htmlFor="device-name-input"
            className="block text-xs font-medium text-zinc-400 mb-2"
          >
            Visible name
          </label>
          <div className="flex gap-2">
            <input
              id="device-name-input"
              type="text"
              maxLength={28}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="e.g. Pixel 9 Pro"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#06080A] border border-[#DAE8E2]/[0.12] text-sm text-[#ECF3F0] focus:outline-none focus:border-[#5DF2A4]/60"
            />
            <button
              type="submit"
              className="haptic-btn min-h-[44px] px-4 rounded-xl bg-[#5DF2A4] hover:bg-[#7FF6B8] text-[#05140C] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              Save
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            {presetNames.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setDraft(preset)}
                className="haptic-btn min-h-[32px] px-2.5 rounded-lg bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.08] text-[11px] font-medium text-zinc-300 cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
        </form>

        {/* Visibility + Sound Row */}
        <div className="mb-4 space-y-2.5">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#06080A] border border-[#DAE8E2]/[0.08]">
            <button
              type="button"
              onClick={() => onChangeVisibility('nearby')}
              className={`haptic-btn min-h-[42px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                visibility === 'nearby'
                  ? 'bg-[#192026] text-[#5DF2A4] border border-[#5DF2A4]/30'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <Wifi className="w-3.5 h-3.5" />
              Everyone
            </button>
            <button
              type="button"
              onClick={() => onChangeVisibility('hidden')}
              className={`haptic-btn min-h-[42px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                visibility === 'hidden'
                  ? 'bg-[#192026] text-zinc-100 border border-white/15'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              Hidden
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleSound}
            className="haptic-btn w-full min-h-[44px] px-3.5 rounded-xl bg-[#06080A] border border-[#DAE8E2]/[0.08] flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-xs font-medium text-[#ECF3F0]">
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#5DF2A4]" />
              ) : (
                <VolumeX className="w-4 h-4 text-zinc-500" />
              )}
              Chimes & haptic cues
            </span>
            <span className={`text-xs font-semibold ${soundEnabled ? 'text-[#5DF2A4]' : 'text-zinc-500'}`}>
              {soundEnabled ? 'On' : 'Muted'}
            </span>
          </button>
        </div>

        {/* Offline Capability & Saved Vault Card */}
        <div className="rounded-2xl bg-[#06080A] border border-[#DAE8E2]/[0.08] p-3.5 mb-4 space-y-3">
          <div className="flex items-start gap-2.5 min-w-0">
            {isOnline ? (
              <HardDrive className="w-4 h-4 text-[#5DF2A4] mt-0.5 shrink-0" />
            ) : (
              <WifiOff className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#ECF3F0]">
                {isOnline
                  ? offlineReady
                    ? 'Ready to use offline'
                    : 'Preparing offline copy…'
                  : 'Running offline'}
              </p>
              <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed font-mono tabular-nums">
                {vaultCount > 0
                  ? `${vaultCount} saved file${vaultCount === 1 ? '' : 's'} · ${formatBytes(vaultBytes)} in local vault`
                  : 'Received files save locally so previews survive reloads.'}
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenOfflinePair();
              }}
              className="haptic-btn flex-1 min-h-[40px] rounded-xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.10] text-[#38BDF8] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Pair with 6-digit PIN
            </button>
            {vaultCount > 0 && (
              <button
                type="button"
                onClick={onClearVault}
                className="haptic-btn min-h-[40px] px-3 rounded-xl bg-[#151A1E] hover:bg-rose-500/[0.14] border border-[#DAE8E2]/[0.10] hover:border-rose-500/30 text-zinc-300 hover:text-rose-300 text-xs font-medium flex items-center gap-1 cursor-pointer"
                title="Clear saved offline files"
                aria-label="Clear saved offline files"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Install PWA Action */}
        {!isInstalled && (isInstallable || isIOS) && (
          <div className="space-y-2.5">
            {isInstallable ? (
              <button
                type="button"
                onClick={() => {
                  onInstallApp();
                  onClose();
                }}
                className="haptic-btn w-full min-h-[46px] rounded-xl bg-[#5DF2A4] hover:bg-[#7FF6B8] text-[#05140C] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Install App on Home Screen
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide((v) => !v)}
                  className="haptic-btn w-full min-h-[44px] rounded-xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-[#ECF3F0] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Share className="w-4 h-4 text-[#5DF2A4]" />
                  Install on iPhone / iPad
                </button>
                {showIOSGuide && (
                  <p className="text-xs text-zinc-300 leading-relaxed bg-[#13181C] border border-[#DAE8E2]/[0.08] rounded-xl p-3">
                    Tap the Safari <strong>Share</strong> icon, then choose <strong>Add to Home Screen</strong> to launch DroidDrop fullscreen and offline.
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
