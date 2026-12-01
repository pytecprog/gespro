/**
 * Optimizador de corte (seccion 8.9 y 13).
 *
 * El algoritmo vive en lib/optimizador.ts, separado a proposito: es una
 * funcion pura y se puede probar sola contra casos concretos sin montar
 * nada. Aqui solo esta la entrada de datos, el dibujo y el guardado.
 *
 * AL GUARDAR, las columnas son piezas_json y resultado_json. La version
 * PHP insertaba en piezas, tableros y resultado —columnas que nunca
 * existieron— y por eso guardar devolvia siempre un 500 (seccion 7). Ese
 * bug esta en la lista de los que no se deben reintroducir.
 *
 * Ademas se mandan como CADENA, no como objeto: la funcion SQL las lee con
 * ->> y un objeto llegaria como [object Object].
 */
import { useMemo, useState } from 'react';
import { consultar, enviar } from '../api/cliente';
import type { Material, Proyecto } from '../api/tipos';
import { useRecurso } from '../lib/useRecurso';
import { miles, texto } from '../lib/formato';
import { hoySantiago } from '../lib/calculos';
import {
  interpretarPiezas, optimizar,
  type Orientacion, type Pieza, type Resultado,
} from '../lib/optimizador';
import { Encabezado } from '../componentes/Armazon';
import { Modal } from '../componentes/Modal';
import { CampoArea, CampoSelect, CampoTexto } from '../componentes/Campo';
import { Kpi } from '../componentes/Kpi';
import { Insignia } from '../componentes/Insignia';

const ORIENTACIONES: { valor: Orientacion; texto: string }[] = [
  { valor: 'libre', texto: 'Libre (puede girar)' },
  { valor: 'largo', texto: 'Fija' },
  { valor: 'ancho', texto: 'Girada 90°' },
];

/** Colores de relleno por pieza, estables entre tableros. */
const PALETA = ['#4c8dff', '#3fb950', '#e3b341', '#f85149', '#a371f7', '#39c5cf', '#db6d28'];

let contador = 0;
const nuevaFila = (): Pieza => ({
  id: `m${++contador}`, descripcion: '', largo: 0, ancho: 0,
  cantidad: 1, orientacion: 'libre',
});

export default function Optimizador() {
  const materiales = useRecurso(() => consultar<Material[]>('materiales', 'list'));
  const proyectos = useRecurso(() => consultar<Proyecto[]>('proyectos', 'list'));

  const [materialId, setMaterialId] = useState('');
  const [largo, setLargo] = useState(2440);
  const [ancho, setAncho] = useState(1220);
  const [espesor, setEspesor] = useState(3);
  const [piezas, setPiezas] = useState<Pieza[]>([nuevaFila()]);
  const [pegado, setPegado] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const [guardar, setGuardar] = useState<{ titulo: string; proyectoId: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const material = (materiales.datos ?? []).find((m) => String(m.id) === materialId);

  function elegirMaterial(id: string) {
    setMaterialId(id);
    const m = (materiales.datos ?? []).find((x) => String(x.id) === id);
    if (m) { setLargo(m.largo); setAncho(m.ancho); }
  }

  const validas = useMemo(
    () => piezas.filter((p) => p.largo > 0 && p.ancho > 0 && p.cantidad > 0),
    [piezas],
  );

  function ejecutar() {
    setAviso(null);
    if (validas.length === 0) { setAviso('Añade al menos una pieza con medidas.'); return; }
    if (!(largo > 0 && ancho > 0)) { setAviso('El tablero necesita largo y ancho.'); return; }
    setResultado(optimizar(validas, largo, ancho, espesor));
  }

  function actualizar(id: string, cambio: Partial<Pieza>) {
    setPiezas((ps) => ps.map((p) => (p.id === id ? { ...p, ...cambio } : p)));
  }

  function aplicarPegado() {
    const nuevas = interpretarPiezas(pegado ?? '');
    if (nuevas.length === 0) { setAviso('No se reconoció ninguna medida en el texto.'); return; }
    setPiezas((ps) => [...ps.filter((p) => p.largo > 0 && p.ancho > 0), ...nuevas]);
    setPegado(null);
    setResultado(null);
  }

  /** Plantilla descargable, en el formato que entiende el pegado masivo. */
  function descargarPlantilla() {
    const txt = [
      '# Una pieza por línea. Formatos admitidos:',
      '#   600x400           una pieza',
      '#   Puerta 700x450x3  con descripción y cantidad',
      '# Separador: x, X o *. Medidas en milímetros.',
      '',
      'Lateral 600x400x2',
      'Fondo 580x380',
      'Puerta 700x450x3',
    ].join('\n');
    const url = URL.createObjectURL(new Blob([`﻿${txt}`], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla-piezas.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function confirmarGuardado(e: React.FormEvent) {
    e.preventDefault();
    if (!guardar || !resultado) return;
    setAviso(null);
    setGuardando(true);
    try {
      await enviar('optimizaciones', 'create', {
        titulo: guardar.titulo,
        proyecto_id: guardar.proyectoId ? Number(guardar.proyectoId) : 0,
        material_id: materialId ? Number(materialId) : 0,
        material_nombre: material?.nombre ?? `${largo}×${ancho} mm`,
        largo_tablero: largo,
        ancho_tablero: ancho,
        espesor_hoja: espesor,
        tableros_necesarios: resultado.tableros.length,
        // Cadenas, no objetos: la funcion SQL las lee con ->>.
        piezas_json: JSON.stringify(validas),
        resultado_json: JSON.stringify(resultado),
      });
      setGuardar(null);
      setAviso('Optimización guardada.');
    } catch (err) {
      setAviso(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }

  const colorDe = (piezaId: string) => {
    const i = validas.findIndex((p) => p.id === piezaId);
    return PALETA[(i < 0 ? 0 : i) % PALETA.length];
  };

  return (
    <>
      <Encabezado titulo="Optimizador de corte">
        <button type="button" className="btn btn-plano" onClick={descargarPlantilla}>
          Plantilla
        </button>
        <button type="button" className="btn btn-plano" onClick={() => setPegado('')}>
          Pegado masivo
        </button>
        <button type="button" className="btn btn-primario" onClick={ejecutar}>
          Calcular
        </button>
      </Encabezado>

      {aviso && <p role="alert" className="ficha mb-4 p-3 text-sm">{aviso}</p>}

      {/* --- Tablero --- */}
      <section className="ficha mb-4 p-4">
        <h2 className="mb-3 text-base">Tablero</h2>
        <div className="rejilla-campos">
          <CampoSelect
            etiqueta="Material del catálogo" value={materialId} vacio="— Medidas a mano —"
            opciones={(materiales.datos ?? []).map((m) => ({
              valor: String(m.id), texto: `${m.nombre} · ${miles(m.largo)}×${miles(m.ancho)}`,
            }))}
            onChange={(e) => elegirMaterial(e.target.value)}
          />
          <CampoTexto etiqueta="Largo del tablero" type="number" min={1} step={1} value={largo}
            onChange={(e) => { setLargo(Number(e.target.value)); setMaterialId(''); }}
            ayuda="Milímetros" />
          <CampoTexto etiqueta="Ancho del tablero" type="number" min={1} step={1} value={ancho}
            onChange={(e) => { setAncho(Number(e.target.value)); setMaterialId(''); }}
            ayuda="Milímetros" />
          <CampoTexto etiqueta="Espesor de hoja" type="number" min={0} step="0.5" value={espesor}
            onChange={(e) => setEspesor(Number(e.target.value))}
            ayuda="Grosor de corte de la sierra; se descuenta en cada pieza" />
        </div>
      </section>

      {/* --- Piezas --- */}
      <section className="mb-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="text-base">Piezas</h2>
          <span className="text-sm text-[var(--color-texto-suave)]">
            {validas.reduce((s, p) => s + p.cantidad, 0)} unidad(es)
          </span>
          <button
            type="button" className="btn btn-plano ml-auto"
            onClick={() => setPiezas((ps) => [...ps, nuevaFila()])}
          >
            + Pieza
          </button>
        </div>

        <div className="ficha p-3">
          {piezas.map((p) => (
            <div key={p.id} className="linea-ppto">
              <CampoTexto etiqueta="Descripción" value={p.descripcion}
                onChange={(e) => actualizar(p.id, { descripcion: e.target.value })} />
              <CampoTexto etiqueta="Largo" type="number" min={0} step={1} value={p.largo || ''}
                onChange={(e) => actualizar(p.id, { largo: Number(e.target.value) })} />
              <CampoTexto etiqueta="Ancho" type="number" min={0} step={1} value={p.ancho || ''}
                onChange={(e) => actualizar(p.id, { ancho: Number(e.target.value) })} />
              <CampoTexto etiqueta="Cantidad" type="number" min={1} step={1} value={p.cantidad}
                onChange={(e) => actualizar(p.id, { cantidad: Number(e.target.value) })} />
              <CampoSelect etiqueta="Orientación" value={p.orientacion}
                opciones={ORIENTACIONES.map((o) => ({ valor: o.valor, texto: o.texto }))}
                onChange={(e) => actualizar(p.id, { orientacion: e.target.value as Orientacion })} />
              <button
                type="button" className="btn btn-peligro self-end"
                onClick={() => setPiezas((ps) => (ps.length > 1 ? ps.filter((x) => x.id !== p.id) : ps))}
              >
                Quitar
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* --- Resultado --- */}
      {resultado && (
        <section>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h2 className="text-base">Despiece</h2>
            <button
              type="button" className="btn btn-primario ml-auto"
              onClick={() => setGuardar({ titulo: `Despiece ${hoySantiago()}`, proyectoId: '' })}
              disabled={resultado.tableros.length === 0}
            >
              Guardar
            </button>
          </div>

          <div className="rejilla-kpis mb-4">
            <Kpi etiqueta="Tableros necesarios" valor={resultado.tableros.length} />
            <Kpi
              etiqueta="Aprovechamiento"
              valor={`${resultado.aprovechamiento.toFixed(1).replace('.', ',')}%`}
              tono={resultado.aprovechamiento >= 75 ? 'exito' : resultado.aprovechamiento >= 55 ? 'alerta' : 'peligro'}
              estado={resultado.aprovechamiento >= 75 ? 'Bueno' : resultado.aprovechamiento >= 55 ? 'Aceptable' : 'Bajo'}
            />
            <Kpi
              etiqueta="Piezas colocadas"
              valor={resultado.tableros.reduce((s, t) => s + t.colocadas.length, 0)}
            />
            {resultado.descartadas.length > 0 && (
              <Kpi
                etiqueta="No caben" valor={resultado.descartadas.length}
                tono="peligro" estado="Revisar"
              />
            )}
          </div>

          {resultado.descartadas.length > 0 && (
            <div className="ficha mb-4 p-3">
              <p className="m-0 mb-1 text-sm font-medium text-[var(--color-peligro)]">
                <span aria-hidden="true">⚠ </span>Piezas que no caben en este tablero
              </p>
              <ul className="m-0 list-none p-0 text-sm text-[var(--color-texto-suave)]">
                {resultado.descartadas.map((d, i) => (
                  <li key={i}>{d.descripcion}: {d.motivo}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-col gap-4">
            {resultado.tableros.map((t, i) => (
              <figure key={i} className="ficha m-0 p-3">
                <figcaption className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                  <strong>Tablero {i + 1}</strong>
                  <span className="text-[var(--color-texto-suave)]">
                    {t.colocadas.length} pieza(s)
                  </span>
                  <Insignia tono="neutro">
                    {((t.areaUsada / (largo * ancho)) * 100).toFixed(0)}% usado
                  </Insignia>
                </figcaption>
                {/* El viewBox son las medidas reales del tablero, asi que el
                    dibujo escala solo y nunca desborda su contenedor. */}
                <svg
                  viewBox={`0 0 ${largo} ${ancho}`}
                  className="tablero-svg"
                  role="img"
                  aria-label={`Tablero ${i + 1} con ${t.colocadas.length} piezas`}
                >
                  <rect x={0} y={0} width={largo} height={ancho}
                    fill="var(--color-fondo)" stroke="var(--color-borde)" strokeWidth={4} />
                  {t.colocadas.map((c, j) => (
                    <g key={j}>
                      <rect
                        x={c.x} y={c.y} width={c.w} height={c.h}
                        fill={colorDe(c.piezaId)} fillOpacity={0.35}
                        stroke={colorDe(c.piezaId)} strokeWidth={3}
                      />
                      <text
                        x={c.x + c.w / 2} y={c.y + c.h / 2}
                        textAnchor="middle" dominantBaseline="middle"
                        fill="var(--color-texto)"
                        fontSize={Math.max(28, Math.min(c.w, c.h) / 5)}
                      >
                        {c.w}×{c.h}{c.rotada ? ' ↻' : ''}
                      </text>
                    </g>
                  ))}
                </svg>
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* --- Pegado masivo --- */}
      <Modal
        titulo="Pegado masivo de piezas" abierto={pegado !== null} onCerrar={() => setPegado(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setPegado(null)}>Cancelar</button>
            <button type="button" className="btn btn-primario" onClick={aplicarPegado}>
              Añadir {interpretarPiezas(pegado ?? '').length} pieza(s)
            </button>
          </>
        }
      >
        <CampoArea
          etiqueta="Una pieza por línea" value={pegado ?? ''} rows={10}
          onChange={(e) => setPegado(e.target.value)}
          ayuda="600x400 · Puerta 700x450x3 · separador x, X o *"
        />
      </Modal>

      {/* --- Guardar --- */}
      <Modal
        titulo="Guardar optimización" abierto={guardar !== null} onCerrar={() => setGuardar(null)}
        pie={
          <>
            <button type="button" className="btn btn-plano" onClick={() => setGuardar(null)}>Cancelar</button>
            <button type="submit" form="form-opt" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        }
      >
        {guardar && (
          <form id="form-opt" onSubmit={confirmarGuardado} className="rejilla-campos">
            <CampoTexto etiqueta="Título" requerido value={guardar.titulo}
              onChange={(e) => setGuardar({ ...guardar, titulo: e.target.value })} />
            <CampoSelect
              etiqueta="Asociar a proyecto" value={guardar.proyectoId} vacio="— Sin asociar —"
              opciones={(proyectos.datos ?? []).map((p) => ({ valor: String(p.id), texto: p.nombre }))}
              onChange={(e) => setGuardar({ ...guardar, proyectoId: e.target.value })}
            />
            <div className="dato-cabecera">
              <dt>Se guardará</dt>
              <dd className="text-sm">
                {texto(material?.nombre) !== '—' ? material?.nombre : `${largo}×${ancho} mm`}
                {' · '}{resultado?.tableros.length} tablero(s)
                {' · '}espesor {espesor} mm
              </dd>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
