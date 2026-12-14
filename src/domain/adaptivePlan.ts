import type { RoutineDay, WorkoutPlanKind } from '../types';
import { formatDateKey } from '../utils/date';

export type Slot = { date: string; kind: WorkoutPlanKind; routineDay?: RoutineDay; fixed?: boolean; resume?: boolean };
export type TrainingDay = { date: string; day?: RoutineDay; hard?: boolean };
export type Suggestion = Slot & { why: keyof typeof explanations };
export const explanations = {
  fixed: ['직접 지정한 일정입니다.', 'You set this date.'],
  done: ['오늘 근력운동을 마쳤습니다. 다음 운동 전까지 쉬세요.', 'Strength workout complete. Rest before your next session.'],
  streak: ['이틀 연속 근력운동을 마쳐 오늘은 휴식을 추천합니다.', 'Rest after two consecutive strength days.'],
  recovery: ['예정 부위의 회복도가 낮아 휴식을 추천합니다.', 'Rest while the planned muscles recover.'],
  repeat: ['같은 부위를 연이어 쓰지 않도록 쉬는 날입니다.', 'Rest to avoid repeating the same muscles.'],
  buffer: ['지정 운동일 전 휴식을 확보했습니다.', 'Leave room for your scheduled workout.'],
  light: ['최근 강도와 회복도를 고려해 유지 운동을 추천합니다.', 'A lighter session fits your recent effort and recovery.'],
  alternate: ['최근 운동 부위와 A/B 수행 순서를 반영했습니다.', 'Based on recent muscle groups and A/B rotation.'],
  schedule: ['기존 운동 일정에 따른 추천입니다.', 'Following your scheduled plan.'],
};

export function shiftDate(key: string, offset: number) {
  const d = new Date(key + 'T12:00:00');
  d.setDate(d.getDate() + offset);
  return formatDateKey(d);
}

export function family(day?: RoutineDay) {
  if (!day) return '';
  if (/상체|upper/i.test(day.name)) return 'upper';
  if (/하체|lower/i.test(day.name)) return 'lower';
  return day.family || day.id;
}

export function phase(day: RoutineDay) {
  return day.intensityPhase ?? (/[bＢ]\s*$/i.test(day.name) ? 'maintenance' : 'hypertrophy');
}

// Dates are local calendar days. Forecasts never become completed history or overrides.
export function forecast(slots: Slot[], choices: RoutineDay[], history: TrainingDay[],
  recovery: Record<string, number>, cyclic: boolean): Suggestion[] {
  const log = [...history].sort((a, b) => b.date.localeCompare(a.date));
  const results: Suggestion[] = [];
  for (const [index, slot] of slots.entries()) {
    const { date } = slot;
    const prior = (n: number) => log.filter(x => x.date === shiftDate(date, -n));
    const yesterday = prior(1);
    const two = yesterday.length && prior(2).length;
    const tomorrow = slots[index + 1];
    const upcoming = tomorrow?.fixed && tomorrow.kind === 'routine' ? tomorrow.routineDay : undefined;
    const rest = (why: Suggestion['why']): Suggestion => ({ date, kind: 'rest', why });
    function pick(): Suggestion {
      if (slot.fixed) return { ...slot, why: 'fixed' };
      if (prior(0).length) return rest('done');
      if (slot.kind === 'running' || slot.kind === 'free') return { ...slot, why: 'schedule' };
      if (two) return rest('streak');
      const resume = cyclic && slot.resume && slot.kind === 'rest';
      if (slot.kind === 'rest' && !resume) return { ...slot, why: 'schedule' };
      if (upcoming && yesterday.length) return rest('buffer');
      const scheduled = slot.routineDay ?? (resume ? choices[0] : undefined);
      if (!scheduled) return rest('schedule');
      const pool = cyclic && !['deload', 'cardio'].includes(phase(scheduled))
        ? choices.filter(d => !['deload', 'cardio'].includes(phase(d))) : [scheduled];
      const different = pool.filter(d => !yesterday.some(x => family(x.day) === family(d)));
      if (!different.length) return rest('repeat');
      const available = different.filter(d => !upcoming || family(d) !== family(upcoming));
      if (!available.length) return rest('buffer');
      const ready = (d: RoutineDay) => index === 0 ? recovery[d.id] ?? 100 : 100;
      const eligible = available.filter(d => ready(d) >= 40);
      if (!eligible.length) return rest('recovery');
      const beforeBreak = [tomorrow, slots[index + 2]].some(x => x?.fixed && x.kind === 'rest');
      const strained = yesterday.some(x => x.hard) || prior(2).some(x => x.hard) && yesterday.length > 0;
      const preferLight = (d: RoutineDay) => ready(d) < 60 || strained || (beforeBreak && yesterday.length > 0);
      const score = (d: RoutineDay) => {
        const last = log.find(x => x.day && family(x.day) === family(d));
        const lastExact = log.find(x => x.day?.id === d.id);
        let points = d.id === scheduled.id ? 2 : 0;
        if (last && last.date >= shiftDate(date, -3)) points -= 5;
        if (lastExact && lastExact.date >= shiftDate(date, -7)) points -= 3;
        if (last?.day && phase(last.day) !== phase(d)) points += 4;
        if (preferLight(d)) points += phase(d) === 'maintenance' ? 10 : -3;
        return points;
      };
      const best = eligible.sort((a, b) => score(b) - score(a))[0];
      const why = preferLight(best) && phase(best) === 'maintenance' ? 'light'
        : resume || best.id !== scheduled.id ? 'alternate' : 'schedule';
      return { date, kind: 'routine', routineDay: best, why };
    }
    const next = pick();
    results.push(next);
    if (next.kind === 'routine' && !prior(0).length) log.unshift({ date, day: next.routineDay });
  }
  return results;
}
