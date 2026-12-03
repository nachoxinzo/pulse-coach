'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { DeviceSyncModal } from './DeviceSyncModal';
import { GpxToolModal } from './GpxToolModal';
import { FuelingCalculatorModal } from './FuelingCalculatorModal';
import { PopularEvent, SportType, BiometricMetrics } from '@/types';
import { shareTrackToDevice } from '@/lib/device-share';
import { haversineKm, normalizeText, resolveLocationCoords } from '@/lib/spain-geo';
import {
  Trophy,
  Search,
  MapPin,
  Calendar,
  ExternalLink,
  Sparkles,
  Target,
  Bike,
  Footprints,
  Mountain,
  CheckCircle2,
  Download,
  Map as MapIcon,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Share2,
  Watch,
  Upload,
  Compass,
  Check,
  Utensils,
  Navigation,
  Plus,
  Trash2,
  X,
  Route as RouteIcon,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

const RouteMap = dynamic(() => import('./RouteMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-64 rounded-2xl bg-card border border-border/60 p-4 flex flex-col justify-center gap-3">
      <Skeleton className="h-5 w-40 mx-auto" />
      <Skeleton className="h-44 w-full rounded-xl" />
    </div>
  ),
});

interface EventsExplorerProps {
  metrics: BiometricMetrics;
  onSetTargetEvent?: (event: PopularEvent) => void;
  isAuthenticated?: boolean;
  onPracticeRoute?: (sport: SportType, distanceKm: number) => void;
}

interface EventTrackPayload {
  coordinates: [number, number][];
  elevationProfile: { distanceKm: number; elevationM: number }[];
  gpxContent: string;
}

interface SearchCenter {
  lat: number;
  lng: number;
  label: string;
}

const QUICK_CENTERS: SearchCenter[] = [
  { lat: 42.0635, lng: -7.7244, label: 'Xinzo de Limia (Ourense)' },
  { lat: 42.3358, lng: -7.8639, label: 'Ourense Capital' },
  { lat: 42.2406, lng: -8.7207, label: 'Vigo (Pontevedra)' },
  { lat: 42.8782, lng: -8.5448, label: 'Santiago de Compostela' },
  { lat: 43.0097, lng: -7.5568, label: 'Lugo' },
];

const RADIUS_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 25, label: '≤ 25 km' },
  { value: 50, label: '≤ 50 km' },
  { value: 100, label: '≤ 100 km' },
  { value: 200, label: '≤ 200 km' },
  { value: 1000, label: 'Toda España' },
];

const DEMO_CUSTOM_EVENTS_KEY = 'pulse_demo_custom_events_v1';

type DateHorizonPreset = '1m' | '3m' | '6m' | '12m' | 'custom';

const DATE_HORIZON_OPTIONS: Array<{ id: DateHorizonPreset; label: string; days?: number }> = [
  { id: '1m', label: '30 días', days: 30 },
  { id: '3m', label: '3 meses', days: 90 },
  { id: '6m', label: '6 meses', days: 180 },
  { id: '12m', label: '12 meses', days: 365 },
  { id: 'custom', label: 'Personalizado' },
];

const CALENDAR_MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const CALENDAR_MONTH_ABBR = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function addDaysToIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function getSportDotColor(sport: SportType): string {
  switch (sport) {
    case 'mtb':
      return '#EA580C';
    case 'trail':
      return '#15803D';
    case 'cycling':
      return '#0284C7';
    default:
      return '#4F46E5';
  }
}

export function EventsExplorer({
  metrics,
  onSetTargetEvent,
  isAuthenticated = false,
  onPracticeRoute,
}: EventsExplorerProps) {
  const [center, setCenter] = useState<SearchCenter>(QUICK_CENTERS[0]);
  const [cityInput, setCityInput] = useState<string>('');
  const [isLocating, setIsLocating] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSport, setSelectedSport] = useState<SportType | 'all'>('all');
  const [maxDistanceKm, setMaxDistanceKm] = useState<number>(100);
  const [includePast, setIncludePast] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<'distance' | 'date' | 'fit'>('distance');

  // Calendario y ventana temporal de búsqueda
  const [datePreset, setDatePreset] = useState<DateHorizonPreset>('12m');
  const [fromDate, setFromDate] = useState<string>(() => addDaysToIso(0));
  const [toDate, setToDate] = useState<string>(() => addDaysToIso(365));
  const [isCalendarOpen, setIsCalendarOpen] = useState<boolean>(true);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedCalendarMonth, setSelectedCalendarMonth] = useState<string | null>(null);
  const [selectedCalendarDay, setSelectedCalendarDay] = useState<string | null>(null);

  const [rawEvents, setRawEvents] = useState<PopularEvent[]>([]);
  const [activeSources, setActiveSources] = useState<string[]>([]);
  const [isLoadingEvents, setIsLoadingEvents] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const [selectedTargetEventId, setSelectedTargetEventId] = useState<string>('');
  const [previewEventId, setPreviewEventId] = useState<string | null>(null);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [sendingGarminId, setSendingGarminId] = useState<string | null>(null);
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const [loadedTracks, setLoadedTracks] = useState<Record<string, EventTrackPayload>>({});

  const [statusMessage, setStatusMessage] = useState<string>('');
  const [syncModalEvent, setSyncModalEvent] = useState<PopularEvent | null>(null);
  const [fuelingEvent, setFuelingEvent] = useState<PopularEvent | null>(null);
  const [isGpxToolOpen, setIsGpxToolOpen] = useState(false);

  // Modal Añadir mi carrera
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [isSavingCustom, setIsSavingCustom] = useState<boolean>(false);
  const [customFormError, setCustomFormError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newSport, setNewSport] = useState<'running' | 'trail' | 'cycling' | 'mtb'>('trail');
  const [newDate, setNewDate] = useState(() => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  const [newLocation, setNewLocation] = useState('Xinzo de Limia (Ourense)');
  const [newDistanceKm, setNewDistanceKm] = useState('15');
  const [newElevationM, setNewElevationM] = useState('450');
  const [newUrl, setNewUrl] = useState('');
  const [newGpxContent, setNewGpxContent] = useState('');
  const [newGpxFileName, setNewGpxFileName] = useState('');

  const showToast = useCallback((msg: string, ms: number = 5000) => {
    setStatusMessage(msg);
    setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? '' : curr));
    }, ms);
  }, []);

  // Consulta al buscador vivo del servidor
  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingEvents(true);
    setLoadError(null);

    const qs = new URLSearchParams({
      lat: String(center.lat),
      lng: String(center.lng),
      label: center.label,
      radiusKm: String(maxDistanceKm),
      includePast: String(includePast),
      fromDate,
      toDate,
      vo2Max: String(metrics.vo2Max || 45),
      acwr: String(metrics.acwr || 1.0),
      readiness: String(metrics.trainingReadiness || 70),
    });

    fetch(`/api/events/search?${qs.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('Error cargando eventos');
        return res.json();
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        let eventsList: PopularEvent[] = Array.isArray(data?.events) ? data.events : [];

        // En modo demo, combinar carreras locales guardadas en localStorage
        if (!isAuthenticated && typeof window !== 'undefined') {
          try {
            const rawLocal = window.localStorage.getItem(DEMO_CUSTOM_EVENTS_KEY);
            if (rawLocal) {
              const localArr = JSON.parse(rawLocal) as PopularEvent[];
              const recomputedLocal = localArr.map((ev) => ({
                ...ev,
                distanceFromUserKm:
                  typeof ev.lat === 'number' && typeof ev.lng === 'number'
                    ? haversineKm(center.lat, center.lng, ev.lat, ev.lng)
                    : ev.distanceFromUserKm,
              }));
              eventsList = [...recomputedLocal, ...eventsList];
            }
          } catch {
            // ignorar almacenamiento local corrupto
          }
        }

        setRawEvents(eventsList);
        setActiveSources(Array.isArray(data?.sources) ? data.sources : []);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.warn('Events search fallback:', err?.message);
        setLoadError('No se pudo actualizar el calendario externo en este momento.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingEvents(false);
        }
      });

    return () => controller.abort();
  }, [
    center.lat,
    center.lng,
    center.label,
    maxDistanceKm,
    includePast,
    fromDate,
    toDate,
    metrics.vo2Max,
    metrics.acwr,
    metrics.trainingReadiness,
    isAuthenticated,
    reloadNonce,
  ]);

  const handleSelectDatePreset = (preset: DateHorizonPreset) => {
    setDatePreset(preset);
    setSelectedCalendarDay(null);
    setSelectedCalendarMonth(null);
    const opt = DATE_HORIZON_OPTIONS.find((o) => o.id === preset);
    if (opt?.days) {
      const startIso = addDaysToIso(0);
      const endIso = addDaysToIso(opt.days);
      setFromDate(startIso);
      setToDate(endIso);
    }
  };

  // Filtrado base reactivo (radio, deporte y búsqueda sin tildes) para alimentar el calendario y los resúmenes mensuales
  const baseFilteredEvents = useMemo(() => {
    const normQ = normalizeText(searchQuery);
    return rawEvents.filter((event) => {
      if (selectedSport !== 'all' && event.sport !== selectedSport) return false;
      if (
        maxDistanceKm < 500 &&
        event.source !== 'custom_user' &&
        event.source !== 'garmin_calendar' &&
        event.distanceFromUserKm > maxDistanceKm
      ) {
        return false;
      }
      if (!normQ) return true;
      const haystack = normalizeText(
        `${event.name} ${event.location} ${event.description} ${event.platformName}`
      );
      return haystack.includes(normQ);
    });
  }, [rawEvents, searchQuery, selectedSport, maxDistanceKm]);

  // Resumen por mes para salto rápido en el calendario
  const monthSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of baseFilteredEvents) {
      const ym = ev.isoDate ? ev.isoDate.slice(0, 7) : '';
      if (/^\d{4}-\d{2}$/.test(ym)) {
        counts.set(ym, (counts.get(ym) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([ym, count]) => {
        const [y, m] = ym.split('-');
        const mIdx = Math.max(0, Math.min(11, parseInt(m, 10) - 1));
        return { ym, year: parseInt(y, 10), monthIdx: mIdx, label: `${CALENDAR_MONTH_ABBR[mIdx]} ${y}`, count };
      });
  }, [baseFilteredEvents]);

  const calendarEventsByDay = useMemo(() => {
    const byDay = new Map<string, PopularEvent[]>();
    for (const ev of baseFilteredEvents) {
      if (!ev.isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(ev.isoDate)) continue;
      const arr = byDay.get(ev.isoDate) || [];
      arr.push(ev);
      byDay.set(ev.isoDate, arr);
    }
    return byDay;
  }, [baseFilteredEvents]);

  const calendarGridDays = useMemo(() => {
    const { year, month } = calendarMonth;
    const firstDayOfMonth = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // Lunes = 0 .. Domingo = 6
    const startOffset = (firstDayOfMonth.getDay() + 6) % 7;
    const cells: Array<{ iso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ iso: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, dayNum: d });
    }
    return cells;
  }, [calendarMonth]);

  // Filtrado final aplicando día o mes seleccionado en el calendario y ordenación
  const filteredEvents = useMemo(() => {
    const list = baseFilteredEvents.filter((event) => {
      if (selectedCalendarDay) {
        return event.isoDate === selectedCalendarDay;
      }
      if (selectedCalendarMonth) {
        return event.isoDate?.startsWith(selectedCalendarMonth);
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'date') {
      sorted.sort((a, b) => (a.isoDate || '9999-12-31').localeCompare(b.isoDate || '9999-12-31'));
    } else if (sortBy === 'fit') {
      sorted.sort((a, b) => b.coachFitScore - a.coachFitScore);
    } else {
      sorted.sort((a, b) => {
        if (a.distanceFromUserKm !== b.distanceFromUserKm) {
          return a.distanceFromUserKm - b.distanceFromUserKm;
        }
        return (a.isoDate || '9999-12-31').localeCompare(b.isoDate || '9999-12-31');
      });
    }
    return sorted;
  }, [baseFilteredEvents, selectedCalendarDay, selectedCalendarMonth, sortBy]);

  // Sugerencias Top del Coach entre eventos próximos (dentro del radio)
  const coachTopSuggestions = useMemo(() => {
    const upcoming = rawEvents.filter((e) => !e.isPast);
    const pool = upcoming.length > 0 ? upcoming : rawEvents;
    return [...pool].sort((a, b) => b.coachFitScore - a.coachFitScore).slice(0, 2);
  }, [rawEvents]);

  const handleUseGps = () => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      showToast('Tu navegador no soporta geolocalización GPS.', 4500);
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCenter({
          lat: Number(pos.coords.latitude.toFixed(4)),
          lng: Number(pos.coords.longitude.toFixed(4)),
          label: `Mi GPS (${pos.coords.latitude.toFixed(2)}, ${pos.coords.longitude.toFixed(2)})`,
        });
        setIsLocating(false);
        showToast('Ubicación GPS actualizada. Recalculando carreras cercanas...');
      },
      () => {
        setIsLocating(false);
        showToast('No pudimos acceder a tu GPS. Prueba escribiendo tu municipio o provincia.', 5000);
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  };

  const handleCitySearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = cityInput.trim();
    if (!query) return;
    setIsLocating(true);
    try {
      const qs = new URLSearchParams({
        city: query,
        radiusKm: String(maxDistanceKm),
        includePast: String(includePast),
        vo2Max: String(metrics.vo2Max || 45),
        acwr: String(metrics.acwr || 1.0),
      });
      const res = await fetch(`/api/events/search?${qs.toString()}`);
      const data = await res.json();
      if (data?.center && Number.isFinite(data.center.lat) && Number.isFinite(data.center.lng)) {
        setCenter({
          lat: data.center.lat,
          lng: data.center.lng,
          label: data.center.label || query,
        });
        setCityInput('');
        showToast(`Buscando carreras en un radio de ${maxDistanceKm >= 500 ? 'toda España' : `${maxDistanceKm} km`} desde ${data.center.label}.`);
      } else {
        showToast(`No encontramos "${query}". Prueba con otra localidad o provincia.`);
      }
    } catch {
      showToast('Error geocodificando esa localidad.');
    } finally {
      setIsLocating(false);
    }
  };

  const ensureEventTrack = async (event: PopularEvent): Promise<EventTrackPayload | null> => {
    if (event.coordinates && event.coordinates.length > 1 && event.gpxContent) {
      return {
        coordinates: event.coordinates,
        elevationProfile: event.elevationProfile || [],
        gpxContent: event.gpxContent,
      };
    }

    if (loadedTracks[event.id]) {
      return loadedTracks[event.id];
    }

    if (!event.hasGpxTrack) {
      return null;
    }

    setLoadingTrackId(event.id);
    try {
      const res = await fetch(`/api/events/track/${encodeURIComponent(event.id)}`);
      const data = await res.json();
      if (data?.success && Array.isArray(data.coordinates) && data.coordinates.length > 1) {
        const payload: EventTrackPayload = {
          coordinates: data.coordinates,
          elevationProfile: Array.isArray(data.elevationProfile) ? data.elevationProfile : [],
          gpxContent: String(data.gpxContent || ''),
        };
        setLoadedTracks((prev) => ({ ...prev, [event.id]: payload }));
        return payload;
      }
      return null;
    } catch {
      return null;
    } finally {
      setLoadingTrackId(null);
    }
  };

  const handleTogglePreview = async (event: PopularEvent) => {
    if (previewEventId === event.id) {
      setPreviewEventId(null);
      return;
    }
    const track = await ensureEventTrack(event);
    if (!track) {
      showToast('Este evento aún no tiene track GPX cargado; puedes abrir su web oficial o generar una ruta similar.');
      return;
    }
    setPreviewEventId(event.id);
  };

  const handleChooseTarget = (event: PopularEvent) => {
    setSelectedTargetEventId(event.id);
    if (onSetTargetEvent) {
      onSetTargetEvent(event);
    }
    showToast(`Objetivo fijado: tu Coach adaptará tus sesiones hacia "${event.name}" (${event.dateStr}).`);
  };

  const handleSendDirectToGarmin = async (event: PopularEvent) => {
    setSendingGarminId(event.id);
    try {
      const track = await ensureEventTrack(event);
      if (!track) {
        showToast('Esta prueba no tiene GPX oficial todavía para enviar al reloj.');
        return;
      }
      const res = await fetch('/api/garmin/send-course', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: event.name,
          sport: event.sport,
          coordinates: track.coordinates,
          elevationProfile: track.elevationProfile,
          gpxContent: track.gpxContent,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showToast(`"${event.name}" enviado a tu Garmin Connect (Navegación > Trayectos).`, 7000);
      } else {
        showToast(`Aviso: ${data.error || 'No se pudo enviar automáticamente a Garmin.'}`, 7000);
      }
    } catch {
      showToast('Error de conexión al enviar el trayecto a Garmin.', 6000);
    } finally {
      setSendingGarminId(null);
    }
  };

  const handleDownloadGpx = async (event: PopularEvent) => {
    const track = await ensureEventTrack(event);
    if (!track?.gpxContent) {
      showToast('Esta prueba no dispone de archivo GPX descargable.');
      return;
    }
    const blob = new Blob([track.gpxContent], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `track_${event.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}.gpx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Track GPX descargado para Strava / Garmin (${event.name}).`);
  };

  const handleShareCorosIgpsport = async (event: PopularEvent) => {
    const track = await ensureEventTrack(event);
    if (!track?.gpxContent) {
      showToast('Esta prueba no dispone de GPX oficial para compartir.');
      return;
    }
    const hydrated: PopularEvent = { ...event, ...track };
    const res = await shareTrackToDevice({
      name: hydrated.name,
      gpxContent: hydrated.gpxContent,
      sport: hydrated.sport,
    });
    if (res.method === 'native_share') {
      showToast(res.message, 6000);
    } else {
      setSyncModalEvent(hydrated);
    }
  };

  const handleCustomGpxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.8 * 1024 * 1024) {
      setCustomFormError('El archivo GPX no puede superar 1,8 MB.');
      return;
    }
    try {
      const text = await file.text();
      setNewGpxContent(text);
      setNewGpxFileName(file.name);
      setCustomFormError(null);
    } catch {
      setCustomFormError('No se pudo leer el archivo GPX.');
    }
  };

  const handleCreateCustomEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomFormError(null);
    const distNum = parseFloat(newDistanceKm);
    const elevNum = newElevationM ? parseInt(newElevationM, 10) : undefined;
    if (!newName.trim() || !newDate || !newLocation.trim() || !Number.isFinite(distNum) || distNum < 0.5) {
      setCustomFormError('Completa nombre, fecha, localidad y una distancia válida.');
      return;
    }

    setIsSavingCustom(true);
    try {
      if (isAuthenticated) {
        const res = await fetch('/api/events/custom', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: newName.trim(),
            sport: newSport,
            isoDate: newDate,
            location: newLocation.trim(),
            distanceKm: distNum,
            elevationGainM: Number.isFinite(elevNum) ? elevNum : undefined,
            registrationUrl: newUrl.trim() || undefined,
            gpxContent: newGpxContent || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setCustomFormError(data.error || 'No se pudo guardar la carrera.');
          return;
        }
      } else if (typeof window !== 'undefined') {
        const localCoords = resolveLocationCoords(newLocation, 'ourense');
        const distFromUser = haversineKm(center.lat, center.lng, localCoords.lat, localCoords.lng);
        const monthIdx = Math.max(0, Math.min(11, parseInt(newDate.slice(5, 7), 10) - 1));
        const MONTHS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
        const localEvent: PopularEvent = {
          id: `custom-demo-${Date.now()}`,
          name: newName.trim(),
          sport: newSport,
          isoDate: newDate,
          dateStr: newDate,
          month: MONTHS[monthIdx],
          day: newDate.slice(8, 10),
          location: newLocation.trim(),
          lat: localCoords.lat,
          lng: localCoords.lng,
          distanceFromUserKm: distFromUser,
          distances: [`${distNum} km`],
          elevationGainM: elevNum,
          difficulty: distNum >= 35 ? 'Exigente' : distNum >= 12 ? 'Media' : 'Iniciación',
          status: 'Inscripciones Abiertas',
          platformName: 'Mi Carrera (Demo)',
          registrationUrl: newUrl.trim() || undefined,
          coachFitScore: 88,
          coachFitRationale: `Carrera personalizada añadida en ${newLocation.trim()} (${distNum} km).`,
          description: `Carrera personalizada para ${newLocation.trim()}.`,
          targetPreparationWeeks: Math.max(4, Math.round(distNum / 5)),
          officialDistanceKm: distNum,
          coordinates: [],
          elevationProfile: [],
          gpxContent: newGpxContent || '',
          source: 'custom_user',
          hasGpxTrack: Boolean(newGpxContent),
        };
        const existing = JSON.parse(window.localStorage.getItem(DEMO_CUSTOM_EVENTS_KEY) || '[]');
        window.localStorage.setItem(DEMO_CUSTOM_EVENTS_KEY, JSON.stringify([localEvent, ...existing]));
      }

      setIsAddModalOpen(false);
      setNewName('');
      setNewUrl('');
      setNewGpxContent('');
      setNewGpxFileName('');
      setReloadNonce((n) => n + 1);
      showToast('Carrera añadida a tu radar y al planificador del Coach.');
    } catch {
      setCustomFormError('Error de red al guardar la carrera.');
    } finally {
      setIsSavingCustom(false);
    }
  };

  const handleDeleteCustomEvent = async (eventId: string) => {
    try {
      if (isAuthenticated) {
        const res = await fetch(`/api/events/custom?id=${encodeURIComponent(eventId)}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          showToast('No se pudo eliminar esa carrera.');
          return;
        }
      } else if (typeof window !== 'undefined') {
        const existing = JSON.parse(window.localStorage.getItem(DEMO_CUSTOM_EVENTS_KEY) || '[]') as PopularEvent[];
        window.localStorage.setItem(
          DEMO_CUSTOM_EVENTS_KEY,
          JSON.stringify(existing.filter((e) => e.id !== eventId))
        );
      }
      setRawEvents((prev) => prev.filter((e) => e.id !== eventId));
      showToast('Carrera eliminada de tu calendario.');
    } catch {
      showToast('Error al eliminar la carrera.');
    }
  };

  const getSportBadge = (sport: SportType) => {
    switch (sport) {
      case 'mtb':
        return { label: 'BTT / MTB', icon: Bike, bg: 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800' };
      case 'trail':
        return { label: 'Trail Running', icon: Mountain, bg: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800' };
      case 'cycling':
        return { label: 'Ciclismo / Fondo', icon: Bike, bg: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800' };
      default:
        return { label: 'Running Asfalto', icon: Footprints, bg: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800' };
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabecera Principal */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/70 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-2.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-800 flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              Calendario en Vivo & Tracks GPX
            </span>
            <span className="text-xs text-muted-foreground font-medium flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-primary" />
              {center.label} ({maxDistanceKm >= 500 ? 'Toda España' : `radio ${maxDistanceKm} km`})
            </span>
          </div>
          <h2 className="text-xl font-bold text-foreground tracking-tight mt-1.5">
            Buscador de Eventos Cercanos
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Pruebas reales cerca de tu ubicación, tu calendario de Garmin y rutas GPX verificadas en un solo radar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="min-h-[44px] flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-xs transition-all active:scale-[0.98]"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Añadir mi carrera</span>
          </button>

          <button
            type="button"
            onClick={() => setIsGpxToolOpen(true)}
            className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-secondary hover:bg-accent text-foreground border border-border text-xs font-semibold transition-all active:scale-[0.98]"
          >
            <Upload className="w-4 h-4" />
            <span>Importar GPX</span>
          </button>
        </div>
      </div>

      {/* Notificación de Acción */}
      {statusMessage && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center justify-between gap-2.5 text-xs text-emerald-900 dark:text-emerald-200 font-semibold animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage('')}
            className="text-emerald-700 dark:text-emerald-300 hover:underline shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* SUGERENCIAS DESTACADAS DEL COACH SEGÚN TU FORMA FÍSICA REAL */}
      {coachTopSuggestions.length > 0 && (
        <div className="bg-linear-to-r from-[#14221B] via-[#1B3327] to-[#1F4E35] text-white rounded-2xl p-5 sm:p-6 shadow-sm border border-[#2C5A41] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/30">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                Top Afinidad del Coach
              </span>
              <span className="text-xs text-emerald-100/80 font-medium">
                Calculado con tu VO2máx Garmin ({metrics.vo2Max}) y ACWR ({metrics.acwr})
              </span>
            </div>
            <span className="text-xs font-semibold text-emerald-200">
              Recomendación Dinámica
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {coachTopSuggestions.map((event) => {
              const badge = getSportBadge(event.sport);
              const isTarget = selectedTargetEventId === event.id;
              const hydratedEvent: PopularEvent = loadedTracks[event.id]
                ? { ...event, ...loadedTracks[event.id] }
                : event;

              return (
                <div
                  key={`top-${event.id}`}
                  className="bg-white/10 backdrop-blur-xs rounded-xl p-4 border border-white/15 flex flex-col justify-between hover:bg-white/15 transition-all"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-white/15 text-white">
                        {badge.label} · {event.dateStr}
                      </span>
                      <span className="text-xs font-black text-amber-300 tabular-nums">
                        {event.coachFitScore}% Match Físico
                      </span>
                    </div>

                    <h3 className="font-bold text-base text-white">{event.name}</h3>
                    <p className="text-xs text-emerald-100/85 mt-1 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                      <span>{event.location}</span>
                      <span className="text-emerald-200 font-semibold">
                        · {event.distanceFromUserKm <= 2 ? 'En tu zona' : `A ${event.distanceFromUserKm} km`}
                      </span>
                    </p>

                    <div className="mt-3 p-2.5 rounded-lg bg-black/25 text-xs text-slate-100 leading-relaxed border border-white/10">
                      <strong className="text-amber-300">Por qué te encaja: </strong>
                      {event.coachFitRationale}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {event.hasGpxTrack ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSendDirectToGarmin(hydratedEvent)}
                            disabled={sendingGarminId === event.id}
                            className="min-h-[38px] flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-900 text-white text-xs font-bold transition-all border border-white/15 disabled:opacity-50"
                          >
                            <Watch className="w-3.5 h-3.5 text-cyan-300" />
                            <span>{sendingGarminId === event.id ? '...' : 'Garmin'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadGpx(hydratedEvent)}
                            className="min-h-[38px] flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-all"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>GPX</span>
                          </button>
                        </>
                      ) : (
                        event.registrationUrl && (
                          <a
                            href={event.registrationUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-all"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Ver en {event.platformName}</span>
                          </a>
                        )
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleChooseTarget(event)}
                      className={`min-h-[40px] px-3.5 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${
                        isTarget
                          ? 'bg-emerald-400 text-slate-950'
                          : 'bg-white text-slate-900 hover:bg-emerald-50'
                      }`}
                    >
                      {isTarget && <Check className="w-3.5 h-3.5" />}
                      <span>{isTarget ? 'Reto Fijado' : 'Fijar como Reto'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PANEL DE UBICACIÓN GPS / MUNICIPIO + RADIO (100 KM POR DEFECTO) + FILTROS */}
      <div className="bg-card p-4 sm:p-5 rounded-2xl border border-border/70 shadow-sm space-y-4">
        {/* Ubicación de búsqueda */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          <button
            type="button"
            onClick={handleUseGps}
            disabled={isLocating}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold flex items-center justify-center gap-2 shrink-0 transition-all active:scale-[0.98] disabled:opacity-60"
          >
            {isLocating ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Navigation className="w-4 h-4" />
            )}
            <span>Usar mi GPS</span>
          </button>

          <form onSubmit={handleCitySearchSubmit} className="flex-1 flex items-center gap-2">
            <div className="relative flex-1">
              <MapPin className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={cityInput}
                onChange={(e) => setCityInput(e.target.value)}
                placeholder="Cambiar ciudad o municipio (ej. Ourense, Vigo, Santiago, Madrid)..."
                className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-xl border border-border bg-background text-base sm:text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <Button type="submit" variant="secondary" size="touch" disabled={isLocating || !cityInput.trim()}>
              Buscar zona
            </Button>
          </form>
        </div>

        {/* Presets rápidos de ciudad */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-semibold text-muted-foreground mr-1">Zonas rápidas:</span>
          {QUICK_CENTERS.map((qc) => {
            const active = center.label === qc.label;
            return (
              <button
                key={qc.label}
                type="button"
                onClick={() => {
                  setCenter(qc);
                  setSelectedCalendarDay(null);
                  setSelectedCalendarMonth(null);
                }}
                className={`min-h-[36px] px-3 py-1 rounded-full text-xs font-semibold transition-all border ${
                  active
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted/60 hover:bg-muted text-foreground border-border/60'
                }`}
              >
                {qc.label.split(' (')[0]}
              </button>
            );
          })}
        </div>

        {/* Buscador instantáneo por texto */}
        <div className="relative">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filtrar pruebas por nombre, localidad o tipo (admite búsqueda sin tildes, ej. Xures, Trasmiras)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-border bg-background text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        {/* Filtros de deporte y radio (100 km por defecto) */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'all', label: `Todos (${filteredEvents.length})`, icon: null },
                { id: 'trail', label: 'Trail Running', icon: Mountain },
                { id: 'mtb', label: 'BTT / MTB', icon: Bike },
                { id: 'cycling', label: 'Ciclismo / Fondo', icon: Bike },
                { id: 'running', label: 'Running Asfalto', icon: Footprints },
              ] as const
            ).map((pill) => {
              const Icon = pill.icon;
              const active = selectedSport === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setSelectedSport(pill.id)}
                  className={`min-h-[42px] flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold transition-all border ${
                    active
                      ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                      : 'bg-muted/50 hover:bg-muted text-foreground border-border/70'
                  }`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5" />}
                  <span>{pill.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            <span className="text-muted-foreground font-semibold mr-1">Radio:</span>
            {RADIUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setMaxDistanceKm(opt.value)}
                className={`min-h-[38px] px-3 py-1.5 rounded-full text-xs font-bold transition-all border ${
                  maxDistanceKm === opt.value
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted/50 text-foreground border-border/70 hover:bg-muted'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Ordenación, archivo GPX y fuentes activas */}
        <div className="pt-2 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground font-semibold mr-1">Ordenar:</span>
            {(
              [
                { id: 'distance', label: 'Más cercanos' },
                { id: 'date', label: 'Próxima fecha' },
                { id: 'fit', label: 'Mejor Match' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortBy(s.id)}
                className={`min-h-[34px] px-3 py-1 rounded-full font-semibold transition-all ${
                  sortBy === s.id
                    ? 'bg-secondary text-primary border border-primary/30'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                {s.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setIncludePast((p) => !p)}
              className={`min-h-[34px] px-3 py-1 rounded-full font-semibold border transition-all ${
                includePast
                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                  : 'bg-muted/40 text-muted-foreground border-border/60 hover:bg-muted'
              }`}
            >
              {includePast ? 'Mostrando archivo GPX / pasados' : 'Incluir archivo GPX / pasados'}
            </button>
          </div>

          <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
            <span>Fuentes:</span>
            {activeSources.length > 0 ? (
              activeSources.map((src) => (
                <span key={src} className="px-2 py-0.5 rounded-full bg-muted text-foreground font-medium">
                  {src}
                </span>
              ))
            ) : (
              <span>Consultando portales...</span>
            )}
          </div>
        </div>
      </div>

      {/* CALENDARIO DE BÚSQUEDA POR FECHAS Y HORIZONTE TEMPORAL */}
      <div className="bg-card p-4 sm:p-5 rounded-2xl border border-border/70 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">Calendario de Búsqueda</h3>
              <p className="text-[11px] text-muted-foreground">
                Amplía la ventana temporal para descubrir retos de toda la temporada 2026–2027.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsCalendarOpen((o) => !o)}
            className="min-h-[38px] px-3 py-1.5 rounded-full bg-muted/60 hover:bg-muted text-foreground border border-border/70 text-xs font-semibold flex items-center gap-1.5 self-start sm:self-auto transition-all"
          >
            <Calendar className="w-3.5 h-3.5 text-primary" />
            <span>{isCalendarOpen ? 'Ocultar vista mensual' : 'Mostrar vista mensual'}</span>
            {isCalendarOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Selector de horizonte temporal + Rango Desde / Hasta */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground mr-1">Horizonte:</span>
            {DATE_HORIZON_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectDatePreset(opt.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-full text-xs font-bold transition-all border ${
                  datePreset === opt.id
                    ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                    : 'bg-muted/50 text-foreground border-border/70 hover:bg-muted'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {datePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5">
                <span className="text-muted-foreground font-semibold">Desde:</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setSelectedCalendarDay(null);
                    setSelectedCalendarMonth(null);
                  }}
                  className="min-h-[42px] px-2.5 py-1.5 rounded-xl border border-border bg-background text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-muted-foreground font-semibold">Hasta:</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setSelectedCalendarDay(null);
                    setSelectedCalendarMonth(null);
                  }}
                  className="min-h-[42px] px-2.5 py-1.5 rounded-xl border border-border bg-background text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </label>
            </div>
          )}
        </div>

        {/* Saltos rápidos por mes con conteo */}
        {monthSummary.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-semibold text-muted-foreground mr-1">Meses con carreras:</span>
            {monthSummary.map((ms) => {
              const isSelectedMonth = selectedCalendarMonth === ms.ym && !selectedCalendarDay;
              return (
                <button
                  key={ms.ym}
                  type="button"
                  onClick={() => {
                    setSelectedCalendarDay(null);
                    setCalendarMonth({ year: ms.year, month: ms.monthIdx });
                    setSelectedCalendarMonth((curr) => (curr === ms.ym ? null : ms.ym));
                  }}
                  className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold border transition-all tabular-nums ${
                    isSelectedMonth
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-secondary/70 hover:bg-secondary text-foreground border-border/70'
                  }`}
                >
                  {ms.label} ({ms.count})
                </button>
              );
            })}

            {(selectedCalendarDay || selectedCalendarMonth) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCalendarDay(null);
                  setSelectedCalendarMonth(null);
                }}
                className="min-h-[34px] px-3 py-1 rounded-full text-xs font-bold text-primary hover:underline"
              >
                Ver todo el rango
              </button>
            )}
          </div>
        )}

        {/* Cuadrícula mensual interactiva */}
        {isCalendarOpen && (
          <div className="p-3 sm:p-4 rounded-xl bg-muted/30 border border-border/60 space-y-3">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() =>
                  setCalendarMonth((prev) =>
                    prev.month === 0
                      ? { year: prev.year - 1, month: 11 }
                      : { year: prev.year, month: prev.month - 1 }
                  )
                }
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full border border-border/70 bg-card hover:bg-muted text-foreground transition-colors"
                aria-label="Mes anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <span className="text-sm font-bold text-foreground">
                {CALENDAR_MONTH_NAMES[calendarMonth.month]} {calendarMonth.year}
              </span>

              <button
                type="button"
                onClick={() =>
                  setCalendarMonth((prev) =>
                    prev.month === 11
                      ? { year: prev.year + 1, month: 0 }
                      : { year: prev.year, month: prev.month + 1 }
                  )
                }
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full border border-border/70 bg-card hover:bg-muted text-foreground transition-colors"
                aria-label="Mes siguiente"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-muted-foreground">
              {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarGridDays.map((cell, idx) => {
                if (!cell.iso || cell.dayNum === null) {
                  return <div key={`empty-${idx}`} className="min-h-[44px]" />;
                }
                const dayEvents = calendarEventsByDay.get(cell.iso) || [];
                const isSelected = selectedCalendarDay === cell.iso;
                const hasEvents = dayEvents.length > 0;
                const uniqueSports = Array.from(new Set(dayEvents.map((e) => e.sport))).slice(0, 3);

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    disabled={!hasEvents}
                    title={hasEvents ? dayEvents.map((e) => e.name).join(' · ') : undefined}
                    onClick={() => {
                      if (!hasEvents) return;
                      setSelectedCalendarMonth(null);
                      setSelectedCalendarDay((curr) => (curr === cell.iso ? null : cell.iso));
                    }}
                    className={`min-h-[44px] rounded-xl border flex flex-col items-center justify-center gap-1 transition-all tabular-nums ${
                      isSelected
                        ? 'bg-primary text-primary-foreground border-primary font-bold shadow-xs'
                        : hasEvents
                        ? 'bg-primary/10 hover:bg-primary/20 text-foreground border-primary/35 font-bold cursor-pointer'
                        : 'bg-card/60 text-muted-foreground/70 border-border/40 cursor-default'
                    }`}
                  >
                    <span className="text-xs leading-none">{cell.dayNum}</span>
                    {hasEvents && (
                      <div className="flex items-center gap-0.5">
                        {uniqueSports.map((sp) => (
                          <span
                            key={sp}
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: isSelected ? '#FCFDFB' : getSportDotColor(sp) }}
                          />
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {loadError && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
          {loadError}
        </div>
      )}

      {/* LISTADO DE EVENTOS ENCONTRADOS */}
      <div className="space-y-4">
        {isLoadingEvents ? (
          <div className="space-y-4">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="bg-card rounded-2xl border border-border/60 p-5 space-y-3">
                <div className="flex items-center gap-4">
                  <Skeleton className="w-14 h-14 rounded-2xl" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-5 w-64" />
                    <Skeleton className="h-3 w-48" />
                  </div>
                </div>
                <Skeleton className="h-12 w-full rounded-xl" />
              </div>
            ))}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="bg-card p-8 rounded-2xl border border-border/60 text-center space-y-3 shadow-sm">
            <div className="w-12 h-12 rounded-full bg-secondary text-primary flex items-center justify-center mx-auto">
              <Search className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                No encontramos próximos eventos dentro de {maxDistanceKm >= 500 ? 'toda España' : `${maxDistanceKm} km`} desde {center.label}
              </p>
              <p className="text-xs text-muted-foreground">
                Amplía el radio a 200 km, incluye eventos pasados con track GPX verificado o añade tu propia carrera objetivo.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="secondary"
                size="pill"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedSport('all');
                  setMaxDistanceKm(200);
                  setIncludePast(true);
                }}
                className="text-xs"
              >
                Ampliar a 200 km + GPX verificados
              </Button>
              <Button
                variant="default"
                size="pill"
                onClick={() => setIsAddModalOpen(true)}
                className="text-xs"
              >
                Añadir mi carrera
              </Button>
            </div>
          </div>
        ) : (
          filteredEvents.map((event) => {
            const badge = getSportBadge(event.sport);
            const isTarget = selectedTargetEventId === event.id;
            const isPreviewOpen = previewEventId === event.id;
            const isActionsOpen = openActionMenuId === event.id;
            const trackData = loadedTracks[event.id];
            const hydratedEvent: PopularEvent = trackData ? { ...event, ...trackData } : event;

            return (
              <div
                key={event.id}
                className={`bg-card rounded-2xl border p-4 sm:p-5 shadow-sm transition-all ${
                  isTarget
                    ? 'border-primary ring-2 ring-primary/20'
                    : 'border-border/60 hover:border-primary/40'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  {/* Bloque Fecha + Título */}
                  <div className="flex items-start gap-4">
                    <div
                      className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center shrink-0 shadow-xs ${
                        event.isPast
                          ? 'bg-muted text-muted-foreground'
                          : 'bg-primary text-primary-foreground'
                      }`}
                    >
                      <span className="text-[10px] uppercase font-bold tracking-wider opacity-85">{event.month}</span>
                      <span className="text-xl font-bold leading-none tabular-nums">{event.day}</span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${badge.bg}`}>
                          {badge.label}
                        </span>
                        <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-muted text-muted-foreground">
                          {event.platformName}
                        </span>
                        <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-muted/60 text-muted-foreground">
                          {event.difficulty}
                        </span>
                        {event.isPast && (
                          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            Edición 2026 · Track GPX
                          </span>
                        )}
                        {isTarget && (
                          <span className="text-xs font-semibold text-primary-foreground bg-primary px-2.5 py-0.5 rounded-full flex items-center gap-1">
                            <Target className="w-3 h-3" />
                            <span>Reto Activo</span>
                          </span>
                        )}
                      </div>

                      <h3 className="text-base font-bold text-foreground">{event.name}</h3>

                      <p className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span>{event.location}</span>
                        <strong className="text-foreground">
                          · {event.distanceFromUserKm <= 2 ? 'En tu zona' : `A ${event.distanceFromUserKm} km`}
                        </strong>
                        <span className="text-muted-foreground">· {event.dateStr}</span>
                      </p>
                    </div>
                  </div>

                  {/* Distancias & Afinidad */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4 shrink-0">
                    <div>
                      <span className="text-[11px] font-medium text-muted-foreground block mb-1">Distancias y Desnivel</span>
                      <div className="flex flex-wrap gap-1.5">
                        {event.distances.map((d, i) => (
                          <span key={i} className="px-2.5 py-1 rounded-full bg-muted text-foreground text-xs font-semibold tabular-nums">
                            {d}
                          </span>
                        ))}
                        {event.elevationGainM && event.elevationGainM > 0 && (
                          <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold tabular-nums">
                            +{event.elevationGainM} m D+
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-left sm:text-right sm:border-l sm:border-border/60 sm:pl-4">
                      <span className="text-[11px] font-medium text-muted-foreground block">Afinidad Coach</span>
                      <span className="text-base font-bold text-primary tabular-nums">{event.coachFitScore}%</span>
                    </div>
                  </div>
                </div>

                {/* Explicación del Coach */}
                <div className="mt-3.5 text-xs text-muted-foreground leading-relaxed p-3 rounded-xl bg-muted/40 border border-border/50">
                  <strong className="text-foreground">Preparación ({event.targetPreparationWeeks} sem.): </strong>
                  {event.coachFitRationale}
                </div>

                {/* Acciones */}
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {event.hasGpxTrack ? (
                      <Button
                        variant={isPreviewOpen ? 'default' : 'secondary'}
                        size="pill"
                        onClick={() => handleTogglePreview(event)}
                        disabled={loadingTrackId === event.id}
                        className="text-xs"
                      >
                        {loadingTrackId === event.id ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <MapIcon className="w-3.5 h-3.5" />
                        )}
                        <span>{isPreviewOpen ? 'Ocultar Mapa' : 'Ver Mapa y Desnivel'}</span>
                      </Button>
                    ) : (
                      event.registrationUrl && (
                        <a
                          href={event.registrationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-full bg-secondary hover:bg-accent text-foreground border border-border/70 text-xs font-semibold transition-all"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Inscripción / Web Oficial</span>
                        </a>
                      )
                    )}

                    {onPracticeRoute && (
                      <Button
                        variant="outline"
                        size="pill"
                        onClick={() => onPracticeRoute(event.sport, event.officialDistanceKm)}
                        className="text-xs"
                      >
                        <RouteIcon className="w-3.5 h-3.5" />
                        <span>
                          {event.distances[0] === 'Consultar distancias en web'
                            ? 'Entrenar ruta similar'
                            : `Entrenar ${event.officialDistanceKm} km`}
                        </span>
                      </Button>
                    )}

                    <Button
                      variant="outline"
                      size="pill"
                      onClick={() => setOpenActionMenuId(isActionsOpen ? null : event.id)}
                      className="text-xs"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>Más opciones</span>
                      {isActionsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </Button>

                    {event.source === 'custom_user' && (
                      <Button
                        variant="ghost"
                        size="pill"
                        onClick={() => handleDeleteCustomEvent(event.id)}
                        className="text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Eliminar</span>
                      </Button>
                    )}
                  </div>

                  <Button
                    variant={isTarget ? 'default' : 'outline'}
                    size="pill"
                    onClick={() => handleChooseTarget(event)}
                    className={`text-xs font-bold ${isTarget ? '' : 'border-primary text-primary hover:bg-primary/5'}`}
                  >
                    {isTarget ? <Check className="w-3.5 h-3.5" /> : <Target className="w-3.5 h-3.5" />}
                    <span>{isTarget ? 'Reto Fijado en Coach' : 'Fijar como Reto'}</span>
                  </Button>
                </div>

                {/* Panel secundario */}
                {isActionsOpen && (
                  <div className="mt-3 pt-3 border-t border-border/60 flex flex-wrap items-center gap-2 animate-in fade-in duration-150">
                    {event.hasGpxTrack && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSendDirectToGarmin(hydratedEvent)}
                          disabled={sendingGarminId === event.id}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-full bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-all disabled:opacity-50"
                        >
                          <Watch className="w-3.5 h-3.5 text-cyan-400" />
                          <span>{sendingGarminId === event.id ? 'Enviando...' : 'Enviar a Garmin'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleShareCorosIgpsport(hydratedEvent)}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-full bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-all"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>COROS / iGPS</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadGpx(hydratedEvent)}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-full bg-orange-600 text-white text-xs font-semibold hover:bg-orange-700 transition-all"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Descargar GPX</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setFuelingEvent(hydratedEvent)}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-semibold hover:bg-amber-100 transition-all"
                    >
                      <Utensils className="w-3.5 h-3.5" />
                      <span>Plan Nutrición ({event.officialDistanceKm} km)</span>
                    </button>

                    {event.registrationUrl && (
                      <a
                        href={event.registrationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-full bg-muted text-foreground text-xs font-semibold hover:bg-accent transition-all"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Web Oficial</span>
                      </a>
                    )}
                  </div>
                )}

                {/* Mapa oficial desplegado bajo demanda */}
                {isPreviewOpen && trackData && trackData.coordinates.length > 1 && (
                  <div className="mt-4 pt-4 border-t border-border/60 space-y-3 animate-in fade-in duration-150">
                    <div className="h-[320px] rounded-2xl overflow-hidden border border-border/70">
                      <RouteMap
                        coordinates={trackData.coordinates}
                        center={trackData.coordinates[0]}
                        sport={event.sport}
                        className="h-[320px] min-h-[320px]"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">{event.description}</p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Modal Añadir mi Carrera */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setIsAddModalOpen(false)}
        >
          <div
            className="bg-card rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-border space-y-4 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-border/60">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground text-base">Añadir mi carrera objetivo</h3>
                  <p className="text-xs text-muted-foreground">
                    {isAuthenticated ? 'Se guardará en tu calendario privado en la nube' : 'Guardado local en Modo Demo'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {customFormError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                {customFormError}
              </div>
            )}

            <form onSubmit={handleCreateCustomEvent} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground block">Nombre de la prueba</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej. Trail Serra do Larouco 18K"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-border bg-background text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground block">Deporte</label>
                  <select
                    value={newSport}
                    onChange={(e) => setNewSport(e.target.value as 'running' | 'trail' | 'cycling' | 'mtb')}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-border bg-background text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  >
                    <option value="trail">Trail Running</option>
                    <option value="mtb">BTT / MTB</option>
                    <option value="running">Running Asfalto</option>
                    <option value="cycling">Ciclismo / Gran Fondo</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground block">Fecha</label>
                  <input
                    type="date"
                    required
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-border bg-background text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground block">Municipio o localidad</label>
                <input
                  type="text"
                  required
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="Ej. Xinzo de Limia (Ourense)"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-border bg-background text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground block">Distancia (km)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.5"
                    max="500"
                    required
                    value={newDistanceKm}
                    onChange={(e) => setNewDistanceKm(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-border bg-background text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground block">Desnivel + (m)</label>
                  <input
                    type="number"
                    min="0"
                    max="20000"
                    value={newElevationM}
                    onChange={(e) => setNewElevationM(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-border bg-background text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground block">Web oficial (opcional)</label>
                <input
                  type="url"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-border bg-background text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground block">Track GPX oficial (opcional)</label>
                <label className="min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border-2 border-dashed border-border hover:border-primary cursor-pointer bg-muted/30 text-xs font-semibold text-foreground transition-colors">
                  <Upload className="w-4 h-4 text-primary" />
                  <span>{newGpxFileName || 'Adjuntar archivo .gpx (máx 1,8 MB)'}</span>
                  <input type="file" accept=".gpx" onChange={handleCustomGpxUpload} className="hidden" />
                </label>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <Button type="button" variant="outline" size="pill" onClick={() => setIsAddModalOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" variant="default" size="pill" disabled={isSavingCustom}>
                  {isSavingCustom ? 'Guardando...' : 'Guardar carrera'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modales Auxiliares */}
      <DeviceSyncModal
        isOpen={Boolean(syncModalEvent)}
        onClose={() => setSyncModalEvent(null)}
        trackName={syncModalEvent?.name || ''}
        gpxContent={syncModalEvent?.gpxContent || ''}
        coordinates={syncModalEvent?.coordinates || []}
        elevationProfile={syncModalEvent?.elevationProfile || []}
        sport={syncModalEvent?.sport || 'running'}
        onGarminSent={(msg) => showToast(msg, 6000)}
      />

      <GpxToolModal
        isOpen={isGpxToolOpen}
        onClose={() => setIsGpxToolOpen(false)}
      />

      <FuelingCalculatorModal
        isOpen={Boolean(fuelingEvent)}
        onClose={() => setFuelingEvent(null)}
        eventTitle={fuelingEvent?.name}
        defaultSport={fuelingEvent?.sport || 'running'}
        defaultDurationMin={
          fuelingEvent ? Math.max(45, Math.round((fuelingEvent.officialDistanceKm / 10) * 60)) : 150
        }
        defaultDistanceKm={fuelingEvent?.officialDistanceKm || 50}
      />
    </div>
  );
}
