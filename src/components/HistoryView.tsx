import {
  ArrowDownLeft,
  ArrowUpRight,
  Copy,
  Download,
  Eye,
  FolderArchive,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { HistoryRecord } from '../types/transfer';
import { formatBytes, formatRelativeTime, formatSpeedMBps } from '../utils/format';
import { FileTypeIcon, getCategoryAccentBg } from './FileTypeIcon';

interface HistoryViewProps {
  history: HistoryRecord[];
  blobUrls: Record<string, string>;
  onClearHistory: () => void;
  onCopyText: (text: string, label: string) => void;
  onDownloadRecord: (record: HistoryRecord) => void;
  onDownloadAllZip: () => void;
  onPreviewRecord: (record: HistoryRecord) => void;
  onOpenRadar: () => void;
}

function canPreviewCategory(category: HistoryRecord['category']): boolean {
  return category === 'image' || category === 'video' || category === 'pdf' || category === 'audio';
}

export function HistoryView({
  history,
  blobUrls,
  onClearHistory,
  onCopyText,
  onDownloadRecord,
  onDownloadAllZip,
  onPreviewRecord,
  onOpenRadar,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');
  const [directionFilter, setDirectionFilter] = useState<'all' | 'send' | 'receive' | 'text'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((item) => {
      if (directionFilter === 'send' && item.direction !== 'send') return false;
      if (directionFilter === 'receive' && item.direction !== 'receive') return false;
      if (directionFilter === 'text' && item.category !== 'text') return false;
      if (!q) return true;
      return (
        item.fileName.toLowerCase().includes(q) ||
        item.peerName.toLowerCase().includes(q) ||
        (item.textContent?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [history, query, directionFilter]);

  const stats = useMemo(() => {
    const completed = history.filter((h) => h.status === 'completed');
    const totalBytes = completed.reduce((acc, h) => acc + h.fileSize, 0);
    const fileTransfers = completed.filter((h) => h.category !== 'text' && h.avgSpeedBytesPerSec > 0);
    const avgSpeed =
      fileTransfers.length > 0
        ? fileTransfers.reduce((acc, h) => acc + h.avgSpeedBytesPerSec, 0) / fileTransfers.length
        : 0;
    return {
      count: completed.length,
      totalBytes,
      avgSpeed,
    };
  }, [history]);

  return (
    <section className="w-full max-w-[1280px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-6 sm:pb-8">
      <div className="flex items-end justify-between gap-4 mb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#5DF2A4] mb-1">
            <span>Local Log</span>
            <span className="text-zinc-600">·</span>
            <span className="text-zinc-400">Saved offline on device</span>
          </div>
          <h1 className="font-display text-[clamp(1.5rem,2.6vw,2.15rem)] font-bold tracking-[-0.03em] text-[#ECF3F0] leading-tight">
            History
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {Object.keys(blobUrls).length >= 2 && (
            <button
              type="button"
              onClick={onDownloadAllZip}
              className="haptic-btn min-h-[40px] px-3.5 rounded-2xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-[#38BDF8] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              Save ZIP
            </button>
          )}
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="haptic-btn min-h-[40px] px-3.5 rounded-2xl bg-[#0E1114] hover:bg-rose-500/[0.12] border border-[#DAE8E2]/[0.10] hover:border-rose-500/30 text-zinc-300 hover:text-rose-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4 rounded-[24px] instrument-panel p-4 sm:p-5 mb-5">
        <div>
          <p className="text-[11px] sm:text-xs text-zinc-500">Completed</p>
          <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-[#ECF3F0] mt-1">
            {stats.count}
          </p>
        </div>
        <div className="border-l border-white/[0.07] pl-4">
          <p className="text-[11px] sm:text-xs text-zinc-500">Total Volume</p>
          <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-zinc-100 mt-1">
            {formatBytes(stats.totalBytes)}
          </p>
        </div>
        <div className="border-l border-white/[0.07] pl-4">
          <p className="text-[11px] sm:text-xs text-zinc-500">Average Speed</p>
          <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
            {formatSpeedMBps(stats.avgSpeed)} <span className="text-xs font-normal text-zinc-400">MB/s</span>
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-1 p-1 rounded-2xl bg-[#0E1114] border border-[#DAE8E2]/[0.09] overflow-x-auto">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'send', label: 'Sent' },
              { id: 'receive', label: 'Received' },
              { id: 'text', label: 'Beams' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDirectionFilter(tab.id)}
              className={`haptic-btn min-h-[38px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer ${
                directionFilter === tab.id
                  ? 'bg-[#192026] text-[#ECF3F0] border border-[#DAE8E2]/[0.12]'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-[270px]">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files or devices…"
            className="w-full h-11 pl-9 pr-3 rounded-2xl bg-[#0E1114] border border-[#DAE8E2]/[0.09] text-sm text-[#ECF3F0] placeholder:text-zinc-500 focus:outline-none focus:border-[#5DF2A4]/50"
          />
        </div>
      </div>

      <div className="rounded-[24px] instrument-panel overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-14 px-6 text-center flex flex-col items-center">
            <svg viewBox="0 0 112 76" className="w-24 h-16 mb-3" aria-hidden="true">
              <rect x="20" y="16" width="72" height="16" rx="5" fill="#13181C" stroke="rgba(218,232,226,0.12)" strokeWidth="1.2" />
              <rect x="26" y="38" width="60" height="14" rx="5" fill="#0E1114" stroke="rgba(93,242,164,0.22)" strokeWidth="1.2" strokeDasharray="3 3" />
              <rect x="34" y="57" width="44" height="10" rx="4" fill="#0E1114" stroke="rgba(218,232,226,0.08)" strokeWidth="1.2" />
              <circle cx="31" cy="24" r="3" fill="#5DF2A4" opacity="0.7" />
              <line x1="40" y1="24" x2="78" y2="24" stroke="rgba(218,232,226,0.22)" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <p className="font-display text-sm font-semibold text-[#ECF3F0]">
              {history.length === 0 ? 'No transfers saved yet' : 'No matching history entries'}
            </p>
            <p className="text-xs text-zinc-500 mt-1 max-w-sm mx-auto leading-relaxed">
              {history.length === 0
                ? 'Received files are saved offline inside your browser vault so you can preview or download them anytime.'
                : 'Try adjusting your search or filter selection.'}
            </p>
            {history.length === 0 && (
              <button
                type="button"
                onClick={onOpenRadar}
                className="haptic-btn mt-5 min-h-[42px] px-5 rounded-2xl bg-[#5DF2A4] hover:bg-[#7FF6B8] text-[#05140C] text-xs font-bold cursor-pointer"
              >
                Open Radar
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {filtered.map((record) => {
              const hasBlob = Boolean(blobUrls[record.id]);
              return (
                <div
                  key={record.id}
                  className="px-4 sm:px-5 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.02] transition-colors"
                >
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${getCategoryAccentBg(
                      record.category
                    )}`}
                  >
                    <FileTypeIcon category={record.category} className="w-4 h-4" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-zinc-100 truncate">
                        {record.fileName}
                      </p>
                      {record.verified && (
                        <ShieldCheck
                          className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                          aria-label="SHA-256 verified"
                        />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400 mt-0.5">
                      <span className="inline-flex items-center gap-1">
                        {record.direction === 'receive' ? (
                          <ArrowDownLeft className="w-3 h-3 text-cyan-400" />
                        ) : (
                          <ArrowUpRight className="w-3 h-3 text-emerald-400" />
                        )}
                        {record.direction === 'receive' ? 'From' : 'To'} {record.peerName}
                      </span>
                      <span className="text-zinc-600">·</span>
                      <span className="font-mono tabular-nums">
                        {record.category === 'text' ? 'Clipboard' : formatBytes(record.fileSize)}
                      </span>
                      {record.status === 'completed' && record.category !== 'text' && record.avgSpeedBytesPerSec > 0 && (
                        <>
                          <span className="text-zinc-600 hidden sm:inline">·</span>
                          <span className="font-mono tabular-nums text-emerald-400 hidden sm:inline">
                            {formatSpeedMBps(record.avgSpeedBytesPerSec)} MB/s
                          </span>
                        </>
                      )}
                      <span className="text-zinc-600">·</span>
                      <span className="text-zinc-500">
                        {formatRelativeTime(record.completedAt)}
                      </span>
                    </div>
                    {record.textContent && (
                      <p className="text-xs font-mono text-zinc-300 truncate mt-1 bg-[#09090B] px-2.5 py-1 rounded border border-white/[0.06]">
                        {record.textContent}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-xs font-medium hidden sm:inline ${
                        record.status === 'completed'
                          ? 'text-emerald-400'
                          : record.status === 'declined'
                            ? 'text-amber-400'
                            : 'text-zinc-500'
                      }`}
                    >
                      {record.status === 'completed'
                        ? 'Completed'
                        : record.status === 'declined'
                          ? 'Declined'
                          : record.status === 'failed'
                            ? 'Failed'
                            : 'Cancelled'}
                    </span>

                    {record.textContent ? (
                      <button
                        type="button"
                        onClick={() => onCopyText(record.textContent!, record.fileName)}
                        className="haptic-btn p-2 rounded-lg bg-[#18181F] hover:bg-[#22222B] border border-white/10 text-zinc-300 cursor-pointer"
                        aria-label={`Copy ${record.fileName}`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    ) : hasBlob ? (
                      <>
                        {canPreviewCategory(record.category) && (
                          <button
                            type="button"
                            onClick={() => onPreviewRecord(record)}
                            className="haptic-btn min-h-[34px] px-2.5 rounded-lg bg-[#18181F] hover:bg-cyan-500/[0.15] border border-white/10 hover:border-cyan-500/35 text-cyan-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                            title="Preview file"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span className="hidden md:inline">Preview</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDownloadRecord(record)}
                          className="haptic-btn min-h-[34px] px-3 rounded-lg bg-[#18181F] hover:bg-emerald-500/[0.15] border border-white/10 hover:border-emerald-500/35 text-zinc-200 hover:text-emerald-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                          title="Save file to device"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span className="hidden md:inline">Save</span>
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
