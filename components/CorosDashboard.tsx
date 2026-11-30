'use client';

import React, { useState } from 'react';
import { 
  BiometricMetrics, 
  ActivitySession, 
  NonZeroHabit, 
  PopularEvent,
  SportType 
} from '@/types';
import { calculateReadinessVerdict, generateDailyPlans } from '@/lib/coach-engine';
import { 
  Activity, 
  Zap, 
  Flame, 
  Heart, 
  Moon, 
  BatteryCharging, 
  TrendingUp, 
  Award, 
  ArrowRight, 
  Clock, 
  CheckCircle2, 
  Bike, 
  Gauge, 
  Sparkles,
  Watch,
  Upload,
  Radio,
  RefreshCw,
  X,
  Utensils,
  Target,
} from 'lucide-react';
import { getSportVisual } from './ActivityFeed';
import { PerformanceChart } from './PerformanceChart';
import { FitnessFreshnessChart } from './FitnessFreshnessChart';
import { PowerDurationCurve } from './PowerDurationCurve';
import { PersonalRecords } from './PersonalRecords';
import { GearTracker } from './GearTracker';
import { RacePredictor } from './RacePredictor';
import { ClubLeaderboard } from './ClubLeaderboard';
import { UserSessionPayload } from '@/lib/auth';
import { Button } from '@/components/ui/button';

interface CorosDashboardProps {
  metrics: BiometricMetrics;
  activities: ActivitySession[];
  habit: NonZeroHabit;
  onNavigateTab: (tab: 'coach' | 'biometrics' | 'routes' | 'events' | 'activities') => void;
  onNavigateRoutes?: (mode: 'loop' | 'database' | 'heatmap', sport?: SportType, distanceKm?: number) => void;
  onOpenSync?: (tab?: 'garmin' | 'coros' | 'igpsport' | 'strava') => void;
  onRefreshData?: () => Promise<void>;
  onOpenNutrition?: () => void;
  activeTargetEvent?: PopularEvent | null;
  currentUser?: UserSessionPayload | null;
}

export function CorosDashboard({
  metrics,
  activities,
  habit,
  onNavigateTab,
  onNavigateRoutes,
  onOpenSync,
  onRefreshData,
  onOpenNutrition,
  activeTargetEvent,
  currentUser,
}: CorosDashboardProps) {
  const [isSyncingGarmin, setIsSyncingGarmin] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  const handleQuickGarminSync = async () => {
    setIsSyncingGarmin(true);
    setSyncFeedback(null);
    try {
      const res = await fetch('/api/garmin/sync', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setSyncFeedback(`¡Sincronizado! Se han importado ${data.activitiesCount} actividades reales de Garmin.`);
        if (onRefreshData) {
          await onRefreshData();
        }
        setTimeout(() => setSyncFeedback(null), 5000);
      } else {
        setSyncFeedback(`Aviso: ${data.error || 'No se pudieron descargar las actividades.'}`);
      }
    } catch {
      setSyncFeedback('Error de conexión al sincronizar con Garmin.');
    } finally {
      setIsSyncingGarmin(false);
    }
  };

  // Última actividad real registrada
  const latestActivity = activities.length > 0 ? activities[0] : null;
  const latestVisual = latestActivity ? getSportVisual(latestActivity.sport, latestActivity.title) : null;
  const LatestSportIcon = latestVisual?.icon || Activity;

  // Cálculos dinámicos estilo COROS EvoLab + Prescripción real del Coach
  const baseFitness = Math.round(metrics.chronicLoad / 8);
  const loadImpact = Math.round(metrics.acuteLoad / 8.5);
  const readiness = metrics.trainingReadiness || 78;
  const readinessVerdict = calculateReadinessVerdict(metrics);
  const recommendedPlan = generateDailyPlans(metrics, 45, 'all')[0];

  const getTrainingStatus = () => {
    if (metrics.acwr > 1.35) return { label: 'Sobrecarga / Exceso', color: 'text-destructive', bg: 'bg-destructive/10 border-destructive/25' };
    if (metrics.acwr < 0.8) return { label: 'Recuperación Activa', color: 'text-amber-700 dark:text-amber-300', bg: 'bg-amber-500/15 border-amber-500/25' };
    return { label: 'Optimizado / Productivo', color: 'text-primary', bg: 'bg-secondary border-primary/25' };
  };

  const status = getTrainingStatus();

  return (
    <div className="space-y-6">
      
      {/* ============================================================== */}
      {/* 1. HERO BANNER: MORNING READINESS OUTDOOR ESTILO ALLTRAILS */}
      {/* ============================================================== */}
      <div className="relative overflow-hidden rounded-3xl bg-card border border-border/60 text-foreground p-5 sm:p-8 shadow-sm">
        <div className="absolute -top-24 -right-24 w-80 h-80 bg-primary/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          
          {/* Logo + Título + Status */}
          <div className="flex items-start sm:items-center gap-4 sm:gap-5">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-secondary border border-primary/20 p-2.5 shrink-0 flex items-center justify-center">
              <img 
                src="/logo.png" 
                alt="Pulse Coach Logo" 
                className="w-full h-full object-contain" 
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase font-semibold tracking-wider px-2.5 py-0.5 rounded-full bg-secondary text-primary border border-primary/20">
                  EvoLab Hub
                </span>
                <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${status.bg} ${status.color}`}>
                  {status.label}
                </span>
                {activeTargetEvent && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('events')}
                    className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 flex items-center gap-1 hover:bg-amber-500/25 transition-colors"
                  >
                    <Target className="w-3 h-3" />
                    <span>Reto: {activeTargetEvent.name} ({activeTargetEvent.day} {activeTargetEvent.month})</span>
                  </button>
                )}
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Resumen de Hoy
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-xl">
                Análisis fisiológico de carga semanal, fatiga acumulada y predisposición diaria al esfuerzo.
              </p>
            </div>
          </div>

          {/* Dial de Disposición / Training Readiness Ring */}
          <div className="flex items-center gap-4 p-4 rounded-2xl bg-muted/50 border border-border/60 self-start lg:self-auto shrink-0">
            <div className="relative w-16 h-16 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36">
                <path
                  className="text-border"
                  strokeWidth="3.5"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <path
                  strokeDasharray={`${readiness}, 100`}
                  strokeLinecap="round"
                  strokeWidth="3.5"
                  stroke="url(#alltrailsReadinessGrad)"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <defs>
                  <linearGradient id="alltrailsReadinessGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#1F4E35" />
                    <stop offset="100%" stopColor="#52B788" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-base font-bold text-foreground tabular-nums leading-none">{readiness}%</span>
              </div>
            </div>
            <div>
              <span className="text-[11px] font-semibold text-muted-foreground block">Predisposición</span>
              <span className="text-sm font-bold text-primary block">
                {readiness >= 75 ? 'Excelente para entrenar' : readiness >= 50 ? 'Moderado · Zona 2' : 'Descanso recomendado'}
              </span>
              <span className="text-xs text-muted-foreground">HRV {metrics.hrvValueMs}ms · Sueño {metrics.sleepHours}h</span>
            </div>
          </div>

        </div>

        {/* Barra Rápida de Sincronización */}
        <div className="relative z-10 mt-6 pt-4 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground font-semibold">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span>Dispositivos &amp; Nutrición:</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={handleQuickGarminSync}
              disabled={isSyncingGarmin}
              size="pill"
              className="text-xs"
            >
              {isSyncingGarmin ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Radio className="w-4 h-4" />
              )}
              <span>{isSyncingGarmin ? 'Sincronizando...' : 'Sincronizar Garmin'}</span>
            </Button>

            <Button
              variant="secondary"
              size="pill"
              onClick={() => onOpenSync && onOpenSync('coros')}
              className="text-xs"
            >
              <Watch className="w-4 h-4" />
              <span>COROS / iGPSPORT</span>
            </Button>

            {onOpenNutrition && (
              <Button
                variant="outline"
                size="pill"
                onClick={onOpenNutrition}
                className="text-xs"
              >
                <Utensils className="w-4 h-4 text-amber-600" />
                <span>Nutrición</span>
              </Button>
            )}

            <Button
              variant="outline"
              size="pill"
              onClick={() => onOpenSync && onOpenSync('coros')}
              className="text-xs"
            >
              <Upload className="w-4 h-4" />
              <span>Importar GPX</span>
            </Button>
          </div>
        </div>

        {/* Feedback visual de sincronización Garmin */}
        {syncFeedback && (
          <div className="relative z-10 mt-3 p-3 rounded-xl bg-secondary border border-primary/25 text-xs text-foreground flex items-center justify-between shadow-2xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
              <span className="font-medium">{syncFeedback}</span>
            </div>
            <button 
              onClick={() => setSyncFeedback(null)} 
              className="text-muted-foreground hover:text-foreground p-1 rounded-md transition-colors"
              aria-label="Cerrar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

      </div>

      {/* ============================================================== */}
      {/* 2. LOS 4 PILARES EVOLAB (ESTADO FÍSICO COROS) */}
      {/* ============================================================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        
        {/* Pilar 1: Forma Base */}
        <div className="bg-white dark:bg-[#0F172A] rounded-xl border border-slate-200/90 dark:border-slate-800 p-3.5 sm:p-5 shadow-[0_1px_3px_0_rgba(15,23,42,0.03)] space-y-1.5 sm:space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
            <span className="uppercase tracking-wider text-[10px] sm:text-xs">Forma Base (CTL)</span>
            <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2">
            <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tabular-nums">{baseFitness}</span>
            <span className="text-[10px] sm:text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">+2.4 mes</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">Capacidad aeróbica consolidada.</p>
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div className="bg-gradient-to-r from-cyan-500 to-emerald-500 h-full rounded-full" style={{ width: `${Math.min(100, baseFitness * 1.4)}%` }} />
          </div>
        </div>

        {/* Pilar 2: Fatiga / Impacto */}
        <div className="bg-white dark:bg-[#0F172A] rounded-xl border border-slate-200/90 dark:border-slate-800 p-3.5 sm:p-5 shadow-[0_1px_3px_0_rgba(15,23,42,0.03)] space-y-1.5 sm:space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
            <span className="uppercase tracking-wider text-[10px] sm:text-xs">Fatiga (ATL)</span>
            <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500 dark:text-amber-400" />
          </div>
          <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2">
            <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tabular-nums">{loadImpact}</span>
            <span className="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">Moderada</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">Estrés últimos 7 días.</p>
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div className="bg-amber-500 h-full rounded-full" style={{ width: `${Math.min(100, loadImpact * 1.5)}%` }} />
          </div>
        </div>

        {/* Pilar 3: Carga Semanal (Training Load) */}
        <div className="bg-white dark:bg-[#0F172A] rounded-xl border border-slate-200/90 dark:border-slate-800 p-3.5 sm:p-5 shadow-[0_1px_3px_0_rgba(15,23,42,0.03)] space-y-1.5 sm:space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
            <span className="uppercase tracking-wider text-[10px] sm:text-xs">Carga 7D (TL)</span>
            <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2">
            <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tabular-nums">{metrics.acuteLoad}</span>
            <span className="text-[10px] sm:text-xs text-slate-400">/ 650 ópt</span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">Estímulo fisiológico total.</p>
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div className="bg-indigo-600 dark:bg-indigo-500 h-full rounded-full" style={{ width: `${Math.min(100, (metrics.acuteLoad / 650) * 100)}%` }} />
          </div>
        </div>

        {/* Pilar 4: Ratio ACWR */}
        <div className="bg-white dark:bg-[#0F172A] rounded-xl border border-slate-200/90 dark:border-slate-800 p-3.5 sm:p-5 shadow-[0_1px_3px_0_rgba(15,23,42,0.03)] space-y-1.5 sm:space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
            <span className="uppercase tracking-wider text-[10px] sm:text-xs">Ratio ACWR</span>
            <Gauge className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="flex flex-wrap items-baseline gap-1.5 sm:gap-2">
            <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tabular-nums">{metrics.acwr}</span>
            <span className="text-[10px] sm:text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
              {metrics.acwrStatus === 'optimo' ? 'Óptimo' : metrics.acwrStatus}
            </span>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">Riesgo lesional muy bajo.</p>
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div className="bg-emerald-500 h-full rounded-full" style={{ width: '82%' }} />
          </div>
        </div>

      </div>

      {/* ============================================================== */}
      {/* 2.5. GRÁFICA EVOLUTIVA EVOLAB (PERFORMANCE MANAGEMENT CHART - PMC) */}
      {/* ============================================================== */}
      <PerformanceChart activities={activities as any} currentVo2Max={metrics.vo2Max} />

      {/* ============================================================== */}
      {/* 2.6. ESTADO DE FORMA Y FRESCURA A 3 MESES (STRAVA FITNESS & FRESHNESS) */}
      {/* ============================================================== */}
      <FitnessFreshnessChart activities={activities as any} />

      {/* ============================================================== */}
      {/* 3. DOS COLUMNAS: ÚLTIMA ACTIVIDAD + BIOMETRÍA DE SALUD */}
      {/* ============================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        
        {/* Columna Izquierda (2 cols): Última Actividad Real + Sugerencia del Coach */}
        <div className="lg:col-span-2 space-y-4 sm:space-y-6">
          
          {/* Tarjeta de Última Sesión Real */}
          <div className="bg-card rounded-2xl border border-border/60 p-4 sm:p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Último Entrenamiento Registrado</span>
              </div>
              <button
                onClick={() => onNavigateTab('activities')}
                className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 transition-colors"
              >
                <span>Ver Historial ({activities.length})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {latestActivity ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3.5 sm:p-4 rounded-xl bg-muted/40 border border-border/60">
                <div className="flex items-start gap-3">
                  <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center shrink-0 ${latestVisual?.iconBg} ${latestVisual?.iconColor}`}>
                    <LatestSportIcon className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2]" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${latestVisual?.badgeBg} ${latestVisual?.badgeText} ${latestVisual?.badgeBorder}`}>
                        {latestVisual?.label}
                      </span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground border border-border/60">
                        {latestActivity.source === 'strava' ? 'Strava' : latestActivity.source === 'garmin' ? 'Garmin Connect' : 'Importado'}
                      </span>
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-foreground leading-tight">{latestActivity.title}</h3>
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{latestActivity.date}</span>
                    </p>
                  </div>
                </div>

                {/* Métricas clave */}
                <div className="grid grid-cols-3 sm:flex sm:items-center gap-3 sm:gap-5 text-xs text-muted-foreground tabular-nums border-t sm:border-t-0 pt-2.5 sm:pt-0 border-border/60">
                  {latestActivity.distanceKm ? (
                    <div>
                      <span className="text-[11px] font-medium block">Distancia</span>
                      <strong className="text-sm sm:text-base font-bold text-foreground">{latestActivity.distanceKm} km</strong>
                    </div>
                  ) : latestActivity.avgHr ? (
                    <div>
                      <span className="text-[11px] font-medium block">FC Media</span>
                      <strong className="text-sm sm:text-base font-bold text-foreground">{latestActivity.avgHr} bpm</strong>
                    </div>
                  ) : null}
                  <div>
                    <span className="text-[11px] font-medium block">Tiempo</span>
                    <strong className="text-sm sm:text-base font-bold text-foreground">{latestActivity.durationMin} min</strong>
                  </div>
                  {latestActivity.avgPaceOrSpeed ? (
                    <div>
                      <span className="text-[11px] font-medium block">Ritmo / Vel</span>
                      <strong className="text-sm sm:text-base font-bold text-foreground">{latestActivity.avgPaceOrSpeed}</strong>
                    </div>
                  ) : latestActivity.calories ? (
                    <div>
                      <span className="text-[11px] font-medium block">Calorías</span>
                      <strong className="text-sm sm:text-base font-bold text-foreground">{latestActivity.calories} kcal</strong>
                    </div>
                  ) : null}
                  {latestActivity.elevationGainM && (
                    <div>
                      <span className="text-[11px] font-medium block">Desnivel</span>
                      <strong className="text-sm sm:text-base font-bold text-primary">+{latestActivity.elevationGainM}m</strong>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-6 text-center rounded-2xl bg-muted/40 border border-dashed border-border space-y-3">
                <div className="w-11 h-11 rounded-full bg-secondary text-primary flex items-center justify-center mx-auto">
                  <Activity className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">Sin sesiones recientes</p>
                  <p className="text-xs text-muted-foreground">Sincroniza tu reloj o importa un GPX para analizar tu evolución.</p>
                </div>
                {onOpenSync && (
                  <Button size="pill" variant="secondary" onClick={() => onOpenSync('garmin')} className="text-xs">
                    Sincronizar Dispositivo
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Tarjeta de Sugerencia del Coach Dinámica y Racha Non-Zero */}
          <div className="bg-card rounded-2xl border border-border/60 p-4 sm:p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Prescripción Diaria</span>
              </div>
              <span className="text-xs font-semibold text-primary bg-secondary px-2.5 py-0.5 rounded-full border border-primary/20 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Racha {habit.currentStreakDays}d
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-secondary/70 border border-primary/20 text-foreground flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <span className="text-[11px] uppercase font-semibold text-primary tracking-wider">{readinessVerdict.headline}</span>
                <h4 className="text-sm sm:text-base font-bold text-foreground">
                  {recommendedPlan ? `${recommendedPlan.title} (${recommendedPlan.estimatedDurationMin} min)` : 'Sesión Aeróbica Z2 (45 min)'}
                </h4>
                <p className="text-xs text-muted-foreground">
                  {recommendedPlan ? recommendedPlan.rationale : readinessVerdict.advice}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="pill"
                  onClick={() => onNavigateTab('coach')}
                  className="text-xs"
                >
                  Ver Sesión Coach
                </Button>
                <Button
                  variant="outline"
                  size="pill"
                  onClick={() => {
                    if (onNavigateRoutes && recommendedPlan?.suggestedRouteDistanceKm) {
                      onNavigateRoutes('loop', recommendedPlan.sport, recommendedPlan.suggestedRouteDistanceKm);
                    } else {
                      onNavigateTab('routes');
                    }
                  }}
                  className="text-xs"
                >
                  Buscar Ruta
                </Button>
              </div>
            </div>
          </div>

        </div>

        {/* Columna Derecha (1 col): Biometría & Salud Diaria */}
        <div className="bg-white dark:bg-[#0F172A] rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 sm:p-6 shadow-[0_1px_3px_0_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">Biometría & Recuperación</span>
            </div>
            <button
              onClick={() => onNavigateTab('biometrics')}
              className="text-xs font-bold text-cyan-600 dark:text-cyan-400 hover:text-cyan-700"
            >
              Detalle
            </button>
          </div>

          <div className="space-y-2.5 sm:space-y-3">
            
            {/* VFC / HRV */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                  <Heart className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">VFC / HRV Nocturna</span>
                  <strong className="text-sm font-black text-slate-900 dark:text-white tabular-nums">{metrics.hrvValueMs} ms</strong>
                </div>
              </div>
              <span className="text-[10px] sm:text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                Equilibrada
              </span>
            </div>

            {/* Batería Corporal */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-cyan-100/80 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-400 flex items-center justify-center">
                  <BatteryCharging className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">Batería Corporal</span>
                  <strong className="text-sm font-black text-slate-900 dark:text-white tabular-nums">{metrics.bodyBattery}%</strong>
                </div>
              </div>
              <span className="text-[10px] sm:text-xs font-bold text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/50 px-2 py-0.5 rounded border border-cyan-200 dark:border-cyan-800">
                {metrics.bodyBatteryTrend === 'charging' ? 'Recargando' : 'Óptima'}
              </span>
            </div>

            {/* Sueño */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-indigo-100/80 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center">
                  <Moon className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">Sueño & Descanso</span>
                  <strong className="text-sm font-black text-slate-900 dark:text-white tabular-nums">{metrics.sleepHours} h (Score {metrics.sleepScore})</strong>
                </div>
              </div>
              <span className="text-[10px] sm:text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800">
                {metrics.deepSleepHours}h prof.
              </span>
            </div>

            {/* Estrés */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-amber-100/80 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center">
                  <Zap className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">Nivel de Estrés</span>
                  <strong className="text-sm font-black text-slate-900 dark:text-white tabular-nums">{metrics.stressLevel} / 100</strong>
                </div>
              </div>
              <span className="text-[10px] sm:text-xs font-bold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                {metrics.stressLevel <= 25
                  ? 'Bajo'
                  : metrics.stressLevel <= 50
                  ? 'Moderado'
                  : metrics.stressLevel <= 75
                  ? 'Alto'
                  : 'Muy alto'}
              </span>
            </div>

            {/* VO2 Max */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-purple-100/80 dark:bg-purple-950/60 text-purple-700 dark:text-purple-400 flex items-center justify-center">
                  <Award className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">VO2 Máx Garmin</span>
                  <strong className="text-sm font-black text-slate-900 dark:text-white tabular-nums">{metrics.vo2Max} ml/kg/min</strong>
                </div>
              </div>
              <span className="text-[10px] sm:text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 px-2 py-0.5 rounded border border-purple-200 dark:border-purple-800">
                {metrics.vo2Max >= 55
                  ? 'Superior'
                  : metrics.vo2Max >= 48
                  ? 'Excelente'
                  : metrics.vo2Max >= 42
                  ? 'Bueno'
                  : metrics.vo2Max >= 36
                  ? 'Aceptable'
                  : 'En mejora'}
              </span>
            </div>

          </div>

          {/* Acceso Rápido a Rutas, Heatmap y Eventos */}
          <div className="pt-2 border-t border-border/60 grid grid-cols-3 gap-2">
            <button
              onClick={() => (onNavigateRoutes ? onNavigateRoutes('database') : onNavigateTab('routes'))}
              className="py-2.5 px-2 rounded-full bg-muted hover:bg-accent text-foreground text-xs font-semibold transition-all text-center touch-target"
            >
              Senderos
            </button>
            <button
              onClick={() => (onNavigateRoutes ? onNavigateRoutes('heatmap') : onNavigateTab('routes'))}
              className="py-2.5 px-2 rounded-full bg-secondary hover:bg-accent text-primary border border-primary/20 text-xs font-semibold transition-all text-center touch-target flex items-center justify-center gap-1"
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Heatmap</span>
            </button>
            <button
              onClick={() => onNavigateTab('events')}
              className="py-2.5 px-2 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold transition-all text-center touch-target"
            >
              Eventos
            </button>
          </div>

        </div>

      </div>

      {/* ============================================================== */}
      {/* 4. PREDICTOR DE TIEMPOS DE CARRERA (EVOLAB RACE PREDICTOR) */}
      {/* ============================================================== */}
      <RacePredictor vo2Max={metrics.vo2Max} activities={activities} />

      {/* ============================================================== */}
      {/* 4.5. CURVA DE POTENCIA CRÍTICA & ESTIMADOR DE FTP */}
      {/* ============================================================== */}
      <PowerDurationCurve activities={activities as any} />

      {/* ============================================================== */}
      {/* 4.6. VITRINA DE RÉCORDS PERSONALES (PRs & BEST EFFORTS) */}
      {/* ============================================================== */}
      <PersonalRecords activities={activities} />

      {/* ============================================================== */}
      {/* 4.7. GESTOR DE DESGASTE DE MATERIAL (GEAR TRACKER) */}
      {/* ============================================================== */}
      <GearTracker isAuthenticated={Boolean(currentUser)} />

      {/* ============================================================== */}
      {/* 5. CLUB PULSE COACH & RETOS DE GRUPO */}
      {/* ============================================================== */}
      <ClubLeaderboard currentUser={currentUser} activities={activities} />

    </div>
  );
}
