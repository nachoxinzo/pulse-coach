import path from 'path';
import fs from 'fs';
import { GarminClient, Garmin, FileTokenStore } from 'garminconnect-js';
import { getDb } from './db';
import { ActivitySession, BiometricMetrics, SportType } from '@/types';

/**
 * Obtiene un cliente autenticado de Garmin Connect aislado por usuario.
 * Prioriza los tokens OAuth cifrados del usuario en la base de datos para evitar contaminación cruzada.
 */
export async function getGarminClient(userId?: string): Promise<Garmin | null> {
  try {
    // 1. Si se proporciona userId, intentar cargar sus tokens personales cifrados
    if (userId) {
      try {
        const { getUserGarminTokens } = await import('./db');
        const userTokensJson = await getUserGarminTokens(userId);
        if (userTokensJson) {
          const parsed = JSON.parse(userTokensJson);
          if (parsed && (parsed.oauth1 || parsed.oauth2)) {
            const client = new GarminClient();
            client.setTokens(parsed);
            return new Garmin(client);
          }
        }
      } catch (userTokenErr: any) {
        console.warn(`Aviso cargando tokens para usuario ${userId}:`, userTokenErr.message);
      }

      // Nunca heredar tokens globales del host por defecto cuando se solicita un userId concreto;
      // solo permitir fallback local explícito en desarrollo monousuario bajo ALLOW_DEV_GARMIN_FALLBACK=true
      if (!(process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_GARMIN_FALLBACK === 'true')) {
        return null;
      }
    }

    // 2. Modo monousuario / Desarrollo local (variables de entorno o tokens locales en tokens/)
    const envTokens = process.env.GARMIN_TOKENS_JSON;
    if (envTokens) {
      try {
        let clean = envTokens.trim();
        if ((clean.startsWith("'") && clean.endsWith("'")) || (clean.startsWith('"') && clean.endsWith('"'))) {
          clean = clean.slice(1, -1).trim();
        }
        
        let parsed: any;
        if (!clean.startsWith('{')) {
          try {
            const decoded = Buffer.from(clean, 'base64').toString('utf8');
            parsed = JSON.parse(decoded);
          } catch {
            parsed = JSON.parse(clean);
          }
        } else {
          parsed = JSON.parse(clean);
        }

        if (parsed && (parsed.oauth1 || parsed.oauth2)) {
          const client = new GarminClient();
          client.setTokens(parsed);
          return new Garmin(client);
        }
      } catch (e: any) {
        console.error('Error parseando GARMIN_TOKENS_JSON en servidor:', e.message);
      }
    }

    const tokensPath = path.join(process.cwd(), 'tokens');
    if (fs.existsSync(tokensPath)) {
      try {
        const tokenStore = new FileTokenStore(tokensPath);
        const client = new GarminClient({ tokenStore });
        const loaded = await client.loadTokens();
        if (loaded) {
          return new Garmin(client);
        }
      } catch (e: any) {
        console.warn('Aviso cargando tokens locales:', e.message);
      }
    }

    return null;
  } catch (err: any) {
    console.error('No se pudo inicializar el cliente de Garmin Connect:', err.message);
    return null;
  }
}

/**
 * Mapea el tipo de deporte de Garmin Connect a SportType de Pulse Coach.
 * Prioriza el typeKey autoritativo de Garmin sobre palabras sueltas del título.
 */
export function mapGarminSport(typeKey?: string, activityName?: string): SportType {
  const key = (typeKey || '').toLowerCase();
  const name = (activityName || '').toLowerCase();

  // 1. Autoridad del typeKey oficial de Garmin
  if (key) {
    if (
      key.includes('mountain_bik') ||
      key.includes('trail_bik') ||
      key.includes('downhill_bik') ||
      key.includes('enduro_bik') ||
      key.includes('mtb') ||
      (key.includes('mountain') && key.includes('bik'))
    ) {
      return 'mtb';
    }

    if (
      key.includes('cycling') ||
      key.includes('biking') ||
      key.includes('bike') ||
      key.includes('ride') ||
      key.includes('cyclocross') ||
      key.includes('gravel') ||
      key.includes('velodrome') ||
      key.includes('bmx')
    ) {
      return 'cycling';
    }

    if (key.includes('trail_run') || (key.includes('trail') && key.includes('run'))) {
      return 'trail';
    }

    if (key.includes('running') || key === 'run' || key.includes('treadmill') || key.includes('track_run')) {
      return 'running';
    }

    if (key.includes('hike') || key.includes('hiking') || key.includes('mountaineering')) {
      return 'hiking';
    }

    if (key.includes('walk')) {
      return 'walking';
    }

    if (key.includes('swim') || key.includes('diving') || key.includes('dive') || key.includes('apnea') || key.includes('open_water')) {
      return 'swimming';
    }

    if (
      key.includes('strength') ||
      key.includes('weight') ||
      key.includes('crossfit') ||
      key.includes('functional') ||
      key.includes('pilates') ||
      key.includes('yoga')
    ) {
      return 'strength_mobility';
    }

    if (key.includes('cardio') || key.includes('elliptical') || key.includes('stair') || key.includes('rowing')) {
      return 'cardio';
    }
  }

  // 2. Respaldo por título solo si typeKey falta o es genérico ('other', 'uncategorized', etc.)
  if (name.includes('btt') || name.includes('mtb') || name.includes('ciclismo de montaña')) return 'mtb';
  if (
    name.includes('ciclismo') ||
    name.includes('bici') ||
    name.includes('carretera') ||
    name.includes('rodillo') ||
    name.includes('gravel')
  ) {
    return 'cycling';
  }
  if (name.includes('senderismo')) return 'hiking';
  if (name.includes('caminata') || name.includes('paseo') || name.includes('caminar')) return 'walking';
  if (name.includes('natación') || name.includes('nadar') || name.includes('apnea') || name.includes('inmersión') || name.includes('buceo')) {
    return 'swimming';
  }
  if (name.includes('trail')) return 'trail';
  if (name.includes('carrera') || name.includes('running') || name.includes('rodaje')) return 'running';
  if (name.includes('fuerza') || name.includes('pesas') || name.includes('crossfit') || name.includes('gimnasio')) {
    return 'strength_mobility';
  }
  if (name.includes('elíptica')) return 'cardio';

  return 'running';
}

function asValidVo2(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) && val >= 20 && val <= 90 ? val : null;
}

function readVo2FromBlock(block: unknown): number | null {
  if (!block || typeof block !== 'object') return null;
  const rec = block as Record<string, unknown>;
  return asValidVo2(rec.vo2MaxPreciseValue) ?? asValidVo2(rec.vo2MaxValue);
}

/**
 * Extrae el VO2máx real reportado por Garmin priorizando carrera/general frente a ciclismo.
 */
function extractRealVo2Max(
  trainingStatus: Record<string, unknown> | null,
  maxMetricsRange: unknown,
  maxMetricsToday: unknown,
  rawActivities: Array<Record<string, unknown>>
): number | null {
  // 1. mostRecentVO2Max dentro de trainingStatus
  const mrVo2 = trainingStatus?.mostRecentVO2Max as Record<string, unknown> | undefined;
  const genericStatus = readVo2FromBlock(mrVo2?.generic);
  if (genericStatus !== null) return Math.round(genericStatus);

  // 2. maxMetricsRange (ordenado del más reciente al más antiguo)
  const rangeList = Array.isArray(maxMetricsRange)
    ? [...maxMetricsRange].sort((a, b) =>
        String((b as Record<string, unknown>)?.calendarDate || '').localeCompare(
          String((a as Record<string, unknown>)?.calendarDate || '')
        )
      )
    : maxMetricsRange && typeof maxMetricsRange === 'object'
    ? [maxMetricsRange]
    : [];

  for (const item of rangeList) {
    const rec = item as Record<string, unknown>;
    const g = readVo2FromBlock(rec?.generic);
    if (g !== null) return Math.round(g);
  }

  // 3. maxMetricsToday
  if (maxMetricsToday && typeof maxMetricsToday === 'object') {
    const rec = maxMetricsToday as Record<string, unknown>;
    const g = readVo2FromBlock(rec.generic);
    if (g !== null) return Math.round(g);
  }

  // 4. vO2MaxValue embebido en actividades recientes de carrera/trail
  for (const a of rawActivities) {
    const sport = mapGarminSport(
      (a.activityType as Record<string, unknown> | undefined)?.typeKey as string | undefined,
      a.activityName as string | undefined
    );
    if (sport === 'running' || sport === 'trail') {
      const actVo2 = asValidVo2(a.vO2MaxValue);
      if (actVo2 !== null) return Math.round(actVo2);
    }
  }

  // 5. Respaldo: VO2máx de ciclismo si el usuario solo entrena en bici
  const cyclingStatus = readVo2FromBlock(mrVo2?.cycling);
  if (cyclingStatus !== null) return Math.round(cyclingStatus);

  for (const item of rangeList) {
    const c = readVo2FromBlock((item as Record<string, unknown>)?.cycling);
    if (c !== null) return Math.round(c);
  }

  return null;
}

function extractBodyBatteryLevelAndTrend(
  summary: Record<string, unknown> | null,
  bbList: Array<Record<string, unknown>> | null,
  fallbackLevel: number
): { level: number; trend: 'charging' | 'draining' | 'stable' } {
  const levels: number[] = [];
  if (Array.isArray(bbList)) {
    const sorted = [...bbList].sort((a, b) =>
      String(a?.date || '').localeCompare(String(b?.date || ''))
    );
    for (const day of sorted) {
      const valuesArr = day?.bodyBatteryValuesArray;
      if (Array.isArray(valuesArr)) {
        for (const tuple of valuesArr) {
          if (Array.isArray(tuple) && typeof tuple[1] === 'number' && tuple[1] >= 0 && tuple[1] <= 100) {
            levels.push(Math.round(tuple[1]));
          }
        }
      }
    }
  }

  const mostRecent = summary?.bodyBatteryMostRecentValue;
  const highest = summary?.bodyBatteryHighestValue;
  const level =
    typeof mostRecent === 'number' && mostRecent >= 0 && mostRecent <= 100
      ? Math.round(mostRecent)
      : levels.length > 0
      ? levels[levels.length - 1]
      : typeof highest === 'number' && highest >= 0 && highest <= 100
      ? Math.round(highest)
      : fallbackLevel;

  let trend: 'charging' | 'draining' | 'stable' = 'stable';
  if (levels.length >= 2) {
    const diff = levels[levels.length - 1] - levels[levels.length - 2];
    if (diff >= 2) trend = 'charging';
    else if (diff <= -2) trend = 'draining';
  } else if (summary) {
    const charged = typeof summary.bodyBatteryChargedValue === 'number' ? summary.bodyBatteryChargedValue : 0;
    const drained = typeof summary.bodyBatteryDrainedValue === 'number' ? summary.bodyBatteryDrainedValue : 0;
    if (charged - drained >= 5) trend = 'charging';
    else if (drained - charged >= 5) trend = 'draining';
  }

  return { level, trend };
}

function mapAcwrStatus(rawStatus: unknown, ratio: number): 'recuperacion' | 'optimo' | 'sobrecarga' | 'alto_riesgo' {
  const upper = typeof rawStatus === 'string' ? rawStatus.toUpperCase() : '';
  if (upper.includes('VERY_HIGH')) return 'alto_riesgo';
  if (upper.includes('HIGH') || upper.includes('OVERREACH')) return 'sobrecarga';
  if (upper.includes('LOW') || upper.includes('RECOVERY')) return 'recuperacion';
  if (upper.includes('OPTIMAL')) return 'optimo';

  if (ratio > 1.5) return 'alto_riesgo';
  if (ratio > 1.3) return 'sobrecarga';
  if (ratio < 0.8) return 'recuperacion';
  return 'optimo';
}

function extractLoadAndAcwr(
  trainingStatus: Record<string, unknown> | null,
  rawActivities: Array<Record<string, unknown>>,
  today: Date
): {
  acuteLoad: number;
  chronicLoad: number;
  acwr: number;
  acwrStatus: 'recuperacion' | 'optimo' | 'sobrecarga' | 'alto_riesgo';
} {
  // 1. Intentar leer Acute/Chronic Load directo de Garmin Training Status
  const latestMap = (trainingStatus?.mostRecentTrainingStatus as Record<string, unknown> | undefined)
    ?.latestTrainingStatusData as Record<string, Record<string, unknown>> | undefined;

  if (latestMap && typeof latestMap === 'object') {
    for (const deviceStatus of Object.values(latestMap)) {
      const dto = deviceStatus?.acuteTrainingLoadDTO as Record<string, unknown> | undefined;
      if (dto && typeof dto.dailyTrainingLoadAcute === 'number' && typeof dto.dailyTrainingLoadChronic === 'number') {
        const acuteLoad = Math.round(dto.dailyTrainingLoadAcute);
        const chronicLoad = Math.max(1, Math.round(dto.dailyTrainingLoadChronic));
        const ratioRaw =
          typeof dto.dailyAcuteChronicWorkloadRatio === 'number'
            ? dto.dailyAcuteChronicWorkloadRatio
            : acuteLoad / chronicLoad;
        const acwr = Number(ratioRaw.toFixed(2));
        return {
          acuteLoad,
          chronicLoad,
          acwr,
          acwrStatus: mapAcwrStatus(dto.acwrStatus, acwr),
        };
      }
    }
  }

  // 2. Respaldo desde actividades reales de los últimos 7d vs 28d
  const nowMs = today.getTime();
  const dayMs = 86400000;
  let load7d = 0;
  let load28d = 0;

  for (const a of rawActivities) {
    const dateStr = typeof a.startTimeLocal === 'string' ? a.startTimeLocal.slice(0, 10) : '';
    if (!dateStr) continue;
    const actMs = Date.parse(`${dateStr}T12:00:00Z`);
    if (!Number.isFinite(actMs)) continue;
    const ageDays = (nowMs - actMs) / dayMs;
    if (ageDays < -1 || ageDays > 28) continue;

    const durationMin = Math.round((Number(a.duration) || 0) / 60);
    const avgHr = Number(a.averageHR) || 135;
    const garminLoad = typeof a.activityTrainingLoad === 'number' && a.activityTrainingLoad > 0 ? a.activityTrainingLoad : null;
    const trimp = garminLoad ?? Math.max(10, Math.round((durationMin / 60) * 65 * Math.pow(avgHr / 165, 2)));

    load28d += trimp;
    if (ageDays <= 7) {
      load7d += trimp;
    }
  }

  const acuteLoad = Math.round(load7d);
  const chronicLoad = Math.max(1, Math.round(load28d / 4));
  const acwr = load28d > 0 ? Number((acuteLoad / chronicLoad).toFixed(2)) : 1.0;

  return {
    acuteLoad,
    chronicLoad,
    acwr,
    acwrStatus: mapAcwrStatus(null, acwr),
  };
}

/**
 * Formatea el ritmo o velocidad media según el deporte
 */
function formatPaceOrSpeed(sport: SportType, avgSpeedMps?: number): string | undefined {
  if (!avgSpeedMps || avgSpeedMps <= 0) return undefined;
  if (sport === 'cycling' || sport === 'mtb') {
    const kmh = (avgSpeedMps * 3.6).toFixed(1);
    return `${kmh} km/h`;
  }
  const secPerKm = 1000 / avgSpeedMps;
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.floor(secPerKm % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs} /km`;
}

/**
 * Sincroniza las actividades y biometría REAL de Garmin Connect con la base de datos
 */
export async function syncRealGarminData(userId: string): Promise<{
  success: boolean;
  activitiesCount: number;
  message: string;
}> {
  const garmin = await getGarminClient(userId);
  if (!garmin) {
    return {
      success: false,
      activitiesCount: 0,
      message: 'No hay credenciales activas de Garmin Connect configuradas para tu cuenta.',
    };
  }

  const db = getDb();
  const today = new Date();

  // 1. OBTENER ACTIVIDADES REALES (hasta 50 actividades recientes)
  const rawActivities = await garmin.getActivities(0, 50).catch((err) => {
    console.warn('Error obteniendo actividades de Garmin:', err);
    return [];
  });

  if (rawActivities && rawActivities.length > 0) {
    const tx = await db.transaction('write');
    try {
      // Limpiar actividades previas del usuario dentro de la misma transacción para evitar borrados parciales
      await tx.execute({
        sql: 'DELETE FROM activities WHERE user_id = ?',
        args: [userId],
      });

      const userPrefix = userId.slice(0, 8);
      for (const a of rawActivities) {
        const sport = mapGarminSport(a.activityType?.typeKey, a.activityName);
        const isStrength = sport === 'strength_mobility';
        const title = a.activityName || 'Entrenamiento Garmin';
        const date = a.startTimeLocal ? a.startTimeLocal.slice(0, 16).replace('T', ' ') : 'Reciente';
        const durationMin = Math.round((a.duration || 0) / 60);
        const distanceKm = !isStrength && a.distance ? Number((a.distance / 1000).toFixed(2)) : null;
        const avgHr = a.averageHR || 135;
        const maxHr = a.maxHR || 165;
        const calories = a.calories || Math.round(durationMin * 8.5);
        const elevationGainM = !isStrength && a.elevationGain ? Math.round(a.elevationGain) : null;
        const avgPaceOrSpeed = !isStrength ? formatPaceOrSpeed(sport, a.averageSpeed) : undefined;

        await tx.execute({
          sql: `
            INSERT INTO activities (
              id, user_id, source, sport, title, date, duration_min, distance_km, avg_hr, max_hr, calories, elevation_gain_m, avg_pace_or_speed
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          args: [
            `garmin-${userPrefix}-${a.activityId}`,
            userId,
            'garmin',
            sport,
            title,
            date,
            durationMin,
            distanceKm,
            avgHr,
            maxHr,
            calories,
            elevationGainM,
            avgPaceOrSpeed || null,
          ],
        });
      }

      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }
  }

  // 2. OBTENER BIOMETRÍA REAL (VO2máx, Training Readiness, Carga/ACWR, Sueño, HRV, Body Battery, Estrés)
  try {
    const yesterday = new Date(today.getTime() - 86400000);
    const thirtyDaysAgo = new Date(today.getTime() - 30 * 86400000);

    const existingRes = await db.execute({
      sql: 'SELECT * FROM biometric_metrics WHERE user_id = ? LIMIT 1',
      args: [userId],
    });
    const existing = (existingRes.rows?.[0] || {}) as Record<string, unknown>;

    const [
      sleepToday,
      hrvToday,
      bbList,
      summaryToday,
      trainingStatus,
      maxMetricsRange,
      maxMetricsToday,
      morningReadiness,
      readinessList,
    ] = await Promise.all([
      garmin.getSleepData(today).catch(() => null),
      garmin.getHrvData(today).catch(() => null),
      garmin.getBodyBattery(yesterday, today).catch(() => null),
      garmin.getUserSummary(today).catch(() => null),
      garmin.getTrainingStatus(today).catch(() => null),
      garmin.getMaxMetricsRange(thirtyDaysAgo, today).catch(() => null),
      garmin.getMaxMetrics(today).catch(() => null),
      garmin.getMorningTrainingReadiness(today).catch(() => null),
      garmin.getTrainingReadiness(today).catch(() => null),
    ]);

    const sleepDtoToday = sleepToday?.dailySleepDTO as Record<string, unknown> | undefined;
    const sleepFallback = !sleepDtoToday?.sleepTimeSeconds
      ? await garmin.getSleepData(yesterday).catch(() => null)
      : null;
    const sleepDto = (sleepDtoToday?.sleepTimeSeconds ? sleepDtoToday : sleepFallback?.dailySleepDTO) as
      | Record<string, unknown>
      | undefined;

    const hrvSummaryToday = hrvToday?.hrvSummary as Record<string, unknown> | undefined;
    const hrvFallback = !hrvSummaryToday ? await garmin.getHrvData(yesterday).catch(() => null) : null;
    const hrvSummary = (hrvSummaryToday || hrvFallback?.hrvSummary) as Record<string, unknown> | undefined;

    const summaryTodayRec = summaryToday as Record<string, unknown> | null;
    const needsSummaryFallback =
      !summaryTodayRec ||
      (typeof summaryTodayRec.averageStressLevel !== 'number' &&
        typeof summaryTodayRec.bodyBatteryMostRecentValue !== 'number');
    const summaryYesterday = needsSummaryFallback
      ? ((await garmin.getUserSummary(yesterday).catch(() => null)) as Record<string, unknown> | null)
      : null;
    const summaryRec = summaryTodayRec || summaryYesterday;

    const prevSleepScore = typeof existing.sleep_score === 'number' ? existing.sleep_score : 70;
    const sleepOverall = (sleepDto?.sleepScores as Record<string, Record<string, unknown>> | undefined)?.overall?.value;
    const sleepScore = typeof sleepOverall === 'number' && sleepOverall > 0 ? Math.round(sleepOverall) : prevSleepScore;

    const prevSleepHours = typeof existing.sleep_hours === 'number' ? existing.sleep_hours : 7.2;
    const sleepHours =
      typeof sleepDto?.sleepTimeSeconds === 'number' && sleepDto.sleepTimeSeconds > 0
        ? Number((sleepDto.sleepTimeSeconds / 3600).toFixed(1))
        : prevSleepHours;

    const prevDeepHours = typeof existing.deep_sleep_hours === 'number' ? existing.deep_sleep_hours : 1.5;
    const deepSleepHours =
      typeof sleepDto?.deepSleepSeconds === 'number' && sleepDto.deepSleepSeconds >= 0
        ? Number((sleepDto.deepSleepSeconds / 3600).toFixed(1))
        : prevDeepHours;

    const prevHrvMs = typeof existing.hrv_value_ms === 'number' ? existing.hrv_value_ms : 55;
    const rawHrvMs = hrvSummary?.lastNightAvg ?? hrvSummary?.weeklyAvg;
    const hrvValueMs = typeof rawHrvMs === 'number' && rawHrvMs > 0 ? Math.round(rawHrvMs) : prevHrvMs;

    const rawHrvStatus = typeof hrvSummary?.status === 'string' ? hrvSummary.status.toUpperCase() : '';
    const balancedLow = (hrvSummary?.baseline as Record<string, unknown> | undefined)?.balancedLow;
    const prevHrvStatus =
      existing.hrv_status === 'balanced' || existing.hrv_status === 'unbalanced' || existing.hrv_status === 'low'
        ? existing.hrv_status
        : 'balanced';
    const hrvStatus: 'balanced' | 'unbalanced' | 'low' =
      rawHrvStatus === 'BALANCED'
        ? 'balanced'
        : rawHrvStatus === 'UNBALANCED'
        ? 'unbalanced'
        : rawHrvStatus === 'LOW' || rawHrvStatus === 'POOR'
        ? 'low'
        : typeof balancedLow === 'number'
        ? hrvValueMs >= balancedLow
          ? 'balanced'
          : hrvValueMs >= balancedLow * 0.85
          ? 'unbalanced'
          : 'low'
        : prevHrvStatus;

    const prevBodyBattery = typeof existing.body_battery === 'number' ? existing.body_battery : 68;
    const { level: bodyBattery, trend: bodyBatteryTrend } = extractBodyBatteryLevelAndTrend(
      summaryRec,
      (bbList as Array<Record<string, unknown>> | null) || null,
      prevBodyBattery
    );

    const prevStress = typeof existing.stress_level === 'number' ? existing.stress_level : 24;
    const rawStress = summaryRec?.averageStressLevel;
    const stressLevel =
      typeof rawStress === 'number' && rawStress > 0 && rawStress <= 100
        ? Math.round(rawStress)
        : prevStress;

    // Training Readiness real de Garmin (si falta en el dispositivo, estimar desde recuperación)
    const readinessEntryScore = (morningReadiness as Record<string, unknown> | null)?.score;
    const latestListScore = Array.isArray(readinessList)
      ? (readinessList.find((r) => typeof (r as Record<string, unknown>)?.score === 'number') as Record<string, unknown> | undefined)?.score
      : undefined;
    const garminReadiness =
      typeof readinessEntryScore === 'number'
        ? readinessEntryScore
        : typeof latestListScore === 'number'
        ? latestListScore
        : null;
    const trainingReadiness =
      garminReadiness !== null && garminReadiness >= 1 && garminReadiness <= 100
        ? Math.round(garminReadiness)
        : Math.min(99, Math.max(20, Math.round(sleepScore * 0.4 + bodyBattery * 0.4 + hrvValueMs * 0.3)));

    const rawActivitiesList = (rawActivities || []) as unknown as Array<Record<string, unknown>>;
    const realVo2Max = extractRealVo2Max(
      (trainingStatus as Record<string, unknown> | null) || null,
      maxMetricsRange,
      maxMetricsToday,
      rawActivitiesList
    );
    const prevVo2Max = typeof existing.vo2_max === 'number' ? existing.vo2_max : 44;
    const vo2Max = realVo2Max ?? prevVo2Max;

    const { acuteLoad, chronicLoad, acwr, acwrStatus } = extractLoadAndAcwr(
      (trainingStatus as Record<string, unknown> | null) || null,
      rawActivitiesList,
      today
    );

    await db.execute({
      sql: `
        UPDATE biometric_metrics SET
          body_battery = ?,
          body_battery_trend = ?,
          hrv_status = ?,
          hrv_value_ms = ?,
          sleep_score = ?,
          sleep_hours = ?,
          deep_sleep_hours = ?,
          stress_level = ?,
          training_readiness = ?,
          acute_load = ?,
          chronic_load = ?,
          acwr = ?,
          acwr_status = ?,
          vo2_max = ?,
          updated_at = ?
        WHERE user_id = ?
      `,
      args: [
        bodyBattery,
        bodyBatteryTrend,
        hrvStatus,
        hrvValueMs,
        sleepScore,
        sleepHours,
        deepSleepHours,
        stressLevel,
        trainingReadiness,
        acuteLoad,
        chronicLoad,
        acwr,
        acwrStatus,
        vo2Max,
        new Date().toISOString(),
        userId,
      ],
    });
  } catch (err) {
    console.warn('Aviso sincronizando biometría secundaria:', err);
  }

  return {
    success: true,
    activitiesCount: rawActivities.length,
    message: `¡Sincronizadas con éxito ${rawActivities.length} actividades reales de Garmin Connect!`,
  };
}
