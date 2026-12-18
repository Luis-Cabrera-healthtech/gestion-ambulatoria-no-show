import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  DoorOpen,
  Loader2,
  XCircle,
} from 'lucide-react';
import { cambiarEstadoCita, getAgenda } from '../api/client.js';
import {
  DIAS_AGENDA,
  ESTADO_META,
  extractHora,
  formatFechaCorta,
} from '../utils/formatters.js';

export default function AgendaTab({
  centroId,
  relojSimulado,
  refreshKey,
  onDataChanged,
  onOpenOfferModal,
  onNotify,
}) {
  const [fecha, setFecha] = useState(DIAS_AGENDA[0].value);
  const [profesionalId, setProfesionalId] = useState('');
  const [box, setBox] = useState('');
  const [citas, setCitas] = useState([]);
  const [dayCatalog, setDayCatalog] = useState({ profesionales: [], boxes: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [lastCancelFeedback, setLastCancelFeedback] = useState(null);

  const loadDayOptions = useCallback(async () => {
    try {
      const allDay = await getAgenda({ fecha, centro_id: centroId });
      const profSet = new Set();
      const boxSet = new Set();
      allDay.forEach((c) => {
        if (c.profesional_id) profSet.add(c.profesional_id);
        if (c.box) boxSet.add(c.box);
      });
      setDayCatalog({
        profesionales: Array.from(profSet).sort(),
        boxes: Array.from(boxSet).sort((a, b) => a.localeCompare(b, 'es', { numeric: true })),
      });
    } catch {
      // Errors are surfaced by main loadAgenda call
    }
  }, [fecha, centroId]);

  const loadAgenda = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await getAgenda({
        fecha,
        centro_id: centroId,
        profesional_id: profesionalId || undefined,
        box: box || undefined,
      });
      setCitas(rows);
    } catch (err) {
      setError(err.message);
      setCitas([]);
    } finally {
      setLoading(false);
    }
  }, [fecha, centroId, profesionalId, box]);

  useEffect(() => {
    loadDayOptions();
  }, [loadDayOptions, refreshKey]);

  useEffect(() => {
    loadAgenda();
  }, [loadAgenda, refreshKey]);

  const handleTransition = async (cita, nuevoEstado) => {
    const key = `${cita.cita_id}:${nuevoEstado}`;
    setBusyKey(key);
    setError('');
    try {
      const res = await cambiarEstadoCita(cita.cita_id, nuevoEstado);

      if (nuevoEstado === 'cancelada') {
        const liberado = Boolean(res.cupo_liberado);
        setLastCancelFeedback({
          citaId: cita.cita_id,
          liberado,
          motivo: res.motivo_liberacion,
          cupoId: res.cupo?.cupo_id ?? null,
        });

        onNotify({
          variant: liberado ? 'success' : 'warning',
          title: liberado
            ? `Cupo liberado · ${cita.cita_id} (≥ 60 min)`
            : `Cupo perdido · ${cita.cita_id} (< 60 min)`,
          message: res.motivo_liberacion,
        });

        if (liberado && res.cupo?.cupo_id) {
          onOpenOfferModal(res.cupo.cupo_id);
        }
      } else {
        const meta = ESTADO_META[nuevoEstado] || { label: nuevoEstado };
        onNotify({
          variant: nuevoEstado === 'no_asistio' ? 'warning' : 'success',
          title: `${cita.cita_id} → ${meta.label}`,
          message:
            nuevoEstado === 'no_asistio'
              ? 'Inasistencia registrada. Por regla R2 este cupo no se libera.'
              : `Estado actualizado para ${cita.paciente_id}.`,
        });
      }

      await loadAgenda();
      onDataChanged();
    } catch (err) {
      setError(err.message);
      onNotify({
        variant: 'error',
        title: `No se pudo actualizar ${cita.cita_id}`,
        message: err.message,
      });
    } finally {
      setBusyKey('');
    }
  };

  const groupedByBox = useMemo(() => {
    const map = new Map();
    citas.forEach((c) => {
      if (!map.has(c.box)) {
        map.set(c.box, {
          box: c.box,
          profesionales: new Set(),
          especialidades: new Set(),
          citas: [],
        });
      }
      const grp = map.get(c.box);
      grp.profesionales.add(c.profesional_id);
      grp.especialidades.add(c.especialidad);
      grp.citas.push(c);
    });
    return Array.from(map.values()).sort((a, b) =>
      a.box.localeCompare(b.box, 'es', { numeric: true })
    );
  }, [citas]);

  const stats = useMemo(() => {
    const counts = {
      total: citas.length,
      agendada: 0,
      confirmada: 0,
      llego: 0,
      atendida: 0,
      cancelada: 0,
      no_asistio: 0,
      riesgo: 0,
    };
    citas.forEach((c) => {
      if (counts[c.estado] !== undefined) counts[c.estado] += 1;
      if (c.riesgo_inasistencia) counts.riesgo += 1;
    });
    return counts;
  }, [citas]);

  const metricItems = [
    { key: 'total', label: 'Total', value: stats.total },
    { key: 'agendada', label: 'Agendadas', value: stats.agendada },
    { key: 'confirmada', label: 'Confirmadas', value: stats.confirmada },
    { key: 'llego', label: 'Llegó', value: stats.llego },
    { key: 'atendida', label: 'Atendidas', value: stats.atendida },
    { key: 'no_asistio', label: 'No asistió', value: stats.no_asistio },
    { key: 'cancelada', label: 'Canceladas', value: stats.cancelada },
  ];

  return (
    <div className="space-y-3.5">
      {/* Compact filter bar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
        {/* Segmented Day Selector */}
        <div className="inline-flex items-center rounded-md border border-[#E5E2EE] bg-white p-0.5 self-start">
          {DIAS_AGENDA.map((d) => {
            const active = fecha === d.value;
            return (
              <button
                key={d.value}
                type="button"
                onClick={() => {
                  setFecha(d.value);
                  setProfesionalId('');
                  setBox('');
                }}
                className={`px-3 py-1 rounded-[5px] text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-[#5C246E] text-white'
                    : 'text-slate-600 hover:text-[#5C246E] hover:bg-[#F5EEF8]'
                }`}
              >
                <span>{d.label}</span>
                <span
                  className={`ml-1.5 font-mono text-[10px] ${
                    active ? 'text-[#E9D7F0]' : 'text-slate-400'
                  }`}
                >
                  {d.value.slice(5)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Profesional & Box Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={profesionalId}
            onChange={(e) => setProfesionalId(e.target.value)}
            className="h-8 px-2.5 rounded-md border border-[#E5E2EE] bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-[#5C246E] focus:ring-1 focus:ring-[#5C246E]"
            aria-label="Filtrar por profesional"
          >
            <option value="">Profesional: Todos</option>
            {dayCatalog.profesionales.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={box}
            onChange={(e) => setBox(e.target.value)}
            className="h-8 px-2.5 rounded-md border border-[#E5E2EE] bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-[#5C246E] focus:ring-1 focus:ring-[#5C246E]"
            aria-label="Filtrar por box"
          >
            <option value="">Box: Todos</option>
            {dayCatalog.boxes.map((b) => (
              <option key={b} value={b}>
                Box {b}
              </option>
            ))}
          </select>

          {(profesionalId || box) && (
            <button
              type="button"
              onClick={() => {
                setProfesionalId('');
                setBox('');
              }}
              className="h-8 px-2 text-xs font-medium text-[#0072CE] hover:text-[#005BA3] transition cursor-pointer"
            >
              Limpiar
            </button>
          )}
        </div>
      </div>

      {/* Inline Minimalist Metrics Strip */}
      <div className="bg-white border border-[#E5E2EE] rounded-md px-3 py-2 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="flex flex-wrap items-center divide-x divide-[#E5E2EE]">
          {metricItems.map((m, idx) => (
            <div
              key={m.key}
              className={`flex items-baseline gap-1.5 ${
                idx === 0 ? 'pr-3.5' : 'px-3.5'
              } py-0.5`}
            >
              <span className="font-mono tabular-nums text-[15px] font-semibold text-slate-900">
                {m.value}
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                {m.label}
              </span>
            </div>
          ))}
        </div>

        {stats.riesgo > 0 && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-red-200 bg-red-50/50 text-red-700 text-xs font-medium self-start lg:self-auto shrink-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono tabular-nums font-semibold">{stats.riesgo}</span>
            <span>en riesgo de inasistencia (R7)</span>
          </div>
        )}
      </div>

      {/* Inline cancellation banner */}
      {lastCancelFeedback && (
        <div
          className={`rounded-md bg-white border border-[#E5E2EE] border-l-[3px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs ${
            lastCancelFeedback.liberado
              ? 'border-l-[#10B981]'
              : 'border-l-[#F59E0B]'
          }`}
        >
          <div className="flex items-start gap-2">
            {lastCancelFeedback.liberado ? (
              <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-semibold text-slate-900">
                {lastCancelFeedback.liberado
                  ? `Cita ${lastCancelFeedback.citaId} cancelada — Cupo liberado (≥ 60 min)`
                  : `Cita ${lastCancelFeedback.citaId} cancelada — Cupo perdido (< 60 min)`}
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {lastCancelFeedback.motivo}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {lastCancelFeedback.liberado && lastCancelFeedback.cupoId && (
              <button
                type="button"
                onClick={() => onOpenOfferModal(lastCancelFeedback.cupoId)}
                className="px-2.5 py-1 rounded-md bg-[#5C246E] text-white text-[11px] font-medium hover:bg-[#481B57] transition cursor-pointer"
              >
                Abrir ofertas
              </button>
            )}
            <button
              type="button"
              onClick={() => setLastCancelFeedback(null)}
              className="text-[11px] text-slate-400 hover:text-slate-700 px-1.5 py-0.5 cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div className="rounded-md bg-white border border-red-200 border-l-[3px] border-l-[#EF4444] px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Error al cargar o actualizar la agenda</p>
            <p className="text-[11px] mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {/* Box Grid */}
      {loading ? (
        <div className="bg-white rounded-md border border-[#E5E2EE] p-14 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-[#5C246E]" />
          <p className="text-xs font-medium">
            Cargando agenda de {formatFechaCorta(fecha)} ({centroId})…
          </p>
        </div>
      ) : groupedByBox.length === 0 ? (
        <div className="bg-white rounded-md border border-[#E5E2EE] p-12 text-center">
          <DoorOpen className="w-8 h-8 text-slate-300 mx-auto mb-2.5" strokeWidth={1.5} />
          <h3 className="text-sm font-semibold text-slate-800">
            Sin citas para los filtros seleccionados
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {centroId !== 'CEN-01'
              ? 'Las citas iniciales de agenda.csv pertenecen a CEN-01. Selecciona CEN-01 en el panel lateral para operar la agenda.'
              : 'Prueba con otro día o limpia los filtros de profesional y box.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-start">
          {groupedByBox.map((group) => (
            <section
              key={group.box}
              className="bg-white rounded-md border border-[#E5E2EE] overflow-hidden flex flex-col"
            >
              {/* Flat Box Header with UC Blue accent */}
              <div className="px-3 py-2 bg-[#FAF9FC] border-b border-[#E5E2EE] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="font-mono font-semibold text-[#0072CE]">
                      Box {group.box}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono text-[11px] font-medium text-slate-600 truncate">
                      {Array.from(group.profesionales).join(', ')}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    {Array.from(group.especialidades).join(' / ')}
                  </p>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                  {group.citas.length} citas
                </span>
              </div>

              {/* Compact Rows with 3px Left Status Bar */}
              <div className="divide-y divide-[#E5E2EE]">
                {group.citas.map((cita) => {
                  const estMeta = ESTADO_META[cita.estado] || ESTADO_META.agendada;
                  const transiciones = cita.transiciones_permitidas || [];
                  const fechasNoShow = (cita.fechas_no_asistencia_90d || []).join(', ');
                  const isActiveRisk =
                    cita.riesgo_inasistencia &&
                    cita.estado !== 'atendida' &&
                    cita.estado !== 'cancelada';

                  return (
                    <article
                      key={cita.cita_id}
                      style={{ borderLeftColor: estMeta.barColor }}
                      className={`border-l-[3px] px-3 py-2.5 transition-colors ${
                        isActiveRisk
                          ? 'bg-red-50/55 hover:bg-red-50/80'
                          : 'bg-white hover:bg-[#F6F5FA]'
                      }`}
                    >
                      {/* Row 1: Hora + Paciente + Status dot/text */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="font-mono tabular-nums text-[12px] font-semibold text-slate-900">
                            {extractHora(cita.fecha_hora)}
                          </span>
                          <span className="font-mono text-[12px] font-medium text-slate-700 truncate">
                            {cita.paciente_id}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium shrink-0 ${estMeta.textClass}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${estMeta.dotClass}`}
                          />
                          {estMeta.label}
                        </span>
                      </div>

                      {/* Row 2: Technical metadata (CIT-ID, N°231, Tipo consulta) */}
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 min-w-0">
                        <span className="font-mono tabular-nums text-slate-400 shrink-0">
                          {cita.cita_id}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono tabular-nums font-medium text-[#0072CE] shrink-0">
                          N°231 · {cita.especialidad_codigo}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="truncate">
                          {cita.tipo_consulta_nombre || cita.especialidad}
                        </span>
                      </div>

                      {/* R7 Risk inline indicator */}
                      {cita.riesgo_inasistencia && (
                        <div
                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-red-700"
                          title={`${cita.no_asistencias_90d} inasistencia(s) en últimos 90 días (${fechasNoShow})`}
                        >
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>Riesgo inasistencia</span>
                          <span className="font-mono tabular-nums text-[10px] text-red-600/90">
                            ({cita.no_asistencias_90d} en 90d)
                          </span>
                        </div>
                      )}

                      {/* Post-cancellation slot outcome */}
                      {cita.estado === 'cancelada' && (
                        <div className="mt-1 text-[11px] font-medium">
                          {cita.cupo_liberado ? (
                            <span className="text-[#0072CE]">
                              Cupo liberado (≥ 60 min)
                            </span>
                          ) : (
                            <span className="text-amber-700">
                              Cupo perdido (&lt; 60 min)
                            </span>
                          )}
                        </div>
                      )}

                      {/* Allowed R1 action buttons */}
                      {transiciones.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {transiciones.map((destino) => {
                            const tMeta = ESTADO_META[destino] || {
                              label: destino,
                              actionLabel: destino,
                              actionClass:
                                'bg-white text-slate-700 border-[#E5E2EE] hover:bg-slate-50',
                            };
                            const isBusy = busyKey === `${cita.cita_id}:${destino}`;
                            return (
                              <button
                                key={destino}
                                type="button"
                                disabled={Boolean(busyKey)}
                                onClick={() => handleTransition(cita, destino)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border transition cursor-pointer disabled:opacity-50 ${tMeta.actionClass}`}
                              >
                                {isBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                                <span>{tMeta.actionLabel}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Discreet clock reference note */}
      <p className="text-[11px] text-slate-400 text-right">
        Referencia R2/R7:{' '}
        <span className="font-mono tabular-nums text-slate-500">
          {relojSimulado}
        </span>
      </p>
    </div>
  );
}
