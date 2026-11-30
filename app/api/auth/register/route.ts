import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import { getDb, initDb, seedUserData } from '@/lib/db';
import { hashPasswordAsync, createSessionToken, COOKIE_NAME, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

const RegisterSchema = z.object({
  email: z.string().trim().email('Dirección de correo electrónico inválida.').max(180),
  password: z
    .string()
    .min(8, 'La contraseña debe contener al menos 8 caracteres.')
    .max(128, 'La contraseña no puede exceder 128 caracteres.'),
  name: z.string().trim().max(80).optional(),
  primaryDevice: z.enum(['garmin', 'coros', 'igpsport', 'strava']).default('garmin'),
});

export async function POST(request: Request) {
  try {
    const clientIp = getClientIp(request);
    const rateLimit = checkRateLimit(`register:${clientIp}`, 5, 60 * 60 * 1000); // 5 registros por hora por IP
    if (!rateLimit.success) {
      return NextResponse.json(
        {
          success: false,
          error: `Has superado el límite de registros permitidos. Por favor espera ${rateLimit.resetSeconds} segundos.`,
        },
        {
          status: 429,
          headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) },
        }
      );
    }

    await initDb();
    const rawBody = await request.json().catch(() => null);
    const parsed = RegisterSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Datos de registro inválidos.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const { email, password, name, primaryDevice } = parsed.data;
    const cleanEmail = email.toLowerCase();
    const cleanName = (name || cleanEmail.split('@')[0]).trim();
    const validDevice = primaryDevice;

    const db = getDb();

    // Comprobar si el usuario ya existe
    const existing = await db.execute({
      sql: 'SELECT id FROM users WHERE email = ?',
      args: [cleanEmail],
    });

    if (existing.rows.length > 0) {
      return NextResponse.json(
        { success: false, error: 'Ya existe una cuenta registrada con este correo electrónico.' },
        { status: 409, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    // Hashear contraseña de forma asíncrona con sal única
    const passwordHash = await hashPasswordAsync(password);
    const userId = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    // Guardar nuevo usuario
    await db.execute({
      sql: 'INSERT INTO users (id, email, password_hash, name, primary_device, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      args: [userId, cleanEmail, passwordHash, cleanName, validDevice, createdAt],
    });

    // Inicializar datos biométricos y hábitos iniciales aislados para este nuevo usuario
    await seedUserData(userId);

    // Generar sesión JWT
    const token = await createSessionToken({
      userId,
      email: cleanEmail,
      name: cleanName,
      primaryDevice: validDevice,
    });

    const response = NextResponse.json(
      {
        success: true,
        user: {
          userId,
          email: cleanEmail,
          name: cleanName,
          primaryDevice: validDevice,
        },
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );

    // Cookie segura HTTP-Only
    response.cookies.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7, // 7 días
    });

    return response;
  } catch (error: any) {
    console.error('Error en registro:', error);
    return NextResponse.json(
      { success: false, error: 'Ocurrió un error al procesar el registro. Inténtalo de nuevo más tarde.' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
