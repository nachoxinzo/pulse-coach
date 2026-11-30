'use client';

import React, { useState, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { GeneratedRoute, OfficialTrailRoute, SportType } from '@/types';
import { generateRealRoadLoop, XINZO_MOUNTAIN_SECTORS } from '@/lib/route-generator';
import { OFFICIAL_TRAILS_DATABASE } from '@/lib/trails-database';
import {
  MapPin,
  Download,
  RefreshCw,
  Mountain,
  Navigation,
  Footprints,
  Bike,
  Trees,
  Route as RouteIcon,
  Database,
  Sliders,
  Radio,
  Share2,
  Flame,
  Utensils,
  Plus,
  Minus,
  Flag,
  Trash2,
  Undo2,
  MousePointerClick,
  X,
  Bookmark,
  Check,
  ChevronDown,
} from 'lucide-react';
import type { MapClickMode } from './RouteMap';
import { DeviceSyncModal } from './DeviceSyncModal';
import { RouteWeatherWidget } from './RouteWeatherWidget';
import { RouteNutritionPlannerModal } from './RouteNutritionPlannerModal';
import { extractClimbsFromProfile } from '@/lib/climb-detector';
import { ClimbsPreviewSection } from './ClimbsPreviewSection';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

const PersonalHeatmap = dynamic(() => import('./PersonalHeatmap').then((m) => m.PersonalHeatmap), {
  ssr: false,
  loading: () => (
    <div className="w-full h-96 rounded-2xl bg-card border border-border/60 p-6 flex flex-col justify-center gap-3">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-72 w-full rounded-xl" />
    </div>
  ),
});

const RouteMap = dynamic(() => import('./RouteMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[360px] sm:h-[460px] lg:h-[580px] rounded-2xl bg-muted/60 border border-border/60 p-4 flex flex-col justify-between">
      <div className="flex justify-end gap-2">
        <Skeleton className="h-10 w-10 rounded-full" />
        <Skeleton className="h-10 w-24 rounded-full" />
      </div>
      <div className="flex items-center justify-center gap-2 text-muted-foreground text-sm font-medium">
        <RefreshCw className="w-4 h-4 animate-spin text-primary" />
        <span>Cargando mapa interactivo...</span>
      </div>
      <Skeleton className="h-8 w-40 rounded-full" />
    </div>
  ),
});

export const GALICIA_PRESETS = [
  { id: 'gps', name: 'Mi GPS Actual', coords: null, desc: 'Detecta tu posición en tiempo real' },
  { id: 'xinzo', name: 'Xinzo de Limia (A Limia)', coords: { lat: 42.0630, lng: -7.7240 }, desc: 'Pistas de Monte de Baronzás, ribera y caminos rurales' },
  { id: 'santiago', name: 'Santiago (Monte Pedroso)', coords: { lat: 42.8885, lng: -8.5615 }, desc: 'Pistas forestales, sendas de ribera y monte' },
  { id: 'vigo_coruxo', name: 'Vigo (Coruxo BTT)', coords: { lat: 42.1895, lng: -8.7750 }, desc: 'Red de pistas forestales, cortafuegos y sendas BTT' },
  { id: 'eume', name: 'Fragas do Eume (PR-G 125)', coords: { lat: 43.4180, lng: -8.0720 }, desc: 'Bosque atlántico, sendero balizado y ribera' },
  { id: 'ribeira_sacra', name: 'Ribeira Sacra (Sil)', coords: { lat: 42.4050, lng: -7.5850 }, desc: 'Cañón do Sil, senderos de montaña y viñedos' },
  { id: 'coruna_hercules', name: 'A Coruña (San Pedro)', coords: { lat: 43.3710, lng: -8.4180 }, desc: 'Senda litoral atlántica y monte periurbano' },
  { id: 'pontevedra_lerez', name: 'Pontevedra (Lérez)', coords: { lat: 42.4550, lng: -8.6250 }, desc: 'Sendas fluviales ciclables y pistas de monte' },
];

export type ExplorerTabMode = 'loop' | 'database' | 'saved' | 'heatmap';

interface RouteExplorerProps {
  initialSport?: SportType;
  initialDistanceKm?: number;
  initialMode?: 'loop' | 'database' | 'heatmap';
}

export function RouteExplorer({
  initialSport = 'trail',
  initialDistanceKm = 14,
  initialMode = 'loop',
}: RouteExplorerProps) {
  const [explorerMode, setExplorerMode] = useState<ExplorerTabMode>(initialMode);
  const [sport, setSport] = useState<SportType>(initialSport);
  const [distanceKm, setDistanceKm] = useState<number>(initialDistanceKm);
  const [manualDistanceInput, setManualDistanceInput] = useState<string>(String(initialDistanceKm));
  const [seedVariant, setSeedVariant] = useState<number>(0);
  const [selectedZoneId, setSelectedZoneId] = useState<string>('xinzo');
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number }>({ lat: 42.0630, lng: -7.7240 });
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [locationLabel, setLocationLabel] = useState<string>('Xinzo de Limia (Ourense)');

  const [route, setRoute] = useState<GeneratedRoute | null>(null);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState<boolean>(true);

  const [dbFilter, setDbFilter] = useState<'all' | 'mtb' | 'trail'>('all');
  const [selectedTrailId, setSelectedTrailId] = useState<string>(OFFICIAL_TRAILS_DATABASE[0].id);

  // Rutas favoritas guardadas por el usuario
  const [savedRoutes, setSavedRoutes] = useState<GeneratedRoute[]>([]);
  const [showAllZones, setShowAllZones] = useState<boolean>(false);

  const [isSendingGarmin, setIsSendingGarmin] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [isSyncModalOpen, setIsSyncModalOpen] = useState<boolean>(false);
  const [isNutritionModalOpen, setIsNutritionModalOpen] = useState<boolean>(false);
  const [selectedClimbId, setSelectedClimbId] = useState<string | null>(null);
  const [hoverCoord, setHoverCoord] = useState<[number, number] | null>(null);
  const [hoverPointInfo, setHoverPointInfo] = useState<{ distKm: number; eleM: number } | null>(null);

  // Edición interactiva (Navegar/Pan por defecto para evitar clics accidentales)
  const [clickMode, setClickMode] = useState<MapClickMode>('none');
  const [customStart, setCustomStart] = useState<[number, number] | null>(null);
  const [customViaPoints, setCustomViaPoints] = useState<[number, number][]>([]);
  const [customEnd, setCustomEnd] = useState<[number, number] | null>(null);

  const officialTrailReqIdRef = useRef(0);

  // Cargar rutas guardadas desde localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem('pulse_saved_routes');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) setSavedRoutes(parsed);
      }
    } catch {
      // Ignorar
    }
  }, []);

  const persistSavedRoutes = (next: GeneratedRoute[]) => {
    setSavedRoutes(next);
    try {
      localStorage.setItem('pulse_saved_routes', JSON.stringify(next));
    } catch {
      // Ignorar cuota localStorage
    }
  };

  const isCurrentRouteSaved = Boolean(route && savedRoutes.some((r) => r.id === route.id));

  const handleToggleSaveRoute = () => {
    if (!route) return;
    if (isCurrentRouteSaved) {
      persistSavedRoutes(savedRoutes.filter((r) => r.id !== route.id));
      setStatusMessage(`Ruta "${route.name}" eliminada de Favoritas.`);
    } else {
      const next = [route, ...savedRoutes.filter((r) => r.id !== route.id)].slice(0, 20);
      persistSavedRoutes(next);
      setStatusMessage(`Ruta "${route.name}" guardada en tu biblioteca de Favoritas.`);
    }
    setTimeout(() => setStatusMessage(''), 4000);
  };

  const handleLoadSavedRoute = (saved: GeneratedRoute) => {
    setRoute(saved);
    setSport(saved.sport);
    setSelectedClimbId(null);
    setHoverCoord(null);
    if (saved.coordinates.length > 0) {
      setUserLocation({ lat: saved.coordinates[0][0], lng: saved.coordinates[0][1] });
    }
    setStatusMessage(`Cargada ruta guardada "${saved.name}".`);
    setTimeout(() => setStatusMessage(''), 3500);
  };

  const handleMapClickPoint = (lat: number, lng: number) => {
    if (explorerMode !== 'loop') return;
    const roundedLat = Math.round(lat * 100000) / 100000;
    const roundedLng = Math.round(lng * 100000) / 100000;

    if (clickMode === 'set_start') {
      setCustomStart([roundedLat, roundedLng]);
      setUserLocation({ lat: roundedLat, lng: roundedLng });
      setSelectedZoneId('custom');
      setLocationLabel(`Inicio (${roundedLat.toFixed(4)}, ${roundedLng.toFixed(4)})`);
      setClickMode('add_via');
    } else if (clickMode === 'add_via') {
      setCustomViaPoints((prev) => [...prev, [roundedLat, roundedLng]]);
    } else if (clickMode === 'set_end') {
      setCustomEnd([roundedLat, roundedLng]);
      setClickMode('none');
    }
  };

  const handleRemoveViaPoint = (index: number) => {
    setCustomViaPoints((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleMoveWaypoint = (type: 'start' | 'via' | 'end', index: number, lat: number, lng: number) => {
    const roundedLat = Math.round(lat * 100000) / 100000;
    const roundedLng = Math.round(lng * 100000) / 100000;
    if (type === 'start') {
      setCustomStart([roundedLat, roundedLng]);
      setUserLocation({ lat: roundedLat, lng: roundedLng });
      setSelectedZoneId('custom');
      setLocationLabel(`Inicio (${roundedLat.toFixed(4)}, ${roundedLng.toFixed(4)})`);
    } else if (type === 'via') {
      setCustomViaPoints((prev) => prev.map((pt, idx) => (idx === index ? [roundedLat, roundedLng] : pt)));
    } else if (type === 'end') {
      setCustomEnd([roundedLat, roundedLng]);
    }
  };

  const handleClearCustomWaypoints = () => {
    setCustomStart(null);
    setCustomViaPoints([]);
    setCustomEnd(null);
    setClickMode('none');
  };

  const detectedClimbs = React.useMemo(() => {
    if (!route || !route.elevationProfile || route.elevationProfile.length < 4) return [];
    return extractClimbsFromProfile(route.elevationProfile, route.coordinates);
  }, [route]);

  const highlightedClimb = React.useMemo(() => {
    if (!selectedClimbId) return null;
    return detectedClimbs.find((c) => c.id === selectedClimbId) || null;
  }, [detectedClimbs, selectedClimbId]);

  useEffect(() => {
    if (initialSport) setSport(initialSport);
    if (initialDistanceKm) {
      setDistanceKm(initialDistanceKm);
      setManualDistanceInput(String(initialDistanceKm));
    }
  }, [initialSport, initialDistanceKm]);

  useEffect(() => {
    if (initialMode) {
      setExplorerMode(initialMode);
    }
  }, [initialMode]);

  // Debounce unificado para entrada manual y botones +/- (evita ráfagas HTTP)
  useEffect(() => {
    const parsed = parseFloat(manualDistanceInput);
    if (!isNaN(parsed) && parsed >= 3 && parsed <= 300 && parsed !== distanceKm) {
      const timer = setTimeout(() => {
        setDistanceKm(parsed);
      }, 320);
      return () => clearTimeout(timer);
    }
  }, [manualDistanceInput, distanceKm]);

  const handleSelectZone = (zoneId: string) => {
    setSelectedZoneId(zoneId);
    setCustomStart(null);
    setCustomViaPoints([]);
    setCustomEnd(null);
    setSelectedClimbId(null);
    if (zoneId === 'gps') {
      handleLocateMe();
      return;
    }
    const target = GALICIA_PRESETS.find((z) => z.id === zoneId);
    if (target && target.coords) {
      setUserLocation(target.coords);
      setLocationLabel(target.name);
    }
  };

  const handleLocateMe = () => {
    if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      setIsLocating(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserLocation({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          });
          setSelectedZoneId('gps');
          setLocationLabel(`Mi GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`);
          setIsLocating(false);
        },
        (err) => {
          console.warn('Geolocation error:', err.message);
          setIsLocating(false);
          setLocationLabel('GPS no disponible. Usando zona de referencia.');
        },
        { timeout: 8000, enableHighAccuracy: true }
      );
    }
  };

  // 1. Cálculo de ruta en bucle con AbortController real
  useEffect(() => {
    if (explorerMode !== 'loop') return;

    const controller = new AbortController();
    setIsCalculatingRoute(true);
    setSelectedClimbId(null);
    setHoverCoord(null);

    generateRealRoadLoop(
      userLocation.lat,
      userLocation.lng,
      distanceKm,
      sport,
      seedVariant,
      {
        startPoint: customStart || [userLocation.lat, userLocation.lng],
        viaPoints: customViaPoints,
        endPoint: customEnd,
      },
      controller.signal
    )
      .then((calculatedRoute) => {
        if (!controller.signal.aborted) {
          setRoute(calculatedRoute);
          setIsCalculatingRoute(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setIsCalculatingRoute(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [explorerMode, userLocation, distanceKm, sport, seedVariant, customStart, customViaPoints, customEnd]);

  // 2. En modo 'database', cargar ruta oficial sin sobrescribir la ubicación del usuario en modo bucle
  const handleSelectOfficialTrail = async (trail: OfficialTrailRoute) => {
    const reqId = ++officialTrailReqIdRef.current;
    setSelectedTrailId(trail.id);
    setSelectedClimbId(null);
    setHoverCoord(null);
    setIsCalculatingRoute(true);

    const sectorSeed =
      trail.id === 'trail-mtb-furriolo'
        ? 1
        : trail.id === 'trail-run-viaplata'
        ? 1
        : trail.id === 'trail-mtb-limia-antela'
        ? 0
        : 2;

    try {
      const offroadCalculated = await generateRealRoadLoop(
        trail.startCoords[0],
        trail.startCoords[1],
        trail.distanceKm,
        trail.category,
        sectorSeed
      );

      if (officialTrailReqIdRef.current !== reqId) return;
      setRoute({
        ...offroadCalculated,
        id: trail.id,
        name: trail.name,
        sport: trail.category,
      });
    } catch {
      if (officialTrailReqIdRef.current !== reqId) return;
      setRoute({
        id: trail.id,
        name: trail.name,
        sport: trail.category,
        distanceKm: trail.distanceKm,
        elevationGainM: trail.elevationGainM,
        estimatedTimeMin: trail.estimatedTimeMin,
        terrainType: `${trail.terrainBreakdown.trailPercent}% Sendero · ${trail.terrainBreakdown.trackPercent}% Pista · ${trail.terrainBreakdown.roadPercent}% Asfalto`,
        coordinates: trail.coordinates,
        elevationProfile: trail.elevationProfile,
        gpxContent: trail.gpxContent,
      });
    } finally {
      if (officialTrailReqIdRef.current === reqId) {
        setIsCalculatingRoute(false);
      }
    }
  };

  useEffect(() => {
    if (explorerMode === 'database') {
      const filtered = OFFICIAL_TRAILS_DATABASE.filter(
        (t) => dbFilter === 'all' || t.category === dbFilter
      );
      if (filtered.length > 0) {
        handleSelectOfficialTrail(filtered[0]);
      }
    }
  }, [explorerMode, dbFilter]);

  const handleDownloadGpx = () => {
    if (!route) return;
    const blob = new Blob([route.gpxContent], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${route.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}.gpx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusMessage(`Archivo GPX guardado: "${route.name}.gpx".`);
    setTimeout(() => setStatusMessage(''), 5000);
  };

  const handleSendDirectToGarmin = async () => {
    if (!route) return;
    setIsSendingGarmin(true);
    try {
      const res = await fetch('/api/garmin/send-course', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: route.name,
          sport: route.sport,
          coordinates: route.coordinates,
          elevationProfile: route.elevationProfile,
          gpxContent: route.gpxContent,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setStatusMessage(`Trayecto "${route.name}" transferido a Garmin Connect.`);
      } else {
        setStatusMessage(`Aviso Garmin: ${data.error || 'No se pudo crear el trayecto automático.'}`);
      }
    } catch {
      setStatusMessage('Error de red al conectar con el servicio de trayectos de Garmin.');
    } finally {
      setIsSendingGarmin(false);
      setTimeout(() => setStatusMessage(''), 8000);
    }
  };

  const handleProfileScrub = (clientX: number, rect: DOMRect) => {
    if (!route || route.elevationProfile.length < 2 || route.coordinates.length === 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const profIdx = Math.min(route.elevationProfile.length - 1, Math.round(ratio * (route.elevationProfile.length - 1)));
    const pt = route.elevationProfile[profIdx];
    const coordIdx = Math.min(route.coordinates.length - 1, Math.round(ratio * (route.coordinates.length - 1)));
    setHoverCoord(route.coordinates[coordIdx]);
    setHoverPointInfo({ distKm: pt.distanceKm, eleM: pt.elevationM });
  };

  const distancePresets =
    sport === 'mtb' ? [15, 25, 40, 60] :
    sport === 'cycling' ? [20, 35, 50, 80] :
    sport === 'trail' ? [8, 14, 21, 30] : [5, 8, 12, 18];

  const filteredTrails = OFFICIAL_TRAILS_DATABASE.filter(
    (t) => dbFilter === 'all' || t.category === dbFilter
  );

  const activeMapCenter: [number, number] =
    route && route.coordinates.length > 0 ? route.coordinates[0] : [userLocation.lat, userLocation.lng];

  const activeSportDisplay = route?.sport || sport;
  const visiblePresets = showAllZones ? GALICIA_PRESETS : GALICIA_PRESETS.slice(0, 4);
  const isNearXinzo = Math.abs(userLocation.lat - 42.0630) < 0.08 && Math.abs(userLocation.lng - (-7.7240)) < 0.08;

  return (
    <div className="space-y-5">
      {/* Cabecera estilo AllTrails: Título limpio + Selector segmentado de modo */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-primary">
            <Trees className="w-4 h-4" />
            <span>Rutas Off-Road, Senderos PR-G &amp; Circuitos BTT</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight mt-0.5">
            Explorar Rutas
          </h2>
        </div>

        {/* Selector de Modo en Píldora */}
        <div className="flex flex-wrap items-center p-1 bg-muted/80 rounded-full border border-border/60 gap-1 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setExplorerMode('loop')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition-all min-h-[38px] ${
              explorerMode === 'loop'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Generador</span>
          </button>
          <button
            type="button"
            onClick={() => setExplorerMode('database')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition-all min-h-[38px] ${
              explorerMode === 'database'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Senderos ({OFFICIAL_TRAILS_DATABASE.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setExplorerMode('saved')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition-all min-h-[38px] ${
              explorerMode === 'saved'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Favoritas ({savedRoutes.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setExplorerMode('heatmap')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition-all min-h-[38px] ${
              explorerMode === 'heatmap'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Heatmap</span>
          </button>
        </div>
      </div>

      {/* Banner de Feedback */}
      {statusMessage && (
        <div className="p-3.5 rounded-2xl bg-foreground text-background text-xs font-medium flex items-center justify-between gap-3 shadow-md">
          <div className="flex items-center gap-2.5">
            <Radio className="w-4 h-4 text-primary shrink-0 animate-pulse" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage('')}
            className="text-xs opacity-75 hover:opacity-100 underline underline-offset-2 shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Modo Heatmap */}
      {explorerMode === 'heatmap' && <PersonalHeatmap />}

      {/* Modo Mapa Primero + Controles Lateral/Inferior */}
      {explorerMode !== 'heatmap' && (
        <div className="grid grid-cols-1 lg:grid-cols-[430px_1fr] gap-5 items-start">
          {/* COLUMNA DE MAPA (Arriba en móvil, Derecha sticky en Desktop) */}
          <div className="order-1 lg:order-2 lg:sticky lg:top-20 space-y-4">
            <div className="relative bg-card rounded-2xl border border-border/60 p-2 shadow-sm">
              <RouteMap
                coordinates={route ? route.coordinates : []}
                center={activeMapCenter}
                sport={activeSportDisplay}
                customStart={explorerMode === 'loop' ? customStart || [userLocation.lat, userLocation.lng] : activeMapCenter}
                customViaPoints={explorerMode === 'loop' ? customViaPoints : []}
                customEnd={explorerMode === 'loop' ? customEnd : null}
                clickMode={explorerMode === 'loop' ? clickMode : 'none'}
                onMapClickPoint={handleMapClickPoint}
                onRemoveViaPoint={handleRemoveViaPoint}
                onMoveWaypoint={handleMoveWaypoint}
                highlightedClimb={highlightedClimb}
                hoverCoord={hoverCoord}
              />

              {isCalculatingRoute && (
                <div className="absolute inset-4 z-30 bg-background/60 backdrop-blur-xs flex items-center justify-center rounded-2xl pointer-events-none">
                  <div className="bg-card text-foreground border border-border/60 px-4 py-2.5 rounded-full text-xs font-semibold shadow-lg flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-primary" />
                    <span>Buscando pistas y senderos reales...</span>
                  </div>
                </div>
              )}
            </div>

            {/* Tarjeta de Ruta Activa + Acciones AllTrails */}
            <div className="bg-card rounded-2xl border border-border/60 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 space-y-4">
                {isCalculatingRoute || !route ? (
                  <div className="space-y-3">
                    <Skeleton className="h-5 w-2/3" />
                    <div className="grid grid-cols-3 gap-3">
                      <Skeleton className="h-12 rounded-xl" />
                      <Skeleton className="h-12 rounded-xl" />
                      <Skeleton className="h-12 rounded-xl" />
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-secondary text-primary border border-primary/20">
                            {activeSportDisplay === 'mtb'
                              ? 'MTB / BTT'
                              : activeSportDisplay === 'trail'
                              ? 'Trail Running'
                              : activeSportDisplay === 'cycling'
                              ? 'Carretera / Gravel'
                              : 'Running'}
                          </span>
                          <span className="text-xs text-muted-foreground font-medium">
                            {route.terrainType}
                          </span>
                        </div>
                        <h3 className="text-lg font-bold text-foreground tracking-tight flex items-center gap-2">
                          <RouteIcon className="w-4 h-4 text-primary shrink-0" />
                          <span>{route.name}</span>
                        </h3>
                      </div>

                      <button
                        type="button"
                        onClick={handleToggleSaveRoute}
                        title={isCurrentRouteSaved ? 'Quitar de Favoritas' : 'Guardar en Favoritas'}
                        className={`shrink-0 h-10 px-3.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 ${
                          isCurrentRouteSaved
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background hover:bg-accent text-foreground border-border/70'
                        }`}
                      >
                        <Bookmark className={`w-4 h-4 ${isCurrentRouteSaved ? 'fill-current' : ''}`} />
                        <span>{isCurrentRouteSaved ? 'Guardada' : 'Guardar'}</span>
                      </button>
                    </div>

                    {/* KPIs Tabulares */}
                    <div className="grid grid-cols-3 gap-3 p-3 rounded-xl bg-muted/50 border border-border/50">
                      <div>
                        <span className="text-[11px] font-medium text-muted-foreground block">Distancia</span>
                        <span className="text-lg sm:text-xl font-bold text-foreground tabular-nums">
                          {route.distanceKm} <span className="text-xs font-medium text-muted-foreground">km</span>
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-medium text-muted-foreground block">Desnivel +</span>
                        <span className="text-lg sm:text-xl font-bold text-primary tabular-nums">
                          +{route.elevationGainM} <span className="text-xs font-medium text-muted-foreground">m</span>
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-medium text-muted-foreground block">Tiempo est.</span>
                        <span className="text-lg sm:text-xl font-bold text-foreground tabular-nums">
                          {route.estimatedTimeMin} <span className="text-xs font-medium text-muted-foreground">min</span>
                        </span>
                      </div>
                    </div>

                    {/* Botones de Acción (máximo énfasis en acciones clave) */}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        onClick={handleSendDirectToGarmin}
                        disabled={isCalculatingRoute || isSendingGarmin}
                        size="pill"
                        className="text-xs"
                      >
                        {isSendingGarmin ? (
                          <RefreshCw className="w-4 h-4 animate-spin" />
                        ) : (
                          <Radio className="w-4 h-4" />
                        )}
                        <span>{isSendingGarmin ? 'Enviando...' : 'Enviar a Garmin'}</span>
                      </Button>

                      <Button
                        variant="secondary"
                        size="pill"
                        onClick={() => setIsSyncModalOpen(true)}
                        disabled={isCalculatingRoute}
                        className="text-xs"
                      >
                        <Share2 className="w-4 h-4" />
                        <span>COROS / iGPSPORT</span>
                      </Button>

                      <Button
                        variant="outline"
                        size="pill"
                        onClick={() => setIsNutritionModalOpen(true)}
                        disabled={isCalculatingRoute}
                        className="text-xs"
                      >
                        <Utensils className="w-4 h-4 text-amber-600" />
                        <span>Nutrición</span>
                      </Button>

                      <Button
                        variant="outline"
                        size="pill"
                        onClick={handleDownloadGpx}
                        disabled={isCalculatingRoute}
                        className="text-xs"
                      >
                        <Download className="w-4 h-4" />
                        <span>GPX</span>
                      </Button>
                    </div>
                  </>
                )}
              </div>

              {/* Perfil Altimétrico Interactivo Sincronizado con el Mapa */}
              {route && route.elevationProfile.length > 1 && (
                <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-border/60 bg-muted/20">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Mountain className="w-3.5 h-3.5 text-primary" />
                      Perfil de Elevación
                    </span>
                    <span className="text-xs text-muted-foreground font-medium tabular-nums">
                      {hoverPointInfo
                        ? `Km ${hoverPointInfo.distKm} · ${hoverPointInfo.eleM} m`
                        : `Mín ${Math.min(...route.elevationProfile.map((p) => p.elevationM))}m · Máx ${Math.max(...route.elevationProfile.map((p) => p.elevationM))}m`}
                    </span>
                  </div>

                  <div
                    className="h-24 w-full relative flex items-end cursor-crosshair select-none touch-none"
                    onMouseMove={(e) => handleProfileScrub(e.clientX, e.currentTarget.getBoundingClientRect())}
                    onTouchMove={(e) => {
                      if (e.touches[0]) {
                        handleProfileScrub(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
                      }
                    }}
                    onMouseLeave={() => {
                      setHoverCoord(null);
                      setHoverPointInfo(null);
                    }}
                  >
                    <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 100 40">
                      <defs>
                        <linearGradient id="eleGradAllTrails" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.38" />
                          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      <polygon
                        fill="url(#eleGradAllTrails)"
                        points={`0,40 ${route.elevationProfile
                          .map((p, idx) => {
                            const x = (idx / (route.elevationProfile.length - 1)) * 100;
                            const minEle = Math.min(...route.elevationProfile.map((pt) => pt.elevationM));
                            const maxEle = Math.max(...route.elevationProfile.map((pt) => pt.elevationM));
                            const range = Math.max(20, maxEle - minEle);
                            const y = 35 - ((p.elevationM - minEle) / range) * 26;
                            return `${x},${Math.max(5, Math.min(38, y))}`;
                          })
                          .join(' ')} 100,40`}
                      />
                      <polyline
                        fill="none"
                        stroke="var(--primary)"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={route.elevationProfile
                          .map((p, idx) => {
                            const x = (idx / (route.elevationProfile.length - 1)) * 100;
                            const minEle = Math.min(...route.elevationProfile.map((pt) => pt.elevationM));
                            const maxEle = Math.max(...route.elevationProfile.map((pt) => pt.elevationM));
                            const range = Math.max(20, maxEle - minEle);
                            const y = 35 - ((p.elevationM - minEle) / range) * 26;
                            return `${x},${Math.max(5, Math.min(38, y))}`;
                          })
                          .join(' ')}
                      />
                    </svg>
                  </div>
                  <div className="flex justify-between text-[11px] text-muted-foreground font-medium mt-1 tabular-nums">
                    <span>0 km</span>
                    <span>{(route.distanceKm / 2).toFixed(1)} km</span>
                    <span>{route.distanceKm} km</span>
                  </div>
                </div>
              )}
            </div>

            {/* Clima y ClimbPro debajo del mapa */}
            <RouteWeatherWidget
              lat={activeMapCenter[0]}
              lng={activeMapCenter[1]}
              locationName={locationLabel}
              sport={activeSportDisplay}
            />

            {route && (
              <ClimbsPreviewSection
                climbs={detectedClimbs}
                onSelectClimb={(climb) =>
                  setSelectedClimbId((prev) => (prev === climb.id ? null : climb.id))
                }
                selectedClimbId={selectedClimbId}
              />
            )}
          </div>

          {/* COLUMNA IZQUIERDA: CONTROLES, ZONAS, SENDEROS O FAVORITAS */}
          <div className="order-2 lg:order-1 space-y-4">
            {explorerMode === 'loop' && (
              <>
                {/* 1. Ubicación de Salida */}
                <div className="bg-card p-4 rounded-2xl border border-border/60 shadow-sm space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-primary" />
                      <span>{locationLabel}</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleLocateMe}
                        disabled={isLocating}
                        className="px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground text-xs font-semibold transition-all flex items-center gap-1 min-h-[36px] active:scale-95"
                      >
                        <Navigation className={`w-3.5 h-3.5 ${isLocating ? 'animate-spin' : ''}`} />
                        <span>Mi GPS</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAllZones((v) => !v)}
                        className="px-2.5 py-1.5 rounded-full border border-border/60 text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1 min-h-[36px]"
                      >
                        <span>{showAllZones ? 'Menos' : '8 Zonas'}</span>
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAllZones ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                    {visiblePresets.map((preset) => {
                      const isSelected = selectedZoneId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectZone(preset.id)}
                          className={`text-left px-3 py-2.5 rounded-xl border transition-all text-xs min-h-[44px] ${
                            isSelected
                              ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                              : 'bg-muted/40 hover:bg-muted text-foreground border-border/60'
                          }`}
                        >
                          <div className="font-semibold flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5">
                              {preset.id === 'gps' && <Navigation className="w-3.5 h-3.5" />}
                              {preset.name}
                            </span>
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </div>
                          <p className={`text-[11px] mt-0.5 line-clamp-1 ${isSelected ? 'opacity-85' : 'text-muted-foreground'}`}>
                            {preset.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Modalidad + Sector de Montaña + Distancia */}
                <div className="bg-card p-4 rounded-2xl border border-border/60 shadow-sm space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Modalidad de Terreno
                    </label>
                    <button
                      type="button"
                      onClick={() => setSeedVariant((v) => v + 1)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border/70 bg-background hover:bg-accent text-primary text-xs font-semibold transition-all min-h-[36px] active:scale-95"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Otra Dirección</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => { setSport('trail'); setDistanceKm(14); setManualDistanceInput('14'); }}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all min-h-[44px] ${
                        sport === 'trail'
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'bg-muted/50 hover:bg-muted text-foreground border border-border/60'
                      }`}
                    >
                      <Mountain className="w-4 h-4" />
                      <span>Trail Running</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => { setSport('mtb'); setDistanceKm(25); setManualDistanceInput('25'); }}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all min-h-[44px] ${
                        sport === 'mtb'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-muted/50 hover:bg-muted text-foreground border border-border/60'
                      }`}
                    >
                      <Bike className="w-4 h-4" />
                      <span>MTB / BTT</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => { setSport('cycling'); setDistanceKm(35); setManualDistanceInput('35'); }}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all min-h-[44px] ${
                        sport === 'cycling'
                          ? 'bg-sky-600 text-white shadow-xs'
                          : 'bg-muted/50 hover:bg-muted text-foreground border border-border/60'
                      }`}
                    >
                      <Bike className="w-4 h-4" />
                      <span>Carretera / Gravel</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => { setSport('running'); setDistanceKm(8); setManualDistanceInput('8'); }}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all min-h-[44px] ${
                        sport === 'running'
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'bg-muted/50 hover:bg-muted text-foreground border border-border/60'
                      }`}
                    >
                      <Footprints className="w-4 h-4" />
                      <span>Running Urbano</span>
                    </button>
                  </div>

                  {/* Macizos cercanos (cuando se sale en A Limia / Xinzo, sea preset o GPS) */}
                  {(sport === 'mtb' || sport === 'trail') && isNearXinzo && (
                    <div className="pt-3 border-t border-border/60 space-y-2">
                      <label className="block text-xs font-semibold text-muted-foreground">
                        Sierra / Macizo Priorizado
                      </label>
                      <div className="grid grid-cols-1 gap-2">
                        {XINZO_MOUNTAIN_SECTORS.map((sector, sIdx) => {
                          const isCurrentSector = seedVariant % XINZO_MOUNTAIN_SECTORS.length === sIdx;
                          return (
                            <button
                              key={sector.id}
                              type="button"
                              onClick={() => setSeedVariant(sIdx)}
                              className={`p-2.5 rounded-xl border text-left transition-all ${
                                isCurrentSector
                                  ? 'bg-secondary border-primary text-foreground ring-1 ring-primary/30'
                                  : 'bg-muted/35 hover:bg-muted/70 border-border/60 text-foreground'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-xs flex items-center gap-1.5">
                                  <Mountain className={`w-3.5 h-3.5 ${isCurrentSector ? 'text-primary' : 'text-muted-foreground'}`} />
                                  {sector.shortName}
                                </span>
                                {isCurrentSector && (
                                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary text-primary-foreground">
                                    Activo
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Distancia Objetivo & Stepper */}
                  <div className="pt-3 border-t border-border/60 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-muted-foreground">
                        Distancia Objetivo
                      </label>
                      <span className="text-sm font-bold text-foreground tabular-nums">{distanceKm} km</span>
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      {distancePresets.map((kms) => (
                        <button
                          key={kms}
                          type="button"
                          onClick={() => {
                            setDistanceKm(kms);
                            setManualDistanceInput(String(kms));
                          }}
                          className={`py-2 px-1 rounded-full text-xs font-semibold transition-all text-center min-h-[40px] ${
                            distanceKm === kms
                              ? 'bg-primary text-primary-foreground shadow-xs'
                              : 'bg-muted/60 hover:bg-muted text-foreground border border-border/60'
                          }`}
                        >
                          {kms} km
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center justify-between gap-2 p-2.5 bg-muted/40 rounded-xl border border-border/60">
                      <span className="text-xs font-semibold text-foreground pl-1">
                        Distancia manual (3–300 km)
                      </span>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const currentParsed = parseFloat(manualDistanceInput) || distanceKm;
                            const step = sport === 'cycling' ? 5 : 2;
                            const next = Math.max(3, currentParsed - step);
                            setManualDistanceInput(String(next));
                          }}
                          className="w-10 h-10 rounded-full bg-card border border-border hover:bg-accent text-foreground flex items-center justify-center transition-all active:scale-95"
                          title="Restar kilómetros"
                          aria-label="Restar kilómetros"
                        >
                          <Minus className="w-4 h-4" />
                        </button>

                        <div className="relative flex items-center">
                          <input
                            type="number"
                            min={3}
                            max={300}
                            step={1}
                            value={manualDistanceInput}
                            onChange={(e) => setManualDistanceInput(e.target.value)}
                            className="w-20 h-10 px-2 bg-card border border-border rounded-xl text-center font-bold text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-ring tabular-nums pr-7"
                            placeholder="Km"
                            aria-label="Distancia manual en kilómetros"
                          />
                          <span className="absolute right-2 text-xs font-semibold text-muted-foreground pointer-events-none">
                            km
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            const currentParsed = parseFloat(manualDistanceInput) || distanceKm;
                            const step = sport === 'cycling' ? 5 : 2;
                            const next = Math.min(300, currentParsed + step);
                            setManualDistanceInput(String(next));
                          }}
                          className="w-10 h-10 rounded-full bg-card border border-border hover:bg-accent text-foreground flex items-center justify-center transition-all active:scale-95"
                          title="Sumar kilómetros"
                          aria-label="Sumar kilómetros"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Editor Interactivo de Waypoints en el Mapa */}
                <div className="bg-card p-4 rounded-2xl border border-border/60 shadow-sm space-y-3">
                  <div>
                    <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <MousePointerClick className="w-4 h-4 text-primary" />
                      <span>Trazado a Medida Tocando el Mapa</span>
                    </span>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Activa un modo y toca el mapa para fijar puntos. Arrastra «INI» o los pasos para afinar.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setClickMode(clickMode === 'set_start' ? 'none' : 'set_start')}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold transition-all min-h-[42px] ${
                        clickMode === 'set_start'
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'bg-muted/50 hover:bg-muted text-foreground border border-border/60'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Inicio</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setClickMode(clickMode === 'add_via' ? 'none' : 'add_via')}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold transition-all min-h-[42px] ${
                        clickMode === 'add_via'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-muted/50 hover:bg-muted text-foreground border border-border/60'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Paso ({customViaPoints.length})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setClickMode(clickMode === 'set_end' ? 'none' : 'set_end')}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold transition-all min-h-[42px] ${
                        clickMode === 'set_end'
                          ? 'bg-destructive text-white shadow-xs'
                          : 'bg-muted/50 hover:bg-muted text-foreground border border-border/60'
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>{customEnd ? 'Cambiar Fin' : 'Fin Distinto'}</span>
                    </button>

                    {customEnd && (
                      <button
                        type="button"
                        onClick={() => setCustomEnd(null)}
                        className="flex items-center gap-1 px-3 py-2 rounded-full text-xs font-semibold bg-secondary text-secondary-foreground min-h-[42px]"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Hacer Circular</span>
                      </button>
                    )}

                    {customViaPoints.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCustomViaPoints((prev) => prev.slice(0, -1))}
                        className="flex items-center gap-1 px-3 py-2 rounded-full text-xs font-semibold bg-muted text-foreground border border-border/60 min-h-[42px]"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>Deshacer</span>
                      </button>
                    )}

                    {(customViaPoints.length > 0 || customEnd || customStart) && (
                      <button
                        type="button"
                        onClick={handleClearCustomWaypoints}
                        className="flex items-center gap-1 px-3 py-2 rounded-full text-xs font-semibold bg-destructive/10 text-destructive min-h-[42px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Limpiar</span>
                      </button>
                    )}
                  </div>

                  {(customStart || customViaPoints.length > 0 || customEnd) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60 text-xs">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary text-primary-foreground font-semibold">
                        INI
                      </span>
                      {customViaPoints.map((_, idx) => (
                        <React.Fragment key={`via-badge-${idx}`}>
                          <span className="text-muted-foreground">→</span>
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold">
                            <span>#{idx + 1}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveViaPoint(idx)}
                              className="hover:text-destructive"
                              aria-label={`Eliminar paso ${idx + 1}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        </React.Fragment>
                      ))}
                      <span className="text-muted-foreground">→</span>
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-semibold ${customEnd ? 'bg-destructive text-white' : 'bg-muted text-foreground'}`}>
                        {customEnd ? 'FIN' : 'Circular'}
                      </span>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* MODO BASE OFICIAL DE SENDEROS */}
            {explorerMode === 'database' && (
              <div className="bg-card p-4 rounded-2xl border border-border/60 shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Database className="w-4 h-4 text-primary" />
                    <span>Catálogo PR-G &amp; BTT</span>
                  </h3>
                  <div className="flex items-center gap-1.5">
                    {(['all', 'mtb', 'trail'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setDbFilter(cat)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all min-h-[36px] ${
                          dbFilter === cat
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {cat === 'all' ? 'Todas' : cat === 'mtb' ? 'BTT' : 'Trail'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
                  {filteredTrails.map((trail) => {
                    const isSelected = selectedTrailId === trail.id;
                    const isMtb = trail.category === 'mtb';
                    return (
                      <div
                        key={trail.id}
                        onClick={() => handleSelectOfficialTrail(trail)}
                        className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-3 ${
                          isSelected
                            ? 'bg-secondary/60 border-primary ring-1 ring-primary/30 shadow-xs'
                            : 'bg-background/60 hover:bg-muted/50 border-border/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                            isMtb
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                              : 'bg-secondary text-primary border-primary/25'
                          }`}>
                            {trail.codePRG || (isMtb ? 'BTT Oficial' : 'Trail')}
                          </span>
                          <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-card border border-border/60 text-muted-foreground">
                            {trail.difficulty}
                          </span>
                        </div>

                        <div>
                          <h4 className="text-sm font-bold text-foreground leading-snug">{trail.name}</h4>
                          <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{trail.description}</p>
                        </div>

                        <div className="flex items-center justify-between text-xs tabular-nums font-semibold text-foreground pt-1">
                          <span>{trail.distanceKm} km</span>
                          <span className="text-primary">+{trail.elevationGainM} m</span>
                          <span className="text-muted-foreground">{trail.estimatedTimeMin} min</span>
                        </div>

                        <div className="space-y-1">
                          <div className="w-full bg-muted rounded-full h-1.5 flex overflow-hidden">
                            <div style={{ width: `${trail.terrainBreakdown.trailPercent}%` }} className="bg-primary h-full" />
                            <div style={{ width: `${trail.terrainBreakdown.trackPercent}%` }} className="bg-amber-500 h-full" />
                            <div style={{ width: `${trail.terrainBreakdown.roadPercent}%` }} className="bg-slate-400 h-full" />
                          </div>
                          <div className="flex justify-between text-[11px] text-muted-foreground">
                            <span>{trail.terrainBreakdown.trailPercent}% Senda</span>
                            <span>{trail.terrainBreakdown.trackPercent}% Pista</span>
                            <span>{trail.terrainBreakdown.roadPercent}% Asfalto</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* MODO RUTAS FAVORITAS GUARDADAS */}
            {explorerMode === 'saved' && (
              <div className="bg-card p-4 rounded-2xl border border-border/60 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Bookmark className="w-4 h-4 text-primary" />
                    <span>Mis Rutas Favoritas</span>
                  </h3>
                  <span className="text-xs text-muted-foreground tabular-nums">{savedRoutes.length} guardadas</span>
                </div>

                {savedRoutes.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-muted/40 border border-dashed border-border text-center space-y-3">
                    <div className="w-12 h-12 rounded-full bg-secondary text-primary flex items-center justify-center mx-auto">
                      <Bookmark className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">Aún no tienes rutas guardadas</p>
                      <p className="text-xs text-muted-foreground">
                        Pulsa «Guardar» en cualquier ruta generada o de montaña para tenerla siempre a mano.
                      </p>
                    </div>
                    <Button size="pill" variant="secondary" onClick={() => setExplorerMode('loop')} className="text-xs">
                      Explorar Rutas
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[650px] overflow-y-auto pr-1">
                    {savedRoutes.map((sr) => (
                      <div
                        key={sr.id}
                        className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                          route?.id === sr.id
                            ? 'bg-secondary/60 border-primary'
                            : 'bg-background/60 hover:bg-muted/50 border-border/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleLoadSavedRoute(sr)}
                          className="text-left flex-1 min-w-0"
                        >
                          <p className="text-sm font-semibold text-foreground truncate">{sr.name}</p>
                          <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
                            {sr.distanceKm} km · +{sr.elevationGainM} m · {sr.estimatedTimeMin} min
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => persistSavedRoutes(savedRoutes.filter((r) => r.id !== sr.id))}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
                          title="Eliminar de Favoritas"
                          aria-label="Eliminar ruta guardada"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {route && (
        <DeviceSyncModal
          isOpen={isSyncModalOpen}
          onClose={() => setIsSyncModalOpen(false)}
          trackName={route.name}
          sport={activeSportDisplay}
          gpxContent={route.gpxContent}
          coordinates={route.coordinates}
          elevationProfile={route.elevationProfile}
          onGarminSent={(msg) => setStatusMessage(msg)}
        />
      )}

      {route && (
        <RouteNutritionPlannerModal
          isOpen={isNutritionModalOpen}
          onClose={() => setIsNutritionModalOpen(false)}
          route={route}
          sport={activeSportDisplay}
          onSuccessGarmin={(msg) => setStatusMessage(msg)}
        />
      )}
    </div>
  );
}
