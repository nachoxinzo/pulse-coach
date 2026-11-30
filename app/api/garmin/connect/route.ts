import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  GarminClient,
  GarminAuthError,
  GarminRateLimitError,
  type MfaState,
} from 'garminconnect-js';
import {
  getCurrentUser,
  encryptSecret,
  decryptSecret,
  PRIVATE_NO_STORE_HEADERS,
} from '@/lib/auth';
import {
  saveUserGarminTokens,
  deleteUserGarminTokens,
  getUserGarminConnectionStatus,
} from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';

const ConnectPayloadSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('login'),
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(256),
  }),
  z.object({
    action: z.literal('mfa'),
    mfaTicket: z.string().min(10).max(16000),
    code: z.string().trim().min(4).max(12),
  }),
]);

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { authenticated: false, connected: false, needsReconnect: false },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  try {
    const status = await getUserGarminConnectionStatus(user.userId);
    return NextResponse.json(
      { authenticated: true, ...status },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('Error checking Garmin connection status:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      { authenticated: true, connected: false, needsReconnect: false },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      {
        success: false,
        error: 'Inicia sesión en Pulse Coach antes de vincular tu cuenta de Garmin Connect.',
      },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const rateLimit = checkRateLimit(`garmin-connect:${user.userId}`, 5, 5 * 60 * 1000);
  if (!rateLimit.success) {
    return NextResponse.json(
      {
        success: false,
        error: `Demasiados intentos de conexión. Espera ${rateLimit.resetSeconds} segundos e inténtalo de nuevo.`,
      },
      {
        status: 429,
        headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) },
      }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: 'Introduce un correo electrónico y contraseña válidos de Garmin Connect.',
      },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const parsed = ConnectPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: 'Introduce un correo electrónico y contraseña válidos de Garmin Connect.',
      },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  try {
    if (parsed.data.action === 'login') {
      const client = new GarminClient();
      const result = await client.login(parsed.data.email, parsed.data.password);

      if (result.state === 'success') {
        await saveUserGarminTokens(
          user.userId,
          JSON.stringify({ oauth1: result.oauth1, oauth2: result.oauth2 })
        );
        return NextResponse.json(
          {
            success: true,
            connected: true,
            message: 'Cuenta de Garmin Connect vinculada y cifrada correctamente.',
          },
          { headers: PRIVATE_NO_STORE_HEADERS }
        );
      }

      const mfaTicket = encryptSecret(
        JSON.stringify({
          userId: user.userId,
          expiresAt: Date.now() + 10 * 60 * 1000,
          mfaState: result.mfaState,
        })
      );

      return NextResponse.json(
        {
          success: false,
          mfaRequired: true,
          mfaTicket,
          message:
            'Garmin solicita tu código de verificación en dos pasos (2FA/MFA). Revisa tu correo o SMS e introdúcelo.',
        },
        { headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    // action === 'mfa'
    const decryptedTicket = decryptSecret(parsed.data.mfaTicket);
    if (!decryptedTicket) {
      return NextResponse.json(
        {
          success: false,
          error:
            'La sesión de verificación MFA ha caducado. Vuelve a introducir tu correo y contraseña de Garmin.',
        },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    let ticketPayload: { userId?: string; expiresAt?: number; mfaState?: MfaState };
    try {
      ticketPayload = JSON.parse(decryptedTicket);
    } catch {
      return NextResponse.json(
        {
          success: false,
          error:
            'La sesión de verificación MFA ha caducado. Vuelve a introducir tu correo y contraseña de Garmin.',
        },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    if (
      ticketPayload.userId !== user.userId ||
      typeof ticketPayload.expiresAt !== 'number' ||
      ticketPayload.expiresAt <= Date.now() ||
      !ticketPayload.mfaState
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            'La sesión de verificación MFA ha caducado. Vuelve a introducir tu correo y contraseña de Garmin.',
        },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const client = new GarminClient();
    await client.resumeLogin(ticketPayload.mfaState, parsed.data.code);
    const tokens = client.getTokens();
    if (!tokens || (!tokens.oauth1 && !tokens.oauth2)) {
      return NextResponse.json(
        {
          success: false,
          error: 'No se pudieron obtener los tokens de Garmin tras verificar el código.',
        },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    await saveUserGarminTokens(user.userId, JSON.stringify(tokens));

    return NextResponse.json(
      {
        success: true,
        connected: true,
        message: 'Verificación completada. Cuenta de Garmin Connect vinculada correctamente.',
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    if (
      err instanceof GarminRateLimitError ||
      (err instanceof Error && err.name === 'GarminRateLimitError')
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Garmin ha limitado temporalmente los inicios de sesión. Espera unos minutos e inténtalo de nuevo.',
        },
        { status: 429, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    if (
      err instanceof GarminAuthError ||
      (err instanceof Error && err.name === 'GarminAuthError')
    ) {
      return NextResponse.json(
        {
          success: false,
          error: 'Correo, contraseña o código MFA de Garmin incorrectos.',
        },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    console.error('Garmin connect error:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      {
        success: false,
        error:
          'No se pudo completar la conexión con Garmin Connect. Comprueba tus credenciales o inténtalo más tarde.',
      },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}

export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: 'Sesión no autenticada.' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  try {
    await deleteUserGarminTokens(user.userId);
    return NextResponse.json(
      {
        success: true,
        connected: false,
        message: 'Cuenta de Garmin Connect desconectada.',
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('Garmin disconnect error:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      { success: false, error: 'No se pudo desconectar la cuenta de Garmin.' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
