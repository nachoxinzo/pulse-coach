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
const DETAIL_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const livePortalCache = new Map<string, { expiresAt: number; data: RawDiscoveredEvent[] }>();

interface SportmaniacsModality {
  title: string;
  distanceKm: number | null;
  elevationGainM?: number;
  label: string;
}

interface SportmaniacsDetailEnrichment {
  modalities: SportmaniacsModality[];
  locality?: string;
  region?: string;
  priceText?: string;
  scheduleNote?: string;
}

const detailCache = new Map<string, { expiresAt: number; data: SportmaniacsDetailEnrichment }>();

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

export function inferSportFromText(
  text: string,
  options?: { maxDistanceKm?: number; maxElevationM?: number; modalityNames?: string[] }
): SportType {
  const combinedText = [text, ...(options?.modalityNames || [])].join(' ');
  const norm = normalizeText(combinedText);

  if (
    norm.includes('btt') ||
    norm.includes('mtb') ||
    norm.includes('bikedada') ||
    norm.includes('mountain bike') ||
    norm.includes('xc marathon') ||
    norm.includes('bike marathon') ||
    norm.includes('san silveira btt') ||
    norm.includes('transgalaica') ||
    norm.includes('iron rider') ||
    norm.includes('bicicleta de montana') ||
    norm.includes('en bici')
  ) {
    return 'mtb';
  }

  if (
    norm.includes('ciclismo') ||
    norm.includes('gran fondo') ||
    norm.includes('marcha ciclista') ||
    norm.includes('cicloturista') ||
    norm.includes('ultracycling') ||
    norm.includes('clasica') ||
    norm.includes('gravel') ||
    norm.includes('strade')
  ) {
    return 'cycling';
  }

  if (
    norm.includes('trail') ||
    norm.includes('skyrun') ||
    norm.includes('vertical') ||
    norm.includes('subida o') ||
    norm.includes('subida ao') ||
    (norm.includes('ultra') && !norm.includes('ultrabike'))
  ) {
    return 'trail';
  }

  const normTitle = normalizeText(text);
  const hasRunningKeyword =
    normTitle.includes('carreira') ||
    normTitle.includes('carrera') ||
    normTitle.includes('running') ||
    normTitle.includes('maraton') ||
    normTitle.includes('milla') ||
    normTitle.includes('san silvestre') ||
    normTitle.includes('cross');

  // "Marcha" / "Ruta Curta" / "Ruta Longa" sin etiquetas de running ni andaina suele ser BTT o Gran Fondo según longitud
  const looksLikeMarchaOrRuta =
    norm.includes('marcha') ||
    norm.includes('ruta curta') ||
    norm.includes('ruta longa') ||
    norm.includes('ruta corta') ||
    norm.includes('ruta larga');

  if (looksLikeMarchaOrRuta && !hasRunningKeyword && !normTitle.includes('andaina')) {
    const maxDist = options?.maxDistanceKm || 0;
    const maxElev = options?.maxElevationM || 0;
    if (maxDist >= 80) return 'cycling';
    if (maxDist >= 22) return 'mtb';
    if (maxDist >= 8 && maxElev >= 300) return 'trail';
  }

  if (norm.includes('andaina') && !hasRunningKeyword) {
    return 'trail';
  }

  if (hasRunningKeyword || norm.includes('carreira') || norm.includes('carrera')) {
    return 'running';
  }

  return 'running';
}

export function extractExplicitDistanceKm(text: string): number | null {
  const norm = normalizeText(text);
  if (norm.includes('media maraton') || norm.includes('21k') || norm.includes('21 km')) return 21.1;
  if (norm.includes('maraton') && !norm.includes('media')) return 42.2;
  if (norm.includes('10k') || norm.includes('10 km') || norm.includes('10.000')) return 10;
  if (norm.includes('5k') || norm.includes('5 km')) return 5;
  if (norm.includes('san silvestre') && !norm.includes('btt') && !norm.includes('mtb')) return 5;
  if (norm.includes('milla') && !norm.includes('btt') && !norm.includes('mtb')) return 1.6;

  const kmMatch = norm.match(/(\d+(?:[.,]\d+)?)\s*(?:km|k\b)/);
  if (kmMatch) {
    const val = parseFloat(kmMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val >= 1 && val <= 300) {
      return Number(val.toFixed(1));
    }
  }

  return null;
}

export function inferDistanceKmFromText(text: string, sport: SportType): number {
  const explicit = extractExplicitDistanceKm(text);
  if (explicit !== null) return explicit;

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

function isChildCategory(title: string, distKm: number | null): boolean {
  const norm = normalizeText(title);
  if (
    /\b(picaros?|benxamin|benjamin|alevin|infantil|cadete|chupetin|escolar|peque|mini|infanti|sub-?\d+)\b/.test(
      norm
    )
  ) {
    return true;
  }
  return distKm !== null && distKm < 1.5;
}

async function fetchSportmaniacsDetail(raceUrl: string): Promise<SportmaniacsDetailEnrichment | null> {
  if (!raceUrl || !raceUrl.includes('sportmaniacs.com')) return null;
  const cached = detailCache.get(raceUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const res = await fetch(raceUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; PulseCoach/1.0)',
        'Accept-Language': 'es-ES,es;q=0.9',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const html = await res.text();

    // 1. Extraer modalidades reales desde bloques .event-card.summary-box
    const rawModalities: SportmaniacsModality[] = [];
    const chunks = html.split(/class="event-card\s+summary-box/i).slice(1);

    for (const chunk of chunks) {
      const h2Match = chunk.match(/<h2[^>]*class="event-title"[^>]*>([\s\S]*?)<\/h2>/i);
      if (!h2Match) continue;
      const h2Body = h2Match[1];

      const beforeExtra = h2Body.split(/<div[^>]*class="extra-info"/i)[0] || h2Body;
      const modTitle = decodeHtmlEntities(beforeExtra.replace(/<[^>]+>/g, ' '));
      if (!modTitle) continue;

      const distChunk = h2Body.split(/class="event-distance"[^>]*>/i)[1] || '';
      const distText = decodeHtmlEntities(distChunk.split(/<\/div>/i)[0].replace(/<[^>]+>/g, ' '));
      let distKm: number | null = null;
      const distNumMatch = distText.match(/(\d+(?:[.,]\d+)?)\s*(km|k|m)\b/i);
      if (distNumMatch) {
        const val = parseFloat(distNumMatch[1].replace(',', '.'));
        const unit = distNumMatch[2].toLowerCase();
        if (Number.isFinite(val) && val > 0) {
          distKm = unit === 'm' ? Number((val / 1000).toFixed(2)) : Number(val.toFixed(1));
        }
      }

      const elevMatch = modTitle.match(/\+\s*(\d{2,5})\s*m\b/i);
      const elevationGainM = elevMatch ? parseInt(elevMatch[1], 10) : undefined;

      const shortModTitle = modTitle.replace(/\(\s*\+\d+m\s*\)/gi, '').trim();
      const distLabel = distKm !== null ? `${distKm} km` : '';
      const elevLabel = elevationGainM ? ` (+${elevationGainM}m)` : '';
      const label = distLabel
        ? shortModTitle
          ? `${distLabel} · ${shortModTitle}${elevLabel}`
          : `${distLabel}${elevLabel}`
        : modTitle;

      rawModalities.push({
        title: modTitle,
        distanceKm: distKm,
        elevationGainM,
        label,
      });
    }

    const adultModalities = rawModalities.filter((m) => !isChildCategory(m.title, m.distanceKm));
    const modalities = adultModalities.length > 0 ? adultModalities : rawModalities;

    // 2. Extraer localidad/precio del JSON-LD SportsEvent
    let locality: string | undefined;
    let region: string | undefined;
    let priceText: string | undefined;
    const ldMatch = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
    if (ldMatch) {
      try {
        const parsed = JSON.parse(ldMatch[1]);
        const ev = Array.isArray(parsed) ? parsed[0] : parsed;
        const addr = ev?.location?.address;
        if (addr?.addressLocality) locality = decodeHtmlEntities(String(addr.addressLocality));
        if (addr?.addressRegion) region = decodeHtmlEntities(String(addr.addressRegion));
        if (Array.isArray(ev?.offers) && ev.offers[0]?.price) {
          priceText = `${ev.offers[0].price}${ev.offers[0].priceCurrency || '€'}`;
        }
      } catch {
        // ignorar JSON-LD malformado
      }
    }

    // 3. Nota breve de salida desde Información Básica
    let scheduleNote: string | undefined;
    const schedMatch = html.match(/Horario y lugar de la prueba[\s\S]{0,400}?<p[^>]*>([\s\S]*?)<\/p>/i);
    if (schedMatch) {
      scheduleNote = decodeHtmlEntities(schedMatch[1].replace(/<[^>]+>/g, ' ')).slice(0, 180);
    }

    const enrichment: SportmaniacsDetailEnrichment = {
      modalities,
      locality,
      region,
      priceText,
      scheduleNote,
    };
    detailCache.set(raceUrl, { expiresAt: Date.now() + DETAIL_CACHE_TTL_MS, data: enrichment });
    return enrichment;
  } catch {
    return null;
  }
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
      const explicitDistKm = extractExplicitDistanceKm(name);
      const officialDistanceKm = explicitDistKm ?? inferDistanceKmFromText(name, sport);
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
        distances: explicitDistKm !== null ? [`${explicitDistKm} km`] : ['Consultar distancias en web'],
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
        const explicitDistKm = extractExplicitDistanceKm(cleanName);
        const officialDistanceKm = explicitDistKm ?? inferDistanceKmFromText(cleanName, sport);
        const coords = resolveLocationCoords(cleanName, 'a-coruna');

        // Buscar enlace directo de inscripción en el HTML cercano cuando exista
        let directUrl = obj.url || 'https://emesports.es/eventos/';
        if (obj.url) {
          const slugPart = obj.url.split('/').filter(Boolean).pop() || '';
          if (slugPart) {
            const idx = html.indexOf(slugPart);
            if (idx !== -1) {
              const snippet = html.slice(idx, idx + 700);
              const inscMatch = snippet.match(/href="(https:\/\/eventos\.emesports\.es\/inscripcion\/[^"]+)"/i);
              if (inscMatch) directUrl = inscMatch[1];
            }
          }
        }

        out.push({
          id: `eme-${normalizeText(obj['@id'] || cleanName).replace(/[^a-z0-9]+/g, '-').slice(0, 42)}-${isoDate}`,
          name: cleanName,
          sport,
          isoDate,
          location: coords.matchedTown || 'Galicia',
          lat: coords.lat,
          lng: coords.lng,
          officialDistanceKm,
          distances: explicitDistKm !== null ? [`${explicitDistKm} km`] : ['Consultar distancias en web'],
          difficulty: inferDifficulty(sport, officialDistanceKm),
          status: 'Inscripciones Abiertas',
          platformName: 'Emesports Galicia',
          registrationUrl: directUrl,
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

async function fetchMagmasportsGalicia(): Promise<RawDiscoveredEvent[]> {
  const cacheKey = 'magmasports:galicia';
  const cached = livePortalCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const res = await fetch('https://www.magmasports.es/spa/eventos.php', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; PulseCoach/1.0)',
        'Accept-Language': 'es-ES,es;q=0.9',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const html = await res.text();

    const blocks = html.split('<div class="event-content">').slice(1);
    const out: RawDiscoveredEvent[] = [];

    for (const block of blocks) {
      const snippet = block.slice(0, 1100);
      const hrefMatch = snippet.match(/href="(https?:\/\/magmasports\.es\/[^"]+)"/i);
      const titleMatch = snippet.match(/<h3[^>]*class="title"[^>]*>([\s\S]*?)<\/h3>/i);
      const cleanName = decodeHtmlEntities((titleMatch?.[1] || '').replace(/<[^>]+>/g, ' '));
      if (!cleanName) continue;

      const dateMatch = snippet.match(/(\d{2})-(\d{2})-(\d{4})/);
      if (!dateMatch) continue;
      const isoDate = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;

      const timeMatch = snippet.match(/Inicio\s+(\d{1,2}:\d{2})/i);
      const sport = inferSportFromText(cleanName);
      const explicitDistKm = extractExplicitDistanceKm(cleanName);
      const officialDistanceKm = explicitDistKm ?? inferDistanceKmFromText(cleanName, sport);
      const coords = resolveLocationCoords(cleanName, 'pontevedra');

      out.push({
        id: `magma-${normalizeText(cleanName).replace(/[^a-z0-9]+/g, '-').slice(0, 42)}-${isoDate}`,
        name: cleanName,
        sport,
        isoDate,
        location: coords.matchedTown || 'Galicia',
        lat: coords.lat,
        lng: coords.lng,
        officialDistanceKm,
        distances: explicitDistKm !== null ? [`${explicitDistKm} km`] : ['Consultar distancias en web'],
        difficulty: inferDifficulty(sport, officialDistanceKm),
        status: 'Inscripciones Abiertas',
        platformName: 'Magmasports Galicia',
        registrationUrl: hrefMatch ? hrefMatch[1] : 'https://www.magmasports.es/spa/eventos.php',
        description: `Evento oficial en Magmasports Galicia${
          timeMatch ? ` (Inicio ${timeMatch[1]}h)` : ''
        } · ${coords.matchedTown || 'Galicia'}.`,
        source: 'live_magmasports',
        hasGpxTrack: false,
      });
    }

    livePortalCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: out });
    return out;
  } catch {
    return [];
  }
}

async function fetchGarminCalendarDiscovered(
  userId: string,
  fromDate?: string,
  toDate?: string
): Promise<RawDiscoveredEvent[]> {
  try {
    const garmin = await getGarminClient(userId);
    if (!garmin) return [];

    const start = fromDate ? new Date(`${fromDate}T00:00:00Z`) : new Date();
    const end = toDate
      ? new Date(`${toDate}T23:59:59Z`)
      : new Date(start.getTime() + 540 * 86400000);
    const events = await garmin.listCalendarEvents(start, end).catch(() => null);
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
  fromDate?: string;
  toDate?: string;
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
    fromDate,
    toDate,
    vo2Max = 45,
    acwr = 1.0,
    trainingReadiness,
    userId,
  } = params;

  const todayIso = new Date().toISOString().slice(0, 10);
  const provinceSlugs = findNearbyProvinceSlugs(lat, lng, radiusKm, radiusKm >= 500 ? 6 : 4);
  const distToGaliciaKm = haversineKm(lat, lng, 42.75, -7.86);
  const fetchGaliciaPortals = distToGaliciaKm <= radiusKm + 140 || radiusKm >= 500;

  const [smBatches, emesportsEvents, magmasportsEvents, garminEvents, customRecords] = await Promise.all([
    Promise.all(provinceSlugs.map((slug) => fetchSportmaniacsProvince(slug))),
    fetchGaliciaPortals ? fetchEmesportsGalicia() : Promise.resolve([]),
    fetchGaliciaPortals ? fetchMagmasportsGalicia() : Promise.resolve([]),
    userId ? fetchGarminCalendarDiscovered(userId, fromDate, toDate) : Promise.resolve([]),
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
    ...magmasportsEvents,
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

  // Pre-filtrar por ventana de fechas, radio y texto antes de enriquecer en vivo con fichas reales de Sportmaniacs
  const normQuery = normalizeText(q);
  const effectiveFrom = includePast ? '2020-01-01' : fromDate || todayIso;
  const effectiveTo = toDate || '2099-12-31';
  const preFiltered: Array<{ item: RawDiscoveredEvent; distanceFromUserKm: number; isPast: boolean }> = [];

  for (const item of deduped) {
    const isPast = item.isoDate < todayIso;
    if (!includePast && isPast && item.source !== 'custom_user') {
      continue;
    }

    if (item.source !== 'custom_user') {
      if (item.isoDate < effectiveFrom || item.isoDate > effectiveTo) {
        continue;
      }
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

    preFiltered.push({ item, distanceFromUserKm, isPast });
  }

  // Enriquecer hasta 12 fichas cercanas de Sportmaniacs ANTES de filtrar por deporte y puntuar Coach Fit
  const toEnrich = preFiltered
    .filter((entry) => entry.item.source === 'live_sportmaniacs' && entry.item.registrationUrl)
    .sort((a, b) => Number(a.isPast) - Number(b.isPast) || a.distanceFromUserKm - b.distanceFromUserKm)
    .slice(0, 12);

  await Promise.all(
    toEnrich.map(async ({ item }) => {
      const detail = await fetchSportmaniacsDetail(item.registrationUrl!);
      if (!detail) return;

      const numericDistances = detail.modalities
        .map((m) => m.distanceKm)
        .filter((d): d is number => d !== null && d > 0);
      const maxDistanceKm = numericDistances.length > 0 ? Math.max(...numericDistances) : undefined;
      const elevations = detail.modalities
        .map((m) => m.elevationGainM)
        .filter((e): e is number => typeof e === 'number' && e > 0);
      const maxElevationM = elevations.length > 0 ? Math.max(...elevations) : undefined;
      const modalityNames = detail.modalities.map((m) => m.title);

      const enrichedSport = inferSportFromText(item.name, {
        maxDistanceKm,
        maxElevationM,
        modalityNames,
      });

      item.sport = enrichedSport;
      if (detail.modalities.length > 0) {
        item.distances = detail.modalities.slice(0, 4).map((m) => m.label);
      }
      if (numericDistances.length > 0) {
        item.officialDistanceKm = numericDistances[0];
      } else {
        item.officialDistanceKm = inferDistanceKmFromText(item.name, enrichedSport);
      }
      if (maxElevationM) {
        item.elevationGainM = maxElevationM;
      }
      item.difficulty = inferDifficulty(enrichedSport, maxDistanceKm ?? item.officialDistanceKm);

      if (detail.locality && detail.region) {
        item.location = `${detail.locality} (${detail.region})`;
      }
      const descParts: string[] = [];
      if (detail.scheduleNote) descParts.push(detail.scheduleNote);
      if (detail.priceText) descParts.push(`Inscripción desde ${detail.priceText}.`);
      if (descParts.length > 0) {
        item.description = descParts.join(' ');
      }
    })
  );

  const sourcesSet = new Set<string>();
  const enriched: PopularEvent[] = [];

  for (const { item, distanceFromUserKm, isPast } of preFiltered) {
    if (sport !== 'all' && item.sport !== sport) {
      continue;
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
