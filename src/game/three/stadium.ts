import * as THREE from 'three';
import { COURT } from '../court';

// Pabellón de pádel: pista azul, cristales, malla, red, grada y focos.
// Todo es procedural (geometría y texturas de canvas): no descarga nada.

const BACK_Z = 0;
const NEAR_Z = COURT.length;

/** Ruido determinista 0..1. */
function rnd(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function canvasTexture(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  paint(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Entorno de reflejos: un estudio oscuro con paneles de luz (cristal, pala, bola). */
export function buildEnvironment(gl: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  s.background = new THREE.Color('#0a1220');
  const panel = (x: number, y: number, z: number, w: number, h: number, c: string, k: number): void => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(0, 9, 0, 9, 3, '#fff4dc', 7);
  panel(-9, 5, 4, 2, 6, '#cfe6ff', 5);
  panel(9, 5, -4, 2, 6, '#cfe6ff', 5);
  panel(0, 3, -10, 14, 1, '#2fd6c8', 2.2);
  panel(0, -6, 0, 20, 20, '#123a78', 0.7);
  const gen = new THREE.PMREMGenerator(gl);
  const tex = gen.fromScene(s, 0.03).texture;
  gen.dispose();
  return tex;
}

export class Stadium {
  readonly group = new THREE.Group();
  /** Luz principal: la única que proyecta sombras. */
  readonly key: THREE.DirectionalLight;
  private led: THREE.CanvasTexture;
  private crowd: THREE.InstancedMesh[] = [];
  private seats: Array<{ x: number; y: number; z: number; ry: number; s: number }> = [];
  private excite = 0;
  private crowdStill = false;
  private t = 0;

  constructor(maxAniso: number) {
    const g = this.group;

    // ---- Luces ----
    g.add(new THREE.HemisphereLight('#cfe3ff', '#16304f', 0.75));
    this.key = new THREE.DirectionalLight('#fff3dd', 2.5);
    this.key.position.set(5.5, 15, 15);
    this.key.target.position.set(0, 0, 10);
    this.key.castShadow = true;
    const sc = this.key.shadow.camera;
    sc.left = -9;
    sc.right = 9;
    sc.top = 13;
    sc.bottom = -13;
    sc.near = 2;
    sc.far = 34;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.025;
    this.key.shadow.radius = 3;
    const rim = new THREE.DirectionalLight('#7fd8ff', 1.5);
    rim.position.set(-6, 9, -8);
    rim.target.position.set(0, 0, 12);
    const fill = new THREE.DirectionalLight('#ffd9b0', 0.45);
    fill.position.set(-8, 6, 24);
    g.add(this.key, this.key.target, rim, rim.target, fill);

    this.buildFloor(maxAniso);
    this.buildCage();
    this.buildNet();
    this.led = this.buildLed();
    this.buildStands();
    this.buildLamps();
  }

  private buildFloor(aniso: number): void {
    // Césped azul con fibra, arena de sílice y líneas pintadas
    const W = 1024;
    const H = 2048;
    const px = W / 10;
    const tex = canvasTexture(W, H, (c) => {
      c.fillStyle = '#1757a8';
      c.fillRect(0, 0, W, H);
      const img = c.getImageData(0, 0, W, H);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const n = (Math.random() - 0.5) * 30;
        d[i] += n * 0.6;
        d[i + 1] += n * 0.9;
        d[i + 2] += n;
      }
      c.putImageData(img, 0, 0);
      // Zonas de arena más clara, donde más se juega
      for (let i = 0; i < 70; i++) {
        const x = rnd(i) * W;
        const y = rnd(i + 90) * H;
        const r = 60 + rnd(i + 50) * 170;
        const gr = c.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(150, 195, 240, 0.055)');
        gr.addColorStop(1, 'rgba(150, 195, 240, 0)');
        c.fillStyle = gr;
        c.fillRect(x - r, y - r, r * 2, r * 2);
      }
      c.fillStyle = 'rgba(246, 250, 255, 0.94)';
      const lw = 0.055 * px;
      for (const z of [COURT.serviceLineCpu, COURT.serviceLinePlayer]) c.fillRect(0, z * px - lw / 2, W, lw);
      c.fillRect(W / 2 - lw / 2, COURT.serviceLineCpu * px, lw, (COURT.serviceLinePlayer - COURT.serviceLineCpu) * px);
    });
    tex.anisotropy = aniso;
    const court = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 20),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.94, envMapIntensity: 0.25 }),
    );
    court.rotation.x = -Math.PI / 2;
    court.position.set(0, 0, 10);
    court.receiveShadow = true;
    this.group.add(court);

    const hall = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70),
      new THREE.MeshStandardMaterial({ color: '#081120', roughness: 0.7, metalness: 0.1, envMapIntensity: 0.3 }),
    );
    hall.rotation.x = -Math.PI / 2;
    hall.position.set(0, -0.03, 10);
    this.group.add(hall);
  }

  private buildCage(): void {
    const g = this.group;
    const steel = new THREE.MeshStandardMaterial({ color: '#1a2536', roughness: 0.4, metalness: 0.75 });
    const glass = new THREE.MeshStandardMaterial({
      color: '#a9d4ff', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.13,
      envMapIntensity: 1.7, side: THREE.DoubleSide, depthWrite: false,
    });
    const edge = new THREE.MeshBasicMaterial({ color: '#a8dcff', transparent: true, opacity: 0.4 });
    const meshTex = canvasTexture(64, 64, (c) => {
      c.clearRect(0, 0, 64, 64);
      c.strokeStyle = 'rgba(175, 200, 228, 0.9)';
      c.lineWidth = 5;
      c.strokeRect(0, 0, 64, 64);
    });
    meshTex.wrapS = meshTex.wrapT = THREE.RepeatWrapping;

    const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material): void => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = mat === steel;
      g.add(m);
    };
    const wire = (w: number, h: number, x: number, y: number, z: number, ry: number): void => {
      const t = meshTex.clone();
      t.repeat.set(w * 9, h * 9);
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }),
      );
      m.position.set(x, y, z);
      m.rotation.y = ry;
      g.add(m);
    };
    const pane = (w: number, h: number, x: number, y: number, z: number, side: boolean): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.02, h - 0.02), glass);
      m.position.set(x, y, z);
      if (side) m.rotation.y = Math.PI / 2;
      g.add(m);
      // Canto pulido: es lo que hace que un cristal se lea como cristal
      if (side) box(0.014, 0.014, w, x, y + h / 2, z, edge);
      else box(w, 0.014, 0.014, x, y + h / 2, z, edge);
    };

    // Fondo del rival: 5 paños de cristal de 3 m y malla hasta 4 m
    for (let i = 0; i < 5; i++) pane(2, 3, -4 + i * 2, 1.5, BACK_Z, false);
    wire(10, 1, 0, 3.5, BACK_Z, 0);
    for (let i = 0; i <= 5; i++) box(0.07, 4, 0.07, -5 + i * 2, 2, BACK_Z - 0.05, steel);
    box(10.1, 0.07, 0.07, 0, 4, BACK_Z - 0.05, steel);
    box(10.1, 0.05, 0.05, 0, 3, BACK_Z - 0.05, steel);

    // Laterales: cristal escalonado en las esquinas y malla en el centro.
    // El fondo propio no se dibuja: la cámara está ahí.
    for (const s of [-1, 1]) {
      const x = s * 5;
      for (const [z, h] of [[1, 3], [3, 2], [17, 2], [19, 3]] as const) {
        pane(2, h, x, h / 2, z, true);
        if (h < 3) wire(2, 3 - h, x, h + (3 - h) / 2, z, Math.PI / 2);
      }
      wire(12, 3, x, 1.5, 10, Math.PI / 2);
      wire(20, 1, x, 3.5, 10, Math.PI / 2);
      for (let i = 0; i <= 10; i++) box(0.06, 4, 0.06, x + s * 0.05, 2, i * 2, steel);
      box(0.07, 0.07, 20, x + s * 0.05, 4, 10, steel);
      box(0.05, 0.05, 20, x + s * 0.05, 3, 10, steel);
    }
  }

  private buildNet(): void {
    const g = this.group;
    const tex = canvasTexture(32, 32, (c) => {
      c.clearRect(0, 0, 32, 32);
      c.strokeStyle = '#0a0f16';
      c.lineWidth = 5;
      c.strokeRect(0, 0, 32, 32);
    });
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10 / 0.045, 0.86 / 0.045);
    tex.anisotropy = 4;
    const h = COURT.netHeight;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(10, h - 0.05),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, roughness: 0.9, depthWrite: false }),
    );
    mesh.position.set(0, (h - 0.05) / 2, COURT.netZ);
    const white = new THREE.MeshStandardMaterial({ color: '#f3f7fb', roughness: 0.75 });
    const tape = new THREE.Mesh(new THREE.BoxGeometry(10, 0.065, 0.03), white);
    tape.position.set(0, h - 0.03, COURT.netZ);
    tape.castShadow = true;
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, h - 0.05, 0.02), white);
    strap.position.set(0, (h - 0.05) / 2, COURT.netZ);
    g.add(mesh, tape, strap);
    const post = new THREE.MeshStandardMaterial({ color: '#dfe7ef', roughness: 0.3, metalness: 0.7 });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, h + 0.06, 16), post);
      p.position.set(s * 4.93, (h + 0.06) / 2, COURT.netZ);
      p.castShadow = true;
      g.add(p);
    }
  }

  private buildLed(): THREE.CanvasTexture {
    const tex = canvasTexture(2048, 128, (c) => {
      c.fillStyle = '#04101a';
      c.fillRect(0, 0, 2048, 128);
      c.font = '700 74px "Space Grotesk", "Segoe UI", sans-serif';
      c.textBaseline = 'middle';
      let x = 30;
      for (const [txt, col] of [['PÁDEL CAM', '#00F5D4'], ['●', '#CCFF00'], ['ENTRENA EN CASA', '#ffffff'], ['●', '#CCFF00'], ['PÁDEL CAM', '#00F5D4'], ['●', '#CCFF00']] as const) {
        c.fillStyle = col;
        c.fillText(txt, x, 68);
        x += c.measureText(txt).width + (txt === '●' ? 74 : 60);
      }
      // Trama de LEDs
      c.fillStyle = 'rgba(0, 0, 0, 0.3)';
      for (let y = 0; y < 128; y += 5) c.fillRect(0, y, 2048, 1.6);
      for (let i = 0; i < 2048; i += 5) c.fillRect(i, 0, 1.6, 128);
    });
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const add = (w: number, x: number, z: number, ry: number): void => {
      const geo = new THREE.PlaneGeometry(w, 0.75);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * w) / 12);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, 0.4, z);
      m.rotation.y = ry;
      this.group.add(m);
    };
    add(16, 0, -2.2, 0);
    add(24, -7.4, 9, Math.PI / 2);
    add(24, 7.4, 9, -Math.PI / 2);
    return tex;
  }

  private buildStands(): void {
    const step = new THREE.MeshStandardMaterial({ color: '#101c2e', roughness: 0.9 });
    const lip = new THREE.MeshBasicMaterial({ color: '#0d6f78' });
    const rows = 7;
    // [longitud, giro, posición de la fila r]
    const banks: Array<{ len: number; ry: number; at: (r: number) => [number, number] }> = [
      { len: 20, ry: 0, at: (r) => [0, -3.2 - r * 0.95] },
      { len: 24, ry: Math.PI / 2, at: (r) => [-8.4 - r * 0.95, 8] },
      { len: 24, ry: -Math.PI / 2, at: (r) => [8.4 + r * 0.95, 8] },
    ];
    let n = 0;
    for (const b of banks) {
      for (let r = 0; r < rows; r++) {
        const [x, z] = b.at(r);
        const y = 0.85 + r * 0.52;
        const m = new THREE.Mesh(new THREE.BoxGeometry(b.len, y, 0.95), step);
        m.position.set(x, y / 2, z);
        m.rotation.y = b.ry;
        const l = new THREE.Mesh(new THREE.BoxGeometry(b.len, 0.025, 0.02), lip);
        l.position.set(0, y / 2, 0.48);
        m.add(l);
        this.group.add(m);
        const count = Math.floor(b.len / 0.52);
        for (let i = 0; i < count; i++) {
          n++;
          if (rnd(n * 3.7) < 0.14) continue; // asientos vacíos
          const off = -b.len / 2 + (i + 0.5) * 0.52 + (rnd(n) - 0.5) * 0.12;
          this.seats.push({
            x: x + Math.cos(b.ry) * off,
            y,
            z: z - Math.sin(b.ry) * off,
            ry: b.ry,
            s: 0.92 + rnd(n + 7) * 0.2,
          });
        }
      }
    }
    const body = new THREE.CapsuleGeometry(0.17, 0.32, 3, 8);
    body.translate(0, 0.32, 0);
    const head = new THREE.SphereGeometry(0.105, 10, 8);
    head.translate(0, 0.76, 0);
    const mk = (geo: THREE.BufferGeometry, cols: string[]): THREE.InstancedMesh => {
      const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), this.seats.length);
      const c = new THREE.Color();
      this.seats.forEach((_, i) => im.setColorAt(i, c.set(cols[Math.floor(rnd(i * 5.3) * cols.length)]).multiplyScalar(0.1 + rnd(i) * 0.16)));
      im.frustumCulled = false;
      this.group.add(im);
      return im;
    };
    this.crowd = [
      mk(body, ['#e8eef4', '#2fd6b3', '#f0564e', '#4da3ff', '#26324a', '#f5c93d', '#7d8aa5', '#a06bf0']),
      mk(head, ['#efc296', '#c68e5f', '#8a5a3b', '#f7d9b8']),
    ];
    this.poseCrowd();
  }

  private poseCrowd(): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    this.seats.forEach((s, i) => {
      const jump = this.excite * Math.max(0, Math.sin(this.t * (7 + rnd(i) * 4) + rnd(i + 3) * 6)) * 0.3;
      q.setFromAxisAngle(_up, s.ry);
      m.compose(p.set(s.x, s.y + jump, s.z), q, sc.setScalar(s.s));
      for (const c of this.crowd) c.setMatrixAt(i, m);
    });
    for (const c of this.crowd) c.instanceMatrix.needsUpdate = true;
  }

  private buildLamps(): void {
    const glow = canvasTexture(128, 128, (c) => {
      const gr = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255, 250, 230, 1)');
      gr.addColorStop(0.16, 'rgba(255, 244, 215, 0.6)');
      gr.addColorStop(0.5, 'rgba(190, 220, 255, 0.12)');
      gr.addColorStop(1, 'rgba(190, 220, 255, 0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, 128, 128);
    });
    const lampMat = new THREE.MeshBasicMaterial({ color: '#fffaf0', toneMapped: false });
    const truss = new THREE.MeshStandardMaterial({ color: '#1b2738', roughness: 0.6, metalness: 0.6 });
    const cone = canvasTexture(8, 128, (c) => {
      const gr = c.createLinearGradient(0, 0, 0, 128);
      gr.addColorStop(0, 'rgba(205, 228, 255, 0.55)');
      gr.addColorStop(1, 'rgba(205, 228, 255, 0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, 8, 128);
    });
    for (const z of [-1.5, 7, 15.5]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(17, 0.12, 0.12), truss);
      bar.position.set(0, 8.6, z);
      this.group.add(bar);
      for (const x of [-6, -2, 2, 6]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.4), lampMat);
        lamp.position.set(x, 8.48, z);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
        sp.position.set(x, 8.4, z);
        sp.scale.setScalar(3.4);
        this.group.add(lamp, sp);
      }
    }
    // Haces de luz al fondo: dan volumen al aire del pabellón
    for (const x of [-6, -2, 2, 6]) {
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(2.3, 7.5, 24, 1, true),
        new THREE.MeshBasicMaterial({ map: cone, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      beam.position.set(x, 4.7, -1.5);
      this.group.add(beam);
    }
  }

  cheer(amount: number): void {
    this.excite = Math.min(1, this.excite + amount);
  }

  update(dt: number): void {
    this.t += dt;
    this.led.offset.x = (this.led.offset.x + dt * 0.035) % 1;
    this.excite *= Math.exp(-dt * 0.8);
    if (this.excite > 0.03) {
      this.crowdStill = false;
      this.poseCrowd();
    } else if (!this.crowdStill) {
      this.crowdStill = true;
      this.excite = 0;
      this.poseCrowd();
    }
  }
}
const _up = new THREE.Vector3(0, 1, 0);
