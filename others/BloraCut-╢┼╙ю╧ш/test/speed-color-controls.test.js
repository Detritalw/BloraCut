import test from 'node:test';
import assert from 'node:assert/strict';
import { BASIC_COLOR_PARAMETERS, SPEED_POLICY } from '../src/core/speed-color/contracts.js';
import { basicColorToCssFilter as coreFilter, buildBasicColorOperation } from '../src/core/speed-color/color.js';
import { buildClipSpeedOperation } from '../src/core/speed-color/speed.js';
import {
  COLOR_CONTROLS, SPEED_CONTROL, basicColorToCssFilter as webFilter, buildColorOperation,
  buildSpeedOperation, readBasicColor,
} from '../src/web/lib/speed-color.js';

test('browser speed/color controls mirror the server parameter table', () => {
  assert.equal(SPEED_CONTROL.min, SPEED_POLICY.minRate);
  assert.equal(SPEED_CONTROL.max, SPEED_POLICY.maxRate);
  assert.equal(SPEED_CONTROL.default, SPEED_POLICY.defaultRate);
  for (const [key, control] of Object.entries(COLOR_CONTROLS)) {
    assert.deepEqual(control.min, BASIC_COLOR_PARAMETERS[key].min);
    assert.deepEqual(control.max, BASIC_COLOR_PARAMETERS[key].max);
    assert.deepEqual(control.default, BASIC_COLOR_PARAMETERS[key].default);
  }
});

test('browser operation builders match server operation shapes', () => {
  assert.deepEqual(buildSpeedOperation('clip_one', 1.5), buildClipSpeedOperation({ clipId: 'clip_one', rate: 1.5 }).operation);
  const color = { brightness: 0.2, contrast: 0, saturation: 0.1, temperature: -0.1, sharpen: 0.3 };
  assert.deepEqual(buildColorOperation('clip_one', color), buildBasicColorOperation({ clipId: 'clip_one', values: color }).operation);
  assert.deepEqual(buildColorOperation('clip_one', {}), buildBasicColorOperation({ clipId: 'clip_one', values: {} }).operation);
  assert.deepEqual(readBasicColor([buildColorOperation('clip_one', color).effect]), buildColorOperation('clip_one', color).effect.params);
});

test('browser CSS preview matches the core approximation for bounded values', () => {
  for (const color of [{}, { brightness: 0.2, contrast: -0.3, saturation: 0.4 }, { temperature: 0.5, sharpen: 1 }, { temperature: -0.4 }]) {
    assert.equal(webFilter(color), coreFilter(color));
  }
});