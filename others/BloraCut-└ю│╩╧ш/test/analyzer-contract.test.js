import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANALYSIS_BUDGET, ANALYSIS_METHOD_VERSION, ANALYSIS_SCHEMA_VERSION, METRIC_DEFINITIONS, METRIC_KEYS,
  REQUIRED_METRIC_KEYS, SAMPLING_CONTRACT, metricUnits,
} from '../src/core/analyzer/contract.js';
import { EFFECT_DEFINITIONS, EFFECT_REGISTRY_VERSION, EFFECT_TYPES, effectContract } from '../src/core/analyzer/effects.js';

test('analysis contract exposes versioned metric units, ranges and sampling budget', () => {
  assert.equal(ANALYSIS_SCHEMA_VERSION, 1);
  assert.equal(ANALYSIS_METHOD_VERSION, 'rgb24-sampled-v1');
  assert.deepEqual([...METRIC_KEYS], ['brightness', 'saturation', 'contrast', 'temperature', 'sharpness', 'noise', 'sceneChange']);
  assert.deepEqual([...REQUIRED_METRIC_KEYS], ['brightness', 'saturation']);
  assert.deepEqual(Object.keys(METRIC_DEFINITIONS), [...METRIC_KEYS]);
  for (const definition of Object.values(METRIC_DEFINITIONS)) {
    assert.equal(typeof definition.unit, 'string');
    assert.ok(definition.unit.length > 0);
    assert.deepEqual(definition.range.length, 2);
    assert.ok(definition.range[0] < definition.range[1]);
  }
  assert.equal(metricUnits().brightness, METRIC_DEFINITIONS.brightness.unit);
  assert.equal(SAMPLING_CONTRACT.sampleCount, ANALYSIS_BUDGET.maxSamples);
  assert.equal(SAMPLING_CONTRACT.maxOutputBytes, ANALYSIS_BUDGET.maxOutputBytes);
  assert.ok(SAMPLING_CONTRACT.estimatedDurationSec.length > 0);
});

test('effect adapter publishes only bounded shared-catalog types', () => {
  assert.equal(EFFECT_REGISTRY_VERSION, 1);
  assert.deepEqual([...EFFECT_TYPES], ['brightnessContrast', 'saturation', 'temperatureTint', 'sharpen']);
  for (const [type, definition] of Object.entries(EFFECT_DEFINITIONS)) {
    assert.ok(definition.title.length > 0, type);
    for (const [key, spec] of Object.entries(definition.params)) {
      assert.ok(Number.isFinite(spec.min), `${type}.${key}.min`);
      assert.ok(Number.isFinite(spec.max), `${type}.${key}.max`);
      assert.ok(spec.min <= spec.default && spec.default <= spec.max, `${type}.${key}.default`);
    }
  }
  const contract = effectContract();
  assert.equal(contract.registryVersion, EFFECT_REGISTRY_VERSION);
  assert.deepEqual(Object.keys(contract.effects), [...EFFECT_TYPES]);
  assert.doesNotThrow(() => JSON.stringify(contract));
});