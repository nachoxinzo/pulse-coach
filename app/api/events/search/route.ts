import { NextResponse } from 'next/server';
import { getCurrentUser, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
import { searchNearbyEvents } from '@/lib/events-live';
import { geocodePlaceName, resolveLocationCoords } from '@/lib/spain-geo';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { SportType } from '@/types';

const ALLOWED_SPORTS = new Set<string>(['all', 'running', 'trail', 'cycling', 'mtb']);

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rateLimit = checkRateLimit(`events-search:${ip}`, 40, 60 * 1000);
  if (!rateLimit.success) {
    return NextResponse.json(
      {
        success: false,
        error: `Demasiadas búsquedas en poco tiempo. Espera ${rateLimit.resetSeconds} segundos.`,
      },
      {
        status: 429,
        headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) },
      }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const city = (searchParams.get('city') || '').trim();
    const rawLat = parseFloat(searchParams.get('lat') || '');
    const rawLng = parseFloat(searchParams.get('lng') || '');
    const rawRadius = parseInt(searchParams.get('radiusKm') || '100', 10);
    const rawSport = (searchParams.get('sport') || 'all').trim();
    const q = (searchParams.get('q') || '').trim().slice(0, 100);
    const includePast = searchParams.get('includePast') === 'true';
    const rawFrom = (searchParams.get('fromDate') || '').trim();
    const rawTo = (searchParams.get('toDate') || '').trim();
    const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : undefined;
    const toDate = /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : undefined;
    const vo2Max = parseFloat(searchParams.get('vo2Max') || '45');
    const acwr = parseFloat(searchParams.get('acwr') || '1.0');
    const readiness = parseFloat(searchParams.get('readiness') || '70');

    let lat = Number.isFinite(rawLat) && rawLat >= -90 && rawLat <= 90 ? rawLat : 42.0635;
    let lng = Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180 ? rawLng : -7.7244;
    let centerLabel = searchParams.get('label') || 'Xinzo de Limia (Ourense)';

    if (city) {
      const geocoded = await geocodePlaceName(city);
      if (geocoded) {
        lat = geocoded.lat;
        lng = geocoded.lng;
        centerLabel = geocoded.label;
      } else {
        const localFallback = resolveLocationCoords(city);
        if (localFallback.matchedTown) {
          lat = localFallback.lat;
          lng = localFallback.lng;
          centerLabel = localFallback.matchedTown;
        }
      }
    }

    const radiusKm = Number.isFinite(rawRadius) ? Math.max(10, Math.min(1000, rawRadius)) : 100;
    const sport: SportType | 'all' = ALLOWED_SPORTS.has(rawSport)
      ? (rawSport as SportType | 'all')
      : 'all';

    // Sesión opcional para incluir Garmin Calendar + carreras personalizadas sin provocar 401 en modo demo
    const user = await getCurrentUser().catch(() => null);

    const result = await searchNearbyEvents({
      lat,
      lng,
      radiusKm,
      sport,
      q,
      includePast,
      fromDate,
      toDate,
      vo2Max: Number.isFinite(vo2Max) ? vo2Max : 45,
      acwr: Number.isFinite(acwr) ? acwr : 1.0,
      trainingReadiness: Number.isFinite(readiness) ? readiness : undefined,
      userId: user?.userId || null,
    });

    return NextResponse.json(
      {
        success: true,
        center: { lat, lng, label: centerLabel },
        radiusKm,
        dateRange: { fromDate: fromDate || null, toDate: toDate || null },
        events: result.events,
        sources: result.sourcesUsed,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('Error searching nearby events:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      { success: false, error: 'No se pudieron consultar los eventos cercanos en este momento.' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
