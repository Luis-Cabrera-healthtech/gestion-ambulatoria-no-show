import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  TicketCheck,
} from 'lucide-react';
import { getCuposLiberados } from '../api/client.js';
import {
  ESTADO_CUPO_META,
  PRIORIDAD_META,
  formatFechaHora,
} from '../utils/formatters.js';

export default function CuposTab({
  centroId,
  refreshKey,
  onOpenOfferModal,
}) {
  const [estadoFiltro, setEstadoFiltro] = useState('disponible');
  const [cupos, setCupos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadCupos = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await getCuposLiberados({
        centro_id: centroId,
        estado: estadoFiltro === 'todos' ? undefined : estadoFiltro,
      });
      setCupos(rows);
    } catch (err) {
      setError(err.message);
      setCupos([]);
    } finally {
      setLoading(false);
    }
  }, [centroId, estadoFiltro]);

  useEffect(() => {
    loadCupos();
  }, [loadCupos, refreshKey]);

  return (
    <div className="space-y-3.5">
      {/* Header strip */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <p className="text-xs text-slate-500">
          Cancelaciones con ≥ 60 min de anticipación en{' '}
          <span className="font-mono font-medium text-slate-700">{centroId}</span>{' '}
          listas para lista de espera priorizada (R2–R5).
        </p>

        <div className="inline-flex items-center rounded-md border border-[#E5E2EE] bg-white p-0.5 self-start sm:self-auto">
          {[
            { id: 'disponible', label: 'Disponibles' },
            { id: 'recuperado', label: 'Recuperados' },
            { id: 'todos', label: 'Todos' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setEstadoFiltro(opt.id)}
              className={`px-3 py-1 rounded-[5px] text-xs font-medium transition cursor-pointer ${
                estadoFiltro === opt.id
                  ? 'bg-[#5C246E] text-white'
                  : 'text-slate-600 hover:text-[#5C246E] hover:bg-[#F5EEF8]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-md bg-white border border-red-200 border-l-[3px] border-l-[#EF4444] px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-md border border-[#E5E2EE] p-14 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-[#5C246E]" />
          <span className="text-xs">Cargando cupos liberados…</span>
        </div>
      ) : cupos.length === 0 ? (
        <div className="bg-white rounded-md border border-[#E5E2EE] p-12 text-center">
          <TicketCheck className="w-8 h-8 text-slate-300 mx-auto mb-2.5" strokeWidth={1.5} />
          <h3 className="text-sm font-semibold text-slate-800">
            No hay cupos {estadoFiltro === 'todos' ? '' : `${estadoFiltro}s `}en {centroId}
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Al cancelar una cita con ≥ 60 minutos de anticipación en Agenda, aparecerá aquí automáticamente.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-md border border-[#E5E2EE] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF9FC] border-b border-[#E5E2EE] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 px-3.5">Cupo</th>
                  <th className="py-2.5 px-3.5">Bloque / Box</th>
                  <th className="py-2.5 px-3.5">Especialidad</th>
                  <th className="py-2.5 px-3.5">Estado</th>
                  <th className="py-2.5 px-3.5">Siguiente candidato / Resolución</th>
                  <th className="py-2.5 px-3.5 text-right">Actividad</th>
                  <th className="py-2.5 px-3.5 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2EE] text-xs">
                {cupos.map((cupo) => {
                  const estMeta = ESTADO_CUPO_META[cupo.estado] || ESTADO_CUPO_META.disponible;
                  const sig = cupo.siguiente_candidato;
                  const pMeta = sig
                    ? PRIORIDAD_META[sig.prioridad] || PRIORIDAD_META.Baja
                    : null;

                  return (
                    <tr
                      key={cupo.cupo_id}
                      className="hover:bg-[#F6F5FA] transition-colors align-top"
                    >
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-semibold text-slate-900">
                          #{cupo.cupo_id}
                        </div>
                        <div className="font-mono tabular-nums text-[11px] text-slate-400">
                          {cupo.cita_origen_id}
                        </div>
                      </td>

                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-medium text-slate-800">
                          {formatFechaHora(cupo.fecha_hora)}
                        </div>
                        <div className="font-mono text-[11px] text-[#0072CE]">
                          Box {cupo.box} · {cupo.profesional_id} · {cupo.duracion_min}m
                        </div>
                      </td>

                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="font-medium text-slate-800">
                          {cupo.especialidad}
                        </div>
                        <div className="font-mono tabular-nums text-[11px] font-medium text-[#0072CE]">
                          N°231 · {cupo.especialidad_codigo}
                        </div>
                      </td>

                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${estMeta.textClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${estMeta.dotClass}`} />
                          {estMeta.label}
                        </span>
                      </td>

                      <td className="py-3 px-3.5 max-w-md">
                        {cupo.estado === 'recuperado' ? (
                          <div className="text-slate-700">
                            Reasignado en cita{' '}
                            <span className="font-mono font-semibold text-emerald-700">
                              {cupo.nueva_cita_id}
                            </span>
                          </div>
                        ) : sig ? (
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-semibold text-slate-900">
                                {sig.paciente_id}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-medium ${pMeta.textClass}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${pMeta.dotClass}`} />
                                {sig.prioridad}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] text-slate-400">
                                Ingreso {sig.fecha_ingreso}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug line-clamp-2">
                              {sig.motivo}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">
                            Sin candidatos elegibles restantes
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3.5 whitespace-nowrap text-right font-mono tabular-nums text-[11px] text-slate-500">
                        {cupo.estado === 'disponible' && (
                          <div>{cupo.candidatos_elegibles_count} eleg.</div>
                        )}
                        <div className="text-slate-400">
                          {cupo.ofertas_realizadas} oferta(s)
                        </div>
                      </td>

                      <td className="py-3 px-3.5 whitespace-nowrap text-right">
                        <button
                          type="button"
                          onClick={() => onOpenOfferModal(cupo.cupo_id)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                            cupo.estado === 'disponible'
                              ? 'bg-[#5C246E] text-white hover:bg-[#481B57]'
                              : 'bg-white text-[#5C246E] border border-[#DEC5E8] hover:bg-[#F5EEF8]'
                          }`}
                        >
                          {cupo.estado === 'disponible' ? 'Ofrecer cupo' : 'Ver historial'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
