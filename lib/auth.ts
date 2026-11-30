import crypto from 'crypto';
import { promisify } from 'util';
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';

const pbkdf2Async = promisify(crypto.pbkdf2);

export const PRIVATE_NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
} as const;

let ephemeralDevSecret: Uint8Array | null = null;
let warnedMissingEncryptionKey = false;

function getJwtSecret(): Uint8Array {
  const rawSecret = process.env.JWT_SECRET;
  if (!rawSecret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL SECURITY ERROR: Variable de entorno JWT_SECRET obligatoria no configurada en entorno de producción.');
    }
    // En desarrollo local sin JWT_SECRET explícito, generar una clave efímera aleatoria por proceso
    // para evitar el uso de secretos estáticos predecibles
    if (!ephemeralDevSecret) {
      ephemeralDevSecret = new Uint8Array(crypto.randomBytes(32));
    }
    return ephemeralDevSecret;
  }
  if (process.env.NODE_ENV === 'production' && rawSecret.length < 32) {
    throw new Error('FATAL SECURITY ERROR: JWT_SECRET debe tener al menos 32 caracteres en entorno de producción.');
  }
  return new TextEncoder().encode(rawSecret);
}

/**
 * Obtiene una clave AES-256 dedicada y separada del dominio JWT mediante HKDF-SHA256.
 */
function getTokensEncryptionKey(): Buffer {
  const envKey = process.env.TOKENS_ENCRYPTION_KEY;
  if (envKey && envKey.length >= 16) {
    return Buffer.from(
      crypto.hkdfSync(
        'sha256',
        Buffer.from(envKey, 'utf8'),
        Buffer.from('pulse-coach-tokens-salt'),
        Buffer.from('aes-256-gcm-v1'),
        32
      )
    );
  }
  if (process.env.NODE_ENV === 'production' && !warnedMissingEncryptionKey) {
    warnedMissingEncryptionKey = true;
    console.warn('[SECURITY WARNING] TOKENS_ENCRYPTION_KEY no configurada; derivando subclave HKDF desde JWT_SECRET.');
  }
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(getJwtSecret()),
      Buffer.from('pulse-coach-tokens-salt'),
      Buffer.from('pulse-coach-tokens-fallback-v1'),
      32
    )
  );
}

const COOKIE_NAME = 'pulse_session';

export interface UserSessionPayload {
  userId: string;
  email: string;
  name: string;
  primaryDevice: 'garmin' | 'coros' | 'igpsport' | 'strava';
}

export const DUMMY_PASSWORD_HASH = `v2:210000:${'0'.repeat(32)}:${'0'.repeat(128)}`;

/**
 * Hashea una contraseña usando PBKDF2 asíncrono (210.000 iteraciones, SHA-512) sin bloquear el event loop.
 */
export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await pbkdf2Async(password, salt, 210000, 64, 'sha512');
  return `v2:210000:${salt}:${derived.toString('hex')}`;
}

/**
 * Verifica una contraseña de forma asíncrona soportando formato v2 (210k) y legado (100k).
 */
export async function verifyPasswordAsync(password: string, storedHash: string): Promise<boolean> {
  try {
    const parts = storedHash.split(':');
    let iterations = 100000;
    let salt = '';
    let originalHash = '';

    if (parts[0] === 'v2' && parts.length === 4) {
      iterations = parseInt(parts[1], 10);
      if (!Number.isFinite(iterations) || iterations < 100000 || iterations > 1000000) {
        return false;
      }
      salt = parts[2];
      originalHash = parts[3];
    } else if (parts.length === 2) {
      salt = parts[0];
      originalHash = parts[1];
    } else {
      return false;
    }

    if (!salt || !originalHash) return false;

    const testBuf = await pbkdf2Async(password, salt, iterations, 64, 'sha512');
    const bufOriginal = Buffer.from(originalHash, 'hex');
    if (bufOriginal.length !== testBuf.length) return false;
    return crypto.timingSafeEqual(bufOriginal, testBuf);
  } catch {
    return false;
  }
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
    .setIssuer('pulse-coach')
    .setAudience('pulse-coach-web')
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secret);
}

/**
 * Verifica un token JWT fijando algoritmo HS256
 */
export async function verifySessionToken(token: string): Promise<UserSessionPayload | null> {
  try {
    const secret = getJwtSecret();
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    if (payload.iss && payload.iss !== 'pulse-coach') return null;
    if (payload.aud && payload.aud !== 'pulse-coach-web') return null;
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

/**
 * Encripta datos confidenciales (ej. tokens OAuth) usando AES-256-GCM con clave HKDF dedicada
 */
export function encryptSecret(plainText: string): string {
  const secretKey = getTokensEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secretKey, iv);

  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  return `v1:${iv.toString('hex')}:${authTag}:${encrypted}`;
}

/**
 * Desencripta datos confidenciales protegidos con AES-256-GCM (soporta formato v1 HKDF y legado)
 */
export function decryptSecret(encryptedPayload: string): string | null {
  try {
    let ivHex = '';
    let authTagHex = '';
    let encryptedData = '';
    let secretKey: Buffer;

    if (encryptedPayload.startsWith('v1:')) {
      const parts = encryptedPayload.split(':');
      if (parts.length !== 4) return null;
      [, ivHex, authTagHex, encryptedData] = parts;
      secretKey = getTokensEncryptionKey();
    } else {
      const parts = encryptedPayload.split(':');
      if (parts.length !== 3) return null;
      [ivHex, authTagHex, encryptedData] = parts;
      secretKey = crypto.createHash('sha256').update(getJwtSecret()).digest();
    }

    if (!ivHex || !authTagHex || !encryptedData) return null;

    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch {
    return null;
  }
}

export { COOKIE_NAME };
