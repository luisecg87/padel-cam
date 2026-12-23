import type { ShotType } from '../../types';

// Biblioteca de golpes en 3D: posiciones clave de cada golpe para un jugador
// diestro que mira hacia -z (la red). Metros, con el origen entre los pies.
// Los zurdos se obtienen reflejando x. Es SOLO animación: ni la física ni la
// evaluación técnica leen nada de aquí.

export type V3 = readonly [number, number, number];

export interface KeyPose {
  /** Mano de la pala. */
  hand: V3;
  /** Dirección de la pala, del puño a la punta. */
  paddle: V3;
  /** Mano libre. */
  off: V3;
  /** Giro de hombros (rad): negativo = hombro derecho atrás. */
  yaw: number;
  /** Cuánto se flexiona (m que baja la cadera). */
  crouch: number;
  /** Inclinación del tronco hacia delante (rad). */
  lean: number;
  /** Pies [x, z] derecho e izquierdo. */
  feet: readonly [number, number, number, number];
}

export interface SwingKeys {
  prep: KeyPose;
  contact: KeyPose;
  follow: KeyPose;
}

export const READY: KeyPose = {
  hand: [0.14, 1.1, -0.4],
  paddle: [-0.3, 0.85, -0.4],
  off: [-0.06, 1.2, -0.46],
  yaw: 0,
  crouch: 0.1,
  lean: 0.2,
  feet: [0.25, 0, -0.25, 0],
};

const SIDE_FH: KeyPose['feet'] = [0.24, 0.22, -0.2, -0.24];
const SIDE_BH: KeyPose['feet'] = [0.2, -0.24, -0.24, 0.22];

const forehand: SwingKeys = {
  prep: { hand: [0.6, 1.12, 0.26], paddle: [0.3, 0.8, 0.5], off: [-0.02, 1.14, -0.5], yaw: -1.0, crouch: 0.15, lean: 0.12, feet: SIDE_FH },
  contact: { hand: [0.52, 0.92, -0.42], paddle: [0.86, 0.16, -0.35], off: [-0.36, 1.08, -0.14], yaw: 0.1, crouch: 0.14, lean: 0.16, feet: SIDE_FH },
  follow: { hand: [-0.24, 1.4, -0.42], paddle: [-0.62, 0.62, 0.25], off: [-0.4, 1.12, -0.02], yaw: 0.8, crouch: 0.07, lean: 0.12, feet: SIDE_FH },
};

const backhand: SwingKeys = {
  prep: { hand: [-0.42, 1.1, 0.06], paddle: [-0.42, 0.8, 0.45], off: [-0.5, 1.3, 0.1], yaw: 1.05, crouch: 0.15, lean: 0.12, feet: SIDE_BH },
  contact: { hand: [-0.38, 0.92, -0.5], paddle: [-0.86, 0.16, -0.32], off: [-0.42, 1.1, 0.16], yaw: 0.2, crouch: 0.14, lean: 0.16, feet: SIDE_BH },
  follow: { hand: [0.5, 1.4, -0.38], paddle: [0.55, 0.75, 0.05], off: [-0.46, 1.05, 0.22], yaw: -0.55, crouch: 0.07, lean: 0.1, feet: SIDE_BH },
};

const volleyFh: SwingKeys = {
  prep: { hand: [0.46, 1.3, -0.2], paddle: [0.34, 0.92, 0.08], off: [-0.1, 1.24, -0.48], yaw: -0.5, crouch: 0.16, lean: 0.2, feet: [0.26, 0.08, -0.24, -0.1] },
  contact: { hand: [0.42, 1.2, -0.58], paddle: [0.55, 0.8, -0.22], off: [-0.3, 1.16, -0.32], yaw: -0.08, crouch: 0.18, lean: 0.26, feet: [0.24, 0.16, -0.18, -0.4] },
  follow: { hand: [0.24, 1.06, -0.66], paddle: [0.3, 0.8, -0.5], off: [-0.3, 1.12, -0.3], yaw: 0.08, crouch: 0.16, lean: 0.26, feet: [0.24, 0.16, -0.18, -0.4] },
};

const volleyBh: SwingKeys = {
  prep: { hand: [-0.26, 1.28, -0.28], paddle: [-0.36, 0.92, 0.08], off: [-0.34, 1.42, -0.18], yaw: 0.6, crouch: 0.16, lean: 0.2, feet: [0.24, -0.1, -0.26, 0.08] },
  contact: { hand: [-0.3, 1.18, -0.6], paddle: [-0.58, 0.78, -0.2], off: [-0.42, 1.14, 0.06], yaw: 0.2, crouch: 0.18, lean: 0.26, feet: [0.18, -0.4, -0.24, 0.16] },
  follow: { hand: [-0.12, 1.06, -0.68], paddle: [-0.3, 0.8, -0.5], off: [-0.44, 1.08, 0.14], yaw: 0.04, crouch: 0.16, lean: 0.26, feet: [0.18, -0.4, -0.24, 0.16] },
};

const bandeja: SwingKeys = {
  prep: { hand: [0.42, 1.62, 0.26], paddle: [0.02, 0.8, 0.5], off: [-0.12, 1.95, -0.34], yaw: -1.15, crouch: 0.08, lean: -0.08, feet: [0.22, 0.3, -0.16, -0.2] },
  contact: { hand: [0.42, 1.82, -0.2], paddle: [0.46, 0.86, -0.16], off: [-0.32, 1.3, -0.24], yaw: -0.35, crouch: 0.02, lean: 0.02, feet: [0.22, 0.26, -0.16, -0.24] },
  follow: { hand: [-0.12, 1.16, -0.56], paddle: [-0.3, -0.1, -0.85], off: [-0.4, 1.12, -0.06], yaw: 0.45, crouch: 0.06, lean: 0.16, feet: [0.2, 0.1, -0.18, -0.26] },
};

const vibora: SwingKeys = {
  prep: { hand: [0.52, 1.52, 0.3], paddle: [0.2, 0.75, 0.55], off: [-0.12, 1.86, -0.36], yaw: -1.25, crouch: 0.1, lean: -0.04, feet: [0.22, 0.32, -0.16, -0.2] },
  contact: { hand: [0.6, 1.66, -0.16], paddle: [0.86, 0.44, -0.16], off: [-0.32, 1.26, -0.24], yaw: -0.3, crouch: 0.04, lean: 0.06, feet: [0.22, 0.26, -0.16, -0.24] },
  follow: { hand: [-0.3, 1.22, -0.42], paddle: [-0.85, 0.05, -0.2], off: [-0.4, 1.1, 0.04], yaw: 0.75, crouch: 0.06, lean: 0.16, feet: [0.2, 0.1, -0.18, -0.26] },
};

const smash: SwingKeys = {
  prep: { hand: [0.38, 1.66, 0.28], paddle: [-0.1, 0.5, 0.8], off: [-0.12, 2.0, -0.32], yaw: -1.1, crouch: 0.1, lean: -0.18, feet: [0.22, 0.3, -0.16, -0.2] },
  contact: { hand: [0.24, 1.98, -0.24], paddle: [0.12, 0.97, -0.2], off: [-0.3, 1.24, -0.2], yaw: -0.05, crouch: -0.02, lean: 0.12, feet: [0.2, 0.2, -0.16, -0.2] },
  follow: { hand: [-0.24, 0.86, -0.46], paddle: [-0.4, -0.75, -0.3], off: [-0.38, 1.1, 0.06], yaw: 0.7, crouch: 0.1, lean: 0.4, feet: [0.18, -0.12, -0.18, 0.1] },
};

// Saque de pádel: por debajo de la cintura, tras el bote
const serve: SwingKeys = {
  prep: { hand: [0.44, 1.02, 0.4], paddle: [0.16, 0.5, 0.75], off: [0.16, 1.0, -0.5], yaw: -0.9, crouch: 0.08, lean: 0.12, feet: SIDE_FH },
  contact: { hand: [0.44, 0.78, -0.36], paddle: [0.8, -0.06, -0.5], off: [-0.32, 1.04, -0.2], yaw: 0.05, crouch: 0.12, lean: 0.2, feet: SIDE_FH },
  follow: { hand: [-0.1, 1.38, -0.5], paddle: [-0.3, 0.9, -0.2], off: [-0.4, 1.08, -0.02], yaw: 0.6, crouch: 0.05, lean: 0.12, feet: SIDE_FH },
};

export const SWINGS: Record<ShotType, SwingKeys> = {
  serve, forehand, backhand, volleyFh, volleyBh, bandeja, vibora, smash,
};

export function mixPose(a: KeyPose, b: KeyPose, k: number): KeyPose {
  const m = (x: number, y: number): number => x + (y - x) * k;
  const v = (p: V3, q: V3): V3 => [m(p[0], q[0]), m(p[1], q[1]), m(p[2], q[2])];
  return {
    hand: v(a.hand, b.hand),
    paddle: v(a.paddle, b.paddle),
    off: v(a.off, b.off),
    yaw: m(a.yaw, b.yaw),
    crouch: m(a.crouch, b.crouch),
    lean: m(a.lean, b.lean),
    feet: [m(a.feet[0], b.feet[0]), m(a.feet[1], b.feet[1]), m(a.feet[2], b.feet[2]), m(a.feet[3], b.feet[3])],
  };
}

const smooth = (t: number): number => {
  const k = Math.min(Math.max(t, 0), 1);
  return k * k * (3 - 2 * k);
};

/**
 * Pose de un golpe completo. `t`: -1 = armado, 0 = impacto, 1 = final del
 * acompañamiento, 2 = de vuelta en posición de espera.
 */
export function swingPose(shot: ShotType, t: number): KeyPose {
  const s = SWINGS[shot];
  // Hacia el impacto se acelera (la pala llega con velocidad, no frenando)
  if (t <= 0) {
    const k = Math.min(Math.max(t + 1, 0), 1);
    return mixPose(s.prep, s.contact, k * k);
  }
  if (t <= 1) return mixPose(s.contact, s.follow, 1 - (1 - t) * (1 - t));
  return mixPose(s.follow, READY, smooth(t - 1));
}
