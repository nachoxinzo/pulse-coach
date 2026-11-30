import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
import { GearOwnershipError, getUserGear, saveUserGear } from '@/lib/db';
import { fetchGarminGear } from '@/lib/garmin-gear';
import { checkRateLimit } from '@/lib/rate-limit';

const GearComponentSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  currentKm: z.number().finite().min(0).max(200000),
  maxKm: z.number().int().min(1).max(200000),
  lastReplacedDate: z.string().max(40).optional(),
  status: z.enum(['good', 'warning', 'replace']).default('good'),
});

const GearItemSchema = z.object({
  id: z.string().min(1).max(100),
  garminUuid: z.string().max(100).optional(),
  name: z.string().trim().min(1).max(120),
  brand: z.string().trim().max(80).default(''),
  model: z.string().trim().max(80).default(''),
  type: z.enum(['shoes', 'bike']),
  sportType: z.enum(['running', 'trail', 'walking', 'hiking', 'cycling', 'mtb', 'swimming', 'strength_mobility', 'cardio']),
  currentKm: z.number().finite().min(0).max(200000),
  maxKm: z.number().int().min(1).max(200000),
  purchaseDate: z.string().max(40),
  isDefault: z.boolean().default(false),
  isRetired: z.boolean().default(false),
  status: z.enum(['new', 'good', 'warning', 'replace', 'danger', 'retired']).default('good'),
  components: z.array(GearComponentSchema).max(30).optional(),
});

const SaveGearPayloadSchema = z.object({
  gear: z.array(GearItemSchema).max(50),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        {
          success: false,
          gear: [],
          message: 'Inicia sesión para consultar y sincronizar tu equipamiento.',
        },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const targetUserId = user.userId;

    const rateLimit = checkRateLimit(`gear-get:${targetUserId}`, 10, 5 * 60 * 1000);
    if (!rateLimit.success) {
      return NextResponse.json(
        {
          success: false,
          gear: [],
          message: `Demasiadas consultas de equipamiento. Espera ${rateLimit.resetSeconds} segundos.`,
        },
        {
          status: 429,
          headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) },
        }
      );
    }

    // Extraer material real desde Garmin Connect para el usuario autenticado
    const garminResult = await fetchGarminGear(targetUserId);

    if (garminResult.success && garminResult.gear.length > 0) {
      try {
        await saveUserGear(targetUserId, garminResult.gear);
      } catch (dbErr) {
        console.warn('Aviso guardando gear en base de datos:', dbErr);
      }

      return NextResponse.json(
        {
          success: true,
          source: 'garmin',
          gear: garminResult.gear,
          message: garminResult.message,
        },
        { headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    // Si falló Garmin Connect o no devolvió datos, intentar recuperar lo guardado en BD
    const dbGear = await getUserGear(targetUserId);
    if (dbGear.length > 0) {
      return NextResponse.json(
        {
          success: true,
          source: 'database',
          gear: dbGear,
          message: 'Equipamiento cargado desde la base de datos.',
        },
        { headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        success: garminResult.success,
        source: 'garmin',
        gear: garminResult.gear,
        message: garminResult.message,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (error: any) {
    console.error('Error en API /api/garmin/gear:', error);
    return NextResponse.json(
      {
        success: false,
        gear: [],
        error: 'Error interno al procesar el equipamiento de Garmin.',
      },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'No autorizado' },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    // Rate limiting: máximo 30 operaciones de guardado de equipamiento por minuto
    const rateLimit = checkRateLimit(`gear-save:${user.userId}`, 30, 60 * 1000);
    if (!rateLimit.success) {
      return NextResponse.json(
        {
          success: false,
          error: `Demasiadas solicitudes. Por favor espera ${rateLimit.resetSeconds} segundos antes de volver a guardar tu equipamiento.`,
        },
        {
          status: 429,
          headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) },
        }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = SaveGearPayloadSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'Lista de equipamiento inválida.',
          ...(process.env.NODE_ENV !== 'production' ? { details: parsed.error.issues } : {}),
        },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    await saveUserGear(user.userId, parsed.data.gear as any);

    return NextResponse.json(
      {
        success: true,
        message: 'Equipamiento guardado correctamente.',
        count: parsed.data.gear.length,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (error: any) {
    if (error instanceof GearOwnershipError) {
      return NextResponse.json(
        { success: false, error: 'No autorizado para modificar este equipamiento.' },
        { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }
    console.error('Error guardando equipamiento en API:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Error interno al guardar el equipamiento.',
      },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
