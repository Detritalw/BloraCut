import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { relativeImports, sourceRoot } from './architecture/source-scanner.js';

const projectsRoot = path.join(sourceRoot, 'core/projects');

test('Job event projection stays separate from Job state operations', async () => {
  const jobsSource = await readFile(path.join(projectsRoot, 'jobs.js'), 'utf8');
  const recordsSource = await readFile(path.join(projectsRoot, 'job-record.js'), 'utf8');
  const eventsSource = await readFile(path.join(projectsRoot, 'job-events.js'), 'utf8');
  assert.equal(relativeImports(jobsSource).some((specifier) => specifier.endsWith('/job-events.js')), true);
  assert.equal(relativeImports(jobsSource).some((specifier) => specifier.endsWith('/job-record.js')), true);
  assert.equal(relativeImports(eventsSource).some((specifier) => specifier.endsWith('/jobs.js')), false);
  assert.match(recordsSource, /createJobRecord/);
  assert.match(recordsSource, /transitionJobRecord/);
  assert.match(recordsSource, /cancelJobRecord/);
  assert.doesNotMatch(eventsSource, /createJobRecord|transitionJobRecord|cancelJobRecord/);
  assert.match(eventsSource, /getJobEventsRecord/);
});
