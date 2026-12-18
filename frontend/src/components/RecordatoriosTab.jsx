import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { cambiarEstadoCita, getRecordatorios } from '../api/client.js';
import { DIAS_AGENDA, formatFechaHora } from '../utils/formatters.js';

export default function RecordatoriosTab({
  centroId,
  refreshKey,
  onDataChanged,
  onOpenOfferModal,
  onNotify,
}) {
  const [fechaFiltro, setFechaFiltro] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const loadRecordatorios = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await getRecordatorios({
        centro_id: centroId,
        fecha: fechaFiltro || undefined,
      });
      setItems(rows);
    } catch (err) {
      setError(err.message);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [centroId, fechaFiltro]);

  useEffect(() => {
    loadRecordatorios();
  }, [loadRecordatorios, refreshKey]);

  const handleAction = async (cita, nuevoEstado) => {
    setBusyId(`${cita.cita_id}:${nuevoEstado}`);
    setError('');
    try {
      const res = await cambiarEstadoCita(cita.cita_id, nuevoEstado);
      if (nuevoEstado === 'confirmada') {
        onNotify({
          variant: 'success',
          title: `Cita ${cita.cita_id} confirmada`,
          message: `${cita.paciente_id} confirmado para ${formatFechaHora(cita.fecha_hora)}.`,
        });
      } else if (nuevoEstado === 'cancelada') {
        onNotify({
          variant: res.cupo_liberado ? 'success' : 'warning',
          title: res.cupo_liberado
            ? `Cupo liberado · ${cita.cita_id}`
            : `Cupo perdido · ${cita.cita_id}`,
          message: res.motivo_liberacion,
        });
        if (res.cupo_liberado && res.cupo?.cupo_id) {
          onOpenOfferModal(res.cupo.cupo_id);
        }
      }
      await loadRecordatorios();
      onDataChanged();
    } catch (err) {
      setError(err.message);
      onNotify({
        variant: 'error',
        title: `No se pudo actualizar ${cita.cita_id}`,
        message: err.message,
      });
    } finally {
      setBusyId('');
    }
  };

  const altoRiesgoCount = items.filter((i) => i.riesgo_inasistencia).length;

  return (
    <div className="space-y-3.5">
      {/* Compact filter & summary bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-3 flex-wrap">
          <p className="text-xs text-slate-500">
            Citas <span className="font-mono text-slate-700">agendada</span> ordenadas por riesgo R7 (≥ 2 no_asistio en 90 días).
          </p>
          {altoRiesgoCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-red-200 bg-red-50/50 text-red-700 text-[11px] font-medium">
              <AlertTriangle className="w-3 h-3" />
              <span className="font-mono tabular-nums font-semibold">
                {altoRiesgoCount}
              </span>
              alto riesgo
            </span>
          )}
        </div>

        <div className="inline-flex items-center rounded-md border border-[#E5E2EE] bg-white p-0.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setFechaFiltro('')}
            className={`px-2.5 py-1 rounded-[5px] text-xs font-medium transition cursor-pointer ${
              fechaFiltro === ''
                ? 'bg-[#5C246E] text-white'
                : 'text-slate-600 hover:text-[#5C246E] hover:bg-[#F5EEF8]'
            }`}
          >
            Todos
          </button>
          {DIAS_AGENDA.map((d) => (
            <button
              key={d.value}
              type="button"
              onClick={() => setFechaFiltro(d.value)}
              className={`px-2.5 py-1 rounded-[5px] text-xs font-medium transition cursor-pointer ${
                fechaFiltro === d.value
                  ? 'bg-[#5C246E] text-white'
                  : 'text-slate-600 hover:text-[#5C246E] hover:bg-[#F5EEF8]'
              }`}
            >
              {d.short}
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
          <span className="text-xs">Priorizando pacientes por riesgo R7…</span>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-md border border-[#E5E2EE] p-12 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2.5" strokeWidth={1.5} />
          <h3 className="text-sm font-semibold text-slate-800">
            No quedan citas pendientes de confirmar
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Todas las citas agendadas para este filtro ya fueron gestionadas.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-md border border-[#E5E2EE] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF9FC] border-b border-[#E5E2EE] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 px-3.5">Prioridad</th>
                  <th className="py-2.5 px-3.5">Paciente / Cita</th>
                  <th className="py-2.5 px-3.5">Fecha y Hora</th>
                  <th className="py-2.5 px-3.5">Especialidad</th>
                  <th className="py-2.5 px-3.5">Motivo</th>
                  <th className="py-2.5 px-3.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2EE] text-xs">
                {items.map((item) => {
                  const isHigh = item.riesgo_inasistencia;
                  const isMed = !isHigh && item.no_asistencias_90d === 1;
                  const confirming = busyId === `${item.cita_id}:confirmada`;
                  const canceling = busyId === `${item.cita_id}:cancelada`;

                  return (
                    <tr
                      key={item.cita_id}
                      className={`transition-colors ${
                        isHigh
                          ? 'bg-red-50/45 hover:bg-red-50/75'
                          : 'hover:bg-[#F6F5FA]'
                      }`}
                    >
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        {isHigh ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
                            Riesgo R7
                          </span>
                        ) : isMed ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
                            Media (1)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#94A3B8]" />
                            Normal
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900">
                          {item.paciente_id}
                        </div>
                        <div className="font-mono tabular-nums text-[11px] text-slate-400">
                          {item.cita_id} · Box {item.box} · {item.profesional_id}
                        </div>
                      </td>

                      <td className="py-2.5 px-3.5 whitespace-nowrap font-mono tabular-nums text-slate-700">
                        {formatFechaHora(item.fecha_hora)}
                      </td>

                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <div className="font-medium text-slate-800">
                          {item.especialidad}
                        </div>
                        <div className="font-mono tabular-nums text-[11px] font-medium text-[#0072CE]">
                          N°231 · {item.especialidad_codigo}
                        </div>
                      </td>

                      <td className="py-2.5 px-3.5 text-[11px] text-slate-600 max-w-xs">
                        {item.motivo_prioridad}
                      </td>

                      <td className="py-2.5 px-3.5 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(busyId)}
                            onClick={() => handleAction(item, 'confirmada')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#5C246E] text-white hover:bg-[#481B57] disabled:opacity-50 transition cursor-pointer"
                          >
                            {confirming && <Loader2 className="w-3 h-3 animate-spin" />}
                            <span>Confirmar</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyId)}
                            onClick={() => handleAction(item, 'cancelada')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white border border-[#E5E2EE] text-slate-600 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-200 disabled:opacity-50 transition cursor-pointer"
                            title="Cancelar cita (evalúa R2 ≥ 60 min)"
                          >
                            {canceling && <Loader2 className="w-3 h-3 animate-spin" />}
                            <span>Cancelar</span>
                          </button>
                        </div>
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
