import {
  BarChart3,
  BellRing,
  CalendarDays,
  TicketCheck,
  X,
} from 'lucide-react';
import { SECRETARIAS } from '../utils/formatters.js';

const NAV_ITEMS = [
  { id: 'agenda', label: 'Agenda', icon: CalendarDays },
  { id: 'cupos', label: 'Cupos Liberados', icon: TicketCheck },
  { id: 'recordatorios', label: 'Recordatorios', icon: BellRing },
  { id: 'panel', label: 'Panel Jefa', icon: BarChart3 },
];

export default function Sidebar({
  activeTab,
  onChangeTab,
  cuposDisponiblesCount,
  recordatoriosRiesgoCount,
  centros,
  centroId,
  onChangeCentro,
  secretaria,
  onChangeSecretaria,
  mobileOpen,
  onCloseMobile,
}) {
  const handleSelectTab = (id) => {
    onChangeTab(id);
    if (onCloseMobile) onCloseMobile();
  };

  const sidebarContent = (
    <aside
      style={{
        background: 'linear-gradient(180deg, #13163D 0%, #2C1A57 55%, #52216B 100%)',
      }}
      className="w-[220px] shrink-0 text-[#E9E4F5] border-r border-[#3B256B] flex flex-col h-full"
    >
      {/* Institutional brand header */}
      <div className="h-[55px] px-4 border-b border-white/15 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 leading-tight">
          <div className="font-serif font-bold tracking-wide text-[16px] truncate">
            <span className="text-[#5BB2FF]">UC</span>{' '}
            <span className="text-white">CHRISTUS</span>
          </div>
          <div className="text-[10px] font-medium text-[#C9BEE0] truncate mt-0.5">
            Gestión Ambulatoria · No-Show
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1 rounded-md text-[#E9E4F5] hover:bg-white/15 transition cursor-pointer"
          aria-label="Cerrar menú lateral"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation */}
      <nav
        className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-1"
        aria-label="Navegación principal"
      >
        <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/45">
          Operación
        </div>
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelectTab(id)}
              className={`relative w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-[13px] transition cursor-pointer text-left border-l-[3px] ${
                isActive
                  ? 'bg-white/15 border-l-[#38BDF8] text-white font-semibold'
                  : 'border-l-transparent text-[#E9E4F5] font-medium hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-[#5BB2FF]' : 'text-[#C9BEE0]'
                  }`}
                  strokeWidth={1.8}
                />
                <span className="truncate">{label}</span>
              </span>

              {id === 'cupos' && cuposDisponiblesCount > 0 && (
                <span
                  className="font-mono tabular-nums text-[11px] font-semibold text-[#5BB2FF] bg-[#0072CE]/20 px-1.5 py-0.5 rounded"
                  title="Cupos disponibles"
                >
                  {cuposDisponiblesCount}
                </span>
              )}

              {id === 'recordatorios' && recordatoriosRiesgoCount > 0 && (
                <span
                  className="font-mono tabular-nums text-[11px] font-semibold text-red-200 bg-red-500/25 px-1.5 py-0.5 rounded"
                  title="Citas agendadas con riesgo de inasistencia (R7)"
                >
                  {recordatoriosRiesgoCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom pinned context: Centro & Secretaria adapted to dark gradient */}
      <div className="border-t border-white/15 p-3 space-y-2.5 shrink-0">
        <div>
          <label
            htmlFor="sidebar-centro"
            className="block text-[10px] font-semibold uppercase tracking-wider text-white/55 mb-1"
          >
            Centro
          </label>
          <select
            id="sidebar-centro"
            value={centroId}
            onChange={(e) => onChangeCentro(e.target.value)}
            className="w-full h-8 px-2 rounded-md border border-white/20 bg-white/10 text-xs font-medium text-white focus:outline-none focus:border-[#5BB2FF] focus:ring-1 focus:ring-[#5BB2FF] transition"
          >
            {centros.length === 0 ? (
              <option value="CEN-01" className="bg-white text-slate-900">
                CEN-01 · Cargando…
              </option>
            ) : (
              centros.map((c) => (
                <option
                  key={c.centro_id}
                  value={c.centro_id}
                  className="bg-white text-slate-900"
                >
                  {c.centro_id} · {c.comuna_nombre || c.nombre}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label
            htmlFor="sidebar-secretaria"
            className="block text-[10px] font-semibold uppercase tracking-wider text-white/55 mb-1"
          >
            Secretaria
          </label>
          <select
            id="sidebar-secretaria"
            value={secretaria}
            onChange={(e) => onChangeSecretaria(e.target.value)}
            className="w-full h-8 px-2 rounded-md border border-white/20 bg-white/10 text-xs font-medium text-white focus:outline-none focus:border-[#5BB2FF] focus:ring-1 focus:ring-[#5BB2FF] transition"
          >
            {SECRETARIAS.map((name) => (
              <option key={name} value={name} className="bg-white text-slate-900">
                {name}
              </option>
            ))}
          </select>
        </div>

        <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[10px] font-mono text-white/50">
          <span>Norma N°231</span>
          <span>DEIS v1.0</span>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop fixed sticky sidebar */}
      <div className="hidden lg:block sticky top-0 h-screen shrink-0 z-20">
        {sidebarContent}
      </div>

      {/* Mobile overlay drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex bg-slate-900/45"
          onClick={(e) => {
            if (e.target === e.currentTarget && onCloseMobile) onCloseMobile();
          }}
        >
          <div className="h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
