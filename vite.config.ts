import { defineConfig } from 'vite';

export default defineConfig({
  // Rutas relativas: el build funciona en cualquier carpeta del servidor
  base: './',
  // Puerto propio para no chocar con los juegos (5173). host: true permite probar desde el móvil
  server: { host: true, port: Number(process.env.PORT) || 5180 },
  // Se usa por primera vez al exportar: preparado de antemano, Vite no recarga la página a medias
  optimizeDeps: { include: ['wasm-media-encoders'] },
  // Los workers también cargan módulos bajo demanda
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // Phaser pesa más de 1 MB, pero solo se descarga al abrir su pestaña
    chunkSizeWarningLimit: 2000,
  },
});
