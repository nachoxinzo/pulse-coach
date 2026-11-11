import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { getUserGear, saveUserGear } from '@/lib/db';
import { fetchGarminGear } from '@/lib/garmin-gear';
import { checkRateLimit } from '@/lib/rate-limit';

const GearItemSchema = z.object({
  id: z.string().min(1).max(100),
  garminUuid: z.string().max(100).optional(),
  name: z.string().trim().min(1).max(120),
  brand: z.string().trim().max(80).default(''),
  model: z.string().trim().max(80).default(''),
  type: z.enum(['shoes', 'bike']),
  sportType: z.enum(['running', 'trail', 'walking', 'cycling', 'mtb', 'swimming', 'strength_mobility', 'cardio']),
  currentKm: z.number().min(0).max(100000),
  maxKm: z.number().int().min(1).max(200000),
  purchaseDate: z.string().max(40),
  isDefault: z.boolean().default(false),
  isRetired: z.boolean().default(false),
  status: z.enum(['new', 'good', 'warning', 'danger', 'retired']).default('good'),
  components: z.record(z.string(), z.any()).optional(),
});

const SaveGearPayloadSchema = z.object({
  gear: z.array(GearItemSchema).max(50),
});

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({
        success: false,
        gear: [],
        message: 'Inicia sesión para consultar y sincronizar tu equipamiento.',
      }, { status: 401 });
    }

    const targetUserId = user.userId;

    // Extraer material real desde Garmin Connect para el usuario autenticado
    const garminResult = await fetchGarminGear(targetUserId);

    if (garminResult.success && garminResult.gear.length > 0) {
      try {
        await saveUserGear(targetUserId, garminResult.gear);
      } catch (dbErr) {
        console.warn('Aviso guardando gear en base de datos:', dbErr);
      }

      return NextResponse.json({
        success: true,
        source: 'garmin',
        gear: garminResult.gear,
        message: garminResult.message,
      });
    }

    // Si falló Garmin Connect o no devolvió datos, intentar recuperar lo guardado en BD
    const dbGear = await getUserGear(targetUserId);
    if (dbGear.length > 0) {
      return NextResponse.json({
        success: true,
        source: 'database',
        gear: dbGear,
        message: 'Equipamiento cargado desde la base de datos.',
      });
    }

    return NextResponse.json({
      success: garminResult.success,
      source: 'garmin',
      gear: garminResult.gear,
      message: garminResult.message,
    });
  } catch (error: any) {
    console.error('Error en API /api/garmin/gear:', error);
    return NextResponse.json({
      success: false,
      gear: [],
      error: 'Error interno al procesar el equipamiento de Garmin.',
    }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'No autorizado' }, { status: 401 });
    }

    // Rate limiting: máximo 30 operaciones de guardado de equipamiento por minuto
    const rateLimit = checkRateLimit(`gear-save:${user.userId}`, 30, 60 * 1000);
    if (!rateLimit.success) {
      return NextResponse.json(
        {
          success: false,
          error: `Demasiadas solicitudes. Por favor espera ${rateLimit.resetSeconds} segundos antes de volver a guardar tu equipamiento.`,
        },
        { status: 429, headers: { 'Retry-After': String(rateLimit.resetSeconds) } }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = SaveGearPayloadSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Lista de equipamiento inválida.', details: parsed.error.issues },
        { status: 400 }
      );
    }

    await saveUserGear(user.userId, parsed.data.gear as any);

    return NextResponse.json({
      success: true,
      message: 'Equipamiento guardado correctamente.',
      count: parsed.data.gear.length,
    });
  } catch (error: any) {
    console.error('Error guardando equipamiento en API:', error);
    return NextResponse.json({
      success: false,
      error: 'Error interno al guardar el equipamiento.',
    }, { status: 500 });
  }
}
