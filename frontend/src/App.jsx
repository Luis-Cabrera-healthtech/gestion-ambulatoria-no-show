import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getApiBase,
  getCentros,
  getCuposLiberados,
  getRecordatorios,
  getReloj,
  resetDatos,
  setReloj,
} from './api/client.js';
import { SECRETARIAS, VIEW_META } from './utils/formatters.js';
import Sidebar from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import ToastStack from './components/Toast.jsx';
import OfferModal from './components/OfferModal.jsx';
import AgendaTab from './components/AgendaTab.jsx';
import CuposTab from './components/CuposTab.jsx';
import RecordatoriosTab from './components/RecordatoriosTab.jsx';
import DashboardTab from './components/DashboardTab.jsx';

export default function App() {
  const [centros, setCentros] = useState([]);
  const [centroId, setCentroId] = useState('CEN-01');
  const [secretaria, setSecretaria] = useState(SECRETARIAS[0]);
  const [relojSimulado, setRelojSimulado] = useState('2026-12-16 12:00');
  const [activeTab, setActiveTab] = useState('agenda');
  const [offerModalCupoId, setOfferModalCupoId] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [resetting, setResetting] = useState(false);
  const [updatingReloj, setUpdatingReloj] = useState(false);
  const [cuposDisponiblesCount, setCuposDisponiblesCount] = useState(0);
  const [recordatoriosRiesgoCount, setRecordatoriosRiesgoCount] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [bootstrapError, setBootstrapError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const toastIdRef = useRef(1);

  const pushToast = useCallback(({ variant = 'info', title, message, duration = 6000 }) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, variant, title, message }]);
    if (duration > 0) {
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    }
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const loadBootstrap = useCallback(async () => {
    setBootstrapError('');
    try {
      const [centrosRes, relojRes] = await Promise.all([getCentros(), getReloj()]);
      setCentros(centrosRes);
      if (relojRes?.reloj_simulado) {
        setRelojSimulado(relojRes.reloj_simulado);
      }
      if (centrosRes.length > 0 && !centrosRes.some((c) => c.centro_id === 'CEN-01')) {
        setCentroId(centrosRes[0].centro_id);
      }
    } catch (err) {
      setBootstrapError(err.message);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  const loadBadgeCounts = useCallback(async () => {
    try {
      const [cupos, recs] = await Promise.all([
        getCuposLiberados({ centro_id: centroId, estado: 'disponible' }),
        getRecordatorios({ centro_id: centroId }),
      ]);
      setCuposDisponiblesCount(cupos.length);
      setRecordatoriosRiesgoCount(recs.filter((r) => r.riesgo_inasistencia).length);
    } catch {
      // Keep previous counts if backend is temporarily unreachable
    }
  }, [centroId]);

  useEffect(() => {
    loadBadgeCounts();
  }, [loadBadgeCounts, refreshKey]);

  const handleUpdateReloj = async (nuevoReloj) => {
    setUpdatingReloj(true);
    try {
      const res = await setReloj(nuevoReloj);
      const updated = res.reloj_simulado || nuevoReloj;
      setRelojSimulado(updated);
      triggerRefresh();
      pushToast({
        variant: 'info',
        title: 'Reloj simulado actualizado',
        message: `Referencia: ${updated}. Reglas R2 y R7 recalculadas.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'No se pudo actualizar el reloj',
        message: err.message,
      });
    } finally {
      setUpdatingReloj(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      await resetDatos();
      setOfferModalCupoId(null);
      setRelojSimulado('2026-12-16 12:00');
      setBootstrapError('');
      await loadBootstrap();
      triggerRefresh();
      pushToast({
        variant: 'success',
        title: 'Datos restaurados',
        message: 'SQLite recargada desde 01_no_show/. Reloj en 2026-12-16 12:00.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Error al resetear datos',
        message: err.message,
      });
    } finally {
      setResetting(false);
    }
  };

  const activeCentro = useMemo(
    () => centros.find((c) => c.centro_id === centroId) || null,
    [centros, centroId]
  );

  const currentViewTitle = (VIEW_META[activeTab] || VIEW_META.agenda).title;

  return (
    <div className="min-h-screen flex bg-[#F6F5FA] text-[#0F172A]">
      <Sidebar
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        cuposDisponiblesCount={cuposDisponiblesCount}
        recordatoriosRiesgoCount={recordatoriosRiesgoCount}
        centros={centros}
        centroId={centroId}
        onChangeCentro={setCentroId}
        secretaria={secretaria}
        onChangeSecretaria={setSecretaria}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          title={currentViewTitle}
          centroId={centroId}
          centroNombre={activeCentro?.comuna_nombre || ''}
          relojSimulado={relojSimulado}
          onUpdateReloj={handleUpdateReloj}
          onReset={handleReset}
          resetting={resetting}
          updatingReloj={updatingReloj}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 px-4 lg:px-5 py-4 w-full max-w-[1600px]">
          {bootstrapError && (
            <div className="mb-4 rounded-md bg-white border border-red-200 border-l-[3px] border-l-[#EF4444] px-3.5 py-2.5 text-xs text-red-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span>
                <strong className="font-semibold">Sin conexión con el backend:</strong>{' '}
                {bootstrapError}
              </span>
              <button
                type="button"
                onClick={() => {
                  loadBootstrap();
                  triggerRefresh();
                }}
                className="px-2.5 py-1 rounded-md bg-[#5C246E] text-white text-[11px] font-medium hover:bg-[#481B57] transition cursor-pointer self-start sm:self-auto"
              >
                Reintentar
              </button>
            </div>
          )}

          {activeTab === 'agenda' && (
            <AgendaTab
              centroId={centroId}
              relojSimulado={relojSimulado}
              refreshKey={refreshKey}
              onDataChanged={triggerRefresh}
              onOpenOfferModal={(cupoId) => setOfferModalCupoId(cupoId)}
              onNotify={pushToast}
            />
          )}

          {activeTab === 'cupos' && (
            <CuposTab
              centroId={centroId}
              refreshKey={refreshKey}
              onOpenOfferModal={(cupoId) => setOfferModalCupoId(cupoId)}
            />
          )}

          {activeTab === 'recordatorios' && (
            <RecordatoriosTab
              centroId={centroId}
              refreshKey={refreshKey}
              onDataChanged={triggerRefresh}
              onOpenOfferModal={(cupoId) => setOfferModalCupoId(cupoId)}
              onNotify={pushToast}
            />
          )}

          {activeTab === 'panel' && <DashboardTab refreshKey={refreshKey} />}
        </main>

        <footer className="border-t border-[#E5E2EE] bg-white px-4 lg:px-5 py-2.5 flex flex-col sm:flex-row items-center justify-between gap-1 text-[11px] text-slate-400">
          <span>
            UC CHRISTUS · Datos 100% ficticios · Códigos Norma Técnica N°231 (DEIS)
          </span>
          <span className="font-mono">
            {getApiBase()} · {secretaria}
          </span>
        </footer>
      </div>

      {offerModalCupoId !== null && (
        <OfferModal
          cupoId={offerModalCupoId}
          secretaria={secretaria}
          onClose={() => setOfferModalCupoId(null)}
          onOfferCompleted={() => triggerRefresh()}
          onNotify={pushToast}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
