import { afterEach, expect, it, vi } from 'vitest';
import type { WorkoutSession, WorkoutSet, CardioRecord } from '../types';
import { activityKey, readCoach, saveCoach } from './coachCache';

afterEach(() => vi.unstubAllGlobals());
const today = '2026-12-14';
const stamp = activityKey(today, [], [], []);
const note = { action:'keep_plan', confidence:'medium', summaryKo:'오늘은 유지', adjustments:[], warnings:[] } as const;
const memory = new Map<string, string>();
it.each([
  activityKey('2026-12-15', [], [], []),
  activityKey(today, [{id:'today', status:'completed'} as WorkoutSession], [], []),
  activityKey(today, [], [{id:'one', isCompleted:true} as WorkoutSet], []),
  activityKey(today, [], [], [{id:'run', isDraft:false} as CardioRecord]),
])('expires a same-day note when the day or logged activity changes (%s)', next => {
  vi.stubGlobal('localStorage', {
    getItem:(key:string) => memory.get(key), setItem:(key:string, val:string) => memory.set(key,val),
    removeItem:(key:string) => memory.delete(key),
  });
  saveCoach(stamp, { ...note, adjustments:[], warnings:[] });
  expect(readCoach(stamp)).toMatchObject(note);
  expect(readCoach(next)).toBeUndefined();
  expect(readCoach(stamp)).toBeUndefined();
});
it('ignores drafts and uncompleted sets', () => {
  expect(activityKey(today, [{id:'s', status:'in_progress'} as WorkoutSession],
    [{id:'set',isCompleted:false} as WorkoutSet], [{id:'run',isDraft:true} as CardioRecord])).toBe(stamp);
});
