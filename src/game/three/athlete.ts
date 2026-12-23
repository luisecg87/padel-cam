import * as THREE from 'three';
import type { Palette } from '../render';
import type { KeyPose, V3 } from './swings';
import { BONES, REST, bodyGeometry, headGeometry, kitMaterial } from './bodymesh';
import type { KitUniforms } from './bodymesh';

// Atleta 3D articulado. Todo sale de la posición de sus articulaciones: en el
// juego se resuelven con cinemática inversa y en el entrenamiento vienen
// directamente de la cámara del jugador. El cuerpo está en bodymesh.ts.

const UPPER_ARM = 0.29;
const FOREARM = 0.27;
const THIGH = 0.45;
const SHIN = 0.44;
const ANKLE_H = 0.08;
const HIP_W = 0.1;
const SHOULDER_W = 0.195;
const SPINE = 0.5;
const STAND = THIGH + SHIN + ANKLE_H - 0.02;
/** Metros que mide un ancho de hombros: convierte la pose de la cámara. */
export const BW_M = SHOULDER_W * 2;

export interface Joints {
  pelvis: THREE.Vector3;
  neck: THREE.Vector3;
  head: THREE.Vector3;
  shR: THREE.Vector3; elR: THREE.Vector3; haR: THREE.Vector3;
  shL: THREE.Vector3; elL: THREE.Vector3; haL: THREE.Vector3;
  hiR: THREE.Vector3; knR: THREE.Vector3; anR: THREE.Vector3;
  hiL: THREE.Vector3; knL: THREE.Vector3; anL: THREE.Vector3;
}

export function makeJoints(): Joints {
  const v = (): THREE.Vector3 => new THREE.Vector3();
  return {
    pelvis: v(), neck: v(), head: v(),
    shR: v(), elR: v(), haR: v(), shL: v(), elL: v(), haL: v(),
    hiR: v(), knR: v(), anR: v(), hiL: v(), knL: v(), anL: v(),
  };
}

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, -1);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Pala de pádel real: lágrima de 26 cm con agujeros, marco y puño. */
function buildPaddle(accent: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-0.028, 0.115);
  shape.bezierCurveTo(-0.07, 0.15, -0.13, 0.19, -0.13, 0.29);
  shape.bezierCurveTo(-0.13, 0.385, -0.07, 0.43, 0, 0.43);
  shape.bezierCurveTo(0.07, 0.43, 0.13, 0.385, 0.13, 0.29);
  shape.bezierCurveTo(0.13, 0.19, 0.07, 0.15, 0.028, 0.115);
  shape.closePath();
  for (let r = 0; r < 5; r++) {
    for (let c = -2; c <= 2; c++) {
      if ((r === 0 || r === 4) && Math.abs(c) === 2) continue;
      const hole = new THREE.Path();
      hole.absarc(c * 0.034, 0.225 + r * 0.034, 0.0068, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }
  }
  const head = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.005, bevelSegments: 3, curveSegments: 14 }),
    new THREE.MeshStandardMaterial({ color: '#12161d', roughness: 0.32, metalness: 0.35 }),
  );
  head.position.z = -0.015;
  // Gráfico de color en el corazón de la pala y arco en la punta
  const art = new THREE.Shape();
  art.moveTo(-0.05, 0.158);
  art.lineTo(0, 0.128);
  art.lineTo(0.05, 0.158);
  art.lineTo(0.098, 0.206);
  art.lineTo(0, 0.166);
  art.lineTo(-0.098, 0.206);
  art.closePath();
  const tip = new THREE.Shape();
  tip.absarc(0, 0.29, 0.118, Math.PI * 0.2, Math.PI * 0.8, false);
  tip.absarc(0, 0.29, 0.1, Math.PI * 0.8, Math.PI * 0.2, true);
  tip.closePath();
  const artGeo = new THREE.ShapeGeometry([art, tip], 16);
  for (const side of [1, -1]) {
    const a = new THREE.Mesh(artGeo, accent);
    a.position.z = side * 0.0215;
    if (side < 0) a.rotation.y = Math.PI;
    g.add(a);
  }
  // Marco de color: la silueta que se lee desde lejos
  const pts = shape.getPoints(24).map((p) => new THREE.Vector3(p.x, p.y, 0));
  const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 80, 0.0095, 8, true), accent);
  rim.scale.z = 2.1;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.17, 12), new THREE.MeshStandardMaterial({ color: '#e9edf2', roughness: 0.9 }));
  grip.position.y = 0.045;
  g.add(head, rim, grip);
  return g;
}

interface Mats {
  skin: THREE.MeshStandardMaterial;
  hair: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
}

export class Athlete {
  readonly group = new THREE.Group();
  readonly paddle: THREE.Group;
  /** Centro de la cara de la pala, en mundo (estela y destellos). */
  readonly paddleCenter = new THREE.Vector3();
  readonly j = makeJoints();
  /** Pala en la mano izquierda. */
  lefty = false;
  private mats: Mats;
  private kit: KitUniforms;
  private bodyMat: THREE.MeshStandardMaterial;
  private bones: Record<(typeof BONES)[number], THREE.Bone>;
  private head = new THREE.Group();
  private hands: Record<'R' | 'L', THREE.Group>;
  private feet: Record<'R' | 'L', THREE.Group>;
  private bodyParts: THREE.Object3D[] = [];
  private lastPalette: Palette | null = null;
  private paddleDir = new THREE.Vector3(0, 1, 0);

  constructor(pal: Palette) {
    const std = (color: string, roughness = 0.7): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness });
    this.mats = {
      skin: std(pal.skin, 0.5),
      hair: std(pal.hair, 0.8),
      white: std('#f2f5f9', 0.6),
      dark: std('#161c26', 0.7),
      accent: new THREE.MeshStandardMaterial({ color: pal.shirt, roughness: 0.35, emissive: pal.shirt, emissiveIntensity: 0.18 }),
    };
    const m = this.mats;
    const col = (c: string): { value: THREE.Color } => ({ value: new THREE.Color(c) });
    this.kit = { uShirt: col(pal.shirt), uTrim: col(pal.shirtDark), uShorts: col(pal.shorts), uSkin: col(pal.skin), uArms: { value: 0 } };
    this.bodyMat = kitMaterial(this.kit);
    const mesh = new THREE.SkinnedMesh(bodyGeometry(), this.bodyMat);
    const bones = BONES.map(() => {
      const b = new THREE.Bone();
      b.matrixAutoUpdate = false;
      this.group.add(b);
      return b;
    });
    this.bones = Object.fromEntries(BONES.map((n, i) => [n, bones[i]])) as typeof this.bones;
    // Las matrices de hueso van directamente de la pose de reposo a la actual
    mesh.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.buildHead();
    this.hands = { R: this.buildHand(1), L: this.buildHand(-1) };
    this.feet = { R: this.buildShoe(), L: this.buildShoe() };
    this.paddle = buildPaddle(m.accent);
    this.group.add(this.paddle);
    this.bodyParts.push(this.head, this.feet.R, this.feet.L);
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
  }

  private buildHead(): void {
    const m = this.mats;
    const geo = headGeometry();
    this.head.add(new THREE.Mesh(geo.face, m.skin), new THREE.Mesh(geo.hair, m.hair));
    const ball = (r: number, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): void => {
      const o = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat);
      o.position.set(x, y, z);
      o.scale.set(sx, sy, sz);
      this.head.add(o);
    };
    for (const s of [-1, 1]) {
      ball(0.0128, m.white, s * 0.0305, 0.0125, -0.0815, 1.1, 0.6, 0.8);
      ball(0.0064, m.dark, s * 0.0305, 0.0125, -0.0882, 1, 0.95, 0.75);
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.0034, 0.024, 3, 8), m.hair);
      brow.position.set(s * 0.032, 0.0345, -0.0945);
      brow.rotation.set(0, s * 0.35, Math.PI / 2 - s * 0.1);
      this.head.add(brow);
    }
    // Cinta deportiva
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.0095, 8, 40), m.white);
    band.rotation.x = Math.PI / 2 + 0.14;
    band.scale.set(0.98, 1.19, 1.5);
    band.position.set(0, 0.066, 0.01);
    this.head.add(band);
    this.group.add(this.head);
  }

  private buildHand(side: 1 | -1): THREE.Group {
    const g = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.043, 16, 12), this.mats.skin);
    palm.scale.set(0.8, 1.05, 0.95);
    const fingers = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.0155, 8, 16, Math.PI * 1.5), this.mats.skin);
    fingers.rotation.set(Math.PI / 2, 0, side * 0.6);
    fingers.scale.z = 2.3;
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.034, 0.055, 14), this.mats.white);
    wrist.position.y = -0.062;
    g.add(palm, fingers, wrist);
    this.group.add(g);
    return g;
  }

  private buildShoe(): THREE.Group {
    const g = new THREE.Group();
    const upper = new THREE.Mesh(new THREE.SphereGeometry(0.06, 18, 12), this.mats.white);
    upper.scale.set(0.82, 0.8, 2.1);
    upper.position.set(0, -0.022, -0.05);
    const ankle = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), this.mats.accent);
    ankle.scale.set(0.95, 0.8, 1.2);
    ankle.position.set(0, -0.004, 0.02);
    const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.047, 0.165, 4, 14), this.mats.dark);
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(1.08, 1, 0.42);
    sole.position.set(0, -0.06, -0.05);
    g.add(upper, ankle, sole);
    this.group.add(g);
    return g;
  }

  setPalette(p: Palette): void {
    if (p === this.lastPalette) return;
    this.lastPalette = p;
    const m = this.mats;
    this.kit.uShirt.value.set(p.shirt);
    this.kit.uTrim.value.set(p.shirtDark);
    this.kit.uShorts.value.set(p.shorts);
    this.kit.uSkin.value.set(p.skin);
    m.skin.color.set(p.skin);
    m.hair.color.set(p.hair);
    m.accent.color.set(p.shirt);
    m.accent.emissive.set(p.shirt);
  }

  /** Primera persona: solo antebrazos, manos y pala. */
  setArmsOnly(on: boolean): void {
    this.kit.uArms.value = on ? 1 : 0;
    this.bodyMat.transparent = on;
    for (const o of this.bodyParts) o.visible = !on;
  }

  /** Brillo del cuerpo según la postura (entrenamiento). */
  setGlow(color: string | null, k: number): void {
    this.bodyMat.emissive.set(color ?? '#000000');
    this.bodyMat.emissiveIntensity = color ? k : 0;
  }

  // ---------- Pose del juego: cinemática inversa ----------

  /**
   * Coloca el cuerpo en una pose clave. `armR`/`armL` sustituyen los brazos
   * por los reales del jugador (mano y codo relativos al hombro, en metros).
   */
  setPose(
    k: KeyPose,
    opts: {
      tilt?: number;
      feet?: { r: V3; l: V3 };
      armR?: { el: THREE.Vector3; ha: THREE.Vector3 } | null;
      armL?: { el: THREE.Vector3; ha: THREE.Vector3 } | null;
      look?: THREE.Vector3 | null;
    } = {},
  ): void {
    const j = this.j;
    const s = this.lefty ? -1 : 1;
    const yaw = k.yaw * s;
    const fr: V3 = opts.feet?.r ?? (s === 1 ? [k.feet[0], 0, k.feet[1]] : [-k.feet[2], 0, k.feet[3]]);
    const fl: V3 = opts.feet?.l ?? (s === 1 ? [k.feet[2], 0, k.feet[3]] : [-k.feet[0], 0, k.feet[1]]);
    j.anR.set(fr[0], fr[1] + ANKLE_H, fr[2]);
    j.anL.set(fl[0], fl[1] + ANKLE_H, fl[2]);
    j.pelvis.set((fr[0] + fl[0]) * 0.4, STAND - k.crouch, (fr[2] + fl[2]) * 0.4 + k.lean * 0.12);

    // La cadera acompaña a los hombros, pero menos: esa diferencia es el
    // "resorte" que se ve en un golpe de verdad.
    const hipYaw = yaw * 0.45;
    j.hiR.set(Math.cos(hipYaw) * HIP_W, -0.02, -Math.sin(hipYaw) * HIP_W).add(j.pelvis);
    j.hiL.set(-Math.cos(hipYaw) * HIP_W, -0.02, Math.sin(hipYaw) * HIP_W).add(j.pelvis);
    const tilt = opts.tilt ?? 0;
    j.neck.set(Math.sin(tilt) * 0.3, Math.cos(k.lean) * SPINE, -Math.sin(k.lean) * SPINE).add(j.pelvis);
    const drop = Math.sin(tilt) * SHOULDER_W;
    j.shR.set(Math.cos(yaw) * SHOULDER_W, -0.055 - drop, -Math.sin(yaw) * SHOULDER_W).add(j.neck);
    j.shL.set(-Math.cos(yaw) * SHOULDER_W, -0.055 + drop, Math.sin(yaw) * SHOULDER_W).add(j.neck);
    j.head.set(0, 0.2, -0.035 - k.lean * 0.08).add(j.neck);

    const main = _a.set(k.hand[0] * s, k.hand[1], k.hand[2]);
    const off = _b.set(k.off[0] * s, k.off[1], k.off[2]);
    if (s === 1) {
      j.haR.copy(main);
      j.haL.copy(off);
    } else {
      j.haL.copy(main);
      j.haR.copy(off);
    }
    const arm = (sh: THREE.Vector3, el: THREE.Vector3, ha: THREE.Vector3, side: number, live?: { el: THREE.Vector3; ha: THREE.Vector3 } | null): void => {
      if (live) {
        el.copy(sh).add(live.el);
        ha.copy(sh).add(live.ha);
        return;
      }
      solveIK(sh, ha, UPPER_ARM, FOREARM, _c.set(side * 0.55, -1, 0.35), el);
    };
    arm(j.shR, j.elR, j.haR, 1, opts.armR);
    arm(j.shL, j.elL, j.haL, -1, opts.armL);
    solveIK(j.hiR, j.anR, THIGH, SHIN, _c.set(0.28, 0, -1), j.knR);
    solveIK(j.hiL, j.anL, THIGH, SHIN, _c.set(-0.28, 0, -1), j.knL);

    this.paddleDir.set(k.paddle[0] * s, k.paddle[1], k.paddle[2]).normalize();
    const live = s === 1 ? opts.armR : opts.armL;
    if (live) livePaddle(live, this.paddleDir);
    const right = _a.set(Math.cos(hipYaw), 0, -Math.sin(hipYaw)).clone();
    this.apply(FWD, opts.look ?? null, right, 1);
  }

  /** Vuelca `this.j` en las mallas. `unit` escala los grosores (1 = adulto real). */
  apply(forward: THREE.Vector3, look: THREE.Vector3 | null, hipRight: THREE.Vector3, unit: number, paddleDir?: THREE.Vector3): void {
    const j = this.j;
    if (paddleDir) this.paddleDir.copy(paddleDir);
    for (const s of ['R', 'L'] as const) {
      const el = j[`el${s}`];
      const ha = j[`ha${s}`];
      const an = j[`an${s}`];
      // Mano: prolonga el antebrazo
      const hand = this.hands[s];
      hand.position.copy(ha);
      hand.scale.setScalar(unit);
      hand.quaternion.setFromUnitVectors(UP, _a.subVectors(ha, el).normalize());
      // Pie: apunta hacia donde mira el cuerpo, abierto unos grados
      const foot = this.feet[s];
      foot.position.copy(an);
      foot.scale.setScalar(unit);
      _a.copy(forward).setY(0).normalize().addScaledVector(hipRight, s === 'R' ? 0.22 : -0.22).normalize();
      faceTo(foot, _a);
    }
    this.poseBones();

    this.head.position.copy(j.head);
    this.head.scale.setScalar(unit);
    // La cabeza mira a la bola, sin pasar de lo que gira un cuello
    _b.copy(forward);
    if (look) {
      _c.subVectors(look, j.head).normalize();
      _b.lerp(_c, 0.7).normalize();
      if (_b.dot(forward) < 0.35) _b.copy(forward);
    }
    faceTo(this.head, _b);

    // Pala: prolonga la mano, con la cara hacia donde va el golpe
    const ha = this.lefty ? j.haL : j.haR;
    const n = _b.copy(forward).addScaledVector(this.paddleDir, -forward.dot(this.paddleDir));
    if (n.lengthSq() < 0.05) n.copy(UP).addScaledVector(this.paddleDir, -UP.dot(this.paddleDir));
    n.normalize();
    _c.crossVectors(this.paddleDir, n).normalize();
    _m.makeBasis(_c, this.paddleDir, n);
    this.paddle.quaternion.setFromRotationMatrix(_m);
    this.paddle.position.copy(ha);
    this.paddle.scale.setScalar(unit);
    this.paddleCenter.copy(ha).addScaledVector(this.paddleDir, 0.29 * unit);
    this.group.localToWorld(this.paddleCenter);
  }

  /** Lleva cada hueso de la postura de reposo a la de las articulaciones. */
  private poseBones(): void {
    const j = this.j;
    const up = _up.subVectors(j.neck, j.pelvis);
    const k = up.length() / 0.5;
    basis(_qHip, _v1.subVectors(j.hiR, j.hiL), up);
    basis(_qChest, _v1.subVectors(j.shR, j.shL), up);
    _v2.set(0, 1, 0);
    boneMatrix(this.bones.pelvis, REST.pelvis, j.pelvis, _qHip, _v2, k);
    boneMatrix(this.bones.chest, REST.neck, j.neck, _qChest, _v2, k);
    for (const [s, side] of [['R', 1], ['L', -1]] as const) {
      const limb = (parent: THREE.Quaternion, a: THREE.Vector3, b: THREE.Vector3, ja: THREE.Vector3, jb: THREE.Vector3, bone: THREE.Bone, out: THREE.Quaternion): void => {
        // Giro mínimo respecto al hueso anterior: no retuerce la piel
        const ra = _v3.copy(a);
        ra.x *= side;
        const rd = _v2.copy(b);
        rd.x *= side;
        rd.sub(ra);
        const rl = rd.length();
        rd.divideScalar(rl);
        const d = _v1.subVectors(jb, ja);
        const l = d.length() || 1e-4;
        d.divideScalar(l).applyQuaternion(_qi.copy(parent).invert());
        out.copy(parent).multiply(_qi.setFromUnitVectors(rd, d));
        boneMatrix(bone, ra, ja, out, rd, l / rl);
      };
      limb(_qChest, REST.sh, REST.el, j[`sh${s}`], j[`el${s}`], this.bones[`upperArm${s}`], _qa);
      limb(_qa, REST.el, REST.ha, j[`el${s}`], j[`ha${s}`], this.bones[`forearm${s}`], _qb);
      limb(_qHip, REST.hi, REST.kn, j[`hi${s}`], j[`kn${s}`], this.bones[`thigh${s}`], _qa);
      limb(_qa, REST.kn, REST.an, j[`kn${s}`], j[`an${s}`], this.bones[`shin${s}`], _qb);
    }
  }
}

const _up = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _qHip = new THREE.Quaternion();
const _qChest = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _mt = new THREE.Matrix4();

/** hueso = llevar a `to` · girar · estirar k veces a lo largo de u · quitar el reposo. */
function boneMatrix(b: THREE.Bone, rest: THREE.Vector3, to: THREE.Vector3, q: THREE.Quaternion, u: THREE.Vector3, k: number): void {
  const s = k - 1;
  b.matrix.makeRotationFromQuaternion(q);
  _mt.set(
    1 + s * u.x * u.x, s * u.x * u.y, s * u.x * u.z, 0,
    s * u.y * u.x, 1 + s * u.y * u.y, s * u.y * u.z, 0,
    s * u.z * u.x, s * u.z * u.y, 1 + s * u.z * u.z, 0,
    0, 0, 0, 1,
  );
  b.matrix.multiply(_mt);
  _mt.makeTranslation(-rest.x, -rest.y, -rest.z);
  b.matrix.multiply(_mt);
  _mt.makeTranslation(to.x, to.y, to.z);
  b.matrix.premultiply(_mt);
  b.matrixWorldNeedsUpdate = true;
}

function basis(q: THREE.Quaternion, right: THREE.Vector3, up: THREE.Vector3): void {
  _y.copy(up).normalize();
  _x.copy(right).addScaledVector(_y, -right.dot(_y)).normalize();
  _z.crossVectors(_x, _y);
  q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

/** La pala prolonga el antebrazo; con el brazo caído se sostiene arriba, nunca colgando. */
export function livePaddle(live: { el: THREE.Vector3; ha: THREE.Vector3 }, out: THREE.Vector3): void {
  out.subVectors(live.ha, live.el);
  if (out.lengthSq() < 1e-5) out.set(0, 1, 0);
  out.normalize();
  const down = Math.max(-out.y, 0);
  out.lerp(_c.set(out.x * 0.5, 0.95, -0.3), Math.min(down * 1.15, 1)).normalize();
}

/** IK de dos huesos: coloca el codo/rodilla y recorta el extremo a lo alcanzable. */
function solveIK(root: THREE.Vector3, end: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3): void {
  const dx = end.x - root.x;
  const dy = end.y - root.y;
  const dz = end.z - root.z;
  let d = Math.hypot(dx, dy, dz) || 1e-4;
  const nx = dx / d;
  const ny = dy / d;
  const nz = dz / d;
  const max = (l1 + l2) * 0.995;
  if (d > max) {
    d = max;
    end.set(root.x + nx * d, root.y + ny * d, root.z + nz * d);
  }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  const dot = pole.x * nx + pole.y * ny + pole.z * nz;
  let px = pole.x - nx * dot;
  let py = pole.y - ny * dot;
  let pz = pole.z - nz * dot;
  const pl = Math.hypot(px, py, pz) || 1;
  px /= pl;
  py /= pl;
  pz /= pl;
  out.set(root.x + nx * a + px * h, root.y + ny * a + py * h, root.z + nz * a + pz * h);
}

/** Orienta el -z local hacia `dir` manteniendo la vertical. */
function faceTo(m: THREE.Object3D, dir: THREE.Vector3): void {
  _z.copy(dir).negate().normalize();
  _x.crossVectors(UP, _z).normalize();
  _y.crossVectors(_z, _x);
  _m.makeBasis(_x, _y, _z);
  m.quaternion.setFromRotationMatrix(_m);
}

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
