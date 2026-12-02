import test from 'node:test';
import assert from 'node:assert/strict';
import { e2eSkip, withWorkbench } from './helpers/workbench.js';
import { createEditedProject } from './helpers/project-scenario.js';

test('workbench creates a project, edits timeline and restores it after reload', { skip: e2eSkip, timeout: 120_000 }, async () => {
  await withWorkbench(async ({ page, directory, base }) => {
    await page.goto(base);
    await page.waitForSelector('#projectList');
    assert.equal(await page.textContent('.brand'), 'BloraCut');
    await createEditedProject(page, directory);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#projectName').textContent === 'E2E 项目');
    await page.waitForSelector('.clip');
    assert.match(await page.textContent('#revision'), /Revision 4/);
  });
});
