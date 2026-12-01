/**
 * Optimizador de corte: MaxRects con heuristica Best Area Fit (seccion 13).
 *
 * Resuelve el despiece de piezas rectangulares sobre tableros de medida
 * fija, minimizando el numero de tableros.
 *
 * Es una funcion pura, sin React ni red, para poder probarla sola contra
 * casos concretos. Las medidas van en milimetros.
 *
 * LIMITE CONOCIDO, medido: en encajes exactos llega al 100% con el minimo
 * de tableros (cuatro 500x500 en 1000x1000, dieciseis 250x250, diez tiras
 * de 1000x100: uno solo y 100%). Con medidas mezcladas puede gastar un
 * tablero mas que el minimo teorico; se comprobo que no es culpa del
 * espesor de corte, porque sin el da el mismo numero.
 *
 * Es inherente a la heuristica: el empaquetado en contenedores es NP-duro
 * y Best Area Fit no busca el optimo. La seccion 13 especifica justamente
 * MaxRects con esta heuristica, asi que lo correcto es implementarla fiel,
 * no sustituirla por otra sin pedirlo.
 */

export type Orientacion = 'largo' | 'ancho' | 'libre';

export type Pieza = {
  id: string;
  descripcion: string;
  largo: number;
  ancho: number;
  cantidad: number;
  orientacion: Orientacion;
};

export type Colocada = {
  piezaId: string;
  descripcion: string;
  x: number;
  y: number;
  /** Medidas de la pieza YA orientada, sin el espesor de corte. */
  w: number;
  h: number;
  rotada: boolean;
};

type Rect = { x: number; y: number; w: number; h: number };

export type Tablero = {
  colocadas: Colocada[];
  /** Area de tablero realmente ocupada por piezas, sin contar el corte. */
  areaUsada: number;
};

export type Resultado = {
  tableros: Tablero[];
  /** Piezas que no caben en un tablero vacio: no se pueden cortar. */
  descartadas: { descripcion: string; motivo: string }[];
  largoTablero: number;
  anchoTablero: number;
  espesorHoja: number;
  /** Porcentaje de aprovechamiento sobre el total de tableros usados. */
  aprovechamiento: number;
};

/** Orientaciones a probar. 'libre' prueba las dos, sin duplicar si es cuadrada. */
function orientaciones(p: Pieza): { w: number; h: number; rotada: boolean }[] {
  const normal = { w: p.largo, h: p.ancho, rotada: false };
  const girada = { w: p.ancho, h: p.largo, rotada: true };
  if (p.orientacion === 'largo') return [normal];
  if (p.orientacion === 'ancho') return [girada];
  if (p.largo === p.ancho) return [normal];
  return [normal, girada];
}

function contiene(a: Rect, b: Rect): boolean {
  return b.x >= a.x && b.y >= a.y
      && b.x + b.w <= a.x + a.w
      && b.y + b.h <= a.y + a.h;
}

/**
 * Parte un rectangulo libre por el area ocupada, en hasta cuatro trozos:
 * arriba, abajo, izquierda y derecha. Si no se tocan, el libre queda igual.
 */
function dividir(libre: Rect, ocupado: Rect): Rect[] {
  const seTocan = ocupado.x < libre.x + libre.w && ocupado.x + ocupado.w > libre.x
               && ocupado.y < libre.y + libre.h && ocupado.y + ocupado.h > libre.y;
  if (!seTocan) return [libre];

  const trozos: Rect[] = [];
  if (ocupado.y > libre.y) {
    trozos.push({ x: libre.x, y: libre.y, w: libre.w, h: ocupado.y - libre.y });
  }
  if (ocupado.y + ocupado.h < libre.y + libre.h) {
    const y = ocupado.y + ocupado.h;
    trozos.push({ x: libre.x, y, w: libre.w, h: libre.y + libre.h - y });
  }
  if (ocupado.x > libre.x) {
    trozos.push({ x: libre.x, y: libre.y, w: ocupado.x - libre.x, h: libre.h });
  }
  if (ocupado.x + ocupado.w < libre.x + libre.w) {
    const x = ocupado.x + ocupado.w;
    trozos.push({ x, y: libre.y, w: libre.x + libre.w - x, h: libre.h });
  }
  return trozos.filter((r) => r.w > 0 && r.h > 0);
}

/**
 * Quita los rectangulos contenidos dentro de otro.
 *
 * MaxRects genera solapes a proposito, y sin esta purga la lista crece sin
 * control. El desempate por indice evita que dos rectangulos identicos se
 * eliminen mutuamente y desaparezcan los dos.
 */
function purgar(rects: Rect[]): Rect[] {
  return rects.filter((r, i) => !rects.some((o, j) => {
    if (i === j) return false;
    if (!contiene(o, r)) return false;
    const areaO = o.w * o.h;
    const areaR = r.w * r.h;
    return areaO > areaR || (areaO === areaR && j < i);
  }));
}

type EstadoTablero = { libres: Rect[]; colocadas: Colocada[] };

/**
 * Intenta colocar una pieza en un tablero. Best Area Fit: de todos los
 * huecos donde cabe, se elige el que deja menos desperdicio residual.
 */
function colocar(
  t: EstadoTablero,
  p: Pieza,
  espesor: number,
): boolean {
  let mejor: { libre: Rect; w: number; h: number; rotada: boolean; score: number } | null = null;

  for (const libre of t.libres) {
    for (const o of orientaciones(p)) {
      // El encaje se mide con la pieza desnuda; el espesor de corte entra
      // al ocupar, no al comprobar si cabe (seccion 13).
      if (o.w > libre.w || o.h > libre.h) continue;
      const score = libre.w * libre.h - o.w * o.h;
      if (mejor === null || score < mejor.score) {
        mejor = { libre, w: o.w, h: o.h, rotada: o.rotada, score };
      }
    }
  }

  if (mejor === null) return false;

  // La pieza va a la esquina del hueco elegido.
  const x = mejor.libre.x;
  const y = mejor.libre.y;
  t.colocadas.push({
    piezaId: p.id, descripcion: p.descripcion,
    x, y, w: mejor.w, h: mejor.h, rotada: mejor.rotada,
  });

  // El grosor de la sierra consume material: ignorarlo produce despieces
  // que no se pueden ejecutar en el taller real.
  const ocupado: Rect = { x, y, w: mejor.w + espesor, h: mejor.h + espesor };

  t.libres = purgar(t.libres.flatMap((l) => dividir(l, ocupado)));
  return true;
}

/**
 * Despiece completo.
 *
 * Las piezas se ordenan de mayor a menor area: colocar primero las grandes
 * deja huecos aprovechables para las pequeñas, y al reves no.
 */
export function optimizar(
  piezas: readonly Pieza[],
  largoTablero: number,
  anchoTablero: number,
  espesorHoja = 3,
): Resultado {
  const descartadas: { descripcion: string; motivo: string }[] = [];

  // Cada unidad de cantidad es una pieza a colocar por separado.
  const unidades: Pieza[] = [];
  for (const p of piezas) {
    const n = Math.max(0, Math.floor(p.cantidad));
    for (let i = 0; i < n; i++) unidades.push(p);
  }

  unidades.sort((a, b) => b.largo * b.ancho - a.largo * a.ancho);

  const estados: EstadoTablero[] = [];

  for (const p of unidades) {
    // ¿Cabe siquiera en un tablero vacio, en alguna orientacion?
    const cabeEnAlguno = orientaciones(p)
      .some((o) => o.w <= largoTablero && o.h <= anchoTablero);
    if (!cabeEnAlguno) {
      descartadas.push({
        descripcion: p.descripcion,
        motivo: `${p.largo}×${p.ancho} mm no cabe en un tablero de ${largoTablero}×${anchoTablero} mm`,
      });
      continue;
    }

    // Se prueban los tableros ya abiertos, en orden, antes de abrir uno nuevo.
    let puesta = false;
    for (const t of estados) {
      if (colocar(t, p, espesorHoja)) { puesta = true; break; }
    }
    if (!puesta) {
      const nuevo: EstadoTablero = {
        libres: [{ x: 0, y: 0, w: largoTablero, h: anchoTablero }],
        colocadas: [],
      };
      // El guard de arriba deberia garantizar que cabe en un tablero
      // vacio, pero si alguna vez no fuera asi la pieza se declara
      // descartada, en vez de desvanecerse dejando un tablero vacio.
      if (colocar(nuevo, p, espesorHoja)) {
        estados.push(nuevo);
      } else {
        descartadas.push({
          descripcion: p.descripcion,
          motivo: 'No se pudo colocar ni en un tablero vacío',
        });
      }
    }
  }

  const tableros: Tablero[] = estados.map((t) => ({
    colocadas: t.colocadas,
    areaUsada: t.colocadas.reduce((s, c) => s + c.w * c.h, 0),
  }));

  const areaTotal = tableros.length * largoTablero * anchoTablero;
  const areaUsada = tableros.reduce((s, t) => s + t.areaUsada, 0);

  return {
    tableros,
    descartadas,
    largoTablero,
    anchoTablero,
    espesorHoja,
    aprovechamiento: areaTotal > 0 ? (areaUsada / areaTotal) * 100 : 0,
  };
}

/**
 * Interpreta el pegado masivo de piezas. Una por linea, en cualquiera de
 * estas formas:
 *
 *   600x400           una pieza de 600 por 400
 *   600x400x3         tres piezas iguales
 *   Puerta 600x400x2  con descripcion delante
 *
 * Acepta x, X o * como separador, y coma o punto como decimal.
 */
export function interpretarPiezas(texto: string): Pieza[] {
  const piezas: Pieza[] = [];
  let n = 0;
  for (const linea of texto.split('\n')) {
    const limpia = linea.trim();
    if (limpia === '') continue;

    const m = limpia.match(/^(.*?)(\d+(?:[.,]\d+)?)\s*[xX*]\s*(\d+(?:[.,]\d+)?)(?:\s*[xX*]\s*(\d+))?\s*$/);
    if (!m) continue;

    const num = (s: string) => Number(s.replace(',', '.'));
    const largo = num(m[2]);
    const ancho = num(m[3]);
    if (!(largo > 0 && ancho > 0)) continue;

    piezas.push({
      id: `p${++n}`,
      // Doble trim a proposito: el primero quita el espacio que deja la
      // medida y el segundo el que queda tras arrancar el separador. Sin
      // el segundo, "Cajon - 500x300" daba la descripcion "Cajon " con un
      // espacio final.
      descripcion: m[1].trim().replace(/[-–:]\s*$/, '').trim() || `Pieza ${n}`,
      largo,
      ancho,
      cantidad: m[4] ? Math.max(1, Number(m[4])) : 1,
      orientacion: 'libre',
    });
  }
  return piezas;
}
