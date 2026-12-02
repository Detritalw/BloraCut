# 基础变速与调色模块契约（模块内部 v1）

- 负责人：`dyx`
- 状态：模块内部实现契约，不是已冻结的共享 schema v1
- 依赖：`PLANS/PLANS/dyx变速，调色.md`、`PLANS/PLANS/共享接口契约.md`
- 实现：`src/core/speed-color/*`、`src/web/lib/speed-color.js`

## 1. 边界

本契约只覆盖常量倍率、音画变速参数映射、基础画面参数与预设，以及这些参数到共享 `Clip` / `Effect` 形状的映射。

- 曲线变速、关键帧通用求值、任意滤镜图与最终编码不属于本模块。
- 所有输出必须是可序列化的结构化数据；禁止出现机器路径、URL、shell 命令或 FFmpeg 参数字符串。
- 浏览器预览只做近似呈现；正式 renderer 是否消费这些参数由统一渲染方案决定。

## 2. 常量倍率

| 字段 | 类型 | 默认值 | 合法域 | 单位 | 说明 |
|---|---|---|---|---|---|
| `rate` | number | `1` | `0.25`–`4` | 倍率 | `2` 表示两倍速，`0.5` 表示半速 |
| `type` | string | `constant` | 仅 `constant` | — | 本期只支持常量倍率 |

- `rate` 必须是有限数字；超出范围、`NaN`、`Infinity` 均拒绝，不做静默 clamp。
- 输出时长：`(sourceOutSec - sourceInSec) / rate`。
- 目标时长建议倍率：`sourceDurationSec / targetDurationSec`；推断倍率超出调用方边界时返回 `TARGET_OUTSIDE_RATE_BOUNDS`。
- 序列化保留最多 6 位小数；所有计算为纯函数，不修改输入。
- 浏览器预览使用 `video.playbackRate` 并以 `preservesPitch = true` 尽量避免变调；正式渲染若使用 FFmpeg，由受信任适配器根据音频链生成 `atempo`，不由前端拼接命令。

### 音频 atempo 链

- 单个 `atempo` 因子限制为 `0.5`–`2`。
- 目标倍率超出该区间时拆成多个因子，保持乘积近似等于目标倍率。
- 示例：`0.25 → [0.5, 0.5]`，`4 → [2, 2]`，`1.5 → [1.5]`。
- 倍率为 `1` 时音频直通，因子为 `[1]`。

## 3. 基础调色参数

| 参数 | 类型 | 默认值 | 合法域 | 说明 |
|---|---|---|---|---|
| `brightness` | number | `0` | `-1`–`1` | 亮度；`0` 为中性 |
| `contrast` | number | `0` | `-1`–`1` | 对比度；`0` 为中性 |
| `saturation` | number | `0` | `-1`–`1` | 饱和度；`0` 为中性 |
| `temperature` | number | `0` | `-1`–`1` | 色温；负值偏冷，正值偏暖 |
| `sharpen` | number | `0` | `0`–`1` | 可选轻锐化；`0` 为关闭 |

- 参数名和数值域固定；未知参数拒绝，避免拼写错误或夹带命令字段。
- `mode: "reject"`（默认）拒绝越界；`mode: "clamp"` 仅用于显式要求吸附到边界的调用方，并返回被调整的字段。
- 五个参数全为默认值时视为“无调色”；保存时移除 `basic-color` effect，而不是写入中性效果。

### Effect 映射

基础调色只生成一个受控 effect：

```json
{
  "effectId": "basic-color",
  "type": "basicColor",
  "params": {
    "brightness": 0.1,
    "contrast": 0,
    "saturation": 0.15,
    "temperature": -0.05,
    "sharpen": 0
  }
}
```

- `effectId` 固定为 `basic-color`，同一片段最多一个基础调色 effect。
- 本期不允许在 `basicColor` 上携带 `keyframes`；关键帧表达归高级特效组。
- 该 type 是基础调色模块提出的受控注册项，最终注册表命名仍需与特效组/总负责人评审。

## 4. 时间线操作

所有操作经现有 `POST /api/projects/:projectId/operations` 提交，并带 `baseRevision`；成功后 revision 加一、写入审计日志、可撤销/重做。

### `clip.speed.set`

```json
{
  "op": "clip.speed.set",
  "clipId": "clip_…",
  "speed": { "type": "constant", "rate": 1.5 }
}
```

- 只修改指定片段的 `speed`；片段起点不变，输出时长随倍率变化。
- 不自动移动后续片段；重叠/空隙仍由时间线现有语义处理。

### `effect.set`

```json
{
  "op": "effect.set",
  "clipId": "clip_…",
  "effect": {
    "effectId": "basic-color",
    "type": "basicColor",
    "params": { "brightness": 0.1, "contrast": 0, "saturation": 0.15, "temperature": -0.05, "sharpen": 0 }
  }
}
```

- 按 `effectId` upsert；同一片段不会产生重复基础调色 effect。
- 只接受已注册的基础调色 type；未知 type、未知参数、`keyframes`、路径/命令字符串拒绝。

### `effect.remove`

```json
{ "op": "effect.remove", "clipId": "clip_…", "effectId": "basic-color" }
```

- 移除指定 effect；不存在时保持幂等成功。

## 5. 错误语义

| 错误码 | 触发条件 |
|---|---|
| `INVALID_SPEED` | 缺少 `clipId`、`speed.type` 非 `constant`、`rate` 非有限数或超出 `0.25`–`4` |
| `INVALID_EFFECT` | 缺少/无效 `clipId`、effect 形状、未知 type 或 `effectId` |
| `INVALID_EFFECT_PARAMETER` | 调色参数缺失、未知、非有限数或越界（`reject` 模式） |
| `CLIP_NOT_FOUND` | 操作引用的片段不存在 |
| `INVALID_TIMELINE_POSITION` | 变速后片段结束时间不可持久化 |
| `INVALID_OPERATION` | 操作不在白名单或请求形状无效 |
| `REVISION_CONFLICT` | `baseRevision` 与当前 revision 不一致 |
| `REVISION_EXHAUSTED` | revision 达到可持久化上限 |

失败操作不改变 timeline、history、redoStack、revision 或 auditLog。

## 6. 预览与导出边界

- 浏览器预览接受常量倍率和 `basicColor` effect；其他 effect 仍显示为不支持。
- 基础调色预览使用 CSS filter 近似亮度/对比度/饱和度/色温/锐化，不是最终像素结果。
- 现有 renderer PoC 继续拒绝非 `1×` 或带 effect 的片段；导出界面的用户提示应保持“暂不支持”。
- 正式 renderer 接入时只消费这些结构化参数，不得让浏览器/Agent 传入命令文本。

## 7. 验证

- 纯函数单测覆盖倍率上下限、目标时长越界、atempo 链边界、参数 clamp/reject、未知参数、输入不变性和确定性。
- 时间线单测覆盖两个操作的 revision/audit/undo/redo、非法输入原子失败和持久化校验。
- HTTP 契约测试覆盖 operation 白名单与错误码。
- 浏览器纯逻辑测试覆盖序列校验、source-time 映射、CSS 近似 filter 和控件参数表同步。