# Arcade FX Generator

[English](README.md) · **Español**

Crea efectos de sonido y música para juegos en el navegador, con solo unos pocos controles, y expórtalos listos para [Phaser](https://phaser.io).

![Pestaña Efectos: un botón por cada tipo de sonido, la forma de onda y el banco de sonidos](docs/effects.png)

- **21 tipos de efecto:** coin, 1up, jump, hurt, explosion, power-up… Cada pulsación da una variante nueva.
- **Música con cinco parámetros:** ánimo, tempo, energía, variación y compases. El resultado es un loop de cuatro pistas que puedes editar.
- **Exportación para juegos:** MP3, OGG o WAV, con audio sprite, JSON y código para copiar.
- **Sin cuentas ni servidor:** el sonido se calcula en la propia página y tus proyectos se guardan en tu navegador.

## Arrancar

Hace falta [Node.js](https://nodejs.org) 22.18 o posterior.

```sh
npm install
npm run dev
```

La app queda en http://localhost:5180.

## Cómo se usa

### Efectos

Pulsa un tipo de sonido hasta que salga uno que te guste. «Mutar» cambia un poco el que ya hay. Para afinar están la onda y seis controles: tono, deslizamiento, duración, salto, vibrato y brillo.

### Música

![Pestaña Música: rejilla de notas, instrumento de cada pista y los cinco parámetros](docs/music.png)

- **Ánimo:** alegre, épico, tenso, misterioso o triste.
- **Instrumentos:** cada pista usa el sonido de 8 bits que va con el ánimo u otros doce, de la flauta a la guitarra. Hay cuatro baterías.
- **Rejilla:** se puede editar y solo ofrece notas de la escala, así que nada desafina.
- **Bloquear una pista:** no cambia al generar otra versión.

### Phaser

![Pestaña Phaser: mini-juego de prueba, el sonido de cada acción y el código para copiar](docs/phaser.png)

Un mini-juego que carga el mismo audio sprite que se exporta, para oír cada sonido en su momento.

### Guardar y compartir

- **Banco:** los sonidos se guardan por proyecto. El nombre de cada uno es la clave que se usa en el código del juego.
- **Copia de seguridad:** todo se guarda en este navegador. Para llevar un proyecto a otro ordenador, o tenerlo a salvo, usa ⋯ › «Guardar una copia» y «Abrir una copia…».
- **Enlaces:** el icono de compartir da un enlace que abre ese sonido o esa música en la app. Para un proyecto entero: ⋯ › «Compartir con un enlace…». Todo va dentro del propio enlace; no se sube nada a ningún sitio.

### Teclado

| Tecla | Efectos | Música | Phaser |
| --- | --- | --- | --- |
| Espacio | Reproducir | Reproducir / parar | Saltar |
| X | Mutar | Generar otra | Disparar |
| ← → | | | Moverse |
| Ctrl+Z / Ctrl+Y | Deshacer / rehacer | Deshacer / rehacer | |

En la rejilla: flechas para moverse, Intro para poner o quitar una nota y Mayús+← → para acortarla o alargarla.

## En el juego

«Exportar para Phaser» descarga un ZIP con una carpeta `audio` que va dentro de `public/assets/`:

- `sfx.mp3` y `sfx.json`: todos los efectos en un audio sprite.
- Un MP3 por cada música, que enlaza el final con el principio sin corte.

```ts
// En preload()
this.load.audioSprite('sfx', 'assets/audio/sfx.json', 'assets/audio/sfx.mp3');
this.load.audio('musica', 'assets/audio/musica.mp3');

// Cuando tenga que sonar
this.sound.playAudioSprite('sfx', 'coin');
this.sound.play('musica', { loop: true, volume: 0.5 });
```

Funciona en Phaser 3 y 4. Phaser 3 reproduce los sonidos mono 3 dB más bajos que Phaser 4: al pasar un juego de uno a otro puede tocar ajustar `volume`.

¿No usas Phaser? «Sueltos» descarga cada sonido en su propio archivo.

### Formatos

Se elige al pie del banco y vale para todo lo que se descarga.

| Formato | Tamaño | Dónde suena |
| --- | --- | --- |
| MP3 (el que viene elegido) | Unas 7 veces menos que en WAV | En cualquier navegador |
| OGG | Parecido al MP3 | Puede fallar en iPhone y Safari |
| WAV | El mayor, sin pérdida | En cualquier navegador |

Un MP3 normal añade silencio al principio y al final, y eso descoloca los audio sprites y deja un hueco en los loops. Estos llevan apuntado qué parte es sonido, para que Web Audio (lo que usa Phaser) recorte el resto. Está comprobado muestra a muestra en Chrome y con ffmpeg, pero no se ha probado en Safari: si algo suena descolocado allí, WAV no tiene ese problema.

## Publicarla

`npm run build` deja en `dist/` una web estática que funciona en cualquier alojamiento y en cualquier carpeta. Los enlaces compartidos abren la dirección desde la que se crearon, así que créalos en la versión publicada.

Si tu servidor envía una política de seguridad de contenido (CSP), la app necesita `'wasm-unsafe-eval'` en `script-src` y `data: blob:` en `connect-src`; sin eso no hay MP3 ni OGG y la pestaña Phaser se queda muda. En Apache y LiteSpeed lo resuelve el `.htaccess` incluido, así que sube también ese archivo oculto.

## Código

Hecha con TypeScript, Vite y Phaser 4, sin framework de interfaz.

| Carpeta | Contenido |
| --- | --- |
| `src/audio` | Síntesis de efectos y música, formatos y audio sprite. Cálculo puro, sin tocar la página |
| `src/state` | Banco, borrador, historial, exportación y enlaces |
| `src/ui` | Las tres pestañas y el panel del banco |
| `src/game` | El mini-juego de la pestaña Phaser |

- **Otro tipo de efecto:** una entrada en `CATEGORIES`, su receta en `RECIPES` (`src/audio/categories.ts`) y su icono en `src/ui/icons.ts`. TypeScript avisa si falta algo.
- **Otro instrumento:** su nombre en `INSTRUMENT_IDS` y su voz en `INSTRUMENTS` (`src/audio/music/instruments.ts`). El volumen se iguala solo con el de los demás. Las baterías, igual, en `drums.ts`.
- **Otro ánimo:** `src/audio/music/moods.ts` y su icono.
- **Cambios en los datos de un sonido:** los enlaces ya repartidos tienen que seguir abriéndose. Llevan un número de versión (`src/state/link.ts`), y dos de los primeros están en los tests para comprobarlo.

`npm test` comprueba, entre otras cosas, que ningún efecto satura ni chasquea, que los instrumentos afinan, que los loops enlazan y que un enlace devuelve justo lo que se compartió. Una de las pruebas abre los archivos con ffmpeg y se salta si no está instalado.

## Licencia

El código se publica con la [licencia MIT](LICENSE).

### Componentes de terceros

Phaser, los codificadores de MP3 y OGG y las fuentes conservan sus propias licencias, recogidas en [licencias.txt](public/licencias.txt). El build copia ese aviso en `dist/`: tiene que publicarse con lo demás.
