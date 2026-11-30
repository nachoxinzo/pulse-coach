import { GeneratedRoute, RoutePoint, SportType } from '@/types';
import { buildGpxXml } from './gpx-builder';

export const DEFAULT_COORDS = { lat: 42.0630, lng: -7.7240 }; // Xinzo de Limia

// Cachés en memoria con TTL para evitar llamadas repetidas a BRouter / Open-Meteo al alternar controles
const routeCache = new Map<string, { route: GeneratedRoute; expiresAt: number }>();
const mountainAngleCache = new Map<string, { angles: number[]; expiresAt: number }>();
const ROUTE_CACHE_TTL_MS = 20 * 60 * 1000;
const RADAR_CACHE_TTL_MS = 30 * 60 * 1000;

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<any | null> {
  if (externalSignal?.aborted) return null;
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export interface CustomRouteWaypoints {
  startPoint?: [number, number] | null; // [lat, lng]
  viaPoints: [number, number][]; // array de [lat, lng] por donde se quiere pasar
  endPoint?: [number, number] | null; // [lat, lng] o null si es circular (vuelve al inicio)
}

// Sectores de Montaña de Referencia para Xinzo de Limia (A Limia / Ourense)
export const XINZO_MOUNTAIN_SECTORS = [
  {
    id: 'san_mamede',
    name: 'Montes de Baronzás, Boado, Pidre & San Mamede (Noreste)',
    shortName: 'Monte de Baronzás, Pidre & San Mamede (NE)',
    description: 'Pistas forestales, senderos de monte y cortafuegos entre Baronzás, Boado, Pidre y Laroá evitando la carretera OU-1102.',
    entryLat: 42.0680,
    entryLng: -7.7015,
    dirLat: 0.0150,
    dirLng: 0.0180,
    perpLat: 0.0035,
    perpLng: -0.0035,
    targetLat: 42.0710,
    targetLng: -7.6920,
    titlePrefix: 'Ruta Monte de Baronzás, Pidre & Laroá',
  },
  {
    id: 'allariz',
    name: 'Montes de Allariz & Vilar de Santos (Noroeste)',
    shortName: 'Montes de Allariz & Vilar de Santos (NO)',
    description: 'Pistas forestales y senderos en la Reserva da Biosfera de Allariz, subiendo por Vilar de Santos hacia cotas de 850m-900m.',
    entryLat: 42.0750,
    entryLng: -7.7520,
    dirLat: 0.0140,
    dirLng: -0.0180,
    perpLat: 0.0035,
    perpLng: 0.0035,
    targetLat: 42.0880,
    targetLng: -7.7820,
    titlePrefix: 'Ruta Montes de Allariz & Vilar de Santos',
  },
  {
    id: 'cualedro',
    name: 'Serra de Cualedro & Montes de Larouco (Sureste)',
    shortName: 'Serra de Cualedro (SE)',
    description: 'Crestas de montaña, parques eólicos y pistas de monte de Cualedro y San Martiño (800m-1000m).',
    entryLat: 42.0450,
    entryLng: -7.7020,
    dirLat: -0.0150,
    dirLng: 0.0170,
    perpLat: 0.0035,
    perpLng: 0.0035,
    targetLat: 42.0250,
    targetLng: -7.6850,
    titlePrefix: 'Ruta Serra de Cualedro & Larouco',
  },
  {
    id: 'rairiz',
    name: 'Montes de Rairiz de Veiga & Leboreiro (Suroeste)',
    shortName: 'Montes de Rairiz (SO)',
    description: 'Senderos tradicionales y pistas de monte hacia Congostro y la falda de la Serra do Leboreiro (750m-950m).',
    entryLat: 42.0480,
    entryLng: -7.7480,
    dirLat: -0.0140,
    dirLng: -0.0180,
    perpLat: 0.0035,
    perpLng: -0.0035,
    targetLat: 42.0420,
    targetLng: -7.7780,
    titlePrefix: 'Ruta Montes de Rairiz & Leboreiro',
  },
];

/**
 * Distancia plana rápida en metros entre dos coordenadas [lon, lat].
 */
function distMetersLonLat(a: number[], b: number[]): number {
  const R = 6371000;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLon = ((b[0] - a[0]) * Math.PI) / 180;
  const lat1 = (a[1] * Math.PI) / 180;
  const lat2 = (b[1] * Math.PI) / 180;
  const x = dLon * Math.cos((lat1 + lat2) * 0.5);
  const y = dLat;
  return R * Math.sqrt(x * x + y * y);
}

/**
 * Calcula la longitud total en metros de una polilínea GeoJSON [[lon, lat, ele?], ...].
 */
function calcPolylineMeters(pts: number[][]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += distMetersLonLat(pts[i - 1], pts[i]);
  }
  return total;
}

/**
 * Recorta automáticamente los "salientes" (ramales de ida y vuelta en callejón sin salida / 180° U-turn)
 * generados cuando un waypoint sintético cae en una pista sin salida, conservando intacto el bucle principal
 * y protegiendo siempre cualquier punto de paso marcado explícitamente por el usuario.
 */
function trimDeadEndSalientes(
  rawCoords: number[][],
  protectedPointsLatLng: [number, number][] = []
): number[][] {
  if (!rawCoords || rawCoords.length < 10) return rawCoords;
  const cleaned = rawCoords.slice();

  const isProtectedSegment = (startIdx: number, endIdx: number): boolean => {
    if (protectedPointsLatLng.length === 0) return false;
    for (const [pLat, pLng] of protectedPointsLatLng) {
      const targetLonLat = [pLng, pLat];
      for (let idx = startIdx + 1; idx < endIdx; idx++) {
        if (distMetersLonLat(cleaned[idx], targetLonLat) < 120) {
          return true;
        }
      }
    }
    return false;
  };

  let changed = true;
  let iterations = 0;
  while (changed && iterations < 16) {
    changed = false;
    iterations++;
    const currentTotalM = calcPolylineMeters(cleaned);

    for (let i = 2; i < cleaned.length - 2; i++) {
      const d1 = distMetersLonLat(cleaned[i - 1], cleaned[i + 1]);
      const stepLen1 =
        distMetersLonLat(cleaned[i - 1], cleaned[i]) +
        distMetersLonLat(cleaned[i], cleaned[i + 1]);

      const d2 =
        i >= 3 && i < cleaned.length - 3
          ? distMetersLonLat(cleaned[i - 2], cleaned[i + 2])
          : 999;
      const stepLen2 =
        i >= 3 && i < cleaned.length - 3
          ? stepLen1 +
            distMetersLonLat(cleaned[i - 2], cleaned[i - 1]) +
            distMetersLonLat(cleaned[i + 1], cleaned[i + 2])
          : 0;

      const isUturnTip =
        (stepLen1 > 6 && d1 <= 10) || (stepLen2 > 16 && d2 <= 14);
      if (!isUturnTip) continue;

      // Verificar inversión real de rumbo (dot < -0.45) para distinguir un saliente de una curva abierta
      const vxIn = cleaned[i][0] - cleaned[i - 1][0];
      const vyIn = cleaned[i][1] - cleaned[i - 1][1];
      const vxOut = cleaned[i + 1][0] - cleaned[i][0];
      const vyOut = cleaned[i + 1][1] - cleaned[i][1];
      const normIn = Math.hypot(vxIn, vyIn);
      const normOut = Math.hypot(vxOut, vyOut);
      if (normIn > 0 && normOut > 0) {
        const dot = (vxIn * vxOut + vyIn * vyOut) / (normIn * normOut);
        if (dot > -0.45 && d1 > 6) continue;
      }

      let k = i - 1;
      let m = i + 1;
      // Avanzar en cremallera hacia atrás (k) y hacia delante (m) mientras ambos lados vayan por el mismo camino (<= 22m)
      while (k > 0 && m < cleaned.length - 1) {
        const dBoth = distMetersLonLat(cleaned[k - 1], cleaned[m + 1]);
        const dKeepK = distMetersLonLat(cleaned[k], cleaned[m + 1]);
        const dKeepM = distMetersLonLat(cleaned[k - 1], cleaned[m]);
        if (dBoth <= 22) {
          k--;
          m++;
        } else if (dKeepK <= 22) {
          m++;
        } else if (dKeepM <= 22) {
          k--;
        } else {
          break;
        }
      }

      // Proteger el tramo inicial/final de salida y llegada a casa (tallos de rutas tipo "lollipop")
      if (k < 12 && m > cleaned.length - 12) continue;

      // Seguridad frente a horquillas de montaña reales (switchbacks):
      // un saliente plano vuelve al mismo punto con idéntica cota; una horquilla gana o pierde >8m entre ramas
      if (cleaned[k].length >= 3 && cleaned[m].length >= 3) {
        const eleDelta = Math.abs(Number(cleaned[k][2]) - Number(cleaned[m][2]));
        if (eleDelta > 8) continue;
      }

      let spurLenM = 0;
      for (let s = k; s < m; s++) {
        spurLenM += distMetersLonLat(cleaned[s], cleaned[s + 1]);
      }

      if (
        spurLenM >= 30 &&
        spurLenM < currentTotalM * 0.52 &&
        !isProtectedSegment(k, m)
      ) {
        cleaned.splice(k + 1, m - k);
        changed = true;
        break;
      }
    }
  }

  return cleaned;
}

/**
 * Consulta la elevación topográfica real (DEM / SRTM / Copernicus) para una lista de coordenadas
 * utilizando lotes paralelos de la API abierta de Open-Meteo Elevation.
 */
async function fetchRealElevationForCoordinates(
  coords: [number, number][], // [lat, lng]
  signal?: AbortSignal
): Promise<number[] | null> {
  if (coords.length === 0) return null;

  try {
    // Muestrear hasta 160 puntos en bloques paralelos de 80 para conservar puertos y rampas reales
    const maxSamples = Math.min(160, coords.length);
    const step = maxSamples > 1 ? (coords.length - 1) / (maxSamples - 1) : 1;
    const sampledIndices: number[] = [];
    for (let i = 0; i < maxSamples; i++) {
      sampledIndices.push(Math.round(i * step));
    }

    const chunkSize = 80;
    const chunkPromises: Promise<number[] | null>[] = [];
    for (let start = 0; start < sampledIndices.length; start += chunkSize) {
      const slice = sampledIndices.slice(start, start + chunkSize);
      const lats = slice.map((idx) => coords[idx][0].toFixed(4)).join(',');
      const lngs = slice.map((idx) => coords[idx][1].toFixed(4)).join(',');
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lngs}`;
      chunkPromises.push(
        fetchJsonWithTimeout(url, 4500, signal).then((data) =>
          Array.isArray(data?.elevation) && data.elevation.length === slice.length
            ? (data.elevation as number[])
            : null
        )
      );
    }

    const chunkResults = await Promise.all(chunkPromises);
    if (chunkResults.some((c) => c === null)) {
      return null;
    }

    const rawElevations = chunkResults.flat() as number[];
    if (rawElevations.length !== sampledIndices.length) {
      return null;
    }

    // Interpolar las elevaciones para cada una de las coordenadas completas de la ruta
    const fullElevations: number[] = [];
    for (let i = 0; i < coords.length; i++) {
      const fraction = coords.length > 1 ? i / (coords.length - 1) : 0;
      const pos = fraction * (rawElevations.length - 1);
      const low = Math.floor(pos);
      const high = Math.min(rawElevations.length - 1, Math.ceil(pos));
      const subFraction = pos - low;
      const ele = Math.round(rawElevations[low] * (1 - subFraction) + rawElevations[high] * subFraction);
      fullElevations.push(ele);
    }

    return fullElevations;
  } catch (err) {
    console.warn('No se pudo obtener la elevación DEM en línea, aplicando modelo topográfico local:', err);
    return null;
  }
}

/**
 * Escanea mediante radar topográfico (Open-Meteo Elevation DEM) las 12 direcciones
 * cardinales alrededor de un punto (lat, lng) y devuelve ángulos separados >= 60°
 * ordenados de mayor a menor ganancia de altitud de montaña.
 */
async function findBestMountainAngles(
  centerLat: number,
  centerLng: number,
  probeRadiusKm = 5.0,
  signal?: AbortSignal
): Promise<number[]> {
  const defaultAngles = [0.85, 2.30, 3.80, 5.35];
  const cacheKey = `${centerLat.toFixed(2)},${centerLng.toFixed(2)},${Math.round(probeRadiusKm)}`;
  const cached = mountainAngleCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.angles;
  }

  try {
    const latDelta = 1 / 111.0;
    const lngDelta = 1 / (111.0 * Math.cos((centerLat * Math.PI) / 180));

    const numDirections = 12;
    const midKm = Math.max(0.8, probeRadiusKm * 0.58);
    const farKm = Math.max(1.5, probeRadiusKm * 1.12);

    const lats: string[] = [centerLat.toFixed(4)];
    const lngs: string[] = [centerLng.toFixed(4)];
    const angles: number[] = [];

    for (let i = 0; i < numDirections; i++) {
      const theta = (i * 2 * Math.PI) / numDirections;
      angles.push(theta);
      // Muestra intermedia (pie de monte)
      lats.push((centerLat + midKm * Math.sin(theta) * latDelta).toFixed(4));
      lngs.push((centerLng + midKm * Math.cos(theta) * lngDelta).toFixed(4));
      // Muestra lejana (cumbre / sierra)
      lats.push((centerLat + farKm * Math.sin(theta) * latDelta).toFixed(4));
      lngs.push((centerLng + farKm * Math.cos(theta) * lngDelta).toFixed(4));
    }

    const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats.join(',')}&longitude=${lngs.join(',')}`;
    const data = await fetchJsonWithTimeout(url, 3500, signal);
    const elevations: number[] = data?.elevation;
    if (!Array.isArray(elevations) || elevations.length < 1 + numDirections * 2) {
      return defaultAngles;
    }

    const baseEle = elevations[0];
    const scoredAngles: { angle: number; score: number }[] = [];

    for (let i = 0; i < numDirections; i++) {
      const eleMid = elevations[1 + i * 2];
      const eleFar = elevations[1 + i * 2 + 1];
      const maxGain = Math.max(eleMid - baseEle, eleFar - baseEle);
      const avgGain = ((eleMid - baseEle) + (eleFar - baseEle)) / 2;
      scoredAngles.push({
        angle: angles[i],
        score: maxGain * 0.7 + avgGain * 0.3,
      });
    }

    scoredAngles.sort((a, b) => b.score - a.score);

    // Supresión no-máxima angular (>= 60°) para que las variantes exploren sierras distintas
    const distinctAngles: number[] = [];
    const angleDiff = (a: number, b: number) => {
      const d = Math.abs(a - b) % (2 * Math.PI);
      return d > Math.PI ? 2 * Math.PI - d : d;
    };
    for (const candidate of scoredAngles) {
      if (distinctAngles.every((chosen) => angleDiff(chosen, candidate.angle) >= 1.04)) {
        distinctAngles.push(candidate.angle);
      }
    }
    for (const candidate of scoredAngles) {
      if (!distinctAngles.includes(candidate.angle)) {
        distinctAngles.push(candidate.angle);
      }
    }

    if (mountainAngleCache.size >= 40) {
      const firstKey = mountainAngleCache.keys().next().value;
      if (firstKey) mountainAngleCache.delete(firstKey);
    }
    mountainAngleCache.set(cacheKey, { angles: distinctAngles, expiresAt: Date.now() + RADAR_CACHE_TTL_MS });
    return distinctAngles;
  } catch {
    return defaultAngles;
  }
}

/**
 * Genera una ruta en bucle o pasando por puntos personalizados (Inicio, Puntos de Paso 1..N, Final) que:
 * - Para MTB y Trail: Prioriza incursiones en montes, pistas forestales, sendas de tierra y sierras cercanas.
 * - Para Ciclismo Carretera: Prioriza carreteras comarcales y secundarias de mínimo tráfico, evitando autovías.
 * - Para Running: Prioriza paseos peatonales, parques y aceras anchas.
 * - Respeta todos los puntos de paso marcados por el usuario y calibra la distancia con OSRM para que coincida con la distancia objetivo.
 * - Calcula el desnivel acumulado y el perfil altimétrico a partir de datos topográficos reales.
 */
export async function generateRealRoadLoop(
  centerLat: number,
  centerLng: number,
  targetDistanceKm: number,
  sport: SportType,
  seedVariant = 0,
  customWaypoints?: CustomRouteWaypoints,
  signal?: AbortSignal
): Promise<GeneratedRoute> {
  const profile = (sport === 'cycling' || sport === 'mtb') ? 'bike' : 'foot';
  const isMountainSport = sport === 'mtb' || sport === 'trail';

  // Determinar punto de inicio efectivo y punto final efectivo
  const startLat = customWaypoints?.startPoint ? customWaypoints.startPoint[0] : centerLat;
  const startLng = customWaypoints?.startPoint ? customWaypoints.startPoint[1] : centerLng;

  const endLat = customWaypoints?.endPoint ? customWaypoints.endPoint[0] : startLat;
  const endLng = customWaypoints?.endPoint ? customWaypoints.endPoint[1] : startLng;

  const viaPoints = customWaypoints?.viaPoints || [];
  const isPointToPoint = haversineDistanceKm(startLat, startLng, endLat, endLng) > 0.15;
  const hasCustomPoints = viaPoints.length > 0 || isPointToPoint;

  // Caché rápida para evitar recalcular trazados idénticos al cambiar pestañas o ajustes
  const viaKey = viaPoints.map(([la, ln]) => `${la.toFixed(4)},${ln.toFixed(4)}`).join(';');
  const routeCacheKey = `${startLat.toFixed(4)},${startLng.toFixed(4)}|${endLat.toFixed(4)},${endLng.toFixed(4)}|${viaKey}|${sport}|${targetDistanceKm.toFixed(1)}|${seedVariant}`;
  const cachedRouteEntry = routeCache.get(routeCacheKey);
  if (cachedRouteEntry && cachedRouteEntry.expiresAt > Date.now()) {
    return cachedRouteEntry.route;
  }

  const latDeltaPerKm = 1 / 111.0;
  const lngDeltaPerKm = 1 / (111.0 * Math.cos((startLat * Math.PI) / 180));

  // Detectar si el punto de salida está en el valle de Xinzo de Limia / A Limia
  const isXinzoArea = Math.abs(startLat - 42.0630) < 0.08 && Math.abs(startLng - (-7.7240)) < 0.08;

  let terrainDescription = '';
  let customRouteTitle = '';

  if (sport === 'mtb') {
    terrainDescription = '85% Pistas de monte, caminos de tierra y cortafuegos | 15% Enlace rural (Bajo tráfico)';
  } else if (sport === 'trail') {
    terrainDescription = '90% Senderos de tierra, calzadas tradicionales y caminos de monte | 10% Pista compacta';
  } else if (sport === 'cycling') {
    terrainDescription = '95% Carreteras comarcales secundarias y vías locales (Bajo tráfico rodado)';
  } else {
    terrainDescription = '80% Aceras, paseos peatonales y parques | 20% Calles tranquilas';
  }

  // Diferir el escaneo de radar topográfico en modo puntos personalizados salvo que haga falta extender el bucle
  let detectedMountainAngles: number[] | null = null;
  const ensureMountainAngles = async (): Promise<number[]> => {
    if (detectedMountainAngles) return detectedMountainAngles;
    const refLat = viaPoints.length > 0 ? viaPoints[viaPoints.length - 1][0] : startLat;
    const refLng = viaPoints.length > 0 ? viaPoints[viaPoints.length - 1][1] : startLng;
    detectedMountainAngles = await findBestMountainAngles(
      refLat,
      refLng,
      Math.max(1.5, targetDistanceKm / 3.0),
      signal
    );
    return detectedMountainAngles;
  };

  if (isMountainSport && !isXinzoArea && !hasCustomPoints) {
    await ensureMountainAngles();
  }

  // 1. CONSTRUCCIÓN DE WAYPOINTS PARA MTB Y TRAIL (INCURSIÓN EN MONTAÑA CON BUCLES ABIERTOS)
  const buildMountainWaypoints = (scaleFactor: number, seed: number): [number, number][] => {
    if (isXinzoArea) {
      const sector = XINZO_MOUNTAIN_SECTORS[seed % XINZO_MOUNTAIN_SECTORS.length];
      customRouteTitle = `${sport === 'mtb' ? 'Ruta BTT' : 'Trail'} ${sector.shortName}`;

      const distToEntryKm = haversineDistanceKm(startLat, startLng, sector.entryLat, sector.entryLng);
      const stemRoundTripKm = distToEntryKm * 2.45;

      // Si la distancia objetivo permite llegar a la falda del monte y hacer bucle amplio en sus pistas forestales:
      if (targetDistanceKm >= stemRoundTripKm + 0.8) {
        const baseReach = Math.max(0.22, (targetDistanceKm - stemRoundTripKm) / 6.2);
        const reach = baseReach * scaleFactor;
        const apexLat = sector.entryLat + sector.dirLat * reach;
        const apexLng = sector.entryLng + sector.dirLng * reach;
        const spreadFactor = Math.min(3.4, Math.max(0.45, reach));

        const m1: [number, number] = [
          apexLng + sector.perpLng * spreadFactor,
          apexLat + sector.perpLat * spreadFactor,
        ];
        const m2: [number, number] = [
          apexLng - sector.perpLng * spreadFactor,
          apexLat - sector.perpLat * spreadFactor,
        ];

        return [[startLng, startLat], m1, m2, [startLng, startLat]];
      }

      // Para distancias manuales cortas donde el pie de monte queda lejos, abrir bucle radial amplio (±0.40 rad):
      const baseAngle = Math.atan2(
        (sector.entryLat - startLat) / latDeltaPerKm,
        (sector.entryLng - startLng) / lngDeltaPerKm
      );
      const peakKm = Math.max(0.4, targetDistanceKm * 0.24 * scaleFactor);
      const wpPeak1: [number, number] = [
        startLng + peakKm * Math.cos(baseAngle + 0.40) * lngDeltaPerKm,
        startLat + peakKm * Math.sin(baseAngle + 0.40) * latDeltaPerKm,
      ];
      const wpPeak2: [number, number] = [
        startLng + (peakKm * 0.95) * Math.cos(baseAngle - 0.40) * lngDeltaPerKm,
        startLat + (peakKm * 0.95) * Math.sin(baseAngle - 0.40) * latDeltaPerKm,
      ];

      return [[startLng, startLat], wpPeak1, wpPeak2, [startLng, startLat]];
    }

    const activeAngles = detectedMountainAngles || [0.85, 2.30, 3.80, 5.35];
    const baseAngle = activeAngles[seed % Math.min(6, activeAngles.length)];
    customRouteTitle = `${sport === 'mtb' ? 'Ruta BTT Incursión en Sierra' : 'Trail de Montaña'}`;

    const peakKm = Math.max(0.4, targetDistanceKm * 0.24 * scaleFactor);
    const wpPeak1: [number, number] = [
      startLng + peakKm * Math.cos(baseAngle + 0.40) * lngDeltaPerKm,
      startLat + peakKm * Math.sin(baseAngle + 0.40) * latDeltaPerKm,
    ];
    const wpPeak2: [number, number] = [
      startLng + (peakKm * 0.95) * Math.cos(baseAngle - 0.40) * lngDeltaPerKm,
      startLat + (peakKm * 0.95) * Math.sin(baseAngle - 0.40) * latDeltaPerKm,
    ];

    return [[startLng, startLat], wpPeak1, wpPeak2, [startLng, startLat]];
  };

  // 2. CONSTRUCCIÓN DE WAYPOINTS PARA CARRETERA Y RUNNING (POLÍGONO EQUILIBRADO)
  const buildRoadWaypoints = (radiusKm: number, seed: number): [number, number][] => {
    const roadAngles = [0.65, 2.10, 3.65, 5.15];
    const baseAngle = roadAngles[seed % roadAngles.length];

    const circleCenterLat = startLat + (radiusKm * Math.sin(baseAngle)) * latDeltaPerKm;
    const circleCenterLng = startLng + (radiusKm * Math.cos(baseAngle)) * lngDeltaPerKm;

    const angle1 = baseAngle + Math.PI + (2 * Math.PI / 3);
    const angle2 = baseAngle + Math.PI + (4 * Math.PI / 3);

    const wp1: [number, number] = [
      circleCenterLng + radiusKm * Math.cos(angle1) * lngDeltaPerKm,
      circleCenterLat + radiusKm * Math.sin(angle1) * latDeltaPerKm,
    ];
    const wp2: [number, number] = [
      circleCenterLng + radiusKm * Math.cos(angle2) * lngDeltaPerKm,
      circleCenterLat + radiusKm * Math.sin(angle2) * latDeltaPerKm,
    ];

    return [[startLng, startLat], wp1, wp2, [startLng, startLat]];
  };

  // Función auxiliar para consultar BRouter (especialista en pistas/senderos OSM: mtb, hiking-mountain, fastbike-lowtraffic)
  // con fallback automático a OSRM si BRouter no responde.
  const queryOsrm = async (waypointsLngLat: [number, number][]) => {
    if (signal?.aborted) return null;
    const brouterProfile =
      sport === 'mtb'
        ? 'mtb'
        : sport === 'trail' || sport === 'hiking'
        ? 'hiking-mountain'
        : sport === 'cycling'
        ? 'fastbike-lowtraffic'
        : 'hiking-beta';

    // 1. Intentar con BRouter (prioriza highway=track, highway=path y caminos de tierra frente a carreteras asfaltadas)
    const fetchBrouter = async (pts: [number, number][]): Promise<{ feat: any | null; canNudge: boolean }> => {
      if (signal?.aborted) return { feat: null, canNudge: false };
      const lonlats = pts
        .map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`)
        .join('|');
      const brouterUrl = `https://brouter.de/brouter?lonlats=${lonlats}&profile=${brouterProfile}&alternativeidx=0&format=geojson`;

      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      signal?.addEventListener('abort', onExternalAbort, { once: true });
      const timeoutId = setTimeout(() => controller.abort(), 5500);
      try {
        const res = await fetch(brouterUrl, { signal: controller.signal });
        if (!res.ok) {
          // Solo reintentar con nudge en fallos de encaje (400), nunca en saturación (429) o error de servidor (5xx)
          return { feat: null, canNudge: res.status === 400 };
        }
        const data = await res.json();
        const feat = data?.features?.[0] || null;
        return { feat, canNudge: !feat };
      } catch {
        return { feat: null, canNudge: false };
      } finally {
        clearTimeout(timeoutId);
        signal?.removeEventListener('abort', onExternalAbort);
      }
    };

    try {
      const firstAttempt = await fetchBrouter(waypointsLngLat);
      let feat = firstAttempt.feat;
      // Si algún vértice intermedio cayó en medio del monte lejos de una pista mapeada,
      // desplazar ligeramente los puntos intermedios (~350m) para enganchar la pista forestal más cercana
      if (!feat && firstAttempt.canNudge && waypointsLngLat.length > 2 && !signal?.aborted) {
        const nudged = waypointsLngLat.map(([lon, lat], idx) => {
          if (idx === 0 || idx === waypointsLngLat.length - 1) return [lon, lat] as [number, number];
          return [lon + 0.0035, lat - 0.0030] as [number, number];
        });
        const retryAttempt = await fetchBrouter(nudged);
        feat = retryAttempt.feat;
      }

      if (feat && feat.geometry?.coordinates?.length > 1) {
        const rawCoords: number[][] = feat.geometry.coordinates;
        const cleanedCoords = trimDeadEndSalientes(rawCoords, viaPoints);
        const wasTrimmed = cleanedCoords.length < rawCoords.length;
        const rawLengthM = parseFloat(feat.properties?.['track-length']) || calcPolylineMeters(rawCoords);
        const cleanedLengthM = wasTrimmed
          ? calcPolylineMeters(cleanedCoords)
          : rawLengthM;
        const rawAscendM = parseFloat(feat.properties?.['filtered ascend']) || 0;
        // Si se recortaron salientes, recalcular desnivel con precisión desde las cotas SRTM filtradas del track limpio
        const filteredAscendM = wasTrimmed ? undefined : rawAscendM;

        feat.geometry.coordinates = cleanedCoords;

        // Analizar el desglose real de superficie a partir de las etiquetas OSM de cada tramo (messages)
        let surfaceBreakdown: string | undefined;
        let offroadPct = 0;
        const msgs: any[] = feat.properties?.messages;
        if (Array.isArray(msgs) && msgs.length > 1) {
          let trackMeters = 0;
          let pathMeters = 0;
          let roadMeters = 0;
          for (let i = 1; i < msgs.length; i++) {
            const segMeters = parseFloat(msgs[i][3]) || 0;
            const tags = String(msgs[i][9] || '');
            if (
              tags.includes('highway=path') ||
              tags.includes('highway=footway') ||
              tags.includes('highway=bridleway') ||
              tags.includes('highway=steps')
            ) {
              pathMeters += segMeters;
            } else if (
              tags.includes('highway=track') ||
              tags.includes('surface=ground') ||
              tags.includes('surface=dirt') ||
              tags.includes('surface=earth') ||
              tags.includes('surface=gravel') ||
              tags.includes('surface=unpaved') ||
              tags.includes('surface=compacted') ||
              tags.includes('surface=fine_gravel')
            ) {
              trackMeters += segMeters;
            } else {
              roadMeters += segMeters;
            }
          }
          const totalM = trackMeters + pathMeters + roadMeters;
          if (totalM > 0 && isMountainSport) {
            const pctTrack = Math.round((trackMeters / totalM) * 100);
            const pctPath = Math.round((pathMeters / totalM) * 100);
            const pctRoad = Math.max(0, 100 - pctTrack - pctPath);
            offroadPct = pctTrack + pctPath;
            surfaceBreakdown = `${pctTrack}% Pista de monte · ${pctPath}% Sendero · ${pctRoad}% Enlace`;
          }
        }

        return {
          distance: cleanedLengthM,
          geometry: feat.geometry,
          brouterAscentM: filteredAscendM,
          brouterSurfaceBreakdown: surfaceBreakdown,
          offroadPct,
          usedFallbackOsrm: false,
        };
      }
    } catch {
      // Continuar con fallback OSRM
    }

    if (signal?.aborted) return null;

    // 2. Fallback: OSRM
    const coordString = waypointsLngLat
      .map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`)
      .join(';');
    const osrmUrl = `https://router.project-osrm.org/route/v1/${profile}/${coordString}?overview=full&geometries=geojson&steps=false`;
    const data = await fetchJsonWithTimeout(osrmUrl, 6000, signal);
    if (data?.code === 'Ok' && data.routes && data.routes.length > 0) {
      const route = data.routes[0];
      if (route.geometry?.coordinates?.length > 1) {
        const cleanedCoords = trimDeadEndSalientes(route.geometry.coordinates, viaPoints);
        if (cleanedCoords.length < route.geometry.coordinates.length) {
          route.geometry.coordinates = cleanedCoords;
          route.distance = calcPolylineMeters(cleanedCoords);
        }
      }
      route.usedFallbackOsrm = true;
      return route;
    }
    return null;
  };

  // Intentar consultar OSRM con calibración dinámica
  try {
    let bestRouteData: any = null;

    if (hasCustomPoints) {
      // ============================================================================
      // MODO PUNTOS PERSONALIZADOS (INICIO -> PUNTOS DE PASO 1..N -> FINAL + CALIBRACIÓN DE DISTANCIA)
      // ============================================================================
      customRouteTitle = viaPoints.length > 0
        ? `Ruta a Medida (${viaPoints.length} ${viaPoints.length === 1 ? 'pto de paso' : 'ptos de paso'})`
        : 'Ruta Punto a Punto a Medida';

      // Construir cadena base obligatoria en formato [lng, lat]
      const mandatoryWaypoints: [number, number][] = [
        [startLng, startLat],
        ...viaPoints.map(([lat, lng]) => [lng, lat] as [number, number]),
        [endLng, endLat],
      ];

      // Si es circular (Start == End) y solo hay 1 punto de paso, añadimos un ligero desvío lateral
      // en el regreso para que la ruta base no vuelva exactamente por la misma carretera/camino
      const baseQueryWaypoints = [...mandatoryWaypoints];
      if (!isPointToPoint && viaPoints.length === 1) {
        const [vLat, vLng] = viaPoints[0];
        const midLat = (startLat + vLat) / 2;
        const midLng = (startLng + vLng) / 2;
        const dLat = vLat - startLat;
        const dLng = vLng - startLng;
        // Vector perpendicular para abrir el bucle de retorno
        const sideSign = seedVariant % 2 === 0 ? 1 : -1;
        const retLat = midLat + (-dLng * 0.28 * sideSign);
        const retLng = midLng + (dLat * 0.28 * sideSign);
        baseQueryWaypoints.splice(2, 0, [retLng, retLat]);
      }

      const baseRoute = await queryOsrm(baseQueryWaypoints);
      if (baseRoute) {
        bestRouteData = baseRoute;
        const baseDistKm = baseRoute.distance / 1000;

        // Si la ruta directa por los puntos marcados es más corta que el objetivo (>8% por debajo),
        // inyectamos un bucle de extensión calibrado (priorizando la montaña en MTB/Trail)
        if (baseDistKm < targetDistanceKm * 0.92) {
          const prevPt = mandatoryWaypoints[mandatoryWaypoints.length - 2]; // [lng, lat] del último punto de paso (o inicio)
          const lastPt = mandatoryWaypoints[mandatoryWaypoints.length - 1]; // [lng, lat] de la meta

          const anchorLng = (prevPt[0] + lastPt[0]) / 2;
          const anchorLat = (prevPt[1] + lastPt[1]) / 2;

          // Elegir ángulo de incursión: en MTB/Trail hacia la mayor cota de montaña detectada;
          // en Carretera/Running perpendicular al último tramo
          let extAngle = 0.85;
          if (isMountainSport) {
            const angles = await ensureMountainAngles();
            extAngle = angles[seedVariant % Math.min(4, angles.length)];
          } else {
            const segAngle = Math.atan2(
              (lastPt[1] - prevPt[1]) / latDeltaPerKm,
              (lastPt[0] - prevPt[0]) / lngDeltaPerKm
            );
            extAngle = segAngle + (seedVariant % 2 === 0 ? Math.PI / 2 : -Math.PI / 2);
          }

          const neededExtraKm = Math.max(1.5, targetDistanceKm - baseDistKm * 0.82);
          let extReachKm = Math.max(0.8, neededExtraKm / 3.1);

          for (let attempt = 0; attempt < 2; attempt++) {
            const ext1: [number, number] = [
              anchorLng + extReachKm * Math.cos(extAngle + 0.26) * lngDeltaPerKm,
              anchorLat + extReachKm * Math.sin(extAngle + 0.26) * latDeltaPerKm,
            ];
            const ext2: [number, number] = [
              anchorLng + (extReachKm * 0.95) * Math.cos(extAngle - 0.26) * lngDeltaPerKm,
              anchorLat + (extReachKm * 0.95) * Math.sin(extAngle - 0.26) * latDeltaPerKm,
            ];

            const extendedWaypoints: [number, number][] = [
              ...mandatoryWaypoints.slice(0, mandatoryWaypoints.length - 1),
              ext1,
              ext2,
              lastPt,
            ];

            const candidateRoute = await queryOsrm(extendedWaypoints);
            if (candidateRoute) {
              const candDistKm = candidateRoute.distance / 1000;
              const prevBestDistKm = bestRouteData.distance / 1000;

              if (Math.abs(candDistKm - targetDistanceKm) < Math.abs(prevBestDistKm - targetDistanceKm)) {
                bestRouteData = candidateRoute;
              }

              const diffPct = Math.abs(candDistKm - targetDistanceKm) / targetDistanceKm;
              if (diffPct <= 0.08) {
                break;
              }

              if (attempt === 0) {
                // Calibrar el alcance de la extensión según la respuesta real de la red de caminos OSRM
                const retainedBaseKm = baseDistKm * 0.72;
                const actualAddedKm = Math.max(0.6, candDistKm - retainedBaseKm);
                const desiredAddedKm = Math.max(0.6, targetDistanceKm - retainedBaseKm);
                extReachKm = Math.max(0.4, extReachKm * Math.pow(desiredAddedKm / actualAddedKm, 0.88));
              }
            }
          }
        }
      }
    } else {
      // ============================================================================
      // MODO BUCLE AUTOMÁTICO CON EVALUACIÓN PARALELA + CALIBRACIÓN RÁPIDA (1-2 RTT)
      // ============================================================================
      const baseScale = 1.0;
      const baseRoadRadius = Math.max(0.6, targetDistanceKm / (sport === 'cycling' ? 7.2 : 6.8));

      const scoreCandidate = (r: any): number => {
        const distKm = (r?.distance || 0) / 1000;
        const errPct = Math.abs(distKm - targetDistanceKm) / Math.max(1, targetDistanceKm);
        const offroadBonus = isMountainSport && typeof r?.offroadPct === 'number' ? r.offroadPct * 0.25 : 0;
        return errPct * 100 - offroadBonus;
      };

      const candidateWaypoints = isMountainSport
        ? [
            { scale: baseScale, seed: seedVariant, wps: buildMountainWaypoints(baseScale, seedVariant) },
            {
              scale: 0.78,
              seed: !isXinzoArea ? seedVariant + 1 : seedVariant,
              wps: buildMountainWaypoints(0.78, !isXinzoArea ? seedVariant + 1 : seedVariant),
            },
          ]
        : [
            { scale: baseRoadRadius, seed: seedVariant, wps: buildRoadWaypoints(baseRoadRadius, seedVariant) },
          ];

      const parallelResults = await Promise.allSettled(
        candidateWaypoints.map(async (cand) => ({
          cand,
          route: await queryOsrm(cand.wps),
        }))
      );

      let chosenScaleOrRadius = isMountainSport ? baseScale : baseRoadRadius;
      let chosenSeed = seedVariant;
      let bestScore = Infinity;

      for (const res of parallelResults) {
        if (res.status === 'fulfilled' && res.value.route) {
          const r = res.value.route;
          const sc = scoreCandidate(r);
          if (!bestRouteData || sc < bestScore) {
            bestRouteData = r;
            bestScore = sc;
            chosenScaleOrRadius = res.value.cand.scale;
            chosenSeed = res.value.cand.seed;
          }
        }
      }

      // Un único ajuste fino si la distancia se desvía > 8%
      if (bestRouteData && !signal?.aborted) {
        const distKm = bestRouteData.distance / 1000;
        const diffPct = Math.abs(distKm - targetDistanceKm) / targetDistanceKm;
        if (diffPct > 0.08 && distKm > 0.2) {
          const correction = targetDistanceKm / distKm;
          const refinedScaleOrRadius = isMountainSport
            ? Math.max(0.08, chosenScaleOrRadius * Math.pow(correction, 0.9))
            : Math.max(0.4, chosenScaleOrRadius * Math.pow(correction, 0.9));

          const refinedWps = isMountainSport
            ? buildMountainWaypoints(refinedScaleOrRadius, chosenSeed)
            : buildRoadWaypoints(refinedScaleOrRadius, chosenSeed);

          const refinedRoute = await queryOsrm(refinedWps);
          if (refinedRoute) {
            const refinedDistKm = refinedRoute.distance / 1000;
            if (Math.abs(refinedDistKm - targetDistanceKm) < Math.abs(distKm - targetDistanceKm)) {
              bestRouteData = refinedRoute;
            }
          }
        }
      }
    }

    if (bestRouteData) {
      const rawCoords: number[][] = bestRouteData.geometry.coordinates;
      const coords: [number, number][] = rawCoords.map((c) => [c[1], c[0]]);
      const actualDistanceKm = Math.round((bestRouteData.distance / 1000) * 10) / 10;

      if (bestRouteData.brouterSurfaceBreakdown) {
        terrainDescription = bestRouteData.brouterSurfaceBreakdown;
      } else if (bestRouteData.usedFallbackOsrm) {
        terrainDescription = 'Enlace vial alternativo (fallback OSRM — comprobar pistas locales)';
      }

      let paceMinPerKm = 5.2;
      if (sport === 'cycling') paceMinPerKm = 2.4;
      else if (sport === 'mtb') paceMinPerKm = 3.6;
      else if (sport === 'trail') paceMinPerKm = 6.5;

      const estimatedTimeMin = Math.round(actualDistanceKm * paceMinPerKm);

      // Si BRouter ya devolvió elevación 3D SRTM en cada coordenada [lon, lat, ele], usarla directamente;
      // de lo contrario consultar Open-Meteo Elevation DEM
      const hasEmbedded3dEle = rawCoords.length > 0 && rawCoords[0].length >= 3 && typeof rawCoords[0][2] === 'number';
      const realElevations = hasEmbedded3dEle
        ? rawCoords.map((c) => Math.round(Number(c[2])))
        : await fetchRealElevationForCoordinates(coords, signal);

      const points: RoutePoint[] = [];
      const elevationProfile: { distanceKm: number; elevationM: number }[] = [];
      let currentDist = 0;
      let totalAscentM = 0;

      const baseElevation = 620; // Cota media de Xinzo / A Limia

      if (realElevations && realElevations.length === coords.length) {
        let prevFilteredEle = realElevations[0];

        for (let i = 0; i < coords.length; i++) {
          const [lat, lng] = coords[i];
          if (i > 0) {
            const [pLat, pLng] = coords[i - 1];
            currentDist += haversineDistanceKm(pLat, pLng, lat, lng);
          }

          const ele = realElevations[i];
          points.push({ lat, lng, elevationM: ele });

          // Filtro de ruido de 2.0 metros para acumulación realista de desnivel (estándar Garmin / Strava)
          const diff = ele - prevFilteredEle;
          if (diff >= 2.0) {
            totalAscentM += diff;
            prevFilteredEle = ele;
          } else if (diff <= -2.0) {
            prevFilteredEle = ele;
          }

          if (i % 3 === 0 || i === coords.length - 1) {
            elevationProfile.push({
              distanceKm: Math.round(currentDist * 10) / 10,
              elevationM: ele,
            });
          }
        }

        if (typeof bestRouteData.brouterAscentM === 'number' && bestRouteData.brouterAscentM > 0) {
          totalAscentM = bestRouteData.brouterAscentM;
        }
      } else {
        // Fallback topográfico realista si la API de elevación no responde:
        const eleGainPerKm = sport === 'mtb' ? 24 : sport === 'trail' ? 32 : 14;
        const totalTargetAscent = Math.round(actualDistanceKm * eleGainPerKm);

        let prevEle = baseElevation;
        for (let i = 0; i < coords.length; i++) {
          const [lat, lng] = coords[i];
          if (i > 0) {
            const [pLat, pLng] = coords[i - 1];
            currentDist += haversineDistanceKm(pLat, pLng, lat, lng);
          }

          const fraction = coords.length > 1 ? i / (coords.length - 1) : 0;
          const ele = Math.round(
            baseElevation +
            (totalTargetAscent * 0.35) * Math.sin(fraction * Math.PI * 2 + seedVariant) +
            (totalTargetAscent * 0.20) * Math.sin(fraction * Math.PI * 6) +
            (totalTargetAscent * 0.10) * Math.cos(fraction * Math.PI * 10)
          );

          if (i > 0) {
            const dEle = ele - prevEle;
            if (dEle > 1.5) totalAscentM += dEle;
          }
          prevEle = ele;

          points.push({ lat, lng, elevationM: ele });
          if (i % 3 === 0 || i === coords.length - 1) {
            elevationProfile.push({
              distanceKm: Math.round(currentDist * 10) / 10,
              elevationM: ele,
            });
          }
        }
      }

      const sportLabels: Record<SportType, string> = {
        mtb: 'Ruta MTB Monte & Pistas Forestales',
        trail: 'Senda de Monte & Trail Running',
        cycling: 'Circuito Carretera Secundaria Tranquila',
        running: 'Ruta Running Asfalto & Paseo',
        hiking: 'Ruta de Senderismo',
        walking: 'Caminata y Paseo Activo',
        swimming: 'Sesión de Natación',
        cardio: 'Sesión Cardio & Fitness',
        strength_mobility: 'Paseo Activo',
      };

      const baseName = customRouteTitle || `${sportLabels[sport]}`;
      const name = `${baseName} ${actualDistanceKm}k`;
      const gpxContent = buildGpxXml(name, points);

      const generated: GeneratedRoute = {
        id: `route-real-${sport}-${actualDistanceKm}k-${seedVariant}`,
        name,
        sport,
        distanceKm: actualDistanceKm,
        elevationGainM: Math.max(15, Math.round(totalAscentM)),
        estimatedTimeMin,
        terrainType: terrainDescription,
        coordinates: coords,
        elevationProfile,
        gpxContent,
      };

      if (routeCache.size >= 40) {
        const oldestKey = routeCache.keys().next().value;
        if (oldestKey) routeCache.delete(oldestKey);
      }
      routeCache.set(routeCacheKey, { route: generated, expiresAt: Date.now() + ROUTE_CACHE_TTL_MS });

      return generated;
    }
  } catch (err) {
    console.warn('Error en cálculo OSRM, recurriendo al trazado geométrico:', err);
  }

  // Fallback geométrico con desnivel realista
  return fallbackGeometricLoop(centerLat, centerLng, targetDistanceKm, sport, seedVariant);
}

function fallbackGeometricLoop(
  centerLat: number,
  centerLng: number,
  targetDistanceKm: number,
  sport: SportType,
  seedVariant: number
): GeneratedRoute {
  const windingFactor = sport === 'trail' || sport === 'mtb' ? 1.45 : 1.25;
  const radiusKm = (targetDistanceKm / windingFactor) / (2 * Math.PI);
  const latDeltaPerKm = 1 / 111.0;
  const lngDeltaPerKm = 1 / (111.0 * Math.cos((centerLat * Math.PI) / 180));

  const numPoints = 50;
  const points: RoutePoint[] = [];
  const coords: [number, number][] = [];
  const elevationProfile: { distanceKm: number; elevationM: number }[] = [];

  const angleOffset = (seedVariant * 1.2) % (2 * Math.PI);
  const loopCenterLat = centerLat + (radiusKm * 0.7 * Math.sin(angleOffset)) * latDeltaPerKm;
  const loopCenterLng = centerLng + (radiusKm * 0.7 * Math.cos(angleOffset)) * lngDeltaPerKm;

  let currentDist = 0;
  let totalAscentM = 0;
  const baseElevation = 620;
  let prevEle = baseElevation;

  const expectedGain = Math.round(targetDistanceKm * (sport === 'mtb' ? 24 : sport === 'cycling' ? 14 : 20));

  for (let i = 0; i <= numPoints; i++) {
    const fraction = i / numPoints;
    const angle = angleOffset + fraction * 2 * Math.PI;
    const blendWeight = Math.sin(fraction * Math.PI);

    let lat = centerLat * (1 - blendWeight) + (loopCenterLat + radiusKm * Math.sin(angle) * latDeltaPerKm) * blendWeight;
    let lng = centerLng * (1 - blendWeight) + (loopCenterLng + radiusKm * Math.cos(angle) * lngDeltaPerKm) * blendWeight;

    if (i === 0 || i === numPoints) {
      lat = centerLat;
      lng = centerLng;
    }

    const ele = Math.round(
      baseElevation +
      (expectedGain * 0.35) * Math.sin(angle * 2) +
      (expectedGain * 0.15) * Math.sin(angle * 5)
    );

    if (i > 0) {
      const prevPt = points[i - 1];
      currentDist += haversineDistanceKm(prevPt.lat, prevPt.lng, lat, lng);
      const dEle = ele - prevEle;
      if (dEle > 1.5) totalAscentM += dEle;
    }
    prevEle = ele;

    points.push({ lat, lng, elevationM: ele });
    coords.push([lat, lng]);
    elevationProfile.push({
      distanceKm: Math.round(currentDist * 10) / 10,
      elevationM: ele,
    });
  }

  const actualDist = Math.round(currentDist * 10) / 10;
  const name = `Bucle ${actualDist}k`;

  return {
    id: `route-fallback-${actualDist}k`,
    name,
    sport,
    distanceKm: actualDist,
    elevationGainM: Math.max(120, Math.round(totalAscentM)),
    estimatedTimeMin: Math.round(actualDist * (sport === 'cycling' ? 2.4 : sport === 'mtb' ? 3.6 : 5.2)),
    terrainType: sport === 'mtb' ? 'Pistas forestales y monte' : 'Caminos secundarios',
    coordinates: coords,
    elevationProfile,
    gpxContent: buildGpxXml(name, points),
  };
}

function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
