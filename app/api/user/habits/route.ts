import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
import { initDb, updateUserHabit } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';

const HabitUpdateSchema = z.object({
  currentStreakDays: z.number().int().min(0).max(10000).optional(),
  longestStreakDays: z.number().int().min(0).max(10000).optional(),
  todayCompleted: z.boolean().optional(),
  todayCompletedWorkoutTitle: z.string().trim().max(120).optional(),
  reminderEnabled: z.boolean().optional(),
  reminderTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Formato de hora HH:MM inválido').optional(),
  weeklyDaysActive: z.array(z.boolean()).length(7, 'Debe contener exactamente 7 días').optional(),
}).strict();

export async function POST(request: Request) {
  await initDb();
  const user = await getCurrentUser();

  if (!user) {
    return NextResponse.json(
      { success: false, error: 'No autorizado' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  // Rate limiting: máximo 60 actualizaciones de hábitos por minuto por usuario
  const rateLimit = checkRateLimit(`habits-post:${user.userId}`, 60, 60 * 1000);
  if (!rateLimit.success) {
    return NextResponse.json(
      { success: false, error: `Demasiadas peticiones. Espera ${rateLimit.resetSeconds} segundos.` },
      { status: 429, headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) } }
    );
  }

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = HabitUpdateSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'Datos de hábito inválidos.',
          ...(process.env.NODE_ENV !== 'production' ? { details: parsed.error.issues } : {}),
        },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const updated = await updateUserHabit(user.userId, parsed.data);
    return NextResponse.json({ success: true, habit: updated }, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (error: any) {
    console.error('Error al actualizar hábito:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno al actualizar el hábito.' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
