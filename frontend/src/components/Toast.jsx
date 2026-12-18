import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from 'lucide-react';

const VARIANT_STYLES = {
  success: {
    bar: 'border-l-[#10B981]',
    icon: CheckCircle2,
    iconColor: 'text-[#10B981]',
  },
  warning: {
    bar: 'border-l-[#F59E0B]',
    icon: AlertTriangle,
    iconColor: 'text-[#F59E0B]',
  },
  error: {
    bar: 'border-l-[#EF4444]',
    icon: XCircle,
    iconColor: 'text-[#EF4444]',
  },
  info: {
    bar: 'border-l-[#0072CE]',
    icon: Info,
    iconColor: 'text-[#0072CE]',
  },
};

export default function ToastStack({ toasts, onDismiss }) {
  if (!toasts.length) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-full max-w-sm px-4 sm:px-0 pointer-events-none">
      {toasts.map((t) => {
        const meta = VARIANT_STYLES[t.variant] || VARIANT_STYLES.info;
        const Icon = meta.icon;
        return (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 p-3 rounded-md bg-white border border-[#E5E2EE] border-l-[3px] shadow-md ${meta.bar}`}
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${meta.iconColor}`} />
            <div className="flex-1 min-w-0">
              {t.title && (
                <p className="text-xs font-semibold text-slate-900 leading-tight">
                  {t.title}
                </p>
              )}
              {t.message && (
                <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                  {t.message}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              aria-label="Cerrar notificación"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
