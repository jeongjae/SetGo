import { db } from '../db/db';
import { getExerciseCategories, inferExerciseProgressionStyle } from './exercises';
import {
  cardioRecoveryLoad,
  isHardSet,
  isWarmupSet,
  recoveryEffortMultiplier,
  setVolume,
  strengthSetRecoveryLoad,
} from './recoveryLoad';
import {
  buildRecoverySnapshot,
  type RecoveryGroupStat,
  type RecoveryLoadInput,
  type RecoveryMuscleGroup,
  type RecoverySnapshot,
} from './recovery';
import type { AppLocale } from '../i18n/i18n';
import type {
  CardioRecord,
  ExerciseMaster,
  WorkoutExercise,
  WorkoutSession,
  WorkoutSet,
} from '../types';

export { isHardSet, isWarmupSet, setVolume };

// Strength muscle groups exclude cardio, mirroring the stats pipeline.
export type StrengthMuscleGroup = Exclude<RecoveryMuscleGroup, 'cardio'>;

// Secondary muscle contributions for compound exercises. When an exercise's
// primary category is chest/back/legs AND its progression style is compound,
// these secondary groups are added so that e.g. bench press also fatigues
// triceps and shoulders (even when categoryTags only lists the primary).
const COMPOUND_SECONDARY: Partial<Record<StrengthMuscleGroup, StrengthMuscleGroup[]>> = {
  chest: ['triceps', 'shoulder'],
  back: ['biceps'],
  legs: ['core'],
};

// The helpers below mirror the recovery load logic used by StatsPage so the
// Today recovery warning and the Insights dashboard stay in sync.
export function exerciseMuscleGroups(exercise: ExerciseMaster): StrengthMuscleGroup[] {
  const categories = getExerciseCategories(exercise);
  const mapped = categories
    .map((category): StrengthMuscleGroup | undefined => {
      if (
        category === 'chest'
        || category === 'back'
        || category === 'legs'
        || category === 'shoulder'
        || category === 'biceps'
        || category === 'triceps'
        || category === 'core'
      ) {
        return category;
      }
      return undefined;
    })
    .filter((group): group is StrengthMuscleGroup => Boolean(group));

  const haystack = `${exercise.id} ${exercise.nameKo} ${exercise.nameEn ?? ''}`.toLowerCase();
  if (/(core|abs|abdominal|plank|crunch|코어|복근)/.test(haystack)) mapped.push('core');

  return Array.from(new Set(mapped));
}

export function exerciseRecoveryMuscleGroups(exercise: ExerciseMaster): RecoveryMuscleGroup[] {
  const groups: RecoveryMuscleGroup[] = [...exerciseMuscleGroups(exercise)];
  const categories = getExerciseCategories(exercise);
  if (categories.includes('cardio')) groups.push('cardio');
  if (groups.length === 0 && categories.includes('bodyweight')) groups.push('core');
  return Array.from(new Set(groups));
}

// Return the secondary muscle groups that should receive a reduced fatigue
// signal when this compound exercise is performed. Returns an empty array
// for isolation, bodyweight, or exercises whose secondaries are already
// covered by their categoryTags.
export function exerciseSecondaryMuscleGroups(
  exercise: ExerciseMaster,
  primaryGroups: RecoveryMuscleGroup[],
): RecoveryMuscleGroup[] {
  const style = inferExerciseProgressionStyle(exercise);
  if (style !== 'compound') return [];
  const secondaries: RecoveryMuscleGroup[] = [];
  for (const group of primaryGroups) {
    const secs = COMPOUND_SECONDARY[group as StrengthMuscleGroup];
    if (secs) {
      for (const sec of secs) {
        if (!primaryGroups.includes(sec)) secondaries.push(sec);
      }
    }
  }
  return Array.from(new Set(secondaries));
}

export type RecoveryDataset = {
  sessions: WorkoutSession[];
  workoutExercises: WorkoutExercise[];
  sets: WorkoutSet[];
  cardio: CardioRecord[];
  exercises: ExerciseMaster[];
};

// Convert completed workout and cardio rows into recovery load inputs.
export function buildRecoveryInputs(dataset: RecoveryDataset): RecoveryLoadInput[] {
  const { sessions, workoutExercises, sets, cardio, exercises } = dataset;
  const sessionById = new Map(sessions.map((session) => [session.id, session]));
  const exerciseById = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const setsByWorkoutExercise = new Map<string, WorkoutSet[]>();
  sets.forEach((set) => {
    const list = setsByWorkoutExercise.get(set.workoutExerciseId) ?? [];
    list.push(set);
    setsByWorkoutExercise.set(set.workoutExerciseId, list);
  });

  // Include both completed AND in-progress sessions in recovery calculation.
  // An active workout should immediately register fatigue on trained muscles,
  // not wait until the session is formally ended.
  const recoverySessionIds = new Set(
    sessions.filter((session) => session.status === 'completed' || session.status === 'in_progress').map((session) => session.id),
  );
  const recoveryWorkoutExercises = workoutExercises.filter((item) => recoverySessionIds.has(item.sessionId));

  // Fraction of primary load applied to compound secondary muscle groups.
  const SECONDARY_LOAD_FRACTION = 0.35;

  const strengthInputs = recoveryWorkoutExercises.flatMap((workoutExercise) => {
    const session = sessionById.get(workoutExercise.sessionId);
    const exercise = exerciseById.get(workoutExercise.exerciseId);
    if (!session || !exercise) return [];
    const primaryGroups = exerciseRecoveryMuscleGroups(exercise);
    if (primaryGroups.length === 0) return [];
    const secondaryGroups = exerciseSecondaryMuscleGroups(exercise, primaryGroups);
    const completedAt = session.endedAt ?? session.startedAt ?? `${session.date}T12:00:00`;
    return (setsByWorkoutExercise.get(workoutExercise.id) ?? [])
      .filter((set) => set.isCompleted)
      .flatMap((set) => {
        const baseLoad = strengthSetRecoveryLoad(set);
        const primary: RecoveryLoadInput = {
          date: session.date,
          completedAt,
          muscleGroups: primaryGroups,
          load: baseLoad,
          isHard: isHardSet(set, exercise),
          isWarmup: isWarmupSet(set, exercise),
          effortMultiplier: recoveryEffortMultiplier(set),
        };
        if (secondaryGroups.length === 0) return [primary];
        // Compound secondary muscles receive a reduced fatigue signal.
        const secondary: RecoveryLoadInput = {
          date: session.date,
          completedAt,
          muscleGroups: secondaryGroups,
          load: Math.round(baseLoad * SECONDARY_LOAD_FRACTION),
          isHard: isHardSet(set, exercise),
          isWarmup: isWarmupSet(set, exercise),
          effortMultiplier: recoveryEffortMultiplier(set),
        };
        return [primary, secondary];
      });
  });

  const cardioBySessionId = new Map<string, CardioRecord[]>();
  cardio.forEach((record) => {
    const list = cardioBySessionId.get(record.sessionId) ?? [];
    list.push(record);
    cardioBySessionId.set(record.sessionId, list);
  });
  const cardioInputs = sessions
    .filter((session) => recoverySessionIds.has(session.id))
    .flatMap((session) => (cardioBySessionId.get(session.id) ?? [])
      .filter((record) => record.isDraft !== true)
      .map((record) => {
        return {
          date: session.date,
          completedAt: record.endedAt ?? record.startedAt,
          muscleGroups: ['cardio'] as RecoveryMuscleGroup[],
          load: cardioRecoveryLoad(record),
        };
      }));

  return [...strengthInputs, ...cardioInputs];
}

// Load all workout data and build a recovery snapshot as of the given moment.
export async function loadRecoverySnapshot(asOf: Date = new Date()): Promise<RecoverySnapshot> {
  const [sessions, workoutExercises, sets, exercises, cardio] = await Promise.all([
    db.workoutSessions.toArray(),
    db.workoutExercises.toArray(),
    db.workoutSets.toArray(),
    db.exercises.toArray(),
    db.cardioRecords.toArray(),
  ]);
  const inputs = buildRecoveryInputs({ sessions, workoutExercises, sets, cardio, exercises });
  return buildRecoverySnapshot(inputs, { asOf });
}

// Return the planned groups whose recovery is still below the warning threshold, worst first.
export function recoveryWarningGroups(
  snapshot: RecoverySnapshot,
  groups: RecoveryMuscleGroup[],
  threshold = 50,
): RecoveryGroupStat[] {
  const wanted = new Set(groups);
  return snapshot.groups
    .filter((stat) => wanted.has(stat.group) && stat.recoveryPercent < threshold)
    .sort((a, b) => a.recoveryPercent - b.recoveryPercent);
}

const recoveryGroupLabels: Record<AppLocale, Record<RecoveryMuscleGroup, string>> = {
  en: {
    chest: 'Chest',
    back: 'Back',
    legs: 'Legs',
    shoulder: 'Shoulders',
    biceps: 'Biceps',
    triceps: 'Triceps',
    core: 'Core',
    cardio: 'Cardio',
  },
  ko: {
    chest: '가슴',
    back: '등',
    legs: '하체',
    shoulder: '어깨',
    biceps: '이두',
    triceps: '삼두',
    core: '코어',
    cardio: '유산소',
  },
};

export function recoveryGroupLabel(group: RecoveryMuscleGroup, locale: AppLocale): string {
  return recoveryGroupLabels[locale][group];
}
