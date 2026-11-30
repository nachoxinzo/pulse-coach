'use client';

import React, { useState } from 'react';
import { 
  Mountain, 
  TrendingUp, 
  ChevronRight, 
  Layers, 
  Info, 
  MapPin, 
  Zap, 
  ChevronDown,
  Sparkles
} from 'lucide-react';
import { DetectedClimb } from '@/lib/climb-detector';

interface ClimbsPreviewSectionProps {
  climbs: DetectedClimb[];
  onSelectClimb?: (climb: DetectedClimb) => void;
  selectedClimbId?: string | null;
}

export function ClimbsPreviewSection({
  climbs,
  onSelectClimb,
  selectedClimbId,
}: ClimbsPreviewSectionProps) {
  const [isExpanded, setIsExpanded] = useState<boolean>(true);

  if (climbs.length === 0) {
    return (
      <div className="p-4 bg-card rounded-2xl border border-border/60 text-xs text-muted-foreground flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Mountain className="w-4 h-4 text-primary shrink-0" />
          <span><strong className="text-foreground">Perfil Llano:</strong> No se detectan puertos ni subidas categorizadas (&gt;400m al 3%) en este trazado.</span>
        </div>
        <span className="text-[11px] uppercase font-semibold text-muted-foreground bg-muted px-2.5 py-0.5 rounded-full border border-border/60 shrink-0">
          Sin Puertos
        </span>
      </div>
    );
  }

  // Contar categorías
  const categoryCounts = climbs.reduce((acc, c) => {
    acc[c.category] = (acc[c.category] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const summaryLabels = Object.entries(categoryCounts)
    .map(([cat, count]) => `${count}x ${cat}`)
    .join(' • ');

  const maxRampOverall = Math.max(...climbs.map((c) => c.maxGradientPct));

  return (
    <div className="bg-card rounded-2xl border border-border/60 shadow-sm overflow-hidden">
      
      {/* Cabecera Desplegable */}
      <div 
        onClick={() => setIsExpanded(!isExpanded)}
        className="px-4 py-3 bg-muted/40 hover:bg-muted/70 border-b border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer transition-colors"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 border border-amber-500/25">
            <Mountain className="w-4 h-4 stroke-[2]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs sm:text-sm font-semibold text-foreground tracking-tight">
                Previsualización de Subidas &amp; Puertos (ClimbPro)
              </h4>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-primary text-primary-foreground">
                {climbs.length} {climbs.length === 1 ? 'Subida' : 'Subidas'}
              </span>
            </div>
            <p className="text-xs text-muted-foreground font-medium">
              {summaryLabels} • Rampa máxima: <strong className="text-destructive">{maxRampOverall}%</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 self-end sm:self-auto">
          {/* Leyenda de Pendientes */}
          <div className="hidden lg:flex items-center gap-2 text-[11px] font-medium text-muted-foreground">
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" /> 0-3%
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 inline-block" /> 3-6%
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" /> 6-9%
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" /> 9-12%
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-purple-600 inline-block" /> &gt;12%
            </span>
          </div>

          <button
            type="button"
            className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg transition-transform"
            aria-label="Alternar visualización de subidas"
          >
            <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {/* Lista de Subidas Expandible */}
      {isExpanded && (
        <div className="p-4 space-y-3 bg-card">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {climbs.map((climb) => {
              const isSelected = selectedClimbId === climb.id;
              const totalSectorM = climb.sectors.reduce((acc, s) => acc + s.lengthM, 0) || 1;

              return (
                <div
                  key={climb.id}
                  onClick={() => onSelectClimb && onSelectClimb(climb)}
                  className={`p-3.5 rounded-xl border transition-all text-xs flex flex-col justify-between ${
                    isSelected
                      ? 'bg-primary/5 border-primary shadow-sm ring-2 ring-primary/20'
                      : 'bg-muted/35 hover:bg-muted/60 border-border/60'
                  } ${onSelectClimb ? 'cursor-pointer' : ''}`}
                >
                  <div>
                    {/* Fila Superior: Badge Categoría + Km Inicio */}
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${climb.categoryBadge.bgColor} ${climb.categoryBadge.textColor} ${climb.categoryBadge.borderColor}`}>
                        {climb.categoryBadge.label}
                      </span>
                      <span className="text-[11px] font-semibold text-muted-foreground bg-card px-2.5 py-0.5 rounded-full border border-border/60 tabular-nums">
                        Inicia en Km {climb.startKm}
                      </span>
                    </div>

                    {/* Nombre y Estadísticas Clave */}
                    <div className="flex items-baseline justify-between mb-1">
                      <h5 className="font-semibold text-foreground text-sm tracking-tight">
                        {climb.name}
                      </h5>
                      <span className="text-xs font-bold text-destructive tabular-nums">
                        +{climb.elevationGainM} m
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 py-2 text-center bg-card rounded-xl border border-border/60 my-2">
                      <div>
                        <span className="text-[11px] font-medium text-muted-foreground block">Longitud</span>
                        <span className="font-bold text-foreground tabular-nums text-xs">
                          {climb.lengthKm} km
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-medium text-muted-foreground block">Pendiente</span>
                        <span className="font-bold text-foreground tabular-nums text-xs">
                          {climb.avgGradientPct}%
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-medium text-muted-foreground block">Rampa Máx</span>
                        <span className="font-bold text-destructive tabular-nums text-xs">
                          {climb.maxGradientPct}%
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    {/* Barra de Colores del Puerto (ClimbPro Gradient Segments) */}
                    <div className="mt-1">
                      <div className="flex justify-between text-[11px] text-muted-foreground font-medium mb-1 tabular-nums">
                        <span>Cota {climb.startElevationM}m</span>
                        <span>Cima {climb.summitElevationM}m (Km {climb.endKm})</span>
                      </div>

                      <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-muted">
                        {climb.sectors.map((sec, sIdx) => {
                          const widthPct = (sec.lengthM / totalSectorM) * 100;
                          return (
                            <div
                              key={sIdx}
                              style={{ width: `${widthPct}%`, backgroundColor: sec.colorHex }}
                              className="h-full transition-opacity hover:opacity-80"
                              title={`${sec.gradientPct}% (${sec.lengthM}m)`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>

                </div>
              );
            })}
          </div>

          <p className="text-[11px] text-muted-foreground pt-1">
            * Haz clic en cualquier subida para resaltarla y centrarla directamente en el mapa.
          </p>
        </div>
      )}

    </div>
  );
}
