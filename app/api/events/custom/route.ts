import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
import {
  getUserCustomEvents,
  createUserCustomEvent,
  deleteUserCustomEvent,
} from '@/lib/db';
import { geocodePlaceName, resolveLocationCoords } from '@/lib/spain-geo';
import { checkRateLimit } from '@/lib/rate-limit';

const CreateCustomEventSchema = z.object({
  name: z.string().trim().min(2).max(120),
  sport: z.enum(['running', 'trail', 'cycling', 'mtb']),
  isoDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  location: z.string().trim().min(2).max(120),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  distanceKm: z.number().min(0.5).max(500),
  elevationGainM: z.number().int().min(0).max(20000).optional(),
  registrationUrl: z
    .string()
    .trim()
    .max(300)
    .refine(
      (v) => v === '' || v.startsWith('https://') || v.startsWith('http://'),
      'La URL debe comenzar por http:// o https://'
    )
    .optional(),
  notes: z.string().trim().max(500).optional(),
  gpxContent: z.string().max(2_000_000).optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: 'Sesión no autenticada.' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  try {
    const events = await getUserCustomEvents(user.userId);
    return NextResponse.json({ success: true, events }, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    console.error('Error listing custom events:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      { success: false, error: 'Error consultando tus carreras personalizadas.' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: 'Inicia sesión para guardar carreras en tu calendario privado.' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const rateLimit = checkRateLimit(`events-custom:${user.userId}`, 20, 60 * 1000);
  if (!rateLimit.success) {
    return NextResponse.json(
      {
        success: false,
        error: `Demasiadas operaciones. Espera ${rateLimit.resetSeconds} segundos.`,
      },
      {
        status: 429,
        headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) },
      }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { success: false, error: 'Datos JSON no válidos.' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const parsed = CreateCustomEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Revisa los campos de la carrera (nombre, fecha YYYY-MM-DD, lugar y distancia).' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  try {
    let lat = parsed.data.lat;
    let lng = parsed.data.lng;
    if (lat === undefined || lng === undefined) {
      const geo = await geocodePlaceName(parsed.data.location);
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
      } else {
        const local = resolveLocationCoords(parsed.data.location);
        lat = local.lat;
        lng = local.lng;
      }
    }

    const created = await createUserCustomEvent(user.userId, {
      name: parsed.data.name,
      sport: parsed.data.sport,
      isoDate: parsed.data.isoDate,
      location: parsed.data.location,
      lat,
      lng,
      distanceKm: parsed.data.distanceKm,
      elevationGainM: parsed.data.elevationGainM,
      registrationUrl: parsed.data.registrationUrl || undefined,
      notes: parsed.data.notes || undefined,
      gpxContent: parsed.data.gpxContent || undefined,
    });

    return NextResponse.json(
      { success: true, event: created },
      { status: 201, headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('Error creating custom event:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      { success: false, error: 'No se pudo guardar la carrera personalizada.' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: 'Sesión no autenticada.' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const { searchParams } = new URL(req.url);
  const id = (searchParams.get('id') || '').trim();
  if (!id || id.length > 128) {
    return NextResponse.json(
      { success: false, error: 'Identificador de carrera inválido.' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  try {
    const deleted = await deleteUserCustomEvent(user.userId, id);
    if (!deleted) {
      return NextResponse.json(
        { success: false, error: 'Carrera no encontrada.' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }
    return NextResponse.json({ success: true }, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (err) {
    console.error('Error deleting custom event:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      { success: false, error: 'No se pudo eliminar la carrera.' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
