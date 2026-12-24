import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Eye,
  FolderArchive,
  FolderUp,
  Lock,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { useMemo } from 'react';
import type { TransferItem } from '../types/transfer';
import { formatBytes, formatEta, formatSpeedMBps, triggerDownload } from '../utils/format';
import { FileTypeIcon, getCategoryAccentBg } from './FileTypeIcon';

interface TransferDashboardProps {
  localName: string;
  hasPeers: boolean;
  transfers: TransferItem[];
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
  onClearCompleted: () => void;
  onTriggerFilePicker: () => void;
  onTriggerFolderPicker: () => void;
  onOpenPairModal: () => void;
  onDownloadItem: (item: TransferItem) => void;
  onDownloadAllZip: () => void;
  onPreviewItem: (item: TransferItem) => void;
}

function canPreview(category: TransferItem['category']): boolean {
  return category === 'image' || category === 'video' || category === 'pdf' || category === 'audio';
}

const WAVEFORM_BARS = [
  0.34, 0.58, 0.85, 0.44, 0.96, 0.62, 0.48, 0.78, 0.92, 0.38, 0.72, 0.88,
  0.52, 0.95, 0.66, 0.42, 0.82, 0.56, 0.90, 0.46, 0.74, 0.60, 0.84, 0.36,
];

export function TransferDashboard({
  localName,
  hasPeers,
  transfers,
  onPause,
  onResume,
  onCancel,
  onClearCompleted,
  onTriggerFilePicker,
  onTriggerFolderPicker,
  onOpenPairModal,
  onDownloadItem,
  onDownloadAllZip,
  onPreviewItem,
}: TransferDashboardProps) {
  const { inProgress, queued, completed } = useMemo(() => {
    const active: TransferItem[] = [];
    const wait: TransferItem[] = [];
    const done: TransferItem[] = [];
    for (const item of transfers) {
      if (item.status === 'transferring' || item.status === 'paused' || item.status === 'awaiting_accept') {
        active.push(item);
      } else if (item.status === 'queued') {
        wait.push(item);
      } else {
        done.push(item);
      }
    }
    return { inProgress: active, queued: wait, completed: done };
  }, [transfers]);

  const primaryItem = inProgress[0] ?? queued[0] ?? completed[0] ?? null;

  const ringRadius = 112;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const pct = primaryItem ? Math.max(0, Math.min(100, primaryItem.progress)) : 0;
  const strokeOffset = ringCircumference - (pct / 100) * ringCircumference;
  const isFlowing = primaryItem?.status === 'transferring';
  const isPaused = primaryItem?.status === 'paused';
  const isAwaiting = primaryItem?.status === 'awaiting_accept';

  const senderLabel =
    primaryItem?.direction === 'receive' ? primaryItem.peerName : localName;
  const receiverLabel =
    primaryItem?.direction === 'receive'
      ? localName
      : primaryItem?.peerName ?? 'Nearby Device';

  return (
    <section className="w-full max-w-[1280px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-6 sm:pb-8">
      <div className="flex items-end justify-between gap-4 mb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#5DF2A4] mb-1">
            <span>Transfer Console</span>
            <span className="text-zinc-600">·</span>
            <span className="text-zinc-400 font-mono tabular-nums">
              {inProgress.length} active · {completed.length} done
            </span>
          </div>
          <h1 className="font-display text-[clamp(1.5rem,2.6vw,2.15rem)] font-bold tracking-[-0.03em] text-[#ECF3F0] leading-tight">
            Active Transfers
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {completed.filter((t) => Boolean(t.blobUrl)).length >= 2 && (
            <button
              type="button"
              onClick={onDownloadAllZip}
              className="haptic-btn min-h-[44px] px-3.5 rounded-2xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-[#38BDF8] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FolderArchive className="w-4 h-4" />
              Save ZIP
            </button>
          )}
          {hasPeers && (
            <button
              type="button"
              onClick={onTriggerFolderPicker}
              className="haptic-btn hidden sm:flex min-h-[44px] px-3.5 rounded-2xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-[#ECF3F0] text-xs font-semibold items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FolderUp className="w-4 h-4 text-[#5DF2A4]" />
              Folder
            </button>
          )}
          <button
            type="button"
            onClick={hasPeers ? onTriggerFilePicker : onOpenPairModal}
            className="haptic-btn min-h-[44px] px-4 rounded-2xl bg-[#5DF2A4] hover:bg-[#7FF6B8] text-[#05140C] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            {hasPeers ? 'Send Files' : 'Pair'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-stretch">
        {/* Left: Progress Ring & Packet Stream */}
        <div className="lg:col-span-7 relative rounded-[28px] lg:rounded-3xl instrument-panel p-5 sm:p-8 flex flex-col justify-between overflow-hidden min-h-[420px] sm:min-h-[500px]">
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: isFlowing
                ? 'radial-gradient(circle at 50% 42%, rgba(93, 242, 164, 0.16) 0%, rgba(56, 189, 248, 0.05) 38%, rgba(6, 8, 10, 0) 70%)'
                : 'radial-gradient(circle at 50% 42%, rgba(93, 242, 164, 0.07) 0%, rgba(6, 8, 10, 0) 64%)',
            }}
          />

          {primaryItem ? (
            <>
              <div className="relative z-10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 overflow-hidden ${getCategoryAccentBg(
                      primaryItem.category
                    )}`}
                  >
                    {primaryItem.previewUrl ? (
                      <img
                        src={primaryItem.previewUrl}
                        alt={primaryItem.fileName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <FileTypeIcon category={primaryItem.category} className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm sm:text-base font-semibold text-zinc-100 truncate">
                      {primaryItem.fileName}
                    </p>
                    <p className="text-xs text-zinc-400 font-mono tabular-nums flex items-center gap-1.5 mt-0.5">
                      <span>{primaryItem.direction === 'receive' ? 'Receiving' : 'Sending'}</span>
                      <span className="text-zinc-600">·</span>
                      <span>{formatBytes(primaryItem.fileSize)}</span>
                      {primaryItem.checksum && (
                        <>
                          <span className="text-zinc-600 hidden sm:inline">·</span>
                          <span className="hidden sm:inline text-zinc-500">
                            SHA-256 {primaryItem.checksum}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <span
                  className={`text-xs font-medium shrink-0 flex items-center gap-1.5 ${
                    primaryItem.status === 'completed'
                      ? 'text-emerald-400'
                      : primaryItem.status === 'paused' || isAwaiting
                        ? 'text-amber-400'
                        : primaryItem.status === 'declined' || primaryItem.status === 'cancelled' || primaryItem.status === 'failed'
                          ? 'text-rose-400'
                          : 'text-cyan-400'
                  }`}
                >
                  {primaryItem.verified ? (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  {primaryItem.status === 'completed'
                    ? primaryItem.verified
                      ? 'SHA-256 Verified'
                      : 'Complete'
                    : isAwaiting
                      ? 'Awaiting accept'
                      : isPaused
                        ? 'Paused'
                        : primaryItem.status === 'declined'
                          ? 'Declined'
                          : primaryItem.status === 'cancelled'
                            ? 'Cancelled'
                            : primaryItem.status === 'failed'
                              ? 'Failed'
                              : 'DTLS Encrypted'}
                </span>
              </div>

              <div className="relative z-10 flex flex-col items-center justify-center my-6">
                <div className="relative w-[256px] h-[256px] sm:w-[276px] sm:h-[276px] flex items-center justify-center">
                  <svg
                    viewBox="0 0 264 264"
                    className="w-full h-full -rotate-90 drop-shadow-[0_0_24px_rgba(16,185,129,0.26)]"
                    role="img"
                    aria-label={`Transfer progress ${pct.toFixed(1)} percent`}
                  >
                    <defs>
                      <linearGradient id="emeraldRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#86F4B8" />
                        <stop offset="55%" stopColor="#5DF2A4" />
                        <stop offset="100%" stopColor="#38BDF8" />
                      </linearGradient>
                    </defs>
                    <circle
                      cx="132"
                      cy="132"
                      r={ringRadius}
                      fill="none"
                      stroke="rgba(255,255,255,0.06)"
                      strokeWidth="12"
                    />
                    <circle
                      cx="132"
                      cy="132"
                      r={ringRadius}
                      fill="none"
                      stroke="url(#emeraldRingGrad)"
                      strokeWidth="12"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={strokeOffset}
                      style={{ transition: 'stroke-dashoffset 140ms linear' }}
                    />
                  </svg>

                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                    <span className="text-[42px] sm:text-[48px] font-bold tracking-[-0.04em] font-mono tabular-nums text-zinc-50 leading-none">
                      {pct >= 100 ? '100' : pct.toFixed(1)}
                      <span className="text-xl text-emerald-400 ml-0.5">%</span>
                    </span>
                    <span className="text-xs font-mono tabular-nums text-zinc-400 mt-2">
                      {formatBytes(primaryItem.bytesTransferred)} / {formatBytes(primaryItem.fileSize)}
                    </span>
                    <div className="flex items-center gap-2 mt-3 text-xs font-mono tabular-nums">
                      {isAwaiting ? (
                        <span className="text-cyan-300 font-sans">Waiting for peer to tap Accept</span>
                      ) : primaryItem.status === 'declined' ? (
                        <span className="text-rose-300 font-sans">Declined by recipient</span>
                      ) : (
                        <>
                          <span className="text-emerald-300 font-semibold">
                            {formatSpeedMBps(primaryItem.speedBytesPerSec)} MB/s
                          </span>
                          <span className="text-zinc-600">·</span>
                          <span className="text-zinc-400">
                            {primaryItem.status === 'completed'
                              ? 'Done'
                              : isPaused
                                ? 'Paused'
                                : `ETA ${formatEta(primaryItem.etaSeconds)}`}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Waveform packet stream */}
              <div className="relative z-10 rounded-xl bg-[#09090B]/80 border border-white/[0.06] px-4 py-3.5 mb-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="text-xs font-medium text-zinc-200 truncate">{senderLabel}</span>
                  </div>

                  <div className="flex-1 flex items-center justify-center gap-[3px] h-7 max-w-[260px] mx-2">
                    {WAVEFORM_BARS.map((height, i) => (
                      <span
                        key={i}
                        className={`w-[3px] rounded-full transition-opacity ${
                          isFlowing
                            ? i % 3 === 0
                              ? 'bg-cyan-400'
                              : 'bg-emerald-400'
                            : primaryItem.status === 'completed'
                              ? 'bg-emerald-500/45'
                              : 'bg-zinc-700'
                        }`}
                        style={{
                          height: `${Math.round(height * 26)}px`,
                          animation: isFlowing
                            ? `packet-bar ${0.7 + (i % 5) * 0.14}s ease-in-out ${i * 0.04}s infinite`
                            : 'none',
                        }}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-medium text-zinc-200 truncate">{receiverLabel}</span>
                    <Smartphone className="w-4 h-4 text-cyan-400 shrink-0" />
                  </div>
                </div>
              </div>

              {/* Action controls */}
              <div className="relative z-10 flex flex-wrap items-center justify-center gap-3">
                {primaryItem.status === 'transferring' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onPause(primaryItem.id)}
                      className="haptic-btn min-h-[42px] px-5 rounded-xl bg-[#18181F] hover:bg-[#22222B] border border-white/10 text-zinc-100 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <Pause className="w-4 h-4 text-amber-400" />
                      Pause
                    </button>
                    <button
                      type="button"
                      onClick={() => onCancel(primaryItem.id)}
                      className="haptic-btn min-h-[42px] px-5 rounded-xl bg-rose-500/[0.12] hover:bg-rose-500/[0.20] border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      Cancel
                    </button>
                  </>
                )}

                {isAwaiting && (
                  <button
                    type="button"
                    onClick={() => onCancel(primaryItem.id)}
                    className="haptic-btn min-h-[42px] px-5 rounded-xl bg-rose-500/[0.12] hover:bg-rose-500/[0.20] border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    Cancel Request
                  </button>
                )}

                {primaryItem.status === 'paused' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onResume(primaryItem.id)}
                      className="haptic-btn min-h-[42px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#04130D] text-xs font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      Resume
                    </button>
                    <button
                      type="button"
                      onClick={() => onCancel(primaryItem.id)}
                      className="haptic-btn min-h-[42px] px-5 rounded-xl bg-rose-500/[0.12] hover:bg-rose-500/[0.20] border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      Cancel
                    </button>
                  </>
                )}

                {primaryItem.status === 'completed' && primaryItem.blobUrl && (
                  <>
                    {canPreview(primaryItem.category) && (
                      <button
                        type="button"
                        onClick={() => onPreviewItem(primaryItem)}
                        className="haptic-btn min-h-[44px] px-5 rounded-xl bg-[#18181F] hover:bg-[#22222B] border border-white/12 text-zinc-100 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                      >
                        <Eye className="w-4 h-4 text-cyan-400" />
                        Preview
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDownloadItem(primaryItem)}
                      className="haptic-btn min-h-[44px] px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#04130D] text-xs font-bold flex items-center gap-2 cursor-pointer shadow-[0_0_24px_rgba(16,185,129,0.28)]"
                    >
                      <Download className="w-4 h-4" />
                      Save to Device
                    </button>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="relative z-10 flex-1 flex flex-col items-center justify-center text-center py-12">
              <svg viewBox="0 0 120 88" className="w-28 h-20 mb-4" aria-hidden="true">
                <circle cx="60" cy="44" r="36" fill="none" stroke="rgba(93,242,164,0.12)" strokeWidth="1.2" strokeDasharray="4 4" />
                <circle cx="60" cy="44" r="22" fill="rgba(93,242,164,0.06)" stroke="rgba(93,242,164,0.28)" strokeWidth="1.2" />
                <path d="M22 44H42M78 44H98" stroke="rgba(56,189,248,0.4)" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="3 4" />
                <rect x="48" y="32" width="24" height="24" rx="8" fill="#0E1114" stroke="rgba(93,242,164,0.55)" strokeWidth="1.4" />
                <path d="M60 49V39M55.5 43.5L60 39L64.5 43.5" fill="none" stroke="#5DF2A4" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <h2 className="font-display text-lg font-semibold text-[#ECF3F0]">Queue is clear</h2>
              <p className="text-sm text-zinc-400 max-w-sm mt-1.5 leading-relaxed">
                {hasPeers
                  ? 'Drop files or a whole folder to beam them directly over encrypted WebRTC.'
                  : 'Open DroidDrop on another device or pair with a 6-digit PIN to begin.'}
              </p>
              <div className="mt-6 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={hasPeers ? onTriggerFilePicker : onOpenPairModal}
                  className="haptic-btn min-h-[44px] px-5 rounded-2xl bg-[#5DF2A4] hover:bg-[#7FF6B8] text-[#05140C] text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {hasPeers ? 'Select Files' : 'Open QR Pairing'}
                </button>
                {hasPeers && (
                  <button
                    type="button"
                    onClick={onTriggerFolderPicker}
                    className="haptic-btn min-h-[44px] px-4 rounded-2xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-[#ECF3F0] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderUp className="w-4 h-4 text-[#5DF2A4]" />
                    Folder
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Transfer Queue & Activity */}
        <div className="lg:col-span-5 instrument-panel rounded-[28px] lg:rounded-3xl p-5 flex flex-col max-h-[600px]">
          <div className="flex items-center justify-between pb-3.5 border-b border-[#DAE8E2]/[0.08]">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#ECF3F0]">Transfer Queue</h2>
              <p className="text-xs text-zinc-500 mt-0.5">Live peer-to-peer progress</p>
            </div>
            {completed.length > 0 && (
              <button
                type="button"
                onClick={onClearCompleted}
                className="text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
              >
                Clear done
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto pr-1 mt-4 space-y-5">
            {transfers.length === 0 ? (
              <p className="text-xs text-zinc-500 text-center py-14">
                Real transfers sent and received will appear here.
              </p>
            ) : (
              <>
                {inProgress.length > 0 && (
                  <QueueSection
                    title="In Progress"
                    count={inProgress.length}
                    items={inProgress}
                    onPause={onPause}
                    onResume={onResume}
                    onCancel={onCancel}
                    onDownload={onDownloadItem}
                    onPreview={onPreviewItem}
                  />
                )}
                {queued.length > 0 && (
                  <QueueSection
                    title="Queued"
                    count={queued.length}
                    items={queued}
                    onPause={onPause}
                    onResume={onResume}
                    onCancel={onCancel}
                    onDownload={onDownloadItem}
                    onPreview={onPreviewItem}
                  />
                )}
                {completed.length > 0 && (
                  <QueueSection
                    title="Completed"
                    count={completed.length}
                    items={completed}
                    onPause={onPause}
                    onResume={onResume}
                    onCancel={onCancel}
                    onDownload={onDownloadItem}
                    onPreview={onPreviewItem}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

interface QueueSectionProps {
  title: string;
  count: number;
  items: TransferItem[];
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
  onDownload: (item: TransferItem) => void;
  onPreview: (item: TransferItem) => void;
}

function QueueSection({
  title,
  count,
  items,
  onPause,
  onResume,
  onCancel,
  onDownload,
  onPreview,
}: QueueSectionProps) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-2.5">
        <span className="font-semibold text-zinc-300">{title}</span>
        <span className="font-mono tabular-nums text-zinc-500">{count}</span>
      </div>
      <div className="divide-y divide-white/[0.06]">
        {items.map((item) => (
          <div key={item.id} className="py-3 first:pt-1 last:pb-1">
            <div className="flex items-center gap-3">
              <div
                className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 overflow-hidden ${getCategoryAccentBg(
                  item.category
                )}`}
              >
                {item.previewUrl ? (
                  <img
                    src={item.previewUrl}
                    alt={item.fileName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <FileTypeIcon category={item.category} className="w-4 h-4" />
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-medium text-zinc-100 truncate">
                    {item.fileName}
                  </p>
                  <span className="text-[11px] font-mono tabular-nums text-zinc-400 shrink-0">
                    {item.status === 'completed'
                      ? '100%'
                      : item.status === 'awaiting_accept'
                        ? 'Pending'
                        : item.status === 'declined'
                          ? 'Declined'
                          : item.status === 'cancelled'
                            ? 'Stopped'
                            : `${Math.round(item.progress)}%`}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mt-0.5 font-mono tabular-nums">
                  {item.direction === 'receive' ? (
                    <ArrowDownLeft className="w-3 h-3 text-cyan-400 shrink-0" />
                  ) : (
                    <ArrowUpRight className="w-3 h-3 text-emerald-400 shrink-0" />
                  )}
                  <span className="truncate font-sans">{item.peerName}</span>
                  <span>·</span>
                  <span>{formatBytes(item.fileSize)}</span>
                  {item.status === 'transferring' && (
                    <>
                      <span>·</span>
                      <span className="text-emerald-400">
                        {formatSpeedMBps(item.speedBytesPerSec)} MB/s
                      </span>
                    </>
                  )}
                </div>

                {(item.status === 'transferring' || item.status === 'paused') && (
                  <div className="h-1 w-full bg-white/[0.06] rounded-full overflow-hidden mt-2">
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${
                        item.status === 'paused' ? 'bg-amber-400' : 'bg-gradient-to-r from-emerald-500 to-cyan-400'
                      }`}
                      style={{ width: `${Math.min(100, item.progress)}%` }}
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {item.status === 'transferring' && (
                  <button
                    type="button"
                    onClick={() => onPause(item.id)}
                    className="haptic-btn p-2 rounded-lg text-zinc-400 hover:text-amber-300 hover:bg-white/[0.05] cursor-pointer"
                    aria-label={`Pause ${item.fileName}`}
                  >
                    <Pause className="w-3.5 h-3.5" />
                  </button>
                )}
                {item.status === 'paused' && (
                  <button
                    type="button"
                    onClick={() => onResume(item.id)}
                    className="haptic-btn p-2 rounded-lg text-zinc-400 hover:text-emerald-400 hover:bg-white/[0.05] cursor-pointer"
                    aria-label={`Resume ${item.fileName}`}
                  >
                    <Play className="w-3.5 h-3.5" />
                  </button>
                )}
                {(item.status === 'transferring' ||
                  item.status === 'paused' ||
                  item.status === 'queued' ||
                  item.status === 'awaiting_accept') && (
                  <button
                    type="button"
                    onClick={() => onCancel(item.id)}
                    className="haptic-btn p-2 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-white/[0.05] cursor-pointer"
                    aria-label={`Cancel ${item.fileName}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                {item.status === 'completed' && (
                  item.blobUrl ? (
                    <>
                      {canPreview(item.category) && (
                        <button
                          type="button"
                          onClick={() => onPreview(item)}
                          className="haptic-btn p-2 rounded-lg text-cyan-400 hover:bg-cyan-500/[0.12] cursor-pointer"
                          aria-label={`Preview ${item.fileName}`}
                          title="Preview"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (item.blobUrl) triggerDownload(item.blobUrl, item.fileName);
                          else onDownload(item);
                        }}
                        className="haptic-btn p-2 rounded-lg text-emerald-400 hover:bg-emerald-500/[0.12] cursor-pointer"
                        aria-label={`Save ${item.fileName}`}
                        title="Save to device"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500/80 mx-2" />
                  )
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
