import { ChevronDown, RefreshCw, Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import type { AiCoachResponse } from '../domain/aiCoach';
import type { AppLocale } from '../i18n/i18n';

const actions = {
  keep_plan: ['계획 유지', 'Keep the plan'],
  reduce_volume: ['운동량 줄이기', 'Reduce volume'],
  increase_recovery: ['회복 우선', 'Prioritize recovery'],
  deload: ['디로드', 'Deload'],
  rest: ['휴식', 'Rest'],
};
const changes = {
  keep: ['계획 유지', 'Keep the plan'],
  reduce_sets: ['세트 수 줄이기', 'Reduce sets'],
  hold_weight: ['현재 중량 유지', 'Keep the weight'],
  raise_rir: ['여유 횟수(RIR) 늘리기', 'Leave more reps in reserve'],
  deload: ['디로드 적용', 'Deload'],
  rest: ['휴식', 'Rest'],
};

type Props = {
  locale: AppLocale;
  result?: AiCoachResponse;
  loading: boolean;
  error?: string;
  onRequest: () => void;
  hideRequest?: boolean;
};

export function AiCoachCard({ locale, result, loading, error, onRequest, hideRequest }: Props) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const ko = locale === 'ko';
  const lang = ko ? 0 : 1;
  const title = ko ? 'AI 코치' : 'AI Coach';
  const summary = result && (ko ? result.summaryKo : result.summaryEn?.trim() || result.summaryKo);
  const warnings = result?.warnings ?? [];
  return (
    <section aria-label={title} className="rounded-xl border border-sg-ai/15 bg-[#F4F3FF] px-3 py-2.5 [overflow-wrap:anywhere]">
      <div className="flex items-center gap-2">
        <Sparkles aria-hidden size={16} className="shrink-0 text-sg-ai" />
        <h3 className="text-sm font-black text-sg-label">{title}</h3>
        {result && <span className="ml-auto text-xs font-bold text-sg-ai">{actions[result.action][lang]}</span>}
      </div>
      <div id={id} aria-live="polite" className="mt-1.5 text-[13px] leading-5 text-sg-label">
        <p className={expanded ? 'whitespace-pre-wrap' : 'line-clamp-2'}>
          {summary || (ko ? '오늘의 운동 계획과 회복 상태를 함께 살펴보세요.' : 'Review today’s plan and recovery together.')}
        </p>
        {result && expanded && (
          <>
            {result.adjustments.length > 0 && (
              <div className="mt-3 border-t border-sg-ai/15 pt-2">
                <h4 className="font-bold">{ko ? '운동 조정 제안' : 'Suggested changes'}</h4>
                <ul className="mt-1 space-y-1">
                  {result.adjustments.map(({ target, change }, index) => (
                    <li key={index}>
                      <span className="font-semibold text-sg-ai">{target === 'today' ? (ko ? '오늘 운동' : 'Today') : target}</span>
                      {' · '}{changes[change][lang]}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {warnings.length > 0 && (
              <div className="mt-3 border-t border-sg-ai/15 pt-2">
                <h4 className="font-bold">{ko ? '주의사항' : 'Things to watch'}</h4>
                <ul className="mt-1 list-disc space-y-1 pl-4 marker:text-sg-ai">
                  {warnings.map((warning, index) => (
                    <li key={index} className="whitespace-pre-wrap">{ko ? warning.messageKo : warning.messageEn?.trim() || warning.messageKo}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-xs font-bold text-sg-danger">{error}</p>}
      <div className="mt-2 flex gap-2">
        {result && (
          <button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}
            className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg bg-sg-ai px-2 text-[13px] font-bold text-white">
            {expanded ? (ko ? '접기' : 'Show less') : (ko ? '전문 보기' : 'Read full note')}
            <ChevronDown aria-hidden size={16} className={expanded ? 'rotate-180' : ''} />
          </button>
        )}
        {!hideRequest && <button type="button" disabled={loading} onClick={() => { setExpanded(false); onRequest(); }}
          className={`flex min-h-11 items-center justify-center gap-1 rounded-lg px-3 text-xs font-bold disabled:opacity-60 ${result ? 'bg-sg-surface text-sg-ai' : 'w-full bg-sg-ai text-white'}`}>
          {result && <RefreshCw aria-hidden size={14} />}
          {loading ? (ko ? '생성 중…' : 'Generating…') : result ? (ko ? '다시 생성' : 'Regenerate') : (ko ? 'AI 코칭 받기' : 'Get AI coaching')}
        </button>}
      </div>
    </section>
  );
}
