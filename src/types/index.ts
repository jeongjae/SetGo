export type ExerciseStage = 'warmup' | 'main' | 'cooldown';

export type ExerciseCategory =
  | 'chest'
  | 'back'
  | 'shoulder'
  | 'biceps'
  | 'triceps'
  | 'legs'
  | 'core'
  | 'cardio'
  | 'bodyweight'
  | 'mobility';

export type RoutineSplitType =
  | 'upper_lower_2'
  | 'chest_back_legs_3'
  | 'push_pull_assist_3'
  | 'upper_lower_4'
  | 'full_body_3'
  | 'classic_5'
  | 'custom';

export type WorkoutStatus = 'planned' | 'in_progress' | 'completed' | 'skipped';

export type WorkoutExerciseStatus = 'planned' | 'completed' | 'skipped';

export type WorkoutPlanKind = 'routine' | 'rest' | 'running' | 'free';
export type WorkoutSessionKind = 'planned' | 'running' | 'free';
export type WorkoutRecommendationSource =
  | 'adaptive'
  | 'override'
  | 'cycle'
  | 'weekly-schedule'
  | 'make-up'
  | 'next-routine-day'
  | 'rest'
  | 'fallback';
export type WorkoutRecommendationReason =
  | 'adaptivePlan'
  | 'manualOverride'
  | 'cycleRoutine'
  | 'weeklyRoutine'
  | 'makeUpSkippedWorkout'
  | 'plannedRunning'
  | 'restDay'
  | 'nextRoutineAfterLatestWorkout'
  | 'noActiveRoutine';
export type ExerciseProgressionStyle = 'compound' | 'isolation' | 'bodyweight' | 'stable';
export type WorkoutRecommendationSnapshot = {
  kind: WorkoutPlanKind;
  sessionKind: WorkoutSessionKind;
  routineDayId?: string;
  label: string;
  source: WorkoutRecommendationSource;
  reason: WorkoutRecommendationReason;
  confidence: 'low' | 'medium' | 'high';
  exerciseTargets?: WorkoutRecommendationExerciseTarget[];
  createdAt: string;
};
export type WorkoutRecommendationExerciseTarget = {
  planId: string;
  exerciseId: string;
  weightKg: number;
  reps: number;
  sets: number;
  rir?: number;
  targetRepMin?: number;
  targetRepMax?: number;
  confidence: 'low' | 'medium' | 'high';
  reason: string;
};

export type TimeBand = 'early' | 'morning' | 'afternoon' | 'evening';

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type ExerciseMaster = {
  id: string;
  nameKo: string;
  nameEn?: string;
  stage: ExerciseStage;
  stageTags?: ExerciseStage[];
  category: ExerciseCategory;
  categoryTags?: ExerciseCategory[];
  progressionStyle?: ExerciseProgressionStyle;
  description?: string;
  defaultEmoji: string;
  preferredWeightIncrementKg?: number;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type Routine = {
  id: string;
  name: string;
  splitType: RoutineSplitType;
  startDate: string;
  endDate?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type RoutineDay = {
  id: string;
  routineId: string;
  code: string;
  name: string;
  sequence: number;
  family?: string;
  intensityPhase?: 'hypertrophy' | 'maintenance' | 'deload' | 'cardio';
};

export type WeeklySchedule = {
  id: string;
  routineId: string;
  weekday: Weekday;
  routineDayId?: string;
  isRestDay: boolean;
};

export type RoutineCyclePlanItem = {
  id: string;
  routineId: string;
  order: number;
  kind: WorkoutPlanKind;
  routineDayId?: string;
};

export type CalendarPlanOverride = {
  id: string;
  date: string;
  routineId: string;
  kind?: WorkoutPlanKind;
  routineDayId?: string;
  isRestDay: boolean;
  createdAt: string;
  updatedAt: string;
};

export type RoutineExercisePlan = {
  id: string;
  routineDayId: string;
  exerciseId: string;
  order: number;
  plannedWeightKg?: number;
  plannedReps?: number;
  plannedSets?: number;
  plannedRir?: number;
  plannedRestSeconds?: number;
  targetRepMin?: number;
  targetRepMax?: number;
  progressionStyle?: ExerciseProgressionStyle;
  preferredWeightIncrementKg?: number;
  note?: string;
};

export type WorkoutSession = {
  id: string;
  date: string;
  startedAt?: string;
  endedAt?: string;
  timeBand: TimeBand;
  routineId?: string;
  routineDayId?: string;
  cyclePlanItemId?: string;
  entryKind?: WorkoutSessionKind;
  recommendationSnapshot?: WorkoutRecommendationSnapshot;
  status: WorkoutStatus;
  totalStrengthVolumeKg: number;
  memo?: string;
  autoSkipped?: boolean;
  skipReason?: 'companion_cardio_completed' | 'manual';
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type WorkoutExercise = {
  id: string;
  sessionId: string;
  exerciseId: string;
  order: number;
  status: WorkoutExerciseStatus;
  totalVolumeKg: number;
  previousWorkoutExerciseId?: string;
  restSeconds?: number;
  memo?: string;
};

export type WorkoutSetType = 'normal' | 'warmup' | 'drop' | 'failure';

export type WorkoutSet = {
  id: string;
  workoutExerciseId: string;
  setNo: number;
  weightKg: number;
  reps: number;
  estimatedOneRmKg?: number;
  rir?: number;
  isCompleted: boolean;
  isWarmup?: boolean;
  isHard?: boolean;
  type?: WorkoutSetType;
  intensityTechnique?: 'straight' | 'drop_set' | 'myo_reps';
};

export type CardioRecordSource = 'manual' | 'imported';
export type CardioActivityType = 'running' | 'walking' | 'cycling' | 'elliptical' | 'other';

export type CardioRecord = {
  id: string;
  sessionId: string;
  order?: number;
  isDraft?: boolean;
  source?: CardioRecordSource;
  sourceName?: string;
  externalId?: string;
  importedAt?: string;
  activityType?: CardioActivityType;
  environment: 'indoor' | 'outdoor';
  machineType?: 'treadmill' | 'indoor_bike' | 'stair_climber' | 'elliptical';
  location?: string;
  startedAt: string;
  endedAt: string;
  durationSeconds?: number;
  distanceKm?: number;
  averageSpeedKmh?: number;
  inclinePercent?: number;
  speedKmh?: number;
  inclinePct?: number;
  memo?: string;
};
