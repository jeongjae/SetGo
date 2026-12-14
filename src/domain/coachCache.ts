import { parseAiCoachResponse, type AiCoachResponse } from './aiCoach';
import type { CardioRecord, WorkoutSession, WorkoutSet } from '../types';

const key = 'setgo.coach.today.v1';

export function activityKey(date: string, sessions: WorkoutSession[], sets: WorkoutSet[], cardio: CardioRecord[]) {
  return JSON.stringify([date,
    sessions.filter(s => s.status === 'completed').map(s => s.id).sort(),
    sets.filter(s => s.isCompleted).map(s => s.id).sort(),
    cardio.filter(c => !c.isDraft).map(c => c.id).sort(),
  ]);
}

export function readCoach(stamp: string): AiCoachResponse | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (saved?.stamp === stamp) return parseAiCoachResponse(saved.result);
    localStorage.removeItem(key);
  } catch { /* Storage can be unavailable in private browsing. */ }
}

export function saveCoach(stamp: string, result: AiCoachResponse) {
  try { localStorage.setItem(key, JSON.stringify({ stamp, result })); }
  catch { /* The on-screen result is still usable. */ }
}
