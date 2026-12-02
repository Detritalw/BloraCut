# 特效子系统 · 数据与接口契约

| 项 | 内容 |
|---|---|
| 文档版本 | v1.0（2026-11-25），**M0 结束前必须与时间线/解码/UI 组签字确认** |
| 稳定性 | 标注 `[稳定]` 的字段一期不可破坏性变更；`[草案]` 可变 |
| 关联 | [PLAN.md](./PLAN.md) · [CATALOG.md](./CATALOG.md) · [effects.schema.json](./effects.schema.json) |

本文档是跨组唯一真值来源。任何破坏性变更走 PR + 双方 review + `schemaVersion` 升级 + 迁移函数。

---

## 0. 约定

- **时间**：一切时间以**整数帧号** `frame` 表示（相对项目起点），`FrameRate` 为有理数 `{num, den}`（如 `{30000, 1001}`）。秒仅用于显示。帧号 → 秒：`frame * den / num`。
- **颜色**：序列化时一律 `#RRGGBBAA` 字符串；线性/非线性转换在渲染层完成，数据层不关心。
- **单位**：角度用**度**；位置/缩放无量纲（相对画布比例）；模糊半径用**像素**（相对项目分辨率）。
- **坐标**：归一化 `[0,1]`，原点左上，y 向下。遮罩控制点使用该坐标系。
- **命名**：JSON 字段 `camelCase`；类型名 `PascalCase`；错误码 `E_XXX` 全大写下划线。
- **数值**：所有参数声明 `min`/`max`/`step`；写入前夹取；`NaN`/`Infinity` 拒绝并回退默认值。

---

## 1. 项目数据片段（特效相关）

项目 JSON 由时间线组定义整体结构；本组只约定 `project.effects` 子树与 `clip.effects`。

```jsonc
{
  "schemaVersion": 1,                    // [稳定] 整个项目
  "timebase": { "num": 30000, "den": 1001 },  // [稳定] 有理数帧率
  "resolution": { "width": 1920, "height": 1080 },  // [稳定] 导出分辨率
  "colorSpace": "bt709-srgb",            // [稳定] 一期仅此值

  "resources": {                         // [稳定] 项目内资源引用
    "luts": {
      "lut_teal": { "uri": "asset://luts/teal-orange.cube", "size": 33, "title": "Teal & Orange" }
    },
    "images": {
      "mask_brush_01": { "uri": "asset://images/brush01.png" }
    }
  },

  "effectsLibrary": {                    // [草案] 项目使用的第三方效果包
    "plugins": [ { "id": "com.example.glitchpack", "version": "1.2.0" } ]
  },

  "tracks": [                            // 时间线组定义，此处仅示意 clip 挂载点
    {
      "id": "track_v1",
      "type": "video",
      "clips": [
        {
          "id": "clip_001",
          "startFrame": 0,
          "durationFrames": 300,
          "sourceFrameStart": 0,         // 源素材入点
          "opacity": { "value": 1, "keyframes": [] },   // AnimatableNumber
          "transform": { "x": 0, "y": 0, "scale": 1, "rotation": 0, "anchorX": 0.5, "anchorY": 0.5 },
          "blendMode": "normal",         // [稳定] 见 §4.3
          "effects": [ /* EffectInstance[]，见 §2 */ ],
          "mask": { /* Mask，见 §5，可空 */ },
          "transitions": {               // [稳定] 挂在本 clip 头/尾的转场
            "in":  { "type": "crossDissolve", "durationFrames": 15, "params": { "easing": "easeInOut" } },
            "out": null
          }
        }
      ]
    }
  ]
}
```

**不变式**

1. `clip.effects` 顺序即渲染顺序（自底向上，先处理第一个）。
2. `transitions.in` 与前一 clip 的 `transitions.out` 表示同一转场，**只在一侧存储**（约定存在后一个 clip 的 `in`）。时间线组负责归一化，特效侧不处理重复。
3. 关键帧 `frame` 为**相对 clip 入点**的帧号，范围 `[0, durationFrames]`。
4. 所有 `id` 在项目内唯一且**持久**（撤销/重做、协作预留）。

---

## 2. 效果实例与定义

### 2.1 EffectInstance `[稳定]`

用户添加的一个效果实例。

```ts
interface EffectInstance {
  id: string;                 // 唯一，稳定
  type: string;               // 对应 EffectDefinition.type，如 "gaussianBlur"
  version: number;            // 效果定义版本，用于迁移
  enabled: boolean;
  params: Record<string, ParamValue>;   // 见 §2.2，未出现的参数用默认值
  /** 效果专属的额外输入（如 LUT 引用、图像资源） */
  inputs?: Record<string, string>;      // 资源 id → resources 中的键
  /** 高级：用户覆盖 quality 档，缺省跟随渲染器 */
  quality?: "preview" | "high";
  label?: string;             // 用户重命名
}
```

### 2.2 参数值 `[稳定]`

```ts
type ParamValue =
  | number
  | boolean
  | string                       // 颜色 "#RRGGBBAA"、枚举值、资源引用、文本
  | [number, number]             // vec2
  | [number, number, number, number]  // vec4
  | CurveValue                   // 曲线
  | number[];                    // 数字数组（如 LUT 强度序列、多段关键点）

interface CurveValue {
  /** 归一化控制点，x 严格递增，范围 [0,1]；y 建议 [0,1] 但不强制 */
  points: Array<[number, number]>;
  /** 插值方式 */
  interpolation: "monotoneCubic" | "linear";
}
```

### 2.3 参数 schema `[稳定]`

```ts
type ParamType =
  | "number" | "boolean" | "color" | "enum" | "vec2" | "vec4"
  | "curve" | "lut" | "image" | "text" | "numberArray";

interface ParamSchema {
  key: string;                    // 唯一键，EffectInstance.params 的 key
  type: ParamType;
  title: string;                  // 中文显示名
  description?: string;
  default: ParamValue;
  animatable: boolean;            // 是否允许关键帧
  /** number 类型 */
  min?: number; max?: number; step?: number;
  /** 单位提示："" | "%" | "°" | "px" | "s" */
  unit?: string;
  /** enum 类型 */
  options?: Array<{ value: string; label: string }>;
  /** 资源类型（lut/image）允许的扩展名/尺寸约束 */
  accept?: { extensions?: string[]; maxSize?: [number, number] };
  /** UI 提示：分组、控件、条件显示 */
  ui?: {
    group?: string;               // 面板分组标题
    control?: "slider" | "dial" | "colorPicker" | "select" | "toggle"
            | "curveEditor" | "lutPicker" | "imagePicker" | "textField" | "vec2";
    /** 条件显示：当 params[key] 满足条件时显示 */
    visibleWhen?: { key: string; equals: ParamValue } | { key: string; notEquals: ParamValue };
    /** 显示顺序，缺省按数组顺序 */
    order?: number;
  };
}
```

### 2.4 效果定义 `[稳定]`

```ts
type EffectCategory = "color" | "blur" | "stylize" | "distort" | "keying" | "light" | "utility" | "transition";

type CostTier = "low" | "mid" | "high";

interface EffectDefinition {
  type: string;                  // 全局唯一，camelCase，如 "chromaKey"
  version: number;               // 定义版本
  title: string;
  category: EffectCategory;
  description: string;
  params: ParamSchema[];
  /** 渲染 pass 描述；由 effects-shaders 构建期生成的实际 shader 引用 */
  passes: PassDescriptor[];
  /** 输入输出通道数：1 = 单输入效果；2 = 双输入转场 */
  inputCount: 1 | 2;
  /** 输出是否为 alpha 预乘（一期统一 false，内部处理） */
  premultipliedOutput?: boolean;
  /** 成本：用于预算与 UI 提示 */
  cost: { tier: CostTier; baseMs1080p: number; scaling?: "linear" | "quadratic" };
  /** 是否可与其他效果合并为单 pass（优化提示，非强制） */
  fusible?: boolean;
  /** 转场专用：progress 参数 key（默认 "progress"） */
  progressKey?: string;
  /** 该效果依赖的资源类型（如 "lut"） */
  requiredResources?: Array<"lut" | "image">;
  /** 是否产生随机结果（需由 (frame, seed) 确定） */
  deterministic?: boolean;
  /** 搜索关键词 */
  tags?: string[];
}

interface PassDescriptor {
  /** shader 名称，对应 effects-shaders 中的条目 */
  shader: string;
  /** uniform 绑定：param key → uniform 名；或内置符号 */
  bindings: Record<string, string>;
  /** 内置 uniform（由渲染器注入）：resolution, texelSize, progress, frame, seed, time */
  builtins?: Array<"resolution" | "texelSize" | "progress" | "frame" | "seed" | "time">;
  /** 输出尺寸：full | half | quarter；缺省 full */
  scale?: "full" | "half" | "quarter";
  /** 是否可分离（水平/垂直两 pass 由渲染器展开） */
  separable?: { direction: "horizontal" | "vertical" };
  /** 混合：替换当前结果 / 叠加到当前结果（用于 glow 累加） */
  blend?: "replace" | "add" | "screen";
}
```

### 2.5 内置 uniform 约定 `[稳定]`

| 名称 | 类型 | 含义 |
|---|---|---|
| `u_resolution` | vec2 | 当前 pass 输出尺寸（像素） |
| `u_texelSize` | vec2 | `1.0 / u_resolution` |
| `u_progress` | float | 转场进度 `[0,1]`（已应用 easing） |
| `u_frame` | int | 项目帧号（绝对），用于确定性随机 |
| `u_seed` | int | 效果实例种子（由 instance id hash 得到，导出/预览一致） |
| `u_time` | float | 相对 clip 入点的秒数（仅用于非确定性视觉参考，禁止用于随机） |
| `u_quality` | int | 0 = preview，1 = high |

**禁止**在 shader 中使用 `Math.random` 等价物或依赖 `gl_FragCoord` 之外的未定义状态做随机；随机必须基于 `hash(u_frame, u_seed, pixelCoord)`。

---

## 3. 关键帧

### 3.1 数据结构 `[稳定]`

```ts
interface Keyframe {
  frame: number;                 // 相对 clip 入点，整数
  value: number | [number, number] | [number, number, number, number];
  easing: Easing;                // 作用于“本关键帧到下一关键帧”的区间
}

type Easing =
  | { type: "linear" }
  | { type: "hold" }                                   // 保持到下一帧，然后跳变
  | { type: "cubicBezier"; x1: number; y1: number; x2: number; y2: number };

interface AnimatableNumber {
  value: number;                 // 无关键帧时的静态值
  keyframes: Keyframe[];         // 按 frame 升序，frame 唯一
}
```

颜色、vec2、vec4 的动画：一期**仅 number 可动画**；vec2/vec4/color 使用静态值（后续版本再扩展 `AnimatableVec`）。`animatable: true` 的 schema 参数必须是 `number` 类型。

### 3.2 求值规则 `[稳定]`

1. `keyframes` 为空 → 返回 `value`。
2. `frame <= kf[0].frame` → 返回 `kf[0].value`。
3. `frame >= kf[n-1].frame` → 返回 `kf[n-1].value`。
4. 否则在 `kf[i]`、`kf[i+1]` 之间：`t = (frame - kf[i].frame) / (kf[i+1].frame - kf[i].frame)`，`t = ease(t, kf[i].easing)`，结果 `lerp(v_i, v_{i+1}, t)`。
5. `hold`：区间内返回 `v_i`，在 `kf[i+1].frame` 处返回 `v_{i+1}`。
6. cubicBezier 的 `x1/x2` 必须在 `[0,1]`；用牛顿迭代求 `t`，最多 8 次，失败回退线性。
7. 求值结果按 schema 的 `min/max` 夹取。

**缓存**：以 `(instanceId, paramKey, frame, revision)` 为键；`revision` 在参数/关键帧变更时自增。

---

## 4. 渲染输入 / 输出

### 4.1 FrameGraph `[稳定]`

由时间线引擎构造并交给渲染器。

```ts
interface FrameGraph {
  frame: number;                        // 绝对帧号
  timebase: FrameRate;
  resolution: { width: number; height: number };   // 输出分辨率
  layers: LayerNode[];                  // 按 z 升序，后渲染的在上
  /** 渲染档位；预览与导出必须显式指定 */
  quality: "preview" | "high";
  /** 预览降级倍率：1 | 0.5 | 0.25；导出固定 1 */
  previewScale?: number;
  /** 输出配置 */
  output: { colorSpace: "bt709-srgb"; alpha: "opaque" | "premultiplied" };
}

type LayerNode = ClipLayer | TransitionNode | GroupNode;

interface ClipLayer {
  kind: "clip";
  clipId: string;
  localFrame: number;                   // 相对 clip 入点的帧号
  sourceFrame?: number;                 // 源素材帧号（解码组负责取帧）
  /** 已解码帧；所有权见 §6 */
  frame?: VideoFrame;
  /** 无解码帧时的回退（如纯色、占位图），用于测试与缺失素材 */
  fallback?: { kind: "color"; value: string } | { kind: "image"; bitmap: ImageBitmap };
  opacity: number;                      // 已求值，[0,1]
  transform: { x: number; y: number; scale: number; rotation: number; anchorX: number; anchorY: number };
  blendMode: BlendMode;
  effects: EffectInstance[];
  mask?: Mask;
}

interface TransitionNode {
  kind: "transition";
  clipId: string;                       // 转场挂载的 clip（in 侧）
  type: string;                         // 转场效果 type
  progress: number;                     // [0,1]，已含 easing
  params: Record<string, ParamValue>;
  from: LayerNode;                      // 前一个 clip
  to: LayerNode;                        // 当前 clip
}

interface GroupNode {
  kind: "group";
  groupId: string;
  opacity: number;
  blendMode: BlendMode;
  children: LayerNode[];
}
```

### 4.2 渲染输出 `[稳定]`

```ts
type RenderTarget =
  | { kind: "canvas"; canvas: HTMLCanvasElement | OffscreenCanvas }
  | { kind: "videoFrame"; timestampUs: number; durationUs: number };

interface RenderStats {
  frame: number;
  gpuMs: number;          // 若可用（EXT_disjoint_timer_query_webgl2）
  cpuMs: number;
  textureBytes: number;
  effectsApplied: number;
  effectsSkipped: Array<{ instanceId: string; reason: string }>;
  degraded: Array<"resolution" | "quality" | "effectSkipped">;
}
```

### 4.3 BlendMode `[稳定]`

```ts
type BlendMode =
  | "normal" | "multiply" | "screen" | "overlay"
  | "add" | "darken" | "lighten" | "difference";
```

混合在**线性光**、**预乘 alpha** 空间进行；`normal` 即 source-over。

### 4.4 渲染器公开 API `[稳定]`

```ts
interface EffectsRenderer {
  /** 绑定输出 canvas；重建时需重新 attach */
  attach(target: HTMLCanvasElement | OffscreenCanvas): void;
  /** 设置渲染配置（能力探测结果、纹理池上限） */
  configure(config: RendererConfig): void;
  /** 预览渲染；内部做丢帧与降级 */
  renderPreview(graph: FrameGraph): RenderStats;
  /** 导出渲染；同步返回 VideoFrame，调用方负责 close */
  renderFrameForExport(graph: FrameGraph): { frame: VideoFrame; stats: RenderStats };
  /** 注册/注销效果定义 */
  register(def: EffectDefinition): void;
  /** 查询统计与降级状态 */
  getStatus(): RendererStatus;
  dispose(): void;
  /** 事件：编译失败、降级、context lost/restored */
  on(event: "error" | "degrade" | "contextLost" | "contextRestored", cb: (e: unknown) => void): () => void;
}

interface RendererConfig {
  maxTextureBytes: number;              // 默认 512MB
  allowFloat16: boolean;                // 能力探测结果
  maxPreviewScale: number;              // 默认 0.25
  forceQuality?: "preview" | "high";    // 测试用
  seed?: number;                        // 测试用固定种子
}

interface RendererStatus {
  backend: "webgl2" | "webgl1" | "none";
  supportsFloat16: boolean;
  contextLost: boolean;
  currentPreviewScale: number;
  textureBytes: number;
  degradedEffects: string[];
}
```

---

## 5. 遮罩 `[稳定]`

```ts
interface Mask {
  id: string;
  enabled: boolean;
  /** 形状列表，按顺序合并（并集）；future: 支持 subtract */
  shapes: MaskShape[];
  /** 全局 */
  feather: number;             // 像素，[0, 500]
  expansion: number;           // 像素，[-100, 100]
  invert: boolean;
  opacity: number;             // [0,1]
  /** 与图层效果栈的关系：before = 在效果前应用，after = 在效果后 */
  placement: "before" | "after";
}

type MaskShape =
  | { kind: "rectangle"; x: number; y: number; w: number; h: number; rotation: number; cornerRadius: number }
  | { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number; rotation: number }
  | { kind: "polygon"; points: Array<[number, number]>; closed: boolean }
  | { kind: "linearGradient"; x1: number; y1: number; x2: number; y2: number; softness: number };
```

遮罩求值输出一张 alpha 纹理（`R8` 或 `RGBA8` 的 R 通道），由渲染器在指定 placement 处作为额外输入传入。形状坐标归一化，支持逐帧动画（一期：形状参数为静态，`feather/expansion/opacity` 可关键帧）。

---

## 6. VideoFrame 所有权与生命周期 `[稳定]`

这是跨组最易出错的契约，**逐条执行**。

| 场景 | 谁创建 | 谁 close | 说明 |
|---|---|---|---|
| 解码组输出给时间线 | 解码组 | 解码组（在渲染器 `renderPreview` 返回后） | 渲染器**不得**持有跨帧引用 |
| 渲染器 `renderPreview` 读取 | — | — | 只读，同步上传到纹理后即可释放；如需延迟，必须 `clone()` |
| 渲染器 `renderFrameForExport` 输出 | 渲染器 | 编码组（编码完成后） | 渲染器返回后不再引用 |
| 渲染器内部缓存（如需） | 渲染器 | 渲染器 | 必须 `clone()`，并在 `dispose` 时全部 close |

**规则**

1. 渲染器对输入 `VideoFrame` **只读**，调用返回后不再持有。
2. 需要跨帧保存时必须 `frame.clone()`，并登记到资源表，`dispose` 时统一 close。
3. 导出时编码器对 `VideoFrame` 的 `durationUs` 有要求：由渲染器按 timebase 计算并填入（见 §7）。
4. 任何 `close` 后使用 `VideoFrame` 视为 bug，开发期用 `VideoFrame.close` 包装器打点检测。

**背压**：解码组保证在渲染器请求第 N 帧时，第 N 帧已可用；渲染器返回 `RenderStats` 后解码组才推进。导出时渲染器通过 `renderFrameForExport` 的同步返回天然形成背压。

---

## 7. 导出编码参数 `[稳定]`

由导出组主导，特效侧提供渲染输出；以下是必须对齐的字段。

```ts
interface ExportSpec {
  width: number; height: number;
  frameRate: { num: number; den: number };
  videoCodec: "avc1.640028" | "hvc1.1.6.L120.B0" | "vp09.00.10.08" | "av01.0.08M.08";
  bitrate: number;                 // bps
  keyframeIntervalFrames: number;  // 默认 2s 对应帧数
  colorSpace: "bt709";
  alpha: "opaque";
  range: "full" | "limited";       // 默认 limited
}
```

- 第 `i` 帧时间戳：`timestampUs = round(i * den * 1e6 / num)`，`durationUs = round(den * 1e6 / num)`。
- 导出时 `quality` 固定 `"high"`，`previewScale` 固定 `1`。
- 编码器输出前必须校验：帧数 = `durationFrames`，时间戳单调递增，无重复。

---

## 8. 错误码与事件 `[稳定]`

| 码 | 触发 | 处理 |
|---|---|---|
| `E_SHADER_COMPILE` | shader 编译/链接失败 | 禁用该效果，`effectsSkipped` 记录，UI 提示；不中断 |
| `E_SHADER_RUNTIME` | draw 时 GL 错误 | 同上；连续 3 帧同错误则整帧回退为直通并上报 |
| `E_PARAM_INVALID` | 参数类型/范围非法 | 夹取或回退默认值，开发期 throw，生产期 warn + 上报 |
| `E_RESOURCE_MISSING` | LUT/图像资源缺失 | 该效果 pass-through，UI 提示“资源缺失” |
| `E_LUT_INVALID` | cube 文件解析失败/尺寸不符 | 同上 |
| `E_CONTEXT_LOST` | WebGL context lost | 停止渲染，触发 `contextLost`；恢复后重建资源 |
| `E_CONTEXT_UNRECOVERABLE` | 重建失败 | `backend: "none"`，UI 进入不支持态 |
| `E_OOM` | 纹理分配失败 | 触发降级链：降 scale → 降 quality → 跳过高开销效果 |
| `E_UNSUPPORTED_CODEC` | 编码配置不支持 | 导出组回退 VP9 或提示用户 |
| `E_EXPORT_CANCELLED` | 用户取消 | 清理资源，返回取消态（非错误） |
| `E_MIGRATION` | 项目/效果数据无法迁移（未知版本、结构损坏） | 拒绝打开该数据并提示；不产生半迁移状态 |
| `E_FRAME_OWNERSHIP` | 检测到已 close 的 VideoFrame | 开发期 throw；生产期跳过该帧并上报 |

事件回调载荷统一为：

```ts
interface EffectsError {
  code: string;                   // 上表
  message: string;
  severity: "info" | "warn" | "error" | "fatal";
  context?: { instanceId?: string; effectType?: string; frame?: number; detail?: unknown };
  recoverable: boolean;
}
```

---

## 9. 能力探测与降级矩阵 `[稳定]`

| 能力 | 探测方式 | 不可用时 |
|---|---|---|
| WebGL2 | `canvas.getContext("webgl2")` | 提示不支持，功能不可用（不做 WebGL1 降级） |
| `EXT_color_buffer_float` / `EXT_color_buffer_half_float` | `getExtension` | `supportsFloat16=false`，RGBA8 路径 |
| `EXT_disjoint_timer_query_webgl2` | `getExtension` | `gpuMs` 返回 0，改用 CPU 计时 |
| `OffscreenCanvas` | `typeof OffscreenCanvas` | 导出回退主线程（卡 UI，提示） |
| `VideoEncoder` | `typeof VideoEncoder` | 导出回退 MediaRecorder（质量降低）或提示 |
| `VideoFrame` | `typeof VideoFrame` | 同上 |
| 最大纹理尺寸 | `MAX_TEXTURE_SIZE` | 分辨率超限则按比例降采样渲染 |
| 最大纹理单元 | `MAX_TEXTURE_IMAGE_UNITS` | 少于 8 时禁用多输入效果（glow 的 4 次采样） |

降级顺序（`E_OOM` 或帧超时触发）：

```
1. previewScale: 1 → 0.5 → 0.25
2. quality: high → preview（预览时本就 preview，导出不降）
3. 跳过高开销效果（cost.tier === "high"），从后往前跳过
4. 回退直通（仅合成，不渲染效果）并提示
```

---

## 10. 迁移 `[稳定]`

```ts
type Migration = (project: ProjectV1) => ProjectV1;

interface MigrationRegistry {
  /** key: fromVersion，value: 迁移到 fromVersion+1 的函数 */
  migrations: Map<number, Migration>;
  migrate(project: unknown): { project: ProjectV1; applied: number[] };
}
```

- 每次 `schemaVersion` 升级必须附带迁移函数与至少 2 个旧项目样本（入库到 `fixtures/projects/`）。
- 迁移必须**幂等**且**无副作用**；不可迁移时抛 `E_MIGRATION`（新增错误码，归入 §8）。
- 效果定义自身的 `version` 迁移由 `effects-library` 的 `migrateInstance(instance)` 处理，与项目迁移独立。

---

## 11. 面板描述符 `[稳定]`

UI 组消费的只读结构，由 `describePanel(effectType)` 生成。

```ts
interface PanelDescriptor {
  effectType: string;
  title: string;
  category: EffectCategory;
  groups: Array<{
    title: string;
    params: Array<{
      key: string;
      type: ParamType;
      title: string;
      description?: string;
      default: ParamValue;
      animatable: boolean;
      min?: number; max?: number; step?: number; unit?: string;
      options?: Array<{ value: string; label: string }>;
      control: string;              // 见 ParamSchema.ui.control
      visibleWhen?: ParamSchema["ui"]["visibleWhen"];
      /** 当前实例值（未提供实例时返回默认值） */
      value?: ParamValue;
      /** 当前帧求值结果（有动画时） */
      evaluated?: number;
    }>;
  }>;
  /** 转场是否支持 duration 调整 */
  supportsDuration: boolean;
  /** 成本提示文案 */
  costHint: string;
}
```

**约定**：UI 不直接读写 `EffectInstance`，通过命令 API（`commands.ts`）修改，以支持撤销。

---

## 12. 开发期验证方式（不做自动化测试体系）

本期不做自动化测试基建，验证方式：

| 项 | 要求 |
|---|---|
| 样本项目 | `fixtures/projects/` 保留各 schemaVersion 的样本项目，用于迁移手工验证 |
| 参考图 | `fixtures/images/` 棋盘、渐变、色卡、绿幕、人脸，供效果比对与 demo |
| 确定性 | grain/glitch 在 `(frame, seed)` 相同下结果一致（开发期用 `seed=42` 抽查） |
| 异常演练 | 坏 shader、缺 LUT、NaN 参数、已 close 的 VideoFrame、context lost 在 demo 前人工演练一遍 |

---

## 附录 A · 完整 TypeScript 类型（供各组引用）

```ts
// ===== 基础 =====
export interface FrameRate { num: number; den: number }
export interface Resolution { width: number; height: number }

// ===== 参数 =====
export type ParamValue =
  | number | boolean | string
  | [number, number] | [number, number, number, number]
  | CurveValue | number[];

export interface CurveValue {
  points: Array<[number, number]>;
  interpolation: "monotoneCubic" | "linear";
}

export type ParamType =
  | "number" | "boolean" | "color" | "enum" | "vec2" | "vec4"
  | "curve" | "lut" | "image" | "text" | "numberArray";

export interface ParamSchema {
  key: string;
  type: ParamType;
  title: string;
  description?: string;
  default: ParamValue;
  animatable: boolean;
  min?: number; max?: number; step?: number;
  unit?: "" | "%" | "°" | "px" | "s";
  options?: Array<{ value: string; label: string }>;
  accept?: { extensions?: string[]; maxSize?: [number, number] };
  ui?: {
    group?: string;
    control?: "slider" | "dial" | "colorPicker" | "select" | "toggle"
            | "curveEditor" | "lutPicker" | "imagePicker" | "textField" | "vec2";
    visibleWhen?: { key: string; equals: ParamValue } | { key: string; notEquals: ParamValue };
    order?: number;
  };
}

// ===== 关键帧 =====
export type Easing =
  | { type: "linear" }
  | { type: "hold" }
  | { type: "cubicBezier"; x1: number; y1: number; x2: number; y2: number };

export interface Keyframe {
  frame: number;
  value: number | [number, number] | [number, number, number, number];
  easing: Easing;
}

export interface AnimatableNumber {
  value: number;
  keyframes: Keyframe[];
}

// ===== 效果 =====
export type EffectCategory =
  | "color" | "blur" | "stylize" | "distort"
  | "keying" | "light" | "utility" | "transition";

export type CostTier = "low" | "mid" | "high";

export interface PassDescriptor {
  shader: string;
  bindings: Record<string, string>;
  builtins?: Array<"resolution" | "texelSize" | "progress" | "frame" | "seed" | "time">;
  scale?: "full" | "half" | "quarter";
  separable?: { direction: "horizontal" | "vertical" };
  blend?: "replace" | "add" | "screen";
}

export interface EffectDefinition {
  type: string;
  version: number;
  title: string;
  category: EffectCategory;
  description: string;
  params: ParamSchema[];
  passes: PassDescriptor[];
  inputCount: 1 | 2;
  premultipliedOutput?: boolean;
  cost: { tier: CostTier; baseMs1080p: number; scaling?: "linear" | "quadratic" };
  fusible?: boolean;
  progressKey?: string;
  requiredResources?: Array<"lut" | "image">;
  deterministic?: boolean;
  tags?: string[];
}

export interface EffectInstance {
  id: string;
  type: string;
  version: number;
  enabled: boolean;
  params: Record<string, ParamValue>;
  inputs?: Record<string, string>;
  quality?: "preview" | "high";
  label?: string;
}

// ===== 遮罩 =====
export type MaskShape =
  | { kind: "rectangle"; x: number; y: number; w: number; h: number; rotation: number; cornerRadius: number }
  | { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number; rotation: number }
  | { kind: "polygon"; points: Array<[number, number]>; closed: boolean }
  | { kind: "linearGradient"; x1: number; y1: number; x2: number; y2: number; softness: number };

export interface Mask {
  id: string;
  enabled: boolean;
  shapes: MaskShape[];
  feather: number;
  expansion: number;
  invert: boolean;
  opacity: number;
  placement: "before" | "after";
}

// ===== 渲染 =====
export type BlendMode =
  | "normal" | "multiply" | "screen" | "overlay"
  | "add" | "darken" | "lighten" | "difference";

export interface ClipLayer {
  kind: "clip";
  clipId: string;
  localFrame: number;
  sourceFrame?: number;
  frame?: VideoFrame;
  fallback?: { kind: "color"; value: string } | { kind: "image"; bitmap: ImageBitmap };
  opacity: number;
  transform: { x: number; y: number; scale: number; rotation: number; anchorX: number; anchorY: number };
  blendMode: BlendMode;
  effects: EffectInstance[];
  mask?: Mask;
}

export interface TransitionNode {
  kind: "transition";
  clipId: string;
  type: string;
  progress: number;
  params: Record<string, ParamValue>;
  from: LayerNode;
  to: LayerNode;
}

export interface GroupNode {
  kind: "group";
  groupId: string;
  opacity: number;
  blendMode: BlendMode;
  children: LayerNode[];
}

export type LayerNode = ClipLayer | TransitionNode | GroupNode;

export interface FrameGraph {
  frame: number;
  timebase: FrameRate;
  resolution: Resolution;
  layers: LayerNode[];
  quality: "preview" | "high";
  previewScale?: number;
  output: { colorSpace: "bt709-srgb"; alpha: "opaque" | "premultiplied" };
}

export interface RenderStats {
  frame: number;
  gpuMs: number;
  cpuMs: number;
  textureBytes: number;
  effectsApplied: number;
  effectsSkipped: Array<{ instanceId: string; reason: string }>;
  degraded: Array<"resolution" | "quality" | "effectSkipped">;
}

export interface EffectsError {
  code: string;
  message: string;
  severity: "info" | "warn" | "error" | "fatal";
  context?: { instanceId?: string; effectType?: string; frame?: number; detail?: unknown };
  recoverable: boolean;
}
```
