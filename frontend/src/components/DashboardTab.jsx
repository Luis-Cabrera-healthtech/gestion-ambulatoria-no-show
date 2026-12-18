import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Loader2,
  Lock,
} from 'lucide-react';
import { getDashboard, getOfertas } from '../api/client.js';
import { RESULTADO_OFERTA_META, formatFechaHora } from '../utils/formatters.js';

export default function DashboardTab({ refreshKey }) {
  const [dashboard, setDashboard] = useState(null);
  const [ofertas, setOfertas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showPerdidosDetalle, setShowPerdidosDetalle] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dash, hist] = await Promise.all([getDashboard(), getOfertas()]);
      setDashboard(dash);
      setOfertas(hist);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  if (loading) {
    return (
      <div className="bg-white rounded-md border border-[#E5E2EE] p-14 flex flex-col items-center justify-center gap-2 text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin text-[#5C246E]" />
        <p className="text-xs font-medium">Calculando indicadores y auditoría…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-md bg-white border border-red-200 border-l-[3px] border-l-[#EF4444] px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
        <span>{error}</span>
      </div>
    );
  }

  if (!dashboard) return null;

  const motivosMap = {};
  (dashboard.perdidos_por_motivo || []).forEach((m) => {
    motivosMap[m.codigo] = m.cantidad;
  });

  const perdidosNoShow = motivosMap.no_asistio ?? 0;
  const perdidosCancelacionTardia = motivosMap.cancelacion_tardia_menor_60m ?? 0;
  const porEspecialidad = dashboard.por_especialidad || [];
  const detallePerdidos = dashboard.detalle_perdidos || [];

  const kpis = [
    {
      label: 'Cupos liberados',
      value: dashboard.liberados,
      note: 'Cancelaciones ≥ 60 min',
      color: 'text-[#5C246E]',
      topBar: 'border-t-[#5C246E]',
      bg: 'bg-white',
    },
    {
      label: 'Recuperados',
      value: dashboard.recuperados,
      note: 'Reasignados desde lista',
      color: 'text-emerald-700',
      topBar: 'border-t-[#10B981]',
      bg: 'bg-white',
    },
    {
      label: 'Disponibles',
      value: dashboard.disponibles,
      note: 'Pendientes de asignar',
      color: 'text-[#0072CE]',
      topBar: 'border-t-[#0072CE]',
      bg: 'bg-white',
    },
    {
      label: 'Perdidos no-show',
      value: perdidosNoShow,
      note: 'Inasistencias (no_asistio)',
      color: 'text-red-700',
      topBar: 'border-t-[#EF4444]',
      bg: 'bg-white',
    },
    {
      label: 'Cancelación tardía',
      value: perdidosCancelacionTardia,
      note: 'Canceladas < 60 min',
      color: 'text-amber-700',
      topBar: 'border-t-[#F59E0B]',
      bg: 'bg-white',
    },
    {
      label: 'Tasa recuperación',
      value: `${dashboard.tasa_recuperacion}%`,
      note: `${dashboard.recuperados} / ${dashboard.liberados} liberados`,
      color: 'text-[#5C246E]',
      topBar: 'border-t-[#5C246E]',
      bg: 'bg-[#F5EEF8]/60',
    },
  ];

  return (
    <div className="space-y-4">
      {/* Sub-header context line */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-500">
        <span>
          Indicadores al reloj{' '}
          <span className="font-mono tabular-nums font-medium text-slate-700">
            {dashboard.reloj_simulado}
          </span>{' '}
          sobre{' '}
          <span className="font-mono tabular-nums font-medium text-slate-700">
            {dashboard.total_citas}
          </span>{' '}
          citas totales.
        </span>
        <span className="text-slate-600">
          Alto riesgo agendados:{' '}
          <span className="font-mono tabular-nums font-semibold text-red-700">
            {dashboard.pacientes_alto_riesgo_agendados}
          </span>
        </span>
      </div>

      {/* Institutional 6-column KPI strip */}
      <div className="bg-white border border-[#E5E2EE] rounded-md overflow-hidden grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 xl:divide-x divide-[#E5E2EE]">
        {kpis.map((k, idx) => (
          <div
            key={k.label}
            className={`p-4 flex flex-col justify-between gap-2 border-t-2 ${k.topBar} ${k.bg} ${
              idx % 2 === 1 ? 'border-l border-[#E5E2EE] md:border-l-0' : ''
            } ${idx >= 3 ? 'md:border-t md:border-t-[#E5E2EE] xl:border-t-2' : ''}`}
          >
            <span className="text-[11px] font-medium text-slate-500">
              {k.label}
            </span>
            <div>
              <p
                className={`font-mono tabular-nums text-2xl font-semibold tracking-tight leading-none ${k.color}`}
              >
                {k.value}
              </p>
              <p className="text-[11px] text-slate-400 mt-1.5">{k.note}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Breakdown by specialty + collapsible lost detail */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        <section className="bg-white rounded-md border border-[#E5E2EE] overflow-hidden">
          <div className="px-4 py-2.5 bg-[#FAF9FC] border-b border-[#E5E2EE]">
            <h3 className="text-xs font-semibold text-[#5C246E]">
              Resumen por especialidad (Norma N°231)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E2EE] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2 px-4">Especialidad</th>
                  <th className="py-2 px-3 text-right">Lib.</th>
                  <th className="py-2 px-3 text-right">Rec.</th>
                  <th className="py-2 px-3 text-right">Disp.</th>
                  <th className="py-2 px-4 text-right">Perd.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2EE]">
                {porEspecialidad.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      Sin movimientos registrados.
                    </td>
                  </tr>
                ) : (
                  porEspecialidad.map((row) => (
                    <tr key={row.especialidad_codigo} className="hover:bg-[#F6F5FA]">
                      <td className="py-2 px-4">
                        <span className="font-medium text-slate-800">
                          {row.especialidad}
                        </span>
                        <span className="ml-1.5 font-mono tabular-nums text-[10px] font-medium text-[#0072CE]">
                          N°231 · {row.especialidad_codigo}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-[#5C246E] font-medium">
                        {row.liberados}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                        {row.recuperados}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-[#0072CE]">
                        {row.disponibles}
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-red-700">
                        {row.perdidos}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white rounded-md border border-[#E5E2EE] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowPerdidosDetalle((prev) => !prev)}
            className="w-full px-4 py-2.5 bg-[#FAF9FC] border-b border-[#E5E2EE] flex items-center justify-between text-left hover:bg-[#F5EEF8]/60 transition cursor-pointer"
          >
            <div>
              <h3 className="text-xs font-semibold text-[#5C246E]">
                Detalle de cupos perdidos{' '}
                <span className="font-mono tabular-nums text-slate-500">
                  ({detallePerdidos.length})
                </span>
              </h3>
              <p className="text-[11px] text-slate-500">
                no_asistio, cancelación tardía (&lt; 60 min) y expirados
              </p>
            </div>
            {showPerdidosDetalle ? (
              <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>

          {showPerdidosDetalle && (
            <div className="divide-y divide-[#E5E2EE] max-h-72 overflow-y-auto">
              {detallePerdidos.length === 0 ? (
                <p className="px-4 py-6 text-xs text-center text-slate-400">
                  No se registran cupos perdidos.
                </p>
              ) : (
                detallePerdidos.map((p, idx) => (
                  <div key={`${p.cita_id}-${idx}`} className="px-4 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-slate-800">
                          {p.cita_id}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-600">{p.especialidad}</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono text-slate-400">Box {p.box}</span>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500">
                        {formatFechaHora(p.fecha_hora)}
                      </span>
                    </div>
                    <p className="text-[11px] text-red-700 mt-0.5">{p.motivo}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>

      {/* Immutable Offers Audit Table */}
      <section className="bg-white rounded-md border border-[#E5E2EE] overflow-hidden">
        <div className="px-4 py-2.5 bg-[#FAF9FC] border-b border-[#E5E2EE] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="w-3.5 h-3.5 text-[#5C246E] shrink-0" />
            <h3 className="text-xs font-semibold text-[#5C246E] truncate">
              Auditoría inmutable de ofertas{' '}
              <span className="font-mono tabular-nums text-slate-500">
                ({ofertas.length})
              </span>
            </h3>
          </div>
          <span className="font-mono text-[10px] font-semibold text-[#5C246E] border border-[#DEC5E8] bg-[#F5EEF8] px-2 py-0.5 rounded shrink-0">
            APPEND-ONLY · R5
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-white border-b border-[#E5E2EE] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2.5 px-3.5">#ID</th>
                <th className="py-2.5 px-3.5">Registrada</th>
                <th className="py-2.5 px-3.5">Cupo / Origen</th>
                <th className="py-2.5 px-3.5">Especialidad</th>
                <th className="py-2.5 px-3.5">Bloque / Box</th>
                <th className="py-2.5 px-3.5">Paciente</th>
                <th className="py-2.5 px-3.5">Resultado</th>
                <th className="py-2.5 px-3.5">Motivo selección</th>
                <th className="py-2.5 px-3.5">Nueva cita</th>
                <th className="py-2.5 px-3.5">Notas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2EE]">
              {ofertas.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 px-4 text-center text-slate-400">
                    Sin ofertas registradas. Libera una cita en Agenda o gestiona un cupo disponible.
                  </td>
                </tr>
              ) : (
                ofertas.map((o) => {
                  const resMeta =
                    RESULTADO_OFERTA_META[o.resultado] || RESULTADO_OFERTA_META.no_contesta;
                  return (
                    <tr key={o.oferta_id} className="hover:bg-[#F6F5FA]">
                      <td className="py-2.5 px-3.5 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        #{o.oferta_id}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
                        {formatFechaHora(o.creada_en)}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono tabular-nums whitespace-nowrap">
                        <span className="font-medium text-slate-800">#{o.cupo_id}</span>
                        <span className="block text-[10px] text-slate-400">
                          {o.cita_origen_id} · {o.centro_id}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <span className="font-medium text-slate-800">
                          {o.cupo_especialidad}
                        </span>
                        <span className="block font-mono tabular-nums text-[10px] font-medium text-[#0072CE]">
                          N°231 · {o.cupo_especialidad_codigo}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 font-mono tabular-nums whitespace-nowrap text-slate-700">
                        <span>{formatFechaHora(o.cupo_fecha_hora)}</span>
                        <span className="block text-[10px] text-slate-400">
                          Box {o.cupo_box} · {o.cupo_profesional_id}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {o.paciente_id}
                      </td>
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${resMeta.textClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${resMeta.dotClass}`} />
                          {resMeta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 text-[11px] text-slate-600 max-w-xs leading-snug">
                        {o.motivo_seleccion || '—'}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                        {o.resultado === 'aceptada' && o.nueva_cita_id
                          ? o.nueva_cita_id
                          : '—'}
                      </td>
                      <td
                        className="py-2.5 px-3.5 text-[11px] text-slate-500 max-w-[160px] truncate"
                        title={o.notas || ''}
                      >
                        {o.notas || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
