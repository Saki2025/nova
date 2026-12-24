import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_PEERS_PER_SCOPE = 40;
const SESSION_TOKEN_REGEX = /^[a-zA-Z0-9_-]{8,40}$/;

type VisibilityMode = 'nearby' | 'hidden';

const NEARBY_RADIUS_METERS = 2000;

interface GeoPoint {
  lat: number;
  lng: number;
  accuracy: number;
  updatedAt: number;
}

interface PeerMeta {
  id: string;
  name: string;
  model: string;
  osVersion: string;
  networkType: string;
  visibility: VisibilityMode;
  pairToken: string | null;
  networkKey: string;
  location: GeoPoint | null;
}

interface ClientRecord {
  ws: WebSocket;
  meta: PeerMeta;
  lastHeartbeat: number;
  msgCountWindow: number;
  windowStartedAt: number;
}

const clients = new Map<string, ClientRecord>();

function expandIpv6Prefix64(addr: string): string {
  const clean = addr.split('%')[0].toLowerCase();
  const halves = clean.split('::');
  if (halves.length > 2) return clean;
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return clean;
  const full = halves.length === 2 ? [...left, ...Array(missing).fill('0'), ...right] : left;
  if (full.length !== 8) return clean;
  return full
    .slice(0, 4)
    .map((h) => h.padStart(4, '0'))
    .join(':');
}

function normalizeIpForNetworkKey(rawIp: string): string {
  let ip = rawIp.trim().toLowerCase();
  if (ip === '::1' || ip === '::ffff:127.0.0.1' || ip === 'localhost') {
    return '127.0.0.1';
  }
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  // If global/LAN IPv6, group by /64 subnet so devices using privacy addresses on the same Wi-Fi discover each other
  if (ip.includes(':') && !ip.includes('.')) {
    return `v6:${expandIpv6Prefix64(ip)}`;
  }
  return ip;
}

// Derive a non-reversible local network key so real devices on the same Wi-Fi/NAT
// discover each other automatically without exposing raw IP addresses.
function deriveNetworkKey(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const rawIp =
    typeof fwd === 'string' && fwd.length > 0
      ? fwd.split(',')[0].trim()
      : req.socket.remoteAddress || 'local';
  const normalized = normalizeIpForNetworkKey(rawIp);
  return crypto.createHash('sha256').update(`droiddrop-net:${normalized}`).digest('hex').slice(0, 16);
}

function sanitizeText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeVisibility(value: unknown): VisibilityMode {
  return value === 'hidden' ? 'hidden' : 'nearby';
}

function sanitizePairToken(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return SESSION_TOKEN_REGEX.test(trimmed) ? trimmed : null;
}

function sanitizeLocation(value: unknown): GeoPoint | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  const accuracy = Number(raw.accuracy ?? 100);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  const safeAccuracy = Number.isFinite(accuracy) ? Math.max(0, Math.min(accuracy, 50_000)) : 500;
  return {
    lat,
    lng,
    accuracy: safeAccuracy,
    updatedAt: Date.now(),
  };
}

function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function roundApproxDistance(meters: number): number {
  if (meters < 15) return 10;
  if (meters < 100) return Math.round(meters / 10) * 10;
  if (meters < 500) return Math.round(meters / 25) * 25;
  return Math.round(meters / 50) * 50;
}

interface PeerMatch {
  scope: 'nearby' | 'link';
  matchedBy: 'wifi' | 'location' | 'link';
  distanceMeters?: number;
}

function publicPeerView(meta: PeerMeta, match: PeerMatch) {
  return {
    id: meta.id,
    name: meta.name,
    model: meta.model,
    osVersion: meta.osVersion,
    networkType: meta.networkType,
    scope: match.scope,
    matchedBy: match.matchedBy,
    ...(typeof match.distanceMeters === 'number' ? { distanceMeters: match.distanceMeters } : {}),
  };
}

function canSeePeer(viewer: PeerMeta, target: PeerMeta): PeerMatch | null {
  if (viewer.id === target.id) return null;
  // Shared QR / link token connects devices explicitly across any network, even when hidden
  if (viewer.pairToken && target.pairToken && viewer.pairToken === target.pairToken) {
    return { scope: 'link', matchedBy: 'link' };
  }
  if (target.visibility === 'hidden' || viewer.visibility === 'hidden') return null;

  // Same Wi-Fi / local network automatic discovery (AirDrop / Quick Share style)
  if (viewer.networkKey === target.networkKey) {
    const distanceMeters =
      viewer.location && target.location
        ? roundApproxDistance(haversineMeters(viewer.location, target.location))
        : undefined;
    return { scope: 'nearby', matchedBy: 'wifi', distanceMeters };
  }

  // GPS / Location-permission proximity matching across different networks (e.g. 5G + Wi-Fi)
  if (viewer.location && target.location) {
    const maxAgeMs = 15 * 60_000;
    const now = Date.now();
    const fresh =
      now - viewer.location.updatedAt <= maxAgeMs &&
      now - target.location.updatedAt <= maxAgeMs;
    if (fresh) {
      const dist = haversineMeters(viewer.location, target.location);
      const allowedRadius = Math.max(
        NEARBY_RADIUS_METERS,
        Math.min(5000, Math.max(viewer.location.accuracy, target.location.accuracy) * 1.25)
      );
      if (dist <= allowedRadius) {
        return {
          scope: 'nearby',
          matchedBy: 'location',
          distanceMeters: roundApproxDistance(dist),
        };
      }
    }
  }

  return null;
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastPresence() {
  for (const [viewerId, viewerRecord] of clients.entries()) {
    const visible: ReturnType<typeof publicPeerView>[] = [];
    for (const [, targetRecord] of clients.entries()) {
      const match = canSeePeer(viewerRecord.meta, targetRecord.meta);
      if (match) {
        visible.push(publicPeerView(targetRecord.meta, match));
      }
      if (visible.length >= MAX_PEERS_PER_SCOPE) break;
    }
    sendJson(viewerRecord.ws, {
      type: 'presence:sync',
      selfId: viewerId,
      peers: visible,
    });
  }
}

function isRateLimited(record: ClientRecord): boolean {
  const now = Date.now();
  if (now - record.windowStartedAt > 1000) {
    record.windowStartedAt = now;
    record.msgCountWindow = 0;
  }
  record.msgCountWindow += 1;
  return record.msgCountWindow > 40;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      activePeers: clients.size,
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: MAX_MESSAGE_BYTES,
  });

  wss.on('connection', (ws, req) => {
    const peerId = `peer-${crypto.randomBytes(6).toString('hex')}`;
    const networkKey = deriveNetworkKey(req);

    const record: ClientRecord = {
      ws,
      meta: {
        id: peerId,
        name: 'Android Device',
        model: 'Web Browser',
        osVersion: 'Android',
        networkType: 'WebRTC Direct',
        visibility: 'nearby',
        pairToken: null,
        networkKey,
        location: null,
      },
      lastHeartbeat: Date.now(),
      msgCountWindow: 0,
      windowStartedAt: Date.now(),
    };

    clients.set(peerId, record);

    sendJson(ws, {
      type: 'welcome',
      selfId: peerId,
    });

    broadcastPresence();

    ws.on('message', (raw) => {
      if (isRateLimited(record)) return;

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (!parsed || typeof parsed !== 'object') return;
      const msgType = parsed.type;
      record.lastHeartbeat = Date.now();

      if (msgType === 'heartbeat') {
        sendJson(ws, { type: 'heartbeat:ack' });
        return;
      }

      if (msgType === 'register') {
        record.meta.name = sanitizeText(parsed.name, 'Android Device', 28);
        record.meta.model = sanitizeText(parsed.model, 'Web Browser', 28);
        record.meta.osVersion = sanitizeText(parsed.osVersion, 'Android', 24);
        record.meta.networkType = sanitizeText(parsed.networkType, 'WebRTC Direct', 20);
        record.meta.visibility = sanitizeVisibility(parsed.visibility);
        record.meta.pairToken = sanitizePairToken(parsed.pairToken);
        if (parsed.location !== undefined) {
          record.meta.location = sanitizeLocation(parsed.location);
        }
        broadcastPresence();
        return;
      }

      if (msgType === 'location') {
        const nextLoc = sanitizeLocation(parsed);
        if (nextLoc) {
          record.meta.location = nextLoc;
          broadcastPresence();
        }
        return;
      }

      if (msgType === 'location:clear') {
        record.meta.location = null;
        broadcastPresence();
        return;
      }

      if (msgType === 'rtc:offer' || msgType === 'rtc:answer' || msgType === 'rtc:ice') {
        const targetId = typeof parsed.targetId === 'string' ? parsed.targetId : '';
        const target = clients.get(targetId);
        if (!target) {
          sendJson(ws, { type: 'signal:error', targetId, error: 'Peer is no longer available.' });
          return;
        }
        const scope = canSeePeer(record.meta, target.meta);
        const reverseScope = canSeePeer(target.meta, record.meta);
        if (!scope && !reverseScope) {
          sendJson(ws, { type: 'signal:error', targetId, error: 'Peer is currently hidden.' });
          return;
        }

        if (msgType === 'rtc:offer' && parsed.sdp && typeof parsed.sdp === 'object') {
          sendJson(target.ws, {
            type: 'rtc:offer',
            fromId: peerId,
            fromName: record.meta.name,
            sdp: parsed.sdp,
          });
        } else if (msgType === 'rtc:answer' && parsed.sdp && typeof parsed.sdp === 'object') {
          sendJson(target.ws, {
            type: 'rtc:answer',
            fromId: peerId,
            fromName: record.meta.name,
            sdp: parsed.sdp,
          });
        } else if (msgType === 'rtc:ice' && parsed.candidate && typeof parsed.candidate === 'object') {
          sendJson(target.ws, {
            type: 'rtc:ice',
            fromId: peerId,
            candidate: parsed.candidate,
          });
        }
      }
    });

    ws.on('close', () => {
      clients.delete(peerId);
      broadcastPresence();
    });

    ws.on('error', () => {
      clients.delete(peerId);
      broadcastPresence();
    });
  });

  const reapInterval = setInterval(() => {
    const cutoff = Date.now() - 45_000;
    let removed = false;
    for (const [id, rec] of clients.entries()) {
      if (rec.ws.readyState !== WebSocket.OPEN || rec.lastHeartbeat < cutoff) {
        try {
          rec.ws.terminate();
        } catch {
          // Ignore terminate errors
        }
        clients.delete(id);
        removed = true;
      }
    }
    if (removed) broadcastPresence();
  }, 15_000);

  server.on('close', () => clearInterval(reapInterval));

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`DroidDrop server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DroidDrop server:', err);
  process.exit(1);
});
