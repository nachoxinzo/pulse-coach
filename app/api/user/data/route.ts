import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { 
  initDb, 
  getUserBiometrics, 
  getUserActivities, 
  getUserHabit, 
  updateUserBiometrics, 
  seedUserData 
} from '@/lib/db';
import { INITIAL_BIOMETRICS, INITIAL_NON_ZERO_HABIT, RECENT_ACTIVITIES } from '@/lib/mock-data';

const BiometricsUpdateSchema = z.object({
  bodyBattery: z.number().int().min(0).max(100).optional(),
  bodyBatteryTrend: z.enum(['charging', 'draining', 'stable']).optional(),
  hrvStatus: z.enum(['balanced', 'unbalanced', 'low']).optional(),
  hrvValueMs: z.number().int().min(0).max(300).optional(),
  sleepScore: z.number().int().min(0).max(100).optional(),
  sleepHours: z.number().min(0).max(24).optional(),
  deepSleepHours: z.number().min(0).max(24).optional(),
  stressLevel: z.number().int().min(0).max(100).optional(),
  trainingReadiness: z.number().int().min(0).max(100).optional(),
  acuteLoad: z.number().int().min(0).max(5000).optional(),
  chronicLoad: z.number().int().min(0).max(5000).optional(),
  acwr: z.number().min(0).max(5).optional(),
  acwrStatus: z.enum(['recuperacion', 'optimo', 'sobrecarga', 'alto_riesgo']).optional(),
  vo2Max: z.number().int().min(10).max(95).optional(),
}).strict();

export async function GET(request: Request) {
  await initDb();
  const user = await getCurrentUser();
  const { searchParams } = new URL(request.url);
  const forceSync = searchParams.get('sync') === 'true' || searchParams.get('refresh') === 'true';

  // Si no hay usuario autenticado, devolver datos mock de demostración seguros sin exponer datos de ningún usuario
  if (!user) {
    return NextResponse.json({
      authenticated: false,
      user: null,
      metrics: INITIAL_BIOMETRICS,
      activities: RECENT_ACTIVITIES,
      habit: INITIAL_NON_ZERO_HABIT,
    });
  }

  const targetUserId = user.userId;
  let metrics = await getUserBiometrics(targetUserId);
  if (!metrics) {
    await seedUserData(targetUserId);
    metrics = await getUserBiometrics(targetUserId);
  }

  let activities = await getUserActivities(targetUserId);
  const isMock = activities.some((a) => a.id.startsWith('act-'));

  // Calcular si la sincronización está obsoleta (más de 15 minutos sin refresco o datos iniciales vacíos/mock)
  const lastSyncTime = metrics?.updatedAt ? new Date(metrics.updatedAt).getTime() : 0;
  const isStale = lastSyncTime === 0 || (Date.now() - lastSyncTime > 15 * 60 * 1000);

  // Solo sincronizar si el usuario lo solicita explícitamente (forceSync) o si tiene sesión Garmin propia y datos obsoletos
  if (forceSync || (isStale && !isMock)) {
    try {
      const { getGarminClient, syncRealGarminData } = await import('@/lib/garmin-sync');
      const hasGarmin = await getGarminClient(targetUserId);
      if (hasGarmin) {
        const syncRes = await syncRealGarminData(targetUserId);
        if (syncRes.success) {
          activities = await getUserActivities(targetUserId);
          metrics = await getUserBiometrics(targetUserId);
        }
      }
    } catch (e) {
      console.warn('Auto-sync Garmin en user/data:', e);
    }
  }

  const habit = await getUserHabit(targetUserId);

  return NextResponse.json({
    authenticated: true,
    user: user,
    metrics: metrics || INITIAL_BIOMETRICS,
    activities: activities.length > 0 ? activities : RECENT_ACTIVITIES,
    habit: habit || INITIAL_NON_ZERO_HABIT,
  });
}

export async function PUT(request: Request) {
  await initDb();
  const user = await getCurrentUser();

  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado' }, { status: 401 });
  }

  // Rate limiting: máximo 60 actualizaciones biométricas por minuto por usuario
  const rateLimit = checkRateLimit(`user-data-put:${user.userId}`, 60, 60 * 1000);
  if (!rateLimit.success) {
    return NextResponse.json(
      { success: false, error: `Demasiadas peticiones. Espera ${rateLimit.resetSeconds} segundos.` },
      { status: 429, headers: { 'Retry-After': String(rateLimit.resetSeconds) } }
    );
  }

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = BiometricsUpdateSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Datos de métricas biométricas inválidos.', details: parsed.error.issues },
        { status: 400 }
      );
    }

    await updateUserBiometrics(user.userId, parsed.data);
    const updated = await getUserBiometrics(user.userId);

    return NextResponse.json({ success: true, metrics: updated });
  } catch (error: any) {
    console.error('Error al actualizar datos de usuario:', error);
    return NextResponse.json({ success: false, error: 'Error interno al actualizar los datos biométricos.' }, { status: 500 });
  }
}
