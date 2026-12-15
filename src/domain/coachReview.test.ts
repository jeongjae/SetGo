import {expect,it} from 'vitest';
import {buildReview,canOffer,findMaintenance} from './coachReview';
import type { Preview } from '../components/SessionPreview';
import type { RoutineDay } from '../types';

const day = {id:'a',name:'하체A',routineId:'four',intensityPhase:'hypertrophy'} as RoutineDay;
const b = {...day,id:'b',name:'하체B',intensityPhase:'maintenance'} as RoutineDay;
const base = {weightKg:80,reps:10,sets:3,rir:1,confidence:'high',reason:'base'};
const rows = [{exercise:{id:'s',nameKo:'스쿼트'},base,adjusted:true,recovery:43,
  accepted:{...base,planId:'p',exerciseId:'s',weightKg:77.5,reps:8,rir:3},omit:false}] as Preview;

it('excludes low recovery RIR 1 and never proposes a second reduction',()=>{
  expect(buildReview(day,rows,false,'ko','a')?.choices.map(o=>o.id)).toEqual(['lighter']);
  expect(buildReview(day,rows,true,'ko','a')?.choices.map(o=>o.id)).toEqual(['original']);
});
it('rejects mismatched or ambiguous routine families',()=>{
  expect(findMaintenance(day,[day,b])).toBe(b);
  expect(findMaintenance(day,[day,b,{...b,id:'extra'}])).toBeUndefined();
  expect(findMaintenance(day,[day,{...b,name:'상체B'}])).toBeUndefined();
});
it('blocks new exercises, increased volume, increased weight and duplicates',()=>{
  const review=buildReview(day,rows,false,'ko','a')!;
  const row=review.choices[0].items[0];
  for (const change of [{exerciseId:'x'},{sets:4},{weightKg:81},{reps:12},{rir:1}]){
    expect(canOffer(review.baseline.items,[{...row,target:{...row.target,...change}}])).toBe(false);
  }
  expect(canOffer(review.baseline.items,[row,row])).toBe(false);
});
