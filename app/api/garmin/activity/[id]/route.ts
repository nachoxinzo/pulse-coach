import { NextResponse } from 'next/server';
import { getCurrentUser, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';
import { getDb, initDb } from '@/lib/db';
import { getGarminClient } from '@/lib/garmin-sync';
import { checkRateLimit } from '@/lib/rate-limit';

export interface GarminLiveHrZone {
  zone: string;
  label: string;
  minBpm: number;
  maxBpm: number;
  timeSec: number;
  percent: number;
  color: string;
}

export interface GarminLiveExerciseSet {
  setNumber: number;
  exerciseName: string;
  reps: number | null;
  weightKg: number | null;
  durationSec: number;
}

export interface GarminLiveSplit {
  index: number;
  distanceKm: number;
  durationSec: number;
  paceOrSpeedStr: string;
  avgHr: number | null;
  elevationGainM: number;
  avgCadence: number | null;
  avgPower: number | null;
}

export interface GarminLiveActivityTelemetry {
  summary: {
    calories: number | null;
    avgHr: number | null;
    maxHr: number | null;
    durationMin: number | null;
    distanceKm: number | null;
    elevationGainM: number | null;
    avgCadence: number | null;
    cadenceUnit: string | null;
    avgPowerWatts: number | null;
    maxPowerWatts: number | null;
    aerobicTE: number | null;
    anaerobicTE: number | null;
    teLabel: string | null;
    totalSets: number;
    activeSets: number;
    totalReps: number;
    totalVolumeKg: number;
  };
  hrZones: GarminLiveHrZone[];
  exerciseSets: GarminLiveExerciseSet[];
  splits: GarminLiveSplit[];
}

const ZONE_META: Record<number, { label: string; color: string }> = {
  1: { label: 'Recuperación Activa', color: '#38BDF8' },
  2: { label: 'Base Aeróbica', color: '#34D399' },
  3: { label: 'Tempo Aeróbico', color: '#FBBF24' },
  4: { label: 'Umbral Anaeróbico', color: '#F97316' },
  5: { label: 'Potencia VO2 Máx', color: '#EF4444' },
};

function formatExerciseLabel(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return 'Ejercicio de Fuerza';
  return raw
    .trim()
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatLapPaceOrSpeed(sport: string, distanceM: number, durationSec: number): string {
  if (distanceM <= 0 || durationSec <= 0) return '—';
  const speedMps = distanceM / durationSec;
  if (sport === 'cycling' || sport === 'mtb') {
    return `${(speedMps * 3.6).toFixed(1)} km/h`;
  }
  const totalSecPerKm = Math.max(1, Math.round(1000 / speedMps));
  const m = Math.floor(totalSecPerKm / 60);
  const s = totalSecPerKm % 60;
  return `${m}:${String(s).padStart(2, '0')} /km`;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: 'Sesión no autenticada.' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const rateLimit = checkRateLimit(`garmin-activity:${user.userId}`, 30, 60 * 1000);
  if (!rateLimit.success) {
    return NextResponse.json(
      {
        success: false,
        error: `Demasiadas consultas de detalle. Espera ${rateLimit.resetSeconds} segundos.`,
      },
      {
        status: 429,
        headers: { ...PRIVATE_NO_STORE_HEADERS, 'Retry-After': String(rateLimit.resetSeconds) },
      }
    );
  }

  const { id } = await context.params;
  if (!id || id.length > 128) {
    return NextResponse.json(
      { success: false, error: 'Identificador de actividad inválido.' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  try {
    const db = getDb();
    await initDb();
    const res = await db.execute({
      sql: `
        SELECT id, source, sport, title, date, duration_min, distance_km, avg_hr, max_hr, calories, elevation_gain_m, avg_pace_or_speed
        FROM activities
        WHERE id = ? AND user_id = ?
        LIMIT 1
      `,
      args: [id, user.userId],
    });

    if (res.rows.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Actividad no encontrada.' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const row = res.rows[0] as Record<string, unknown>;
    const garminIdMatch = String(row.id || '').match(/^garmin-[^-]+-(\d+)$/);
    if (!garminIdMatch) {
      return NextResponse.json(
        { success: false, source: 'fallback' },
        { headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const garminActivityId = garminIdMatch[1];
    const garmin = await getGarminClient(user.userId);
    if (!garmin) {
      return NextResponse.json(
        { success: false, source: 'fallback' },
        { headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const sport = String(row.sport || 'running');
    const isStrengthOrGym =
      sport === 'strength_mobility' || (sport === 'cardio' && !Number(row.distance_km || 0));
    const isCycling = sport === 'cycling' || sport === 'mtb';
    const hasDistance = !isStrengthOrGym && Number(row.distance_km || 0) > 0;

    const [activityDetail, hrZonesRaw, exerciseSetsRaw, splitsRaw] = await Promise.all([
      garmin.getActivity(garminActivityId).catch(() => null),
      garmin.getActivityHrInTimezones(garminActivityId).catch(() => null),
      isStrengthOrGym ? garmin.getActivityExerciseSets(garminActivityId).catch(() => null) : Promise.resolve(null),
      hasDistance ? garmin.getActivitySplits(garminActivityId).catch(() => null) : Promise.resolve(null),
    ]);

    const detailRec = (activityDetail || {}) as Record<string, unknown>;
    const dto = ((detailRec.summaryDTO as Record<string, unknown> | undefined) || detailRec) as Record<
      string,
      unknown
    >;

    const rawMaxHr = numOrNull(dto.maxHR) ?? numOrNull(row.max_hr) ?? 185;
    const rawAvgHr = numOrNull(dto.averageHR) ?? numOrNull(row.avg_hr);
    const rawCalories = numOrNull(dto.calories) ?? numOrNull(row.calories);
    const rawDurationSec = numOrNull(dto.duration);
    const durationMin =
      rawDurationSec !== null ? Math.round(rawDurationSec / 60) : numOrNull(row.duration_min);

    const distanceM = numOrNull(dto.distance);
    const distanceKm = isStrengthOrGym
      ? null
      : distanceM !== null && distanceM > 0
      ? Number((distanceM / 1000).toFixed(2))
      : numOrNull(row.distance_km);

    const elevGain = numOrNull(dto.elevationGain);
    const elevationGainM = isStrengthOrGym
      ? null
      : elevGain !== null && elevGain >= 0
      ? Math.round(elevGain)
      : numOrNull(row.elevation_gain_m);

    let avgCadence: number | null = null;
    let cadenceUnit: string | null = null;
    if (!isStrengthOrGym) {
      if (isCycling) {
        const bikeCad = numOrNull(dto.averageBikeCadence) ?? numOrNull(dto.averageBikingCadenceInRevPerMinute);
        if (bikeCad !== null && bikeCad > 0) {
          avgCadence = Math.round(bikeCad);
          cadenceUnit = 'rpm';
        }
      } else {
        const runCad = numOrNull(dto.averageRunCadence) ?? numOrNull(dto.averageRunningCadenceInStepsPerMinute);
        if (runCad !== null && runCad > 0) {
          avgCadence = Math.round(runCad);
          cadenceUnit = 'ppm';
        }
      }
    }

    const rawAvgPower = numOrNull(dto.averagePower);
    const rawMaxPower = numOrNull(dto.maxPower);
    const avgPowerWatts = rawAvgPower !== null && rawAvgPower > 0 ? Math.round(rawAvgPower) : null;
    const maxPowerWatts = rawMaxPower !== null && rawMaxPower > 0 ? Math.round(rawMaxPower) : null;

    const rawAerobicTe = numOrNull(dto.trainingEffect);
    const rawAnaerobicTe = numOrNull(dto.anaerobicTrainingEffect);
    const aerobicTE = rawAerobicTe !== null && rawAerobicTe >= 0 ? Number(rawAerobicTe.toFixed(1)) : null;
    const anaerobicTE = rawAnaerobicTe !== null && rawAnaerobicTe >= 0 ? Number(rawAnaerobicTe.toFixed(1)) : null;
    const teLabel =
      typeof dto.trainingEffectLabel === 'string' && dto.trainingEffectLabel.trim()
        ? formatExerciseLabel(dto.trainingEffectLabel)
        : null;

    // 1. Zonas cardíacas reales
    const hrZonesList = Array.isArray(hrZonesRaw)
      ? (hrZonesRaw as Array<Record<string, unknown>>)
      : Array.isArray((hrZonesRaw as Record<string, unknown> | null)?.hrInTimezones)
      ? ((hrZonesRaw as Record<string, unknown>).hrInTimezones as Array<Record<string, unknown>>)
      : [];

    const sortedZones = [...hrZonesList]
      .filter((z) => typeof z?.zoneNumber === 'number' && z.zoneNumber >= 1 && z.zoneNumber <= 5)
      .sort((a, b) => Number(a.zoneNumber) - Number(b.zoneNumber));

    const totalZoneSecs = sortedZones.reduce((acc, z) => acc + Math.max(0, Number(z.secsInZone) || 0), 0);
    const hrZones: GarminLiveHrZone[] =
      totalZoneSecs > 0
        ? sortedZones.map((z, idx) => {
            const zoneNum = Number(z.zoneNumber);
            const secs = Math.max(0, Math.round(Number(z.secsInZone) || 0));
            const lowBpm = Math.round(Number(z.zoneLowBoundary) || 0);
            const nextLow =
              idx + 1 < sortedZones.length ? Math.round(Number(sortedZones[idx + 1].zoneLowBoundary) || 0) : null;
            const highBpm =
              nextLow && nextLow > lowBpm ? nextLow - 1 : Math.max(Math.round(rawMaxHr), lowBpm + 15);
            const meta = ZONE_META[zoneNum] || { label: `Zona ${zoneNum}`, color: '#64748B' };
            return {
              zone: `Z${zoneNum}`,
              label: meta.label,
              minBpm: lowBpm,
              maxBpm: highBpm,
              timeSec: secs,
              percent: Math.round((secs / totalZoneSecs) * 100),
              color: meta.color,
            };
          })
        : [];

    // 2. Series y ejercicios reales (Fuerza / Gimnasio)
    const rawSets = Array.isArray((exerciseSetsRaw as Record<string, unknown> | null)?.exerciseSets)
      ? ((exerciseSetsRaw as Record<string, unknown>).exerciseSets as Array<Record<string, unknown>>)
      : [];

    const exerciseSets: GarminLiveExerciseSet[] = [];
    let totalReps = 0;
    let totalVolumeKg = 0;

    rawSets.forEach((s) => {
      const setType = typeof s.setType === 'string' ? s.setType.toUpperCase() : '';
      const repsRaw = numOrNull(s.repetitionCount);
      const isActive = setType === 'ACTIVE' || (setType !== 'REST' && repsRaw !== null && repsRaw > 0);
      if (!isActive) return;

      const exercises = Array.isArray(s.exercises) ? (s.exercises as Array<Record<string, unknown>>) : [];
      const primaryExercise = exercises[0] || {};
      const exerciseName = formatExerciseLabel(primaryExercise.name || primaryExercise.category);
      const reps = repsRaw !== null && repsRaw > 0 ? Math.round(repsRaw) : null;

      // Garmin almacena weight en gramos (ej. 40000 = 40 kg; -1 / 0 = peso corporal)
      const weightGrams = numOrNull(s.weight);
      const weightKg = weightGrams !== null && weightGrams > 0 ? Number((weightGrams / 1000).toFixed(1)) : null;
      const durationSec = Math.max(0, Math.round(numOrNull(s.duration) || 0));

      if (reps !== null) {
        totalReps += reps;
        if (weightKg !== null) {
          totalVolumeKg += weightKg * reps;
        }
      }

      exerciseSets.push({
        setNumber: exerciseSets.length + 1,
        exerciseName,
        reps,
        weightKg,
        durationSec,
      });
    });

    // 3. Parciales reales por vuelta/km (solo deportes de distancia)
    const lapDTOs = Array.isArray((splitsRaw as Record<string, unknown> | null)?.lapDTOs)
      ? ((splitsRaw as Record<string, unknown>).lapDTOs as Array<Record<string, unknown>>)
      : [];

    const splits: GarminLiveSplit[] = !isStrengthOrGym
      ? lapDTOs
          .filter((lap) => Number(lap.distance || 0) > 0 && Number(lap.duration || 0) > 0)
          .map((lap, idx) => {
            const lapDistM = Number(lap.distance || 0);
            const lapDurSec = Math.round(Number(lap.duration || 0));
            const lapCad = isCycling
              ? numOrNull(lap.averageBikeCadence)
              : numOrNull(lap.averageRunCadence);
            const lapPow = numOrNull(lap.averagePower);
            return {
              index: idx + 1,
              distanceKm: Number((lapDistM / 1000).toFixed(2)),
              durationSec: lapDurSec,
              paceOrSpeedStr: formatLapPaceOrSpeed(sport, lapDistM, lapDurSec),
              avgHr: numOrNull(lap.averageHR) ? Math.round(Number(lap.averageHR)) : null,
              elevationGainM: Math.round(numOrNull(lap.elevationGain) || 0),
              avgCadence: lapCad !== null && lapCad > 0 ? Math.round(lapCad) : null,
              avgPower: lapPow !== null && lapPow > 0 ? Math.round(lapPow) : null,
            };
          })
      : [];

    const telemetry: GarminLiveActivityTelemetry = {
      summary: {
        calories: rawCalories !== null ? Math.round(rawCalories) : null,
        avgHr: rawAvgHr !== null ? Math.round(rawAvgHr) : null,
        maxHr: rawMaxHr !== null ? Math.round(rawMaxHr) : null,
        durationMin,
        distanceKm,
        elevationGainM,
        avgCadence,
        cadenceUnit,
        avgPowerWatts,
        maxPowerWatts,
        aerobicTE,
        anaerobicTE,
        teLabel,
        totalSets: rawSets.length,
        activeSets: exerciseSets.length,
        totalReps,
        totalVolumeKg: Math.round(totalVolumeKg),
      },
      hrZones,
      exerciseSets,
      splits,
    };

    return NextResponse.json(
      { success: true, source: 'garmin_live', telemetry },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('Error fetching Garmin activity telemetry:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      { success: false, source: 'fallback' },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
}
