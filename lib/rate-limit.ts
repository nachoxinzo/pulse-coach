/**
 * lib/rate-limit.ts
 * Limitador de tasa (Rate Limiter) en memoria con ventana deslizante.
 * Protege contra fuerza bruta, DoS y abuso de endpoints críticos.
 */

interface RateLimitRecord {
  timestamps: number[];
}

const rateLimitStore = new Map<string, RateLimitRecord>();

// Limpieza periódica de registros caducados cada 10 minutos para evitar fugas de memoria
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    for (const [key, record] of rateLimitStore.entries()) {
      record.timestamps = record.timestamps.filter(ts => now - ts < 3600000);
      if (record.timestamps.length === 0) {
        rateLimitStore.delete(key);
      }
    }
  }, 10 * 60 * 1000).unref?.();
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

/**
 * Verifica si una clave supera el límite de peticiones en una ventana de tiempo.
 * @param key Identificador único (ej. `ip:endpoint` o `userId:action`)
 * @param limit Número máximo de peticiones permitidas
 * @param windowMs Ventana de tiempo en milisegundos (ej. 60_000 para 1 min)
 */
export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const windowStart = now - windowMs;

  let record = rateLimitStore.get(key);
  if (!record) {
    record = { timestamps: [] };
    rateLimitStore.set(key, record);
  }

  // Filtrar eventos fuera de la ventana
  record.timestamps = record.timestamps.filter(ts => ts > windowStart);

  if (record.timestamps.length >= limit) {
    const oldestTimestamp = record.timestamps[0];
    const resetSeconds = Math.max(1, Math.ceil((oldestTimestamp + windowMs - now) / 1000));
    return {
      success: false,
      limit,
      remaining: 0,
      resetSeconds,
    };
  }

  record.timestamps.push(now);
  return {
    success: true,
    limit,
    remaining: limit - record.timestamps.length,
    resetSeconds: Math.ceil(windowMs / 1000),
  };
}

/**
 * Obtiene la dirección IP confiable del cliente desde los encabezados HTTP del proxy
 */
export function getClientIp(request: Request): string {
  // 1. Vercel edge proxy garantizado (no manipulable por el cliente)
  const vercelIp = request.headers.get('x-vercel-forwarded-for');
  if (vercelIp) {
    return vercelIp.split(',')[0].trim();
  }

  // 2. Cloudflare Connecting IP
  const cfConnectingIp = request.headers.get('cf-connecting-ip');
  if (cfConnectingIp) {
    return cfConnectingIp.trim();
  }

  // 3. X-Real-IP establecido por proxies confiables (Nginx/Traefik)
  const realIp = request.headers.get('x-real-ip');
  if (realIp) {
    return realIp.trim();
  }

  // 4. Fallback a X-Forwarded-For: tomar la última IP agregada por el proxy de entrada
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const ips = forwarded.split(',').map(ip => ip.trim()).filter(Boolean);
    if (ips.length > 0) {
      // La última IP es la adjuntada por el proxy inverso más cercano a la infraestructura
      return ips[ips.length - 1];
    }
  }

  return '127.0.0.1';
}
