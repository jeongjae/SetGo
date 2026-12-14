import type { previewSession } from '../db/workouts';
import { getExerciseName } from '../domain/exercises';
import type { AppLocale } from '../i18n/i18n';

export type Preview = Awaited<ReturnType<typeof previewSession>>;

export function SessionPreview({ rows, locale, apply, onChange }: {
  rows: Preview; locale: AppLocale; apply: boolean; onChange: (value: boolean) => void;
}) {
  const ko = locale === 'ko';
  if (!rows.length) return null;
  const changed = rows.some(r => r.adjusted || r.omit);
  return <details className="rounded-xl bg-sg-fill px-3 text-sm text-sg-label" open={apply || undefined}>
    <summary className="min-h-11 cursor-pointer py-3 font-bold">
      {changed ? (ko ? '피로도에 따른 조정 제안' : 'Fatigue adjustments') : (ko ? '오늘의 종목별 목표' : 'Today’s exercise targets')}
    </summary>
    <ul className="divide-y divide-sg-separator">
      {rows.map(({ exercise, base, accepted, adjusted, recovery, omit }) => (
        <li key={accepted.planId} className="py-2 text-xs leading-5">
          <strong>{getExerciseName(exercise, locale)}</strong>
          {recovery !== undefined && <span> · {ko ? '회복' : 'Recovery'} {recovery}%</span>}
          <p>{base.weightKg ?? 0} kg × {base.reps}{ko ? '회' : ' reps'} × {base.sets}{ko ? '세트' : ' sets'}</p>
          {omit ? <p className="font-bold text-sg-ai">{ko ? '이번 운동에서만 제외 제안' : 'Skip for this session only'}</p>
            : adjusted && <p className="font-bold text-sg-ai">→ {accepted.weightKg} kg × {accepted.reps} × {accepted.sets} · RIR {accepted.rir}</p>}
        </li>
      ))}
    </ul>
    {changed && <label className="flex min-h-11 items-center gap-2 font-bold">
      <input type="checkbox" checked={apply} onChange={event => onChange(event.target.checked)} />
      {ko ? '이번 운동에만 조정안 적용' : 'Apply changes to this session only'}
    </label>}
  </details>;
}
