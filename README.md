# Mar de Calaveras — Mundo abierto PBR

Aventura pirata 3D construida con el motor `engine.js` incluido en `game-creator.zip`. El `engine.js` de este proyecto se conserva sin modificaciones respecto al starter.

## Contenido
- Océano y materiales principales con mapas PBR tileables: base color/albedo, normal, roughness y AO; el set metálico también incluye metalness.
- Conjuntos PBR originales en `assets/pbr/` (WebP 512×512) y un módulo `pbr-textures.js` que los embebe como data URIs para el HTML autónomo.
- Madera para casco/cubierta, piedra para rocas/ruinas, arena para islas, lona para velas/ropa, cuero para botas y metal para herrajes/cañones/espada.
- Mundo procedural por sectores deterministas con streaming, persistencia de cofres/cuevas, culling por distancia y LOD de islas.
- Misiones, recompensas, mejoras cosméticas del barco, contratación y asignación de tripulación, abordajes, captura, reliquias y exploración submarina.
- Interfaz táctil con joystick, controles de acción y barra de inventario.

## Ejecutar versión modular
Sirve el directorio con un servidor local (los módulos ES no se cargan de forma fiable desde `file://`):

```bash
python3 -m http.server 8000
```

Abre `http://localhost:8000/`. La página carga Three.js 0.170.0 desde jsDelivr.

## Android
Usa `Mar_de_Calaveras_vista_previa_Android.html`, que incluye el motor, los mapas PBR y el juego en un único módulo ES inline. Usa una importación ES directa de Three.js 0.170.0 desde jsDelivr, por lo que necesita internet. Abre el HTML con Chrome actualizado. WhatsApp puede mostrar una vista previa que no ejecuta módulos JavaScript; descarga el archivo y ábrelo desde Mis archivos con Chrome. Consulta ABRIR_MAR_DE_CALAVERAS_DESDE_WHATSAPP.txt.

## Materiales PBR
`assets/pbr/` contiene mapas WebP tileables de 512×512. `pbr-textures.js` los embebe para el HTML standalone. Base color se interpreta en sRGB; normal/roughness/AO/metalness en espacio lineal. Todos los materiales pasan por `world.material()` para conservar iluminación compartida y bruma del motor.

## Controles
WASD o joystick para moverte · arrastrar/ratón para mirar · E interactuar/timón · J saltar/abordar · 1 espada · F atacar · Espacio cañones · M/Q encargos · H/+ contratar · G asignar funciones · C/⚓ personalizar · R reparar/mejorar · P pausa.

## Verificación
Se validó la sintaxis JS del juego y el paquete PBR, la sintaxis del bundle inline, las referencias de archivos y la integridad de los ZIP. Las capturas de `shoot.py` no se pudieron completar porque el entorno bloqueó la navegación local `127.0.0.1`; no se afirma una prueba gráfica ni FPS en teléfono Android.
