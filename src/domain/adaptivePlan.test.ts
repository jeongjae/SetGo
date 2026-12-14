import { describe, it, expect } from 'vitest';
import { forecast, shiftDate, type Slot } from './adaptivePlan';
import type { RoutineDay } from '../types';
import { adjustForFatigue } from './sessionAdjustment';

const days: RoutineDay[] = ['Upper A', 'Lower A', 'Upper B', 'Lower B'].map((name, sequence) => ({
  name, sequence, id: name, routineId: 'r', code: name, intensityPhase: sequence < 2 ? 'hypertrophy' : 'maintenance',
}));
const date = (offset: number) => shiftDate('2026-12-14', offset);
const slot = (offset: number, day?: number, fixed = false): Slot => ({
  date: date(offset), kind: day === undefined ? 'rest' : 'routine', routineDay: days[day ?? -1], fixed,
});
const history = [-8, -6, -2, -1].map((offset, i) => ({ date: date(offset), day: days[[3, 0, 3, 2][i]] }));

describe('rolling strength plan', () => {
  it('rests after the actual two days even when the calendar requests upper A', () => {
    const result = forecast([slot(0, 0), slot(1, 1)], days, history, {}, true);
    expect(result[0]).toMatchObject({ kind: 'rest', why: 'streak' });
    expect(result[1].routineDay).toEqual(days[1]);
  });
  it('keeps fixed B sessions and rest, then alternates A and rests', () => {
    const week = [slot(0,3,true),slot(1,2,true),slot(2,undefined,true),slot(3,undefined,true),slot(4,3),slot(5,0),slot(6,1)];
    expect(forecast(week, days, history, {}, true).map(s => s.routineDay?.id ?? s.kind))
      .toEqual(['Lower B','Upper B','rest','rest','Lower A','Upper A','rest']);
  });
  it('avoids repeating a body area and favors maintenance when fatigued', () => {
    const result = forecast([slot(0,0)], days, [{date:date(-1), day:days[2], hard:true}], {}, true);
    expect(result[0].routineDay).toEqual(days[3]);
  });
  it('does not move weekly training to a conflicting area or repeat strength on the same date', () => {
    expect(forecast([slot(0,0)], days, history.slice(-1), {}, false)[0].why).toBe('repeat');
    expect(forecast([slot(0,0)], days, [{date:date(0)}], {}, true)[0].why).toBe('done');
  });
  it('keeps fixed plans and reserves a rest before a third day', () => {
    expect(forecast([slot(0,1),slot(1,2,true)],days,history.slice(-1),{},true)[0].why).toBe('buffer');
    expect(forecast([slot(0,1,true)],days,history,{},true)[0].why).toBe('fixed');
  });
  it('handles low recovery and avoids double counting sessions on a single day', () => {
    expect(forecast([slot(0,0)], days, [], {'Upper A':35},false)[0].why).toBe('recovery');
    const yesterday = history[3];
    expect(forecast([slot(0,1)],days,[yesterday,yesterday],{},true)[0].kind).toBe('routine');
  });
  it('reduces load and reps only when warranted, without changing the base target', () => {
    const base = { weightKg:80, reps:10, sets:3, targetRepMin:8, targetRepMax:10, confidence:'medium' as const, reason:'base' };
    expect(adjustForFatigue(base, [], 90, 2.5).adjusted).toBe(false);
    expect(adjustForFatigue(base, [], 45, 2.5).target).toMatchObject({weightKg:77.5,reps:8,rir:3});
    const effort = {date:date(-1),sets:[{weightKg:75,reps:8,rir:0,isCompleted:true}]};
    expect(adjustForFatigue(base,[effort,effort],90,2.5).target.weightKg).toBe(72.5);
    expect(base.weightKg).toBe(80);
  });
});
