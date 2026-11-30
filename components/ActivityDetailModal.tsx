'use client';

import React, { useEffect, useState } from 'react';
import { ActivitySession } from '@/types';
import { analyzeActivityTelemetry } from '@/lib/telemetry-analysis';
import { getSportVisual } from './ActivityFeed';
import type { GarminLiveActivityTelemetry } from '@/app/api/garmin/activity/[id]/route';
import {
  X,
  Heart,
  Zap,
  Clock,
  Sparkles,
  Gauge,
  Dumbbell,
  RefreshCw,
  Info,
  Flame,
  Mountain,
} from 'lucide-react';

interface ActivityDetailModalProps {
  activity: ActivitySession | null;
  isOpen: boolean;
  onClose: () => void;
}

function formatDurationSec(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
}

export function ActivityDetailModal({ activity, isOpen, onClose }: ActivityDetailModalProps) {
  const [liveTelemetry, setLiveTelemetry] = useState<GarminLiveActivityTelemetry | null>(null);
  const [isLoadingLive, setIsLoadingLive] = useState(false);

  const isRealGarminRecord = Boolean(
    activity &&
      activity.source === 'garmin' &&
      /^garmin-[^-]+-\d+$/.test(activity.id)
  );

  useEffect(() => {
    if (!isOpen || !activity || !isRealGarminRecord) {
      setLiveTelemetry(null);
      setIsLoadingLive(false);
      return;
    }

    const controller = new AbortController();
    setLiveTelemetry(null);
    setIsLoadingLive(true);

    fetch(`/api/garmin/activity/${encodeURIComponent(activity.id)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data?.success && data.telemetry) {
          setLiveTelemetry(data.telemetry);
        }
      })
      .catch(() => {
        // Silencioso si se aborta o falla red
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingLive(false);
        }
      });

    return () => controller.abort();
  }, [isOpen, activity?.id, isRealGarminRecord]);

  if (!isOpen || !activity) return null;

  const analysis = analyzeActivityTelemetry(activity);
  const visual = getSportVisual(activity.sport, activity.title);
  const SportIcon = visual.icon;
  const isGarmin = activity.source === 'garmin';

  const liveSummary = liveTelemetry?.summary;
  const displayDurationMin = liveSummary?.durationMin ?? activity.durationMin;
  const displayCalories = liveSummary?.calories ?? activity.calories;
  const displayAvgHr = liveSummary?.avgHr ?? activity.avgHr;
  const displayMaxHr = liveSummary?.maxHr ?? activity.maxHr;
  const displayDistanceKm = liveSummary?.distanceKm ?? activity.distanceKm;
  const displayElevationGainM = liveSummary?.elevationGainM ?? activity.elevationGainM;

  const hrZones =
    liveTelemetry && liveTelemetry.hrZones.length > 0 ? liveTelemetry.hrZones : analysis.hrZones;
  const hrZonesSource =
    liveTelemetry && liveTelemetry.hrZones.length > 0 ? 'garmin_real' : analysis.hrZonesSource;

  const aerobicTE = liveSummary?.aerobicTE ?? analysis.trainingEffect.aerobic;
  const anaerobicTE = liveSummary?.anaerobicTE ?? analysis.trainingEffect.anaerobic;
  const teBadgeLabel = liveSummary?.teLabel ?? analysis.trainingEffect.label;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="bg-white dark:bg-[#0F172A] rounded-2xl max-w-3xl w-full p-4 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-5 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera del Modal */}
        <div className="flex items-start justify-between pb-3.5 border-b border-slate-100 dark:border-slate-800 gap-3">
          <div className="flex items-start gap-3">
            <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center shrink-0 ${visual.iconBg} ${visual.iconColor} shadow-2xs`}>
              <SportIcon className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-1">
                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md border ${visual.badgeBg} ${visual.badgeText} ${visual.badgeBorder}`}>
                  {visual.label}
                </span>
                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md border ${
                  isGarmin
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                    : 'bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800'
                }`}>
                  {isGarmin ? 'Garmin Connect' : 'Strava'}
                </span>
                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800">
                  {teBadgeLabel}
                </span>
              </div>
              <h3 className="font-bold text-slate-900 dark:text-white text-base sm:text-lg leading-tight">
                {activity.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {activity.date} · Duración: {displayDurationMin} min
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors touch-target"
            aria-label="Cerrar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ============================================================== */}
        {/* 1. MÉTRICAS CLAVE ADAPTADAS AL DEPORTE */}
        {/* ============================================================== */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 text-xs">
          {!analysis.isDistanceSport ? (
            <>
              {/* Tarjeta 1: Duración & Energía */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 mb-0.5">
                  <span>Duración & Energía</span>
                  <Flame className="w-3.5 h-3.5 text-amber-500" />
                </div>
                <strong className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                  {displayDurationMin} min
                </strong>
                <span className="text-[11px] text-slate-600 dark:text-slate-400 block font-semibold tabular-nums">
                  {displayCalories} kcal
                </span>
              </div>

              {/* Tarjeta 2: Frecuencia Cardíaca */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 mb-0.5">
                  <span>Frecuencia Cardíaca</span>
                  <Heart className="w-3.5 h-3.5 text-rose-500 fill-rose-500/20" />
                </div>
                <strong className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                  {displayAvgHr} <span className="text-xs font-normal text-slate-500">ppm media</span>
                </strong>
                <span className="text-[11px] text-rose-600 dark:text-rose-400 block font-semibold tabular-nums">
                  Pico máx: {displayMaxHr} ppm
                </span>
              </div>

              {/* Tarjeta 3: Volumen de Fuerza */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 mb-0.5">
                  <span>Volumen de Fuerza</span>
                  <Dumbbell className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                </div>
                {isLoadingLive ? (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 py-1.5">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-purple-500" />
                    <span>Cargando Garmin...</span>
                  </div>
                ) : liveSummary && liveSummary.activeSets > 0 ? (
                  <>
                    <strong className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                      {liveSummary.activeSets} <span className="text-xs font-normal text-slate-500">series</span>
                    </strong>
                    <span className="text-[11px] text-purple-700 dark:text-purple-300 block font-semibold tabular-nums">
                      {liveSummary.totalReps} reps · {liveSummary.totalVolumeKg > 0 ? `${liveSummary.totalVolumeKg} kg` : 'Peso corporal'}
                    </span>
                  </>
                ) : (
                  <>
                    <strong className="text-base font-black text-slate-900 dark:text-white">
                      Sesión libre
                    </strong>
                    <span className="text-[11px] text-slate-500 block font-medium">
                      Sin series registradas
                    </span>
                  </>
                )}
              </div>

              {/* Tarjeta 4: Efecto de Entreno / Recuperación */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 mb-0.5">
                  <span>Efecto de Entreno</span>
                  <Zap className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                </div>
                {liveSummary?.aerobicTE !== null && liveSummary?.aerobicTE !== undefined ? (
                  <>
                    <strong className="text-lg font-black text-cyan-700 dark:text-cyan-400 tabular-nums">
                      Aer. {liveSummary.aerobicTE}
                    </strong>
                    <span className="text-[11px] text-slate-500 block font-medium tabular-nums">
                      Anaer. {liveSummary.anaerobicTE ?? 0} · Rec. {analysis.recoveryHours}h
                    </span>
                  </>
                ) : (
                  <>
                    <strong className="text-lg font-black text-cyan-700 dark:text-cyan-400 tabular-nums">
                      Rec. {analysis.recoveryHours}h
                    </strong>
                    <span className="text-[11px] text-slate-500 block truncate font-medium">
                      Estímulo neuromuscular
                    </span>
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Tarjeta 1: Distancia & Ritmo/Velocidad */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">
                  {displayDistanceKm ? 'Distancia & Ritmo' : 'Duración & Sesión'}
                </span>
                <strong className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                  {displayDistanceKm ? `${displayDistanceKm} km` : `${displayDurationMin} min`}
                </strong>
                <span className="text-[11px] text-slate-600 dark:text-slate-400 font-semibold block truncate mt-0.5">
                  {activity.avgPaceOrSpeed || `${displayDurationMin} min registrados`}
                </span>
              </div>

              {/* Tarjeta 2: Frecuencia Cardíaca */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 mb-0.5">
                  <span>Frecuencia Cardíaca</span>
                  <Heart className="w-3.5 h-3.5 text-rose-500 fill-rose-500/20" />
                </div>
                <strong className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                  {displayAvgHr} <span className="text-xs font-normal text-slate-500">ppm media</span>
                </strong>
                <span className="text-[11px] text-rose-600 dark:text-rose-400 block font-semibold tabular-nums">
                  Pico máx: {displayMaxHr} ppm
                </span>
              </div>

              {/* Tarjeta 3: Cadencia & Potencia real si Garmin la devuelve, si no Calorías & Desnivel */}
              {liveSummary?.avgCadence || liveSummary?.avgPowerWatts ? (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 mb-0.5">
                    <span>Cadencia & Potencia</span>
                    <Zap className="w-3.5 h-3.5 text-amber-500" />
                  </div>
                  <strong className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                    {liveSummary.avgCadence ? (
                      <>
                        {liveSummary.avgCadence}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          {liveSummary.cadenceUnit || 'ppm'}
                        </span>
                      </>
                    ) : (
                      `${liveSummary.avgPowerWatts} W`
                    )}
                  </strong>
                  <span className="text-[11px] text-amber-600 dark:text-amber-400 block font-semibold tabular-nums">
                    {liveSummary.avgPowerWatts
                      ? `${liveSummary.avgPowerWatts} W med.${liveSummary.maxPowerWatts ? ` · Máx ${liveSummary.maxPowerWatts} W` : ''}`
                      : `${displayCalories} kcal`}
                  </span>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 mb-0.5">
                    <span>Calorías & Desnivel</span>
                    <Mountain className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <strong className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                    {displayCalories} <span className="text-xs font-normal text-slate-500">kcal</span>
                  </strong>
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400 block font-semibold tabular-nums">
                    {displayElevationGainM && displayElevationGainM > 0
                      ? `+${displayElevationGainM} m desnivel`
                      : `${displayDurationMin} min totales`}
                  </span>
                </div>
              )}

              {/* Tarjeta 4: Efecto de Entreno & Recuperación */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 mb-0.5">
                  <span>Efecto de Entreno</span>
                  <Zap className="w-3.5 h-3.5 text-cyan-500" />
                </div>
                <strong className="text-lg font-black text-cyan-600 dark:text-cyan-400 tabular-nums">
                  {aerobicTE} <span className="text-xs font-normal text-slate-500">TE Aer.</span>
                </strong>
                <span className="text-[11px] text-slate-500 block truncate font-medium tabular-nums">
                  Anaer. {anaerobicTE} · Rec. {analysis.recoveryHours}h
                </span>
              </div>
            </>
          )}
        </div>

        {/* ============================================================== */}
        {/* 2. DESGLOSE DE ZONAS CARDÍACAS */}
        {/* ============================================================== */}
        <div className="p-4 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/80 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-cyan-500 stroke-[2]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                Distribución de Tiempo en Zonas de Frecuencia Cardíaca
              </h4>
            </div>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                hrZonesSource === 'garmin_real'
                  ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800'
                  : 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
              }`}
            >
              {hrZonesSource === 'garmin_real' ? 'Garmin Connect (Real)' : 'Estimado por FC media'}
            </span>
          </div>

          <div className="w-full h-3 rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
            {hrZones.map((z) => (
              <div
                key={z.zone}
                style={{ width: `${z.percent}%`, backgroundColor: z.color }}
                className="h-full transition-all"
                title={`${z.zone}: ${z.percent}% (${Math.round(z.timeSec / 60)} min)`}
              />
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 text-xs">
            {hrZones.map((z) => {
              const mins = Math.round(z.timeSec / 60);
              return (
                <div key={z.zone} className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: z.color }} />
                    <span className="font-bold text-slate-900 dark:text-white">{z.zone}</span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">{z.label}</span>
                  <div className="flex items-baseline justify-between mt-1">
                    <strong className="text-sm font-black text-slate-800 dark:text-slate-200 tabular-nums">{mins}m</strong>
                    <span className="text-[10px] font-bold text-slate-400 tabular-nums">{z.percent}%</span>
                  </div>
                  <span className="text-[9px] text-slate-400 block tabular-nums">{z.minBpm}-{z.maxBpm} ppm</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* ============================================================== */}
        {/* 3. DETALLE REAL POR MODALIDAD (FUERZA vs PARCIALES DE DISTANCIA) */}
        {/* ============================================================== */}
        {!analysis.isDistanceSport ? (
          <div className="p-4 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/80 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                <Dumbbell className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                Series y Ejercicios (Garmin Connect)
              </span>
              {liveSummary && liveSummary.activeSets > 0 && (
                <span className="text-[11px] font-semibold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 px-2.5 py-0.5 rounded-full border border-purple-200 dark:border-purple-800 tabular-nums">
                  {liveSummary.activeSets} series · {liveSummary.totalReps} reps
                  {liveSummary.totalVolumeKg > 0 ? ` · ${liveSummary.totalVolumeKg} kg` : ''}
                </span>
              )}
            </div>

            {isLoadingLive ? (
              <div className="py-5 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin text-purple-600 dark:text-purple-400" />
                <span>Leyendo series y ejercicios de Garmin Connect...</span>
              </div>
            ) : liveTelemetry && liveTelemetry.exerciseSets.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-600 dark:text-slate-300">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase font-bold text-slate-400">
                      <th className="py-2 pr-2">Serie</th>
                      <th className="py-2 px-2">Ejercicio</th>
                      <th className="py-2 px-2">Reps</th>
                      <th className="py-2 px-2">Peso</th>
                      <th className="py-2 pl-2 text-right">Duración</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium tabular-nums">
                    {liveTelemetry.exerciseSets.map((s) => (
                      <tr key={s.setNumber} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2 pr-2 font-bold text-slate-900 dark:text-white">#{s.setNumber}</td>
                        <td className="py-2 px-2 font-semibold text-slate-800 dark:text-slate-200">{s.exerciseName}</td>
                        <td className="py-2 px-2">{s.reps ?? '—'}</td>
                        <td className="py-2 px-2 text-purple-700 dark:text-purple-300 font-semibold">
                          {s.weightKg !== null ? `${s.weightKg} kg` : 'Peso corporal'}
                        </td>
                        <td className="py-2 pl-2 text-right text-slate-500">{formatDurationSec(s.durationSec)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <Info className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  Esta sesión de fuerza no incluye series/ejercicios detallados en Garmin Connect.
                </span>
              </div>
            )}
          </div>
        ) : (
          isRealGarminRecord && (
            <div className="p-4 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-indigo-500" />
                  Parciales Reales (Garmin Connect)
                </span>
                {liveTelemetry && liveTelemetry.splits.length > 0 && (
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {liveTelemetry.splits.length} parciales registrados
                  </span>
                )}
              </div>

              {isLoadingLive ? (
                <div className="py-5 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <RefreshCw className="w-4 h-4 animate-spin text-indigo-500" />
                  <span>Leyendo parciales reales de Garmin Connect...</span>
                </div>
              ) : liveTelemetry && liveTelemetry.splits.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-600 dark:text-slate-300">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase font-bold text-slate-400">
                        <th className="py-2 pr-2">Parcial</th>
                        <th className="py-2 px-2">Distancia</th>
                        <th className="py-2 px-2">Ritmo / Vel</th>
                        <th className="py-2 px-2">FC Media</th>
                        <th className="py-2 px-2">Desnivel</th>
                        <th className="py-2 pl-2 text-right">Duración</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium tabular-nums">
                      {liveTelemetry.splits.map((s) => (
                        <tr key={s.index} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2 pr-2 font-bold text-slate-900 dark:text-white">#{s.index}</td>
                          <td className="py-2 px-2">{s.distanceKm} km</td>
                          <td className="py-2 px-2 font-semibold text-cyan-700 dark:text-cyan-400">{s.paceOrSpeedStr}</td>
                          <td className="py-2 px-2">{s.avgHr ? `${s.avgHr} ppm` : '—'}</td>
                          <td className="py-2 px-2 text-emerald-600 dark:text-emerald-400">+{s.elevationGainM}m</td>
                          <td className="py-2 pl-2 text-right text-slate-500">{formatDurationSec(s.durationSec)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <Info className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Garmin Connect no devolvió vueltas individuales para esta actividad.</span>
                </div>
              )}
            </div>
          )
        )}

        {/* ============================================================== */}
        {/* 4. DIAGNÓSTICO DEL COACH FISIOLÓGICO */}
        {/* ============================================================== */}
        <div className="p-4 rounded-xl border border-cyan-500/30 bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                Diagnóstico Fisiológico Inteligente
              </h4>
            </div>
            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
              EvoLab Coach
            </span>
          </div>

          <div className="space-y-2 text-xs leading-relaxed text-slate-300">
            {analysis.coachDiagnosis.highlights.map((h, i) => (
              <div key={i} className="flex items-start gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0 mt-1.5" />
                <span>{h}</span>
              </div>
            ))}
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/10 text-slate-200">
              <strong className="text-cyan-300 block mb-0.5">Control Metabólico:</strong>
              {analysis.coachDiagnosis.lactateAssessment}
            </div>
            <div className="p-2.5 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-200">
              <strong className="text-cyan-300 block mb-0.5">Recomendación para la Próxima Sesión:</strong>
              {analysis.coachDiagnosis.recommendation}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <span className="text-[11px] text-slate-400">
            Datos reales sincronizados con Garmin Connect cuando están disponibles.
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-cyan-500 text-white dark:text-slate-950 font-bold hover:bg-slate-800 dark:hover:bg-cyan-400 transition-colors touch-target"
          >
            Cerrar Análisis
          </button>
        </div>
      </div>
    </div>
  );
}
