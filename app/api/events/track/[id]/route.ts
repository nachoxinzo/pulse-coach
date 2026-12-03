import { NextResponse } from 'next/server';
import { getCurrentUser, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
import { POPULAR_EVENTS_DATABASE } from '@/lib/events-database';
import { getUserCustomEventGpx } from '@/lib/db';
import { parseGpxXml } from '@/lib/gpx-parser';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!id || id.length > 128) {
    return NextResponse.json(
      { success: false, error: 'Identificador de evento inválido.' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const curated = POPULAR_EVENTS_DATABASE.find((e) => e.id === id);
  if (curated) {
    return NextResponse.json(
      {
        success: true,
        coordinates: curated.coordinates,
        elevationProfile: curated.elevationProfile,
        gpxContent: curated.gpxContent,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const user = await getCurrentUser().catch(() => null);
  if (!user) {
    return NextResponse.json(
      { success: false, error: 'Track no disponible.' },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  try {
    const gpx = await getUserCustomEventGpx(user.userId, id);
    if (!gpx) {
      return NextResponse.json(
        { success: false, error: 'Track GPX no encontrado.' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const parsed = parseGpxXml(gpx);
    return NextResponse.json(
      {
        success: true,
        coordinates: parsed.coordinates,
        elevationProfile: parsed.elevationProfile,
        gpxContent: gpx,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('Error loading event track:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      { success: false, error: 'No se pudo procesar el track GPX del evento.' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
