import { family, phase } from './adaptivePlan';
import { getExerciseName } from './exercises';
import type { RoutineDay, WorkoutRecommendationExerciseTarget as Target } from '../types';
import type { Preview } from '../components/SessionPreview';
import type { AppLocale } from '../i18n/i18n';

type Item = { name: string; target: Target; recovery?: number; strained: boolean };
export type Option = { id: 'original' | 'lighter' | 'maintenance'; day: RoutineDay; items: Item[] };
export type Review = { baseline: Option; choices: Option[]; key: string };

function items(rows: Preview, adjusted: boolean, locale: AppLocale): Item[] {
  return rows.filter(r => !(adjusted && r.omit)).map(r => ({
    name: getExerciseName(r.exercise, locale), recovery: r.recovery, strained: r.adjusted,
    target: adjusted ? r.accepted : {
      ...r.base, planId: r.accepted.planId, exerciseId: r.exercise.id, weightKg: r.base.weightKg ?? 0,
    },
  }));
}

export function validTargets(list: Item[]) {
  return list.length > 0 && new Set(list.map(i => i.target.exerciseId)).size === list.length
    && list.every(({target: t}) => Number.isFinite(t.weightKg) && t.weightKg >= 0
      && Number.isInteger(t.reps) && t.reps > 0 && Number.isInteger(t.sets) && t.sets > 0
      && (t.rir == null || Number.isFinite(t.rir) && t.rir >= 0));
}

function safe(list: Item[]) {
  return validTargets(list) && list.every(i => !i.strained || (i.target.rir ?? 0) >= 3);
}

export function canOffer(base: Item[], next: Item[]) {
  if (!safe(next)) return false;
  let reduced = next.length < base.length;
  for (const {target: b} of next) {
    const row = base.find(i => i.target.exerciseId === b.exerciseId);
    if (!row) return false;
    const a = row.target;
    if (b.weightKg > a.weightKg || b.reps * b.sets > a.reps * a.sets || b.sets > a.sets ||
      (b.rir ?? 0) < (a.rir ?? 0) || (row.strained && (b.rir ?? 0) < 3)) return false;
    if (b.weightKg < a.weightKg || b.reps * b.sets < a.reps * a.sets || (b.rir ?? 0) > (a.rir ?? 0)) reduced = true;
  }
  return reduced;
}

export function findMaintenance(day: RoutineDay, days: RoutineDay[]) {
  if (phase(day) !== 'hypertrophy') return;
  const matches = days.filter(d => d.routineId === day.routineId && d.id !== day.id
    && phase(d) === 'maintenance' && family(day) === family(d));
  return matches.length === 1 ? matches[0] : undefined;
}

export function buildReview(day: RoutineDay, rows: Preview, applied: boolean, locale: AppLocale,
  scope: string, other?: { day: RoutineDay; rows: Preview }): Review | undefined {
  const baseline: Option = { id: 'original', day, items: items(rows, applied, locale) };
  if (!validTargets(baseline.items)) return;
  const choices: Option[] = [];
  if (safe(baseline.items)) choices.push(baseline);
  if (!applied) {
    const lighter = items(rows, true, locale);
    if (canOffer(baseline.items, lighter)) choices.push({id:'lighter', day, items:lighter});
    if (other) {
      const maintenance = items(other.rows, true, locale);
      if (canOffer(baseline.items, maintenance)) choices.push({id:'maintenance',day:other.day,items:maintenance});
    }
  }
  return {baseline, choices, key: JSON.stringify([scope, applied, baseline, choices])};
}

export function describeOption({id,day,items}: Option) {
  return {candidateId:id, kind:'routine', name:day.name, intensityPhase:phase(day),
    targets:items.map(({name,recovery,strained,target:{weightKg,reps,sets,rir}}) =>
      ({name,recovery,strained,weightKg,reps,sets,rir}))};
}
