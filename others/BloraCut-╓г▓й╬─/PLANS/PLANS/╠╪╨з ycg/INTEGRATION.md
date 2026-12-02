# 高级特效原型集成说明

- 依据：`ycg.md`；本文描述当前代码原型，不是已冻结的共享 Effect/Keyframe schema。
- 日期：2026-12-02
- 状态：P4 增量原型。共享 renderer 尚未支持效果，所有效果能力标记为“预览原型 / 不可导出”。

## 1. 代码边界

- 纯逻辑：`src/core/group-prototypes/keyframes.js`、`effect-catalog.js`、`effect-registry.js`、`effects.js`、`effect-panel.js`；不依赖 DOM、HTTP、存储或 renderer。
- 只读 API：`POST /api/prototypes/:functionName`，请求 `{ "input": ... }` 或 `{ "args": [...] }`；不写 Project/Timeline/revision/audit。
- 不承担：第二套项目/时间线 schema、素材存储、独立服务/端口、最终导出、WebGL/Canvas 渲染实现。
- 基础常量变速与基础调色仍归变速/调色组；本模块只做效果参数、关键帧与曲线求值。

## 2. 当前数据形状（草案，时间单位未冻结）

```jsonc
{
  "effectId": "fx_1",              // 项目内稳定唯一 id
  "type": "opacity",               // 受控注册表 type
  "version": 1,
  "enabled": true,
  "params": { "opacity": 0.8 },     // 缺省参数由 registry default 补齐
  "keyframes": {
    "opacity": [
      { "time": 0, "value": 0, "easing": { "type": "linear" } },
      { "time": 2, "value": 1, "easing": { "type": "cubicBezier", "x1": 0.42, "y1": 0, "x2": 0.58, "y2": 1 } }
    ]
  },
  "quality": "preview",            // 可选 preview | high
  "label": "可选显示名",
  "inputs": { "lut": "resource_key" }
}
```

- `time` 是 opaque demo unit，不代表秒或帧；共享时间基冻结后由适配层转换。
- 关键帧 `time` 严格递增，`value` 必须有限且在参数 schema 的 `min/max` 内。
- 只有 `animatable: true` 的 `number` 参数允许关键帧；vec2/color 等暂不支持动画。
- 未知参数 key 拒绝；未知实例顶层字段忽略；未知必须字段拒绝。

## 3. 公开函数

| 函数 | 用途 |
|---|---|
| `listEffectDefinitions()` / `getEffectDefinition(type)` | 读取受控注册表；返回冻结定义 |
| `validateEffectDefinition` / `validateEffectRegistry` | 定义级 schema 与唯一性校验 |
| `validateEffectInstance(instance)` | 严格校验实例；越界参数报错 |
| `normalizeEffectInstance(instance)` | 补默认值并把越界数值夹取到 schema 范围 |
| `evaluateEffectParams(instance, time)` | 求值所有参数；返回 `values` 与实际参与动画的 `animated` 列表 |
| `evaluateEffectStack(instances, time)` | 按栈顺序求值；拒绝重复 `effectId` |
| `describeEffectPanel(type, { instance, time })` | 生成 UI 只读面板描述符（分组、控件、单位、范围、当前/求值） |
| `migrateEffectInstance(instance)` | v0 → v1 实例迁移，幂等；未知版本拒绝 |
| `validateKeyframes` / `evaluateKeyframes` | linear / hold / cubicBezier 求值、边界夹取 |
| `evaluateCurveMapping` | 单调曲线映射（linear / monotoneCubic），拒绝非单调输出 |

错误沿用原型返回形状 `{ ok: false, error: { code, message }, ...context }`；主要 code：
`UNKNOWN_EFFECT_TYPE`、`UNKNOWN_EFFECT_PARAM`、`INVALID_EFFECT_PARAM`、`NON_ANIMATABLE_PARAM`、
`INVALID_EFFECT_KEYFRAMES`、`MISSING_EFFECT_ID`、`UNSUPPORTED_EFFECT_VERSION`、
`DUPLICATE_EFFECT_ID`、`INVALID_EFFECT_STACK`、`INVALID_CURVE`、`TIME_OUTSIDE_KEYFRAMES`。

## 4. 能力与导出标记

- 当前 6 个示例定义（opacity、gaussianBlur、transform2D、vignette、grain、crossDissolve）均为
  `capabilities: { preview: "prototype", export: "unsupported" }`。
- 面板描述符同时提供 `exportable: false`；UI 不得把效果显示为可导出，直到共享 renderer 明确支持并在
  registry 中把 `export` 改为 `supported`。
- `grain` 标记 `deterministic: true`；renderer 接入时必须使用 `(frame, seed)` 确定性随机，禁止 `Math.random`。
- 预览与导出能力差异必须在 UI 明示；不能用“Chrome 演示可用”代替浏览器兼容验收。

## 5. 工作台 PoC 与接入方式

- 当前演示位于 Agent 面板「高级特效注册表/面板 PoC」：选择效果类型、输入求值时间，调用只读 API 查看
  面板描述符、关键帧参数结果与 v0 实例迁移结果。
- 控件使用原生 `select`/`input`/`button` 与 `aria-live` 输出；无动效，满足 reduced-motion 与键盘可操作。
- 正式接入时：

1. 由主应用从 registry 读取或快照 `describeEffectPanel` 结果；
2. 按 `groups[].params[].control` 渲染控件，使用 `min/max/step/unit/options`；
3. 修改走主应用已批准的 operation/命令通道，效果模块不直接写 Project；
4. 对 `animated` 参数显示关键帧入口，并显示 `evaluated` 值；
5. 对 `exportable: false` 明确标注“仅预览原型，暂不可导出”。

## 6. 待总负责人/集成 owner 决定

- 共享时间基：秒、帧 tick 还是有理数帧率；关键帧 `time` 的最终单位。
- EffectInstance/Keyframe 字段是否按本草案冻结，以及 `effectId` 与 clip/effect 的归属。
- 首批 Agent operation 白名单中的 `effect.set`/关键帧操作形状与用户确认点。
- 共享 renderer 对每个效果的 preview/export 能力、成本预算与降级策略。
- vec2/color 动画、转场 duration、遮罩/混合的后续 schema 扩展。

## 7. 验证

```sh
node --test test/prototype-keyframes.test.js test/prototype-effects.test.js
node --test test/prototype-routes.test.js test/prototype-demos.test.js
```

Windows DSH 沙箱下 `node --test` 默认的进程隔离会因命名管道限制报 `spawn EPERM`；本机可用
`node --test --test-isolation=none ...` 运行同类测试。CI/正常开发环境仍使用 `npm test`。