import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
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

export async function GET() {
  await initDb();
  const user = await getCurrentUser();

  // Si no hay usuario autenticado, devolver datos mock de demostración seguros sin exponer datos de ningún usuario
  if (!user) {
    return NextResponse.json(
      {
        authenticated: false,
        user: null,
        metrics: INITIAL_BIOMETRICS,
        activities: RECENT_ACTIVITIES,
        habit: INITIAL_NON_ZERO_HABIT,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const targetUserId = user.userId;
  let metrics = await getUserBiometrics(targetUserId);
  if (!metrics) {
    await seedUserData(targetUserId);
    metrics = await getUserBiometrics(targetUserId);
  }

  const activities = await getUserActivities(targetUserId);
  const habit = await getUserHabit(targetUserId);

  return NextResponse.json(
    {
      authenticated: true,
      user: user,
      metrics: metrics || INITIAL_BIOMETRICS,
      activities: activities.length > 0 ? activities : RECENT_ACTIVITIES,
      habit: habit || INITIAL_NON_ZERO_HABIT,
    },
    { headers: PRIVATE_NO_STORE_HEADERS }
  );
}

export async function PUT(request: Request) {
  await initDb();
  const user = await getCurrentUser();

  if (!user) {
    return NextResponse.json(
      { success: false, error: 'No autorizado' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  // Rate limiting: máximo 60 actualizaciones biométricas por minuto por usuario
  const rateLimit = checkRateLimit(`user-data-put:${user.userId}`, 60, 60 * 1000);
  if (!rateLimit.success) {
    return NextResponse.json(
      { success: false, error: `Demasiadas peticiones. Espera ${rateLimit.resetSeconds} segundos.` },
      { status: 429, headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) } }
    );
  }

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = BiometricsUpdateSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'Datos de métricas biométricas inválidos.',
          ...(process.env.NODE_ENV !== 'production' ? { details: parsed.error.issues } : {}),
        },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    await updateUserBiometrics(user.userId, parsed.data);
    const updated = await getUserBiometrics(user.userId);

    return NextResponse.json({ success: true, metrics: updated }, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (error: any) {
    console.error('Error al actualizar datos de usuario:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno al actualizar los datos biométricos.' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
