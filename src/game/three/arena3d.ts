import * as THREE from 'three';
import { COURT } from '../court';
import { CPU_PALETTE, PLAYER_PALETTE } from '../render';
import type { Palette } from '../render';
import type { GameRenderer, ViewMode } from '../renderers/GameRenderer';
import type { Ball } from '../ball';
import type { PlayerEntity } from '../player';
import type { ArmPose } from '../../ui/input';
import { clamp, isOverheadShot } from '../../types';
import type { ShotType, Vec3 } from '../../types';
import { Athlete, BW_M } from './athlete';
import { READY, SWINGS, mixPose } from './swings';
import type { KeyPose, V3 } from './swings';
import { Stadium, buildEnvironment } from './stadium';

// Renderer 3D del juego. Cumple el mismo contrato que el canvas 2D y solo
// LEE el estado: no decide nada de la partida.

const THIRD = { z: 25, h: 4.15 };
const EYE_H = 1.62;
const EYE_BACK = 1.15;
const TRAIL = 12;
const MAX_SPARKS = 160;

export type Quality = 'alta' | 'media' | 'baja';
const QUALITY: Record<Quality, { dpr: number; scale: number; shadow: number }> = {
  alta: { dpr: 2, scale: 1, shadow: 2048 },
  media: { dpr: 1.25, scale: 0.88, shadow: 1024 },
  baja: { dpr: 1, scale: 0.78, shadow: 0 },
};
const NEXT: Record<Quality, Quality | null> = { alta: 'media', media: 'baja', baja: null };

/** Lo que el renderer recuerda de cada jugador para animarlo entre frames. */
interface Rig {
  body: Athlete;
  pose: KeyPose;
  prep: number;
  side: 1 | -1;
  overhead: boolean;
  lastSwingT: number;
  contact: THREE.Vector3 | null;
  px: number;
  pz: number;
  vx: number;
  vz: number;
  blob: THREE.Mesh;
  ring: THREE.Mesh;
  ribbon: Ribbon;
}

/** Estela de la pala: una cinta de luz por donde pasa la cara. */
class Ribbon {
  readonly mesh: THREE.Mesh;
  private pts: THREE.Vector3[] = [];
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private static N = 14;
  constructor(private width = 0.1) {
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(Ribbon.N * 6), 3);
    this.col = new THREE.BufferAttribute(new Float32Array(Ribbon.N * 6), 3);
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.col);
    const idx: number[] = [];
    for (let i = 0; i < Ribbon.N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.mesh.frustumCulled = false;
  }
  update(tip: THREE.Vector3, active: boolean, color: THREE.Color): void {
    if (active) this.pts.unshift(tip.clone());
    else this.pts.pop();
    if (this.pts.length > Ribbon.N) this.pts.length = Ribbon.N;
    this.mesh.visible = this.pts.length > 2;
    if (!this.mesh.visible) return;
    for (let i = 0; i < Ribbon.N; i++) {
      const p = this.pts[Math.min(i, this.pts.length - 1)];
      const k = Math.max(1 - i / (this.pts.length - 1), 0);
      const w = this.width * k + 0.004;
      this.pos.setXYZ(i * 2, p.x, p.y + w, p.z);
      this.pos.setXYZ(i * 2 + 1, p.x, p.y - w, p.z);
      const c = k * k;
      this.col.setXYZ(i * 2, color.r * c, color.g * c, color.b * c);
      this.col.setXYZ(i * 2 + 1, color.r * c, color.g * c, color.b * c);
    }
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
  }
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _col = new THREE.Color();

export class Arena3D implements GameRenderer {
  view: ViewMode = 'third';
  cpuPalette: Palette = CPU_PALETTE;
  playerPalette: Palette = PLAYER_PALETTE;
  targetZones: Array<{ x0: number; x1: number; z0: number; z1: number }> = [];
  /** El aparato no puede con el 3D ni en calidad baja. */
  onTooSlow: (() => void) | null = null;

  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly stadium: Stadium;
  readonly cam = new THREE.PerspectiveCamera(50, 1, 0.08, 90);
  quality: Quality;
  private locked: boolean;
  private W = 1;
  private H = 1;
  private f = 500;
  private near: Rig;
  private far: Rig;
  private fpv: Athlete;
  private fpvRibbon = new Ribbon(0.028);
  private ball: THREE.Mesh;
  private ballBlob: THREE.Mesh;
  private trail: THREE.Sprite[] = [];
  private landing: THREE.Mesh;
  private flash: THREE.Sprite;
  private flashT = 0;
  private zones: THREE.Group[] = [];
  private sparks: { p: THREE.Points; pos: Float32Array; col: Float32Array; list: Array<{ life: number; max: number; v: THREE.Vector3; c: THREE.Color }> };
  private rings: Array<{ m: THREE.Mesh; life: number }> = [];
  private camX = 0;
  private pitch = 0;
  private bobT = 0;
  private shakeMag = 0;
  private lastT = 0;
  private slowFrames = 0;
  private seenFrames = 0;
  /** Objetos del juego (se ocultan en el entrenamiento). */
  readonly gameGroup = new THREE.Group();

  constructor(canvas: HTMLCanvasElement, quality?: Quality) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.12;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.locked = !!quality;
    this.quality = quality ?? 'alta';

    this.scene.background = new THREE.Color('#050b16');
    this.scene.fog = new THREE.Fog('#071224', 24, 58);
    this.scene.environment = buildEnvironment(this.gl);
    this.scene.environmentIntensity = 0.55;
    this.stadium = new Stadium(Math.min(this.gl.capabilities.getMaxAnisotropy(), 8));
    this.scene.add(this.stadium.group, this.gameGroup, this.cam);

    const soft = softDisc();
    this.near = this.makeRig(PLAYER_PALETTE, soft);
    this.far = this.makeRig(CPU_PALETTE, soft);
    this.far.body.group.rotation.y = Math.PI;
    this.fpv = new Athlete(PLAYER_PALETTE);
    this.fpv.setArmsOnly(true);
    this.gameGroup.add(this.fpv.group, this.fpvRibbon.mesh);

    // Bola: fieltro con costura
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), ballMaterial());
    this.ball.castShadow = true;
    this.ballBlob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false, color: '#000' }));
    this.ballBlob.rotation.x = -Math.PI / 2;
    this.gameGroup.add(this.ball, this.ballBlob);
    const glow = glowTexture();
    for (let i = 0; i < TRAIL; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#CCFF00', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.trail.push(s);
      this.gameGroup.add(s);
    }
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#fff6c8', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.flash.visible = false;
    this.landing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.3, 40),
      new THREE.MeshBasicMaterial({ color: '#CCFF00', transparent: true, depthWrite: false }),
    );
    this.landing.rotation.x = -Math.PI / 2;
    this.landing.position.y = 0.015;
    this.gameGroup.add(this.flash, this.landing);

    const pos = new Float32Array(MAX_SPARKS * 3).fill(-99);
    const col = new Float32Array(MAX_SPARKS * 3);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(pg, new THREE.PointsMaterial({ map: glow, size: 0.13, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    pts.frustumCulled = false;
    this.sparks = { p: pts, pos, col, list: [] };
    this.gameGroup.add(pts);
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.02;
      m.visible = false;
      this.rings.push({ m, life: 0 });
      this.gameGroup.add(m);
    }
    this.applyQuality();
    this.resize();
  }

  private makeRig(pal: Palette, soft: THREE.Texture): Rig {
    const body = new Athlete(pal);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.1), new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false, color: '#000', opacity: 0.5 }));
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.008;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.51, 48), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.012;
    const ribbon = new Ribbon();
    this.gameGroup.add(body.group, blob, ring, ribbon.mesh);
    return { body, pose: READY, prep: 0, side: 1, overhead: false, lastSwingT: 2, contact: null, px: 0, pz: 0, vx: 0, vz: 0, blob, ring, ribbon };
  }

  // ---------- Tamaño y calidad ----------

  resize(): void {
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    const q = QUALITY[this.quality];
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.dpr) * q.scale);
    this.gl.setSize(this.W, this.H, false);
    this.cam.aspect = this.W / this.H;
  }

  private applyQuality(): void {
    const q = QUALITY[this.quality];
    this.gl.shadowMap.enabled = q.shadow > 0;
    const sh = this.stadium.key.shadow;
    this.stadium.key.castShadow = q.shadow > 0;
    if (q.shadow) sh.mapSize.set(q.shadow, q.shadow);
    sh.map?.dispose();
    sh.map = null;
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true;
    });
  }

  /**
   * Vigila la fluidez: si el aparato va justo baja un escalón de calidad, y
   * si ni en baja llega a ~22 fps, avisa para volver a los gráficos ligeros.
   */
  watch(dtMs: number): void {
    if (this.locked || document.hidden) return;
    if (++this.seenFrames < 40 || dtMs > 400) return; // arranque (compila shaders) y pausas
    this.slowFrames = Math.max(this.slowFrames + (dtMs > (this.quality === 'baja' ? 45 : 26) ? 1 : -0.6), 0);
    if (this.slowFrames < 45) return;
    this.slowFrames = 0;
    this.seenFrames = 0;
    const next = NEXT[this.quality];
    if (!next) {
      this.onTooSlow?.();
      return;
    }
    this.quality = next;
    this.applyQuality();
    this.resize();
  }

  dispose(): void {
    this.gl.dispose();
    this.gl.forceContextLoss();
  }

  // ---------- Contrato ----------

  shake(mag: number): void {
    this.shakeMag = Math.max(this.shakeMag, mag);
  }

  exciteCrowd(amount: number): void {
    this.stadium.cheer(amount);
  }

  burst(pos: Vec3, color: string, count = 8, speed = 2.2): void {
    const [r, g, b] = color.split(',').map((n) => Number(n) / 255);
    const c = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
    for (let i = 0; i < count; i++) {
      if (this.sparks.list.length >= MAX_SPARKS) break;
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      this.sparks.list.push({ life: 0.3 + Math.random() * 0.25, max: 0.55, v: new THREE.Vector3(Math.cos(a) * v, Math.random() * v, Math.sin(a) * v * 0.7), c });
      const n = this.sparks.list.length - 1;
      this.sparks.pos.set([pos.x, Math.max(pos.y, 0.04), pos.z], n * 3);
    }
    if (pos.y < 0.28) {
      const ring = this.rings.reduce((p, q) => (q.life < p.life ? q : p));
      ring.life = 0.4;
      ring.m.position.set(pos.x, 0.02, pos.z);
      (ring.m.material as THREE.MeshBasicMaterial).color.copy(c);
    }
  }

  draw(ball: Ball, player: PlayerEntity, cpu: PlayerEntity, showBall: boolean): void {
    const now = performance.now();
    const raw = this.lastT ? now - this.lastT : 16;
    const dt = Math.min(raw / 1000, 0.05);
    this.lastT = now;
    this.watch(raw);
    if (this.W !== window.innerWidth || this.H !== window.innerHeight) this.resize();
    this.gameGroup.visible = true;
    const fp = this.view === 'first';

    this.updateRig(this.near, player, this.playerPalette, ball, dt, false);
    this.updateRig(this.far, cpu, this.cpuPalette, ball, dt, true);
    this.near.body.group.visible = this.near.blob.visible = this.near.ring.visible = !fp;
    if (fp) this.near.ribbon.mesh.visible = false;
    this.setCamera(ball, player, showBall, dt);
    this.fpv.group.visible = fp;
    if (fp) this.poseFirstPerson(player, dt);
    else this.fpvRibbon.mesh.visible = false;

    this.updateBall(ball, showBall, dt, now);
    this.updateEffects(dt);
    this.updateZones(now);
    this.stadium.update(dt);
    this.gl.render(this.scene, this.cam);
  }

  // ---------- Cámara ----------

  private setCamera(ball: Ball, player: PlayerEntity, showBall: boolean, dt: number): void {
    const { W, H, cam } = this;
    const portrait = H > W * 1.2;
    let horizon: number;
    if (this.view !== 'first') {
      this.f = portrait ? Math.min(H * 0.6, W * 1.3) : Math.min(H * 0.92, W * 0.68);
      horizon = portrait ? 0.34 : 0.27;
      this.camX += (player.x * (portrait ? 0.75 : 0.45) - this.camX) * Math.min(dt * 3.5, 1);
      cam.position.set(this.camX, THIRD.h, THIRD.z);
      this.pitch = 0;
    } else {
      this.f = portrait ? Math.min(H * 0.62, W * 1.0) : Math.min(H * 0.95, W * 0.6);
      horizon = portrait ? 0.44 : 0.46;
      this.camX += (player.x - this.camX) * Math.min(dt * 12, 1);
      this.bobT += dt * (4 + 9 * player.moveAmount);
      cam.position.set(this.camX, EYE_H + Math.sin(this.bobT) * 0.035 * player.moveAmount, player.z + EYE_BACK);
      // Globos: la mirada sube lo justo para no perder la bola
      let want = 0;
      if (showBall && ball.active && ball.pos.z < cam.position.z - 0.8) {
        const elev = Math.atan2(ball.pos.y - cam.position.y, cam.position.z - ball.pos.z);
        const top = Math.atan((H * (horizon - 0.24)) / this.f);
        want = clamp(elev - top, 0, 0.75);
      }
      this.pitch += (want - this.pitch) * Math.min(dt * 5, 1);
    }
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(H / 2 / this.f));
    cam.aspect = W / H;
    cam.rotation.set(this.pitch - Math.atan((H * (0.5 - horizon)) / this.f), 0, this.view === 'first' ? -player.lean * 0.12 : 0);
    if (this.shakeMag > 0.3) {
      const k = this.shakeMag * 0.0022;
      cam.rotation.x += (Math.random() - 0.5) * k;
      cam.rotation.y += (Math.random() - 0.5) * k;
      this.shakeMag *= Math.exp(-dt * 9);
    } else this.shakeMag = 0;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  // ---------- Jugadores ----------

  /** Pose objetivo de este instante: espera, preparación anticipada o golpe. */
  private targetPose(r: Rig, p: PlayerEntity, ball: Ball, dt: number, facing: boolean): KeyPose {
    const flip = facing ? -1 : 1;
    if (p.swingType !== null) {
      const t = Math.min(p.swingT, 1);
      if (t < r.lastSwingT) {
        // Golpe nuevo: el impacto es AHORA, así que la pala va a la bola real
        _v.set((ball.pos.x - p.x) * flip, ball.pos.y, (ball.pos.z - p.z) * flip);
        const near = Math.hypot(_v.x, _v.z) < 1.9;
        r.contact = near ? _v.clone() : null;
        this.flashAt(r, facing);
      }
      r.lastSwingT = t;
      r.prep = 1;
      const s = SWINGS[p.swingType];
      let hit = s.contact;
      if (r.contact) hit = aim(hit, r.contact, p.dominantHand === 'left');
      if (t < 0.22) return hit;
      return mixPose(hit, s.follow, 1 - (1 - (t - 0.22) / 0.78) ** 2);
    }
    r.lastSwingT = 2;
    // Anticipación: misma lectura visual que el renderer 2D
    let want = 0;
    if (ball.active && (facing ? ball.vel.z < -0.4 : ball.vel.z > 0.4)) {
      want = clamp(1.15 - Math.abs(ball.pos.z - p.z) / 9, 0, 1);
      if (r.prep < 0.2 && want > 0.05) {
        const left = p.dominantHand === 'left' ? -1 : 1;
        r.side = (ball.pos.x - p.x) * flip * left >= 0 ? 1 : -1;
        r.overhead = false;
      }
      // Bola alta: prepara por arriba
      if (Math.abs(ball.pos.z - p.z) < 6 && ball.pos.y > 2.6) r.overhead = true;
    }
    r.prep += (want - r.prep) * Math.min(dt * 6, 1);
    if (r.prep < 0.02) return READY;
    const atNet = Math.abs(p.z - COURT.netZ) < 4.2;
    const type: ShotType = r.overhead ? 'bandeja' : r.side === 1 ? (atNet ? 'volleyFh' : 'forehand') : atNet ? 'volleyBh' : 'backhand';
    return mixPose(READY, SWINGS[type].prep, r.prep);
  }

  private updateRig(r: Rig, p: PlayerEntity, pal: Palette, ball: Ball, dt: number, facing: boolean): void {
    const flip = facing ? -1 : 1;
    r.body.lefty = p.dominantHand === 'left';
    r.body.setPalette(pal);
    const target = this.targetPose(r, p, ball, dt, facing);
    r.pose = mixPose(r.pose, target, 1 - Math.exp(-dt * (p.swingType !== null ? 34 : 11)));

    // Velocidad en el sistema del jugador, para que los pies corran hacia
    // donde va de verdad (de lado, hacia delante o hacia atrás)
    if (dt > 0) {
      const k = Math.min(dt * 10, 1);
      const jump = Math.hypot(p.x - r.px, p.z - r.pz) > 1.5; // recolocación entre puntos
      r.vx += ((jump ? 0 : ((p.x - r.px) / dt) * flip) - r.vx) * k;
      r.vz += ((jump ? 0 : ((p.z - r.pz) / dt) * flip) - r.vz) * k;
    }
    r.px = p.x;
    r.pz = p.z;

    const live = p.livePose;
    const breath = Math.sin(performance.now() / 420 + (facing ? 2 : 0)) * 0.008;
    const pose: KeyPose = { ...r.pose, crouch: r.pose.crouch + breath + p.moveAmount * 0.05, lean: r.pose.lean + clamp(-r.vz * 0.03, -0.12, 0.16) };
    const look = ball.active ? _w.set((ball.pos.x - p.x) * flip, ball.pos.y, (ball.pos.z - p.z) * flip) : null;
    r.body.setPose(pose, {
      feet: runFeet(pose, p, r, r.body.lefty),
      tilt: (live?.tilt ?? 0) * 0.7 + p.lean * flip * 0.6,
      armR: live?.right ? liveArm(live.right) : null,
      armL: live?.left ? liveArm(live.left) : null,
      look,
    });
    r.body.group.position.set(p.x, 0, p.z);
    r.body.group.updateMatrixWorld(true);
    r.blob.position.set(p.x, 0.008, p.z);
    r.ring.position.set(p.x, 0.012, p.z);
    (r.ring.material as THREE.MeshBasicMaterial).color.set(pal.shirt);
    r.body.paddleCenter.setFromMatrixPosition(r.body.paddle.matrixWorld);
    _v.set(0, 0.29, 0).applyQuaternion(r.body.paddle.getWorldQuaternion(_qq));
    r.body.paddleCenter.add(_v);
    r.ribbon.update(r.body.paddleCenter, p.swingType !== null, _col.set(pal.shirt));
  }

  private flashAt(r: Rig, facing: boolean): void {
    if (this.view === 'first' && !facing) return; // en primera persona destella tu propia pala
    if (!r.contact) return;
    const flip = facing ? -1 : 1;
    this.flash.position.set(r.contact.x * flip, r.contact.y, r.contact.z * flip).add(r.body.group.position);
    this.flashT = 1;
  }

  /**
   * Tus brazos vistos desde tus ojos. Cuelgan de la cámara, un poco subidos y
   * adelantados: a escala exacta quedarían casi siempre fuera de cuadro.
   */
  private poseFirstPerson(p: PlayerEntity, dt: number): void {
    const a = this.fpv;
    a.lefty = p.dominantHand === 'left';
    a.setPalette(this.playerPalette);
    const s = a.lefty ? -1 : 1;
    let k = this.near.pose;
    const swinging = p.swingType !== null;
    if (!swinging && !p.livePose) {
      // En espera, la pala a un lado: que no tape la pista
      k = { ...k, hand: [k.hand[0] + 0.2 * (1 - this.near.prep), k.hand[1] + 0.02, k.hand[2]], yaw: k.yaw * 0.6 };
    }
    const lift = (arm: ArmPose | null | undefined): { el: THREE.Vector3; ha: THREE.Vector3 } | null => {
      if (!arm) return null;
      const l = liveArm(arm);
      // Brazo colgando: la mano se asoma por abajo en vez de desaparecer
      l.ha.y = l.ha.y < -0.2 ? -0.2 + (l.ha.y + 0.2) * 0.35 : l.ha.y;
      l.ha.z = Math.min(l.ha.z, -0.3);
      l.el.y = Math.min(l.el.y, l.ha.y * 0.5 - 0.06);
      l.el.z = Math.min(l.el.z, -0.1);
      return l;
    };
    a.setPose({ ...k, crouch: 0, lean: 0 }, { armR: lift(p.livePose?.right), armL: lift(p.livePose?.left), tilt: (p.livePose?.tilt ?? 0) * 0.5 });
    const overhead = swinging && isOverheadShot(p.swingType!);
    const portrait = this.H > this.W * 1.2;
    const up = swinging ? (overhead ? 0.02 : 0.2) : p.livePose ? 0.1 : 0.2;
    this.fpvUp += (up - this.fpvUp) * Math.min(dt * 14, 1);
    a.group.quaternion.copy(this.cam.quaternion);
    _v.set(portrait ? -0.09 * s : 0, -EYE_H + this.fpvUp, portrait ? -0.36 : -0.24);
    a.group.position.copy(this.cam.position).add(_v.applyQuaternion(this.cam.quaternion));
    a.group.updateMatrixWorld(true);
    a.paddleCenter.set(0, 0.29, 0).applyMatrix4(a.paddle.matrixWorld);
    this.fpvRibbon.update(a.paddleCenter, swinging && !p.livePose, _col.set(this.playerPalette.shirt));
    if (swinging && p.swingT < 0.1) {
      this.flash.position.copy(a.paddleCenter);
      this.flashT = Math.max(this.flashT, 0.55);
    }
  }
  private fpvUp = 0.2;

  // ---------- Bola y efectos ----------

  private updateBall(ball: Ball, show: boolean, dt: number, now: number): void {
    const fp = this.view === 'first';
    const visible = show && (!fp || ball.pos.z < this.cam.position.z - 0.3);
    const r = fp ? 0.062 : 0.095;
    this.ball.visible = this.ballBlob.visible = visible;
    if (visible) {
      this.ball.position.set(ball.pos.x, ball.pos.y, ball.pos.z);
      this.ball.scale.setScalar(r);
      this.ball.rotation.x += ball.vel.z * dt * 2.2;
      this.ball.rotation.z -= ball.vel.x * dt * 2.2;
      const h = clamp(ball.pos.y / 4, 0, 1);
      this.ballBlob.position.set(ball.pos.x, 0.01, ball.pos.z);
      this.ballBlob.scale.setScalar(0.34 + h * 0.4);
      (this.ballBlob.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - h * 0.75);
    }
    const n = ball.trail.length;
    const fast = clamp((Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z) - 6) / 14, 0, 1);
    this.trail.forEach((s, i) => {
      const p = ball.trail[n - 1 - i];
      s.visible = visible && ball.active && !!p && (!fp || p.z < this.cam.position.z - 0.6);
      if (!s.visible) return;
      const k = 1 - i / TRAIL;
      s.position.set(p.x, p.y, p.z);
      s.scale.setScalar(r * (1.2 + 2.6 * k));
      (s.material as THREE.SpriteMaterial).opacity = k * k * (0.12 + 0.4 * fast);
    });
    let land = false;
    if (show && ball.active && ball.vel.x ** 2 + ball.vel.z ** 2 >= 4 && ball.pos.y >= 0.35) {
      const l = ball.predictLanding();
      if (Math.abs(l.x) <= COURT.halfWidth && l.z >= 0 && l.z <= COURT.length) {
        land = true;
        this.landing.position.set(l.x, 0.015, l.z);
        (this.landing.material as THREE.MeshBasicMaterial).opacity = 0.42 + Math.sin(now / 130) * 0.16;
      }
    }
    this.landing.visible = land;
  }

  private updateEffects(dt: number): void {
    // Chispas (gravedad + rebote), compactando las que mueren
    const { list, pos, col, p } = this.sparks;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      s.life -= dt;
      if (s.life <= 0) continue;
      s.v.y -= 7 * dt;
      const x = pos[i * 3] + s.v.x * dt;
      let y = pos[i * 3 + 1] + s.v.y * dt;
      const z = pos[i * 3 + 2] + s.v.z * dt;
      if (y < 0.03) {
        y = 0.03;
        s.v.y *= -0.4;
      }
      const k = Math.min(s.life / s.max, 1);
      pos[w * 3] = x;
      pos[w * 3 + 1] = y;
      pos[w * 3 + 2] = z;
      col[w * 3] = s.c.r * k;
      col[w * 3 + 1] = s.c.g * k;
      col[w * 3 + 2] = s.c.b * k;
      list[w++] = s;
    }
    list.length = w;
    p.geometry.setDrawRange(0, w);
    p.geometry.attributes.position.needsUpdate = true;
    p.geometry.attributes.color.needsUpdate = true;
    for (const r of this.rings) {
      r.life = Math.max(r.life - dt, 0);
      r.m.visible = r.life > 0;
      const k = 1 - r.life / 0.4;
      r.m.scale.setScalar(0.1 + k * 0.5);
      (r.m.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.8;
    }
    this.flashT *= Math.exp(-dt * 14);
    this.flash.visible = this.flashT > 0.04;
    this.flash.scale.setScalar(this.view === 'first' ? 0.6 : 1.2);
    (this.flash.material as THREE.SpriteMaterial).opacity = this.flashT;
  }

  private updateZones(now: number): void {
    while (this.zones.length < this.targetZones.length) {
      const g = new THREE.Group();
      const fill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#CCFF00', transparent: true, depthWrite: false }));
      const line = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => new THREE.Vector3(x, y, 0))),
        new THREE.LineBasicMaterial({ color: '#CCFF00' }),
      );
      g.add(fill, line);
      g.rotation.x = -Math.PI / 2;
      this.zones.push(g);
      this.gameGroup.add(g);
    }
    this.zones.forEach((g, i) => {
      const z = this.targetZones[i];
      g.visible = !!z;
      if (!z) return;
      g.position.set((z.x0 + z.x1) / 2, 0.018, (z.z0 + z.z1) / 2);
      g.scale.set(z.x1 - z.x0, z.z1 - z.z0, 1);
      ((g.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.5 + Math.sin(now / 220) * 0.16;
    });
  }
}
const _qq = new THREE.Quaternion();

/** Desplaza la pose de impacto para que el centro de la pala toque la bola. */
function aim(k: KeyPose, ball: THREE.Vector3, lefty: boolean): KeyPose {
  const s = lefty ? -1 : 1;
  const l = Math.hypot(...k.paddle);
  const at = (i: 0 | 1 | 2, target: number): number => {
    const want = target - (k.paddle[i] / l) * 0.29;
    return k.hand[i] + clamp(want - k.hand[i], -0.45, 0.45) * 0.8;
  };
  const hand: V3 = [at(0, ball.x * s), Math.max(at(1, ball.y), 0.35), at(2, ball.z)];
  return { ...k, hand, crouch: k.crouch + clamp((0.8 - ball.y) * 0.3, 0, 0.18) };
}

/** Brazo real (en anchos de hombro, plano de la cámara) → metros en 3D. */
export function liveArm(a: ArmPose): { el: THREE.Vector3; ha: THREE.Vector3 } {
  // La cámara no mide profundidad fiable: se deduce de cuánto se acorta el
  // brazo en la imagen (si no llega a su largo real, apunta hacia delante).
  const depth = (dx: number, dy: number, len: number): number => -Math.sqrt(Math.max(len * len - dx * dx - dy * dy, 0)) * 0.75;
  const el = new THREE.Vector3(a.ex * BW_M, -a.ey * BW_M, 0);
  const eLen = el.length();
  if (eLen > 0.29) el.multiplyScalar(0.29 / eLen);
  el.z = depth(el.x, el.y, 0.29) * 0.4;
  const fx = (a.hx - a.ex) * BW_M;
  const fy = -(a.hy - a.ey) * BW_M;
  const f = new THREE.Vector3(fx, fy, 0);
  const fLen = f.length();
  if (fLen > 0.27) f.multiplyScalar(0.27 / fLen);
  f.z = depth(f.x, f.y, 0.27);
  return { el, ha: f.add(el) };
}

/** Pies en carrera: zancada en la dirección real del movimiento. */
function runFeet(k: KeyPose, p: PlayerEntity, r: Rig, lefty: boolean): { r: V3; l: V3 } {
  const f = k.feet;
  const base = lefty ? [-f[2], f[3], -f[0], f[1]] : [f[0], f[1], f[2], f[3]];
  const sp = Math.hypot(r.vx, r.vz) || 1;
  const m = p.moveAmount;
  const foot = (x: number, z: number, ph: number): V3 => {
    const swing = Math.sin(ph) * 0.3 * m;
    return [x * (1 - m * 0.25) + (r.vx / sp) * swing, Math.max(Math.cos(ph), 0) * 0.15 * m, z * (1 - m * 0.4) + (r.vz / sp) * swing];
  };
  return { r: foot(base[0], base[1], p.runPhase), l: foot(base[2], base[3], p.runPhase + Math.PI) };
}

export function ballMaterial(): THREE.MeshStandardMaterial {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#d3ee1e';
  c.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,190,0.28)' : 'rgba(110,140,0,0.22)';
    c.fillRect(Math.random() * 256, Math.random() * 128, 1.6, 1.6);
  }
  c.strokeStyle = '#f7fbe8';
  c.lineWidth = 5;
  c.beginPath();
  for (let x = 0; x <= 256; x += 4) c.lineTo(x, 64 + Math.sin((x / 256) * Math.PI * 4) * 32);
  c.stroke();
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.95, emissive: '#b6d400', emissiveIntensity: 0.32 });
}

function radial(stops: Array<[number, string]>): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [o, s] of stops) g.addColorStop(o, s);
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}
export const glowTexture = (): THREE.CanvasTexture => radial([[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']]);
const softDisc = (): THREE.CanvasTexture => radial([[0, 'rgba(255,255,255,0.9)'], [0.45, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']]);
