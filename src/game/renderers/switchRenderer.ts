import { CPU_PALETTE, PLAYER_PALETTE, Renderer } from '../render';
import type { Palette } from '../render';
import type { Ball } from '../ball';
import type { PlayerEntity } from '../player';
import type { Vec3 } from '../../types';
import type { GameRenderer, ViewMode } from './GameRenderer';
import type { Arena3D, Quality } from '../three/arena3d';
import type { Trainer3D } from '../three/trainer3d';

export type GraphicsMode = '3d' | 'lite';

// Del APARATO, no del perfil: la tele puede ir en ligero y el PC en 3D
const KEY = 'padelcam_graficos_v1';

export function loadGraphics(): GraphicsMode {
  try {
    return localStorage.getItem(KEY) === 'lite' ? 'lite' : '3d';
  } catch {
    return '3d';
  }
}

function saveGraphics(m: GraphicsMode): void {
  try {
    localStorage.setItem(KEY, m);
  } catch {
    // Sin almacenamiento: vale para esta visita
  }
}

/**
 * Los gráficos del juego: 3D (WebGL) o ligeros (canvas 2D), intercambiables
 * en marcha. Arranca siempre en ligero — aparece al instante — y pasa a 3D en
 * cuanto termina de cargar. Si el aparato no tiene WebGL 2 o no da la
 * velocidad mínima, vuelve a ligero sin cortar la partida.
 */
export class SwitchRenderer implements GameRenderer {
  view: ViewMode = 'third';
  cpuPalette: Palette = CPU_PALETTE;
  playerPalette: Palette = PLAYER_PALETTE;
  targetZones: Array<{ x0: number; x1: number; z0: number; z1: number }> = [];
  onModeChange: ((m: GraphicsMode, reason: 'user' | 'slow' | 'unsupported') => void) | null = null;

  private flat: Renderer;
  private arena: Arena3D | null = null;
  private trainerStage: Trainer3D | null = null;
  private wanted: GraphicsMode = 'lite';
  private canvas3d: HTMLCanvasElement | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.flat = new Renderer(canvas);
  }

  get mode(): GraphicsMode {
    return this.arena ? '3d' : 'lite';
  }

  /** Escenario 3D del entrenamiento; null con gráficos ligeros. */
  get trainer(): Trainer3D | null {
    if (this.arena) this.arena.playerPalette = this.playerPalette;
    return this.trainerStage;
  }

  async setMode(m: GraphicsMode, opts: { save?: boolean; quality?: Quality } = {}): Promise<void> {
    this.wanted = m;
    if (opts.save) saveGraphics(m);
    if (m === 'lite') {
      this.drop();
      return;
    }
    if (this.arena) return;
    try {
      const [{ Arena3D: Arena }, { Trainer3D: Trainer }] = await Promise.all([
        import('../three/arena3d'),
        import('../three/trainer3d'),
      ]);
      if (this.wanted !== '3d' || this.arena) return; // cambió de idea mientras cargaba
      // Canvas propio y nuevo: el del 2D no puede cambiar de tipo de contexto
      const cv = document.createElement('canvas');
      cv.id = 'game3d';
      const arena = new Arena(cv, opts.quality);
      arena.onTooSlow = () => this.fallback('slow');
      cv.addEventListener('webglcontextlost', () => {
        if (this.arena === arena) this.fallback('unsupported');
      });
      this.canvas.after(cv);
      this.canvas3d = cv;
      this.trainerStage = new Trainer(arena);
      this.arena = arena;
    } catch {
      this.fallback('unsupported');
    }
  }

  private fallback(reason: 'slow' | 'unsupported'): void {
    this.wanted = 'lite';
    if (reason === 'slow') saveGraphics('lite'); // no repetir el tirón en la próxima visita
    this.drop();
    this.onModeChange?.('lite', reason);
  }

  private drop(): void {
    const a = this.arena;
    this.arena = null;
    this.trainerStage = null;
    this.canvas3d?.remove();
    this.canvas3d = null;
    a?.dispose();
  }

  private get active(): GameRenderer {
    return this.arena ?? this.flat;
  }

  draw(ball: Ball, player: PlayerEntity, cpu: PlayerEntity, showBall: boolean): void {
    const r = this.active;
    r.view = this.view;
    r.cpuPalette = this.cpuPalette;
    r.playerPalette = this.playerPalette;
    r.targetZones = this.targetZones;
    r.draw(ball, player, cpu, showBall);
  }

  shake(mag: number): void {
    this.active.shake(mag);
  }

  exciteCrowd(amount: number): void {
    this.active.exciteCrowd(amount);
  }

  burst(pos: Vec3, color: string, count?: number, speed?: number): void {
    this.active.burst(pos, color, count, speed);
  }
}
