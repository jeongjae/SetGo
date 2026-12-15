import type { Option } from '../domain/coachReview';
import type { AppLocale } from '../i18n/i18n';

function format({target:t}: Option['items'][number]) {
  return [t.weightKg ? t.weightKg+'kg' : '', t.reps, t.sets].filter(Boolean).join('×') +
    (t.rir == null ? '' : ' · RIR '+t.rir);
}

export function CoachChoice({original, choice, selected, toggle, locale}: {
  original:Option; choice:Option; selected:boolean; toggle:()=>void; locale:AppLocale;
}) {
  const ko = locale === 'ko';
  const name = choice.id === 'lighter' ? (ko ? '조정안' : 'Lighter plan') : choice.day.name;
  return <section className="rounded-xl border border-sg-ai/15 bg-[#F4F3FF] px-3 py-2.5 text-[13px] text-sg-label">
    <div className="flex justify-between gap-2 font-bold">
      <span>{selected ? (ko ? name+' 선택됨' : name+' selected') : original.day.name+' → '+name}</span>
      <span className="shrink-0 text-sg-ai">{ko?'오늘만':'Today only'}</span>
    </div>
    {!selected && <div className="my-2 space-y-1">
      <p className="text-xs text-sg-secondary-label">{ko?'중량 × 횟수 × 세트':'Weight × reps × sets'}</p>
      {original.items.map(row => {
        const next = choice.items.find(x=>x.target.exerciseId === row.target.exerciseId);
        if (next && format(row) === format(next)) return null;
        return <div key={row.target.planId} className="text-xs">
          <p className="font-bold">{row.name}</p>
          <div className="flex flex-wrap gap-x-2">
            <s className="text-sg-secondary-label">{format(row)}</s>
            <b className="text-sg-ai">→ {next ? format(next) : ko?'생략':'Omit'}</b>
          </div>
        </div>;
      })}
    </div>}
    {selected && <p className="mt-1">{ko?'하단 시작 버튼을 누르면 운동 기록을 시작합니다.':'Use the start button below to begin.'}</p>}
    <button type="button" onClick={toggle} className={selected ? 'min-h-11 font-bold text-sg-ai' : 'min-h-11 w-full rounded-lg bg-sg-ai font-bold text-white'}>
      {selected ? (ko ? original.day.name+'로 되돌리기' : 'Restore '+original.day.name) : ko ? name+' 선택' : 'Select '+name}
    </button>
  </section>;
}
