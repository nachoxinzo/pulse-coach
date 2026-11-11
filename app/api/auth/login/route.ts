import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb, initDb } from '@/lib/db';
import { verifyPassword, createSessionToken, COOKIE_NAME } from '@/lib/auth';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

const LoginSchema = z.object({
  email: z.string().trim().email('Introduce un correo electrónico válido.').max(180),
  password: z.string().min(1, 'Introduce tu contraseña.').max(256),
});

export async function POST(request: Request) {
  try {
    const clientIp = getClientIp(request);
    const rateLimit = checkRateLimit(`login:${clientIp}`, 5, 15 * 60 * 1000); // 5 intentos cada 15 min
    if (!rateLimit.success) {
      return NextResponse.json(
        {
          success: false,
          error: `Demasiados intentos fallidos. Por seguridad, espera ${rateLimit.resetSeconds} segundos antes de volver a intentar.`,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.resetSeconds) },
        }
      );
    }

    await initDb();
    const rawBody = await request.json().catch(() => null);
    const parsed = LoginSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Datos de inicio de sesión inválidos.' },
        { status: 400 }
      );
    }

    const { email, password } = parsed.data;
    const cleanEmail = email.toLowerCase();

    // Rate limiting a nivel de cuenta para mitigar ataques de fuerza bruta distribuidos
    const accountRateLimit = checkRateLimit(`login:acct:${cleanEmail}`, 5, 15 * 60 * 1000);
    if (!accountRateLimit.success) {
      return NextResponse.json(
        {
          success: false,
          error: `Esta cuenta ha superado el número de intentos fallidos permitidos. Espera ${accountRateLimit.resetSeconds} segundos por seguridad.`,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(accountRateLimit.resetSeconds) },
        }
      );
    }

    const db = getDb();

    const res = await db.execute({
      sql: 'SELECT id, email, password_hash, name, primary_device FROM users WHERE email = ?',
      args: [cleanEmail],
    });

    if (res.rows.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Credenciales incorrectas o usuario no encontrado.' },
        { status: 401 }
      );
    }

    const user = res.rows[0];
    const passwordValid = verifyPassword(password, String(user.password_hash));

    if (!passwordValid) {
      return NextResponse.json(
        { success: false, error: 'Credenciales incorrectas o usuario no encontrado.' },
        { status: 401 }
      );
    }

    const sessionPayload = {
      userId: String(user.id),
      email: String(user.email),
      name: String(user.name),
      primaryDevice: String(user.primary_device) as any,
    };

    const token = await createSessionToken(sessionPayload);

    const response = NextResponse.json({
      success: true,
      user: sessionPayload,
    });

    response.cookies.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 14,
    });

    return response;
  } catch (error: any) {
    console.error('Error en inicio de sesión:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno al procesar el inicio de sesión.' },
      { status: 500 }
    );
  }
}
