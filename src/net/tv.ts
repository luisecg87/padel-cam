import type { DataConnection, Peer } from 'peerjs';
import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import { LM, PoseTracker } from '../camera/pose';
import type { PoseFrame } from '../camera/pose';
import { makeCode, makePeer } from './online';

// Modo TV: la tele ejecuta el juego y el móvil hace de cámara (y de mando).
//
// El móvil analiza el vídeo con MediaPipe y por la red viajan SOLO los 13
// puntos del cuerpo (~1 KB por frame): ni una imagen sale del móvil. Así la
// tele no necesita cámara ni potencia para el modelo de pose.

const TV_PREFIX = 'padelcam-tv1-';
/** Parámetro del QR de la tele: abre el móvil directamente como cámara. */
export const TV_PARAM = 'camara';

/** Sin frames durante este tiempo, el cuerpo se da por perdido. */
const STALE_MS = 600;
const RETRY_MS = 2000;

const POINTS: number[] = Object.values(LM);
const VALUES = POINTS.length * 4; // x, y, z, visibilidad

export type TvCommand = 'match' | 'practice' | 'training' | 'express' | 'again' | 'menu';
const COMMANDS: readonly TvCommand[] = ['match', 'practice', 'training', 'express', 'again', 'menu'];

interface PoseMsg {
  t: 'p';
  ts: number; // reloj del móvil
  a: number; // alto / ancho del vídeo (cambia si el móvil está en vertical)
  lm: number[] | null; // null = no se ve a nadie
}
interface CommandMsg {
  t: 'c';
  c: TvCommand;
}
/** La tele pide al móvil que diga algo: muchas teles no tienen voz. */
interface SayMsg {
  t: 's';
  text: string;
}

const r4 = (n: number): number => Math.round(n * 10000) / 10000;

function encode(lm: NormalizedLandmark[]): number[] {
  return POINTS.flatMap((i) => [r4(lm[i].x), r4(lm[i].y), r4(lm[i].z), r4(lm[i].visibility ?? 0)]);
}

function decode(raw: unknown): NormalizedLandmark[] | null {
  if (!Array.isArray(raw) || raw.length !== VALUES || !raw.every((n) => Number.isFinite(n))) return null;
  const lm: NormalizedLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
  POINTS.forEach((i, k) => {
    lm[i] = { x: raw[k * 4], y: raw[k * 4 + 1], z: raw[k * 4 + 2], visibility: raw[k * 4 + 3] };
  });
  return lm;
}

export function phoneUrl(code: string): string {
  const url = new URL(location.href);
  const keep = ['peer', 'fakepose'].filter((k) => url.searchParams.has(k)).map((k) => [k, url.searchParams.get(k)!]);
  url.search = '';
  url.hash = '';
  for (const [k, v] of keep) url.searchParams.set(k, v);
  url.searchParams.set(TV_PARAM, code);
  return url.toString();
}

/** Detector de pose alimentado por el móvil: el juego lo usa como una cámara local. */
export class RemotePoseTracker extends PoseTracker {
  private lastTs = -1;
  private offset = Infinity;
  private lastArrival = 0;
  private remoteAspect = 0;
  private watchdog = 0;

  override get aspect(): number {
    return this.remoteAspect;
  }

  override async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.watchdog = window.setInterval(() => {
      if (this.latest && performance.now() - this.lastArrival > STALE_MS) this.latest = null;
    }, 200);
  }

  override stop(): void {
    this.running = false;
    this.latest = null;
    clearInterval(this.watchdog);
  }

  /** Nueva conexión (o reconexión): el reloj del móvil vuelve a empezar. */
  resetClock(): void {
    this.lastTs = -1;
    this.offset = Infinity;
  }

  feed(m: PoseMsg): void {
    const ts = Number(m.ts);
    if (!Number.isFinite(ts) || ts <= this.lastTs) return; // desordenado: ya hay algo más nuevo
    const now = performance.now();
    this.lastTs = ts;
    this.lastArrival = now;
    const a = Number(m.a);
    if (a > 0.3 && a < 3) this.remoteAspect = a;
    // Del reloj del móvil al de la tele. El menor desfase visto es el del
    // paquete más rápido; mantener las distancias del móvil evita que el
    // jitter de la red falsee la velocidad de los golpes.
    this.offset = Math.min(this.offset, now - ts);
    const lm = decode(m.lm);
    this.latest = lm ? { t: ts + this.offset, lm } : null;
  }
}

/** Lado tele: reserva un código y espera al móvil (que puede reconectar). */
export class TvReceiver {
  readonly code = makeCode();
  readonly tracker: RemotePoseTracker;
  onPhone: ((connected: boolean) => void) | null = null;
  onCommand: ((c: TvCommand) => void) | null = null;
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private closed = false;

  constructor(video: HTMLVideoElement) {
    this.tracker = new RemotePoseTracker(video);
  }

  async open(onReady: () => void, onError: (e: string) => void): Promise<void> {
    try {
      this.peer = await makePeer(TV_PREFIX + this.code);
    } catch {
      onError('No se pudo cargar la conexión. Revisa internet.');
      return;
    }
    if (this.closed) {
      this.peer.destroy();
      return;
    }
    await this.tracker.start();
    this.peer.on('open', onReady);
    this.peer.on('error', () => {
      if (!this.connected) onError('No se pudo conectar. Vuelve atrás e inténtalo otra vez.');
    });
    // Solo afecta a la señalización: con el móvil ya enlazado se sigue jugando
    this.peer.on('disconnected', () => {
      if (!this.closed) setTimeout(() => !this.closed && this.peer?.disconnected && this.peer.reconnect(), RETRY_MS);
    });
    this.peer.on('connection', (conn) => {
      // El último móvil que escanea manda: si el anterior se quedó sin
      // batería o recargó la página, no hay que esperar a que caduque.
      const old = this.conn;
      this.conn = conn;
      old?.close();
      conn.on('open', () => {
        if (this.conn !== conn) return;
        this.tracker.resetClock();
        this.onPhone?.(true);
      });
      conn.on('data', (d) => {
        if (this.conn !== conn || !d || typeof d !== 'object') return;
        const m = d as PoseMsg | CommandMsg;
        if (m.t === 'p') this.tracker.feed(m);
        else if (m.t === 'c' && COMMANDS.includes(m.c)) this.onCommand?.(m.c);
      });
      const bye = (): void => {
        if (this.conn !== conn) return;
        this.conn = null;
        this.tracker.latest = null;
        if (!this.closed) this.onPhone?.(false);
      };
      conn.on('close', bye);
      conn.on('error', bye);
    });
  }

  get connected(): boolean {
    return !!this.conn?.open;
  }

  /** Dice el texto por el altavoz del móvil. false = no hay móvil conectado. */
  say(text: string): boolean {
    if (!this.connected) return false;
    void this.conn!.send({ t: 's', text } satisfies SayMsg);
    return true;
  }

  close(): void {
    this.closed = true;
    this.tracker.stop();
    this.peer?.destroy();
  }
}

/** Lado móvil: envía la pose y las órdenes, y reconecta solo si se corta. */
export class PhoneLink {
  onState: ((s: 'connecting' | 'connected') => void) | null = null;
  onSay: ((text: string) => void) | null = null;
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private retry = 0;

  constructor(private code: string) {}

  async connect(): Promise<void> {
    clearTimeout(this.retry);
    this.peer?.destroy();
    this.conn = null;
    this.onState?.('connecting');
    let peer: Peer;
    try {
      peer = await makePeer();
    } catch {
      this.again();
      return;
    }
    this.peer = peer;
    peer.on('open', () => {
      const conn = peer.connect(TV_PREFIX + this.code, { reliable: false });
      conn.on('open', () => {
        clearTimeout(this.retry);
        this.conn = conn;
        this.onState?.('connected');
      });
      conn.on('data', (d) => {
        const m = d as SayMsg | null;
        if (m?.t === 's') this.onSay?.(String(m.text).slice(0, 200));
      });
      conn.on('close', () => this.peer === peer && this.again());
      conn.on('error', () => this.peer === peer && this.again());
    });
    peer.on('error', () => {
      if (this.peer === peer && !this.conn?.open) this.again();
    });
  }

  private again(): void {
    this.conn = null;
    this.onState?.('connecting');
    clearTimeout(this.retry);
    this.retry = window.setTimeout(() => void this.connect(), RETRY_MS);
  }

  sendFrame(frame: PoseFrame | null, aspect: number): void {
    if (!this.conn?.open) return;
    void this.conn.send({
      t: 'p',
      ts: frame?.t ?? performance.now(),
      a: aspect,
      lm: frame ? encode(frame.lm) : null,
    } satisfies PoseMsg);
  }

  command(c: TvCommand): void {
    if (this.conn?.open) void this.conn.send({ t: 'c', c } satisfies CommandMsg);
  }
}
