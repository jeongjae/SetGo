import {expect,test} from '@playwright/test';

if (process.env.SETGO_CHROME) test.use({channel:'chrome'});

for (const width of [375,390,427]) {
  test('Review a registered maintenance plan, restore and start '+width,async ({page})=>{
    await page.setViewportSize({width,height:844});
    await page.addInitScript(()=>{
      localStorage.setItem('setgo-locale','ko');
      localStorage.setItem('setgo.aiCoach.endpoint',location.origin+'/coach');
    });
    let proposed: Array<{weightKg:number;reps:number;sets:number;rir:number}> = [];
    await page.route('**/coach',route=>{
      const body=route.request().postDataJSON();
      proposed=body.candidates?.find((c:{candidateId:string})=>c.candidateId==='maintenance')?.targets ?? [];
      return route.fulfill({json:{reviewVersion:2,requestId:body.requestId,candidateId:'maintenance',
        action:'reduce_volume',confidence:'medium',summaryKo:'하체B 제안',summaryEn:'Choose B',adjustments:[],warnings:[]}});
    });
    await page.goto('/');
    const button=(name:string)=>page.getByRole('button',{name,exact:true});
    await button('14일 계획').waitFor();
    await page.evaluate(async()=>{
    const {db}=await import('/src/db/db.ts' as string)
    const now=new Date().toISOString(),date=new Date()
    date.setDate(date.getDate()-1)
    await db.routines.put({id:'r',name:'4분할 A/B',isActive:true,startDate:[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-'),createdAt:now,updatedAt:now})
    await db.routineDays.bulkPut(['상체A','하체A','상체B','하체B'].map((name,i)=>({name,id:'d'+i,sequence:i,code:name,routineId:'r',intensityPhase:i<2?'hypertrophy':'maintenance'})))
    await db.routineCyclePlanItems.bulkPut([0,1,null,2,3].map((d,i)=>({id:'c'+i,order:i,routineId:'r',kind:d===null?'rest':'routine',routineDayId:d===null?undefined:'d'+d})))
    await db.exercises.bulkPut(['스쿼트','레그프레스','레그익스텐션'].map((nameKo,i)=>({id:'sq'+i,nameKo,nameEn:nameKo,defaultEmoji:'LEG',stage:'main',category:'legs',preferredWeightIncrementKg:2.5,isActive:true,isDefault:false,createdAt:now,updatedAt:now})))
    for(const d of [1,3])await db.routineExercisePlans.bulkPut((d===1?[[80,10],[120,12],[40,12]]:[[75,8],[110,10]]).map(([plannedWeightKg,plannedReps],i)=>({id:'p'+d+i,routineDayId:'d'+d,exerciseId:'sq'+i,order:i+1,plannedWeightKg,plannedReps,plannedSets:d===1?3:2,plannedRir:d===1?1:3})))
    })
    await page.reload();
    await button('하체A 시작').waitFor();
    await button('AI 코칭 받기').click();
    await expect.poll(()=>proposed.length).toBe(2);
    await button('하체B 선택').click();
    await expect(button('하체B 시작')).toBeEnabled();
    await button('하체A로 되돌리기').click();
    await expect(button('하체A 시작')).toBeEnabled();
    await page.reload();
    await button('하체B 선택').click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await button('하체B 시작').click();
    await page.getByRole('heading',{name:'스쿼트',exact:true}).waitFor();
    const result=await page.evaluate(async()=>{
      const {db}=await import('/src/db/db.ts' as string);
      const sessions=await db.workoutSessions.toArray();
      const sets=await db.workoutSets.toArray();
      return {day:sessions[0].routineDayId,count:sessions.length, original:(await db.routineExercisePlans.get('p30')).plannedWeightKg,
        sets:sets.map((s:any)=>[s.weightKg,s.reps,s.rir,s.isCompleted])};
    });
    expect(result).toEqual({day:'d3',count:1,original:75,sets:proposed.flatMap(t=>Array(t.sets).fill([t.weightKg,t.reps,t.rir,false]))});
  });
}
