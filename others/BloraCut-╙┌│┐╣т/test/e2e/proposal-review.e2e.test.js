import test from 'node:test';
import assert from 'node:assert/strict';
import { e2eSkip, withWorkbench } from './helpers/workbench.js';
import { createEditedProject } from './helpers/project-scenario.js';

test('proposal panel applies an explicitly accepted proposal', { skip: e2eSkip, timeout: 120_000 }, async () => {
  await withWorkbench(async ({ page, directory, base }) => {
    await page.goto(base);
    await createEditedProject(page, directory);
    await page.fill('#prompt', '把片段缩短一些');
    await page.click('#createProposal');
    try { await page.waitForSelector('[data-decision="accept"]', { timeout: 10_000 }); }
    catch {
      const debug = await page.evaluate(() => ({ error: document.querySelector('#errorMessage').textContent, review: document.querySelector('#proposalReview').innerHTML, hidden: document.querySelector('#proposalReview').hidden, revision: document.querySelector('#revision').textContent }));
      throw new Error(`proposal UI missing: ${JSON.stringify(debug)}`);
    }
    await page.click('[data-decision="accept"]');
    await page.waitForFunction(() => document.querySelector('#proposalReview').textContent.includes('accepted'));
    assert.match(await page.textContent('#revision'), /Revision 5/);
  });
});
