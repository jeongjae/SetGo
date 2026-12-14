import { db } from './db';
import { getActiveRoutine, getActiveRoutineDays, getActiveWeeklySchedule, getCyclePlanItemForDate, getRoutineCyclePlan, isRoutineScheduledForDate } from './routines';
import { exerciseRecoveryMuscleGroups, loadRecoverySnapshot } from '../domain/recoveryInputs';
import { forecast, shiftDate, type Slot, type TrainingDay } from '../domain/adaptivePlan';
import type { WorkoutPlanKind } from '../types';

export type Edit = { date: string; kind?: WorkoutPlanKind; routineDayId?: string };

export async function loadForecast(today: string, edit?: Edit) {
  const routine = await getActiveRoutine();
  if (!routine) return [];
  const [days, cycle, weekly, overrides, sessions, plans, exercises, recovery] = await Promise.all([
    getActiveRoutineDays(), getRoutineCyclePlan(routine.id), getActiveWeeklySchedule(),
    db.calendarPlanOverrides.where('routineId').equals(routine.id).toArray(),
    db.workoutSessions.where('date').between(shiftDate(today, -28), today, true, true).toArray(),
    db.routineExercisePlans.toArray(), db.exercises.toArray(), loadRecoverySnapshot(),
  ]);
  const byId = new Map(days.map(d => [d.id, d]));
  const completed = sessions.filter(s => !s.isDemo && s.status === 'completed' && s.entryKind !== 'running');
  const logged = await db.workoutExercises.where('sessionId').anyOf(completed.map(s => s.id)).toArray();
  const sets = await db.workoutSets.where('workoutExerciseId').anyOf(logged.map(e => e.id)).toArray();
  const owner = new Map(logged.map(e => [e.id, e.sessionId]));
  const history: TrainingDay[] = [];
  for (const s of completed) {
    const work = sets.filter(x => owner.get(x.workoutExerciseId) === s.id && x.isCompleted && !x.isWarmup && x.type !== 'warmup');
    if (!work.length && !s.routineDayId && !s.totalStrengthVolumeKg) continue;
    history.push({ date: s.date, day: byId.get(s.routineDayId ?? ''),
      hard: work.filter(x => x.isHard || x.type === 'failure' || (x.rir ?? 5) <= 1).length >= 3 });
  }
  const master = new Map(exercises.map(e => [e.id, e]));
  const recoveryByDay: Record<string, number> = {};
  for (const day of days) {
    const groups = new Set(plans.filter(p => p.routineDayId === day.id).flatMap(p => {
      const e = master.get(p.exerciseId);
      return e ? exerciseRecoveryMuscleGroups(e) : [];
    }));
    const values = recovery.groups.filter(g => g.group !== 'cardio' && groups.has(g.group)).map(g => g.recoveryPercent);
    if (values.length) recoveryByDay[day.id] = values.reduce((a, b) => a + b, 0) / values.length;
  }
  function override(date: string) {
    const saved = overrides.find(o => o.date === date);
    return edit?.date === date ? edit.kind ? edit : undefined : saved;
  }
  const slots: Slot[] = Array.from({ length: 16 }, (_, i) => {
    const date = shiftDate(today, i);
    const manual = override(date);
    if (manual) return { date, fixed: true, kind: manual.kind ?? (manual.routineDayId ? 'routine' : 'rest'),
      routineDay: byId.get(manual.routineDayId ?? '') };
    if (!isRoutineScheduledForDate(routine, date)) return { date, kind: 'rest' };
    const item = getCyclePlanItemForDate(routine, cycle, date);
    const weekday = weekly.find(w => w.weekday === new Date(date + 'T12:00:00').getDay());
    const day = byId.get((item ? item.routineDayId : weekday?.routineDayId) ?? '');
    const resume = item?.kind === 'rest' && override(shiftDate(date, -1))?.kind === 'rest';
    return { date, kind: item?.kind ?? (day && !weekday?.isRestDay ? 'routine' : 'rest'), routineDay: day, resume };
  });
  const candidates = days.filter(d => cycle.some(c => c.kind === 'routine' && c.routineDayId === d.id));
  return forecast(slots, candidates, history, recoveryByDay, candidates.length > 1).slice(0, 14);
}
