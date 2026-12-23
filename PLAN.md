# Pádel Cam — Plan técnico y hoja de ruta

*Documento de traspaso para agentes/modelos que continúen el desarrollo.
Última actualización: noviembre 2026, rama `master` (la rama
`claude/game-immersion-features-kyqihy` se fusionó en agosto).
Contexto de producto: ver `PRODUCT.md`. Contexto de usuario: ver `README.md`.*

---

## 1. Estado actual (qué está hecho y verificado)

### Núcleo jugable (estable, no romper)
- **5 modos funcionando**: Partido vs IA (reglas reales de pádel), Torneo (3
  rondas, rivales con personalidad), Online 1v1 (P2P vía PeerJS), Práctica
  libre (máquina lanza-bolas por drill), Desafíos (Diana, El Muro).
- **Entrenamiento técnico con cámara**: sesiones de 10 repeticiones con
  anuncio de golpe, bola virtual entrante (llega a la zona de impacto en el
  beat, origen horizontal aleatorio por rep), esqueleto coloreado por calidad
  de postura (verde/ámbar/rojo), evaluación de timing/zona/preparación/
  postura y resumen con recomendación. El drill "Voleas" rota derecha/revés
  con bolsa barajada; "Mixto" rota 6 tipos de golpe.
- **Control por cámara**: MediaPipe Pose en local, calibración con **arranque
  automático** (cuenta atrás de 3 s al detectar pose estable — el jugador está
  a 2 m y no puede tocar la pantalla).
- **Perfil local (Fase 1)**: nombre, mano dominante (diestro/zurdo), 5
  equipaciones y 3 tonos de piel en `src/profile.ts` + sección en el menú.
  Persistido en localStorage. La lateralidad afecta al dibujo del avatar en
  ambos renderers Y a la clasificación derecha/revés (simétrico, no cambia el
  equilibrio del juego).
- **Renderer canvas 2.5D** (`src/game/render.ts`, por defecto): jugador
  cercano visto de espaldas de forma natural (regla del usuario: NUNCA
  "frente falso"), pala en alto en espera, brazos visibles a los costados,
  anillos de identidad bajo los jugadores (referencia Premier Padel),
  repetición a cámara lenta saltable con cualquier tecla.

### Fusión de noviembre 2026: dos líneas de desarrollo unidas
El 23-oct-2026 otra herramienta reescribió `master` en GitHub desde una base
de julio (commit `5ea4e63`), dejando fuera 20 commits (legal, PWA, cuentas,
online v2, pose en vivo, workflows). Esta rama los une con lo que aportó esa
versión. Qué manda en cada pieza tras la fusión:
- **Diseño y pantallas**: la versión de GitHub ("Dark Tech Sport", Athlete
  Pass, Padel Rating 1.00-7.00, Calentamiento Express, Ficha Técnica PNG en
  `src/ui/shareCard.ts`). Sobre ella se restauraron, con ese mismo lenguaje
  visual: bienvenida, perfil/avatar, nube, pie legal, cuenta atrás grande,
  marcador con nombres, meta diaria, invitación/revancha online y retos.
- **Entrenamiento técnico**: `session.ts`/`view.ts`/`metrics.ts` de GitHub
  (biomecánica: perfilado de hombros, mano guía, pilares, voz del coach) +
  golpes que rotan por repetición (mixto, voleas), zona de impacto variable
  y bola que entra desde el fondo con origen aleatorio.
- **Red, partido, cámara y `main.ts`**: la línea local (online v2, pose en
  vivo, `closeSession()`); el detector de golpes único es
  `src/camera/swingDetector.ts` (`WristSwingDetector`).
- **Padel Rating provisional**: converge desde 1.50 al valor medido a lo
  largo de 12 sesiones (`RATING_SETTLE_SESSIONS`); antes una sola sesión de
  3 minutos daba un 4.3 ("Jugador de Club").
- Respaldo de la línea local previa: rama `rescate/master-local-2026-10-10`.
- **Regla nueva**: antes de trabajar, `git fetch` y comprobar que el `master`
  local no ha divergido del remoto. Nunca forzar `master`.

### Modo TV: el móvil hace de cámara (diciembre 2026, rama `feature/modo-tv`)

- La tele abre el juego (menú → "Jugar en la tele", o `?tv`) y muestra un QR.
  El móvil abre `?camara=CÓDIGO`: analiza su cámara, envía SOLO los 13 puntos
  de `LM` y sirve de mando (partido, entrenar, práctica, calentar…).
- `src/net/tv.ts`: protocolo, `RemotePoseTracker` (el juego lo usa como si
  fuera `PoseTracker`), reconexión automática. `src/tv/phone.ts`: pantalla del
  móvil. La voz sale por el móvil (`sfx.remoteVoice`): muchas teles no tienen.
- El móvil-cámara no pasa por el tope de accesos: no gasta cupo.
- Probado con dos navegadores y `?fakepose` (15 de 15 golpes recibidos). SIN
  PROBAR: móvil y tele reales, retardo por wifi, navegadores de Samsung/LG. El
  build es es2022: los motores anteriores a Chromium ~94 no lo arrancan.

### Vista en primera persona (noviembre 2026, por petición del propietario)
- `Renderer.view` (`'first' | 'third'`, contrato en `GameRenderer.ts`). La
  elige el jugador en el menú ("Vista", guardada en el perfil; por defecto
  primera persona). `main.ts` la aplica solo durante el juego: el fondo del
  menú y las **repeticiones** usan siempre la cámara elevada.
- En primera persona la cámara son los ojos del jugador (`setCamera` en
  `render.ts`): sigue su posición, cabecea al correr y **sube la mirada con
  las bolas altas** (`pitch`). `project()` recorta en el plano cercano.
- Los brazos y la pala se pintan en primer plano (`drawFirstPersonArms`):
  con cámara son los brazos reales (`LivePose`); con teclado, una animación
  propia por golpe (`cannedArms`). Esto sustituye, en esta vista, a la regla
  "jugador cercano de espaldas": aquí el jugador no se ve a sí mismo.
- Three.js no implementa la primera persona (acepta `view` y la ignora).
- **Remate fuera del entrenamiento**: se quitó de los golpes elegibles y de
  las rotaciones de Mixto (técnica y práctica); el gesto por encima de la
  cabeza obliga a dejar de mirar la pantalla. En partido sigue pudiendo salir
  si la bola viene alta y el gesto es fuerte.
- **Voleas en práctica**: la máquina lanza una bola de peloteo (13 m/s) que
  llega a la altura del pecho en la posición de red; antes era un remate a
  19 m/s apuntado al fondo.

### Añadido en octubre 2026 (verificado con Playwright, sin cámara real)
- **Pose en vivo**: con cámara, los brazos del avatar siguen a los brazos
  reales del jugador (`LivePose` en `src/ui/input.ts`, lo produce
  `CameraControl.getPose()`, lo pinta `drawAvatar` en `render.ts`). Es SOLO
  visual: el gameplay sigue usando `MoveIntent` + `SwingEvent`. De espaldas,
  una mano delante del pecho cede a la pose propia del avatar (peso `w` en
  `liveMix`) para no romper la regla de legibilidad. Three.js NO lo usa.
- **Online v2** (`src/net/online.ts`, `ID_PREFIX` v2, incompatible con v1):
  saludo con nombre y equipación, marcador desde el lado de cada uno,
  invitación por enlace (`?sala=CÓDIGO`) con compartir nativo/portapapeles,
  revancha sin volver a compartir código, pose en vivo y forma técnica del
  golpe por la red, y el invitado ya guarda sesión y XP. El invitado
  interpola entre estados (25 Hz → 60 fps). PeerJS se carga con import()
  dinámico (bundle inicial 103 → 79 KB gzip).
- **Reto por enlace** (`?reto=diana&pts=N&de=Nombre`): duelo asíncrono sin
  backend sobre los desafíos; el botón está en el resultado del desafío.
- **Meta diaria**: 3 sesiones al día dan +60 XP (`DAILY_GOAL` en
  `progress.ts`); todas las sesiones cierran por `closeSession()` en main.ts.
- **Refactor**: detección de swing única en `src/camera/swing.ts`
  (`SwingDetector`, antes duplicada en gestures.ts y session.ts); arranque de
  modos unificado en `enterCourt()`/`ensureTracker()`; el HUD del online ya
  no raspa el DOM (`MatchMode.netState()` lleva marcador/saque/toast).
- **AVISO**: el proyecto Supabase de `src/cloud.ts` no resuelve por DNS
  (pausado o borrado por inactividad del plan gratuito). Mientras siga así,
  "Guardar en la nube" falla y el tope de accesos (`src/access/gate.ts`)
  queda abierto. Hay que restaurarlo o crear otro y actualizar las claves.

### Gráficos 3D y entrenador 3D (23 dic 2026)
- Decisión del propietario: **3D por defecto**, y más "máquina de entrenar en
  casa" que juego. Código en `src/game/three/` (carga perezosa, sin assets
  externos: todo es geometría y texturas procedurales).
- `SwitchRenderer` arranca en canvas 2D al instante y pasa a 3D al terminar de
  cargar. Vuelve a 2D en marcha si no hay WebGL 2 o si va lento incluso en
  calidad baja. Menú → "Gráficos: 3D / Ligeros" (se guarda por aparato).
- Calidad automática alta → media → baja según los fps. `?calidad=alta` la
  fija; `?renderer=canvas|three` fuerza el renderer para esa visita.
- Entrenamiento: el jugador se ve como atleta 3D movido por sus articulaciones
  y un ENTRENADOR en espejo hace el golpe pedido al ritmo de la bola. La
  evaluación (`session.ts`, `metrics.ts`) no cambia.
- Medido en Intel UHD 620 a 1280×800: ~40 fps en alta, ~60 en baja.
- **Pendiente**: móviles y teles reales, y con cámara real (MediaPipe comparte
  la GPU con el 3D; solo se ha probado con pose simulada).

### Spike Three.js (superado por lo anterior; el archivo ya no se usa)
- `src/game/renderers/threeRenderer.ts`, activable con `?renderer=three`,
  carga perezosa (import() dinámico — NO entra en el bundle por defecto:
  94 KB gzip canvas vs +130 KB del chunk three).
- Ambos renderers implementan `GameRenderer`
  (`src/game/renderers/GameRenderer.ts`): el gameplay no sabe cuál dibuja.
- HUD de rendimiento con `?renderer=three&debug=perf`.
- **Veredicto de la fase 3 (jul 2026): mantener como experimental.** En
  software rendering: canvas 60 fps estables, three 10-22 fps. Falta la
  validación en móviles Android reales con GPU — es EL bloqueante para
  decidir migración. Norte visual acordado con el usuario: look "Premier
  Padel" (cámara elevada, pista limpia, vallas de patrocinio).

---

## 2. Hoja de ruta priorizada

### P0 — Paquete "beta lanzable" (HECHO, jul 2026)
Convertido el MVP en algo compartible sin riesgo legal ni a ciegas:
- **Legal**: `public/privacidad.html` + `public/terminos.html`, enlazadas en
  el pie del menú; aviso de privacidad de la cámara en la calibración.
- **Presencia**: `<head>` con SEO/OG/Twitter, favicon, `manifest.webmanifest`,
  iconos e imagen social `og-image.png`. Assets estáticos en `public/`.
- **Telemetría**: `src/telemetry.ts` — analítica anónima sin cookies +
  Sentry, **APAGADAS por defecto**. Eventos de KPI ya instrumentados
  (partido/práctica/entrenamiento iniciados, informe visto).

**PENDIENTE DEL PROPIETARIO para activar la medición** (no es código):
1. Crear cuenta en Plausible/Umami → pegar `domain` y `src` en
   `src/telemetry.ts`.
2. Crear cuenta en Sentry → pegar el `sentryDsn`.
3. `npm run deploy`. Hasta entonces la beta funciona pero no mide.

**PWA (HECHO, jul 2026)**: `public/sw.js` + registro en `main.ts` (solo
producción). Estrategia: navegación red-primero (los deploys llegan solos),
`/assets/` caché-primero (hash inmutable), precacheo del build en el install
leyendo el HTML → los modos sin cámara funcionan offline desde la primera
visita (verificado con Playwright en modo offline). CDNs externos (MediaPipe,
PeerJS) nunca se cachean. Falta de esta capa: dominio propio.

### P1 — Validación con cámara real (pendiente de usuario/dispositivo)
Los flujos de cámara (cuenta atrás de calibración, bola del entrenamiento,
esqueleto por colores) están verificados solo por compilación y regresión de
los modos sin cámara — **este entorno de desarrollo no tiene webcam**. Antes
de construir más encima: probar en dispositivo real y corregir lo que se
sienta mal (sensibilidad de detección, tiempos, legibilidad).

### P2 — Perfiles Fase 2: cuentas reales (CÓDIGO HECHO, jul 2026 — falta activar)
- Implementado en `src/cloud.ts` + `supabase.sql`, APAGADO por defecto (mismo
  patrón que telemetry.ts). Diseño local-primero: el juego sigue leyendo/
  escribiendo localStorage; la nube guarda un espejo jsonb por usuario
  (perfil + XP + trofeos + sesiones + récords, ver SYNC_KEYS) y lo restaura
  al iniciar sesión en otro dispositivo. Fusión: gana el lado con más XP.
- Login por enlace mágico al correo (signInWithOtp), sin contraseñas. La
  librería carga con import() dinámico: sin configurar no se descarga nada.
- **PENDIENTE DEL PROPIETARIO para activar**: (1) crear proyecto en Supabase,
  (2) ejecutar `supabase.sql` en el SQL Editor, (3) poner la URL pública del
  juego como Site URL en Authentication → URL Configuration, (4) pegar URL y
  clave anon del proyecto en `src/cloud.ts` y desplegar.
- Después: rankings/ligas (ver PRODUCT.md §monetización).

### P3 — Decisión Three.js
1. Probar `?renderer=three&debug=perf` en 2-3 Android de gama media (Chrome).
2. Si rinde jugable (≥30 fps sostenidos): invertir en paridad visual
   (animación de golpes al nivel del canvas) y look Premier Padel; considerar
   ofrecerlo como "modo premium".
3. Si no rinde: descartar migración y seguir puliendo el canvas.

### P4 — Más personalización de avatar (HECHO en parte, jul 2026)
- ✅ 8 equipaciones (añadidas Naranja, Rosa, Blanco) y 4 tonos de piel
  (añadido Muy claro). OJO: los presets nuevos van SIEMPRE al final de KITS/
  SKINS — el perfil guarda índices y insertarlos en medio cambia el avatar
  de los usuarios existentes.
- ✅ Nombre del jugador en el marcador del partido (fila "Luis vs CPU"; los
  demás modos la ocultan — `updateScore` con `names` opcional) y en el
  título del informe post-partido al ganar.
- Pendiente: peinados/accesorios (hoy el pelo va ligado al tono de piel).

### P5 — Deuda técnica / mejoras menores
- El chunk `threeRenderer` pesa >500 KB minificado (aviso de Vite) — solo
  afecta a quien usa el flag; si se productiza, dividir three.js.
- El online usa la nube pública de PeerJS: para producción, servidor de
  señalización propio (`?peer=host:puerto` ya soportado).
- ✅ `speedMul` unificado (jul 2026): la fórmula y sus cotas viven en
  `gestureSpeedMul()` (`src/game/shots.ts`); partido, práctica y desafíos
  la comparten.

---

## 3. Reglas duras aprendidas del propietario (NO violar)

1. **Las tareas visuales NUNCA tocan gameplay**: física, scoring, IA, input y
   modos quedan intactos salvo petición explícita. Si un fix visual necesita
   un dato nuevo (p. ej. `dominantHand`), añadir el dato al modelo es
   aceptable; cambiar comportamiento no.
2. **Cámara detrás del jugador = jugador de espaldas de verdad.** Prohibido el
   "frente falso" (revelar cara/pecho del jugador cercano). La legibilidad
   sale de silueta, hombros, brazos, pala y dirección del swing.
3. **3D por defecto, canvas 2D como modo ligero y respaldo** (decisión
   explícita del propietario, dic 2026). Lo que se añada debe verse en los
   dos, y three.js nunca entra en el bundle inicial.
4. **Entregar con prueba visual**: capturas móvil (390×844) y escritorio
   (1280×800) antes de dar por cerrada una tarea visual, y reporte honesto
   (qué se hizo, qué NO se tocó, resultado del build, hash del commit).
5. **El idioma del proyecto y del usuario es español** (código comentado en
   español, UI en español, informes en español).

---

## 4. Mapa de arquitectura (dónde está cada cosa)

```
src/
  main.ts            Orquestador: modos, control, perfil→renderer, menú
  profile.ts         Perfil local (nombre, mano, kit, piel) — localStorage
  types.ts           ShotType, DrillType, Vec3, SHOT_NAMES, helpers
  game/
    match.ts         Partido completo: estados, saque, puntos, replay, IA hooks
    ball.ts          Física de bola (gravedad, red, paredes, spin)
    player.ts        PlayerEntity (posición, swing, dominantHand del perfil)
    ai.ts            CPU (parámetros por dificultad, puntería, fallos)
    shots.ts         classifySwing + computeShotVelocity + SHOT_PARAMS
    court.ts         Dimensiones de pista y cajas de saque
    scoring.ts       Marcador de pádel real
    render.ts        Renderer canvas 2.5D (modo ligero y respaldo)
    renderers/
      GameRenderer.ts   Contrato común (draw/shake/burst/palettes)
      switchRenderer.ts 3D ↔ ligero en marcha, con respaldo automático
      threeRenderer.ts  Spike antiguo, sin uso
    three/
      arena3d.ts     Renderer 3D: cámaras, bola, efectos, calidad automática
      stadium.ts     Pista, cristales, red, grada y luces
      athlete.ts     Atleta articulado (cinemática inversa) y pala
      bodymesh.ts    Malla del cuerpo, pesos de huesos y ropa por zonas
      swings.ts      Poses de cada golpe (armado, impacto, final)
      trainer3d.ts   Entrenamiento: tu doble 3D y el entrenador
  camera/
    pose.ts          PoseTracker (MediaPipe, CDN en runtime) + wake lock
    swingDetector.ts WristSwingDetector: detección de golpe, compartida por todos
    gestures.ts      CameraControl: caderas→posición, golpes y pose en vivo
    calibration.ts   Calibración con cuenta atrás y arranque automático
  training/
    session.ts       Máquina de fases por repetición (pool de golpes, bolsa)
    metrics.ts       Postura/zona de impacto/preparación desde la pose
    view.ts          Cámara fullscreen + esqueleto por colores + bola entrante
  modes/             practice.ts, challenges.ts, tournament.ts
  net/               online.ts (protocolo, sesión, invitación), guest.ts (invitado)
  access/gate.ts     Tope de accesos gratuitos (Supabase, abre si falla)
  cloud.ts           Cuentas y sincronización (Supabase)
  analysis/          logger.ts, coach.ts (informes), progress.ts (XP/sesiones)
  ui/                screens.ts (todas las pantallas DOM), input.ts (teclado/táctil)
  audio/sfx.ts       Sonido 100% WebAudio sintetizado
```

Puntos de acoplamiento que hay que conocer:
- `window.__padel.getMode()` (main.ts): hook de depuración usado por los
  tests de Playwright para leer/forzar estado. No eliminarlo.
- La convención de signos derecha/revés nace en `classifySwing`
  (`dx = bola.x - jugador.x`, se voltea para CPU y para zurdos); los
  renderers la espejan con `dominantHand`. Cambiarla rompe render y drills.
- El invitado online NO simula: renderiza el estado que envía el anfitrión.

---

## 5. Flujo de trabajo y validación

```bash
npm run dev          # desarrollo (localhost:5173)
npm run typecheck    # tsc --noEmit — debe salir limpio SIEMPRE
npm run build        # vite build → dist/
npm run preview      # sirve dist/ (los tests esperan --port 4173)
npm run deploy       # publica a GitHub Pages (gh-pages branch)
                     # → https://luisecg87.github.io/padel-cam/
```

Validación usada hasta ahora (no hay suite de tests en el repo; los scripts
viven fuera): Playwright con Chromium apuntando a `vite preview`, usando
`window.__padel.getMode()` para forzar estados difíciles (p. ej. un revés) y
capturar pantalla. Patrón de regresión mínimo antes de cada commit:
1. `npm run typecheck` + `npm run build` limpios.
2. Partido real de 30-60 s por teclado sin errores JS y con marcador
   progresando.
3. Práctica y Desafíos arrancan sin errores.
4. Con `?renderer=canvas`: verificar que el chunk de three NO se descarga, y
   que sin WebGL el juego sigue en 2D.
5. Capturas móvil/escritorio de lo cambiado.

**Limitación conocida del entorno cloud**: sin webcam (los flujos de cámara
no se pueden ejercitar end-to-end) y sin GPU (el rendimiento de three.js en
software no es representativo).

## 6. Despliegue

- **GitHub Pages, automático**: cada push a `master` lanza
  `.github/workflows/deploy.yml` (typecheck + build + push forzado a
  `gh-pages`). `npm run deploy` queda solo como vía manual de emergencia.
- `.github/workflows/supabase-ping.yml` hace una consulta diaria para que el
  plan gratuito de Supabase no pause el proyecto.
  URL pública HTTPS → el modo cámara funciona ahí (getUserMedia exige HTTPS)
  y también desde móviles.
- MediaPipe descarga modelo/wasm de CDNs (jsdelivr + storage.googleapis.com)
  en runtime: entornos con red bloqueada rompen SOLO el modo cámara; el
  resto del juego funciona offline tras cargar.
