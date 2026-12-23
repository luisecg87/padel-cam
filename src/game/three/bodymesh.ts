import * as THREE from 'three';

// Cuerpo humano de una sola pieza. Se modela una vez como suma suave de
// volúmenes (campo de distancias), se convierte en malla y se deforma con
// huesos: hombros, codos y rodillas se doblan sin costuras. La ropa se pinta
// por zonas del cuerpo en el shader, así que cambiar de equipación es gratis.

export const REST = {
  pelvis: new THREE.Vector3(0, 0.95, 0),
  neck: new THREE.Vector3(0, 1.45, 0),
  sh: new THREE.Vector3(0.195, 1.395, 0),
  el: new THREE.Vector3(0.4, 1.19, 0),
  ha: new THREE.Vector3(0.591, 0.999, 0),
  hi: new THREE.Vector3(0.1, 0.93, 0),
  kn: new THREE.Vector3(0.118, 0.482, -0.006),
  an: new THREE.Vector3(0.124, 0.06, 0.006),
};
/** Orden de los huesos en la malla. */
export const BONES = ['pelvis', 'chest', 'upperArmR', 'forearmR', 'upperArmL', 'forearmL', 'thighR', 'shinR', 'thighL', 'shinL'] as const;

type Sdf = (x: number, y: number, z: number) => number;

const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const ell = (x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): number => {
  const px = (x - cx) / rx;
  const py = (y - cy) / ry;
  const pz = (z - cz) / rz;
  const k0 = Math.hypot(px, py, pz);
  const k1 = Math.hypot(px / rx, py / ry, pz / rz);
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};
/** Cápsula de radio variable entre dos puntos. */
const cone = (x: number, y: number, z: number, a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number): number => {
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const bz = b.z - a.z;
  const px = x - a.x;
  const py = y - a.y;
  const pz = z - a.z;
  const t = Math.min(Math.max((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0), 1);
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
};

const mid = (a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.Vector3 => new THREE.Vector3().lerpVectors(a, b, t);
const SLEEVE_END = mid(REST.sh, REST.el, 0.6);
const SHORT_END = mid(REST.hi, REST.kn, 0.6).add(new THREE.Vector3(0.008, 0, 0));
const FORE_BELLY = mid(REST.el, REST.ha, 0.24);
const BICEPS = mid(REST.sh, REST.el, 0.55);
const TRAP_IN = new THREE.Vector3(0.03, 1.425, 0.012);
const TRAP_OUT = new THREE.Vector3(0.165, 1.388, 0.004);
const NECK_LO = new THREE.Vector3(0, 1.4, 0.012);
const NECK_HI = new THREE.Vector3(0, 1.58, -0.012);

const bodySdf: Sdf = (sx, y, z) => {
  const x = Math.abs(sx);
  // Tronco
  let d = ell(x, y, z, 0, 0.965, 0.004, 0.152, 0.125, 0.104);
  d = smin(d, ell(x, y, z, 0, 1.1, 0, 0.134, 0.17, 0.094), 0.07);
  d = smin(d, ell(x, y, z, 0, 1.285, 0.006, 0.17, 0.165, 0.112), 0.08);
  d = smin(d, ell(x, y, z, 0.076, 1.315, -0.066, 0.086, 0.06, 0.046), 0.04); // pecho
  d = smin(d, ell(x, y, z, 0.085, 1.32, 0.066, 0.085, 0.1, 0.045), 0.05); // espalda
  d = smin(d, cone(x, y, z, TRAP_IN, TRAP_OUT, 0.05, 0.05), 0.05);
  d = smin(d, ell(x, y, z, 0.07, 0.925, 0.056, 0.085, 0.09, 0.07), 0.045); // glúteo
  if (y > 0.915) d -= 0.009; // la camiseta cae por fuera del pantalón
  d = smin(d, cone(x, y, z, NECK_LO, NECK_HI, 0.06, 0.052), 0.03);
  // Brazo y manga
  let arm = cone(x, y, z, REST.sh, REST.el, 0.05, 0.038);
  arm = smin(arm, ell(x, y, z, BICEPS.x, BICEPS.y, -0.012, 0.05, 0.05, 0.042), 0.03);
  arm = smin(arm, cone(x, y, z, REST.el, REST.ha, 0.037, 0.0265), 0.025);
  arm = smin(arm, ell(x, y, z, FORE_BELLY.x, FORE_BELLY.y, 0, 0.048, 0.048, 0.041), 0.04);
  let sleeve = smin(ell(x, y, z, 0.202, 1.383, 0.002, 0.07, 0.068, 0.068), cone(x, y, z, REST.sh, SLEEVE_END, 0.061, 0.058), 0.03);
  // Corte recto de la manga: deja un borde, no un degradado
  const cut = (x - SLEEVE_END.x) * 0.7071 - (y - SLEEVE_END.y) * 0.7071;
  sleeve = Math.max(sleeve, cut);
  d = smin(d, sleeve, 0.045);
  d = smin(d, arm, 0.006);
  // Pierna y pantalón
  let leg = cone(x, y, z, REST.hi, REST.kn, 0.084, 0.052);
  leg = smin(leg, ell(x, y, z, 0.108, 0.7, -0.018, 0.076, 0.17, 0.07), 0.04);
  leg = smin(leg, cone(x, y, z, REST.kn, REST.an, 0.05, 0.034), 0.03);
  leg = smin(leg, ell(x, y, z, 0.122, 0.355, 0.024, 0.05, 0.115, 0.05), 0.04); // gemelo
  let short = cone(x, y, z, REST.hi, SHORT_END, 0.1, 0.1);
  short = Math.max(short, SHORT_END.y - y);
  d = smin(d, short, 0.03);
  return smin(d, leg, 0.006);
};

const headSdf: Sdf = (sx, y, z) => {
  const x = Math.abs(sx);
  let d = ell(x, y, z, 0, 0.03, 0.012, 0.079, 0.098, 0.099);
  d = smin(d, ell(x, y, z, 0, -0.045, -0.03, 0.058, 0.066, 0.064), 0.05); // mandíbula
  d = smin(d, ell(x, y, z, 0, -0.088, -0.062, 0.026, 0.02, 0.022), 0.035); // mentón
  d = smin(d, ell(x, y, z, 0.046, -0.012, -0.062, 0.026, 0.02, 0.022), 0.03); // pómulo
  d = smin(d, ell(x, y, z, 0.03, 0.034, -0.082, 0.026, 0.01, 0.014), 0.022); // arco de la ceja
  d = Math.max(d, -ell(x, y, z, 0.031, 0.013, -0.098, 0.019, 0.012, 0.014)); // cuenca
  d = smin(d, ell(x, y, z, 0, -0.008, -0.099, 0.0115, 0.026, 0.017), 0.016); // nariz
  d = smin(d, ell(x, y, z, 0, -0.026, -0.105, 0.0155, 0.01, 0.012), 0.012);
  d = smin(d, ell(x, y, z, 0, -0.054, -0.088, 0.024, 0.0065, 0.012), 0.01); // labios
  d = smin(d, ell(x, y, z, 0, -0.062, -0.086, 0.02, 0.0065, 0.011), 0.006);
  d = smin(d, ell(x, y, z, 0.081, -0.002, 0.014, 0.011, 0.027, 0.017), 0.01); // oreja
  return d;
};

const hairSdf: Sdf = (sx, y, z) => {
  const x = Math.abs(sx);
  let d = ell(x, y, z, 0, 0.04, 0.016, 0.089, 0.104, 0.107);
  // Tupé hacia delante y nuca recortada
  d = smin(d, ell(x, y, z, 0, 0.118, -0.045, 0.062, 0.028, 0.055), 0.04);
  d += Math.sin(x * 190 + z * 60) * 0.0009;
  const front = 0.062 - y + Math.max(-z - 0.02, 0) * 0.12; // línea del pelo
  const face = z < -0.02 ? front : Math.max(-0.045 - y, 0.0) - 0.02 + Math.max(-z, 0) * 0.4;
  const side = z >= -0.02 && z < 0.02 ? 0.02 - y : z >= 0.02 ? -0.055 - y : front;
  return Math.max(d, z < -0.02 ? front : Math.min(side, face + 0.2));
};

/** Malla de un campo de distancias (surface nets): lisa y sin tablas. */
function polygonize(sdf: Sdf, min: [number, number, number], max: [number, number, number], h: number): THREE.BufferGeometry {
  const nx = Math.ceil((max[0] - min[0]) / h) + 1;
  const ny = Math.ceil((max[1] - min[1]) / h) + 1;
  const nz = Math.ceil((max[2] - min[2]) / h) + 1;
  const at = (i: number, j: number, k: number): number => i + nx * (j + ny * k);
  const val = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) val[at(i, j, k)] = sdf(min[0] + i * h, min[1] + j * h, min[2] + k * h);
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const idx: number[] = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const v: number[] = [];
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const q = val[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
          v.push(q);
          if (q < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let x = 0;
        let y = 0;
        let z = 0;
        let n = 0;
        for (const [a, b] of E) {
          if (v[a] < 0 === v[b] < 0) continue;
          const t = v[a] / (v[a] - v[b]);
          x += (a & 1) + ((b & 1) - (a & 1)) * t;
          y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
          n++;
        }
        id[at(i, j, k)] = pos.length / 3;
        pos.push(min[0] + (i + x / n) * h, min[1] + (j + y / n) * h, min[2] + (k + z / n) * h);
      }
    }
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const s = val[at(i, j, k)] < 0;
        if (s !== val[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
        if (s !== val[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
        if (s !== val[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
      }
    }
  }
  // Normales del propio campo: mucho más limpias que promediar caras
  const nor = new Float32Array(pos.length);
  const e = h * 0.6;
  for (let i = 0; i < pos.length; i += 3) {
    const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
    const gx = sdf(x + e, y, z) - sdf(x - e, y, z);
    const gy = sdf(x, y + e, z) - sdf(x, y - e, z);
    const gz = sdf(x, y, z + e) - sdf(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    nor[i] = gx / l;
    nor[i + 1] = gy / l;
    nor[i + 2] = gz / l;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

let body: THREE.BufferGeometry | null = null;
/** Malla del cuerpo con sus pesos de huesos (se construye una sola vez). */
export function bodyGeometry(): THREE.BufferGeometry {
  if (body) return body;
  const g = polygonize(bodySdf, [-0.66, 0.02, -0.2], [0.66, 1.6, 0.2], 0.0145);
  const p = g.attributes.position;
  const si = new Uint16Array(p.count * 4);
  const sw = new Float32Array(p.count * 4);
  const seg = (x: number, y: number, z: number, a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number): number => cone(x, y, z, a, b, ra, rb);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const ax = Math.abs(x);
    const right = x >= 0;
    const torso = Math.min(ell(ax, y, z, 0, 1.28, 0, 0.165, 0.19, 0.11), ell(ax, y, z, 0, 1.02, 0, 0.14, 0.15, 0.1), y > 1.4 && ax < 0.12 ? 0 : 1);
    const ds = [
      torso,
      seg(ax, y, z, REST.sh, REST.el, 0.056, 0.04) + Math.max(0.215 - ax, 0) * 0.9,
      seg(ax, y, z, REST.el, REST.ha, 0.04, 0.028),
      seg(ax, y, z, REST.hi, REST.kn, 0.092, 0.054) + Math.max(y - 0.9, 0) * 1.5,
      seg(ax, y, z, REST.kn, REST.an, 0.052, 0.036),
    ];
    const lo = Math.min(...ds);
    const w = ds.map((d) => Math.exp(-(d - lo) / 0.017));
    const up = smoothstep(1.0, 1.27, y);
    const full: Array<[number, number]> = [
      [0, w[0] * (1 - up)],
      [1, w[0] * up],
      [right ? 2 : 4, w[1]],
      [right ? 3 : 5, w[2]],
      [right ? 6 : 8, w[3]],
      [right ? 7 : 9, w[4]],
    ];
    full.sort((a, b) => b[1] - a[1]);
    const sum = full.slice(0, 4).reduce((s, q) => s + q[1], 0);
    for (let k = 0; k < 4; k++) {
      si[i * 4 + k] = full[k][0];
      sw[i * 4 + k] = full[k][1] / sum;
    }
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  body = g;
  return g;
}

let head: { face: THREE.BufferGeometry; hair: THREE.BufferGeometry } | null = null;
export function headGeometry(): { face: THREE.BufferGeometry; hair: THREE.BufferGeometry } {
  head ??= {
    face: polygonize(headSdf, [-0.105, -0.125, -0.135], [0.105, 0.145, 0.13], 0.0052),
    hair: polygonize(hairSdf, [-0.11, -0.09, -0.13], [0.11, 0.165, 0.14], 0.0068),
  };
  return head;
}

export interface KitUniforms {
  uShirt: { value: THREE.Color };
  uTrim: { value: THREE.Color };
  uShorts: { value: THREE.Color };
  uSkin: { value: THREE.Color };
  /** 1 = primera persona: solo se ven los antebrazos. */
  uArms: { value: number };
}

/** Material del cuerpo: decide piel, camiseta, pantalón y calcetín por zona. */
export function kitMaterial(u: KitUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nuniform vec3 uShirt, uTrim, uShorts, uSkin;\nuniform float uArms;\nfloat kitRough;\nfloat kitGlow;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float ax = abs(vRest.x);
          vec2 rel = vec2(ax - 0.195, vRest.y - 1.395);
          float along = dot(rel, vec2(0.7071, -0.7071));
          float across = abs(dot(rel, vec2(0.7071, 0.7071)));
          bool arm = along > 0.03 && across < 0.095;
          if (uArms > 0.5) {
            // El antebrazo se desvanece antes del codo: sin cortes a la vista
            float fade = arm ? smoothstep(0.25, 0.38, along) : 0.0;
            if (fade < 0.02) discard;
            diffuseColor.a = fade;
          }
          vec3 c = uShirt;
          kitRough = 0.78;
          kitGlow = 1.0;
          if (arm && along > 0.17) { c = uSkin; kitRough = 0.5; }
          else if (arm && along > 0.148) c = uTrim;
          else if (vRest.y > 1.468 + vRest.z * 0.25) { c = uSkin; kitRough = 0.5; }
          else if (vRest.y > 1.452 + vRest.z * 0.25 && ax < 0.09) c = uTrim;
          else if (vRest.y > 0.918) {
            // Panel lateral y franja del pecho
            float side = smoothstep(0.128, 0.131, ax - abs(vRest.z) * 0.35) * step(vRest.y, 1.31);
            c = mix(uShirt, uTrim, side);
            float band = vRest.y - 1.215 - vRest.x * 0.35;
            if (abs(band) < 0.012 || abs(band - 0.034) < 0.005) c = mix(c, vec3(0.95), 0.85);
          }
          else if (vRest.y > 0.663) {
            c = uShorts;
            kitGlow = 0.2;
            if (ax > 0.182 && abs(vRest.z) < 0.022) c = uShirt;
          }
          else if (vRest.y < 0.2) { c = vRest.y > 0.178 && vRest.y < 0.19 ? uShirt : vec3(0.9, 0.92, 0.95); kitRough = 0.9; }
          else { c = uSkin; kitRough = 0.5; }
          diffuseColor.rgb = c;
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = kitRough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= kitGlow;');
  };
  return m;
}
