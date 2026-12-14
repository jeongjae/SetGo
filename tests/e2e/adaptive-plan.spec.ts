import { expect, test } from '@playwright/test';

if (process.env.SETGO_CHROME) test.use({ channel: 'chrome' });

for (const width of [375, 390, 427]) {
  test('two days, manual selection and future rest preview ' + width, async ({page}) => {
    await page.setViewportSize({width, height:812});
    await page.goto('/');
    await page.getByRole('button',{name:'14일 계획'}).waitFor({timeout:10000});
    const tomorrow = await page.evaluate(async () => {
      const date = (offset: number) => {
        const d = new Date();
        d.setDate(d.getDate() + offset);
        return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
      };
      const db = await new Promise<IDBDatabase>(resolve => {
        const req = indexedDB.open('setgo');
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction(['routines','routineDays','routineCyclePlanItems','workoutSessions','exercises',
        'routineExercisePlans','workoutExercises','workoutSets'],'readwrite');
      const now = new Date().toISOString();
      tx.objectStore('routines').put({id:'r',name:'Test A/B',isActive:true,startDate:date(-10),createdAt:now,updatedAt:now});
      ['상체A','하체A','상체B','하체B'].forEach((name,i) => tx.objectStore('routineDays').put({
        name,id:'d'+i,sequence:i,code:name,routineId:'r',intensityPhase:i<2?'hypertrophy':'maintenance',
      }));
      [0,1,null,2,3].forEach((d,i)=>tx.objectStore('routineCyclePlanItems').put({
        id:'c'+i,order:i,routineId:'r',kind:d===null?'rest':'routine',routineDayId:d===null?undefined:'d'+d,
      }));
      [3,2].forEach((d,i)=>tx.objectStore('workoutSessions').put({
        id:'s'+i,date:date(i-2),startedAt:date(i-2)+'T09:00:00Z',status:'completed',entryKind:'planned',
        routineDayId:'d'+d,routineId:'r',createdAt:now,updatedAt:now,totalStrengthVolumeKg:200,
      }));
      tx.objectStore('exercises').put({id:'sq', nameKo:'테스트 스쿼트',nameEn:'Test squat', stage:'main', category:'legs',
        preferredWeightIncrementKg:2.5,isActive:true,isDefault:false,createdAt:now,updatedAt:now});
      tx.objectStore('routineExercisePlans').put({id:'test-plan',routineDayId:'d1',exerciseId:'sq',order:1,
        plannedWeightKg:80,plannedReps:10,plannedSets:3,plannedRir:2});
      for (const i of [0,1]) {
        tx.objectStore('workoutExercises').put({id:'sq'+i,sessionId:'s'+i,exerciseId:'sq',order:1,status:'completed',totalVolumeKg:800});
        tx.objectStore('workoutSets').put({id:'set'+i,workoutExerciseId:'sq'+i,setNo:1,
          weightKg:80,reps:10,rir:0,isCompleted:true});
      }
      await new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);});
      db.close();
      return date(1);
    });
    await page.reload();
    await expect(page.getByText(/이틀 연속 근력운동/)).toBeVisible();
    await page.getByLabel('오늘 운동 선택').selectOption('d3');
    await expect(page.getByRole('button',{name:'하체B 시작'})).toBeEnabled();
    await page.getByRole('button',{name:'14일 계획'}).click();
    await page.getByRole('button',{name:'Next month'}).waitFor();
    if(tomorrow.endsWith('-01')) await page.getByRole('button',{name:'Next month'}).click();
    await page.getByRole('button',{name:new RegExp('^'+tomorrow)}).click();
    await expect(page.getByText(/자동 추천/)).toBeVisible();
    await page.getByRole('button',{name:'휴식',exact:true}).click();
    await expect(page.getByText('14일 계획 변경 미리보기')).toBeVisible();
    await page.getByRole('button',{name:'일정 저장'}).click();
    await expect(page.getByText(/직접 지정 · 휴식/)).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('button').first().click();
    await page.getByLabel('오늘 운동 선택').selectOption('d1');
    await page.getByText('피로도에 따른 조정 제안').click();
    await page.getByRole('checkbox',{name:'이번 운동에만 조정안 적용'}).check();
    await page.getByRole('button',{name:'하체A 시작'}).click();
    await expect.poll(async () => page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>(resolve=>{
        const req = indexedDB.open('setgo');
        req.onsuccess=()=>resolve(req.result);
      });
      const read = (table:string) => new Promise<any[]>(resolve => {
        const req=db.transaction(table).objectStore(table).getAll();
        req.onsuccess=()=>resolve(req.result);
      });
      const sets = await read('workoutSets');
      const plans = await read('routineExercisePlans');
      db.close();
      const work = sets.find(s=>!s.isCompleted && !s.isWarmup);
      return [work?.weightKg, work?.reps, plans.find(p=>p.id==='test-plan')?.plannedWeightKg];
    })).toEqual([77.5,8,80]);
  });
}
