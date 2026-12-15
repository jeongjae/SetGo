import { afterEach, expect, it, vi } from 'vitest';
import worker from './worker.js';
import { parseAiCoachResponse } from '../../src/domain/aiCoach';

const env = { GEMINI_API_KEY: 'mock-secret' };
const context = { locale: 'ko', day: 'test' };
const request = () => new Request('https://example.test/coach', {
  method: 'POST', body: JSON.stringify(context),
});
const note = {
  action: 'keep_plan', confidence: 'high', summaryKo: '계획 유지',
  summaryEn: 'Keep the plan', adjustments: [], warnings: [],
};

afterEach(() => vi.unstubAllGlobals());

it('returns a Gemini coaching note compatible with the app', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({
    status: 'completed', model: 'gemini-4-hydrogen',
    steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(note) }] }],
  }));
  vi.stubGlobal('fetch', fetch);
  const response = await worker.fetch(request(), env);
  expect(response.status).toBe(200);
  expect(parseAiCoachResponse(await response.json())).toEqual(note);
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
  expect(options.headers['x-goog-api-key']).toBe(env.GEMINI_API_KEY);
  const body = JSON.parse(options.body);
  expect(response.headers.get('X-SetGo-Model')).toBe('gemini-4-hydrogen');
  expect(body.model).toBe('gemini-4-hydrogen');
  expect(body.store).toBe(false);
  expect(body.system_instruction).toContain('Count distinct dates');
  expect(body.system_instruction).toContain('return action rest');
  expect(JSON.parse(body.input)).toEqual({ context });
  expect(body.response_format.mime_type).toBe('application/json');
});

it('rejects a workout on a recommended rest day', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    status: 'completed', model: 'gemini-4-hydrogen',
    steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(note) }] }],
  })));
  const response = await worker.fetch(new Request('https://example.test/coach', {
    method: 'POST', body: JSON.stringify({ recommendation: { kind: 'rest' } }),
  }), env);
  expect(response.status).toBe(502);
});

it.each([
  new Response('mock-secret', { status: 403 }),
  Response.json({ status: 'incomplete' }),
  Response.json({ status: 'completed', model: 'other' }),
  Response.json({ status: 'completed', model: 'gemini-4-hydrogen', steps: [
    { type: 'model_output', content: [{ type: 'text', text: '{}' }] },
  ] }),
])('rejects unusable results without leaking upstream details or retrying', async upstream => {
  const fetch = vi.fn().mockResolvedValue(upstream);
  vi.stubGlobal('fetch', fetch);
  const response = await worker.fetch(request(), env);
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain('mock-secret');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('does not send context without a configured key', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  expect((await worker.fetch(request(), {})).status).toBe(500);
  expect(fetch).not.toHaveBeenCalled();
});

const review = {
  reviewVersion:2, requestId:'example', recommendation:{kind:'routine'},
  candidates:[{candidateId:'maintenance',kind:'routine',targets:[{name:'Squat'}]}, {candidateId:'rest',kind:'rest'}],
};
const sendReview = (body=review) => worker.fetch(new Request('https://example.test/coach',{
  method:'POST',body:JSON.stringify(body),
}),env);

it('rejects routine proposals on fixed rest days',async()=>{
  expect((await sendReview({...review,recommendation:{kind:'rest'}})).status).toBe(400);
});
it.each(['maintenance','rest','unknown'])('limits v2 responses to the offered choices: %s',async candidateId=>{
  const fetch=vi.fn().mockResolvedValue(Response.json({
    status:'completed',model:'gemini-4-hydrogen',
    steps:[{type:'model_output',content:[{type:'text',text:JSON.stringify({...note,candidateId,weightKg:999})}]}],
  }));
  vi.stubGlobal('fetch',fetch);
  const response=await sendReview();
  const wire=JSON.parse(fetch.mock.calls[0][1].body);
  expect(wire.response_format.schema.properties.candidateId.enum).toEqual(['maintenance','rest']);
  if (candidateId==='unknown') return expect(response.status).toBe(502);
  const result=await response.json();
  expect(result).toMatchObject({candidateId,requestId:'example',reviewVersion:2,action:candidateId==='rest'?'rest':'reduce_volume'});
  expect(result.weightKg).toBeUndefined();
});
