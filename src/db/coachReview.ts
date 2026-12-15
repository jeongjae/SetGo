import { db } from './db';
import { previewSession } from './workouts';
import { getActiveRoutine, getActiveRoutineDays } from './routines';
import { buildReview, findMaintenance } from '../domain/coachReview';
import { loadRecoverySnapshot } from '../domain/recoveryInputs';
import { isWarmupOnlyExercise } from '../domain/exercises';
import { loadForecast } from './adaptivePlan';
import type { AppLocale } from '../i18n/i18n';
import type { RoutineDay } from '../types';
import { coachActivity } from './coachActivity';

export async function loadReview(today: string, dayId: string, applied: boolean, locale: AppLocale) {
  const [routine, days, forecast, recovery, stamp, sessions] = await Promise.all([
    getActiveRoutine(), getActiveRoutineDays(), loadForecast(today), loadRecoverySnapshot(),
    coachActivity(today), db.workoutSessions.where('date').equals(today).toArray(),
  ]);
  const day = days.find(d => d.id === dayId);
  if (!routine || !day || day.routineId !== routine.id || forecast[0]?.kind !== 'routine'
    || forecast[0].routineDay?.id !== day.id || sessions.some(s => s.status === 'in_progress')
    || day.intensityPhase === 'deload' || day.intensityPhase === 'cardio') return;
  async function read(d: RoutineDay) {
    const plans = await db.routineExercisePlans.where('routineDayId').equals(d.id).sortBy('order');
    const exercises = await db.exercises.bulkGet(plans.map(p => p.exerciseId));
    if (exercises.some(e => !e)) return;
    const rows = await previewSession(d, plans, recovery);
    if (rows.length !== exercises.filter(e => !isWarmupOnlyExercise(e)).length) return;
    return { day:d, rows, plans };
  }
  const alt = !forecast[0].fixed && !applied && findMaintenance(day, days);
  const [base, other] = await Promise.all([read(day), alt ? read(alt) : undefined]);
  if (!base) return;
  const scope = JSON.stringify([stamp, routine.id, forecast, base.plans, other?.plans]);
  return buildReview(day, base.rows, applied, locale, scope, other);
}
