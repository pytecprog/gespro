/**
 * Pestaña Planos: planos e imagenes del proyecto (seccion 15).
 *
 * LA SUBIDA NO PASA POR LA API. Tres pasos:
 *   1. firmar_subida -> el servidor genera el nombre en disco y una URL
 *      firmada
 *   2. el navegador hace PUT del archivo DIRECTO a Storage
 *   3. registrar -> se guarda el metadato
 *
 * No es un capricho: el cuerpo de una funcion Vercel esta limitado a
 * 4,5 MB y los planos llegan a 20 MB. Ademas mantiene la service_role en
 * el servidor, y el nombre en disco lo genera el: uno malicioso del
 * cliente podria escapar del bucket.
 *
 * Los buckets son privados, asi que para ver una imagen hay que pedir una
 * URL firmada temporal. Cada miniatura la pide al montarse, en vez del
 * MutationObserver que usaba la version anterior.
 */
import { useEffect, useState } from 'react';
import { consultar, enviar, leerToken } from '../../api/cliente';
import type { Plano, ProyectoDetalle } from '../../api/tipos';
import { useRecurso } from '../../lib/useRecurso';
import { miles, texto } from '../../lib/formato';
import { Cargando, ErrorCarga, Vacio } from '../../componentes/Estados';
import { CampoTexto } from '../../componentes/Campo';
import { useSesion } from '../../auth/contexto';

type RespFirma = { nombre_disco: string; tipo_archivo: string; url: string };
type RespVer = { url: string };

/** Miniatura que pide su URL firmada al montarse. */
function Miniatura({ plano }: { plano: Plano }) {
  const [url, setUrl] = useState<string | null>(null);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    let vigente = true;
    consultar<RespVer>('planos', 'ver_archivo', { id: plano.id })
      .then((r) => { if (vigente) setUrl(r.url); })
      .catch(() => { if (vigente) setFallo(true); });
    return () => { vigente = false; };
  }, [plano.id]);

  if (fallo) {
    return (
      <div className="plano-miniatura grid place-items-center text-xs text-[var(--color-texto-tenue)]">
        No disponible
      </div>
    );
  }
  if (!url) return <div className="plano-miniatura animate-pulse" />;

  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      <img src={url} alt={plano.nombre_orig} className="plano-miniatura" loading="lazy" />
    </a>
  );
}

export default function Planos({ proyecto }: { proyecto: ProyectoDetalle }) {
  const { esAdmin } = useSesion();
  const { datos, cargando, error, recargar } = useRecurso(
    () => consultar<Plano[]>('planos', 'list', { proyecto_id: proyecto.id }),
    [proyecto.id],
  );
  const [subiendo, setSubiendo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');

  async function subir(archivo: File) {
    setAviso(null);
    setSubiendo(true);
    try {
      // 1) URL firmada. El servidor decide el nombre en disco.
      const firma = await enviar<RespFirma>('planos', 'firmar_subida', {
        nombre_archivo: archivo.name,
      });

      // 2) El archivo va directo a Storage, sin pasar por la funcion.
      const put = await fetch(firma.url, {
        method: 'PUT',
        headers: {
          'Content-Type': archivo.type || firma.tipo_archivo,
          // La URL firmada de Supabase exige el token de sesion.
          Authorization: `Bearer ${leerToken() ?? ''}`,
        },
        body: archivo,
      });
      if (!put.ok) throw new Error(`Storage respondió ${put.status} al subir el archivo`);

      // 3) Metadato. subido_por lo inyecta el servidor desde el token.
      await enviar('planos', 'registrar', {
        proyecto_id: proyecto.id,
        nombre_personalizado: nombre.trim() || archivo.name,
        nombre_orig: archivo.name,
        nombre_disco: firma.nombre_disco,
        tipo_archivo: firma.tipo_archivo,
        tamano_kb: Math.round(archivo.size / 1024),
      });

      setNombre('');
      recargar();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo subir');
    } finally {
      setSubiendo(false);
    }
  }

  async function borrar(p: Plano) {
    if (!confirm(`¿Eliminar «${p.nombre_orig}»? También se borra el archivo.`)) return;
    try {
      // La funcion devuelve nombre_disco y la API borra el objeto en
      // Storage: sin eso quedaria huerfano consumiendo cuota.
      await enviar('planos', 'delete', { id: p.id });
      recargar();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'No se pudo eliminar');
    }
  }

  if (error) return <ErrorCarga mensaje={error} onReintentar={recargar} />;
  if (cargando && !datos) return <Cargando texto="Cargando planos…" />;

  return (
    <>
      <h2 className="mb-3 text-base">Planos e imágenes</h2>

      <div className="ficha mb-4 p-3">
        <div className="rejilla-campos">
          <CampoTexto etiqueta="Nombre (opcional)" value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            ayuda="Si lo dejas vacío se usa el nombre del archivo" />
          <div className="flex flex-col">
            <label className="campo-etiqueta" htmlFor="archivo-plano">Archivo</label>
            <input
              id="archivo-plano" type="file" className="campo" accept="image/*"
              disabled={subiendo}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void subir(f);
                e.target.value = '';
              }}
            />
            <span className="mt-1 text-xs text-[var(--color-texto-tenue)]">
              Solo imágenes (JPG, PNG, WEBP)
            </span>
          </div>
        </div>
        {subiendo && <p className="m-0 mt-2 text-sm text-[var(--color-texto-suave)]">Subiendo…</p>}
        {aviso && (
          <p role="alert" className="m-0 mt-2 text-sm text-[var(--color-peligro)]">
            <span aria-hidden="true">⚠ </span>{aviso}
          </p>
        )}
      </div>

      {(datos ?? []).length === 0 ? (
        <Vacio texto="Este proyecto no tiene planos subidos." />
      ) : (
        <div className="rejilla-fichas">
          {(datos ?? []).map((p) => (
            <figure key={p.id} className="ficha m-0 flex flex-col gap-2 p-3">
              <Miniatura plano={p} />
              <figcaption className="text-sm">
                <span className="block font-medium">{p.nombre_orig}</span>
                <span className="block text-xs text-[var(--color-texto-suave)]">
                  {texto(p.tipo_archivo)} · {miles(p.tamano_kb)} KB
                </span>
              </figcaption>
              {esAdmin && (
                <button type="button" className="btn btn-peligro" onClick={() => void borrar(p)}>
                  Eliminar
                </button>
              )}
            </figure>
          ))}
        </div>
      )}
    </>
  );
}
