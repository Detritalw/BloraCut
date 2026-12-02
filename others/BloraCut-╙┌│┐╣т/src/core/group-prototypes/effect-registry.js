// Controlled effect registry proposal for the advanced-effects group.
// Draft only: shared Effect/Keyframe schema is not frozen and this registry
// does not claim renderer support beyond the declared capability flags.
export const EFFECT_KEYFRAME_SUPPORT = {
  timeUnit: 'opaque numeric prototype unit',
  interpolation: ['linear', 'hold', 'cubicBezier'],
};

export const EFFECT_REGISTRY = {
  schemaVersion: 1,
  effects: [
    {
      type: 'vignette', version: 1, title: '暗角', category: 'stylize',
      description: 'Stylize prototype descriptor; preview capability only.',
      capabilities: { preview: true, export: false }, deterministic: true,
      params: [
        { key: 'amount', type: 'number', title: '强度', unit: '', min: 0, max: 1, step: 0.01, default: 0.5, animatable: true },
        { key: 'softness', type: 'number', title: '柔和度', unit: '', min: 0, max: 1, step: 0.01, default: 0.5, animatable: true },
        { key: 'roundness', type: 'number', title: '圆度', unit: '', min: 0, max: 1, step: 0.01, default: 0.5, animatable: false },
      ],
    },
    {
      type: 'pixelate', version: 1, title: '像素化', category: 'distort',
      description: 'Distort prototype descriptor; preview capability only.',
      capabilities: { preview: true, export: false }, deterministic: true,
      params: [
        { key: 'cellSize', type: 'number', title: '像素块尺寸', unit: 'px', min: 2, max: 200, step: 1, default: 10, animatable: true },
      ],
    },
    {
      type: 'grain', version: 1, title: '胶片颗粒', category: 'stylize',
      description: 'Deterministic grain prototype; no renderer capability is claimed.',
      capabilities: { preview: false, export: false }, deterministic: true,
      params: [
        { key: 'amount', type: 'number', title: '强度', unit: '', min: 0, max: 1, step: 0.01, default: 0.3, animatable: true },
        { key: 'size', type: 'number', title: '颗粒尺寸', unit: 'px', min: 0.5, max: 4, step: 0.1, default: 1, animatable: false },
        { key: 'seed', type: 'number', title: '随机种子', unit: '', min: 0, max: 9999, step: 1, default: 0, animatable: false },
      ],
    },
    {
      type: 'textFade', version: 1, title: '文字淡入动画', category: 'text',
      description: 'Text animation prototype; the renderer is not integrated yet.',
      capabilities: { preview: false, export: false }, deterministic: true,
      params: [
        { key: 'opacity', type: 'number', title: '不透明度', unit: '', min: 0, max: 1, step: 0.01, default: 1, animatable: true },
        { key: 'offsetY', type: 'number', title: '纵向位移', unit: 'px', min: -100, max: 100, step: 1, default: 0, animatable: true },
        { key: 'hold', type: 'boolean', title: '保持首帧', default: false, animatable: false },
      ],
    },
    {
      type: 'crossDissolve', version: 1, title: '交叉溶解', category: 'transition', progressKey: 'progress',
      description: 'Two-input transition prototype; progress is supplied by the timeline.',
      capabilities: { preview: true, export: false }, deterministic: true,
      params: [
        { key: 'progress', type: 'number', title: '进度', unit: '', min: 0, max: 1, step: 0.01, default: 0, animatable: false },
        {
          key: 'easing', type: 'enum', title: '缓动', default: 'easeInOut', animatable: false,
          options: [{ value: 'linear', label: '线性' }, { value: 'easeIn', label: '缓入' }, { value: 'easeOut', label: '缓出' }, { value: 'easeInOut', label: '缓入缓出' }],
        },
      ],
    },
    {
      type: 'wipe', version: 1, title: '方向擦除', category: 'transition', progressKey: 'progress',
      description: 'Directional wipe prototype; no preview/export capability is claimed.',
      capabilities: { preview: false, export: false }, deterministic: true,
      params: [
        { key: 'progress', type: 'number', title: '进度', unit: '', min: 0, max: 1, step: 0.01, default: 0, animatable: false },
        {
          key: 'direction', type: 'enum', title: '方向', default: 'left', animatable: false,
          options: [{ value: 'left', label: '向左' }, { value: 'right', label: '向右' }, { value: 'up', label: '向上' }, { value: 'down', label: '向下' }],
        },
        { key: 'softness', type: 'number', title: '边缘柔和度', unit: '', min: 0, max: 1, step: 0.01, default: 0.05, animatable: true },
      ],
    },
  ],
};
