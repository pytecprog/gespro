/**
 * Los dos endpoints que no hablan con la base, sino con internet.
 *
 * El resto de la API es despacho a funciones de Postgres (ver RUTAS en
 * api/[...ruta].ts). Estos dos no pueden serlo: una funcion de Postgres no
 * hace peticiones HTTP salientes, asi que la logica se queda en TypeScript.
 */

/** Indicador economico con su valor anterior, para calcular la variacion. */
export type Indicador = { valor: number; valor_ant: number | null };

const INDICADORES = ['uf', 'utm', 'uta', 'sueldo_minimo'] as const;

/**
 * Un indicador desde mindicador.cl.
 *
 * Se intenta primero la URL con año porque devuelve la serie completa (y con
 * ella el valor anterior, que es lo que permite mostrar la variacion); la URL
 * sin año devuelve menos puntos. Si ninguna responde se devuelve null y el
 * frontend muestra ese indicador vacio, igual que antes.
 */
async function traerIndicador(codigo: string): Promise<Indicador | null> {
  const anio = new Date().getFullYear();
  const urls = [
    `https://mindicador.cl/api/${codigo}/${anio}`,
    `https://mindicador.cl/api/${codigo}`,
  ];

  for (const url of urls) {
    try {
      // Sin timeout, un mindicador.cl lento colgaria la funcion entera.
      const r = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) continue;

      const data = (await r.json()) as { serie?: { valor: number }[] };
      const serie = data.serie;
      if (!Array.isArray(serie) || serie.length === 0) continue;

      return {
        valor: Number(serie[0].valor),
        valor_ant: serie[1] !== undefined ? Number(serie[1].valor) : null,
      };
    } catch {
      // Timeout, DNS o JSON invalido: se prueba la siguiente URL.
    }
  }
  return null;
}

/**
 * Los cuatro indicadores. Se piden en paralelo: en serie serian cuatro
 * viajes a Chile encadenados (y hasta 40 s con los timeouts).
 */
export async function indicadores(): Promise<Record<string, Indicador | {}>> {
  const valores = await Promise.all(INDICADORES.map((c) => traerIndicador(c)));
  const salida: Record<string, Indicador | {}> = {};
  INDICADORES.forEach((codigo, i) => {
    // {} y no null: el frontend ya distinguia "sin datos" por objeto vacio.
    salida[codigo] = valores[i] ?? {};
  });
  return salida;
}

const PROMPT = (url: string) =>
  `Tengo este link: ${url}. Genera un resumen conciso en español (máximo 150 ` +
  `palabras) del contenido. Si es un video de YouTube, describe de qué trata, ` +
  `qué técnicas o materiales menciona, y por qué sería útil para un taller de ` +
  `fabricación overland/mobiliario. Si no puedes acceder al contenido, indica ` +
  `brevemente qué tipo de recurso parece ser basándote en la URL y el título ` +
  `si está en ella.`;

export type ResumenIa =
  | { ok: true; resumen: string }
  | { ok: false; error: string; status: number };

/**
 * Resumen de una referencia con Claude.
 *
 * Cambio de fondo respecto al PHP: se declara la herramienta web_fetch, asi
 * que el modelo lee la pagina de verdad. Antes solo recibia la URL como texto
 * y el propio prompt admitia "si no puedes acceder al contenido...", que era
 * siempre el caso: los resumenes salian adivinados desde la URL.
 */
export async function resumenIa(urlCruda: string): Promise<ResumenIa> {
  const url = urlCruda.trim();
  if (!url) return { ok: false, error: 'URL requerida', status: 400 };

  let destino: URL;
  try {
    destino = new URL(url);
  } catch {
    return { ok: false, error: 'URL no válida', status: 400 };
  }
  // El PHP aceptaba cualquier esquema que pasara FILTER_VALIDATE_URL. Aqui se
  // limita a http(s): file:// o data: no tienen sentido y no se le pasan a la
  // herramienta de fetch.
  if (destino.protocol !== 'http:' && destino.protocol !== 'https:') {
    return { ok: false, error: 'URL no válida', status: 400 };
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return {
      ok: false,
      error: 'Resumen con IA no configurado: falta ANTHROPIC_API_KEY.',
      status: 503,
    };
  }

  // Import dinamico: el SDK solo se carga en la unica accion que lo usa, no
  // en cada arranque en frio de toda la API.
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const cliente = new Anthropic();

  try {
    const r = await cliente.beta.messages.create({
      model: 'claude-sonnet-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      // Si un clasificador de seguridad declina la peticion, se reintenta
      // sola en otro modelo en vez de dejar la funcion muerta.
      fallbacks: 'default',
      tools: [{ type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 3 }],
      messages: [{ role: 'user', content: PROMPT(url) }],
    });

    if (r.stop_reason === 'refusal') {
      return {
        ok: false,
        error: 'El servicio de IA declinó resumir este contenido.',
        status: 422,
      };
    }

    const texto = r.content
      .filter((b): b is typeof b & { type: 'text'; text: string } => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();

    return { ok: true, resumen: texto || 'No se pudo generar el resumen.' };
  } catch (e) {
    // El detalle va a los logs de Vercel; al cliente solo el mensaje generico,
    // que es lo que hacia el error_log() del PHP.
    console.error('[GESPRO] fallo al resumir con IA', e);
    return { ok: false, error: 'Error del servicio de IA', status: 502 };
  }
}
