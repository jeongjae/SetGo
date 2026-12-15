import { useRef } from 'react';
import { CoachChoice } from '../components/CoachChoice';
import { loadReview } from '../db/coachReview';
import { describeOption, type Review } from '../domain/coachReview';
import { useTodayKey } from '../utils/useTodayKey';
import { coachActivity } from '../db/coachActivity';
import { readCoach, saveCoach } from '../domain/coachCache';
import { loadForecast } from '../db/adaptivePlan';
import { explanations, phase, shiftDate, type Suggestion } from '../domain/adaptivePlan';
import { SessionPreview, type Preview } from '../components/SessionPreview';
import { previewSession } from '../db/workouts';
import { AiCoachCard } from '../components/AiCoachCard';
import { AlertTriangle, Dumbbell, Footprints, Play, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { IOSSegmentedControl } from '../components/IosPrimitives';
import { db } from '../db/db';
import {
  getActiveRoutineDays,
  getRoutineDayDisplayName,
  getRoutineScheduleForDate,
} from '../db/routines';
import { seedDefaultExercises } from '../db/seed';
import {
  deleteWorkoutSession,
  getRecentWorkoutSummaries,
  getTodayWorkout,
  getWorkoutSummariesForDate,
  type WorkoutSummary,
} from '../db/workouts';
import {
  buildDailyWorkoutRecommendation,
  type DailyWorkoutRecommendation,
  type DailyWorkoutRecommendationReason,
} from '../domain/dailyRecommendation';
import {
  loadAiCoachEndpoint,
  requestAiCoach,
  type AiCoachResponse,
} from '../domain/aiCoach';
import { getExerciseName } from '../domain/exercises';
import {
  exerciseRecoveryMuscleGroups,
  loadRecoverySnapshot,
  recoveryGroupLabel,
  recoveryWarningGroups,
} from '../domain/recoveryInputs';
import type { RecoveryMuscleGroup, RecoverySnapshot } from '../domain/recovery';
import { buildStats, type DeloadRecommendation } from '../domain/stats';
import { getStoredLocale, t, tf, type AppLocale } from '../i18n/i18n';
import type { CardioRecord, Routine, RoutineDay, WorkoutRecommendationSnapshot, WorkoutSession, WorkoutSessionKind } from '../types';
import { formatDateKey } from '../utils/date';

type TodayPageProps = {
  onCalendar?: () => void;
  refreshKey: number;
  onStartWorkout: (routineDayId?: string, sessionId?: string, createNew?: boolean, kind?: WorkoutSessionKind, recommendationSnapshot?: WorkoutRecommendationSnapshot) => void;
};

function getRoutinePlanPrefix(routine: Routine | undefined, locale: 'ko' | 'en'): string | undefined {
  if (!routine) return undefined;
  const splitNumber = routine.name.match(/(\d+)[-\s]?Day/i)?.[1] ?? routine.name.match(/(\d+)분할/)?.[1];
  if (splitNumber) return locale === 'ko' ? `${splitNumber}분할 루틴` : `${splitNumber}-Day Routine`;
  return routine.name;
}

function plannedGroupScopeLabel(groups: RecoveryMuscleGroup[], locale: AppLocale): string {
  const strengthGroups = groups.filter((group) => group !== 'cardio');
  const hasLower = strengthGroups.includes('legs');
  const hasUpper = strengthGroups.some((group) => group !== 'legs' && group !== 'core');
  const hasCoreOnly = strengthGroups.length > 0 && strengthGroups.every((group) => group === 'core');

  if (hasUpper && hasLower) return locale === 'ko' ? '\uC804\uC2E0' : 'full-body';
  if (hasLower) return locale === 'ko' ? '\uD558\uCCB4' : 'lower-body';
  if (hasUpper) return locale === 'ko' ? '\uC0C1\uCCB4' : 'upper-body';
  if (hasCoreOnly) return locale === 'ko' ? '\uCF54\uC5B4' : 'core';
  if (groups.includes('cardio')) return locale === 'ko' ? '\uC720\uC0B0\uC18C' : 'cardio';
  return locale === 'ko' ? '\uC804\uC2E0' : 'full-body';
}

export function scopeDeloadRecommendationToPlannedGroups(
  recommendation: DeloadRecommendation | undefined,
  plannedGroups: RecoveryMuscleGroup[],
  recovery: RecoverySnapshot,
  locale: AppLocale,
): DeloadRecommendation | undefined {
  if (!recommendation) return undefined;
  if (plannedGroups.length === 0) return recommendation;

  const recoveryByGroup = new Map(recovery.groups.map((group) => [group.group, group]));
  const plannedRecovery = plannedGroups
    .map((group) => recoveryByGroup.get(group))
    .filter((group): group is RecoverySnapshot['groups'][number] => Boolean(group));
  const fatiguedPlannedGroups = plannedRecovery
    .filter((group) => group.recoveryPercent < 60)
    .sort((a, b) => a.recoveryPercent - b.recoveryPercent);
  const globalFatigue = recommendation.severity === 'high' && recovery.averageRecoveryPercent < 50;

  if (fatiguedPlannedGroups.length === 0 && !globalFatigue) return undefined;
  if (fatiguedPlannedGroups.length === 0) {
    const globalReason = locale === 'ko'
      ? `\uC804\uC2E0 \uD53C\uB85C\uAC00 \uB192\uC2B5\uB2C8\uB2E4. \uD3C9\uADE0 \uD68C\uBCF5\uB3C4\uAC00 ${recovery.averageRecoveryPercent}%\uC785\uB2C8\uB2E4.`
      : `Full-body fatigue is high. Average recovery is ${recovery.averageRecoveryPercent}%.`;
    return {
      ...recommendation,
      reasons: [globalReason, ...recommendation.reasons],
    };
  }

  const scopeLabel = plannedGroupScopeLabel(plannedGroups, locale);
  const labels = fatiguedPlannedGroups
    .slice(0, 2)
    .map((group) => recoveryGroupLabel(group.group, locale))
    .join(', ');
  const plannedReason = locale === 'ko'
    ? `\uC624\uB298 \uC608\uC815 \uC6B4\uB3D9\uC740 ${scopeLabel}\uC774\uBA70, ${labels} \uD68C\uBCF5\uB3C4\uAC00 ${fatiguedPlannedGroups[0].recoveryPercent}%\uC785\uB2C8\uB2E4.`
    : `Today's planned workout is ${scopeLabel}; ${labels} recovery is ${fatiguedPlannedGroups[0].recoveryPercent}%.`;

  return {
    ...recommendation,
    recoveryPercent: fatiguedPlannedGroups[0].recoveryPercent,
    reasons: [plannedReason, ...recommendation.reasons],
  };
}

function dailyRecommendationReasonLabel(reason: DailyWorkoutRecommendationReason, locale: AppLocale): string {
  if (reason === 'manualOverride') return t(locale, 'todayRecommendationManualOverride');
  if (reason === 'cycleRoutine') return t(locale, 'todayRecommendationCycleRoutine');
  if (reason === 'weeklyRoutine') return t(locale, 'todayRecommendationWeeklyRoutine');
  if (reason === 'makeUpSkippedWorkout') return t(locale, 'todayRecommendationMakeUp');
  if (reason === 'plannedRunning') return t(locale, 'todayRecommendationRunning');
  if (reason === 'restDay') return t(locale, 'todayRecommendationRestDay');
  if (reason === 'nextRoutineAfterLatestWorkout') return t(locale, 'todayRecommendationNextRoutine');
  return t(locale, 'todayRecommendationNoRoutine');
}

function toWorkoutRecommendationSnapshot(
  recommendation: DailyWorkoutRecommendation | undefined,
): WorkoutRecommendationSnapshot | undefined {
  if (!recommendation) return undefined;

  return {
    kind: recommendation.kind,
    sessionKind: recommendation.sessionKind,
    routineDayId: recommendation.routineDay?.id,
    label: recommendation.label,
    source: recommendation.source,
    reason: recommendation.reason,
    confidence: recommendation.confidence,
    createdAt: new Date().toISOString(),
  };
}

export function todayWorkoutSummaryLabel(
  summary: Pick<WorkoutSummary, 'routineDay' | 'routineName'> & {
    session: Pick<WorkoutSession, 'entryKind'>;
  },
  locale: 'ko' | 'en',
): string {
  if (summary.session.entryKind === 'running') return locale === 'ko' ? '러닝' : 'Running';
  if (summary.session.entryKind === 'free') return t(locale, 'freeWorkout');
  return getRoutineDayDisplayName(summary.routineDay, locale) ?? summary.routineName ?? t(locale, 'freeWorkout');
}

export function summarizeRunningRecordsForTodayCard(
  records: Array<Pick<CardioRecord, 'distanceKm' | 'startedAt' | 'endedAt' | 'isDraft'>>,
  locale: 'ko' | 'en',
): string | undefined {
  const loggedRecords = records.filter((record) => record.isDraft !== true);
  if (loggedRecords.length === 0) return undefined;

  const distanceKm = loggedRecords.reduce((sum, record) => sum + (record.distanceKm ?? 0), 0);
  const minutes = loggedRecords.reduce((sum, record) => {
    const startedAt = new Date(record.startedAt).getTime();
    const endedAt = new Date(record.endedAt).getTime();
    if (Number.isNaN(startedAt) || Number.isNaN(endedAt)) return sum;
    return sum + Math.max(1, Math.round((endedAt - startedAt) / 60000));
  }, 0);

  const minuteLabel = locale === 'ko' ? '분' : 'min';
  return `${distanceKm.toFixed(1)} km / ${minutes} ${minuteLabel}`;
}

export function TodayPage({ refreshKey, onStartWorkout, onCalendar }: TodayPageProps) {
  const [activeRoutine, setActiveRoutine] = useState<Routine | undefined>();
  const [routineDays, setRoutineDays] = useState<RoutineDay[]>([]);
  const [inProgressSession, setInProgressSession] = useState<WorkoutSession | undefined>();
  const [selectedRoutineDayId, setSelectedRoutineDayId] = useState<string | undefined>();
  const [todayRoutineDay, setTodayRoutineDay] = useState<RoutineDay | undefined>();
  const [nextRoutineDay, setNextRoutineDay] = useState<RoutineDay | undefined>();
  const [plannedExerciseNames, setPlannedExerciseNames] = useState<string[]>([]);
  const [recoveryWarning, setRecoveryWarning] = useState<string | undefined>();
  const [recentRoutineWorkouts, setRecentRoutineWorkouts] = useState<WorkoutSummary[]>([]);
  const [dailyRecommendation, setDailyRecommendation] = useState<DailyWorkoutRecommendation | undefined>();
  const [isTodayRestDay, setIsTodayRestDay] = useState(false);
  const [isTodayRunningPlan, setIsTodayRunningPlan] = useState(false);
  const [todayInProgressWorkouts, setTodayInProgressWorkouts] = useState<WorkoutSummary[]>([]);
  const [selectedWorkoutKind, setSelectedWorkoutKind] = useState<WorkoutSessionKind>('planned');
  const [reloadKey, setReloadKey] = useState(0);
  const [locale] = useState(() => getStoredLocale());
  const [showDeloadToast, setShowDeloadToast] = useState(false);
  const [deloadRecommendation, setDeloadRecommendation] = useState<DeloadRecommendation | undefined>();
  const [weeklyCardioMinutes, setWeeklyCardioMinutes] = useState(0);
  const [aiCoachStatus, setAiCoachStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [aiCoachResult, setAiCoachResult] = useState<AiCoachResponse | undefined>();
  const [aiCoachError, setAiCoachError] = useState<string | undefined>();

  const todayKey = useTodayKey();
  const [forecast, setForecast] = useState<Suggestion[]>([]);
  const [preview, setPreview] = useState<Preview>([]);
  const [applyPreview, setApplyPreview] = useState(false);
  const [review, setReview] = useState<Review>();
  const [acceptedKey, setAcceptedKey] = useState<string>();
  const [reviewStale, setReviewStale] = useState(false);
  const [starting, setStarting] = useState(false);
  const generation = useRef(0);
  const canReview = selectedWorkoutKind === 'planned' && !todayInProgressWorkouts.length &&
    !inProgressSession && !!selectedRoutineDayId && selectedRoutineDayId === todayRoutineDay?.id &&
    dailyRecommendation?.kind === 'routine' && !applyPreview;
  useEffect(() => {
    const current = ++generation.current;
    setAcceptedKey(undefined);
    setReview(undefined);
    setAiCoachStatus(state => state === 'loading' ? 'idle' : state);
    setReviewStale(Boolean(aiCoachResult?.review && !canReview));
    if (aiCoachResult?.review && canReview && selectedRoutineDayId) {
      void loadReview(todayKey, selectedRoutineDayId, false, locale).then(fresh => {
        if (current !== generation.current) return;
        if (fresh && fresh.key === aiCoachResult.review?.key) setReview(fresh);
        else setReviewStale(true);
      }).catch(() => { if (current === generation.current) setReviewStale(true); });
    }
    return () => { generation.current++; };
  }, [aiCoachResult, canReview, selectedRoutineDayId, todayKey, locale, refreshKey, reloadKey, selectedWorkoutKind, applyPreview]);
  const choice = canReview && review?.baseline.day.id === selectedRoutineDayId
    ? review?.choices.find(o => o.id !== 'original' && o.id === aiCoachResult?.review?.candidateId) : undefined;
  const accepted = acceptedKey && acceptedKey === review?.key ? choice : undefined;
  const visibleNames = accepted ? accepted.items.map(i => i.name) : plannedExerciseNames;
  const visibleDay = accepted?.day ?? routineDays.find(d => d.id === selectedRoutineDayId);

  useEffect(() => {
    let cancelled = false;
    setAiCoachResult(undefined);
    setAiCoachError(undefined);
    setAiCoachStatus('idle');
    void coachActivity(todayKey).then(stamp => {
      if (cancelled) return;
      setAiCoachResult(readCoach(stamp));
    });
    return () => { cancelled = true; };
  }, [todayKey, refreshKey, reloadKey]);

  const CARDIO_WEEKLY_TARGET_MINUTES = 60;
  const cardioProgressPercent = Math.min(100, Math.round((weeklyCardioMinutes / CARDIO_WEEKLY_TARGET_MINUTES) * 100));

  const todayLabel = useMemo(() => new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : 'en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date()), [locale, todayKey]);

  useEffect(() => {
    if (showDeloadToast) {
      const timer = setTimeout(() => setShowDeloadToast(false), 3000);
      return () => clearTimeout(timer);
    }
  }, [showDeloadToast]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        await seedDefaultExercises();
        const [routine, days, baseSchedule, suggestions, todayWorkout, recentWorkouts, todayWorkouts] = await Promise.all([
          db.routines.filter((routineRecord) => routineRecord.isActive).first(),
          getActiveRoutineDays(),
          getRoutineScheduleForDate(),
          loadForecast(todayKey),
          getTodayWorkout(),
          getRecentWorkoutSummaries(10),
          getWorkoutSummariesForDate(formatDateKey(new Date())),
        ]);

        if (cancelled) return;
        setForecast(suggestions);
        const currentPlan = suggestions[0];
        const todaySchedule = currentPlan ? {
          ...baseSchedule, kind: currentPlan.kind, isRestDay: currentPlan.kind === 'rest', routineDay: currentPlan.routineDay,
        } : baseSchedule;
        const nextDay = suggestions.slice(1).find(slot => slot.kind === 'routine')?.routineDay;
        setActiveRoutine(routine);
        setRoutineDays(days);
        setInProgressSession(todayWorkout?.session);
        setTodayRoutineDay(todaySchedule.routineDay);
        setNextRoutineDay(nextDay);
        const recommendation = buildDailyWorkoutRecommendation({
          schedule: todaySchedule,
          hasActiveRoutine: Boolean(routine),
          freeWorkoutLabel: t(locale, 'freeWorkout'),
          runningLabel: locale === 'ko' ? '러닝' : 'Running',
          restDayLabel: t(locale, 'restDay'),
          noRoutineDayLabel: t(locale, 'noRoutineDayPlanned'),
          getRoutineDayLabel: (routineDay) => getRoutineDayDisplayName(routineDay, locale),
        });
        if (currentPlan?.fixed) {
          recommendation.reason = 'manualOverride';
          recommendation.source = 'override';
        } else if (currentPlan && currentPlan.why !== 'schedule') {
          recommendation.reason = 'adaptivePlan';
          recommendation.source = 'adaptive';
        }
        setDailyRecommendation(recommendation);

        const seenRoutineDayIds = new Set<string>();
        const recentCompletedRoutineWorkouts = recentWorkouts
          .filter((summary) => (
            summary.session.status === 'completed'
            && summary.session.entryKind !== 'running'
            && summary.session.entryKind !== 'free'
            && Boolean(summary.session.routineDayId)
          ))
          .filter((summary) => {
            const routineDayId = summary.session.routineDayId;
            if (!routineDayId || seenRoutineDayIds.has(routineDayId)) return false;
            seenRoutineDayIds.add(routineDayId);
            return true;
          })
          .slice(0, 3);

        setRecentRoutineWorkouts(recentCompletedRoutineWorkouts);
        setIsTodayRestDay(todaySchedule.isRestDay);
        setIsTodayRunningPlan(todaySchedule.kind === 'running');
        setTodayInProgressWorkouts(todayWorkouts.filter((summary) => summary.session.status === 'in_progress'));
        setSelectedWorkoutKind(todayWorkout?.session.entryKind ?? recommendation.sessionKind);
        setSelectedRoutineDayId(todayWorkout?.session.routineDayId ?? recommendation.routineDay?.id);

        // 1. Calculate weekly completed cardio minutes (last 7 days)
        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
        const oneWeekAgoStr = formatDateKey(oneWeekAgo);

        const recentSessions = await db.workoutSessions
          .where('date')
          .aboveOrEqual(oneWeekAgoStr)
          .toArray();
        const sessionIds = new Set(recentSessions.map(s => s.id));
        const allCardio = await db.cardioRecords.toArray();
        const weeklyCardio = allCardio
          .filter(r => sessionIds.has(r.sessionId) && r.isDraft !== true)
          .reduce((sum, r) => {
            const started = new Date(r.startedAt).getTime();
            const ended = new Date(r.endedAt).getTime();
            if (isNaN(started) || isNaN(ended)) return sum;
            return sum + Math.max(1, Math.round((ended - started) / 60000));
          }, 0);
        setWeeklyCardioMinutes(weeklyCardio);

        // 2. Trigger Deload Week toast notice if scheduled routine is deload
        if (todaySchedule.routineDay?.intensityPhase === 'deload') {
          setShowDeloadToast(true);
        } else {
          setShowDeloadToast(false);
        }

        const [sessions, workoutExercises, workoutSets, exercises, cardioRecords] = await Promise.all([
          db.workoutSessions.toArray(),
          db.workoutExercises.toArray(),
          db.workoutSets.toArray(),
          db.exercises.toArray(),
          db.cardioRecords.toArray(),
        ]);
        const stats = buildStats(sessions, workoutExercises, workoutSets, exercises, locale, cardioRecords, 7);
        const dismissedKey = `setgo.deloadRecommendation.dismissed.${formatDateKey(new Date())}`;
        const isDismissed = typeof localStorage !== 'undefined' && localStorage.getItem(dismissedKey) === 'true';
        const plannedRoutineDayId = todayWorkout?.session.routineDayId
          ?? (todaySchedule.kind === 'routine' && !todaySchedule.isRestDay ? todaySchedule.routineDay?.id : undefined)
          ?? recommendation.routineDay?.id;
        const plannedRoutinePlans = plannedRoutineDayId
          ? await db.routineExercisePlans.where('routineDayId').equals(plannedRoutineDayId).toArray()
          : [];
        const exerciseById = new Map(exercises.map((exercise) => [exercise.id, exercise]));
        const plannedGroups = Array.from(new Set(
          plannedRoutinePlans.flatMap((plan) => {
            const exercise = exerciseById.get(plan.exerciseId);
            return exercise ? exerciseRecoveryMuscleGroups(exercise) : [];
          }),
        ));
        const scopedDeloadRecommendation = scopeDeloadRecommendationToPlannedGroups(
          stats.deloadRecommendation,
          plannedGroups,
          stats.recovery,
          locale,
        );
        setDeloadRecommendation(isDismissed ? undefined : scopedDeloadRecommendation);
      } catch (error) {
        console.error('Failed to load local SetGo data', error);
      }
    }

    void load();
    return () => { cancelled = true; };
  }, [refreshKey, reloadKey, todayKey]);

  useEffect(() => {
    let cancelled = false;
    setPreview([]);
    setApplyPreview(false);
    async function loadPlannedExercises() {
      if (selectedWorkoutKind !== 'planned' || !selectedRoutineDayId) {
        setPlannedExerciseNames([]);
        setRecoveryWarning(undefined);
        return;
      }

      const plans = await db.routineExercisePlans.where('routineDayId').equals(selectedRoutineDayId).sortBy('order');
      const exercises = (await Promise.all(plans.map((plan) => db.exercises.get(plan.exerciseId))))
        .filter((exercise): exercise is NonNullable<typeof exercise> => exercise !== undefined);
      if (cancelled) return;
      setPlannedExerciseNames(exercises.map((exercise) => getExerciseName(exercise, locale)));

      // Warn when the planned day targets muscle groups that are still fatigued.
      const plannedGroups = Array.from(new Set(exercises.flatMap((exercise) => exerciseRecoveryMuscleGroups(exercise))));
      if (plannedGroups.length === 0) {
        setRecoveryWarning(undefined);
        return;
      }
      const snapshot = await loadRecoverySnapshot();
      if (cancelled) return;
      const day = routineDays.find(d => d.id === selectedRoutineDayId);
      if (day && !inProgressSession && day.intensityPhase !== 'deload' && day.intensityPhase !== 'cardio') {
        void previewSession(day, plans, snapshot).then(rows => {
          if (!cancelled) setPreview(rows);
        }).catch(() => { if (!cancelled) setPreview([]); });
      }
      const fatigued = recoveryWarningGroups(snapshot, plannedGroups);
      if (fatigued.length === 0) {
        setRecoveryWarning(undefined);
        return;
      }
      const groupLabels = fatigued.slice(0, 2).map((stat) => recoveryGroupLabel(stat.group, locale)).join(', ');
      setRecoveryWarning(tf(locale, 'todayRecoveryWarning', { groups: groupLabels, percent: fatigued[0].recoveryPercent }));
    }

    void loadPlannedExercises();
    return () => { cancelled = true; };
  }, [routineDays, inProgressSession, todayKey, locale, selectedRoutineDayId, selectedWorkoutKind, refreshKey, reloadKey]);

  const selectedRoutineDay = routineDays.find((routineDay) => routineDay.id === selectedRoutineDayId);
  const selectedKindLabel = selectedWorkoutKind === 'running'
    ? locale === 'ko' ? '러닝' : 'Running'
    : selectedWorkoutKind === 'free'
      ? t(locale, 'freeWorkout')
      : undefined;
  const activeRoutineName = activeRoutine?.name;
  const routinePlanPrefix = getRoutinePlanPrefix(activeRoutine, locale);
  const selectedRoutineDayLabel = selectedKindLabel
    ?? getRoutineDayDisplayName(visibleDay ?? todayRoutineDay, locale)
    ?? t(locale, 'freeWorkout');
  const planLabel = inProgressSession
    ? `${routinePlanPrefix ?? t(locale, 'routine')}: ${selectedRoutineDayLabel}`
    : isTodayRunningPlan
      ? locale === 'ko' ? '러닝' : 'Running'
      : isTodayRestDay
        ? t(locale, 'restDay')
        : getRoutineDayDisplayName(todayRoutineDay, locale) ?? t(locale, 'noRoutineDayPlanned');
  const displayedPlanLabel = accepted?.day.name ?? (activeRoutine ? planLabel : dailyRecommendation?.label ?? t(locale, 'freeWorkout'));
  const matchingInProgressWorkout = todayInProgressWorkouts.find((summary) => {
    if (selectedWorkoutKind === 'running') return summary.session.entryKind === 'running';
    if (selectedWorkoutKind === 'free') return summary.session.entryKind === 'free';
    return summary.session.routineDayId === selectedRoutineDayId;
  });
  const selectedWorkoutLabel = selectedWorkoutKind === 'running'
    ? locale === 'ko' ? '러닝' : 'Running'
    : selectedWorkoutKind === 'free'
      ? t(locale, 'freeWorkout')
      : selectedRoutineDayLabel;
  const workoutRecordLabel = matchingInProgressWorkout
    ? locale === 'ko' ? '계속 기록하기' : 'Continue Logging'
    : locale === 'ko' ? `${selectedWorkoutLabel} 시작` : `Start ${selectedWorkoutLabel}`;
  const shouldShowDeloadRecommendation = Boolean(
    deloadRecommendation
    && !accepted && preview.length && !inProgressSession
    && selectedWorkoutKind === 'planned'
    && selectedRoutineDay
    && selectedRoutineDay.intensityPhase !== 'deload',
  );

  function handleApplyDeloadRecommendation() {
    if (!deloadRecommendation) return;
    const fraction = 1 - deloadRecommendation.suggestedSetReductionPct / 100;
    setPreview(rows => rows.map(row => ({
      ...row, adjusted: true, omit: false,
      accepted: { ...row.accepted, sets: Math.max(1, Math.round(row.base.sets * fraction)),
        rir: Math.max(4, row.accepted.rir ?? 0), reason: 'Session adjustment: deload' },
    })));
    setApplyPreview(true);
    setDeloadRecommendation(undefined);
  }

  function handleDismissDeloadRecommendation() {
    const dismissedKey = `setgo.deloadRecommendation.dismissed.${formatDateKey(new Date())}`;
    if (typeof localStorage !== 'undefined') localStorage.setItem(dismissedKey, 'true');
    setDeloadRecommendation(undefined);
  }

  async function handleRequestAiCoach() {
    const endpoint = loadAiCoachEndpoint().trim();
    if (!endpoint) {
      setAiCoachStatus('error');
      setAiCoachError(locale === 'ko'
        ? '더보기에서 AI 코치 Worker endpoint를 먼저 저장하세요.'
        : 'Save the AI Coach Worker endpoint in More first.');
      return;
    }

    const current = ++generation.current;
    setAiCoachStatus('loading');
    setAiCoachError(undefined);
    try {
      const stamp = await coachActivity(todayKey);
      const [sessions, workoutExercises, workoutSets, exercises, cardioRecords] = await Promise.all([
        db.workoutSessions.toArray(),
        db.workoutExercises.toArray(),
        db.workoutSets.toArray(),
        db.exercises.toArray(),
        db.cardioRecords.toArray(),
      ]);
      const stats = buildStats(sessions, workoutExercises, workoutSets, exercises, locale, cardioRecords, 7);
      const options = canReview && selectedRoutineDayId
        ? await loadReview(todayKey, selectedRoutineDayId, false, locale).catch(() => undefined) : undefined;
      if (current !== generation.current) return;
      const result = await requestAiCoach(endpoint, {
        ...(options ? {
          reviewVersion: 2 as const, requestId: crypto.randomUUID(),
          baseline: describeOption(options.baseline), alreadyAdjusted:applyPreview,
          candidates:[...options.choices.map(describeOption),{candidateId:'rest',kind:'rest'}],
        } : {}),
        locale,
        today: formatDateKey(new Date()),
        activeRoutineName,
        recommendation: dailyRecommendation ? {
          label: dailyRecommendation.label,
          reason: forecast[0]?.why ?? dailyRecommendation.reason,
          explanation: forecast[0] ? explanations[forecast[0].why][locale === 'ko' ? 0 : 1] : undefined,
          kind: dailyRecommendation.kind,
          source: dailyRecommendation.source,
          confidence: dailyRecommendation.confidence,
        } : undefined,
        selectedRoutineDay: selectedWorkoutKind === 'planned' && selectedRoutineDay ? {
          name: getRoutineDayDisplayName(selectedRoutineDay, locale) ?? selectedRoutineDay.name,
          intensityPhase: phase(selectedRoutineDay),
        } : undefined,
        plannedExercises: selectedWorkoutKind === 'planned'
          ? plannedExerciseNames.filter(name => !applyPreview || !preview.some(p => p.omit && getExerciseName(p.exercise, locale) === name)) : [],
        recentTraining: sessions.filter(s => !s.isDemo && s.status === 'completed' && s.date <= todayKey)
          .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8)
          .map(s => ({ date: s.date, day: routineDays.find(d => d.id === s.routineDayId)?.name ?? s.entryKind })),
        fixedRestDates: forecast.filter(d => d.fixed && d.kind === 'rest').map(d => d.date),
        targets: preview.filter(p => selectedWorkoutKind === 'planned' && !(applyPreview && p.omit)).map(p => {
          const target = applyPreview ? p.accepted : p.base;
          return { name: getExerciseName(p.exercise, locale), weightKg: target.weightKg, reps: target.reps,
            sets: target.sets, rir: target.rir, recovery: p.recovery };
        }),
        recoveryWarning,
        stats: {
          workoutDays: new Set(sessions.filter(s => !s.isDemo && s.status === 'completed'
            && s.date >= shiftDate(todayKey, -6) && s.date <= todayKey).map(s => s.date)).size,
          totalVolumeKg: stats.totalVolumeKg,
          totalSets: stats.totalSets,
          hardSets: stats.hardSets,
          hardSetRatio: stats.hardSetRatio,
          recovery: {
            averageRecoveryPercent: stats.recovery.averageRecoveryPercent,
            readinessStatus: stats.recovery.readinessStatus,
          },
          warnings: stats.warnings,
          analysisComment: stats.analysisComment,
          nextWeekSuggestions: stats.nextWeekSuggestions,
        },
        deloadRecommendation: deloadRecommendation ? {
          severity: deloadRecommendation.severity,
          suggestedSetReductionPct: deloadRecommendation.suggestedSetReductionPct,
          reasons: deloadRecommendation.reasons,
        } : undefined,
      });
      if (current !== generation.current) return;
      if (todayKey !== formatDateKey(new Date()) || stamp !== await coachActivity(todayKey)) {
        setAiCoachStatus('idle');
        return;
      }
      if (current !== generation.current) return;
      if (result.review && options) result.review.key = options.key;
      saveCoach(stamp, result);
      setAiCoachResult(result);
      setAiCoachStatus('success');
    } catch (error) {
      if (current !== generation.current) return;
      setAiCoachError(locale === 'ko'
        ? '코칭을 불러오지 못했습니다. 연결 설정을 확인하고 다시 시도해 주세요.'
        : 'Could not load coaching. Check your connection settings and try again.');
      setAiCoachStatus('error');
    }
  }

  async function handleStartSelectedWorkout() {
    if (starting) return;
    if (accepted && review && selectedRoutineDayId && dailyRecommendation) {
      const current = generation.current;
      setStarting(true);
      try {
        const fresh = await loadReview(todayKey, selectedRoutineDayId, false, locale);
        if (current !== generation.current) return;
        if (todayKey !== formatDateKey(new Date()) || fresh?.key !== review.key) throw new Error('Stale review');
        onStartWorkout(accepted.day.id, undefined, false, 'planned', {
          ...toWorkoutRecommendationSnapshot(dailyRecommendation)!,
          routineDayId:accepted.day.id, label:accepted.day.name,
          exerciseTargets:accepted.items.map(i=>i.target),
        });
      } catch {
        setAcceptedKey(undefined);
        setReview(undefined);
        setAiCoachError(locale === 'ko' ? '계획을 다시 확인한 후 코칭을 요청해 주세요.' : 'Review your plan and request coaching again.');
        setReviewStale(true);
      } finally { setStarting(false); }
      return;
    }
    if (matchingInProgressWorkout) {
      onStartWorkout(matchingInProgressWorkout.session.routineDayId, matchingInProgressWorkout.session.id);
      return;
    }

    if (todayInProgressWorkouts.length > 0) {
      const shouldCreate = window.confirm(
        locale === 'ko'
          ? '오늘 진행 중인 운동 기록이 있습니다. 선택한 루틴으로 추가 운동 기록을 새로 만들까요?'
          : 'There is already an in-progress workout today. Start an additional workout for the selected routine?',
      );
      if (!shouldCreate) return;
    }

    const routineDayId = selectedWorkoutKind === 'planned' ? selectedRoutineDayId : undefined;
    onStartWorkout(
      routineDayId,
      undefined,
      todayInProgressWorkouts.length > 0 || selectedWorkoutKind !== 'planned',
      selectedWorkoutKind,
      applyPreview && preview.length && selectedWorkoutKind === 'planned' && dailyRecommendation
        ? { ...toWorkoutRecommendationSnapshot(dailyRecommendation)!,
            exerciseTargets: preview.filter(p => !p.omit).map(p => p.accepted) }
        : toWorkoutRecommendationSnapshot(dailyRecommendation),
    );
  }

  async function handleDeleteTodayWorkout(sessionId: string) {
    const shouldDelete = window.confirm(
      locale === 'ko'
        ? '이 운동 기록을 삭제할까요? 입력한 세트와 러닝 기록도 함께 삭제됩니다.'
        : 'Delete this workout record? Its sets and running records will also be removed.',
    );
    if (!shouldDelete) return;

    await deleteWorkoutSession(sessionId);
    setReloadKey((current) => current + 1);
  }

  return (
    <section className="viewport-locked ios-screen mx-auto max-w-md gap-2.5 p-3.5 [@media(max-height:820px)]:gap-2 [@media(max-height:820px)]:p-3">
      <header className="shrink-0 px-1 pb-1 pt-1">
        <p className="text-sm font-bold text-accent-dark">{t(locale, 'today')}</p>
        <div className="mt-1 flex items-end justify-between gap-3">
          <h1 className="text-[2rem] font-black leading-none text-[#1C1C1E]">SetGo</h1>
          <p className="pb-0.5 text-sm font-semibold text-[#6E6E73]">{todayLabel}</p>
        </div>
      </header>

      <div className="inner-scroll space-y-2.5 py-0.5 pr-0.5 [@media(max-height:820px)]:space-y-2">
        {todayInProgressWorkouts.length > 0 ? (
          <section className="ios-card space-y-2 p-3.5 [@media(max-height:820px)]:p-3">
            <p className="text-sm font-black text-[#1C1C1E]">
              {locale === 'ko' ? '오늘 진행 중인 운동' : 'In-progress workouts today'}
            </p>
            {todayInProgressWorkouts.map((summary) => (
              <div key={summary.session.id} className="flex items-center gap-2 rounded-2xl bg-[#F2F2F7] px-3 py-2">
                <button
                  type="button"
                  onClick={() => onStartWorkout(summary.session.routineDayId, summary.session.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-sm font-black text-[#1C1C1E]">
                    {todayWorkoutSummaryLabel(summary, locale)}
                  </span>
                  <span className="mt-0.5 block text-xs font-bold text-[#6E6E73]">
                    {locale === 'ko' ? '이어 기록하기' : 'Continue logging'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteTodayWorkout(summary.session.id)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFECEC] text-danger transition-all active:scale-95"
                  aria-label={locale === 'ko' ? '운동 기록 삭제' : 'Delete workout record'}
                >
                  <Trash2 aria-hidden="true" size={16} />
                </button>
              </div>
            ))}
          </section>
        ) : null}

        <section className="ios-card flex flex-col gap-2.5 p-3.5 [@media(max-height:820px)]:gap-2 [@media(max-height:820px)]:p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-wide text-[#8E8E93]">{t(locale, 'activeRoutine')}</p>
              <h2 className="mt-0.5 truncate text-lg font-black text-[#1C1C1E]">
                {activeRoutineName ?? t(locale, 'noActiveRoutine')}
              </h2>
            </div>
            <button type="button" onClick={onCalendar} className="min-h-11 shrink-0 rounded-xl bg-[#E8F3F3] px-3 text-xs font-bold text-accent-dark">
              {locale === 'ko' ? '14일 계획' : '14-day plan'}
            </button>
          </div>

          <div className="rounded-2xl border border-[#2EC4B6]/20 bg-[#E8F3F3] px-4 py-3.5 text-sg-label shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-black uppercase tracking-wide text-sg-brand-strong">{accepted ? (locale === 'ko' ? '오늘 선택' : 'Selected today') : t(locale, 'todayRecommendation')}</p>
              {visibleDay?.intensityPhase && (accepted || inProgressSession || visibleDay.id === todayRoutineDay?.id) && (
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-black tracking-wide ${
                  visibleDay.intensityPhase === 'hypertrophy'
                    ? 'bg-[#2EC4B6]/15 text-[#159A91]'
                    : visibleDay.intensityPhase === 'maintenance'
                      ? 'bg-[#34C759]/15 text-[#24963E]'
                      : visibleDay.intensityPhase === 'deload'
                        ? 'bg-[#FF9500]/15 text-[#B25E00]'
                        : 'bg-[#007AFF]/15 text-[#0051A8]'
                }`}>
                  {visibleDay.intensityPhase === 'hypertrophy'
                    ? (locale === 'ko' ? '강 / 근성장' : 'Heavy / Gain')
                    : visibleDay.intensityPhase === 'maintenance'
                      ? (locale === 'ko' ? '약 / 근유지' : 'Light / Keep')
                      : visibleDay.intensityPhase === 'deload'
                        ? (locale === 'ko' ? '회복 / 디로드' : 'Deload')
                        : (locale === 'ko' ? '유산소' : 'Cardio')}
                </span>
              )}
            </div>
            <p className="mt-2 flex items-center gap-2 text-[1.7rem] font-black leading-none text-sg-label">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-sg-brand" />
              {displayedPlanLabel}
            </p>
            {dailyRecommendation ? (
              <p className="mt-2 text-sm font-semibold leading-5 text-sg-secondary-label">
                {accepted ? (locale === 'ko' ? 'AI 조정안은 이번 운동에만 적용됩니다.' : 'These changes apply only to this workout.') : forecast[0] && forecast[0].why !== 'schedule'
                  ? explanations[forecast[0].why][locale === 'ko' ? 0 : 1]
                  : dailyRecommendationReasonLabel(dailyRecommendation.reason, locale)}
              </p>
            ) : null}
            {recoveryWarning ? (
              <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-[#FF9500]/10 px-2.5 py-2 text-[13px] font-semibold leading-4 text-[#B25E00]">
                <AlertTriangle aria-hidden="true" size={15} className="mt-px shrink-0 text-[#FF9500]" />
                <span>{recoveryWarning}</span>
              </p>
            ) : null}
            {shouldShowDeloadRecommendation && deloadRecommendation ? (
              <div className="mt-2 rounded-xl border border-[#FF9500]/20 bg-[#FFF7EA] px-3 py-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-[#FF9500]" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-black leading-4 text-[#1C1C1E]">
                      {locale === 'ko' ? '자동 디로드 권장' : 'Auto deload recommended'}
                    </p>
                    <p className="mt-1 text-[12px] font-semibold leading-4 text-[#6E6E73]">
                      {locale === 'ko'
                        ? `최근 부하가 높습니다. 이번 운동은 세트를 약 ${deloadRecommendation.suggestedSetReductionPct}% 줄이는 디로드로 전환하세요.`
                        : `Recent load is high. Switch this workout to a deload and cut sets by about ${deloadRecommendation.suggestedSetReductionPct}%.`}
                    </p>
                    <p className="mt-1 text-[11px] font-bold leading-4 text-[#B25E00]">
                      {deloadRecommendation.reasons[0]}
                    </p>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleApplyDeloadRecommendation()}
                    className="min-h-9 rounded-lg bg-[#FF9500] px-2 text-xs font-black text-white transition-all active:scale-95"
                  >
                    {locale === 'ko' ? '디로드 적용' : 'Apply deload'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDismissDeloadRecommendation}
                    className="min-h-9 rounded-lg bg-white px-2 text-xs font-black text-[#6E6E73] transition-all active:scale-95"
                  >
                    {locale === 'ko' ? '오늘은 유지' : 'Keep today'}
                  </button>
                </div>
              </div>
            ) : null}
            {visibleNames.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {visibleNames.slice(0, 4).map((exerciseName) => (
                  <span key={exerciseName} className="rounded-full bg-white/70 px-2.5 py-1 text-[11px] font-bold text-sg-secondary-label">
                    {exerciseName}
                  </span>
                ))}
                {visibleNames.length > 4 ? (
                  <span className="rounded-full bg-white/70 px-2.5 py-1 text-[11px] font-bold text-sg-secondary-label">
                    +{visibleNames.length - 4}
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* Cardio Filler Progress Bar */}
            {cardioProgressPercent < 70 && (
              <div className="hidden">
                <div className="flex items-center justify-between text-[11px] font-bold text-[#6E6E73]">
                  <span>{locale === 'ko' ? '주간 유산소 달성률' : 'Weekly Cardio Progress'}</span>
                  <span>{cardioProgressPercent}%</span>
                </div>
                <div className="mt-1.5 h-2 w-full rounded-full bg-[#E5E5EA] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#2EC4B6] to-[#34C759] transition-all duration-500"
                    style={{ width: `${cardioProgressPercent}%` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] font-semibold leading-normal text-[#159A91]">
                  {locale === 'ko'
                    ? `이번 주 유산소가 ${CARDIO_WEEKLY_TARGET_MINUTES - weeklyCardioMinutes}분 부족합니다. 운동 후 가벼운 유산소를 추가해 보세요.`
                    : `You need ${CARDIO_WEEKLY_TARGET_MINUTES - weeklyCardioMinutes} more mins of running this week. Add a light run after workout!`}
                </p>
              </div>
            )}
          </div>

          <AiCoachCard
            locale={locale}
            result={aiCoachResult}
            loading={aiCoachStatus === 'loading'}
            error={aiCoachError}
            onRequest={handleRequestAiCoach}
            hideRequest={!!accepted}
          />
          {reviewStale && aiCoachResult?.review && <p className="text-xs text-sg-secondary-label">
            {locale === 'ko' ? '이전 계획 기준입니다. 현재 계획으로 다시 생성해 주세요.' : 'Previous plan. Regenerate to review the current plan.'}
          </p>}
          {review && choice && aiCoachStatus !== 'loading' && (
            <CoachChoice original={review.baseline} choice={choice} selected={!!accepted} locale={locale}
              toggle={() => { if (!starting) setAcceptedKey(accepted ? undefined : review.key); }} />
          )}

          {cardioProgressPercent < 70 ? (
            <div className="rounded-xl border border-sg-separator bg-sg-fill px-3 py-2.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-sg-secondary-label">
                <span>{locale === 'ko' ? '주간 유산소 달성도' : 'Weekly Cardio Progress'}</span>
                <span>{cardioProgressPercent}%</span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-sg-separator">
                <div
                  className="h-full rounded-full bg-sg-cardio transition-all duration-500"
                  style={{ width: `${cardioProgressPercent}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] font-semibold leading-normal text-sg-secondary-label">
                {locale === 'ko'
                  ? `이번 주 러닝이 ${CARDIO_WEEKLY_TARGET_MINUTES - weeklyCardioMinutes}분 부족합니다. 운동 후 가벼운 러닝을 추가해 보세요.`
                  : `You need ${CARDIO_WEEKLY_TARGET_MINUTES - weeklyCardioMinutes} more mins of running this week. Add a light run after workout.`}
              </p>
            </div>
          ) : null}

          {!activeRoutine ? (
            <p className="text-sm font-semibold leading-5 text-[#6E6E73]">
              {locale === 'ko' ? '루틴은 나중에 만들고, 지금은 바로 기록을 시작할 수 있습니다.' : 'You can start logging now and build a routine later.'}
            </p>
          ) : null}

          {isTodayRestDay && !inProgressSession && nextRoutineDay ? (
            <button
              type="button"
              onClick={() => {
                setSelectedWorkoutKind('planned');
                setSelectedRoutineDayId(nextRoutineDay.id);
              }}
              className={`min-h-11 w-full rounded-xl border px-3 text-left text-sm font-bold transition-all active:scale-95 ${
                selectedRoutineDayId === nextRoutineDay.id
                  ? 'border-transparent bg-sg-brand text-white shadow-brand'
                  : 'border-sg-border bg-sg-surface text-sg-label hover:bg-sg-fill'
              }`}
            >
              {locale === 'ko' ? '추천 다음 루틴' : 'Recommended Next'}: {getRoutineDayDisplayName(nextRoutineDay, locale)}
            </button>
          ) : null}

          {routineDays.length > 0 && selectedWorkoutKind === 'planned' && (
            <select className="min-h-11 w-full rounded-xl border border-sg-separator bg-sg-surface px-3 text-sm"
              aria-label={locale === 'ko' ? '오늘 운동 선택' : 'Choose today’s workout'}
              value={visibleDay?.id ?? ''} onChange={e => {
                setAcceptedKey(undefined);
                setApplyPreview(false);
                setPreview([]);
                setSelectedRoutineDayId(e.target.value || undefined);
              }}>
              <option value="" disabled>{locale === 'ko' ? '직접 운동 선택' : 'Select a workout'}</option>
              {routineDays.map(d => <option key={d.id} value={d.id}>{getRoutineDayDisplayName(d, locale)}</option>)}
            </select>
          )}
          <IOSSegmentedControl
            value={selectedWorkoutKind}
            onChange={setSelectedWorkoutKind}
            columns={3}
            options={[
              { value: 'planned', label: locale === 'ko' ? '루틴' : 'Routine', icon: Dumbbell },
              { value: 'running', label: locale === 'ko' ? '러닝' : 'Running', icon: Footprints },
              { value: 'free', label: locale === 'ko' ? '자유' : 'Free', icon: Plus },
            ]}
          />

          {selectedWorkoutKind === 'planned' && selectedRoutineDay ? (
            <div className="rounded-xl border border-[#2EC4B6]/20 bg-[#E8F3F3] px-3 py-2">
              <p className="text-[11px] font-black uppercase tracking-wide text-[#159A91]">
                {locale === 'ko' ? '선택한 루틴' : 'Selected routine'}
              </p>
              <p className="mt-0.5 truncate text-sm font-black text-[#1C1C1E]">{selectedRoutineDayLabel}</p>

            </div>
          ) : null}

          {selectedWorkoutKind === 'planned' && !inProgressSession && (
            <SessionPreview rows={accepted ? [] : preview} locale={locale} apply={applyPreview} onChange={setApplyPreview} />
          )}

          {selectedWorkoutKind === 'planned' && recentRoutineWorkouts.length > 0 ? (
            <div className="rounded-2xl bg-[#F2F2F7] px-3 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-black text-primary">{locale === 'ko' ? '최근 루틴 빠른 시작' : 'Recent routine starts'}</p>
                <span className="text-[11px] font-bold text-text-secondary">{locale === 'ko' ? '바로 기록' : 'Tap to log'}</span>
              </div>
              <div className="mt-2 flex gap-2 overflow-x-auto pb-1 scrollbar-none">
                {recentRoutineWorkouts.map((summary) => (
                  <button
                    key={summary.session.id}
                    type="button"
                    onClick={() => onStartWorkout(summary.session.routineDayId)}
                    className="min-h-11 shrink-0 rounded-2xl border border-black/5 bg-white px-3 text-left shadow-sm active:scale-95"
                  >
                    <span className="block text-sm font-black text-[#1C1C1E]">
                      {todayWorkoutSummaryLabel(summary, locale)}
                    </span>
                    <span className="mt-0.5 block text-[11px] font-bold text-[#6E6E73]">
                      {summary.session.date} / {summary.session.totalStrengthVolumeKg.toLocaleString()}kg
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </section>

      </div>

      <footer className="shrink-0 pt-1">
        <button
          type="button"
          disabled={starting || (isTodayRestDay && selectedWorkoutKind === 'planned' && !selectedRoutineDayId && !matchingInProgressWorkout)}
          onClick={handleStartSelectedWorkout}
          className="ios-button-primary flex min-h-14 w-full items-center justify-center gap-2 px-4 text-lg"
        >
          <Play aria-hidden="true" size={20} />
          <span>{isTodayRestDay && selectedWorkoutKind === 'planned' && !selectedRoutineDayId && !matchingInProgressWorkout
            ? (locale === 'ko' ? '휴식일 · 운동하려면 루틴 선택' : 'Rest day · Choose a routine to train') : workoutRecordLabel}</span>
        </button>
      </footer>
      {showDeloadToast && (
        <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-2xl bg-[#FF9500] px-4 py-3 text-sm font-black text-white shadow-2xl transition-all duration-500 animate-slide-up">
          ⚠️ {locale === 'ko'
            ? '피로 회복 주간(디로드)이 활성화되었습니다. 강도가 20% 자동 감축되었습니다.'
            : 'Deload week active. Intensity reduced by 20% for recovery.'}
        </div>
      )}
    </section>
  );
}
