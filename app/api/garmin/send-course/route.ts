import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
import { getGarminClient } from '@/lib/garmin-sync';
import { checkRateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const CoursePointSchema = z.object({
  name: z.string().trim().min(1).max(40).default('Punto'),
  pointType: z.union([z.number().int().min(0).max(50), z.string().max(24)]).optional(),
  garminPointType: z.number().int().min(0).max(50).optional(),
  distanceMeters: z.number().finite().min(0).max(1000000).optional(),
  distance: z.number().finite().min(0).max(1000000).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  latitude: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  elevationM: z.number().finite().min(-500).max(9000).optional(),
  elevation: z.number().finite().min(-500).max(9000).optional(),
}).refine(
  (cp) => (typeof cp.lat === 'number' || typeof cp.latitude === 'number') && (typeof cp.lng === 'number' || typeof cp.longitude === 'number'),
  { message: 'Cada CoursePoint debe incluir latitud y longitud válidas.' }
);

const SendCourseSchema = z.object({
  name: z.string().trim().min(1, 'El nombre de la ruta es obligatorio.').max(80),
  sport: z.string().max(40).optional(),
  coordinates: z.array(z.tuple([
    z.number().finite().min(-90).max(90),
    z.number().finite().min(-180).max(180),
  ])).max(10000).optional(),
  elevationProfile: z.array(z.object({
    distanceKm: z.number().finite().min(0).optional(),
    elevationM: z.number().finite().min(-500).max(9000).optional(),
  })).max(10000).optional(),
  gpxContent: z.string().max(2 * 1024 * 1024, 'El archivo GPX no puede superar 2MB.').optional(),
  coursePoints: z.array(CoursePointSchema).max(500).optional(),
}).refine(data => data.coordinates || data.gpxContent, {
  message: 'Se requieren coordenadas georreferenciadas o archivo GPX.',
});

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000; // Radio de la Tierra en metros
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function parseRawPointsFromGpx(gpx: string): { latitude: number; longitude: number; elevation: number }[] {
  if (gpx.length > 2 * 1024 * 1024) return [];
  const points: { latitude: number; longitude: number; elevation: number }[] = [];
  
  // Parser estrictamente delimitado por bloque <trkpt> (Anti-ReDoS y sin cross-scanning)
  const trkptRegex = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/gi;
  let match;
  let count = 0;
  
  while ((match = trkptRegex.exec(gpx)) !== null && count < 10000) {
    count++;
    const attrs = match[1];
    const inner = match[2];

    const latMatch = attrs.match(/lat=["'](-?\d+(?:\.\d+)?)["']/i);
    const lonMatch = attrs.match(/lon=["'](-?\d+(?:\.\d+)?)["']/i);
    if (!latMatch || !lonMatch) continue;

    const lat = parseFloat(latMatch[1]);
    const lon = parseFloat(lonMatch[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;

    const eleMatch = inner.match(/<ele>(-?\d+(?:\.\d+)?)<\/ele>/i);
    const ele = eleMatch ? parseFloat(eleMatch[1]) : 620;

    points.push({
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lon.toFixed(6)),
      elevation: !Number.isFinite(ele) ? 620 : Math.round(ele),
    });
  }
  return points;
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Acceso no autorizado. Inicia sesión para transferir trayectos a Garmin.' },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    // Rate limit: 5 envíos de cursos cada 10 minutos por usuario
    const rateLimit = checkRateLimit(`send-course:${user.userId}`, 5, 10 * 60 * 1000);
    if (!rateLimit.success) {
      return NextResponse.json(
        { success: false, error: `Límite de envíos excedido. Espera ${rateLimit.resetSeconds} segundos antes de enviar otro trayecto.` },
        { status: 429, headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) } }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = SendCourseSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Datos de ruta incompletos o inválidos.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const { name, sport, coordinates, elevationProfile, gpxContent, coursePoints: rawCoursePoints } = parsed.data;

    const garmin = await getGarminClient(user.userId);
    if (!garmin) {
      return NextResponse.json(
        { 
          success: false, 
          error: 'No hay sesión activa de Garmin Connect vinculada a tu cuenta de usuario. Por favor verifica tus credenciales.' 
        },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    // Mapeo de actividad en Garmin Connect: 1 = Running, 2 = Ciclismo/MTB, 3 = Senderismo/Trail
    let activityTypeId = 1;
    let speedMps = 3.33; // ~5:00 min/km para carrera a pie
    if (sport === 'cycling' || sport === 'mtb') {
      activityTypeId = 2;
      speedMps = 5.55; // ~20 km/h para ciclismo
    } else if (sport === 'trail' || sport === 'hiking') {
      activityTypeId = 3;
      speedMps = 2.5; // ~15:00 min/km para montaña técnica
    }

    const cleanName = name.slice(0, 48);

    // Extraer puntos con su altitud real del GPX si está disponible
    let rawPoints: { latitude: number; longitude: number; elevation: number }[] = [];
    if (gpxContent) {
      rawPoints = parseRawPointsFromGpx(gpxContent);
    }

    // Si no vino GPX, construir desde coordinates y elevationProfile
    if (rawPoints.length === 0 && Array.isArray(coordinates)) {
      rawPoints = coordinates.map((coord: [number, number], idx: number) => {
        let ele = 620;
        if (Array.isArray(elevationProfile) && elevationProfile.length > 0) {
          const profileIdx = Math.min(
            elevationProfile.length - 1,
            Math.floor((idx / Math.max(1, coordinates.length - 1)) * (elevationProfile.length - 1))
          );
          ele = elevationProfile[profileIdx]?.elevationM || 620;
        }
        return {
          latitude: Number(coord[0].toFixed(6)),
          longitude: Number(coord[1].toFixed(6)),
          elevation: ele,
        };
      });
    }

    if (rawPoints.length < 2) {
      return NextResponse.json(
        { success: false, error: 'La ruta no contiene suficientes puntos georreferenciados válidos.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    // Calcular métricas altimétricas y distancias reales requeridas por Garmin Connect
    const startTimeMs = Date.now();
    let cumulativeDistMeters = 0;
    let totalGainMeters = 0;
    let totalLossMeters = 0;
    let minEle = rawPoints[0].elevation;
    let maxEle = rawPoints[0].elevation;

    const geoPoints = rawPoints.map((pt, idx) => {
      if (idx > 0) {
        const prev = rawPoints[idx - 1];
        cumulativeDistMeters += haversineMeters(prev.latitude, prev.longitude, pt.latitude, pt.longitude);
        const diff = pt.elevation - prev.elevation;
        if (diff > 0) totalGainMeters += diff;
        else totalLossMeters += Math.abs(diff);
      }
      if (pt.elevation < minEle) minEle = pt.elevation;
      if (pt.elevation > maxEle) maxEle = pt.elevation;

      const elapsedSeconds = Math.round(cumulativeDistMeters / speedMps);

      return {
        latitude: pt.latitude,
        longitude: pt.longitude,
        elevation: pt.elevation,
        distance: Number(cumulativeDistMeters.toFixed(1)),
        timestamp: startTimeMs + elapsedSeconds * 1000,
      };
    });

    // Formatear CoursePoints de nutrición e hidratación si han sido suministrados
    const formattedCoursePoints = Array.isArray(rawCoursePoints)
      ? rawCoursePoints.map((cp) => {
          const latVal = cp.lat ?? cp.latitude ?? 0;
          const lngVal = cp.lng ?? cp.longitude ?? 0;
          return {
            name: String(cp.name || 'Punto').slice(0, 32),
            pointType:
              typeof cp.garminPointType === 'number'
                ? cp.garminPointType
                : typeof cp.pointType === 'number'
                ? cp.pointType
                : cp.pointType === 'Water'
                ? 2
                : cp.pointType === 'Food'
                ? 3
                : 1,
            distance: Number(cp.distanceMeters ?? cp.distance ?? 0),
            latitude: Number(latVal.toFixed(6)),
            longitude: Number(lngVal.toFixed(6)),
            elevation: Math.round(Number(cp.elevationM ?? cp.elevation ?? 0)),
          };
        })
      : [];

    // Construcción del payload oficial de Garmin Connect con todos los campos de elevación y distancia requeridos
    const coursePayload = {
      activityTypePk: activityTypeId,
      hasTurnDetectionDisabled: false,
      geoPoints,
      courseLines: [],
      coursePoints: formattedCoursePoints,
      startPoint: geoPoints[0],
      elapsedSeconds: Math.round(cumulativeDistMeters / speedMps),
      openStreetMap: false,
      coordinateSystem: 'WGS84',
      rulePK: 2, // Privado por defecto
      courseName: cleanName,
      matchedToSegments: false,
      includeLaps: false,
      hasPaceBand: false,
      hasPowerGuide: false,
      favorite: false,
      speedMeterPerSecond: speedMps,
      sourceTypeId: 3,
      distanceMeter: Number(cumulativeDistMeters.toFixed(1)),
      elevationGainMeter: Math.round(totalGainMeters),
      elevationLossMeter: Math.round(totalLossMeters),
      minElevation: Math.round(minEle),
      maxElevation: Math.round(maxEle),
    };

    // Llamada directa a la API oficial de cursos de Garmin Connect
    const result = await (garmin as any).client.connectapi('/course-service/course', {
      method: 'POST',
      json: coursePayload,
    });

    const courseId = result?.courseId || result?.id;
    const courseUrl = courseId ? `https://connect.garmin.com/modern/course/${courseId}` : undefined;

    return NextResponse.json(
      {
        success: true,
        courseId,
        courseUrl,
        distanceMeters: coursePayload.distanceMeter,
        elevationGainMeters: coursePayload.elevationGainMeter,
        coursePointsCount: formattedCoursePoints.length,
        message: formattedCoursePoints.length > 0
          ? `¡Trayecto enviado a Garmin Connect con ${formattedCoursePoints.length} avisos de nutrición e hidratación programados!`
          : '¡Trayecto enviado con éxito a tu cuenta de Garmin Connect con distancia y desnivel oficial!',
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (error: any) {
    console.error('Error enviando curso a Garmin:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Ocurrió un error al procesar o enviar el trayecto a Garmin Connect.',
      },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
