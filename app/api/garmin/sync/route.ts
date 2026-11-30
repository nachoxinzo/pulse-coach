import { NextResponse } from 'next/server';
import { getCurrentUser, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
import { syncRealGarminData } from '@/lib/garmin-sync';
import { getUserActivities, getUserBiometrics } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: 'Por favor, regístrate o inicia sesión antes de sincronizar tus actividades con Garmin Connect.',
        },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const targetUserId = user.userId;

    // Rate limiting: máximo 1 sincronización manual cada 2 minutos por usuario
    const rateLimit = checkRateLimit(`garmin-sync:${targetUserId}`, 1, 2 * 60 * 1000);
    if (!rateLimit.success) {
      return NextResponse.json(
        {
          success: false,
          error: `Has sincronizado recientemente. Por favor espera ${rateLimit.resetSeconds} segundos antes de volver a sincronizar.`,
        },
        {
          status: 429,
          headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) },
        }
      );
    }

    const syncRes = await syncRealGarminData(targetUserId);
    if (!syncRes.success) {
      return NextResponse.json(
        {
          success: false,
          error: syncRes.message,
        },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const activities = await getUserActivities(targetUserId);
    const metrics = await getUserBiometrics(targetUserId);

    return NextResponse.json(
      {
        success: true,
        message: syncRes.message,
        activitiesCount: syncRes.activitiesCount,
        activities,
        metrics,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (error: any) {
    console.error('Error sincronizando con Garmin:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Error interno al conectar con Garmin Connect. Inténtalo de nuevo más tarde.',
      },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
