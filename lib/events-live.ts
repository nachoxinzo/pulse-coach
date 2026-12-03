import { PopularEvent, SportType } from '@/types';
import { POPULAR_EVENTS_DATABASE } from './events-database';
import { getGarminClient, mapGarminSport } from './garmin-sync';
import { getUserCustomEvents } from './db';
import {
  findNearbyProvinceSlugs,
  haversineKm,
  normalizeText,
  resolveLocationCoords,
} from './spain-geo';

interface RawDiscoveredEvent {
  id: string;
  name: string;
  sport: SportType;
  isoDate: string; // YYYY-MM-DD
  location: string;
  lat: number;
  lng: number;
  officialDistanceKm: number;
  distances: string[];
  elevationGainM?: number;
  difficulty: PopularEvent['difficulty'];
  status: PopularEvent['status'];
  platformName: string;
  registrationUrl?: string;
  description: string;
  source: NonNullable<PopularEvent['source']>;
  hasGpxTrack: boolean;
  isVerifiedRoute?: boolean;
  wikilocUrl?: string;
  stravaSegmentUrl?: string;
}

const CACHE_TTL_MS = 30 * 60 * 1000;
const livePortalCache = new Map<string, { expiresAt: number; data: RawDiscoveredEvent[] }>();

const MONTHS_ES_SHORT: Record<string, string> = {
  ene: '01',
  jan: '01',
  feb: '02',
  mar: '03',
  abr: '04',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  ago: '08',
  aug: '08',
  sep: '09',
  set: '09',
  oct: '10',
  nov: '11',
  dic: '12',
  dec: '12',
};

const MONTHS_ES_FULL: Record<string, string> = {
  enero: '01',
  febrero: '02',
  marzo: '03',
  abril: '04',
  mayo: '05',
  junio: '06',
  julio: '07',
  agosto: '08',
  septiembre: '09',
  setembro: '09',
  octubre: '10',
  outubro: '10',
  noviembre: '11',
  novembro: '11',
  diciembre: '12',
  decembro: '12',
};

const MONTH_DISPLAY_FULL = [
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

const MONTH_DISPLAY_ABBR = [
  'ENE',
  'FEB',
  'MAR',
  'ABR',
  'MAY',
  'JUN',
  'JUL',
  'AGO',
  'SEP',
  'OCT',
  'NOV',
  'DIC',
];

function decodeHtmlEntities(input: string): string {
  return (input || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&aacute;/gi, 'á')
    .replace(/&eacute;/gi, 'é')
    .replace(/&iacute;/gi, 'í')
    .replace(/&oacute;/gi, 'ó')
    .replace(/&uacute;/gi, 'ú')
    .replace(/&ntilde;/gi, 'ñ')
    .replace(/&Aacute;/g, 'Á')
    .replace(/&Eacute;/g, 'É')
    .replace(/&Iacute;/g, 'Í')
    .replace(/&Oacute;/g, 'Ó')
    .replace(/&Uacute;/g, 'Ú')
    .replace(/&Ntilde;/g, 'Ñ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferSportFromText(text: string): SportType {
  const norm = normalizeText(text);
  if (
    norm.includes('btt') ||
    norm.includes('mtb') ||
    norm.includes('bikedada') ||
    norm.includes('mountain bike') ||
    norm.includes('xc marathon') ||
    norm.includes('bike marathon') ||
    norm.includes('san silveira btt')
  ) {
    return 'mtb';
  }
  if (
    norm.includes('trail') ||
    norm.includes('montana') ||
    norm.includes('andaina') ||
    norm.includes('ultra') ||
    norm.includes('skyrun') ||
    norm.includes('vertical') ||
    norm.includes('subida o') ||
    norm.includes('subida ao')
  ) {
    return 'trail';
  }
  if (
    norm.includes('ciclismo') ||
    norm.includes('gran fondo') ||
    norm.includes('marcha ciclista') ||
    norm.includes('cicloturista') ||
    norm.includes('gravel') ||
    norm.includes('strade')
  ) {
    return 'cycling';
  }
  return 'running';
}

export function inferDistanceKmFromText(text: string, sport: SportType): number {
  const norm = normalizeText(text);
  if (norm.includes('media maraton') || norm.includes('21k') || norm.includes('21 km')) return 21.1;
  if (norm.includes('maraton') && !norm.includes('media')) return 42.2;
  if (norm.includes('10k') || norm.includes('10 km') || norm.includes('10.000')) return 10;
  if (norm.includes('5k') || norm.includes('5 km') || norm.includes('san silvestre')) return 5;
  if (norm.includes('milla')) return 1.6;

  const kmMatch = norm.match(/(\d+(?:[.,]\d+)?)\s*(?:km|k\b)/);
  if (kmMatch) {
    const val = parseFloat(kmMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val >= 1 && val <= 300) {
      return Number(val.toFixed(1));
    }
  }

  switch (sport) {
    case 'mtb':
      return 40;
    case 'cycling':
      return 95;
    case 'trail':
      return 18;
    default:
      return 10;
  }
}

function inferDifficulty(sport: SportType, distanceKm: number): PopularEvent['difficulty'] {
  if (sport === 'cycling' && distanceKm >= 90) return 'Gran Fondo';
  if (distanceKm >= 35 || (sport === 'trail' && distanceKm >= 22)) return 'Exigente';
  if (distanceKm >= 10 || sport === 'trail' || sport === 'mtb') return 'Media';
  return 'Iniciación';
}

export function formatSpanishDateParts(isoDate: string): {
  dateStr: string;
  month: string;
  day: string;
} {
  const match = (isoDate || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) {
    return { dateStr: isoDate || 'Próximamente', month: 'PROX', day: '--' };
  }
  const year = match[1];
  const monthIdx = Math.max(0, Math.min(11, parseInt(match[2], 10) - 1));
  const dayNum = parseInt(match[3], 10);
  const dayPadded = String(dayNum).padStart(2, '0');
  return {
    dateStr: `${dayPadded} ${MONTH_DISPLAY_FULL[monthIdx]} ${year}`,
    month: MONTH_DISPLAY_ABBR[monthIdx],
    day: dayPadded,
  };
}

function parseSpanishHumanDateToIso(text: string): string | null {
  const norm = normalizeText(text);
  const shortMatch = norm.match(/(\d{1,2})\s+([a-z]{3,})\s+(\d{4})/);
  if (!shortMatch) return null;
  const day = String(parseInt(shortMatch[1], 10)).padStart(2, '0');
  const monRaw = shortMatch[2];
  const mon = MONTHS_ES_SHORT[monRaw.slice(0, 3)] || MONTHS_ES_FULL[monRaw];
  const year = shortMatch[3];
  if (!mon) return null;
  return `${year}-${mon}-${day}`;
}

function normalizeIsoDate(raw: string): string | null {
  const m = (raw || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  return `${m[1]}-${String(parseInt(m[2], 10)).padStart(2, '0')}-${String(
    parseInt(m[3], 10)
  ).padStart(2, '0')}`;
}

async function fetchSportmaniacsProvince(slug: string): Promise<RawDiscoveredEvent[]> {
  const cacheKey = `sm:${slug}`;
  const cached = livePortalCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const res = await fetch(`https://sportmaniacs.com/es/races/search/${encodeURIComponent(slug)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; PulseCoach/1.0)',
        'Accept-Language': 'es-ES,es;q=0.9',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const html = await res.text();

    const cards = [
      ...html.matchAll(
        /<article\b[^>]*data-race-card=(?:'([^']*)'|"([^"]*)")[^>]*>([\s\S]*?)<\/article>/gi
      ),
    ];

    const out: RawDiscoveredEvent[] = [];
    for (const match of cards) {
      const jsonAttrRaw = decodeHtmlEntities(match[1] || match[2] || '');
      let cardName = '';
      let cardId = '';
      try {
        const cardObj = JSON.parse(jsonAttrRaw) as { id?: string; name?: string };
        cardName = (cardObj.name || '').trim();
        cardId = cardObj.id || '';
      } catch {
        // continuar con el texto del card
      }

      const body = match[3] || '';
      const hrefMatch = body.match(/href="([^"]+)"/i);
      const href = hrefMatch ? hrefMatch[1] : '';
      const rawTokens = body
        .replace(/<[^>]+>/g, '\n')
        .split('\n')
        .map((t) => decodeHtmlEntities(t))
        .filter((t) => t.length > 0 && t !== '-');

      const name = cardName || rawTokens[0] || '';
      if (!name) continue;

      let isoDate: string | null = null;
      let town = '';
      for (const tok of rawTokens) {
        if (!isoDate) {
          const parsed = parseSpanishHumanDateToIso(tok);
          if (parsed) {
            isoDate = parsed;
            continue;
          }
        }
        if (tok !== name && !parseSpanishHumanDateToIso(tok) && tok.length >= 2 && tok.length <= 50) {
          town = tok;
        }
      }

      if (!isoDate) continue;

      const sport = inferSportFromText(name);
      const officialDistanceKm = inferDistanceKmFromText(name, sport);
      const coords = resolveLocationCoords(`${town} ${name}`, slug);
      const locationLabel = town ? `${town} (${coords.matchedTown ? coords.matchedTown.split('(')[1]?.replace(')', '') || slug : slug})` : coords.matchedTown || slug;

      out.push({
        id: `sm-${cardId || normalizeText(name).replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${isoDate}`,
        name,
        sport,
        isoDate,
        location: locationLabel.replace(/\s+\(\)/g, ''),
        lat: coords.lat,
        lng: coords.lng,
        officialDistanceKm,
        distances: [`~${officialDistanceKm} km`],
        difficulty: inferDifficulty(sport, officialDistanceKm),
        status: 'Inscripciones Abiertas',
        platformName: 'Sportmaniacs',
        registrationUrl: href
          ? href.startsWith('http')
            ? href
            : `https://sportmaniacs.com${href}`
          : `https://sportmaniacs.com/es/races/search/${slug}`,
        description: `Prueba publicada en el calendario oficial de Sportmaniacs (${town || slug}).`,
        source: 'live_sportmaniacs',
        hasGpxTrack: false,
      });
    }

    livePortalCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: out });
    return out;
  } catch {
    return [];
  }
}

async function fetchEmesportsGalicia(): Promise<RawDiscoveredEvent[]> {
  const cacheKey = 'emesports:galicia';
  const cached = livePortalCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const res = await fetch('https://emesports.es/eventos/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; PulseCoach/1.0)',
        'Accept-Language': 'es-ES,es;q=0.9',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const html = await res.text();

    const ldMatches = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
    const out: RawDiscoveredEvent[] = [];

    for (const m of ldMatches) {
      try {
        const obj = JSON.parse(m[1]) as {
          '@type'?: string;
          '@id'?: string;
          name?: string;
          url?: string;
          startDate?: string;
          description?: string;
        };
        if (obj['@type'] !== 'Event' || !obj.name || !obj.startDate) continue;
        const isoDate = normalizeIsoDate(obj.startDate);
        if (!isoDate) continue;

        const cleanName = decodeHtmlEntities(obj.name);
        const sport = inferSportFromText(cleanName);
        const officialDistanceKm = inferDistanceKmFromText(cleanName, sport);
        const coords = resolveLocationCoords(cleanName, 'a-coruna');

        out.push({
          id: `eme-${normalizeText(obj['@id'] || cleanName).replace(/[^a-z0-9]+/g, '-').slice(0, 42)}-${isoDate}`,
          name: cleanName,
          sport,
          isoDate,
          location: coords.matchedTown || 'Galicia',
          lat: coords.lat,
          lng: coords.lng,
          officialDistanceKm,
          distances: [`~${officialDistanceKm} km`],
          difficulty: inferDifficulty(sport, officialDistanceKm),
          status: 'Inscripciones Abiertas',
          platformName: 'Emesports Galicia',
          registrationUrl: obj.url || 'https://emesports.es/eventos/',
          description: `Evento oficial en calendario Emesports Galicia (${coords.matchedTown || 'Galicia'}).`,
          source: 'live_emesports',
          hasGpxTrack: false,
        });
      } catch {
        // Ignorar bloque JSON-LD no válido
      }
    }

    livePortalCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: out });
    return out;
  } catch {
    return [];
  }
}

async function fetchGarminCalendarDiscovered(userId: string): Promise<RawDiscoveredEvent[]> {
  try {
    const garmin = await getGarminClient(userId);
    if (!garmin) return [];

    const today = new Date();
    const nextYear = new Date(today.getTime() + 365 * 86400000);
    const events = await garmin.listCalendarEvents(today, nextYear).catch(() => null);
    if (!Array.isArray(events) || events.length === 0) return [];

    const out: RawDiscoveredEvent[] = [];
    for (const ev of events) {
      const isoDate = normalizeIsoDate(ev.date);
      if (!isoDate || !ev.eventName) continue;

      const sport = ev.eventType
        ? mapGarminSport(ev.eventType, ev.eventName)
        : inferSportFromText(ev.eventName);
      const validSport: SportType =
        sport === 'running' || sport === 'trail' || sport === 'cycling' || sport === 'mtb'
          ? sport
          : 'running';

      let distanceKm = inferDistanceKmFromText(ev.eventName, validSport);
      if (ev.completionTarget && typeof ev.completionTarget.value === 'number' && ev.completionTarget.value > 0) {
        const unit = (ev.completionTarget.unit || '').toLowerCase();
        if (unit.startsWith('kilometer')) distanceKm = Number(ev.completionTarget.value.toFixed(1));
        else if (unit.startsWith('meter')) distanceKm = Number((ev.completionTarget.value / 1000).toFixed(1));
        else if (unit.startsWith('mile')) distanceKm = Number((ev.completionTarget.value * 1.60934).toFixed(1));
      }

      const locText = ev.location || ev.eventName;
      const coords = resolveLocationCoords(locText, 'ourense');

      out.push({
        id: `garmin-ev-${ev.id}`,
        name: ev.eventName,
        sport: validSport,
        isoDate,
        location: ev.location || coords.matchedTown || 'Calendario Garmin',
        lat: coords.lat,
        lng: coords.lng,
        officialDistanceKm: distanceKm,
        distances: [`${distanceKm} km`],
        difficulty: inferDifficulty(validSport, distanceKm),
        status: 'Inscripciones Abiertas',
        platformName: 'Tu Calendario Garmin',
        registrationUrl: ev.registrationUrl || ev.url || undefined,
        description: ev.note || 'Evento sincronizado desde tu calendario privado de Garmin Connect.',
        source: 'garmin_calendar',
        hasGpxTrack: false,
      });
    }

    return out;
  } catch {
    return [];
  }
}

function getCuratedDiscoveredEvents(): RawDiscoveredEvent[] {
  return POPULAR_EVENTS_DATABASE.map((ev) => {
    const startPt = Array.isArray(ev.coordinates) && ev.coordinates.length > 0 ? ev.coordinates[0] : null;
    const coords = startPt
      ? { lat: startPt[0], lng: startPt[1] }
      : resolveLocationCoords(ev.location, 'ourense');
    const isoDate = parseSpanishHumanDateToIso(ev.dateStr) || '2026-06-01';

    return {
      id: ev.id,
      name: ev.name,
      sport: ev.sport,
      isoDate,
      location: ev.location,
      lat: coords.lat,
      lng: coords.lng,
      officialDistanceKm: ev.officialDistanceKm,
      distances: ev.distances,
      elevationGainM: ev.elevationGainM,
      difficulty: ev.difficulty,
      status: ev.status,
      platformName: ev.platformName,
      registrationUrl: ev.registrationUrl,
      description: ev.description,
      source: 'curated_gpx',
      hasGpxTrack: true,
      isVerifiedRoute: ev.isVerifiedRoute,
      wikilocUrl: ev.wikilocUrl,
      stravaSegmentUrl: ev.stravaSegmentUrl,
    };
  });
}

/**
 * Calcula afinidad fisiológica y recomendación real cruzando VO2máx, ACWR y semanas disponibles.
 */
export function computeRealCoachFit(
  event: RawDiscoveredEvent,
  metrics: { vo2Max: number; acwr: number; trainingReadiness?: number },
  todayIso: string
): {
  coachFitScore: number;
  coachFitRationale: string;
  targetPreparationWeeks: number;
} {
  const safeVo2 = Number.isFinite(metrics.vo2Max) && metrics.vo2Max >= 20 && metrics.vo2Max <= 90 ? metrics.vo2Max : 45;
  const safeAcwr = Number.isFinite(metrics.acwr) && metrics.acwr > 0 ? metrics.acwr : 1.0;

  const eventMs = Date.parse(`${event.isoDate}T09:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T09:00:00Z`);
  const weeksUntil = Number.isFinite(eventMs) && Number.isFinite(todayMs)
    ? Math.max(0, Math.round((eventMs - todayMs) / (7 * 86400000)))
    : 6;

  // Demanda aeróbica según deporte y distancia
  let minRecommendedVo2 = 38;
  let recommendedPrepWeeks = 4;
  if (event.sport === 'running') {
    if (event.officialDistanceKm >= 35) {
      minRecommendedVo2 = 48;
      recommendedPrepWeeks = 12;
    } else if (event.officialDistanceKm >= 18) {
      minRecommendedVo2 = 44;
      recommendedPrepWeeks = 8;
    } else if (event.officialDistanceKm >= 10) {
      minRecommendedVo2 = 40;
      recommendedPrepWeeks = 5;
    } else {
      minRecommendedVo2 = 35;
      recommendedPrepWeeks = 3;
    }
  } else if (event.sport === 'trail') {
    if (event.officialDistanceKm >= 28) {
      minRecommendedVo2 = 47;
      recommendedPrepWeeks = 10;
    } else if (event.officialDistanceKm >= 15) {
      minRecommendedVo2 = 43;
      recommendedPrepWeeks = 6;
    } else {
      minRecommendedVo2 = 39;
      recommendedPrepWeeks = 4;
    }
  } else if (event.sport === 'mtb') {
    minRecommendedVo2 = event.officialDistanceKm >= 55 ? 46 : 41;
    recommendedPrepWeeks = event.officialDistanceKm >= 55 ? 8 : 5;
  } else if (event.sport === 'cycling') {
    minRecommendedVo2 = event.officialDistanceKm >= 110 ? 48 : 42;
    recommendedPrepWeeks = event.officialDistanceKm >= 110 ? 10 : 6;
  }

  let score = 82;
  const vo2Delta = safeVo2 - minRecommendedVo2;
  score += Math.max(-18, Math.min(12, Math.round(vo2Delta * 1.4)));

  // Ajuste por carga ACWR actual
  if (safeAcwr >= 0.8 && safeAcwr <= 1.3) {
    score += 5;
  } else if (safeAcwr > 1.35) {
    score -= weeksUntil <= 2 ? 12 : 5;
  } else {
    score -= 3;
  }

  // Ajuste por tiempo de preparación disponible hasta la prueba
  if (event.isoDate >= todayIso) {
    if (weeksUntil >= recommendedPrepWeeks) {
      score += 4;
    } else if (weeksUntil <= 1 && event.officialDistanceKm >= 21) {
      score -= 10;
    }
  }

  const finalScore = Math.max(48, Math.min(98, Math.round(score)));

  const parts: string[] = [];
  if (vo2Delta >= 2) {
    parts.push(`Tu VO2máx (${safeVo2}) ofrece margen aeróbico sólido para ${event.officialDistanceKm} km.`);
  } else if (vo2Delta >= -2) {
    parts.push(`Tu VO2máx (${safeVo2}) está equilibrado con la exigencia de esta prueba (${event.officialDistanceKm} km).`);
  } else {
    parts.push(`Reto exigente para tu VO2máx actual (${safeVo2}): conviene progresar volumen en Z2.`);
  }

  if (safeAcwr > 1.3 && weeksUntil <= 2) {
    parts.push(`ACWR elevado (${safeAcwr}): prioriza descarga antes del dorsal.`);
  } else if (weeksUntil >= 1 && event.isoDate >= todayIso) {
    parts.push(`Dispones de ${weeksUntil} semanas para afinar la puesta a punto.`);
  }

  return {
    coachFitScore: finalScore,
    coachFitRationale: parts.join(' '),
    targetPreparationWeeks: recommendedPrepWeeks,
  };
}

export async function searchNearbyEvents(params: {
  lat: number;
  lng: number;
  radiusKm: number;
  sport?: SportType | 'all';
  q?: string;
  includePast?: boolean;
  vo2Max?: number;
  acwr?: number;
  trainingReadiness?: number;
  userId?: string | null;
}): Promise<{
  events: PopularEvent[];
  sourcesUsed: string[];
}> {
  const {
    lat,
    lng,
    radiusKm,
    sport = 'all',
    q = '',
    includePast = false,
    vo2Max = 45,
    acwr = 1.0,
    trainingReadiness,
    userId,
  } = params;

  const todayIso = new Date().toISOString().slice(0, 10);
  const provinceSlugs = findNearbyProvinceSlugs(lat, lng, radiusKm, radiusKm >= 500 ? 6 : 4);
  const distToGaliciaKm = haversineKm(lat, lng, 42.75, -7.86);
  const fetchEmesports = distToGaliciaKm <= radiusKm + 140 || radiusKm >= 500;

  const [smBatches, emesportsEvents, garminEvents, customRecords] = await Promise.all([
    Promise.all(provinceSlugs.map((slug) => fetchSportmaniacsProvince(slug))),
    fetchEmesports ? fetchEmesportsGalicia() : Promise.resolve([]),
    userId ? fetchGarminCalendarDiscovered(userId) : Promise.resolve([]),
    userId ? getUserCustomEvents(userId).catch(() => []) : Promise.resolve([]),
  ]);

  const customEvents: RawDiscoveredEvent[] = customRecords.map((c) => {
    const validSport: SportType =
      c.sport === 'running' || c.sport === 'trail' || c.sport === 'cycling' || c.sport === 'mtb'
        ? c.sport
        : 'running';
    return {
      id: c.id,
      name: c.name,
      sport: validSport,
      isoDate: c.isoDate,
      location: c.location,
      lat: c.lat,
      lng: c.lng,
      officialDistanceKm: c.distanceKm,
      distances: [`${c.distanceKm} km`],
      elevationGainM: c.elevationGainM,
      difficulty: inferDifficulty(validSport, c.distanceKm),
      status: c.isoDate < todayIso ? 'Completado' : 'Inscripciones Abiertas',
      platformName: 'Mi Carrera',
      registrationUrl: c.registrationUrl,
      description: c.notes || `Carrera añadida por ti (${c.location}).`,
      source: 'custom_user',
      hasGpxTrack: c.hasGpxTrack,
    };
  });

  const curatedEvents = getCuratedDiscoveredEvents();
  const combined: RawDiscoveredEvent[] = [
    ...customEvents,
    ...garminEvents,
    ...emesportsEvents,
    ...smBatches.flat(),
    ...curatedEvents,
  ];

  // Deduplicar por nombre normalizado + año-mes
  const seenKeys = new Set<string>();
  const deduped: RawDiscoveredEvent[] = [];
  for (const item of combined) {
    const key = `${normalizeText(item.name).replace(/[^a-z0-9]/g, '').slice(0, 32)}:${item.isoDate.slice(0, 7)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    deduped.push(item);
  }

  const normQuery = normalizeText(q);
  const sourcesSet = new Set<string>();

  const enriched: PopularEvent[] = [];
  for (const item of deduped) {
    const isPast = item.isoDate < todayIso;
    if (!includePast && isPast && item.source !== 'custom_user') {
      continue;
    }

    if (sport !== 'all' && item.sport !== sport) {
      continue;
    }

    const distanceFromUserKm = haversineKm(lat, lng, item.lat, item.lng);
    const keepPinnedUserItem = item.source === 'custom_user' || item.source === 'garmin_calendar';
    if (radiusKm < 500 && !keepPinnedUserItem && distanceFromUserKm > radiusKm) {
      continue;
    }

    if (normQuery) {
      const haystack = normalizeText(`${item.name} ${item.location} ${item.description} ${item.platformName}`);
      if (!haystack.includes(normQuery)) {
        continue;
      }
    }

    const { dateStr, month, day } = formatSpanishDateParts(item.isoDate);
    const fit = computeRealCoachFit(
      item,
      { vo2Max, acwr, trainingReadiness },
      todayIso
    );

    sourcesSet.add(item.platformName);

    enriched.push({
      id: item.id,
      name: item.name,
      sport: item.sport,
      dateStr,
      month,
      day,
      isoDate: item.isoDate,
      location: item.location,
      lat: item.lat,
      lng: item.lng,
      distanceFromUserKm,
      distances: item.distances,
      elevationGainM: item.elevationGainM,
      difficulty: item.difficulty,
      status: isPast ? 'Completado' : item.status,
      platformName: item.platformName,
      registrationUrl: item.registrationUrl,
      coachFitScore: fit.coachFitScore,
      coachFitRationale: fit.coachFitRationale,
      description: item.description,
      targetPreparationWeeks: fit.targetPreparationWeeks,
      officialDistanceKm: item.officialDistanceKm,
      coordinates: [],
      elevationProfile: [],
      gpxContent: '',
      wikilocUrl: item.wikilocUrl,
      stravaSegmentUrl: item.stravaSegmentUrl,
      isVerifiedRoute: item.isVerifiedRoute,
      source: item.source,
      isPast,
      hasGpxTrack: item.hasGpxTrack,
    });
  }

  enriched.sort((a, b) => {
    if (a.distanceFromUserKm !== b.distanceFromUserKm) {
      return a.distanceFromUserKm - b.distanceFromUserKm;
    }
    return (a.isoDate || '9999-12-31').localeCompare(b.isoDate || '9999-12-31');
  });

  return {
    events: enriched,
    sourcesUsed: Array.from(sourcesSet),
  };
}
