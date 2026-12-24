import jsQR from 'jsqr';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Link2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useRef, useState } from 'react';

function SignalQRCanvas({ value, label, accent = '#5DF2A4' }: { value: string; label: string; accent?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !value) return;
    QRCode.toCanvas(canvas, value, {
      margin: 2,
      width: 220,
      color: {
        dark: accent,
        light: '#06080A',
      },
      errorCorrectionLevel: 'L',
    }).catch(() => undefined);
  }, [value, accent]);
  return (
    <div className="mx-auto w-[232px] h-[232px] rounded-2xl border border-[#DAE8E2]/[0.14] bg-[#06080A] p-1.5 flex items-center justify-center shadow-inner">
      <canvas ref={ref} className="w-[220px] h-[220px] rounded-xl" aria-label={label} />
    </div>
  );
}

interface PairingPanelProps {
  pairToken: string;
  defaultMode?: 'show' | 'scan';
  defaultExpandManual?: boolean;
  connectedLinkCount?: number;
  rtcState: 'idle' | 'connecting' | 'connected' | 'failed';
  manualOfferCode: string;
  manualAnswerCode: string;
  manualPeerName: string | null;
  isGeneratingSignal: boolean;
  onRefreshLink: () => void;
  onTokenScanned: (token: string) => void;
  onCopyText: (text: string, label: string) => void;
  onGenerateOffer: () => Promise<string>;
  onAcceptOffer: (code: string) => Promise<string>;
  onAcceptAnswer: (code: string) => Promise<void>;
  onFilesDropped: (files: File[]) => void;
  onTriggerFilePicker: () => void;
  asModal?: boolean;
  onClose?: () => void;
}

const TOKEN_REGEX = /^[a-zA-Z0-9_-]{8,40}$/;

function extractJoinToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (TOKEN_REGEX.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const token = parsed.searchParams.get('join')?.trim() ?? '';
    if (TOKEN_REGEX.test(token)) return token;
  } catch {
    // Ignore invalid URL strings
  }
  return null;
}

function isOfflineSdpCode(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.startsWith('DD1:') && trimmed.length > 24;
}

export function PairingPanel({
  pairToken,
  defaultMode = 'show',
  defaultExpandManual = false,
  connectedLinkCount = 0,
  rtcState,
  manualOfferCode,
  manualAnswerCode,
  manualPeerName,
  isGeneratingSignal,
  onRefreshLink,
  onTokenScanned,
  onCopyText,
  onGenerateOffer,
  onAcceptOffer,
  onAcceptAnswer,
  onFilesDropped,
  onTriggerFilePicker,
  asModal = false,
  onClose,
}: PairingPanelProps) {
  const [mode, setMode] = useState<'show' | 'scan'>(defaultMode);
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrImageInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [scanAttempt, setScanAttempt] = useState(0);
  const [linkCopied, setLinkCopied] = useState(false);
  const [showManualSDP, setShowManualSDP] = useState(defaultExpandManual);
  const [incomingOfferInput, setIncomingOfferInput] = useState('');
  const [incomingAnswerInput, setIncomingAnswerInput] = useState('');
  const [sdpError, setSdpError] = useState<string | null>(null);
  const [scanTarget, setScanTarget] = useState<'auto' | 'offer' | 'answer'>('auto');
  const [isDragging, setIsDragging] = useState(false);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?join=${pairToken}`
      : `https://droiddrop.app/?join=${pairToken}`;

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  // Draw QR code when in "show" mode
  useEffect(() => {
    if (mode !== 'show') return;
    const canvas = qrCanvasRef.current;
    if (!canvas) return;
    QRCode.toCanvas(canvas, shareUrl, {
      margin: 2,
      width: 212,
      color: {
        dark: '#5DF2A4',
        light: '#06080A',
      },
      errorCorrectionLevel: 'M',
    }).catch(() => undefined);
  }, [shareUrl, mode]);

  // Built-in camera QR scanner loop
  useEffect(() => {
    if (mode !== 'scan') {
      stopCamera();
      setCameraStatus('idle');
      setCameraError(null);
      return;
    }

    let cancelled = false;
    setCameraStatus('starting');
    setCameraError(null);

    const startScanner = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('error');
        setCameraError('Camera access is not available in this browser.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setCameraStatus('active');

        const scanFrame = () => {
          if (cancelled || !videoRef.current || !scanCanvasRef.current) return;
          const v = videoRef.current;
          if (v.readyState >= v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            const canvas = scanCanvasRef.current;
            const width = Math.min(640, v.videoWidth);
            const height = Math.round((v.videoHeight / v.videoWidth) * width);
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width;
              canvas.height = height;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, width, height);
              const imageData = ctx.getImageData(0, 0, width, height);
              const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (decoded?.data) {
                if (scanTarget === 'offer' || (scanTarget === 'auto' && isOfflineSdpCode(decoded.data) && !manualOfferCode)) {
                  const code = decoded.data.trim();
                  stopCamera();
                  setShowManualSDP(true);
                  setIncomingOfferInput(code);
                  setMode('show');
                  setScanTarget('auto');
                  onAcceptOffer(code).catch((err) =>
                    setSdpError(err instanceof Error ? err.message : 'Could not read offer QR.')
                  );
                  return;
                }
                if (scanTarget === 'answer' || (scanTarget === 'auto' && isOfflineSdpCode(decoded.data) && Boolean(manualOfferCode))) {
                  const code = decoded.data.trim();
                  stopCamera();
                  setShowManualSDP(true);
                  setIncomingAnswerInput(code);
                  setMode('show');
                  setScanTarget('auto');
                  onAcceptAnswer(code).catch((err) =>
                    setSdpError(err instanceof Error ? err.message : 'Could not apply answer QR.')
                  );
                  return;
                }
                const token = extractJoinToken(decoded.data);
                if (token) {
                  stopCamera();
                  setMode('show');
                  setScanTarget('auto');
                  onTokenScanned(token);
                  return;
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch (err) {
        if (cancelled) return;
        setCameraStatus('error');
        const name = err instanceof Error ? err.name : '';
        const msg =
          name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? 'Camera permission is blocked. Allow camera access for this site in your browser settings, or scan from a photo below.'
            : name === 'NotFoundError' || name === 'DevicesNotFoundError'
              ? 'No camera was detected on this device. You can scan a QR code from a photo instead.'
              : name === 'NotReadableError'
                ? 'Your camera is currently in use by another app. Close it and try again.'
                : name === 'SecurityError'
                  ? 'Camera access requires a secure connection (HTTPS). Allow permission or scan from a photo.'
                  : 'Could not start the camera. Try again or scan a QR code from a photo.';
        setCameraError(msg);
      }
    };

    startScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [mode, scanAttempt, scanTarget, manualOfferCode, stopCamera, onTokenScanned, onAcceptOffer, onAcceptAnswer]);

  const handleQrImageSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError(null);

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = scanCanvasRef.current || document.createElement('canvas');
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          setPhotoError('Could not read that image. Try another photo.');
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (decoded?.data) {
          if (isOfflineSdpCode(decoded.data)) {
            const code = decoded.data.trim();
            stopCamera();
            setShowManualSDP(true);
            setMode('show');
            if (scanTarget === 'answer' || (scanTarget === 'auto' && Boolean(manualOfferCode))) {
              setIncomingAnswerInput(code);
              onAcceptAnswer(code).catch((err) =>
                setSdpError(err instanceof Error ? err.message : 'Could not apply answer QR.')
              );
            } else {
              setIncomingOfferInput(code);
              onAcceptOffer(code).catch((err) =>
                setSdpError(err instanceof Error ? err.message : 'Could not read offer QR.')
              );
            }
            setScanTarget('auto');
            return;
          }
          const token = extractJoinToken(decoded.data);
          if (token) {
            stopCamera();
            setMode('show');
            onTokenScanned(token);
            return;
          }
        }
        setPhotoError('No valid DroidDrop QR code found in that image.');
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setPhotoError('Could not open that image file.');
    };
    img.src = objectUrl;
  };

  const handleCopyLink = () => {
    onCopyText(shareUrl, 'Share link');
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 1800);
  };

  const handleAcceptOffer = async () => {
    setSdpError(null);
    try {
      await onAcceptOffer(incomingOfferInput);
    } catch (err) {
      setSdpError(err instanceof Error ? err.message : 'Could not parse offer code.');
    }
  };

  const handleAcceptAnswer = async () => {
    setSdpError(null);
    try {
      await onAcceptAnswer(incomingAnswerInput);
    } catch (err) {
      setSdpError(err instanceof Error ? err.message : 'Could not apply answer code.');
    }
  };

  const content = (
    <div
      className={`${
        asModal
          ? 'animate-sheet-up sm:animate-modal-in relative w-full sm:max-w-[640px] max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-3xl bg-[#0E1114] border border-[#DAE8E2]/[0.12] p-5 sm:p-7 shadow-2xl shadow-black/90 pb-safe'
          : 'w-full max-w-[780px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-8'
      }`}
    >
      {asModal && <div className="w-10 h-1 rounded-full bg-white/18 mx-auto mb-4 sm:hidden" />}
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#5DF2A4] mb-1">
            <span>QR Share</span>
            <span className="text-zinc-600">·</span>
            <span className="text-zinc-400">
              {rtcState === 'connected'
                ? `Connected to ${manualPeerName ?? 'device'}`
                : connectedLinkCount > 0
                  ? `${connectedLinkCount} device${connectedLinkCount === 1 ? '' : 's'} linked`
                  : 'Works online & offline'}
            </span>
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-[-0.025em] text-[#ECF3F0]">
            {mode === 'show' ? 'Scan to connect instantly' : 'Scan another device’s QR'}
          </h2>
        </div>
        {asModal && onClose && (
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="haptic-btn p-2 rounded-xl bg-[#18181F] hover:bg-[#22222B] border border-white/10 text-zinc-300 cursor-pointer shrink-0"
            aria-label="Close QR dialog"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Mode Switcher: My QR | Scan QR */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#09090B] border border-white/[0.08] mb-5">
        <button
          type="button"
          onClick={() => setMode('show')}
          className={`haptic-btn min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${
            mode === 'show'
              ? 'bg-[#1A1A22] text-emerald-300 border border-emerald-500/30'
              : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
          }`}
        >
          <QrCode className="w-4 h-4" />
          My QR Code
        </button>
        <button
          type="button"
          onClick={() => setMode('scan')}
          className={`haptic-btn min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${
            mode === 'scan'
              ? 'bg-[#1A1A22] text-cyan-300 border border-cyan-500/30'
              : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
          }`}
        >
          <Camera className="w-4 h-4" />
          Scan QR
        </button>
      </div>

      {mode === 'show' ? (
        <div className="rounded-2xl bg-[#09090B] border border-white/[0.08] p-6 sm:p-8 flex flex-col items-center text-center">
          <div className="w-[232px] h-[232px] rounded-2xl border border-emerald-500/30 p-2.5 bg-[#09090B] shadow-[0_0_40px_rgba(16,185,129,0.16)] flex items-center justify-center">
            <canvas
              ref={qrCanvasRef}
              className="w-[212px] h-[212px] rounded-lg"
              aria-label="QR code to connect instantly with DroidDrop"
            />
          </div>

          <p className="text-xs text-zinc-400 mt-4 max-w-sm">
            Same Wi-Fi devices appear automatically on Radar. Scan this QR or share the link to connect across different networks.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
            <button
              type="button"
              onClick={handleCopyLink}
              className="haptic-btn min-h-[42px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#04130D] text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              {linkCopied ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
              {linkCopied ? 'Link Copied' : 'Copy Share Link'}
            </button>
            <button
              type="button"
              onClick={onRefreshLink}
              className="haptic-btn min-h-[42px] px-4 rounded-xl bg-[#18181F] hover:bg-[#22222B] border border-white/10 text-zinc-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh QR
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#09090B] border border-white/[0.08] p-5 flex flex-col items-center text-center">
          <div className="relative w-full max-w-[380px] aspect-square rounded-2xl overflow-hidden bg-black border border-white/10 flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraStatus === 'active' ? 'opacity-100' : 'opacity-0'}`}
            />
            <canvas ref={scanCanvasRef} className="hidden" />

            {/* Viewfinder reticle corners */}
            {cameraStatus === 'active' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative w-[64%] h-[64%]">
                  <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-emerald-400 rounded-tl-xl" />
                  <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-emerald-400 rounded-tr-xl" />
                  <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-emerald-400 rounded-bl-xl" />
                  <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-emerald-400 rounded-br-xl" />
                </div>
              </div>
            )}

            {cameraStatus === 'starting' && (
              <p className="absolute text-xs text-zinc-300">Starting camera…</p>
            )}

            {cameraStatus === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#06080A]">
                <Camera className="w-8 h-8 text-zinc-500 mb-3" />
                <p className="text-xs text-zinc-300 leading-relaxed max-w-[270px]">
                  {cameraError}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                  <button
                    type="button"
                    onClick={() => setScanAttempt((n) => n + 1)}
                    className="haptic-btn min-h-[40px] px-4 rounded-xl bg-[#5DF2A4] hover:bg-[#7FF6B8] text-[#05140C] text-xs font-bold cursor-pointer"
                  >
                    Allow / Try Again
                  </button>
                  <button
                    type="button"
                    onClick={() => qrImageInputRef.current?.click()}
                    className="haptic-btn min-h-[40px] px-4 rounded-xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-[#ECF3F0] text-xs font-semibold cursor-pointer"
                  >
                    Scan Photo
                  </button>
                </div>
              </div>
            )}
          </div>

          <input
            ref={qrImageInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleQrImageSelected}
          />

          <div className="flex flex-col items-center gap-2 mt-4">
            <p className="text-xs text-zinc-400">
              Align the DroidDrop QR code inside the frame to link automatically.
            </p>
            <button
              type="button"
              onClick={() => qrImageInputRef.current?.click()}
              className="haptic-btn min-h-[36px] px-3.5 rounded-xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.10] text-zinc-200 text-xs font-medium cursor-pointer"
            >
              Or scan QR from photo / camera snap
            </button>
            {photoError && <p className="text-xs text-rose-400">{photoError}</p>}
          </div>
        </div>
      )}

      {/* Offline Handshake with Scannable Offer / Answer QR Codes */}
      <div className="mt-5 rounded-2xl bg-[#06080A] border border-[#DAE8E2]/[0.09] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowManualSDP((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#38BDF8] shrink-0" />
            <div>
              <p className="text-xs sm:text-sm font-semibold text-[#ECF3F0]">
                Offline QR Handshake
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Pair two phones with zero internet using scannable Offer & Answer QR codes
              </p>
            </div>
          </div>
          {showManualSDP ? (
            <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
          )}
        </button>

        {showManualSDP && (
          <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-[#DAE8E2]/[0.08] space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Sender Column */}
              <div className="rounded-2xl bg-[#0E1114] border border-[#DAE8E2]/[0.08] p-4 space-y-3">
                <p className="text-xs font-semibold text-[#5DF2A4]">1. Sender — Show Offer QR</p>
                <button
                  type="button"
                  disabled={isGeneratingSignal}
                  onClick={() => {
                    setSdpError(null);
                    onGenerateOffer().catch((err) =>
                      setSdpError(err instanceof Error ? err.message : 'Offer generation failed.')
                    );
                  }}
                  className="haptic-btn w-full min-h-[40px] rounded-xl bg-[#5DF2A4] hover:bg-[#7FF6B8] text-[#05140C] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isGeneratingSignal ? 'Creating Offer QR…' : manualOfferCode ? 'Regenerate Offer QR' : 'Create Offer QR'}
                </button>
                {manualOfferCode && (
                  <div className="space-y-2.5">
                    <SignalQRCanvas value={manualOfferCode} label="Offline WebRTC offer QR code" accent="#5DF2A4" />
                    <button
                      type="button"
                      onClick={() => onCopyText(manualOfferCode, 'Offer code')}
                      className="w-full text-[11px] font-medium text-[#5DF2A4] hover:underline flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copy offer text fallback
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={!manualOfferCode}
                  onClick={() => {
                    setSdpError(null);
                    setScanTarget('answer');
                    setMode('scan');
                  }}
                  className="haptic-btn w-full min-h-[40px] rounded-xl bg-[#151A1E] hover:bg-[#1D242A] disabled:opacity-40 border border-[#DAE8E2]/[0.12] text-[#ECF3F0] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#38BDF8]" />
                  Scan Answer QR
                </button>

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={incomingAnswerInput}
                    onChange={(e) => setIncomingAnswerInput(e.target.value)}
                    placeholder="Or paste answer code…"
                    className="flex-1 h-9 px-3 rounded-lg bg-[#06080A] border border-[#DAE8E2]/[0.10] text-xs font-mono text-zinc-200 placeholder:font-sans placeholder:text-zinc-500"
                  />
                  <button
                    type="button"
                    disabled={!incomingAnswerInput.trim() || !manualOfferCode}
                    onClick={handleAcceptAnswer}
                    className="haptic-btn h-9 px-3 rounded-lg bg-[#192026] disabled:opacity-40 border border-[#DAE8E2]/[0.12] text-zinc-100 text-[11px] font-semibold cursor-pointer"
                  >
                    Link
                  </button>
                </div>
              </div>

              {/* Receiver Column */}
              <div className="rounded-2xl bg-[#0E1114] border border-[#DAE8E2]/[0.08] p-4 space-y-3">
                <p className="text-xs font-semibold text-[#38BDF8]">2. Receiver — Scan Offer QR</p>
                <button
                  type="button"
                  onClick={() => {
                    setSdpError(null);
                    setScanTarget('offer');
                    setMode('scan');
                  }}
                  className="haptic-btn w-full min-h-[40px] rounded-xl bg-[#38BDF8]/[0.16] hover:bg-[#38BDF8]/[0.24] border border-[#38BDF8]/40 text-[#BAE6FD] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Scan Sender’s Offer QR
                </button>

                {manualAnswerCode && (
                  <div className="space-y-2.5">
                    <SignalQRCanvas value={manualAnswerCode} label="Offline WebRTC answer QR code" accent="#38BDF8" />
                    <button
                      type="button"
                      onClick={() => onCopyText(manualAnswerCode, 'Answer code')}
                      className="w-full text-[11px] font-medium text-[#38BDF8] hover:underline flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copy answer text fallback
                    </button>
                  </div>
                )}

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={incomingOfferInput}
                    onChange={(e) => setIncomingOfferInput(e.target.value)}
                    placeholder="Or paste offer code…"
                    className="flex-1 h-9 px-3 rounded-lg bg-[#06080A] border border-[#DAE8E2]/[0.10] text-xs font-mono text-zinc-200 placeholder:font-sans placeholder:text-zinc-500"
                  />
                  <button
                    type="button"
                    disabled={!incomingOfferInput.trim() || isGeneratingSignal}
                    onClick={handleAcceptOffer}
                    className="haptic-btn h-9 px-3 rounded-lg bg-[#192026] disabled:opacity-40 border border-[#DAE8E2]/[0.12] text-zinc-100 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Answer
                  </button>
                </div>
              </div>
            </div>
            {sdpError && <p className="text-xs text-rose-400">{sdpError}</p>}
          </div>
        )}
      </div>

      {/* Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const files = Array.from(e.dataTransfer.files);
          if (files.length > 0) onFilesDropped(files);
        }}
        onClick={onTriggerFilePicker}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onTriggerFilePicker();
          }
        }}
        className={`mt-5 rounded-2xl border border-dashed px-6 py-6 text-center cursor-pointer transition-all duration-200 ${
          isDragging
            ? 'border-emerald-400 bg-emerald-500/[0.12] shadow-[0_0_30px_rgba(16,185,129,0.22)]'
            : 'border-emerald-500/35 bg-emerald-500/[0.03] hover:border-emerald-400/60 hover:bg-emerald-500/[0.06]'
        }`}
      >
        <Upload className="w-5 h-5 text-emerald-400 mx-auto mb-1.5" />
        <p className="text-sm font-semibold text-zinc-100">
          Drop photos, 4K videos, APKs, PDFs, or ZIP archives
        </p>
        <p className="text-xs text-zinc-400 mt-0.5">
          Or click to open the file picker
        </p>
      </div>
    </div>
  );

  if (asModal) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/74 backdrop-blur-md"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            stopCamera();
            onClose?.();
          }
        }}
      >
        {content}
      </div>
    );
  }

  return content;
}
