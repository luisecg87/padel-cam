import * as THREE from 'three';
import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import { LM } from '../../camera/pose';
import type { PoseFrame } from '../../camera/pose';
import type { ShotType } from '../../types';
import { clamp } from '../../types';
import type { Arena3D } from './arena3d';
import { ballMaterial, glowTexture } from './arena3d';
import { Athlete, BW_M, livePaddle } from './athlete';
import { READY, mixPose, swingPose } from './swings';
import type { KeyPose } from './swings';

// Entrenamiento en 3D: el jugador se ve como un atleta en su propia pista
// (sus articulaciones reales, no una animación) y al lado un entrenador hace
// el golpe pedido AL RITMO de la bola, para copiarlo. La evaluación sigue
// siendo la de siempre: esto solo dibuja.

const CAM_Z = 18.2;
const FOV = 42;
const COACH = { shirt: '#d7f24a', shirtDark: '#7d9310', shorts: '#141b26', skin: '#c68e5f', hair: '#241812' };
const GLOW = { good: ['#00F5D4', 0.08], warn: ['#F59E0B', 0.07], bad: ['#FF3B5C', 0.16] } as const;

export type TrainPhase = 'searching' | 'announce' | 'prep' | 'strike' | 'result' | 'done';

export interface TrainerState {
  frame: PoseFrame | null;
  /** Coordenada normalizada en espejo → píxeles: la misma que usan las guías 2D. */
  px(p: { x: number; y: number }): { x: number; y: number };
  /** Ancho en píxeles de la imagen de la cámara. */
  imageW: number;
  phase: TrainPhase;
  shot: ShotType;
  /** 1 → 0 mientras llega la bola (0 = momento del golpe). */
  ringT: number;
  posture: 'good' | 'warn' | 'bad' | null;
  lefty: boolean;
}

export class Trainer3D {
  private twin: Athlete;
  private coach = new Athlete(COACH);
  private group = new THREE.Group();
  private cam = new THREE.PerspectiveCamera(FOV, 1, 0.08, 90);
  private ball: THREE.Mesh;
  private halo: THREE.Sprite;
  private W = 1;
  private H = 1;
  private f = 1;
  private bwPx = 0;
  private D = 3;
  private camY = 1.2;
  private pts = new Map<number, { x: number; y: number; z: number }>();
  private lastFrameT = 0;
  private coachPose: KeyPose = READY;
  private coachX = 0.16;
  private phase: TrainPhase = 'searching';
  private phaseAt = 0;
  private lastT = 0;
  private fwd = new THREE.Vector3(0, 0, 1);
  /** Cabeza del entrenador en pantalla (para su rótulo); null si no se ve. */
  coachLabel: { x: number; y: number } | null = null;

  constructor(private arena: Arena3D) {
    this.twin = new Athlete(arena.playerPalette);
    // Reflejado en z: mira a la cámara con la pala en el MISMO lado de la
    // pantalla que el jugador, como un espejo. Copiarlo no obliga a pensar.
    this.coach.group.scale.z = -1;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), ballMaterial());
    this.ball.castShadow = true;
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#CCFF00', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.group.add(this.twin.group, this.coach.group, this.ball, this.halo);
    this.group.visible = false;
    arena.scene.add(this.group);
  }

  /** Bola que llega: posición y radio en píxeles; `s` = escala por lejanía (1 = ya aquí). */
  setBall(b: { x: number; y: number; r: number; s: number } | null): void {
    this.ball.visible = this.halo.visible = !!b;
    if (!b) return;
    const depth = (this.D * 0.86) / Math.max(b.s, 0.05);
    this.toWorld(b.x, b.y, depth, this.ball.position);
    const r = (b.r * depth) / this.f;
    this.ball.scale.setScalar(r);
    this.ball.rotation.x += 0.22;
    this.halo.position.copy(this.ball.position);
    this.halo.scale.setScalar(r * 5);
  }

  private toWorld(x: number, y: number, depth: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(((x - this.W / 2) / this.f) * depth, this.camY - ((y - this.H / 2) / this.f) * depth, CAM_Z - depth);
  }

  draw(st: TrainerState): void {
    const now = performance.now();
    const raw = this.lastT ? now - this.lastT : 16;
    const dt = Math.min(raw / 1000, 0.05);
    this.lastT = now;
    this.arena.watch(raw);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.f = this.H / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    if (st.phase !== this.phase) {
      this.phase = st.phase;
      this.phaseAt = now;
    }
    this.arena.gameGroup.visible = false;
    this.group.visible = true;

    this.updateTwin(st);
    this.updateCoach(st, now, dt);

    this.cam.aspect = this.W / this.H;
    this.cam.position.set(0, this.camY, CAM_Z);
    this.cam.updateProjectionMatrix();
    this.arena.stadium.update(dt);
    this.arena.resize();
    this.arena.gl.render(this.arena.scene, this.cam);
    this.group.visible = false;
  }

  // ---------- El jugador ----------

  private updateTwin(st: TrainerState): void {
    const t = this.twin;
    t.group.visible = !!st.frame;
    if (!st.frame) return;
    t.setPalette(this.arena.playerPalette);
    t.lefty = st.lefty;
    const g = st.posture ? GLOW[st.posture] : null;
    t.setGlow(g ? g[0] : null, g ? g[1] : 0);

    const lm = st.frame.lm;
    if (st.frame.t !== this.lastFrameT) {
      this.lastFrameT = st.frame.t;
      this.smooth(lm, st);
    }
    const P = (i: number): { x: number; y: number; z: number } => this.pts.get(i) ?? { x: this.W / 2, y: this.H / 2, z: 0 };
    const seen = (i: number): boolean => (lm[i]?.visibility ?? 0) > 0.35;

    // Escala: el ancho de hombros de frente mide BW_M. Al perfilarse encoge en
    // la imagen, así que se conserva el mayor reciente.
    const bw = Math.abs(P(LM.R_SHOULDER).x - P(LM.L_SHOULDER).x);
    this.bwPx = this.bwPx ? Math.max(bw, this.bwPx * 0.9985) : bw;
    const D = clamp((this.f * BW_M) / Math.max(this.bwPx, 24), 1.4, 9);
    this.D += (D - this.D) * 0.12;
    // Altura de la cámara: la que deja los pies justo en el suelo
    const feet = seen(LM.L_ANKLE) && seen(LM.R_ANKLE);
    const low = feet ? Math.max(P(LM.L_ANKLE).y, P(LM.R_ANKLE).y) : (P(LM.L_HIP).y + P(LM.R_HIP).y) / 2;
    const wantY = ((low - this.H / 2) / this.f) * this.D + (feet ? 0.08 : 0.94);
    this.camY += (clamp(wantY, 0.35, 2.4) - this.camY) * 0.12;

    const j = t.j;
    const at = (i: number, out: THREE.Vector3): THREE.Vector3 => {
      const p = P(i);
      return this.toWorld(p.x, p.y, this.D + clamp((p.z * this.D) / this.f, -0.55, 0.55), out);
    };
    at(LM.R_SHOULDER, j.shR);
    at(LM.L_SHOULDER, j.shL);
    at(LM.R_HIP, j.hiR);
    at(LM.L_HIP, j.hiL);
    // Los puntos de cadera de la cámara caen en el borde del cuerpo
    const mid = _a.addVectors(j.hiR, j.hiL).multiplyScalar(0.5);
    j.pelvis.copy(mid);
    j.hiR.lerp(mid, 0.25);
    j.hiL.lerp(mid, 0.25);
    j.neck.addVectors(j.shR, j.shL).multiplyScalar(0.5);
    j.neck.y += 0.05;
    const right = _b.subVectors(j.shR, j.shL).normalize();
    const up = _c.subVectors(j.neck, j.pelvis).normalize();
    // Vista en espejo: el frente sale de derecha × arriba
    this.fwd.crossVectors(right, up).normalize();
    if (this.fwd.z < 0.05) this.fwd.set(this.fwd.x, this.fwd.y, 0.05).normalize();

    for (const [s, side, el, wr, kn, an] of [
      ['R', 1, LM.R_ELBOW, LM.R_WRIST, LM.R_KNEE, LM.R_ANKLE],
      ['L', -1, LM.L_ELBOW, LM.L_WRIST, LM.L_KNEE, LM.L_ANKLE],
    ] as const) {
      const sh = j[`sh${s}`];
      const hi = j[`hi${s}`];
      if (seen(el)) at(el, j[`el${s}`]);
      else j[`el${s}`].copy(sh).add(_d.set(side * 0.08, -0.27, 0.03));
      if (seen(wr)) at(wr, j[`ha${s}`]);
      else j[`ha${s}`].copy(j[`el${s}`]).add(_d.set(0, -0.24, 0.08));
      if (seen(kn)) at(kn, j[`kn${s}`]);
      else j[`kn${s}`].copy(hi).add(_d.set(side * 0.04, -0.44, 0.07));
      if (seen(an)) at(an, j[`an${s}`]);
      else j[`an${s}`].copy(j[`kn${s}`]).add(_d.set(0, -0.43, -0.04));
    }
    const nose = P(LM.NOSE);
    this.toWorld(nose.x, nose.y, this.D + 0.05, j.head);
    // La nariz va por delante del centro de la cabeza
    if (!seen(LM.NOSE)) j.head.copy(j.neck).add(_d.set(0, 0.2, 0));
    // La cabeza no puede separarse del cuello, diga lo que diga la cámara
    _d.subVectors(j.head, j.neck);
    j.head.copy(j.neck).add(_d.setLength(clamp(_d.length(), 0.16, 0.235)));

    const main = t.lefty ? { el: j.elL, ha: j.haL } : { el: j.elR, ha: j.haR };
    livePaddle(main, _dir);
    t.apply(_front.copy(this.fwd).setY(0).lerp(_z, 0.4).normalize(), null, _x, 1, _dir);
  }

  /** Suaviza los puntos: firmes quietos y rápidos al golpear. */
  private smooth(lm: NormalizedLandmark[], st: TrainerState): void {
    for (const i of Object.values(LM)) {
      const p = lm[i];
      if (!p || (p.visibility ?? 0) < 0.3) continue;
      const q = st.px({ x: 1 - p.x, y: p.y });
      const z = p.z * st.imageW * 0.55; // la profundidad de MediaPipe exagera
      const o = this.pts.get(i);
      if (!o) {
        this.pts.set(i, { x: q.x, y: q.y, z });
        continue;
      }
      const d = Math.hypot(q.x - o.x, q.y - o.y) / Math.max(this.bwPx, 40);
      const k = clamp(0.35 + d * 1.6, 0.35, 0.95);
      o.x += (q.x - o.x) * k;
      o.y += (q.y - o.y) * k;
      o.z += (z - o.z) * 0.3;
    }
  }

  // ---------- El entrenador ----------

  private updateCoach(st: TrainerState, now: number, dt: number): void {
    const age = (now - this.phaseAt) / 1000;
    let target: KeyPose;
    let rate = 12;
    switch (st.phase) {
      case 'prep':
        target = swingPose(st.shot, -1);
        rate = 7;
        break;
      case 'strike':
        // Aguanta armado y suelta el golpe al final: impacta con la bola
        target = swingPose(st.shot, -clamp(st.ringT / 0.24, 0, 1));
        rate = 40;
        break;
      case 'result':
        target = swingPose(st.shot, age < 0.4 ? age / 0.4 : 1 + clamp((age - 0.7) / 0.5, 0, 1));
        rate = 26;
        break;
      default: {
        // Entre repeticiones enseña el golpe completo en bucle
        const c = (now / 1000) % 3;
        target = swingPose(st.shot, c < 0.9 ? -1 : c < 1.25 ? -1 + (c - 0.9) / 0.35 : c < 1.7 ? (c - 1.25) / 0.45 : 1 + (c - 1.7) / 0.6);
        rate = c < 0.9 ? 6 : 28;
      }
    }
    this.coachPose = mixPose(this.coachPose, target, 1 - Math.exp(-dt * rate));
    this.coach.lefty = st.lefty;
    this.coach.setPose({ ...this.coachPose, crouch: this.coachPose.crouch + Math.sin(now / 430) * 0.007 });

    const portrait = this.H > this.W * 1.2;
    const tall = this.H * (portrait ? 0.3 : 0.5); // altura del entrenador en pantalla
    const depth = Math.max((this.f * 1.85) / tall, this.D + 0.9);
    // Al lado contrario de donde llega la bola, para no taparse
    const backhand = st.shot === 'backhand' || st.shot === 'volleyBh';
    const right = backhand !== st.lefty;
    const side = portrait ? 0.17 : 0.16;
    this.coachX = right ? 1 - side : side; // cambia de lado de golpe: cruzar por detrás de ti distrae
    const sx = this.W * this.coachX;
    this.coach.group.position.set(((sx - this.W / 2) / this.f) * depth, 0, CAM_Z - depth);
    const headY = this.H / 2 + ((this.camY - 2.12) / depth) * this.f;
    this.coachLabel = { x: sx, y: headY };
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _front = new THREE.Vector3();
const _x = new THREE.Vector3(1, 0, 0);
const _z = new THREE.Vector3(0, 0, 1);
