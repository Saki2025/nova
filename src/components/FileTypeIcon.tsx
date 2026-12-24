import {
  FileArchive,
  FileAudio,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  MessageSquareText,
  Smartphone,
} from 'lucide-react';
import type { FileCategory } from '../types/transfer';

interface FileTypeIconProps {
  category: FileCategory;
  className?: string;
}

export function FileTypeIcon({ category, className = 'w-4 h-4' }: FileTypeIconProps) {
  switch (category) {
    case 'image':
      return <ImageIcon className={`${className} text-emerald-400`} />;
    case 'video':
      return <Film className={`${className} text-cyan-400`} />;
    case 'apk':
      return <Smartphone className={`${className} text-emerald-300`} />;
    case 'pdf':
      return <FileText className={`${className} text-rose-400`} />;
    case 'archive':
      return <FileArchive className={`${className} text-amber-400`} />;
    case 'audio':
      return <FileAudio className={`${className} text-teal-400`} />;
    case 'text':
      return <MessageSquareText className={`${className} text-cyan-300`} />;
    default:
      return <FileCode2 className={`${className} text-zinc-300`} />;
  }
}

export function getCategoryAccentBg(category: FileCategory): string {
  switch (category) {
    case 'image':
      return 'bg-emerald-500/[0.12] border-emerald-500/[0.20]';
    case 'video':
      return 'bg-cyan-500/[0.12] border-cyan-500/[0.20]';
    case 'apk':
      return 'bg-emerald-400/[0.12] border-emerald-400/25';
    case 'pdf':
      return 'bg-rose-500/[0.10] border-rose-500/[0.20]';
    case 'archive':
      return 'bg-amber-500/[0.10] border-amber-500/[0.20]';
    case 'audio':
      return 'bg-teal-500/[0.10] border-teal-500/[0.20]';
    case 'text':
      return 'bg-cyan-500/[0.10] border-cyan-500/[0.20]';
    default:
      return 'bg-zinc-500/[0.10] border-white/10';
  }
}
