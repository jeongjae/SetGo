import { expect, test } from '@playwright/test';

if (process.env.SETGO_CHROME) test.use({ channel: 'chrome' });

for (const width of [375, 390, 427]) {
  for (const locale of ['ko', 'en']) {
    test(`AI coach summary and full note (${locale}, ${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await page.addInitScript(language => {
        localStorage.setItem('setgo-locale', language);
        localStorage.setItem('setgo.aiCoach.endpoint', location.origin + '/coach');
      }, locale);
      let calls = 0;
      const summaryKo = '오늘은 운동량을 줄이고 충분한 여유를 남겨 주세요. '.repeat(5).trim();
      const summaryEn = 'Reduce the number of sets and leave extra reps in reserve. '.repeat(5).trim();
      await page.route('**/coach', route => {
        calls++;
        return route.fulfill({ json: {
          action: 'reduce_volume', confidence: 'medium', summaryKo, summaryEn,
          adjustments: [
            { target: 'Bench press', change: 'reduce_sets' },
            { target: 'Row', change: 'raise_rir' },
          ],
          warnings: [
            { type: 'recovery', messageKo: '회복 확인', messageEn: 'Check recovery' },
            { type: 'volume', messageKo: '운동량 확인', messageEn: 'Check volume' },
          ],
        } });
      });
      await page.goto('/');
      const ko = locale === 'ko';
      const card = page.getByRole('region', { name: ko ? 'AI 코치' : 'AI Coach', exact: true });
      await card.getByRole('button', { name: ko ? 'AI 코칭 받기' : 'Get AI coaching' }).click({ timeout: 8000 });
      const summary = card.getByText(ko ? summaryKo : summaryEn, { exact: true });
      await expect(summary).toBeVisible();
      const clipped = () => summary.evaluate(el => el.scrollHeight > el.clientHeight + 1);
      expect(await clipped()).toBe(true);
      const toggle = card.locator('button[aria-expanded]');
      await toggle.click();
      expect(await clipped()).toBe(false);
      await expect(card.getByRole('listitem')).toHaveCount(4);
      await expect(card).toContainText(ko ? '운동량 확인' : 'Check volume');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await toggle.click();
      await expect(card.getByRole('listitem')).toHaveCount(0);
      expect(await clipped()).toBe(true);
      const nav = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button');
      await nav.nth(4).click();
      await expect(card).toHaveCount(0);
      await nav.first().click();
      await expect(summary).toBeVisible();
      await page.reload();
      await expect(summary).toBeVisible();
      await page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>(resolve => {
          const req = indexedDB.open('setgo');
          req.onsuccess = () => resolve(req.result);
        });
        const tx = db.transaction(['workoutSessions', 'cardioRecords'], 'readwrite');
        const d = new Date();
        const date = [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
        tx.objectStore('workoutSessions').put({ id:'cardio', entryKind:'running', date, status:'completed',
          totalStrengthVolumeKg:0, startedAt:d.toISOString(), createdAt:d.toISOString(), updatedAt:d.toISOString() });
        tx.objectStore('cardioRecords').put({ id:'run', sessionId:'cardio', isDraft:false, environment:'outdoor',
          durationMinutes:20, distanceKm:2 });
        await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); });
        db.close();
      });
      await page.reload();
      await expect(card.getByRole('button', { name: ko ? 'AI 코칭 받기' : 'Get AI coaching' })).toBeVisible();
      await expect(summary).toHaveCount(0);
      expect(calls).toBe(1);
    });
  }
}
