import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  PhoneOff,
  UserX,
  X,
} from 'lucide-react';
import { getCandidatosCupo, registrarOferta } from '../api/client.js';
import {
  PRIORIDAD_META,
  RESULTADO_OFERTA_META,
  formatFechaHora,
} from '../utils/formatters.js';

export default function OfferModal({
  cupoId,
  secretaria,
  onClose,
  onOfferCompleted,
  onNotify,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(null);
  const [error, setError] = useState('');
  const [notas, setNotas] = useState('');
  const [showDescartados, setShowDescartados] = useState(false);

  const loadCandidatos = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const payload = await getCandidatosCupo(cupoId);
      setData(payload);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [cupoId]);

  useEffect(() => {
    loadCandidatos();
  }, [loadCandidatos]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleOffer = async (resultado) => {
    const primero = data?.candidatos?.[0];
    if (!primero || submitting) return;

    setSubmitting(resultado);
    setError('');
    try {
      const notaFinal = notas.trim()
        ? `${notas.trim()} (Gest.: ${secretaria})`
        : `Gestionado por ${secretaria}`;

      const res = await registrarOferta(cupoId, {
        paciente_id: primero.paciente_id,
        resultado,
        notas: notaFinal,
      });

      setNotas('');
      if (onOfferCompleted) {
        onOfferCompleted(res);
      }

      if (resultado === 'aceptada') {
        onNotify({
          variant: 'success',
          title: `Cupo recuperado · ${res.nueva_cita?.cita_id || ''}`,
          message: `${primero.paciente_id} aceptó el cupo. Cita agendada en Box ${res.cupo.box} (${formatFechaHora(res.cupo.fecha_hora)}).`,
        });
      } else {
        const sig = res.siguiente_candidato;
        onNotify({
          variant: resultado === 'rechazada' ? 'warning' : 'info',
          title:
            resultado === 'rechazada'
              ? `${primero.paciente_id} rechazó la oferta`
              : `${primero.paciente_id} no contestó`,
          message: sig
            ? `Oferta registrada (append-only). Siguiente: ${sig.paciente_id} (${sig.prioridad}).`
            : 'Oferta registrada (append-only). No quedan más candidatos elegibles.',
        });
      }

      await loadCandidatos();
    } catch (err) {
      setError(err.message);
      onNotify({
        variant: 'error',
        title: 'No se pudo registrar la oferta',
        message: err.message,
      });
    } finally {
      setSubmitting(null);
    }
  };

  const cupo = data?.cupo;
  const candidatos = data?.candidatos || [];
  const descartados = data?.descartados || [];
  const ofertasPrevias = data?.ofertas_previas || [];
  const primero = candidatos[0] || null;
  const siguientes = candidatos.slice(1);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Modal de gestión de ofertas de cupo"
    >
      <div className="bg-white w-full max-w-2xl rounded-md border border-[#E5E2EE] shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Institutional Gradient Header */}
        <div
          style={{
            background: 'linear-gradient(90deg, #13163D 0%, #2C1A57 55%, #5C246E 100%)',
          }}
          className="text-white px-5 py-3.5 flex items-start justify-between gap-4"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-mono text-[#5BB2FF]">
              <span>OFERTA LISTA DE ESPERA</span>
              {cupo && (
                <>
                  <span className="text-white/40">·</span>
                  <span className="text-white/85">CUPO #{cupo.cupo_id}</span>
                  <span className="text-white/40">·</span>
                  <span className="text-white/85">{cupo.cita_origen_id}</span>
                </>
              )}
            </div>
            <h2 className="text-[15px] font-semibold mt-0.5 leading-snug">
              {cupo ? (
                <>
                  {cupo.especialidad}{' '}
                  <span className="font-mono text-xs font-normal text-[#C9BEE0]">
                    N°231 · {cupo.especialidad_codigo}
                  </span>
                </>
              ) : (
                `Cargando cupo #${cupoId}…`
              )}
            </h2>
            {cupo && (
              <p className="font-mono tabular-nums text-[11px] text-[#E9E4F5] mt-1">
                {formatFechaHora(cupo.fecha_hora)} ({cupo.duracion_min}m) · Box{' '}
                {cupo.box} · {cupo.profesional_id} · {cupo.centro_id}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-[#E9E4F5] hover:text-white hover:bg-white/15 transition cursor-pointer shrink-0"
            aria-label="Cerrar modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 bg-[#F6F5FA]">
          {error && (
            <div className="rounded-md bg-white border border-red-200 border-l-[3px] border-l-[#EF4444] px-3 py-2 text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-[#5C246E]" />
              <span className="text-xs">Calculando ranking R3/R4…</span>
            </div>
          ) : cupo?.estado === 'recuperado' ? (
            <div className="rounded-md bg-white border border-[#E5E2EE] border-l-[3px] border-l-[#10B981] p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Cupo recuperado exitosamente
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Reasignado automáticamente con cita{' '}
                  <span className="font-mono font-semibold text-emerald-700">
                    {cupo.nueva_cita_id}
                  </span>{' '}
                  en <span className="font-mono">Box {cupo.box}</span> (
                  {formatFechaHora(cupo.fecha_hora)}).
                </p>
              </div>
            </div>
          ) : primero ? (
            <div className="space-y-3.5">
              {/* Candidato #1 */}
              <div className="rounded-md bg-white border border-[#DEC5E8] border-l-[3px] border-l-[#5C246E] p-4">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="font-mono text-[11px] font-semibold text-[#5C246E]">
                      #1 SIGUIENTE
                    </span>
                    <span className="font-mono text-base font-semibold text-slate-900">
                      {primero.paciente_id}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                        (PRIORIDAD_META[primero.prioridad] || PRIORIDAD_META.Baja).textClass
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          (PRIORIDAD_META[primero.prioridad] || PRIORIDAD_META.Baja).dotClass
                        }`}
                      />
                      Prioridad {primero.prioridad}
                    </span>
                    {primero.riesgo_inasistencia && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700 border border-red-200 bg-red-50/60 px-1.5 py-0.5 rounded">
                        <AlertTriangle className="w-3 h-3" />
                        Riesgo R7 ({primero.no_asistencias_90d})
                      </span>
                    )}
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500">
                    Ingreso {primero.fecha_ingreso} · {primero.centro_id}
                  </span>
                </div>

                {/* Justificación R3/R4 */}
                <div className="mt-3 px-3 py-2 rounded bg-[#F5EEF8]/60 border border-[#DEC5E8] text-xs text-slate-700 leading-relaxed">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#5C246E] block mb-0.5">
                    Justificación R3 / R4
                  </span>
                  {primero.motivo}
                </div>

                {/* Notas */}
                <div className="mt-3">
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Notas de contacto (opcional)
                  </label>
                  <input
                    type="text"
                    value={notas}
                    onChange={(e) => setNotas(e.target.value)}
                    placeholder="Ej: Llamada atendida, solicita recordatorio SMS…"
                    className="w-full h-8 px-2.5 rounded-md bg-white border border-[#E5E2EE] text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#5C246E] focus:ring-1 focus:ring-[#5C246E]"
                    disabled={Boolean(submitting)}
                  />
                </div>

                {/* Action buttons */}
                <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(submitting)}
                    onClick={() => handleOffer('aceptada')}
                    className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-md text-xs font-semibold bg-[#5C246E] text-white hover:bg-[#481B57] disabled:opacity-50 transition cursor-pointer"
                  >
                    {submitting === 'aceptada' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                    )}
                    <span>Aceptó</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(submitting)}
                    onClick={() => handleOffer('rechazada')}
                    className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-md text-xs font-semibold bg-white text-red-700 border border-[#E5E2EE] hover:bg-red-50/60 hover:border-red-200 disabled:opacity-50 transition cursor-pointer"
                  >
                    {submitting === 'rechazada' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UserX className="w-3.5 h-3.5" />
                    )}
                    <span>Rechazó</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(submitting)}
                    onClick={() => handleOffer('no_contesta')}
                    className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-md text-xs font-semibold bg-white text-amber-700 border border-[#E5E2EE] hover:bg-amber-50/60 hover:border-amber-200 disabled:opacity-50 transition cursor-pointer"
                  >
                    {submitting === 'no_contesta' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <PhoneOff className="w-3.5 h-3.5" />
                    )}
                    <span>No contestó</span>
                  </button>
                </div>
              </div>

              {/* Next eligible queue */}
              {siguientes.length > 0 && (
                <div className="bg-white rounded-md border border-[#E5E2EE] overflow-hidden">
                  <div className="px-3.5 py-2 bg-[#FAF9FC] border-b border-[#E5E2EE] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Siguientes en fila ({siguientes.length})
                  </div>
                  <div className="divide-y divide-[#E5E2EE]">
                    {siguientes.slice(0, 5).map((cand) => {
                      const pMeta = PRIORIDAD_META[cand.prioridad] || PRIORIDAD_META.Baja;
                      return (
                        <div
                          key={cand.paciente_id}
                          className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono tabular-nums text-[11px] text-slate-400 w-5">
                              #{cand.posicion}
                            </span>
                            <span className="font-mono font-medium text-slate-800">
                              {cand.paciente_id}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium ${pMeta.textClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${pMeta.dotClass}`} />
                              {cand.prioridad}
                            </span>
                            {cand.riesgo_inasistencia && (
                              <span className="text-[10px] font-medium text-red-700">
                                Riesgo R7
                              </span>
                            )}
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                            {cand.fecha_ingreso}
                          </span>
                        </div>
                      );
                    })}
                    {siguientes.length > 5 && (
                      <div className="px-3.5 py-1.5 text-[11px] text-slate-400 bg-[#FAF9FC] text-center">
                        +{siguientes.length - 5} candidato(s) elegible(s) más
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-md bg-white border border-[#E5E2EE] p-6 text-center">
              <p className="text-xs font-semibold text-slate-700">
                No quedan candidatos elegibles en la lista de espera.
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Revisa la sección de descartados para ver el motivo de exclusión.
              </p>
            </div>
          )}

          {/* Collapsible discarded */}
          {!loading && (
            <div className="bg-white border border-[#E5E2EE] rounded-md overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDescartados((prev) => !prev)}
                className="w-full px-3.5 py-2 flex items-center justify-between text-left bg-[#FAF9FC] hover:bg-[#F5EEF8]/60 transition cursor-pointer"
              >
                <span className="text-xs font-medium text-slate-700">
                  Candidatos descartados / excluidos{' '}
                  <span className="font-mono tabular-nums text-slate-400">
                    ({descartados.length})
                  </span>
                </span>
                {showDescartados ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>
              {showDescartados && (
                <div className="divide-y divide-[#E5E2EE] max-h-48 overflow-y-auto">
                  {descartados.length === 0 ? (
                    <p className="px-3.5 py-3 text-xs text-slate-400">
                      No hay pacientes descartados para esta especialidad.
                    </p>
                  ) : (
                    descartados.map((d) => {
                      const pMeta = PRIORIDAD_META[d.prioridad] || PRIORIDAD_META.Baja;
                      return (
                        <div key={`${d.paciente_id}-${d.id}`} className="px-3.5 py-2 text-xs">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-semibold text-slate-800">
                              {d.paciente_id}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium ${pMeta.textClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${pMeta.dotClass}`} />
                              {d.prioridad}
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-slate-400">
                              {d.centro_id} · {d.fecha_ingreso}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                            {d.motivo_descarte}
                          </p>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}

          {/* Previous immutable offers */}
          {!loading && ofertasPrevias.length > 0 && (
            <div className="bg-white border border-[#E5E2EE] rounded-md overflow-hidden">
              <div className="px-3.5 py-2 bg-[#FAF9FC] border-b border-[#E5E2EE] flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#5C246E]">
                <History className="w-3.5 h-3.5" />
                <span>Historial inmutable del cupo ({ofertasPrevias.length})</span>
              </div>
              <div className="divide-y divide-[#E5E2EE]">
                {ofertasPrevias.map((o) => {
                  const resMeta =
                    RESULTADO_OFERTA_META[o.resultado] || RESULTADO_OFERTA_META.no_contesta;
                  return (
                    <div
                      key={o.oferta_id}
                      className="px-3.5 py-2 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono tabular-nums text-slate-400">
                            #{o.oferta_id}
                          </span>
                          <span className="font-mono font-semibold text-slate-800">
                            {o.paciente_id}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-medium ${resMeta.textClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${resMeta.dotClass}`} />
                            {resMeta.label}
                          </span>
                        </div>
                        {o.notas && (
                          <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                            {o.notas}
                          </p>
                        )}
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                        {formatFechaHora(o.creada_en)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-2.5 bg-white border-t border-[#E5E2EE] flex items-center justify-between text-[11px] text-slate-400">
          <span className="font-mono text-[#5C246E]">Registro append-only · R5</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-md bg-white border border-[#E5E2EE] text-xs font-medium text-slate-700 hover:bg-[#F5EEF8] hover:text-[#5C246E] hover:border-[#DEC5E8] transition cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
