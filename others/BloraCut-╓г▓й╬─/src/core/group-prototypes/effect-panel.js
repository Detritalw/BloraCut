import { failure } from './shared.js';
import { getEffectDefinition, cloneParamValue } from './effect-registry.js';
import { normalizeEffectInstance, evaluateEffectParams } from './effects.js';

const DEFAULT_CONTROLS = { number: 'slider', boolean: 'toggle', enum: 'select', color: 'colorPicker', vec2: 'vec2' };

function panelEntry(schema, definition, normalized, evaluated) {
  const entry = {
    key: schema.key,
    type: schema.type,
    title: schema.title,
    default: cloneParamValue(schema.default),
    animatable: schema.animatable,
    control: schema.ui?.control ?? DEFAULT_CONTROLS[schema.type] ?? 'textField',
  };
  for (const field of ['min', 'max', 'step', 'unit', 'options']) {
    if (schema[field] === undefined) continue;
    entry[field] = field === 'options' ? schema.options.map((option) => ({ ...option })) : schema[field];
  }
  entry.value = normalized?.instance.params[schema.key] ?? cloneParamValue(schema.default);
  if (evaluated?.animated.includes(schema.key)) entry.evaluated = evaluated.values[schema.key];
  entry.group = schema.ui?.group ?? definition.title;
  return entry;
}

export function describeEffectPanel(type, { instance, time = 0 } = {}) {
  const definition = getEffectDefinition(type);
  if (!definition) return { ...failure('UNKNOWN_EFFECT_TYPE', 'Effect type is not registered.'), effectType: type };
  const normalized = instance === undefined ? null : normalizeEffectInstance(instance);
  if (normalized && !normalized.ok) return normalized;
  const evaluated = instance === undefined ? null : evaluateEffectParams(instance, time, { clamp: true });
  if (evaluated && !evaluated.ok) return evaluated;
  const groups = [];
  const groupsByTitle = new Map();
  for (const schema of definition.params) {
    const entry = panelEntry(schema, definition, normalized, evaluated);
    if (!groupsByTitle.has(entry.group)) {
      const group = { title: entry.group, params: [] };
      groupsByTitle.set(entry.group, group);
      groups.push(group);
    }
    groupsByTitle.get(entry.group).params.push(entry);
    delete entry.group;
  }
  return {
    ok: true,
    panel: {
      effectType: definition.type,
      title: definition.title,
      category: definition.category,
      description: definition.description,
      capabilities: { ...definition.capabilities },
      costHint: `${definition.cost.tier} · ${definition.cost.baseMs1080p} ms/1080p (prototype budget)`,
      supportsDuration: definition.inputCount === 2,
      exportable: definition.capabilities.export === 'supported',
      deterministic: definition.deterministic === true,
      groups,
    },
  };
}