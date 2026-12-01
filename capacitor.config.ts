import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Configuración de la APK.
 *
 * `server.url` hace que la app cargue la misma web desplegada en vez de
 * llevar una copia adentro. Es deliberado: la alternativa (empaquetar los
 * archivos en la APK) obligaría a recompilar e instalar de nuevo en cada
 * teléfono por cada cambio de la interfaz. Así se despliega una vez y todos
 * los teléfonos quedan actualizados.
 *
 * No queda sin red: el service worker del sitio funciona igual dentro del
 * WebView de Android, así que el arranque sale de la caché y solo los datos
 * necesitan conexión.
 */
const config: CapacitorConfig = {
  appId: 'cl.taller41.gespro',
  appName: 'GestProyectos',
  // Exigido por el CLI aunque con server.url no se use para la navegación.
  // Apunta a dist/ porque es lo que genera el build; la carpeta www/ de la
  // version anterior ya no existe.
  webDir: 'dist',
  server: {
    url: 'https://gespro-xi.vercel.app',
    // Solo https: la sesión viaja en la cabecera Authorization y en texto
    // plano cualquiera en la misma red podría leerla.
    cleartext: false,
  },
  android: {
    backgroundColor: '#1F232B',
  },
};

export default config;
