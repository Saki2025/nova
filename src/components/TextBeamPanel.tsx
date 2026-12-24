import { Check, Copy, Link2, Send, Type, Wifi } from 'lucide-react';
import { useState } from 'react';
import type { PeerDevice, TextBeamMessage } from '../types/transfer';

interface TextBeamPanelProps {
  targetPeers: PeerDevice[];
  recentBeams: TextBeamMessage[];
  onSend: (content: string, label: string, kind: 'text' | 'url' | 'wifi') => Promise<void>;
  onCopy: (text: string, label: string) => void;
}

export function TextBeamPanel({ targetPeers, recentBeams, onSend, onCopy }: TextBeamPanelProps) {
  const [kind, setKind] = useState<'text' | 'url' | 'wifi'>('text');
  const [input, setInput] = useState('');
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (targetPeers.length === 0 || sending) return;
    setSending(true);
    try {
      if (kind === 'wifi') {
        const ssid = wifiSsid.trim();
        if (!ssid) return;
        const content = `WIFI:T:WPA;S:${ssid};P:${wifiPass};;`;
        await onSend(content, `Wi-Fi · ${ssid}`, 'wifi');
        setWifiSsid('');
        setWifiPass('');
      } else {
        const trimmed = input.trim();
        if (!trimmed) return;
        const detectedKind = /^https?:\/\//i.test(trimmed) ? 'url' : kind;
        await onSend(trimmed, detectedKind === 'url' ? 'Shared Link' : 'Clipboard Snippet', detectedKind);
        setInput('');
      }
    } finally {
      setSending(false);
    }
  };

  const handleCopyItem = (beam: TextBeamMessage) => {
    onCopy(beam.content, beam.label);
    setCopiedId(beam.id);
    window.setTimeout(() => setCopiedId((curr) => (curr === beam.id ? null : curr)), 1800);
  };

  const emptyField = kind === 'wifi' ? !wifiSsid.trim() : !input.trim();
  const buttonLabel =
    targetPeers.length === 0
      ? 'Select a nearby device first'
      : sending
        ? 'Sending…'
        : targetPeers.length > 1
          ? `Beam to ${targetPeers.length} devices`
          : `Beam to ${targetPeers[0].name}`;

  return (
    <div className="flex flex-col h-full">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#06080A] border border-[#DAE8E2]/[0.08] mb-3">
        {(
          [
            { id: 'text', label: 'Text', icon: Type },
            { id: 'url', label: 'Link', icon: Link2 },
            { id: 'wifi', label: 'Wi-Fi', icon: Wifi },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = kind === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setKind(item.id)}
              className={`haptic-btn min-h-[38px] rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#192026] text-[#ECF3F0] border border-[#DAE8E2]/[0.12]'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      <form onSubmit={handleSubmit} className="space-y-2.5">
        {kind === 'wifi' ? (
          <>
            <input
              type="text"
              value={wifiSsid}
              onChange={(e) => setWifiSsid(e.target.value)}
              placeholder="Network name (SSID)"
              className="w-full h-11 px-3.5 rounded-2xl bg-[#06080A] border border-[#DAE8E2]/[0.10] text-sm text-[#ECF3F0] placeholder:text-zinc-500 focus:outline-none focus:border-[#38BDF8]/60"
            />
            <input
              type="text"
              value={wifiPass}
              onChange={(e) => setWifiPass(e.target.value)}
              placeholder="Wi-Fi password"
              className="w-full h-11 px-3.5 rounded-2xl bg-[#06080A] border border-[#DAE8E2]/[0.10] text-sm font-mono text-[#ECF3F0] placeholder:text-zinc-500 focus:outline-none focus:border-[#38BDF8]/60"
            />
          </>
        ) : (
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={2}
            placeholder={
              kind === 'url'
                ? 'Paste URL to send directly…'
                : 'Paste notes, codes, or clipboard text…'
            }
            className="w-full px-3.5 py-2.5 rounded-2xl bg-[#06080A] border border-[#DAE8E2]/[0.10] text-sm text-[#ECF3F0] placeholder:text-zinc-500 focus:outline-none focus:border-[#38BDF8]/60 resize-none"
          />
        )}

        <button
          type="submit"
          disabled={targetPeers.length === 0 || emptyField || sending}
          className="haptic-btn w-full min-h-[46px] rounded-2xl bg-[#38BDF8]/[0.15] hover:bg-[#38BDF8]/[0.22] disabled:opacity-40 disabled:cursor-not-allowed border border-[#38BDF8]/35 text-[#BAE6FD] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          {buttonLabel}
        </button>
      </form>

      {recentBeams.length > 0 && (
        <div className="mt-4 pt-3 border-t border-white/[0.07] space-y-2 max-h-[126px] overflow-y-auto pr-0.5">
          {recentBeams.slice(0, 3).map((beam) => (
            <div key={beam.id} className="flex items-start justify-between gap-2.5 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                  <span className={beam.direction === 'receive' ? 'text-cyan-400' : 'text-emerald-400'}>
                    {beam.direction === 'receive' ? 'Received' : 'Sent'}
                  </span>
                  <span className="text-zinc-600">·</span>
                  <span className="truncate">{beam.label}</span>
                </p>
                <p className="text-xs font-mono text-zinc-200 truncate mt-0.5">{beam.content}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopyItem(beam)}
                className="haptic-btn shrink-0 p-1.5 rounded-lg bg-[#18181F] hover:bg-[#22222B] border border-white/[0.08] text-zinc-300 cursor-pointer"
                aria-label={`Copy ${beam.label}`}
              >
                {copiedId === beam.id ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
