import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Loader2,
  Menu,
  RotateCcw,
} from 'lucide-react';
import {
  fromDatetimeLocalValue,
  toDatetimeLocalValue,
} from '../utils/formatters.js';

export default function TopBar({
  title,
  centroId,
  centroNombre,
  relojSimulado,
  onUpdateReloj,
  onReset,
  resetting,
  updatingReloj,
  onOpenMobileMenu,
}) {
  const [draftReloj, setDraftReloj] = useState(toDatetimeLocalValue(relojSimulado));

  useEffect(() => {
    setDraftReloj(toDatetimeLocalValue(relojSimulado));
  }, [relojSimulado]);

  const relojNormalizado = fromDatetimeLocalValue(draftReloj);
  const relojDirty = relojNormalizado !== relojSimulado;

  const handleApplyReloj = (e) => {
    e.preventDefault();
    if (!draftReloj) return;
    onUpdateReloj(relojNormalizado);
  };

  const handleRelojBlur = () => {
    if (draftReloj && relojDirty && !updatingReloj) {
      onUpdateReloj(relojNormalizado);
    }
  };

  return (
    <header className="sticky top-0 z-20 bg-white border-b border-[#E5E2EE] shrink-0">
      {/* 3px institutional gradient top line */}
      <div
        className="h-[3px] w-full"
        style={{ background: 'linear-gradient(90deg, #0072CE 0%, #5C246E 100%)' }}
      />
      <div className="h-[52px] px-4 lg:px-5 flex items-center justify-between gap-3">
        {/* Left: View Title */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-1.5 -ml-1 rounded-md text-slate-600 hover:bg-[#F5EEF8] hover:text-[#5C246E] transition cursor-pointer"
            aria-label="Abrir navegación"
          >
            <Menu className="w-4 h-4" />
          </button>
          <h1 className="text-[15px] font-semibold text-[#13163D] tracking-tight truncate">
            {title}
          </h1>
          <span className="hidden sm:inline-block h-3.5 w-px bg-[#E5E2EE]" />
          <span className="hidden sm:inline-block font-mono text-[11px] font-medium text-[#0072CE] truncate">
            {centroId}
            {centroNombre ? ` · ${centroNombre}` : ''}
          </span>
        </div>

        {/* Right: Simulated clock + Reset */}
        <div className="flex items-center gap-2 shrink-0">
          <form
            onSubmit={handleApplyReloj}
            className="flex items-center h-8 rounded-md border border-[#E5E2EE] bg-[#F6F5FA] overflow-hidden focus-within:border-[#5C246E] focus-within:ring-1 focus-within:ring-[#5C246E] transition"
          >
            <span className="hidden md:flex items-center gap-1 pl-2.5 pr-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 border-r border-[#E5E2EE] h-full bg-white">
              <Clock className="w-3 h-3 text-[#0072CE]" />
              Reloj
            </span>
            <input
              type="datetime-local"
              value={draftReloj}
              onChange={(e) => setDraftReloj(e.target.value)}
              onBlur={handleRelojBlur}
              aria-label="Fecha y hora simulada"
              className="bg-transparent px-2 text-xs font-mono tabular-nums font-medium text-slate-800 focus:outline-none h-full w-[166px] sm:w-[178px]"
            />
            {relojDirty && (
              <button
                type="submit"
                disabled={updatingReloj}
                className="h-full px-2.5 bg-[#5C246E] text-white text-[11px] font-medium hover:bg-[#481B57] transition flex items-center gap-1 cursor-pointer"
                title="Aplicar hora simulada en /api/reloj"
              >
                {updatingReloj ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Check className="w-3 h-3" />
                )}
                <span className="hidden sm:inline">Aplicar</span>
              </button>
            )}
          </form>

          <button
            type="button"
            onClick={onReset}
            disabled={resetting}
            className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md border border-[#E5E2EE] bg-white text-xs font-medium text-slate-600 hover:text-red-700 hover:border-red-200 hover:bg-red-50/40 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
            title="Recargar datos iniciales desde 01_no_show/"
          >
            {resetting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">Resetear datos</span>
          </button>
        </div>
      </div>
    </header>
  );
}
