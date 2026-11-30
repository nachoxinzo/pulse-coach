import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb, initDb } from '@/lib/db';
import { verifyPasswordAsync, DUMMY_PASSWORD_HASH, createSessionToken, COOKIE_NAME, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
import { checkRateLimit, resetRateLimit, getClientIp } from '@/lib/rate-limit';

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
          headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) },
        }
      );
    }

    await initDb();
    const rawBody = await request.json().catch(() => null);
    const parsed = LoginSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Datos de inicio de sesión inválidos.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const { email, password } = parsed.data;
    const cleanEmail = email.toLowerCase();

    // Limitar por combinación IP+cuenta antes de autenticar para evitar bloqueo DoS a terceros
    const ipAcctKey = `login:ip-acct:${clientIp}:${cleanEmail}`;
    const ipAcctRateLimit = checkRateLimit(ipAcctKey, 5, 15 * 60 * 1000);
    if (!ipAcctRateLimit.success) {
      return NextResponse.json(
        {
          success: false,
          error: `Demasiados intentos para esta cuenta desde tu conexión. Espera ${ipAcctRateLimit.resetSeconds} segundos por seguridad.`,
        },
        {
          status: 429,
          headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(ipAcctRateLimit.resetSeconds) },
        }
      );
    }

    const db = getDb();

    const res = await db.execute({
      sql: 'SELECT id, email, password_hash, name, primary_device FROM users WHERE email = ?',
      args: [cleanEmail],
    });

    const user = res.rows[0];
    // Ejecutar siempre verificación criptográfica (constante) aunque el correo no exista para evitar enumeración por tiempo
    const storedHash = user ? String(user.password_hash) : DUMMY_PASSWORD_HASH;
    const passwordValid = await verifyPasswordAsync(password, storedHash);

    if (!user || !passwordValid) {
      const acctFailLimit = checkRateLimit(`login:acct-fail:${cleanEmail}`, 15, 15 * 60 * 1000);
      if (!acctFailLimit.success) {
        return NextResponse.json(
          {
            success: false,
            error: `Esta cuenta ha superado el número de intentos fallidos permitidos. Espera ${acctFailLimit.resetSeconds} segundos por seguridad.`,
          },
          {
            status: 429,
            headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(acctFailLimit.resetSeconds) },
          }
        );
      }

      return NextResponse.json(
        { success: false, error: 'Credenciales incorrectas o usuario no encontrado.' },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    resetRateLimit(ipAcctKey);
    resetRateLimit(`login:acct-fail:${cleanEmail}`);

    const sessionPayload = {
      userId: String(user.id),
      email: String(user.email),
      name: String(user.name),
      primaryDevice: String(user.primary_device) as any,
    };

    const token = await createSessionToken(sessionPayload);

    const response = NextResponse.json(
      {
        success: true,
        user: sessionPayload,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );

    response.cookies.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (error: any) {
    console.error('Error en inicio de sesión:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno al procesar el inicio de sesión.' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
