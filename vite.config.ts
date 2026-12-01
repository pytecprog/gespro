import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

/**
 * Vite y no Next.js: api/[...ruta].ts usa la firma Node (req, res) a
 * proposito —su cabecera documenta que con la firma web Vercel entrega
 * req.url relativo y new URL() lanza ERR_INVALID_URL—, asi que el backend
 * verificado en produccion queda intacto. El despliegue es "assets
 * estaticos + 1 funcion", que cabe de sobra en el limite de 12 del plan
 * Hobby.
 *
 * El proxy de desarrollo apunta a la API desplegada: las claves
 * SUPABASE_SERVICE_ROLE_KEY y JWT_SECRET viven solo en el entorno de Vercel
 * y no deben bajar a esta maquina. Se desarrolla la interfaz contra la API
 * real sin tener los secretos aqui.
 */
const API_REMOTA = process.env.GESPRO_API ?? 'https://gespro-xi.vercel.app';

export default defineConfig({
  plugins: [react(), tailwind()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: API_REMOTA, changeOrigin: true, secure: true },
    },
  },
  build: {
    // El presupuesto de la seccion 5: JS inicial <= 150 KB gzip. Vite avisa
    // en bruto, asi que el umbral va holgado y la medida real se hace sobre
    // el .gz del bundle de arranque.
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        // Las dependencias cambian poco: en su propio chunk se cachean entre
        // despliegues en vez de invalidarse con cada cambio de la app.
        //
        // Funcion y no la forma {vendor: [...]}: esa lista casa el
        // especificador exacto, asi que react-dom/client —que es lo que
        // importa main.tsx— se quedaba fuera y acababa en el chunk de la
        // aplicacion. Medido: vendor pasa de 50 a ~190 KB en bruto.
        manualChunks(id) {
          if (id.includes('node_modules')) return 'vendor';
          return undefined;
        },
      },
    },
  },
});
