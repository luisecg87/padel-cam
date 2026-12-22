import { PoseTracker, drawPreview } from '../camera/pose';
import { PhoneLink } from '../net/tv';
import type { TvCommand } from '../net/tv';
import { sfx } from '../audio/sfx';
import { ui } from '../ui/screens';

const $ = <T extends HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;

/** Pantalla del móvil cuando hace de cámara de la tele: no carga ningún juego. */
export function runPhoneCamera(code: string, video: HTMLVideoElement): void {
  const tracker = new PoseTracker(video);
  const link = new PhoneLink(code);
  const preview = $<HTMLCanvasElement>('#phonePreview');
  const status = $('#phoneStatus');
  const start = $<HTMLButtonElement>('#btnPhoneStart');
  const pad = $('#phonePad');
  let sentT = -1;
  let seen = false;

  const setStatus = (text: string, state: 'wait' | 'ok' | 'err'): void => {
    status.textContent = text;
    status.className = `calib-status ${state === 'wait' ? '' : state}`;
  };

  link.onState = (s) => {
    pad.hidden = s !== 'connected';
    if (s === 'connected') setStatus('Conectado a la tele', 'ok');
    else setStatus('Buscando la tele…', 'wait');
  };
  link.onSay = (text) => sfx.speak(text);

  const loop = (): void => {
    const f = tracker.latest;
    // El lienzo adopta la forma del vídeo: vertical u horizontal
    const h = Math.round(preview.width * (tracker.aspect || 0.75));
    if (preview.height !== h) preview.height = h;
    drawPreview(preview, video, f);
    if (f && f.t !== sentT) {
      sentT = f.t;
      seen = true;
      link.sendFrame(f, tracker.aspect || 0.75);
    } else if (!f && seen) {
      seen = false;
      link.sendFrame(null, tracker.aspect || 0.75);
    }
    requestAnimationFrame(loop);
  };

  start.addEventListener('click', async () => {
    start.disabled = true;
    setStatus('Iniciando cámara…', 'wait');
    sfx.speak('Cámara del móvil activada'); // dentro del toque: iOS solo así permite la voz después
    try {
      await tracker.start();
    } catch {
      setStatus(tracker.error ?? 'Error de cámara', 'err');
      start.disabled = false;
      return;
    }
    start.hidden = true;
    preview.hidden = false;
    loop();
    void link.connect();
  });

  pad.querySelectorAll<HTMLButtonElement>('[data-tv]').forEach((b) =>
    b.addEventListener('click', () => {
      link.command(b.dataset.tv as TvCommand);
      if (b.dataset.tv !== 'menu') sfx.speak('Deja el móvil en su sitio y aléjate');
    }),
  );

  ui.show('phone');
}
