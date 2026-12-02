# 画面分析与滤镜建议契约（李呈翔模块）

- 版本：`analysisSchemaVersion: 1`、`recommendation.schemaVersion: 1`
- 状态：模块内实现契约；共享 Project/Effect schema 仍以 `PLANS/PLANS/共享接口契约.md` 为准
- 代码入口：`src/core/analyzer.js`、`src/core/analyzer/{contract,metrics,sampling,recommendation,effects,frame-extractor,errors}.js`
- 测试：`test/analyzer*.test.js`、`test/analysis-*.test.js`

## 1. 职责与边界

负责：按稳定 `assetId` 读取已登记视频，抽样计算画面指标，输出确定性、可解释、可审核的滤镜/调色建议；建议复用共享 `Effect` 形状，不写时间线、不创建 revision、不启动渲染。

不负责：上传/素材库/项目存储/Job 队列/UI 主布局/最终编码；不输出 FFmpeg 命令、绝对路径、任意 URL、shader 或脚本字符串。渲染命令只能由受信任渲染适配器根据结构化参数生成。

## 2. 输入与输出

输入：主服务已经解析并授权的 Asset 记录（`assetId`、`kind`、`storageName`、`durationSec`、可选 `frameRate`），以及可取消的 `AbortSignal`。媒体路径只在 Analyzer/Media service 内部出现，结果不包含路径。

输出（可序列化）：

```json
{
  "schemaVersion": 1,
  "methodVersion": "rgb24-sampled-v1",
  "sampleCount": 5,
  "sampleFrameIndexes": [1, 2, 3, 4, 5],
  "sampleTimesSec": [0.5, 1, 1.5, 2, 2.5],
  "samplingFrameRate": 2,
  "samplingTimeBasis": "asset nominal frame rate; VFR may differ",
  "frameSize": { "width": 160, "height": 90 },
  "metrics": {
    "brightness": 0.2,
    "saturation": 0.1,
    "contrast": 0.9,
    "temperature": 0.7,
    "sharpness": 0.02,
    "noise": 0.9,
    "sceneChange": 0.4
  },
  "metricUnits": { "brightness": "Rec.709 luma, normalized 0–1" },
  "sceneChangeCount": 1,
  "sceneChanges": [{ "fromSample": 0, "toSample": 1, "atSec": 1, "delta": 1 }],
  "validation": { "complete": true, "missing": [], "invalid": [] },
  "recommendation": {
    "schemaVersion": 1,
    "actionable": true,
    "presetId": "low-light-lift",
    "structuredEffect": {
      "effectId": "eff_brightnessContrast",
      "type": "brightnessContrast",
      "params": { "brightness": 0.108, "contrast": -0.098, "pivot": 0.5 },
      "keyframes": []
    },
    "structuredEffects": [],
    "reasons": ["亮度代理 0.20 低于阈值 0.32，建议小幅提升亮度。"],
    "confidence": 0.43,
    "thresholds": {},
    "limitations": []
  },
  "analysisBudget": {},
  "limitations": []
}
```

`metrics` 为扁平数值，单位/范围由 `contract.js` 的 `METRIC_DEFINITIONS` 唯一声明。`structuredEffect` 是主要效果（兼容计划中的单效果形状），`structuredEffects` 是本次全部建议效果；两者都使用共享 `Effect` 形状 `{effectId, type, params, keyframes}`。建议不是 EditProposal，也不直接写入 `clip.effects`。

## 3. 指标定义

| key | 定义 | 单位/范围 | 采样层级 | 已知限制 |
|---|---|---|---|---|
| `brightness` | 每像素 Rec.709 luma 的平均值 | 0–1 | 每帧后取中位数 | gamma 编码域代理，不等同感知亮度 |
| `saturation` | 每像素 HSV `(max-min)/max` 的平均值 | 0–1 | 每帧后取中位数 | 低饱和/黑白画面稳定，肤色与感知饱和度有限 |
| `contrast` | luma 标准差 / 0.5 | 0–1 | 每帧后取中位数 | 纯色画面为 0；不区分局部/全局对比 |
| `temperature` | 每像素 `(R−B)/(R+B)` 的平均值 | −1 冷 … +1 暖 | 每帧后取中位数 | 受红/蓝物体等画面内容干扰，仅作偏色代理 |
| `sharpness` | 相邻 luma 梯度均值 / 0.5 | 0–1 | 每帧后取中位数 | 运动、压缩与纹理都会影响，不等同对焦质量 |
| `noise` | 平坦区域 luma 与 3×3 均值残差 / 0.1 | 0–1 | 每帧后取中位数 | 仅空间代理，不估计时域传感器噪声 |
| `sceneChange` | 相邻抽样帧 16×9 luma 签名平均绝对差的最大值 | 0–1 | 跨抽样帧 | 只覆盖最多 5 个等距抽样，短场景会漏检 |

必需指标为 `brightness`、`saturation`。其余指标缺失或无效时不会阻塞建议，但不会参与对应规则；未知字段、`NaN`、`Infinity`、越界值会进入 `validation.invalid`。

## 4. 采样与成本

- 最多 5 帧，按素材名义帧率选择等距帧索引；帧率不可用时回退到约 1 fps 的帧索引。
- 每帧经 FFmpeg `scale` + `pad` 到 160×90 RGB24；stdout 上限严格为 `5 × 160 × 90 × 3 = 216,000` 字节。
- 单次分析只启动一个受限 FFmpeg 进程；默认超时 20 s，最大素材时长 3600 s，默认并发 1。
- 典型本地分析耗时约 0.3–2 s（FFmpeg 启动占主要部分），最坏由超时上限约束；不做全片逐帧分析。
- 资源限制、采样策略和预算在 `contract.js` 中集中声明；测试固定这些边界，避免 UI/Job 各自估算。

## 5. 建议分类与效果参数域

分类是纯函数：相同输入和阈值必须产生完全相同、可序列化的结果。规则按固定顺序求值，多个问题可合并为多个效果；`presetId` 取首个匹配规则，`presetIds` 保留全部匹配。

| presetId | 触发条件（默认阈值） | 建议效果 |
|---|---|---|
| `low-light-lift` | `brightness < 0.32` | `brightnessContrast.brightness = +0.04…0.25` |
| `overexposed-soften` | `brightness > 0.75` | `brightnessContrast.brightness = −0.25…−0.04` |
| `vivid-boost` | `saturation < 0.22` | `saturation.amount = +0.05…0.35` |
| `desaturate` | `saturation > 0.82` | `saturation.amount = −0.35…−0.05` |
| `contrast-lift` | `contrast < 0.16` | `brightnessContrast.contrast = +0.05…0.25` |
| `contrast-soften` | `contrast > 0.76` | `brightnessContrast.contrast = −0.25…−0.05` |
| `warm-cast-neutralize` | `temperature > 0.30` | `temperatureTint.temperature = −0.35…−0.08` |
| `cool-cast-neutralize` | `temperature < −0.30` | `temperatureTint.temperature = +0.08…0.35` |
| `clarity-boost` | `sharpness < 0.12` 且 `contrast ≥ 0.08` | `sharpen.amount = 0.5…1.2`，`radius = 1` |
| `manual-review` | 噪点偏高（`noise ≥ 0.45`）但没有可映射效果 | 仅理由，不产生效果 |
| `no-change` | 无规则命中 | 无效果 |
| `insufficient-metrics` | 必需指标缺失/无效 | 无效果，`actionable=false` |

效果参数域（写入前 clamp；未知类型/字段拒绝）：

| type | 参数 | 范围 | 默认 |
|---|---|---|---|
| `brightnessContrast` | `brightness` / `contrast` / `pivot` | [−1,1] / [−1,1] / [0,1] | 0 / 0 / 0.5 |
| `saturation` | `amount` / `vibrance` | [−1,1] / [−1,1] | 0 / 0 |
| `temperatureTint` | `temperature` / `tint` | [−1,1] / [−1,1] | 0 / 0 |
| `sharpen` | `amount` / `radius` | [0,3] / [0.5,5] | 0.5 / 1 |

饱和度、低对比、色温和清晰度规则还要求画面有可见细节：`contrast ≥ minDetailContrast (0.02)` 且 `sharpness ≥ minDetailSharpness (0.01)`；指标缺失时视为可用，指标存在但低于门槛时跳过，避免对纯黑/纯白/纯色帧给出无效建议。这些 type/参数取自特效组的 `CATALOG.md` 色彩与锐化条目，不新增第二套滤镜 schema。阈值可通过 `createAnalyzer({ thresholds })` 覆盖；非法阈值在构造时抛 `TypeError`。

## 6. 错误语义

| code | HTTP | 触发 |
|---|---|---|
| `UNSUPPORTED_ASSET` | 415 | 非视频、无存储名、时长无效或超过上限 |
| `ASSET_UNAVAILABLE` | 404 | 媒体服务无法打开已登记素材 |
| `ANALYSIS_CANCELLED` | 409 | 调用方取消或执行中中断 |
| `INCOMPLETE_SAMPLES` | 422 | 输出帧数不足或字节不完整 |
| `ANALYSIS_FAILED` | 422 | 媒体无法解码/损坏 |
| `ANALYSIS_TIMEOUT` | 408 | 超过分析超时 |
| `ANALYSIS_OUTPUT_LIMIT` | 422 | stdout 超过固定上限 |
| `ANALYZER_START_FAILED` | 503 | FFmpeg 无法启动 |
| `ANALYSIS_BUSY` | 429 | 达到分析并发上限 |

错误信息不包含媒体绝对路径、FFmpeg 参数或 stderr 原文。

## 7. 审核、撤销与 revision

- 分析完成只创建 `advisories[]` 记录（`sourceJobId`、`assetId`、`baseRevision`、`methodVersion`、建议快照）；不写 timeline，不改 revision。
- 用户 accept 当前只表示“确认查看建议”（`applied: false`），revision、timeline、history 均不变；reject 同样不改变项目。
- `baseRevision` 过期时建议标记 `stale`，不接受写入；后续若要真正预览/应用，应由主集成模块生成可撤销 `Effect`/`EditProposal`，并在用户确认后走唯一 revision 事务。
- Agent 只能通过统一 analyze Job 请求建议，不能绕过用户确认直接套用。

## 8. 版本与验收

- `schemaVersion`/`recommendation.schemaVersion` 为 1；未知必需字段应拒绝，破坏性变更需迁移函数与夹具测试。
- `node:test` 覆盖：指标公式、边界阈值、参数 clamp、非法/缺失指标、未知指标、schema 版本、Effect 形状、路径/命令不外泄、advisory 不改变 revision。
- 真实样片验收：使用 3 秒合成短视频验证亮度/饱和度/色偏方向；使用损坏文件验证失败语义。FFmpeg 缺失时相关用例显式 skip，不把跳过计作通过。
- 当前是技术代理与确定性建议，不承诺“任意常见格式都准确”，也不做复杂场景理解、前后对比渲染或自动全片风格。