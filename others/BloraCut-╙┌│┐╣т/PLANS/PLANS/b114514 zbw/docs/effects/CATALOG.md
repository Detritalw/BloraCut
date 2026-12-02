# 内置效果清单（CATALOG）

| 项 | 内容 |
|---|---|
| 文档版本 | v1.0（2026-11-25） |
| 分级 | **must** = 一期必须；**nice** = 排期允许时做（W8 后冻结新增，nice 项默认顺延二期） |
| 关联 | 参数结构见 [CONTRACTS.md](./CONTRACTS.md) §2；性能预算见 [PERF-BUDGET.md](./PERF-BUDGET.md) |

每个效果的验收 = golden frame 基线通过（双浏览器）+ 参数边界用例通过 + 成本实测不超 `baseMs1080p` 的 1.5 倍。

测试输入图（`fixtures/images/`）：`checker`（棋盘）、`gradient`（线性渐变）、`chart`（24 色卡）、`greenscreen`（绿幕人像）、`face`（人像）、`night`（夜景高对比）。

---

## 1. 色彩类（color）

| # | type | 标题 | 级别 | 里程碑 | 参数（key: 类型，默认值） | 说明 | 成本 |
|---|---|---|---|---|---|---|---|
| C1 | `exposure` | 曝光 | must | M2 | `stops`: number, 0, [-5, 5], step 0.01 | 线性光下 `color *= 2^stops`；滑杆对数刻度 | low |
| C2 | `brightnessContrast` | 亮度对比 | must | M2 | `brightness`: number, 0, [-1, 1]；`contrast`: number, 0, [-1, 1]；`pivot`: number, 0.5, [0, 1]（不动画） | 线性光计算；对比以 pivot 为中心 | low |
| C3 | `saturation` | 饱和度 | must | M2 | `amount`: number, 0, [-1, 1]；`vibrance`: number, 0, [-1, 1] | vibrance 保护低饱和像素 | low |
| C4 | `temperatureTint` | 色温色调 | must | M2 | `temperature`: number, 0, [-1, 1]（冷→暖）；`tint`: number, 0, [-1, 1]（绿→品红） | BT.709 域简单增益实现 | low |
| C5 | `lut3D` | 3D LUT | must | M2 | `lut`: lut, 必填；`intensity`: number, 1, [0, 1]（可动画） | 33³ 3D 纹理三线性；需 `requiredResources: ["lut"]`；缺资源 → `E_RESOURCE_MISSING` | mid |
| C6 | `blackWhite` | 黑白 | nice | — | `amount`: number, 1, [0, 1]；`tint`: color, #00000000 | Rec.709 亮度加权 | low |
| C7 | `colorBalance` | 色彩平衡（阴影/中间调/高光） | nice | — | `shadows`: vec3, [0,0,0]；`midtones`: vec3；`highlights`: vec3；`lumaRange`: enum | 一期 vec3 不可动画 | mid |

## 2. 模糊与锐化（blur）

| # | type | 标题 | 级别 | 里程碑 | 参数 | 说明 | 成本 |
|---|---|---|---|---|---|---|---|
| B1 | `gaussianBlur` | 高斯模糊 | must | M2 | `radius`: number, 0, [0, 100] px（可动画）；`quality`: enum `preview/high`（实例级覆盖） | 可分离两 pass，`separable`；半径 → pass 内 tap 数分档（≤4/≤12/≤32） | mid（high 档 high） |
| B2 | `directionalBlur` | 方向模糊 | must | M2 | `radius`: number, 0, [0, 100] px；`angle`: number, 0, [0, 360]°；`samples`: number, 16, [4, 64]（不动画） | 单 pass 多采样 | high |
| B3 | `sharpen` | 锐化 | must | M2 | `amount`: number, 0.5, [0, 3]；`radius`: number, 1, [0.5, 5] px | 非锐化掩模（下采样小核） | low |
| B4 | `pixelate` | 像素化 | nice | M2 | `cellSize`: number, 10, [2, 200] px（可动画） | 无插值采样 | low |
| B5 | `radialBlur` | 径向/缩放模糊 | nice | — | `amount`; `center`: vec2; `samples` | 放射采样 | high |

## 3. 变形与风格化（distort / stylize）

| # | type | 标题 | 级别 | 里程碑 | 参数 | 说明 | 成本 |
|---|---|---|---|---|---|---|---|
| S1 | `transform2D` | 二维变换 | must | M2 | `x`, `y`: number, 0（相对画布，可动画）；`scale`: number, 1, [0.01, 10]；`rotation`: number, 0, [-180, 180]°；`anchorX/Y`: number, 0.5 | 与 clip 级 transform 独立、后乘；边缘处理：`edgeMode`: enum `clamp/transparent` | low |
| S2 | `crop` | 裁剪 | must | M2 | `left/right/top/bottom`: number, 0, [0, 1]（相对画布，可动画）；`edgeFeather`: number, 0, [0, 200] px | 约束 `left+right < 1`，`top+bottom < 1`，非法时夹取 | low |
| S3 | `vignette` | 暗角 | must | M2 | `amount`: number, 0.5, [0, 1]；`softness`: number, 0.5, [0, 1]；`roundness`: number, 0.5, [0, 1]；`center`: vec2, [0.5, 0.5] | 椭圆衰减 | low |
| S4 | `grain` | 胶片颗粒 | must | M2 | `amount`: number, 0.3, [0, 1]；`size`: number, 1, [0.5, 4]；`seed`: number, 0, [0, 9999] | **确定性**：`hash(u_frame, u_seed, coord)`，禁用 Math.random | low |
| S5 | `chromaticAberration` | 色散 | must | M4 | `amount`: number, 0, [0, 50] px（可动画）；`angle`: number, 0, [0, 360]°；`center`: vec2, [0.5, 0.5] | R/B 通道径向偏移 | low |
| S6 | `glitch` | 故障风 | nice | — | `intensity`: number, 0.5, [0, 1]；`blockSize`: number, 20, [4, 200] px；`speed`: number, 1, [0, 10]；`seed`: number | 通道错位 + 块状位移；由 (frame, seed) 确定 | mid |
| S7 | `edgeGlowEdges` | 描边/边缘光 | nice | — | — | 一期不做（需法线/边缘检测 pass） | — |

## 4. 键控（keying）

| # | type | 标题 | 级别 | 里程碑 | 参数 | 说明 | 成本 |
|---|---|---|---|---|---|---|---|
| K1 | `chromaKey` | 色度键（绿幕/蓝幕） | must | M4 | `keyColor`: color, #00B140FF；`similarity`: number, 0.4, [0, 1]；`smoothness`: number, 0.1, [0, 1]（羽化）；`spill`: number, 0.5, [0, 1]（溢色抑制）；`edgeShrink`: number, 0, [-10, 10] px（收边） | YUV 域距离计算；despill 用绿/蓝主导通道抑制；输出带 alpha | mid |
| K2 | `lumaKey` | 亮度键 | must | M4 | `threshold`: number, 0.5, [0, 1]；`softness`: number, 0.1, [0, 1]；`invert`: boolean, false | 亮度阈值 + 软过渡 | low |

**验收补充（K1）**：`greenscreen` 素材上，发丝边缘溢色像素占比 < 5%；despill 后肤色与原片色差 ΔE < 3。

## 5. 光效（light）

| # | type | 标题 | 级别 | 里程碑 | 参数 | 说明 | 成本 |
|---|---|---|---|---|---|---|---|
| L1 | `glow` | 辉光 | must | M4 | `threshold`: number, 0.7, [0, 1]；`radius`: number, 20, [1, 100] px；`intensity`: number, 1, [0, 5]；`tint`: color, #FFFFFF | 阈值 → 1/2 → 1/4 双下采样高斯 → screen/add 叠加；3 pass + 混合 | high |
| L2 | `lightLeak` | 漏光 | must | M4 | `preset`: enum `warm/cool/rainbow`；`intensity`: number, 0.5, [0, 1]；`position`: vec2；`rotation`: number, 0, [0, 360]° | 程序化渐变纹理叠加（screen），无外置资源 | low |
| L3 | `bloom`（区别于 glow 的真 HDR blooming） | nice | — | — | — | 二期（需 16F 管线稳定后） | — |

## 6. 实用（utility）

| # | type | 标题 | 级别 | 里程碑 | 参数 | 说明 | 成本 |
|---|---|---|---|---|---|---|---|
| U1 | `opacity` | 不透明度 | must | M2 | `opacity`: number, 1, [0, 1]（可动画） | 与 clip 级 opacity 独立、相乘 | low |
| U2 | `blendIf` | 通道混合条件（Blend If） | nice | — | — | 二期 | — |

**must 总计**：C1–C5、B1–B3、S1–S5、K1–K2、L1–L2、U1 = **18 个效果**（满足 PLAN 成功标准）。

---

## 7. 转场（transition，双输入）

| # | type | 标题 | 级别 | 里程碑 | 参数 | 说明 | 成本 |
|---|---|---|---|---|---|---|---|
| T1 | `crossDissolve` | 交叉溶解 | must | M3 | `easing`: enum（`linear/easeIn/easeOut/easeInOut`，默认 `easeInOut`） | `mix(from, to, easedProgress)` | low |
| T2 | `wipe` | 擦除 | must | M3 | `direction`: enum `left/right/up/down`；`softness`: number, 0.05, [0, 1]；`easing` | 边缘羽化的方向擦除 | low |
| T3 | `slide` | 滑动 | must | M3 | `direction`: enum；`easing`；`withMotionBlur`: boolean, false（nice） | from 滑出 + to 滑入 | low |
| T4 | `zoomBlur` | 缩放转场 | must | M3 | `easing`；`blurAmount`: number, 0.3, [0, 1] | to 以径向模糊放大进入 | mid |
| T5 | `blurDissolve` | 模糊溶解 | must | M3 | `easing`；`maxBlur`: number, 30, [0, 100] px | 双方先模糊到峰值再溶解，平滑衔接 | mid |
| T6 | `shapeWipe`（圆形/菱形展开） | nice | — | — | — | 顺延 | — |

转场进度 `progress ∈ [0,1]` 由时间线计算（含重叠帧处理），特效侧只消费 `u_progress`（见 CONTRACTS §2.5）。**must 转场 5 个。**

---

## 8. 遮罩（mask）

| 形状 | 级别 | 里程碑 | 可动画参数（一期） | 说明 |
|---|---|---|---|---|
| 矩形 `rectangle` | must | M3 | `feather`、`expansion`、`opacity`（遮罩级，可关键帧） | 支持旋转与圆角 |
| 椭圆 `ellipse` | must | M3 | 同上 | cx/cy/rx/ry 一期静态 |
| 线性渐变 `linearGradient` | must | M3 | 同上 | 软过渡带，`softness` 决定带宽 |
| 多边形 `polygon` | nice | — | — | 数据结构一期保留，编辑器二期 |

遮罩作用于 clip 的效果栈前/后（`placement: before/after`），见 CONTRACTS §5。**must 遮罩 3 类。**

---

## 9. 成本与默认 quality 档汇总

| 成本档 | 效果 | 默认档位行为 |
|---|---|---|
| low（≤ 1.0 ms） | C1–C4、C6、B3、B4、S1–S5、K2、L2、U1、T1–T3 | 预览/导出同参数 |
| mid（≤ 3.5 ms） | C5、B1、C7、S6、K1、T4、T5 | 预览档 `radius` 类参数按比例缩小（如高斯半径 ×0.75） |
| high（> 3.5 ms） | B2、B5、L1 | 预览档降采样/减采样次数；导出档全量；UI 标“高开销”角标 |

`baseMs1080p` 的精确数值在 M2/M4 实测后回填到本表与 PERF-BUDGET §4；当前值为预算上限（估计），实测超 1.5 倍视为不达标。

---

## 10. 每个效果的 golden 用例模板

```text
fixtures/golden/<type>/
  ├─ case.json        # 输入图 + 参数矩阵（含默认值、min、max、典型动画帧）
  ├─ chrome/*.png     # 人工确认后的基线（Chrome headless）
  └─ safari/*.png     # Safari 基线（差异允许时注明阈值）
```

- 每个效果至少 3 个用例：默认参数、参数极值（min/max）、1 个动画中间帧。
- 随机类（grain/glitch）固定 `seed=42`、`frame ∈ {0, 100, 500}`。
- 转场用例固定 `progress ∈ {0, 0.25, 0.5, 0.75, 1}`。
- 遮罩用例覆盖 `placement before/after` × `invert` × `feather 0/50`。
