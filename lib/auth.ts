import crypto from 'crypto';
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';

function getJwtSecret(): Uint8Array {
  const rawSecret = process.env.JWT_SECRET;
  if (!rawSecret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL SECURITY ERROR: Variable de entorno JWT_SECRET obligatoria no configurada en entorno de producción.');
    }
    return new TextEncoder().encode('pulse-coach-dev-fallback-key-do-not-use-in-production-32b');
  }
  return new TextEncoder().encode(rawSecret);
}

const COOKIE_NAME = 'pulse_session';

export interface UserSessionPayload {
  userId: string;
  email: string;
  name: string;
  primaryDevice: 'garmin' | 'coros' | 'igpsport' | 'strava';
}

/**
 * Hashea una contraseña usando PBKDF2 con sal criptográfica única
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
  return `${salt}:${hash}`;
}

/**
 * Verifica una contraseña contra su hash usando timingSafeEqual
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const [salt, originalHash] = storedHash.split(':');
    if (!salt || !originalHash) return false;

    const testHash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
    const bufOriginal = Buffer.from(originalHash, 'hex');
    const bufTest = Buffer.from(testHash, 'hex');

    if (bufOriginal.length !== bufTest.length) return false;
    return crypto.timingSafeEqual(bufOriginal, bufTest);
  } catch {
    return false;
  }
}

/**
 * Emite un JWT seguro firmado para la sesión de usuario
 */
export async function createSessionToken(payload: UserSessionPayload): Promise<string> {
  const secret = getJwtSecret();
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('14d')
    .sign(secret);
}

/**
 * Verifica un token JWT
 */
export async function verifySessionToken(token: string): Promise<UserSessionPayload | null> {
  try {
    const secret = getJwtSecret();
    const { payload } = await jwtVerify(token, secret);
    return {
      userId: payload.userId as string,
      email: payload.email as string,
      name: payload.name as string,
      primaryDevice: payload.primaryDevice as 'garmin' | 'coros' | 'igpsport' | 'strava',
    };
  } catch {
    return null;
  }
}

/**
 * Obtiene el usuario autenticado desde las cookies de Next.js
 */
export async function getCurrentUser(): Promise<UserSessionPayload | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
    if (!token) return null;
    return await verifySessionToken(token);
  } catch {
    return null;
  }
}

export { COOKIE_NAME };
