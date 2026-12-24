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

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

function createQrDetector(): BarcodeDetectorLike | null {
  try {
    const Ctor = (window as unknown as {
      BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
    }).BarcodeDetector;
    if (!Ctor) return null;
    return new Ctor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

interface PairingPanelProps {
  pairToken: string;
  pairPin: string;
  defaultMode?: 'show' | 'scan';
  defaultExpandManual?: boolean;
  connectedLinkCount?: number;
  rtcState: 'idle' | 'connecting' | 'connected' | 'failed';
  manualOfferCode: string;
  manualAnswerCode: string;
  manualPeerName: string | null;
  isGeneratingSignal: boolean;
  onRefreshLink: () => void;
  onRefreshPin: () => void;
  onPinEntered: (pin: string) => void;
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
    // Try regex extraction for bare/partial links like "example.com/?join=TOKEN"
  }
  const match = trimmed.match(/[?&]join=([a-zA-Z0-9_-]{8,40})/);
  if (match?.[1]) return match[1];
  return null;
}

function isOfflineSdpCode(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.startsWith('DD1:') && trimmed.length > 24;
}

export function PairingPanel({
  pairToken,
  pairPin,
  defaultMode = 'show',
  defaultExpandManual = false,
  connectedLinkCount = 0,
  rtcState,
  manualOfferCode,
  manualAnswerCode,
  manualPeerName,
  isGeneratingSignal,
  onRefreshLink,
  onRefreshPin,
  onPinEntered,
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
  const manualSectionRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanHandledRef = useRef(false);

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanHint, setScanHint] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [scanAttempt, setScanAttempt] = useState(0);
  const [linkCopied, setLinkCopied] = useState(false);
  const [pasteLinkInput, setPasteLinkInput] = useState('');
  const [pasteLinkError, setPasteLinkError] = useState<string | null>(null);
  const [showManualSDP, setShowManualSDP] = useState(defaultExpandManual);
  const [showRawCodes, setShowRawCodes] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [incomingOfferInput, setIncomingOfferInput] = useState('');
  const [incomingAnswerInput, setIncomingAnswerInput] = useState('');
  const [sdpError, setSdpError] = useState<string | null>(null);
  const [sdpNotice, setSdpNotice] = useState<string | null>(null);
  const [scanTarget, setScanTarget] = useState<'auto' | 'offer' | 'answer'>('auto');
  const [isDragging, setIsDragging] = useState(false);

  // Keep latest callbacks and state in refs so camera stream never restarts unnecessarily
  const scanStateRef = useRef({
    scanTarget,
    manualOfferCode,
    onTokenScanned,
    onAcceptOffer,
    onAcceptAnswer,
  });
  useEffect(() => {
    scanStateRef.current = {
      scanTarget,
      manualOfferCode,
      onTokenScanned,
      onAcceptOffer,
      onAcceptAnswer,
    };
  }, [scanTarget, manualOfferCode, onTokenScanned, onAcceptOffer, onAcceptAnswer]);

  const isPrivatePreview =
    typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-');

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?join=${encodeURIComponent(pairToken)}`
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

  // Draw crisp standard black-on-white QR code when in "show" mode
  useEffect(() => {
    if (mode !== 'show') return;
    const canvas = qrCanvasRef.current;
    if (!canvas) return;
    QRCode.toCanvas(canvas, shareUrl, {
      margin: 3,
      width: 240,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    }).catch(() => undefined);
  }, [shareUrl, mode]);

  const handleDecodedPayload = useCallback(
    (rawData: string): boolean => {
      const cleaned = rawData.trim();
      const {
        scanTarget: currentTarget,
        manualOfferCode: currentOffer,
        onTokenScanned: tokenCb,
        onAcceptOffer: acceptOfferCb,
        onAcceptAnswer: acceptAnswerCb,
      } = scanStateRef.current;

      if (isOfflineSdpCode(cleaned)) {
        if (scanHandledRef.current) return true;
        scanHandledRef.current = true;
        stopCamera();
        setShowManualSDP(true);
        setMode('show');
        setScanHint(null);
        setSdpError(null);
        const treatAsAnswer =
          currentTarget === 'answer' || (currentTarget === 'auto' && Boolean(currentOffer));

        if (treatAsAnswer) {
          setIncomingAnswerInput(cleaned);
          setSdpNotice('Answer code detected — connecting directly…');
          acceptAnswerCb(cleaned).catch((err) => {
            setSdpNotice(null);
            setSdpError(err instanceof Error ? err.message : 'Could not apply answer code.');
          });
        } else {
          setIncomingOfferInput(cleaned);
          setSdpNotice('Offer code detected — copy the Answer code below back to the sender.');
          acceptOfferCb(cleaned).catch((err) => {
            setSdpNotice(null);
            setSdpError(err instanceof Error ? err.message : 'Could not read offer code.');
          });
        }
        setScanTarget('auto');
        window.setTimeout(() => {
          manualSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
        return true;
      }

      const token = extractJoinToken(cleaned);
      if (token) {
        if (scanHandledRef.current) return true;
        scanHandledRef.current = true;
        stopCamera();
        setScanHint(null);
        setMode('show');
        setScanTarget('auto');
        tokenCb(token);
        return true;
      }

      return false;
    },
    [stopCamera]
  );

  // Built-in camera QR scanner loop (native BarcodeDetector + jsQR attemptBoth fallback)
  useEffect(() => {
    if (mode !== 'scan') {
      stopCamera();
      setCameraStatus('idle');
      setCameraError(null);
      setScanHint(null);
      return;
    }

    let cancelled = false;
    let lastHintAt = 0;
    let lastScanAt = 0;
    let scanBusy = false;
    scanHandledRef.current = false;
    const detector = createQrDetector();

    setCameraStatus('starting');
    setCameraError(null);
    setScanHint(null);

    const acquireStream = async (): Promise<MediaStream> => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch (firstErr) {
        const name = firstErr instanceof Error ? firstErr.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
          throw firstErr;
        }
        // Fallback for devices/webcams that reject exact/ideal environment constraints
        return navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }
    };

    const startScanner = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('error');
        setCameraError('Camera access is not available in this browser.');
        return;
      }

      try {
        const stream = await acquireStream();

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setCameraStatus('active');

        const scanFrame = (ts: number) => {
          if (cancelled || !videoRef.current || !scanCanvasRef.current) return;
          const v = videoRef.current;

          if (!scanBusy && ts - lastScanAt >= 90 && v.readyState >= v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            lastScanAt = ts;

            if (detector) {
              scanBusy = true;
              detector
                .detect(v)
                .then((codes) => {
                  if (cancelled) return;
                  for (const code of codes) {
                    if (code.rawValue) {
                      if (handleDecodedPayload(code.rawValue)) return;
                      if (Date.now() - lastHintAt > 2000) {
                        lastHintAt = Date.now();
                        setScanHint('That QR code is not a DroidDrop pairing code.');
                      }
                    }
                  }
                })
                .catch(() => undefined)
                .finally(() => {
                  scanBusy = false;
                });
            }

            // Always run jsQR as well (handles browsers without BarcodeDetector or subtle focus frames)
            const canvas = scanCanvasRef.current;
            const width = Math.min(960, v.videoWidth);
            const height = Math.round((v.videoHeight / v.videoWidth) * width);
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width;
              canvas.height = height;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, width, height);
              const fullImage = ctx.getImageData(0, 0, width, height);
              let decoded = jsQR(fullImage.data, fullImage.width, fullImage.height, {
                inversionAttempts: 'attemptBoth',
              });

              // Center-crop retry for smaller/distant QR codes held inside the reticle
              if (!decoded?.data) {
                const cropSize = Math.round(Math.min(width, height) * 0.68);
                const sx = Math.round((width - cropSize) / 2);
                const sy = Math.round((height - cropSize) / 2);
                const cropImage = ctx.getImageData(sx, sy, cropSize, cropSize);
                decoded = jsQR(cropImage.data, cropImage.width, cropImage.height, {
                  inversionAttempts: 'attemptBoth',
                });
              }

              if (decoded?.data) {
                if (handleDecodedPayload(decoded.data)) return;
                if (Date.now() - lastHintAt > 2000) {
                  lastHintAt = Date.now();
                  setScanHint('That QR code is not a DroidDrop pairing code.');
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
  }, [mode, scanAttempt, stopCamera, handleDecodedPayload]);

  const handleQrImageSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError(null);
    scanHandledRef.current = false;

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        const detector = createQrDetector();
        if (detector) {
          try {
            const codes = await detector.detect(img);
            for (const code of codes) {
              if (code.rawValue && handleDecodedPayload(code.rawValue)) {
                return;
              }
            }
          } catch {
            // Fall through to jsQR
          }
        }
        const canvas = scanCanvasRef.current || document.createElement('canvas');
        const maxDim = 1400;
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
        if (decoded?.data && handleDecodedPayload(decoded.data)) {
          return;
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
          <div className="w-[260px] h-[260px] rounded-2xl border border-white/25 p-2 bg-white shadow-[0_0_44px_rgba(93,242,164,0.18)] flex items-center justify-center">
            <canvas
              ref={qrCanvasRef}
              className="w-[240px] h-[240px] rounded-xl [image-rendering:pixelated]"
              aria-label="QR code to connect instantly with DroidDrop"
            />
          </div>

          <p className="text-xs text-zinc-400 mt-4 max-w-sm">
            Same Wi-Fi devices appear automatically on Radar. Scan this QR or share the link to connect across different networks.
          </p>
          {isPrivatePreview && (
            <p className="text-[11px] text-amber-300 bg-amber-400/[0.10] border border-amber-400/25 rounded-xl px-3 py-2 mt-3 max-w-sm leading-snug">
              You are on a private preview link. Publish DroidDrop first so another phone can scan this link or join by PIN.
            </p>
          )}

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

          <div className="w-full max-w-sm mt-5 pt-4 border-t border-white/[0.08]">
            <div className="flex gap-1.5">
              <input
                type="text"
                value={pasteLinkInput}
                onChange={(e) => {
                  setPasteLinkInput(e.target.value);
                  setPasteLinkError(null);
                }}
                placeholder="Paste share link or token from another phone…"
                className="flex-1 h-9 px-3 rounded-lg bg-[#06080A] border border-[#DAE8E2]/[0.12] text-xs text-zinc-200 placeholder:text-zinc-500"
              />
              <button
                type="button"
                disabled={!pasteLinkInput.trim()}
                onClick={() => {
                  scanHandledRef.current = false;
                  if (!handleDecodedPayload(pasteLinkInput)) {
                    setPasteLinkError('Could not find a valid DroidDrop link or pairing code.');
                  } else {
                    setPasteLinkInput('');
                    setPasteLinkError(null);
                  }
                }}
                className="haptic-btn h-9 px-3.5 rounded-lg bg-[#192026] hover:bg-[#222B33] disabled:opacity-40 border border-[#DAE8E2]/[0.12] text-[#5DF2A4] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Connect
              </button>
            </div>
            {pasteLinkError && <p className="text-[11px] text-rose-400 mt-1.5 text-left">{pasteLinkError}</p>}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#09090B] border border-white/[0.08] p-5 flex flex-col items-center text-center">
          <div className="relative w-full max-w-[380px] aspect-square rounded-2xl overflow-hidden bg-black border border-white/10 flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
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
            className="hidden"
            onChange={handleQrImageSelected}
          />

          <div className="flex flex-col items-center gap-2 mt-4">
            <p className="text-xs text-zinc-400">
              {scanTarget === 'offer'
                ? 'Point at the sender’s Offer QR code.'
                : scanTarget === 'answer'
                  ? 'Point at the receiver’s Answer QR code.'
                  : 'Align the DroidDrop QR code inside the frame to link automatically.'}
            </p>
            {scanHint && <p className="text-xs text-amber-300">{scanHint}</p>}
            <button
              type="button"
              onClick={() => qrImageInputRef.current?.click()}
              className="haptic-btn min-h-[36px] px-3.5 rounded-xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.10] text-zinc-200 text-xs font-medium cursor-pointer"
            >
              Or pick QR screenshot / photo
            </button>
            {photoError && <p className="text-xs text-rose-400">{photoError}</p>}
          </div>
        </div>
      )}

      {/* 6-Digit PIN Pairing (replaces complex offline QR codes) */}
      <div
        ref={manualSectionRef}
        className="mt-5 rounded-2xl bg-[#06080A] border border-[#DAE8E2]/[0.09] overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setShowManualSDP((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#5DF2A4] shrink-0" />
            <div>
              <p className="text-xs sm:text-sm font-semibold text-[#ECF3F0]">
                Pair with 6-digit PIN
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Quickly link two phones by typing a 6-digit PIN — no QR scanning needed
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
              {/* Show Your PIN */}
              <div className="rounded-2xl bg-[#0E1114] border border-[#DAE8E2]/[0.08] p-4 flex flex-col justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#5DF2A4]">Your Pairing PIN</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Share this 6-digit PIN with the other phone
                  </p>
                </div>
                <div className="rounded-xl bg-[#06080A] border border-[#5DF2A4]/30 py-3.5 text-center font-mono text-3xl sm:text-4xl font-bold tracking-[0.22em] text-[#ECF3F0] tabular-nums select-all">
                  {pairPin.slice(0, 3)} {pairPin.slice(3)}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onCopyText(pairPin, 'Pairing PIN')}
                    className="haptic-btn min-h-[38px] rounded-xl bg-[#5DF2A4] hover:bg-[#7FF6B8] text-[#05140C] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy PIN
                  </button>
                  <button
                    type="button"
                    onClick={onRefreshPin}
                    className="haptic-btn min-h-[38px] rounded-xl bg-[#151A1E] hover:bg-[#1D242A] border border-[#DAE8E2]/[0.12] text-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    New PIN
                  </button>
                </div>
              </div>

              {/* Enter Partner's PIN */}
              <div className="rounded-2xl bg-[#0E1114] border border-[#DAE8E2]/[0.08] p-4 flex flex-col justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#38BDF8]">Enter Partner’s PIN</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Type the 6-digit PIN shown on the other device
                  </p>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const digits = pinInput.replace(/\D/g, '');
                    if (digits.length !== 6) {
                      setPinError('Enter all 6 digits.');
                      return;
                    }
                    setPinError(null);
                    setPinInput('');
                    onPinEntered(digits);
                  }}
                  className="space-y-2.5"
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={7}
                    value={pinInput}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                      setPinInput(digits);
                      setPinError(null);
                    }}
                    placeholder="000000"
                    aria-label="Enter 6-digit pairing PIN"
                    className="w-full h-14 px-4 rounded-xl bg-[#06080A] border border-[#DAE8E2]/[0.14] focus:border-[#38BDF8] focus:outline-none text-center font-mono text-3xl font-bold tracking-[0.24em] text-[#ECF3F0] placeholder:text-zinc-700"
                  />
                  {pinError && <p className="text-[11px] text-rose-400 text-center">{pinError}</p>}
                  <button
                    type="submit"
                    disabled={pinInput.replace(/\D/g, '').length !== 6}
                    className="haptic-btn w-full min-h-[40px] rounded-xl bg-[#38BDF8] hover:bg-[#7DD3FC] disabled:opacity-40 text-[#03131E] text-xs font-bold cursor-pointer"
                  >
                    Connect with PIN
                  </button>
                </form>
              </div>
            </div>

            {/* Optional text-only fallback when there is zero server & zero internet */}
            <div className="pt-2 border-t border-[#DAE8E2]/[0.06]">
              <button
                type="button"
                onClick={() => setShowRawCodes((v) => !v)}
                className="text-[11px] font-medium text-zinc-400 hover:text-zinc-200 flex items-center gap-1.5 cursor-pointer"
              >
                {showRawCodes ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                No internet / no server? Use text offer & answer code
              </button>

              {showRawCodes && (
                <div className="mt-3 space-y-3">
                  {sdpNotice && (
                    <p className="text-xs text-[#5DF2A4] bg-[#5DF2A4]/[0.09] border border-[#5DF2A4]/25 rounded-xl px-3 py-2">
                      {isGeneratingSignal ? 'Generating answer code…' : sdpNotice}
                    </p>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl bg-[#0E1114] border border-[#DAE8E2]/[0.08] p-3.5 space-y-2.5">
                      <p className="text-[11px] font-semibold text-[#5DF2A4]">Sender — Create Offer Code</p>
                      <button
                        type="button"
                        disabled={isGeneratingSignal}
                        onClick={() => {
                          setSdpError(null);
                          setSdpNotice(null);
                          onGenerateOffer().catch((err) =>
                            setSdpError(err instanceof Error ? err.message : 'Offer generation failed.')
                          );
                        }}
                        className="haptic-btn w-full min-h-[36px] rounded-lg bg-[#5DF2A4] text-[#05140C] text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isGeneratingSignal ? 'Creating…' : manualOfferCode ? 'Regenerate Offer Code' : 'Create Offer Code'}
                      </button>
                      {manualOfferCode && (
                        <button
                          type="button"
                          onClick={() => onCopyText(manualOfferCode, 'Offer code')}
                          className="w-full min-h-[34px] rounded-lg bg-[#151A1E] border border-[#DAE8E2]/[0.12] text-[#5DF2A4] text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          Copy Offer Code
                        </button>
                      )}
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={incomingAnswerInput}
                          onChange={(e) => setIncomingAnswerInput(e.target.value)}
                          placeholder="Paste answer code…"
                          className="flex-1 h-9 px-2.5 rounded-lg bg-[#06080A] border border-[#DAE8E2]/[0.10] text-xs font-mono text-zinc-200 placeholder:font-sans placeholder:text-zinc-500"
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

                    <div className="rounded-xl bg-[#0E1114] border border-[#DAE8E2]/[0.08] p-3.5 space-y-2.5">
                      <p className="text-[11px] font-semibold text-[#38BDF8]">Receiver — Paste Offer Code</p>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={incomingOfferInput}
                          onChange={(e) => setIncomingOfferInput(e.target.value)}
                          placeholder="Paste offer code…"
                          className="flex-1 h-9 px-2.5 rounded-lg bg-[#06080A] border border-[#DAE8E2]/[0.10] text-xs font-mono text-zinc-200 placeholder:font-sans placeholder:text-zinc-500"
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
                      {manualAnswerCode && (
                        <button
                          type="button"
                          onClick={() => onCopyText(manualAnswerCode, 'Answer code')}
                          className="w-full min-h-[34px] rounded-lg bg-[#151A1E] border border-[#DAE8E2]/[0.12] text-[#38BDF8] text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          Copy Answer Code
                        </button>
                      )}
                    </div>
                  </div>
                  {sdpError && <p className="text-xs text-rose-400">{sdpError}</p>}
                </div>
              )}
            </div>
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
