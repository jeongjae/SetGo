import type { ExerciseTargetRecommendation, RecentExerciseSession } from './recommendations';

export function adjustForFatigue(base: ExerciseTargetRecommendation, recent: RecentExerciseSession[],
  recovery: number | undefined, increment: number) {
  const work = recent.slice(0, 2).map(s => s.sets.filter(x => x.isCompleted && !x.isWarmup && x.type !== 'warmup'));
  const strained = work.length === 2 && work.every(sets => sets.some(x => x.type === 'failure' || x.rir === 0));
  const low = recovery !== undefined && recovery < 60;
  if (!low && !strained) return { target: base, adjusted: false };
  const previous = work[0]?.reduce((max, s) => Math.max(max, s.weightKg), 0);
  const weight = base.weightKg ?? 0;
  const ceiling = previous ? Math.min(weight, previous) : weight;
  const reduced = increment > 0 && ceiling > increment ? Math.round((ceiling - increment) * 100) / 100 : ceiling;
  const reps = Math.max(1, Math.min(base.reps, Math.max(base.targetRepMin, base.reps - 2)));
  return {
    adjusted: true,
    target: {
      ...base, weightKg: reduced, reps, rir: Math.max(3, base.rir ?? 0),
      reason: low ? 'Low recovery: lighter work today.' : 'Repeated maximal efforts: lighter work today.',
    },
  };
}
