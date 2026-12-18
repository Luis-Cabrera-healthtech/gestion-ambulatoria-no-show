export const DIAS_AGENDA = [
  { value: '2026-12-16', label: 'Mié 16 Dic', short: '16 Dic' },
  { value: '2026-12-17', label: 'Jue 17 Dic', short: '17 Dic' },
  { value: '2026-12-18', label: 'Vie 18 Dic', short: '18 Dic' },
];

export const SECRETARIAS = [
  'María González',
  'Ana Pérez',
  'Camila Rojas',
];

export const VIEW_META = {
  agenda: {
    title: 'Agenda diaria',
    shortLabel: 'Agenda',
  },
  cupos: {
    title: 'Cupos liberados',
    shortLabel: 'Cupos Liberados',
  },
  recordatorios: {
    title: 'Recordatorios',
    shortLabel: 'Recordatorios',
  },
  panel: {
    title: 'Panel de jefatura',
    shortLabel: 'Panel Jefa',
  },
};

export const ESTADO_META = {
  agendada: {
    label: 'Agendada',
    barColor: '#94A3B8',
    barClass: 'border-l-[#94A3B8]',
    dotClass: 'bg-[#94A3B8]',
    textClass: 'text-slate-600',
    actionLabel: 'Agendar',
    actionClass:
      'bg-white text-slate-700 border-[#E5E2EE] hover:bg-slate-50 hover:border-slate-300',
  },
  confirmada: {
    label: 'Confirmada',
    barColor: '#0072CE',
    barClass: 'border-l-[#0072CE]',
    dotClass: 'bg-[#0072CE]',
    textClass: 'text-[#0072CE]',
    actionLabel: 'Confirmar',
    actionClass:
      'bg-white text-slate-700 border-[#E5E2EE] hover:bg-[#EFF6FF] hover:text-[#0072CE] hover:border-[#BFDBFE]',
  },
  llego: {
    label: 'Llegó',
    barColor: '#5C246E',
    barClass: 'border-l-[#5C246E]',
    dotClass: 'bg-[#5C246E]',
    textClass: 'text-[#5C246E]',
    actionLabel: 'Llegó',
    actionClass:
      'bg-white text-slate-700 border-[#E5E2EE] hover:bg-[#F5EEF8] hover:text-[#5C246E] hover:border-[#DEC5E8]',
  },
  atendida: {
    label: 'Atendida',
    barColor: '#10B981',
    barClass: 'border-l-[#10B981]',
    dotClass: 'bg-[#10B981]',
    textClass: 'text-emerald-700',
    actionLabel: 'Atendida',
    actionClass:
      'bg-white text-slate-700 border-[#E5E2EE] hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200',
  },
  cancelada: {
    label: 'Cancelada',
    barColor: '#F59E0B',
    barClass: 'border-l-[#F59E0B]',
    dotClass: 'bg-[#F59E0B]',
    textClass: 'text-amber-700',
    actionLabel: 'Cancelar',
    actionClass:
      'bg-white text-slate-600 border-[#E5E2EE] hover:bg-amber-50 hover:text-amber-800 hover:border-amber-200',
  },
  no_asistio: {
    label: 'No asistió',
    barColor: '#EF4444',
    barClass: 'border-l-[#EF4444]',
    dotClass: 'bg-[#EF4444]',
    textClass: 'text-red-700',
    actionLabel: 'No asistió',
    actionClass:
      'bg-white text-slate-600 border-[#E5E2EE] hover:bg-red-50 hover:text-red-700 hover:border-red-200',
  },
};

export const PRIORIDAD_META = {
  Alta: {
    label: 'Alta',
    dotClass: 'bg-red-500',
    textClass: 'text-red-700',
    badgeClass: 'bg-white text-red-700 border-red-200',
  },
  Media: {
    label: 'Media',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700',
    badgeClass: 'bg-white text-amber-700 border-amber-200',
  },
  Baja: {
    label: 'Baja',
    dotClass: 'bg-slate-400',
    textClass: 'text-slate-600',
    badgeClass: 'bg-white text-slate-600 border-[#E5E2EE]',
  },
};

export const RESULTADO_OFERTA_META = {
  aceptada: {
    label: 'Aceptó',
    dotClass: 'bg-[#10B981]',
    textClass: 'text-emerald-700',
  },
  rechazada: {
    label: 'Rechazó',
    dotClass: 'bg-[#EF4444]',
    textClass: 'text-red-700',
  },
  no_contesta: {
    label: 'No contestó',
    dotClass: 'bg-[#F59E0B]',
    textClass: 'text-amber-700',
  },
};

export const ESTADO_CUPO_META = {
  disponible: {
    label: 'Disponible',
    dotClass: 'bg-[#0072CE]',
    textClass: 'text-[#0072CE]',
  },
  recuperado: {
    label: 'Recuperado',
    dotClass: 'bg-[#10B981]',
    textClass: 'text-emerald-700',
  },
};

export function toDatetimeLocalValue(valor) {
  if (!valor) return '2026-12-16T12:00';
  return String(valor).trim().slice(0, 16).replace(' ', 'T');
}

export function fromDatetimeLocalValue(valor) {
  if (!valor) return '2026-12-16 12:00';
  return String(valor).trim().slice(0, 16).replace('T', ' ');
}

export function extractFecha(fechaHora) {
  if (!fechaHora) return '';
  return String(fechaHora).slice(0, 10);
}

export function extractHora(fechaHora) {
  if (!fechaHora) return '';
  const clean = String(fechaHora).replace('T', ' ');
  return clean.slice(11, 16);
}

export function formatFechaCorta(fechaStr) {
  if (!fechaStr) return '—';
  const found = DIAS_AGENDA.find((d) => d.value === String(fechaStr).slice(0, 10));
  if (found) return found.label;
  return String(fechaStr).slice(0, 10);
}

export function formatFechaHora(fechaHora) {
  if (!fechaHora) return '—';
  const fecha = extractFecha(fechaHora);
  const hora = extractHora(fechaHora);
  return `${formatFechaCorta(fecha)} · ${hora}`;
}
