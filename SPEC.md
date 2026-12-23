# SPEC: Padel 3D Web Demo (1v1 vs IA)

## 1. Qué HACE (Alcance)
- Demo jugable 3D en navegador web (1 jugador humano vs 1 IA) a >= 60 FPS.
- Pista reglamentaria (20m x 10m), red central, paredes de cristal y reja metálica con rebotes físicos reales.
- Control híbrido: movimiento con `WASD` + apuntado y golpeo con ratón (`LMB` plano/potencia, `RMB` globo).
- Partido 1v1 con saque, detección de doble bote, red y marcador básico de pádel (15-30-40-Juego).

## 2. Qué NO HACE (Prohibido inventar)
- NO hay base de datos ni cuentas de usuario. (Ampliaciones aprobadas después: dobles 2vs2 contra IA y online 1vs1, ver sección 7.)
- NO hay archivos de audio. (Ampliaciones aprobadas: modelo `.glb` del jugador, efectos Effekseer y texturas propias de la pista, ver sección 8.)
- NO hay bundlers (Webpack/Vite) ni frameworks UI (React/Tailwind); solo Vanilla JS (ES Modules) + HTML/CSS mínimo.
- NO hay efectos post-procesado (Bloom, SSAO) ni `MeshPhysicalMaterial`.

## 3. Reglas Críticas & Rendimiento (>= 60 FPS)
- **Desacoplamiento:** `src/physics/` y `src/game/` NO importan `three`. Operan solo con objetos planos `{x, y, z}`.
- **Estabilidad & 60 FPS:** Clamping `dt = Math.min(rawDt, 0.05)` + 4 sub-steps físicos por frame. `setPixelRatio(Math.min(devicePixelRatio, 2))`. Solo pelota y jugadores proyectan sombra (`shadow.mapSize` max `1024`). Mallas estáticas con `matrixAutoUpdate = false`.
- **Ahorro de Tokens:** Lee SOLO los archivos indicados en cada tarea. Al editar archivos existentes, devuelve SOLO el bloque modificado (diff/snippet). Cero comentarios obvios.

## 4. Coordenadas & Estado Compartido
- **Ejes (Metros):** X `[-5, +5]` (ancho), Y `[0, 4]` (alto), Z `[-10, +10]` (largo). Red en `Z = 0` (alto `0.88` centro / `0.92` postes).
- **Paredes Laterales (`X = ±5`):** Cristal 4m en `|Z| ∈ [8, 10]`, Cristal 3m en `|Z| ∈ [6, 8]`, Reja 3m en `|Z| ∈ [0, 6]`. Fondos (`Z = ±10`): Cristal 4m.
- **Puertas:** hueco en la reja de cada lateral y campo, `|Z| ∈ [2.45, 3.5]`, alto `2 m` (`COURT.DOOR`). Tras botar en campo rival la bola puede salir por la puerta o por encima: el rival puede salir por la puerta y devolverla antes de que bote fuera (zona exterior hasta `|X| = 9`; `src/game/CourtBounds.js`).
- **Zonas:** Humano en `Z > 0` | IA en `Z < 0`.
- **Objeto `ball`:** `{ pos: {x, y, z}, vel: {x, y, z}, radius: 0.0335, bounces: 0, lastHitBy: 'player'|'ai'|null, active: true }`.

## 5. Contratos de Módulos
- `index.html`: Canvas full-screen + importmap Three.js + HUD mínimo.
- `src/config/constants.js`: Exporta `COURT`, `PHYSICS`, `PLAYER`, `COLORS`.
- `src/scene/CourtBuilder.js`: `class CourtBuilder { build(scene) }`
- `src/scene/BallMesh.js`: `class BallMesh { constructor(scene); update(pos) }`
- `src/scene/PlayerMesh.js`: `class PlayerMesh { static preload(); constructor(scene, color, showAimMarker); update(pos, aimPos, swingProgress, charge, shotSide, shotType) }`
- `src/physics/PhysicsEngine.js`: `stepBall(ball, dt)` -> ejecuta 4 sub-steps, muta `ball` y retorna array de eventos `['floor'|'glass'|'fence'|'net']`.
- `src/entities/Player.js`: `class Player` (`pos: {x, y, z}`) -> `update(dt, input, ball)` con `input = { moveX, moveZ, aimX, aimZ, hitType: 'flat'|'lob', isCharging, releaseHit }`. Retorna `true` si golpea.
- `src/entities/AIController.js`: `class AIController` (`pos: {x, y, z}`) -> `update(dt, ball)` predice trayectoria y golpea en `Z < 0`. Retorna `true` si golpea.
- `src/game/MatchManager.js`: `class MatchManager` -> `update(ball, physEvents, playerHit, aiHit)` gestiona `state` (`SERVE`, `RALLY`, `POINT_OVER`) y `score`.
- `src/main.js`: Loop principal, raycasting ratón en `Y=0` (`Z < 0`), cámara trasera (`pos: {x: 0, y: 5.5, z: 14.5}`, `lookAt: {x: 0, y: 0.8, z: -1}`) con seguimiento `lerp` en `X` (30%) y toggle tecla `C` a `OrbitControls`.

## 6. Progreso & Criterios de Aceptación
- [x] **Capa 1 (Escenario):** Pista 3D completa visible, sin errores en consola, cámara orbitando fluida a >= 60 FPS.
- [x] **Capa 2 (Físicas):** Tecla `R` lanza bola de prueba; bota en suelo, rebota en cristal (predecible) y reja (irregular) sin atravesar mallas.
- [x] **Capa 3 (Jugador):** `WASD` mueve al jugador sin salir de su campo (`Z > 0`); clic ratón golpea la bola hacia la retícula en pista rival.
- [x] **Capa 4 (IA):** La IA intercepta bolas en `Z < 0` y las devuelve al campo humano permitiendo peloteo continuo.
- [x] **Capa 5 (Partido):** Saque funcional, detección de doble bote/red y marcador actualizándose en pantalla.

## 7. Modo online 1vs1 y 2vs2 (ampliación)
- `server/server.js` (Node + `ws`, `npm start`, puerto `PORT` o 3000): conexiones, mensajes y `/health` para despertar el servidor. Nada de lo que mande un navegador puede cerrarlo. `server/Room.js`: salas privadas con código de 4 letras (máximo 500). `server/OnlineMatch.js`: partido autoritativo a 60 Hz que reutiliza `src/physics`, `src/entities` y `src/game` sin cambios de reglas. Fotos del estado a 30 Hz. También sirve el juego para probar en `http://localhost:3000`. `LAG_MS` simula retardo.
- Puestos `p0`/`p1` (equipo Rojo, `player`, Z > 0) y `a0`/`a1` (Azul, `ai`, Z < 0). Los de Azul juegan con `src/entities/MirroredPlayer.js`: ven la pista girada 180° y sus controles llegan ya en su sistema. Sala de hasta 4: el anfitrión elige 1vs1 o 2vs2, completar con bots (huecos con `AIController`/`MirroredAI` y `TeamCoordinator`) y empieza; cada uno puede cambiar de equipo. Si alguien sale en dobles le sustituye un bot; en 1vs1 termina la partida. Si sale el anfitrión, la sala pasa a otro. Cada jugador pone su nombre (se guarda en `localStorage`, el servidor lo limpia, máximo 16 letras, sin repetidos ni "Bot"; sin nombre queda "Jugador N"); se ve en la sala, el marcador, los saques, los golpes y encima de cada jugador.
- **Volver tras un corte:** cada persona tiene una clave de su sitio (`key`, solo la conoce su navegador, en `sessionStorage`/`localStorage` `padel.sala`). Si se le corta la conexión, recarga o bloquea el móvil, el servidor le guarda el sitio 2 min (`KEEP_MS`) y el juego vuelve solo. Jugando, está ausente quien lleva 5 s (`AWAY_MS`) sin mandar controles. En 1vs1 la partida se para, el otro ve la cuenta atrás y al volver se repite el punto; en 2vs2 juega un bot por él hasta que vuelva, sin plazo mientras quede alguien.
- **Saque:** online hay 20 s para sacar (`SERVE_LIMIT`, los del reglamento); los últimos 10 se ven en el rótulo y al acabarse saca solo. Contra la IA no hay límite.
- Cliente: `src/net/NetClient.js` (dirección del servidor `ONLINE_SERVER` o `?server=`; da la conexión por perdida a los 6 s sin noticias), `src/net/OnlineLobby.js` (pantalla de carga mientras despierta Render, crear/unirse, enlace `?sala=ABCD`, volver a la partida), `src/net/OnlineView.js` (predicción del propio movimiento con corrección, bola adelantada en tu campo y suavizada, rival interpolado).
- Despliegue: `render.yaml` (Render, plan gratis). El juego puede seguir en GitHub Pages.

## 8. Gráficos (ampliación)
- [x] **Paso 6 (Jugadores 3D):** `assets/modelos/jugador.glb` (≈85 KB) con esqueleto, pala en la mano derecha y clips `parado_*`, `carrera_*` (piernas y tronco por separado) y `golpe_forehand|backhand|bandeja|smash`. Se genera con `tools/modelos/build-jugador.mjs` (`cd tools/modelos && npm i && npm run build`) y se comprime con meshoptimizer (`EXT_meshopt_compression` + cuantizado). `PlayerMesh` lo carga una vez con `GLTFLoader` + `MeshoptDecoder`, lo clona con `SkeletonUtils` y lo anima con `AnimationMixer` (el golpe sigue al progreso del swing; la carrera, a la velocidad). La camiseta se tiñe con el color de cada jugador. Si el modelo no carga se usa el muñeco de piezas (`src/scene/BasicPlayerMesh.js`).
- [x] **Paso 7 (Impactos):** `src/scene/Impacts.js` reúne efectos y sonidos de golpe de pala, bote, cristal, reja y red. Efectos con Effekseer (`src/scene/ImpactEffects.js`, runtime MIT en `assets/effekseer`, efectos CC0 en `assets/efectos`), que se descarga después de abrir la página; si no carga, el juego sigue sin efectos. Sonidos sintetizados con Web Audio (`src/audio/ImpactSounds.js`, sin archivos), con volumen por fuerza y distancia y panorama izquierda/derecha; `M` o el botón del menú de pausa los quita o pone (se guarda en `localStorage` `padel.sonido`). Online, el servidor manda los impactos en cada foto (`fx: [[tipo, x, y, z, velocidad]]`, tipos `floor|glass|fence|net|serve`).
- [x] **Paso 8 (Texturas e iluminación):** texturas propias en `assets/texturas` (césped azul con arena y relieve, reja electrosoldada con transparencia, marcas del cristal, hormigón exterior), generadas con `tools/texturas/generar_texturas.py` (≈130 KB, se cargan en segundo plano). Red y reja ya no son alambre de malla 3D sino planos con textura. `src/scene/CourtLights.js`: 4 torres de focos (SpotLight sin sombras), luz de cielo/suelo y entorno `RoomEnvironment` para reflejos de cristal y metal; tono ACES. Solo la luz principal proyecta sombras.
- [x] **Pabellón:** `src/scene/Arena.js` rodea la pista con una nave cubierta (techo con cerchas y paneles de luz), gradas en los cuatro lados con público instanciado y vallas de publicidad con nombres inventados (texto en `CanvasTexture`, sin imágenes). Todo estático, sin sombras y en pocas llamadas de dibujo. Los focos de `CourtLights.js` cuelgan del techo; la cámara libre (C) se aleja como mucho 22 m para no salir de la nave.
- [x] **Paso 9 (Controles táctiles):** `src/input/TouchControls.js` se activa en pantallas táctiles (o con el primer toque) y se oculta al usar un ratón. Mitad izquierda: joystick flotante (aparece donde pones el pulgar, analógico, con zona muerta). Derecha: botón GOLPE (mantener = cargar, soltar = golpear; tocarlo saca), GLOBO y los pequeños DEJADA y PARED (contrapared). Al soltar, deslizar el dedo apunta (izquierda/derecha y fondo/corto); sin deslizar apunta cruzado y profundo. Derecha, revés, bandeja y remate salen solos como con el ratón. Botón de pausa, vibración corta al golpear, pantalla completa y horizontal al empezar (donde el navegador lo permite) y aviso de girar el móvil (pausa) en vertical. Menús compactos en pantallas bajas. En móviles la resolución máxima baja a 1,5× para ir fluido. Funciona igual contra la IA, en dobles y online (envía el mismo `input` que el teclado y el ratón).
