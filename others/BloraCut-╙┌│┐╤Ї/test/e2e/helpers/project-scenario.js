import { createVideoFixture } from './media-fixture.js';

export async function createEditedProject(page, directory, name = 'E2E 项目') {
  page.once('dialog', (dialog) => dialog.accept(name));
  await page.click('#newProject');
  await page.waitForFunction((expected) => document.querySelector('#projectName').textContent === expected, name);
  await page.click('#addVideoTrack');
  await page.waitForFunction(() => document.querySelector('#revision').textContent.includes('Revision 1'));
  await page.click('#undo');
  await page.waitForFunction(() => document.querySelector('#revision').textContent.includes('Revision 2'));
  await page.click('#redo');
  await page.waitForFunction(() => document.querySelector('#revision').textContent.includes('Revision 3'));
  await page.setInputFiles('#fileInput', createVideoFixture(directory));
  await page.waitForSelector('[data-add-clip]', { timeout: 30_000 });
  await page.click('[data-add-clip]');
  await page.waitForSelector('.clip');
  await page.waitForFunction(() => document.querySelector('#revision').textContent.includes('Revision 4'));
}
