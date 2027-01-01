# Mar de Calaveras — Mundo abierto PBR

Aventura pirata 3D de mundo abierto construida con Three.js. El motor `engine.js` está adaptado al proyecto e incluye render HDR, antialiasing por MSAA/FXAA, cielo procedural volumétrico y ciclo dinámico de iluminación.

## Contenido
- Océano y materiales principales con mapas PBR tileables: base color/albedo, normal, roughness y AO; el set metálico también incluye metalness.
- Conjuntos PBR originales en `assets/pbr/` (WebP 512×512) y un módulo `pbr-textures.js` que los embebe como data URIs para el HTML autónomo.
- Madera para casco/cubierta, piedra para rocas/ruinas, arena para islas, lona para velas/ropa, cuero para botas y metal para herrajes/cañones/espada.
- Mundo procedural por sectores deterministas con streaming, persistencia de cofres/cuevas, culling por distancia y LOD de islas.
- Misiones, recompensas, mejoras cosméticas del barco, contratación y asignación de tripulación, abordajes, captura, reliquias y exploración submarina.
- Interfaz táctil con joystick, controles de acción y barra de inventario.
- Cielo con nubes volumétricas animadas, ciclo de ocho minutos con amanecer/atardecer, sol, luna y estrellas, y atenuación por tormenta.
- Antorcha 3D con llama por capas, mano modelada y luz puntual colocada en el origen de la llama.
- Colisiones de cubierta para el cofre y el rollo de cabo, con deslizamiento lateral del jugador.
- Puente multijugador WebSocket en Cloudflare Durable Objects. El cliente actual admite dos jugadores por sala (anfitrión + compañero).

## Ejecutar versión modular
Sirve el directorio con un servidor local (los módulos ES no se cargan de forma fiable desde `file://`):

```bash
python3 -m http.server 8000
```

Abre `http://localhost:8000/`. La página carga Three.js 0.170.0 desde jsDelivr.

## Android
Usa `Mar_de_Calaveras_vista_previa_Android.html`, sincronizado con el motor, los mapas PBR y el juego actualizados en un único módulo ES inline. Usa una importación ES directa de Three.js 0.170.0 desde jsDelivr, por lo que necesita internet. Abre el HTML con Chrome actualizado. WhatsApp puede mostrar una vista previa que no ejecuta módulos JavaScript; descarga el archivo y ábrelo desde Mis archivos con Chrome. Consulta ABRIR_MAR_DE_CALAVERAS_DESDE_WHATSAPP.txt.

## Multijugador
La página usa `/ws` en el Worker de Cloudflare. Para aplicar cambios del puente, despliega desde esta carpeta:

```bash
cd cloudflare
npx wrangler deploy
```

El cliente renderiza un solo compañero remoto, por lo que la capacidad está limitada intencionalmente a dos jugadores por sala. El modo de la sala debe coincidir entre anfitrión e invitado.

## Guardado y modo instalable
El botín, las mejoras de cañones y velas, y el estado de encargos se guardan automáticamente en el almacenamiento local del navegador. La app web incluye un manifiesto instalable y un service worker que conserva la interfaz y los módulos después de la primera carga; la primera visita requiere conexión para descargar Three.js y los recursos.

## Materiales PBR
`assets/pbr/` contiene mapas WebP tileables de 512×512. `pbr-textures.js` los embebe para el HTML standalone. Base color se interpreta en sRGB; normal/roughness/AO/metalness en espacio lineal. Todos los materiales pasan por `world.material()` para conservar iluminación compartida y bruma del motor.

## Controles
WASD o joystick para moverte · arrastrar/ratón para mirar · E interactuar/timón · J saltar/abordar · 1 espada · F atacar · Espacio cañones · M/Q encargos · H/+ contratar · G asignar funciones · C/⚓ personalizar · R reparar/mejorar · P pausa.

## Verificación
Se validó estáticamente la sintaxis JavaScript de `engine.js`, `game.js` y `cloudflare/worker.js`, y se sincronizó el módulo inline del archivo Android con las fuentes actuales. No se realizó una prueba visual real en navegador o teléfono ni se midieron FPS en este entorno. El Worker debe desplegarse por separado para habilitar el multijugador en producción.
