// ============================================================================
// MOTOR MONITOR — FUTTTURA CONTROL STATION · TINI ERAS EDITION
// CONTROL THE ENERGY · MONITOR THE FUTURE
// ============================================================================

import React, { useEffect, useState, useMemo } from 'react';
import {
  Activity, AlertTriangle, ArrowRight, Bell, CheckCircle2, Cpu, Database,
  Download, FlaskConical, History, LayoutDashboard, Play, Radio,
  RefreshCw, RotateCcw, Settings, ShieldAlert, Sparkles, Square, Thermometer,
  User, Zap
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, LineChart, Line,
  XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine
} from 'recharts';
import {
  API_BASE, fetchStatus, fetchMeasurements, fetchAlerts, resolveAlert, saveConfig, runSimulation, togglePump
} from './services/api';

// Definicion de las 6 secciones y su identidad cromatica por Era
const SECTIONS = [
  { id: 'dashboard',   num: '01', label: 'Inicio',        era: 'Violetta Era',            icon: LayoutDashboard, grad: 'from-[#C084FC] to-[#F472B6]' },
  { id: 'monitoring',  num: '02', label: 'Monitoreo',     era: 'TINI TINI TINI Era',      icon: Activity,        grad: 'from-[#F72585] via-[#7B2FF7] to-[#2563EB]' },
  { id: 'anomalies',   num: '03', label: 'Anomalías',     era: 'Un Mechón de Pelo Era',   icon: AlertTriangle,   grad: 'from-[#475569] to-[#1E293B]' },
  { id: 'history',     num: '04', label: 'Historial',     era: 'Futttura Renacimiento',   icon: History,         grad: 'from-[#38E8FF] to-[#7B2FF7]' },
  { id: 'experiments', num: '05', label: 'Experimentos',  era: 'Futttura Renacimiento',   icon: FlaskConical,    grad: 'from-[#F72585] to-[#7B2FF7]' },
  { id: 'settings',    num: '06', label: 'Configuración', era: 'Cupido Era',              icon: Settings,        grad: 'from-[#F72585] to-[#2563EB]' }
];

const DEFAULT_CFG = {
  tempWarning: 32,
  tempCritical: 38,
  currWarning: 0.3,
  currCritical: 0.5,
  refreshIntervalMs: 2000,
  visualAlerts: true,
  zScoreLimit: 2.5
};

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [now, setNow] = useState(new Date());
  const [serverConn, setServerConn] = useState('CONECTANDO');
  const [systemState, setSystemState] = useState({
    esp32Status: 'OFFLINE',
    mqttConnected: false,
    dbConnected: false,
    lastSeen: null,
    latestMeasurement: null
  });
  const [measurements, setMeasurements] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [selectedAlert, setSelectedAlert] = useState(null);
  const [config, setConfig] = useState(DEFAULT_CFG);
  const [savingCfg, setSavingCfg] = useState(false);
  const [cfgSavedMsg, setCfgSavedMsg] = useState('');
  const [showProfile, setShowProfile] = useState(false);
  const [userName, setUserName] = useState(() => localStorage.getItem('mm_user') || 'Estación Académica');

  // Filtros de Historial
  const [filterType, setFilterType] = useState('ALL');
  const [filterState, setFilterState] = useState('ALL');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');

  // Estado de Experimentos
  const [selectedScenario, setSelectedScenario] = useState('NORMAL');
  const [expRunning, setExpRunning] = useState(false);
  const [expHistory, setExpHistory] = useState([]);
  const [expSeries, setExpSeries] = useState([]);

  // Reloj en vivo del Header
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Carga inicial desde MongoDB + suscripcion SSE en tiempo real
  const refreshAll = async () => {
    try {
      const [st, meas, al] = await Promise.all([
        fetchStatus(),
        fetchMeasurements(150),
        fetchAlerts()
      ]);
      if (st.systemState) setSystemState(st.systemState);
      if (st.config) setConfig(st.config);
      setMeasurements(meas);
      setAlerts(al);
      if (al.length > 0 && !selectedAlert) setSelectedAlert(al[0]);
      setServerConn('ONLINE');
    } catch {
      setServerConn('OFFLINE');
    }
  };

  useEffect(() => {
    refreshAll();
    const evtSource = new EventSource(API_BASE + '/stream');
    evtSource.onopen = () => setServerConn('ONLINE');
    evtSource.onerror = () => setServerConn('ERROR');

    evtSource.addEventListener('status', (e) => setSystemState(JSON.parse(e.data)));
    evtSource.addEventListener('telemetry', (e) => {
      const payload = JSON.parse(e.data);
      setSystemState(payload.systemState);
      setMeasurements((prev) => [payload.measurement, ...prev].slice(0, 200));
      fetchAlerts().then(setAlerts).catch(() => {});
    });
    evtSource.addEventListener('config', (e) => setConfig(JSON.parse(e.data)));

    return () => evtSource.close();
  }, []);

  const currentSec = SECTIONS.find((s) => s.id === activeTab) || SECTIONS[0];
  const latest = systemState.latestMeasurement || measurements[0] || null;
  const activeAlerts = alerts.filter((a) => a.status === 'ACTIVA');
  const critAlerts = alerts.filter((a) => a.severity === 'CRITICA' || a.severity === 'ERROR');
  const warnAlerts = alerts.filter((a) => a.severity === 'ADVERTENCIA');
  const infoAlerts = alerts.filter((a) => a.severity !== 'CRITICA' && a.severity !== 'ERROR' && a.severity !== 'ADVERTENCIA');

  const tempVal = latest && latest.temperature !== null && latest.temperature > -55 ? latest.temperature : null;
  const currVal = latest && latest.currentAvailable && latest.current !== null ? latest.current : null;

  // Datos ordenados para graficas
  const chartData = useMemo(() => {
    return [...measurements]
      .slice(0, 40)
      .reverse()
      .map((m) => ({
        hora: new Date(m.timestamp).toLocaleTimeString('es-MX', { hour12: false }),
        temp: m.temperature !== null && m.temperature > -55 ? m.temperature : null,
        ewma: m.ewmaTemp || null,
        curr: m.currentAvailable ? m.current : null
      }));
  }, [measurements]);

  // Historial filtrado
  const filteredHistory = useMemo(() => {
    return measurements.filter((m) => {
      if (filterType === 'REAL' && m.isSimulated) return false;
      if (filterType === 'SIM' && !m.isSimulated) return false;
      if (filterState !== 'ALL' && m.motorStatus !== filterState) return false;
      const d = new Date(m.timestamp).toISOString().slice(0, 10);
      if (filterFrom && d < filterFrom) return false;
      if (filterTo && d > filterTo) return false;
      return true;
    });
  }, [measurements, filterType, filterState, filterFrom, filterTo]);

  const histStats = useMemo(() => {
    const validT = filteredHistory.filter((m) => m.temperature !== null && m.temperature > -55);
    const validC = filteredHistory.filter((m) => m.currentAvailable && m.current !== null);
    const avgT = validT.length ? (validT.reduce((a, b) => a + b.temperature, 0) / validT.length).toFixed(2) : '--';
    const avgC = validC.length ? (validC.reduce((a, b) => a + b.current, 0) / validC.length).toFixed(2) : '--';
    return { total: filteredHistory.length, avgT, avgC };
  }, [filteredHistory]);

  // Exportar registros a CSV
  const exportCSV = () => {
    const header = 'ID,Fecha,Hora,Temperatura_C,Corriente_A,Estado,Origen,ZScore\n';
    const rows = filteredHistory.map((m) => {
      const dt = new Date(m.timestamp);
      return [
        m._id,
        dt.toLocaleDateString('es-MX'),
        dt.toLocaleTimeString('es-MX', { hour12: false }),
        m.temperature !== null && m.temperature > -55 ? m.temperature : 'ERROR',
        m.currentAvailable && m.current !== null ? m.current : 'N/D',
        m.motorStatus,
        m.isSimulated ? 'SIMULADO' : 'REAL',
        m.zScoreTemp
      ].join(',');
    }).join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'motor-monitor-historial.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Ejecutar experimento controlado
  const handleStartExperiment = async () => {
    setExpRunning(true);
    const start = Date.now();
    try {
      const res = await runSimulation(selectedScenario);
      const dur = ((Date.now() - start) / 1000).toFixed(2) + 's';
      setExpHistory((prev) => [{
        id: Date.now(),
        name: selectedScenario,
        date: new Date().toLocaleString('es-MX'),
        duration: dur,
        result: res.motorStatus
      }, ...prev]);
      setExpSeries((prev) => [...prev.slice(-14), {
        paso: '#' + (prev.length + 1),
        temp: res.temperature > -55 ? res.temperature : 0,
        curr: res.current ?? 0
      }]);
    } finally {
      setExpRunning(false);
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingCfg(true);
    setCfgSavedMsg('');
    try {
      const updated = await saveConfig(config);
      setConfig(updated);
      setCfgSavedMsg('Configuración guardada en MongoDB.');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleRestoreDefaults = async () => {
    setConfig(DEFAULT_CFG);
    await saveConfig(DEFAULT_CFG);
    setCfgSavedMsg('Valores predeterminados restaurados.');
  };

  // Fondos dinamicos por Era
  const eraBackground = {
    dashboard:   'bg-gradient-to-b from-[#F3E8FF] via-[#FCE7F3] to-[#FFFFFF] text-[#2E1065]',
    monitoring:  'bg-gradient-to-br from-[#581C87] via-[#86198F] to-[#1E1B4B]',
    anomalies:   'bg-gradient-to-br from-[#334155] via-[#475569] to-[#1E293B]',
    history:     'bg-gradient-to-br from-[#082F49] via-[#0F172A] to-[#1E1B4B]',
    experiments: 'bg-gradient-to-br from-[#0B1120] via-[#172554] to-[#312E81]',
    settings:    'bg-gradient-to-br from-[#831843] via-[#4C0519] to-[#1E3A8A]',
    profile:     'bg-gradient-to-br from-[#11112B] via-[#20204A] to-[#1a0f3c]'
  }[activeTab];

  const badgeClass = (st) => {
    if (st === 'ONLINE' || st === 'NORMAL' || st === 'EN LÍNEA') return 'bg-cyan-500/20 text-[#38E8FF] border-[#38E8FF]/50';
    if (st === 'ADVERTENCIA' || st === 'ELEVADA' || st === 'WARNING' || st === 'DEMO') return 'bg-amber-500/20 text-amber-300 border-amber-400/60';
    if (st === 'CRITICO' || st === 'CRITICA' || st === 'CRITICAL' || st === 'ERROR' || st === 'ERROR_SENSOR') return 'bg-rose-600/30 text-rose-300 border-rose-500';
    return 'bg-slate-700/40 text-slate-300 border-slate-600';
  };

  return (
    <div className={`min-h-screen text-white flex flex-col lg:flex-row transition-colors duration-500 ${eraBackground}`}>
      {/* SIDEBAR PERSISTENTE */}
      <aside className="w-full lg:w-72 shrink-0 bg-[#0d0d22]/90 border-b lg:border-b-0 lg:border-r border-white/10 backdrop-blur-xl flex flex-col justify-between z-20">
        <div>
          <div className="p-5 border-b border-white/10 flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#F72585] via-[#7B2FF7] to-[#38E8FF] flex items-center justify-center shadow-lg shadow-[#F72585]/30">
              <Zap className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="font-futttura text-lg font-black tracking-wider title-chrome">MOTOR MONITOR</h1>
              <p className="text-[10px] tracking-[0.18em] text-[#B388FF] uppercase">FUTTTURA CONTROL STATION</p>
            </div>
          </div>

          <nav className="p-3 space-y-1.5">
            {SECTIONS.map((s) => {
              const Icon = s.icon;
              const active = activeTab === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => setActiveTab(s.id)}
                  className={`w-full px-3.5 py-2.5 rounded-xl flex items-center justify-between text-left transition-all ${
                    active ? `bg-gradient-to-r ${s.grad} text-white shadow-lg` : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>
                      <span className="block text-xs font-bold">{s.num}. {s.label}</span>
                      <span className={`block text-[10px] ${active ? 'text-white/85' : 'text-slate-400'}`}>{s.era}</span>
                    </span>
                  </span>
                  {s.id === 'anomalies' && activeAlerts.length > 0 && (
                    <span className="px-2 py-0.5 text-[10px] rounded-full bg-white text-[#F72585] font-bold">
                      {activeAlerts.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 space-y-2 text-[11px] bg-black/20">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Conexión Servidor</span>
            <span className={`px-2 py-0.5 rounded-full border text-[10px] ${badgeClass(serverConn)}`}>{serverConn}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">ESP32 Hardware</span>
            <span className={`px-2 py-0.5 rounded-full border text-[10px] ${badgeClass(systemState.esp32Status)}`}>{systemState.esp32Status}</span>
          </div>
          <div className="flex items-center justify-between text-slate-500 pt-1">
            <span>v2.0 FUTTTURA</span>
            <span>CONTROL THE ENERGY</span>
          </div>
        </div>
      </aside>

      {/* CONTENIDO PRINCIPAL */}
      <div className="flex-1 flex flex-col min-w-0 relative overflow-hidden">
        {/* Particulas / Confeti flotante animado segun la Era */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
          {[
            { top: '12%', left: '24%', delay: '0s',   dur: '6.5s', size: 20 },
            { top: '26%', left: '78%', delay: '1.2s', dur: '8s',   size: 26 },
            { top: '44%', left: '34%', delay: '2.1s', dur: '7.2s', size: 16 },
            { top: '62%', left: '84%', delay: '0.6s', dur: '9s',   size: 22 },
            { top: '76%', left: '28%', delay: '1.8s', dur: '7.5s', size: 24 },
            { top: '18%', left: '54%', delay: '2.7s', dur: '8.5s', size: 18 },
            { top: '52%', left: '62%', delay: '0.9s', dur: '6.8s', size: 20 },
            { top: '84%', left: '68%', delay: '1.5s', dur: '7.8s', size: 18 },
            { top: '36%', left: '91%', delay: '2.4s', dur: '8.2s', size: 16 },
            { top: '68%', left: '48%', delay: '0.3s', dur: '7.0s', size: 22 }
          ].map((p, idx) => {
            const color = activeTab === 'dashboard' ? (idx % 2 === 0 ? '#A855F7' : '#EC4899')
              : activeTab === 'monitoring' ? (idx % 2 === 0 ? '#F72585' : '#38E8FF')
              : activeTab === 'anomalies' ? (idx % 2 === 0 ? '#F59E0B' : '#EF4444')
              : activeTab === 'settings' ? (idx % 2 === 0 ? '#F72585' : '#60A5FA')
              : (idx % 2 === 0 ? '#38E8FF' : '#B388FF');
            return (
              <svg
                key={idx}
                className="absolute float-particle"
                style={{ top: p.top, left: p.left, animationDelay: p.delay, animationDuration: p.dur }}
                width={p.size}
                height={p.size}
                viewBox="0 0 24 24"
                fill="none"
              >
                {idx % 3 === 0 ? (
                  <path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z" fill={color} />
                ) : idx % 3 === 1 ? (
                  <rect x="6" y="6" width="12" height="12" rx="3" stroke={color} strokeWidth="2.2" />
                ) : (
                  <circle cx="12" cy="12" r="5" fill={color} />
                )}
              </svg>
            );
          })}
        </div>
        <header className="px-6 py-3.5 border-b border-white/10 bg-[#0d0d22]/80 backdrop-blur-md flex flex-wrap items-center justify-between gap-4 sticky top-0 z-10 text-white">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-futttura px-2 py-0.5 rounded bg-white/10 text-[#38E8FF]">{currentSec.era}</span>
              <h2 className="font-futttura text-base md:text-lg font-bold tracking-wide">{currentSec.num}. {currentSec.label.toUpperCase()}</h2>
            </div>
            <p className="text-[11px] text-slate-400">
              {now.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} • {now.toLocaleTimeString('es-MX')}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className={`text-xs px-3 py-1 rounded-full border flex items-center gap-1.5 ${badgeClass(latest?.motorStatus || 'WAITING')}`}>
              <Radio className="w-3.5 h-3.5" /> {latest?.motorStatus || 'ESPERANDO'}
            </span>
            <button onClick={() => setActiveTab('anomalies')} className="relative p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10">
              <Bell className="w-4 h-4 text-[#B388FF]" />
              {activeAlerts.length > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#F72585] text-[10px] flex items-center justify-center font-bold">
                  {activeAlerts.length}
                </span>
              )}
            </button>
                        <button
              type="button"
              onClick={() => setActiveTab('profile')}
              title="Ver ficha académica de Dulce Aurora"
              className={`w-9 h-9 rounded-full bg-gradient-to-br from-[#F72585] to-[#7B2FF7] flex items-center justify-center border transition-transform shadow-md hover:scale-105 ${activeTab === 'profile' ? 'border-[#38E8FF] ring-2 ring-[#38E8FF]/50' : 'border-white/25'}`}
            >
              <User className="w-4 h-4 text-white" />
            </button>
          </div>
        </header>

        <main className="p-6 space-y-6 flex-1">
          {/* 01. INICIO — VIOLETTA ERA */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6 text-[#3B0764]">
              <div className="rounded-3xl p-6 md:p-8 bg-gradient-to-r from-[#E9D5FF] via-[#FCE7F3] to-[#FFFFFF] border-2 border-[#D8B4FE] shadow-lg shadow-purple-200/60 relative overflow-hidden">
                <svg className="absolute right-4 top-2 w-56 h-36 opacity-50 pointer-events-none" viewBox="0 0 220 140">
                  <path d="M10 110 C 60 20, 140 130, 210 30" fill="none" stroke="#A855F7" strokeWidth="2.5" strokeLinecap="round" />
                  <path d="M30 125 C 90 60, 150 90, 200 75" fill="none" stroke="#EC4899" strokeWidth="2" strokeDasharray="4 4" />
                  <path d="M165 45 C 165 35, 180 35, 180 45 C 180 56, 165 65, 165 65 C 165 65, 150 56, 150 45 C 150 35, 165 35, 165 45 Z" fill="none" stroke="#06B6D4" strokeWidth="2.5" />
                  <polygon points="120,18 123,26 131,26 125,31 127,39 120,34 113,39 115,31 109,26 117,26" fill="#DB2777" />
                  <polygon points="195,90 197,95 202,95 198,98 200,103 195,100 190,103 192,98 188,95 193,95" fill="#9333EA" />
                </svg>

                <div className="relative flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#9333EA] font-bold mb-1">
                      <Sparkles className="w-4 h-4 text-[#DB2777]" /> VIOLETTA ERA • INICIO
                    </div>
                    <h3 className="text-2xl md:text-3xl font-extrabold text-[#4C1D95]">Bienvenida a Motor Monitor</h3>
                    <p className="text-sm text-[#6B21A8] mt-1">Tu estación inteligente de monitoreo — <span className="italic font-semibold text-[#DB2777]">Cada dato cuenta. Cada señal importa.</span></p>
                  </div>
                  <div className="p-4 rounded-2xl bg-white/85 border border-[#D8B4FE] shadow-sm min-w-[240px]">
                    <p className="text-[11px] font-semibold text-[#9333EA]">Estado General del Motor</p>
                    <p className="font-futttura text-lg font-bold text-[#4C1D95] mt-0.5">
                      {systemState.esp32Status === 'ONLINE' ? 'EN LÍNEA' : systemState.esp32Status === 'ERROR' ? 'ERROR' : 'ESPERANDO CONEXIÓN'}
                    </p>
                    <p className="text-[11px] text-[#6B21A8] mt-1">Dispositivo: esp32-motor-01</p>
                    <p className="text-[11px] text-[#7E22CE]/75">Última act.: {latest ? new Date(latest.timestamp).toLocaleTimeString('es-MX') : '--'}</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-2xl p-5 bg-white/90 border border-[#E9D5FF] shadow-md shadow-purple-100">
                  <p className="text-xs font-semibold text-[#7E22CE] flex items-center justify-between">Temperatura Actual <Thermometer className="w-4 h-4 text-[#DB2777]" /></p>
                  <p className="font-futttura text-3xl font-bold text-[#4C1D95] mt-2">{tempVal !== null ? `${tempVal.toFixed(2)} °C` : '-- °C'}</p>
                  <p className="text-xs text-[#6B21A8] mt-1">{latest?.isSimulated ? 'Dato Simulado' : 'Sensor DS18B20 Real'}</p>
                </div>
                <div className="rounded-2xl p-5 bg-white/90 border border-[#E9D5FF] shadow-md shadow-purple-100">
                  <p className="text-xs font-semibold text-[#7E22CE] flex items-center justify-between">Corriente Eléctrica <Zap className="w-4 h-4 text-[#0891B2]" /></p>
                  <p className="font-futttura text-3xl font-bold text-[#4C1D95] mt-2">{currVal !== null ? `${currVal.toFixed(2)} A` : 'N/D'}</p>
                  <p className="text-xs text-[#6B21A8] mt-1">{currVal !== null ? 'Lectura activa' : 'Sin sensor físico ACS712'}</p>
                </div>
                <div className="rounded-2xl p-5 bg-white/90 border border-[#E9D5FF] shadow-md shadow-purple-100">
                  <p className="text-xs font-semibold text-[#7E22CE] flex items-center justify-between">Estado del Motor <Cpu className="w-4 h-4 text-[#9333EA]" /></p>
                  <p className="font-futttura text-2xl font-bold text-[#DB2777] mt-2">{latest?.motorStatus || 'ESPERANDO'}</p>
                  <p className="text-xs text-[#6B21A8] mt-1">Vibración SW-420: {latest?.vibration ?? 0}% • Z-Score: {latest?.zScoreTemp ?? 0}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 rounded-2xl p-5 bg-white/90 border border-[#E9D5FF] shadow-md shadow-purple-100">
                  <h4 className="text-sm font-bold text-[#581C87] mb-3">Actividad Reciente</h4>
                  <div className="space-y-2 text-xs">
                    {measurements.slice(0, 5).map((m) => (
                      <div key={m._id} className="p-2.5 rounded-xl bg-[#FAF5FF] border border-[#F3E8FF] flex items-center justify-between">
                        <span className="font-medium text-[#4C1D95]">{m.isSimulated ? 'Simulación' : 'Lectura ESP32'}: {m.temperature > -55 ? `${m.temperature.toFixed(2)} °C` : 'Sensor desconectado'} ({m.motorStatus})</span>
                        <span className="text-[#9333EA]">{new Date(m.timestamp).toLocaleTimeString('es-MX')}</span>
                      </div>
                    ))}
                    {measurements.length === 0 && <p className="text-[#7E22CE]">Esperando primeras lecturas...</p>}
                  </div>
                </div>
                <div className="rounded-2xl p-5 bg-white/90 border border-[#E9D5FF] shadow-md shadow-purple-100 space-y-2.5">
                  <h4 className="text-sm font-bold text-[#581C87] mb-2">Accesos Rápidos</h4>
                  <button onClick={() => setActiveTab('monitoring')} className="w-full p-3 rounded-xl bg-gradient-to-r from-[#C084FC] to-[#F472B6] text-white flex items-center justify-between text-xs font-bold shadow-sm hover:brightness-105">
                    Ir a Monitoreo <ArrowRight className="w-4 h-4" />
                  </button>
                  <button onClick={() => setActiveTab('anomalies')} className="w-full p-3 rounded-xl bg-[#FAF5FF] border border-[#E9D5FF] text-[#581C87] flex items-center justify-between text-xs font-semibold hover:bg-[#F3E8FF]">
                    Consultar Anomalías ({activeAlerts.length}) <ArrowRight className="w-4 h-4" />
                  </button>
                  <button onClick={() => setActiveTab('history')} className="w-full p-3 rounded-xl bg-[#FAF5FF] border border-[#E9D5FF] text-[#581C87] flex items-center justify-between text-xs font-semibold hover:bg-[#F3E8FF]">
                    Revisar Historial <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 02. MONITOREO — TINI TINI TINI ERA */}
          {activeTab === 'monitoring' && (
            <div className="space-y-6">
              <div>
                <h3 className="font-futttura text-2xl font-black text-[#F72585]">MONITOREO EN TIEMPO REAL</h3>
                <p className="text-xs text-rose-200">TINI TINI TINI Era • Observa el comportamiento de tu motor.</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
          <div
            className={`px-4 py-2 rounded-xl text-xs font-futttura font-bold flex items-center gap-2 transition-all ${(currVal || 0) >= 0.03 ? 'bg-gradient-to-r from-[#F72585] to-[#7B2FF7] text-white shadow-lg shadow-pink-500/30' : 'bg-[#2a0e24] border border-[#F72585]/40 text-rose-200'}`}
          >
            <Zap className="w-4 h-4" />
            {(currVal || 0) >= 0.03 ? `BOMBA ACTIVA (${currVal.toFixed(2)} A)` : 'BOMBA EN REPOSO (0.00 A)'}
          </div>
          <span className="text-[11px] text-rose-200/80">Detección automática por sensor INA219</span>
        </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-2xl p-5 bg-[#2a0e24]/80 border border-[#F72585]/50">
                  <div className="flex justify-between text-xs text-rose-200"><span>TEMPERATURA</span><Thermometer className="w-4 h-4 text-[#F72585]" /></div>
                  <p className="font-futttura text-3xl font-bold text-white mt-2">{tempVal !== null ? `${tempVal.toFixed(2)} °C` : '-- °C'}</p>
                  <div className="w-full h-2 rounded-full bg-black/40 mt-3 overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-[#F72585] via-[#7B2FF7] to-[#2563EB]" style={{ width: `${Math.min(100, ((tempVal || 0) / config.tempCritical) * 100)}%` }} />
                  </div>
                  <p className="text-[11px] text-rose-200/80 mt-2">Máxima permitida: {config.tempCritical} °C • Estado: {latest?.temperatureStatus || '--'}</p>
                </div>
                <div className="rounded-2xl p-5 bg-[#2a0e24]/80 border border-[#D811A8]/50">
                  <div className="flex justify-between text-xs text-rose-200"><span>CORRIENTE ELÉCTRICA</span><Zap className="w-4 h-4 text-[#F72585]" /></div>
                  <p className="font-futttura text-3xl font-bold text-white mt-2">{currVal !== null ? `${currVal.toFixed(2)} A` : '-- A'}</p>
                  <div className="w-full h-2 rounded-full bg-black/40 mt-3 overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-[#D811A8] to-[#F72585]" style={{ width: `${Math.min(100, ((currVal || 0) / config.currCritical) * 100)}%` }} />
                  </div>
                  <p className="text-[11px] text-rose-200/80 mt-2">Límite crítico: {config.currCritical} A • {currVal !== null ? latest?.currentStatus : 'Sin sensor físico'}</p>
                </div>
                <div className="rounded-2xl p-5 bg-[#2a0e24]/80 border border-rose-500/40">
                  <div className="flex justify-between text-xs text-rose-200"><span>ESTADO DEL MOTOR</span><Activity className="w-4 h-4 text-rose-400" /></div>
                  <p className="font-futttura text-2xl font-bold text-rose-300 mt-2">{systemState.esp32Status === 'ONLINE' ? (latest?.motorStatus || 'ENCENDIDO') : 'ESPERANDO CONEXIÓN'}</p>
                  <p className="text-xs text-rose-100/80 mt-2">DS18B20: {tempVal !== null ? 'ACTIVO' : 'OFF'} • SW-420: {latest?.vibration ?? 0}% • ACS712: N/D</p>
                  <p className="text-[11px] text-slate-400 mt-1">MQTT: {systemState.mqttConnected ? 'Conectado' : 'Desconectado'}</p>
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl p-5 bg-[#1e0b1c]/80 border border-[#F72585]/40">
                  <h4 className="text-xs font-futttura text-[#F72585] mb-3">TEMPERATURA EN TIEMPO REAL (°C)</h4>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff15" />
                        <XAxis dataKey="hora" stroke="#fda4af" fontSize={10} />
                        <YAxis stroke="#fda4af" fontSize={10} />
                        <Tooltip contentStyle={{ backgroundColor: '#1e0b1c', borderColor: '#F72585' }} />
                        <ReferenceLine y={config.tempWarning} stroke="#fbbf24" strokeDasharray="3 3" />
                        <Area type="monotone" dataKey="temp" name="Temp (°C)" stroke="#F72585" fill="#F7258533" strokeWidth={2.5} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="rounded-2xl p-5 bg-[#1e0b1c]/80 border border-[#D811A8]/40">
                  <h4 className="text-xs font-futttura text-[#F9A8D4] mb-3">CORRIENTE ELÉCTRICA (A)</h4>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff15" />
                        <XAxis dataKey="hora" stroke="#f9a8d4" fontSize={10} />
                        <YAxis stroke="#f9a8d4" fontSize={10} />
                        <Tooltip contentStyle={{ backgroundColor: '#1e0b1c', borderColor: '#D811A8' }} />
                        <Line type="monotone" dataKey="curr" name="Corriente (A)" stroke="#38E8FF" strokeWidth={2.5} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 03. ANOMALÍAS — UN MECHÓN DE PELO ERA */}
          {activeTab === 'anomalies' && (
            <div className="space-y-6">
              <div>
                <h3 className="font-futttura text-2xl font-black text-white tracking-wider">ANOMALY DETECTION CENTER</h3>
                <p className="text-xs text-slate-400">Un Mechón de Pelo Era • Identificación y seguimiento de comportamientos anormales — Calma: toda falla detectada a tiempo tiene control.</p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="rounded-2xl p-4 bg-slate-800/75 border border-slate-400/50"><p className="text-xs text-red-400">Alertas Críticas</p><p className="font-futttura text-2xl font-bold text-white mt-1">{critAlerts.length}</p></div>
                <div className="rounded-2xl p-4 bg-slate-800/75 border border-amber-500/50"><p className="text-xs text-amber-300">Advertencias</p><p className="font-futttura text-2xl font-bold text-white mt-1">{warnAlerts.length}</p></div>
                <div className="rounded-2xl p-4 bg-slate-800/75 border border-zinc-600"><p className="text-xs text-zinc-300">Eventos Informativos</p><p className="font-futttura text-2xl font-bold text-white mt-1">{infoAlerts.length}</p></div>
                <div className="rounded-2xl p-4 bg-slate-800/75 border border-[#F72585]/50"><p className="text-xs text-[#F72585]">Total Registradas</p><p className="font-futttura text-2xl font-bold text-white mt-1">{alerts.length}</p></div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 rounded-2xl p-5 bg-slate-900/85 border border-zinc-800 overflow-x-auto">
                  <h4 className="text-xs font-futttura text-zinc-300 mb-3">HISTORIAL DE INCIDENTES (SELECCIONA UNA ALERTA)</h4>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-zinc-800 text-zinc-400">
                      <tr><th className="py-2 pr-2">Fecha/Hora</th><th className="py-2 pr-2">Tipo</th><th className="py-2 pr-2">Valor</th><th className="py-2 pr-2">Severidad</th><th className="py-2">Estado</th></tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900">
                      {alerts.map((a) => (
                        <tr key={a._id} onClick={() => setSelectedAlert(a)} className={`cursor-pointer hover:bg-zinc-900 ${selectedAlert?._id === a._id ? 'bg-slate-700/50' : ''}`}>
                          <td className="py-2 pr-2 text-zinc-400">{new Date(a.timestamp).toLocaleString('es-MX')}</td>
                          <td className="py-2 pr-2 font-semibold text-white">{a.type}</td>
                          <td className="py-2 pr-2 text-zinc-200">{a.value}</td>
                          <td className="py-2 pr-2"><span className={`px-2 py-0.5 rounded-full border text-[10px] ${badgeClass(a.severity)}`}>{a.severity}</span></td>
                          <td className="py-2">{a.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="rounded-2xl p-5 bg-slate-800/85 border border-slate-500/50 space-y-3">
                  <h4 className="text-xs font-futttura text-red-400 flex items-center gap-2"><ShieldAlert className="w-4 h-4" /> DETALLE DE ANOMALÍA</h4>
                  {selectedAlert ? (
                    <div className="space-y-2.5 text-xs">
                      <p><span className="text-zinc-400">Tipo:</span> <strong className="text-white">{selectedAlert.type}</strong></p>
                      <p><span className="text-zinc-400">Valor registrado:</span> <strong className="text-[#F72585]">{selectedAlert.value}</strong></p>
                      <p><span className="text-zinc-400">Método detector:</span> {selectedAlert.method}</p>
                      <p><span className="text-zinc-400">Condición:</span> {selectedAlert.message}</p>
                      <p className="p-2.5 rounded-lg bg-black/40 border border-zinc-800 text-zinc-300">Recomendación: Verificar alimentación, ventilación del motor y conexiones del sensor según los límites configurados.</p>
                      {selectedAlert.status === 'ACTIVA' && (
                        <button onClick={() => resolveAlert(selectedAlert._id).then(refreshAll)} className="w-full py-2 rounded-xl bg-slate-600 hover:bg-slate-500 text-white font-semibold">Marcar como Resuelta</button>
                      )}
                    </div>
                  ) : <p className="text-xs text-zinc-400">Selecciona un incidente de la tabla para ver su detalle.</p>}
                </div>
              </div>
            </div>
          )}

          {/* 04. HISTORIAL — FUTTTURA RENACIMIENTO */}
          {activeTab === 'history' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-futttura text-2xl font-black title-chrome">DATA ARCHIVE</h3>
                  <p className="text-xs text-[#B388FF]">Futttura Renacimiento • Historial de mediciones y comportamiento del motor.</p>
                </div>
                <div className="flex gap-2">
                  <button onClick={refreshAll} className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" /> Actualizar</button>
                  <button onClick={exportCSV} className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#38E8FF] to-[#7B2FF7] text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-lg"><Download className="w-3.5 h-3.5" /> Exportar CSV</button>
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="panel-glow rounded-2xl p-4"><p className="text-xs text-[#B388FF]">Total Mediciones</p><p className="font-futttura text-2xl font-bold mt-1">{histStats.total}</p></div>
                <div className="panel-glow rounded-2xl p-4"><p className="text-xs text-[#B388FF]">Temp. Promedio</p><p className="font-futttura text-2xl font-bold text-[#38E8FF] mt-1">{histStats.avgT} °C</p></div>
                <div className="panel-glow rounded-2xl p-4"><p className="text-xs text-[#B388FF]">Corriente Promedio</p><p className="font-futttura text-2xl font-bold text-[#F72585] mt-1">{histStats.avgC} A</p></div>
                <div className="panel-glow rounded-2xl p-4"><p className="text-xs text-[#B388FF]">Eventos Registrados</p><p className="font-futttura text-2xl font-bold mt-1">{alerts.length}</p></div>
              </div>
              <div className="panel-glow rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <input type="date" value={filterFrom} onChange={(e) => setFilterFrom(e.target.value)} className="p-2 rounded-lg bg-[#11112B] border border-[#38E8FF]/30" />
                <input type="date" value={filterTo} onChange={(e) => setFilterTo(e.target.value)} className="p-2 rounded-lg bg-[#11112B] border border-[#38E8FF]/30" />
                <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className="p-2 rounded-lg bg-[#11112B] border border-[#38E8FF]/30">
                  <option value="ALL">Todos los orígenes</option>
                  <option value="REAL">Solo Hardware Real</option>
                  <option value="SIM">Solo Simulados</option>
                </select>
                <select value={filterState} onChange={(e) => setFilterState(e.target.value)} className="p-2 rounded-lg bg-[#11112B] border border-[#38E8FF]/30">
                  <option value="ALL">Todos los estados</option>
                  <option value="NORMAL">NORMAL</option>
                  <option value="ADVERTENCIA">ADVERTENCIA</option>
                  <option value="CRITICO">CRITICO</option>
                </select>
              </div>
              <div className="panel-glow rounded-2xl p-5 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#38E8FF]/30 text-[#38E8FF]">
                    <tr><th className="py-2 pr-3">ID</th><th className="py-2 pr-3">Fecha</th><th className="py-2 pr-3">Hora</th><th className="py-2 pr-3">Temperatura</th><th className="py-2 pr-3">Corriente</th><th className="py-2 pr-3">Estado</th><th className="py-2">Tipo de Registro</th></tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {filteredHistory.slice(0, 60).map((m) => (
                      <tr key={m._id} className="hover:bg-white/5">
                        <td className="py-2 pr-3 font-mono text-[10px] text-slate-400">{m._id.slice(-6)}</td>
                        <td className="py-2 pr-3">{new Date(m.timestamp).toLocaleDateString('es-MX')}</td>
                        <td className="py-2 pr-3">{new Date(m.timestamp).toLocaleTimeString('es-MX', { hour12: false })}</td>
                        <td className="py-2 pr-3 font-semibold">{m.temperature > -55 ? `${m.temperature.toFixed(2)} °C` : 'ERROR'}</td>
                        <td className="py-2 pr-3">{m.currentAvailable && m.current !== null ? `${m.current.toFixed(2)} A` : 'N/D'}</td>
                        <td className="py-2 pr-3"><span className={`px-2 py-0.5 rounded-full border text-[10px] ${badgeClass(m.motorStatus)}`}>{m.motorStatus}</span></td>
                        <td className="py-2">{m.isSimulated ? 'SIMULACIÓN' : 'HARDWARE REAL'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 05. EXPERIMENTOS — FUTTTURA RENACIMIENTO */}
          {activeTab === 'experiments' && (
            <div className="space-y-6">
              <div>
                <h3 className="font-futttura text-2xl font-black text-[#38E8FF]">EXPERIMENT LAB</h3>
                <p className="text-xs text-sky-200">Futttura Renacimiento • Prueba escenarios y analiza el comportamiento del sistema (SIMULACIÓN).</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {[
                  { id: 'NORMAL', title: 'Funcionamiento Normal', desc: '26.5 °C • 0.18 A' },
                  { id: 'TEMP_ELEVADA', title: 'Incremento Temp.', desc: '34.8 °C • 0.21 A' },
                  { id: 'CORRIENTE_ELEVADA', title: 'Aumento Corriente', desc: '29.0 °C • 0.38 A' },
                  { id: 'CRITICO', title: 'Simulación Anomalía', desc: '43.5 °C • 0.62 A' },
                  { id: 'ERROR_SENSOR', title: 'Pérdida Conexión', desc: '-127 °C • Desconexión' }
                ].map((sc) => (
                  <button
                    key={sc.id}
                    onClick={() => setSelectedScenario(sc.id)}
                    className={`p-4 rounded-2xl text-left border transition-all ${
                      selectedScenario === sc.id ? 'bg-gradient-to-br from-[#38E8FF]/30 to-[#7B2FF7]/35 border-[#38E8FF] shadow-lg' : 'bg-[#0c1a33]/80 border-white/15 hover:border-[#38E8FF]/50'
                    }`}
                  >
                    <p className="text-xs font-bold text-white">{sc.title}</p>
                    <p className="text-[11px] text-sky-200 mt-1">{sc.desc}</p>
                    <span className="inline-block mt-2 text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">SIMULACIÓN</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-3">
                <button onClick={handleStartExperiment} disabled={expRunning} className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#38E8FF] to-[#7B2FF7] text-slate-950 font-bold text-xs flex items-center gap-2 shadow-lg">
                  <Play className="w-4 h-4" /> {expRunning ? 'Ejecutando...' : 'Iniciar Prueba'}
                </button>
                <button onClick={() => setExpRunning(false)} className="px-4 py-2.5 rounded-xl bg-white/10 text-xs flex items-center gap-2"><Square className="w-4 h-4" /> Detener</button>
                <button onClick={() => { setExpHistory([]); setExpSeries([]); }} className="px-4 py-2.5 rounded-xl bg-white/10 text-xs flex items-center gap-2"><RotateCcw className="w-4 h-4" /> Reiniciar</button>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="panel-glow rounded-2xl p-5">
                  <h4 className="text-xs font-futttura text-[#38E8FF] mb-3">GRÁFICA DE COMPORTAMIENTO (SIMULACIÓN)</h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={expSeries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff15" />
                        <XAxis dataKey="paso" stroke="#bae6fd" fontSize={10} />
                        <YAxis stroke="#bae6fd" fontSize={10} />
                        <Tooltip contentStyle={{ backgroundColor: '#0a1c3a', borderColor: '#38E8FF' }} />
                        <Line type="monotone" dataKey="temp" name="Temp (°C)" stroke="#38E8FF" strokeWidth={2.5} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="panel-glow rounded-2xl p-5 overflow-x-auto">
                  <h4 className="text-xs font-futttura text-[#38E8FF] mb-3">HISTORIAL DE EXPERIMENTOS</h4>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/15 text-sky-200"><tr><th className="py-1.5">Prueba</th><th>Fecha</th><th>Duración</th><th>Resultado</th></tr></thead>
                    <tbody className="divide-y divide-white/10">
                      {expHistory.map((e) => (
                        <tr key={e.id}><td className="py-2 font-semibold">{e.name}</td><td className="py-2 text-slate-300">{e.date}</td><td className="py-2">{e.duration}</td><td className="py-2"><span className={`px-2 py-0.5 rounded-full border text-[10px] ${badgeClass(e.result)}`}>{e.result}</span></td></tr>
                      ))}
                      {expHistory.length === 0 && <tr><td colSpan="4" className="py-6 text-center text-slate-400">Ejecuta una prueba para ver resultados aquí.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 06. CONFIGURACIÓN — CUPIDO ERA */}
          {activeTab === 'settings' && (
            <form onSubmit={handleSaveConfig} className="space-y-6">
              <div>
                <h3 className="font-futttura text-2xl font-black text-[#F72585]">SYSTEM CONFIGURATION</h3>
                <p className="text-xs text-pink-200">Cupido Era • Personaliza los parámetros de funcionamiento de Motor Monitor.</p>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                <div className="panel-glow-pink rounded-2xl p-5 space-y-3">
                  <h4 className="font-futttura text-[#38E8FF]">TEMPERATURA</h4>
                  <label className="block"><span className="text-slate-300">Límite Advertencia (°C)</span><input type="number" step="0.5" value={config.tempWarning} onChange={(e) => setConfig({ ...config, tempWarning: Number(e.target.value) })} className="w-full mt-1 p-2 rounded-lg bg-[#11112B] border border-[#38E8FF]/40" /></label>
                  <label className="block"><span className="text-slate-300">Límite Crítico (°C)</span><input type="number" step="0.5" value={config.tempCritical} onChange={(e) => setConfig({ ...config, tempCritical: Number(e.target.value) })} className="w-full mt-1 p-2 rounded-lg bg-[#11112B] border border-[#F72585]/40" /></label>
                </div>
                <div className="panel-glow-pink rounded-2xl p-5 space-y-3">
                  <h4 className="font-futttura text-[#F72585]">CORRIENTE</h4>
                  <label className="block"><span className="text-slate-300">Límite Advertencia (A)</span><input type="number" step="0.05" value={config.currWarning} onChange={(e) => setConfig({ ...config, currWarning: Number(e.target.value) })} className="w-full mt-1 p-2 rounded-lg bg-[#11112B] border border-[#38E8FF]/40" /></label>
                  <label className="block"><span className="text-slate-300">Límite Crítico (A)</span><input type="number" step="0.05" value={config.currCritical} onChange={(e) => setConfig({ ...config, currCritical: Number(e.target.value) })} className="w-full mt-1 p-2 rounded-lg bg-[#11112B] border border-[#F72585]/40" /></label>
                </div>
                <div className="panel-glow-pink rounded-2xl p-5 space-y-3">
                  <h4 className="font-futttura text-[#B388FF]">MONITOREO Y Z-SCORE</h4>
                  <label className="block"><span className="text-slate-300">Límite Z-Score</span><input type="number" step="0.1" value={config.zScoreLimit} onChange={(e) => setConfig({ ...config, zScoreLimit: Number(e.target.value) })} className="w-full mt-1 p-2 rounded-lg bg-[#11112B] border border-[#7B2FF7]/50" /></label>
                  <label className="block"><span className="text-slate-300">Frecuencia (ms)</span><input type="number" step="500" value={config.refreshIntervalMs} onChange={(e) => setConfig({ ...config, refreshIntervalMs: Number(e.target.value) })} className="w-full mt-1 p-2 rounded-lg bg-[#11112B] border border-[#7B2FF7]/50" /></label>
                </div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="panel-glow rounded-xl p-4"><p className="text-[#B388FF]">ESP32</p><p className="font-bold mt-1">{systemState.esp32Status}</p></div>
                <div className="panel-glow rounded-xl p-4"><p className="text-[#B388FF]">MQTT Mosquitto</p><p className="font-bold mt-1">{systemState.mqttConnected ? 'ONLINE (1883)' : 'OFFLINE'}</p></div>
                <div className="panel-glow rounded-xl p-4"><p className="text-[#B388FF]">Base de Datos</p><p className="font-bold mt-1">{systemState.dbConnected ? 'MongoDB Local OK' : 'OFFLINE'}</p></div>
                <div className="panel-glow rounded-xl p-4"><p className="text-[#B388FF]">Sensores</p><p className="font-bold mt-1">DS18B20: OK • ACS712: N/D</p></div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" disabled={savingCfg} className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#F72585] to-[#2563EB] font-bold text-xs shadow-lg">
                  {savingCfg ? 'Guardando...' : 'Guardar Configuración'}
                </button>
                <button type="button" onClick={handleRestoreDefaults} className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs">
                  Restaurar Valores Predeterminados
                </button>
                {cfgSavedMsg && <span className="text-xs text-[#38E8FF] flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> {cfgSavedMsg}</span>}
              </div>
            </form>
          )}
          {/* 07. FICHA ACADEMICA / PERFIL */}
          {activeTab === 'profile' && (
            <div className="max-w-4xl mx-auto space-y-6">
              <div className="panel-glow-pink rounded-3xl p-8 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/15 pb-5">
                  <div>
                    <p className="text-xs tracking-[0.2em] text-[#38E8FF] uppercase font-semibold">Tecnológico Nacional de México</p>
                    <h3 className="text-2xl md:text-3xl font-extrabold title-chrome mt-1">Instituto Tecnológico de Gustavo A. Madero</h3>
                  </div>
                  <span className="px-4 py-1.5 rounded-full bg-[#F72585]/20 border border-[#F72585] text-xs font-bold text-[#F72585]">
                    ENTREGA: 04/12/2026
                  </span>
                </div>

                <div className="p-5 rounded-2xl bg-[#11112B]/80 border border-[#7B2FF7]/40">
                  <p className="text-xs text-[#B388FF] uppercase tracking-wider">Título del Trabajo</p>
                  <p className="text-lg md:text-xl font-bold text-white mt-1">
                    Sistema web para monitoreo y detección de anomalías en un motor
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                  <div className="panel-glow rounded-2xl p-4">
                    <p className="text-xs text-[#38E8FF]">Nombre de la Alumna</p>
                    <p className="font-bold text-white mt-1">Sánchez Peralta Dulce Aurora</p>
                  </div>
                  <div className="panel-glow rounded-2xl p-4">
                    <p className="text-xs text-[#38E8FF]">Profesor</p>
                    <p className="font-bold text-white mt-1">Jorge Iván Rivalcoba Rivas</p>
                  </div>
                  <div className="panel-glow rounded-2xl p-4">
                    <p className="text-xs text-[#B388FF]">Carrera</p>
                    <p className="font-semibold text-white mt-1">Ingeniería en Tecnologías de la Información y Comunicaciones</p>
                  </div>
                  <div className="panel-glow rounded-2xl p-4">
                    <p className="text-xs text-[#B388FF]">Materia y Grupo</p>
                    <p className="font-semibold text-white mt-1">Desarrollo de Aplicaciones Web SSR • Grupo 09TA</p>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[#11112B]/70 border border-[#38E8FF]/30 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
                  <span>Arquitectura: ESP32 DevKit V1 + DS18B20 → MQTT Mosquitto → Express + Detector JS → MongoDB → React</span>
                  <button type="button" onClick={() => setActiveTab('dashboard')} className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#F72585] to-[#7B2FF7] text-white font-semibold">
                    Volver a Inicio
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}