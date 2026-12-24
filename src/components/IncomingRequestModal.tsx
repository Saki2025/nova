import { Check, Copy, ExternalLink, ShieldCheck, Smartphone, Wifi, X } from 'lucide-react';
import { useState } from 'react';
import type { IncomingFileOffer, IncomingTextOffer } from '../types/transfer';
import { formatBytes, isSafeHttpUrl } from '../utils/format';
import { FileTypeIcon, getCategoryAccentBg } from './FileTypeIcon';

interface IncomingRequestModalProps {
  fileOffer: IncomingFileOffer | null;
  textOffer: IncomingTextOffer | null;
  onAcceptFiles: (offer: IncomingFileOffer) => void;
  onDeclineFiles: (offer: IncomingFileOffer) => void;
  onDismissText: () => void;
  onCopyText: (content: string, label: string) => void;
}

export function IncomingRequestModal({
  fileOffer,
  textOffer,
  onAcceptFiles,
  onDeclineFiles,
  onDismissText,
  onCopyText,
}: IncomingRequestModalProps) {
  const [copied, setCopied] = useState(false);

  if (!fileOffer && !textOffer) return null;

  if (fileOffer) {
    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/74 backdrop-blur-md">
        <div
          className="animate-sheet-up sm:animate-modal-in w-full sm:max-w-[440px] rounded-t-[28px] sm:rounded-3xl bg-[#0E1114] border border-[#DAE8E2]/[0.12] p-5 sm:p-6 shadow-2xl shadow-black/90 pb-safe"
          role="dialog"
          aria-modal="true"
          aria-label="Incoming Quick Share file request"
        >
          <div className="w-10 h-1 rounded-full bg-white/18 mx-auto mb-4 sm:hidden" />

          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/[0.14] border border-emerald-500/30 flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-emerald-400">Incoming Quick Share</p>
                <h2 className="text-base font-bold text-zinc-50 truncate">
                  {fileOffer.peerName}
                </h2>
              </div>
            </div>

            <div className="text-right shrink-0">
              <p className="text-[10px] text-zinc-500">Verify code</p>
              <p className="text-sm font-mono font-semibold tabular-nums text-cyan-300">
                {fileOffer.verificationCode}
              </p>
            </div>
          </div>

          <p className="text-xs text-zinc-400 mb-3">
            wants to send {fileOffer.files.length === 1 ? '1 file' : `${fileOffer.files.length} files`} ({formatBytes(fileOffer.totalBytes)}) directly over encrypted WebRTC.
          </p>

          <div className="rounded-xl bg-[#09090B] border border-white/[0.08] divide-y divide-white/[0.06] max-h-[200px] overflow-y-auto mb-5">
            {fileOffer.files.map((file) => (
              <div key={file.transferId} className="px-3.5 py-2.5 flex items-center gap-3">
                <div
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${getCategoryAccentBg(
                    file.category
                  )}`}
                >
                  <FileTypeIcon category={file.category} className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-zinc-100 truncate">
                    {file.fileName}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-zinc-500">
                    {formatBytes(file.fileSize)}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mb-4">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Direct device-to-device · Zero cloud upload</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onDeclineFiles(fileOffer)}
              className="haptic-btn min-h-[46px] rounded-xl bg-[#18181F] hover:bg-rose-500/[0.15] border border-white/10 hover:border-rose-500/35 text-zinc-200 hover:text-rose-200 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <X className="w-4 h-4" />
              Decline
            </button>
            <button
              type="button"
              onClick={() => onAcceptFiles(fileOffer)}
              className="haptic-btn min-h-[46px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#04130D] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_24px_rgba(16,185,129,0.28)]"
            >
              <Check className="w-4 h-4" />
              Accept
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (textOffer) {
    const canOpenUrl = textOffer.kind === 'url' && isSafeHttpUrl(textOffer.content);
    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/74 backdrop-blur-md">
        <div
          className="animate-sheet-up sm:animate-modal-in w-full sm:max-w-[440px] rounded-t-[28px] sm:rounded-3xl bg-[#0E1114] border border-[#DAE8E2]/[0.12] p-5 sm:p-6 shadow-2xl shadow-black/90 pb-safe"
          role="dialog"
          aria-modal="true"
          aria-label="Incoming text beam"
        >
          <div className="w-10 h-1 rounded-full bg-white/18 mx-auto mb-4 sm:hidden" />

          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-cyan-500/[0.14] border border-cyan-500/30 flex items-center justify-center shrink-0">
                {textOffer.kind === 'wifi' ? (
                  <Wifi className="w-5 h-5 text-cyan-400" />
                ) : (
                  <Smartphone className="w-5 h-5 text-cyan-400" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-cyan-400">Received {textOffer.label}</p>
                <h2 className="text-base font-bold text-zinc-50 truncate">
                  From {textOffer.peerName}
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismissText}
              className="haptic-btn p-2 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-3.5 mb-4 max-h-[160px] overflow-y-auto">
            <p className="text-sm font-mono text-zinc-100 break-all whitespace-pre-wrap">
              {textOffer.content}
            </p>
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => {
                onCopyText(textOffer.content, textOffer.label);
                setCopied(true);
                window.setTimeout(() => {
                  setCopied(false);
                  onDismissText();
                }, 700);
              }}
              className="haptic-btn flex-1 min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#04130D] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            {canOpenUrl && (
              <a
                href={textOffer.content.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="haptic-btn min-h-[44px] px-4 rounded-xl bg-[#18181F] hover:bg-[#22222B] border border-white/10 text-zinc-100 text-sm font-semibold flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-4 h-4 text-cyan-400" />
                Open
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  return null;
}
