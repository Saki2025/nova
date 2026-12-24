import { Download, ShieldCheck, X } from 'lucide-react';
import { useEffect } from 'react';
import type { FileCategory } from '../types/transfer';
import { formatBytes, triggerDownload } from '../utils/format';

export interface PreviewTarget {
  fileName: string;
  fileSize: number;
  fileType: string;
  category: FileCategory;
  blobUrl: string;
  peerName: string;
  verified?: boolean;
  checksum?: string;
}

interface FilePreviewModalProps {
  target: PreviewTarget | null;
  onClose: () => void;
}

export function FilePreviewModal({ target, onClose }: FilePreviewModalProps) {
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  if (!target) return null;

  const isImage = target.category === 'image' || target.fileType.startsWith('image/');
  const isVideo = target.category === 'video' || target.fileType.startsWith('video/');
  const isPdf = target.category === 'pdf' || target.fileType === 'application/pdf';
  const isAudio = target.category === 'audio' || target.fileType.startsWith('audio/');

  return (
    <div
      className="fixed inset-0 z-50 bg-black/88 backdrop-blur-xl flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${target.fileName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-3.5 border-b border-white/[0.08] bg-[#09090B]/85 pt-safe shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm sm:text-base font-semibold text-zinc-50 truncate">
              {target.fileName}
            </h2>
            {target.verified && (
              <ShieldCheck
                className="w-4 h-4 text-emerald-400 shrink-0"
                aria-label="SHA-256 verified"
              />
            )}
          </div>
          <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5 truncate">
            {target.peerName} · {formatBytes(target.fileSize)}
            {target.checksum ? ` · SHA-256 ${target.checksum}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => triggerDownload(target.blobUrl, target.fileName)}
            className="haptic-btn min-h-[38px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#04130D] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Save
          </button>
          <button
            type="button"
            onClick={onClose}
            className="haptic-btn w-10 h-10 rounded-xl bg-[#18181F] hover:bg-[#22222B] border border-white/10 text-zinc-200 flex items-center justify-center cursor-pointer"
            aria-label="Close preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Media Stage */}
      <div
        className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-6 pb-safe overflow-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {isImage ? (
          <img
            src={target.blobUrl}
            alt={target.fileName}
            className="max-w-full max-h-full rounded-xl object-contain shadow-2xl shadow-black/70 border border-white/[0.06]"
          />
        ) : isVideo ? (
          <video
            src={target.blobUrl}
            controls
            playsInline
            autoPlay
            className="max-w-full max-h-full rounded-xl shadow-2xl shadow-black/70 border border-white/[0.08] bg-black"
          />
        ) : isPdf ? (
          <iframe
            src={target.blobUrl}
            title={target.fileName}
            className="w-full h-full max-w-[1000px] rounded-xl bg-zinc-900 border border-white/[0.08]"
          />
        ) : isAudio ? (
          <div className="w-full max-w-md rounded-2xl bg-[#111115] border border-white/10 p-6 text-center">
            <p className="text-sm font-semibold text-zinc-100 mb-4 truncate">{target.fileName}</p>
            <audio src={target.blobUrl} controls className="w-full" />
          </div>
        ) : (
          <div className="text-center max-w-sm rounded-2xl bg-[#111115] border border-white/10 p-8">
            <p className="text-sm font-semibold text-zinc-100">Preview unavailable for this file type</p>
            <p className="text-xs text-zinc-400 mt-1.5">
              Save the file to open it with an app on your device.
            </p>
            <button
              type="button"
              onClick={() => triggerDownload(target.blobUrl, target.fileName)}
              className="haptic-btn mt-5 min-h-[42px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#04130D] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Save to Device
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
