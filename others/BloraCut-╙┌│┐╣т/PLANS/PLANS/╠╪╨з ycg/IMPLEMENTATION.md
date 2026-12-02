# 高级特效模块实现说明（ycg）

- 对应计划：[`ycg.md`](./ycg.md)
- 状态：首期 A/B 的前置纯逻辑 PoC；共享 `Effect`/`Keyframe` schema 仍未冻结
- 边界：不新建 Project/Timeline/Job 数据源，不接入正式 renderer/导出，不执行任意 shader/脚本

## 1. 本期交付

| 交付 | 位置 |
|---|---|
| 受控效果注册表提案（效果 ID、参数 schema、单位、范围、默认值、关键帧属性、预览/导出能力） | `src/core/group-prototypes/effect-registry.js` |
| 注册表/定义/参数校验，效果描述符导出 | `src/core/group-prototypes/effect-schema.js` |
| 效果实例默认值填充、参数求值、效果栈确定性、能力降级 | `src/core/group-prototypes/effects.js` |
| 旧效果数据迁移（`schemaVersion 0 → 1`，`frame → time`） | `src/core/group-prototypes/effect-migration.js` |
| 关键帧缓动、曲线映射校验 | `src/core/group-prototypes/keyframes.js` |
| 只读实验 API 与工作台 PoC 控件 | `src/api/routes/prototypes.js`、`src/web/analysis/prototype-demos.js`、`src/web/panels/agent.html` |
| 测试 | `test/prototype-effects.test.js`、`test/prototype-keyframes.test.js`、`test/prototype-routes.test.js`、`test/prototype-demos.test.js` |

兼容 facade `src/core/group-prototypes.js` 显式导出上述纯函数，供后续主应用直接复用；实现模块之间为单向依赖，不依赖 DOM、HTTP 或浏览器存储。

## 2. 受控效果注册表

注册表是“提案”，不是共享 schema 的冻结版本。效果 ID 即定义中的 `type`，实例通过 `{ effectId, type, version, enabled, params, label? }` 引用；未在注册表声明的 `type` 或参数键一律拒绝。

```json
{
  "schemaVersion": 1,
  "effects": [
    {
      "type": "vignette",
      "version": 1,
      "title": "暗角",
      "category": "stylize",
      "capabilities": { "preview": true, "export": false },
      "deterministic": true,
      "params": [
        {
          "key": "amount",
          "type": "number",
          "title": "强度",
          "unit": "",
          "min": 0,
          "max": 1,
          "step": 0.01,
          "default": 0.5,
          "animatable": true
        }
      ]
    }
  ]
}
```

约束：

- `type` 为该注册表内的稳定效果 ID；`version` 为定义版本，实例版本不一致时要求迁移而不是静默套用。
- `params` 至少一项且 `key` 唯一；只有 `number` 参数可 `animatable`。
- `number` 参数必须给出有限 `min/max/default`，`default` 必须落在范围内；`step` 必须为正。
- `enum` 参数必须有非空 `options`，默认值必须是其中一个选项。
- `unit` 仅允许受控集合：`""`、`%`、`px`、`s`、`°`、`opaque`。
- 只有 `category: "transition"` 可声明 `progressKey`，且必须指向已声明参数；`inputCount`/shader/ffmpeg 命令等执行细节不在本注册表接受。
- `capabilities.preview` / `capabilities.export` 必须是布尔值；当前所有效果都未获得共享 renderer 的导出血缘，`export` 均为 `false`。

当前提案包含：`vignette`、`pixelate`、`grain`、`textFade`、`crossDissolve`、`wipe`。基础常量变速与基础调色仍归变速组；本注册表只覆盖高级效果表达。`grain` 的随机性必须由固定 seed/帧决定，不使用 `Math.random`。

## 3. 反例与拒绝码

以下输入必须被拒绝，API 返回 `ok: false` 的业务错误而不是崩溃：

| 反例 | 错误码 |
|---|---|
| 注册表重复 `type` | `DUPLICATE_EFFECT_TYPE` |
| 参数默认值越界 / 单位不在白名单 / 未知参数字段 | `INVALID_EFFECT_PARAM` |
| 定义出现 shader、命令等未受控字段 | `INVALID_EFFECT_DEFINITION` |
| 未知效果 ID | `UNKNOWN_EFFECT` |
| 实例版本与定义版本不一致 | `EFFECT_VERSION_MISMATCH` |
| 未声明参数键 | `UNKNOWN_EFFECT_PARAM` |
| 数值 `NaN`/非数字 | `INVALID_PARAM_VALUE` |
| 数值越过 `min/max` | `PARAM_OUT_OF_RANGE` |
| 非动画参数携带关键帧 | `NON_ANIMATABLE_PARAM` |
| 关键帧时间重复/逆序 | `NON_MONOTONIC_KEYFRAMES` |
| 缓动类型或 bezier 控制点非法 | `INVALID_EASING` |
| 迁移输入版本未知 | `UNSUPPORTED_EFFECT_SCHEMA` |
| 迁移后仍有未受控字段 | `UNKNOWN_EFFECT_FIELD` |

## 4. 关键帧、求值与曲线

- 关键帧时间使用不透明 prototype 数值单位（opaque numeric prototype unit），当前不代表秒或帧；共享时间单位冻结前不得在产品文案中暗示。
- 关键帧必须严格递增；求值在首尾外使用 `clamp`（或显式 `error`），与既有原型保持一致。
- 支持缓动：`linear`、`hold`、`cubicBezier`。`cubicBezier` 的 `x1/x2` 必须位于 `[0,1]`，求解失败回退线性；`hold` 在下一关键帧时间点返回下一值。
- 动画参数结构为 `{ value, keyframes[] }`；`keyframes` 为空时使用静态 `value`。非动画参数只接受静态值。
- 曲线映射至少两个点，时间严格递增且输出值严格递增；用于曲线变速 / 映射时先校验再求值。
- 求值函数不修改输入；相同输入重复调用结果深度相等（确定性）。

## 5. 能力降级与预览/导出一致性

`resolveEffectCapabilities(instances, target)` 对 `preview` 或 `export` 返回：

```json
{
  "target": "export",
  "supported": [],
  "degraded": [
    { "effectId": "fx_1", "type": "vignette", "reason": "UNSUPPORTED_CAPABILITY" }
  ]
}
```

规则：

1. 共享 renderer 未明确支持的效果不得显示为“可导出”；当前只有 `vignette`、`pixelate`、`crossDissolve` 声明了预览能力，导出全部降级。
2. 禁用实例在预览/导出能力解析中标记 `reason: "DISABLED"`。
3. 降级按实例顺序稳定输出，不能因 UI 刷新改变结果。
4. 效果只有在共享 renderer 接入并通过验收后，才可将 `capabilities` 改为 `true`；预览与导出能力差异必须在面板和导出入口都清晰标记。

## 6. 迁移

`migrateEffectsDocument(document)` 接受 `schemaVersion: 0` 的旧数据并迁移到 1：

```json
{
  "schemaVersion": 0,
  "effects": [
    {
      "type": "vignette",
      "params": {
        "amount": {
          "value": 0,
          "keyframes": [{ "frame": 0, "value": 0 }, { "frame": 10, "value": 1 }]
        }
      }
    }
  ]
}
```

迁移会：

- 为缺失的 `effectId` 生成确定性的 `fx_<index>`；
- 从注册表补齐 `version`、`enabled` 与缺失参数默认值；
- 将旧 `frame` 字段转为 `time`；
- 校验迁移结果，失败时不返回半迁移数据；
- 对已是 `schemaVersion: 1` 的文档只做规范化，重复迁移结果不变（幂等）。

## 7. 工作台集成说明

本期在 Agent 面板的“功能组纯逻辑 PoC”区域提供最小效果栈控件：选择效果、输入参数与求值时间，调用 `POST /api/prototypes/evaluateEffectStack`，展示参数求值与导出能力降级。它只读，不写 Project/Timeline/revision。

后续正式效果面板应遵守：

- **数据来源**：只消费注册表描述符与实例数据，不复制第二套 Project/Effect schema。
- **键盘可操作**：所有参数控件可用 Tab/方向键/Enter 操作；不要用纯 canvas 绘制唯一交互入口。
- **reduced-motion**：预览过渡遵循 `prefers-reduced-motion`；关闭动效时保留数值反馈和状态文本。
- **晶液降级**：玻璃材质只用于控制层；弱 GPU/无折射时回退普通模糊/实色，不影响参数可读性。
- **能力标记**：每个效果显示“仅预览 / 可导出 / 不支持”状态，并提供不可用原因；不能把预览可用伪装为可导出。
- **预览/导出一致性**：渲染路径与导出路径共用同一注册表与求值逻辑；随机效果由固定 seed/帧确定。

## 8. 验证

```sh
node test/prototype-effects.test.js
node test/prototype-keyframes.test.js
node test/prototype-routes.test.js
node test/prototype-demos.test.js
node test/module-boundaries.test.js
node test/source-dependency-graph.test.js
node test/module-map-coverage.test.js
node test/source-map-coverage.test.js
```

在无 npm 的受限环境可直接使用 Node 可执行文件；完整门禁仍为 `npm run validate`。本机沙箱下 `symlink`/子进程 pipe 相关既有测试可能因环境权限失败，不属于本模块回归。

## 9. 未决项

- 共享 `Effect`/`Keyframe` schema 的字段命名、时间单位与版本冻结。
- 共享 renderer 的效果清单、预览/导出能力与性能预算。
- 正式面板的控件描述符、撤销/重做命令接口与可访问性验收。
- 转场进度、文字资源、遮罩/混合与节拍音频语义的跨组契约。
