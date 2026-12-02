# 视频剪辑软件 · 特效子系统开发计划

| 项 | 内容 |
|---|---|
| 文档版本 | v1.0（2026-11-25） |
| 负责范围 | 画面特效：效果栈、参数与关键帧、转场、合成混合、遮罩、色键、光效、LUT |
| 目标平台 | Web（Chromium 120+ / Safari 18+），Node.js 仅承担媒体服务与兜底任务 |
| 排期基准 | 2 人 × 12 周（1 渲染 / 1 工具链与导出）；单人则按 16 周并砍掉 M4 光效 |
| 状态 | 待评审 |

配套文档：

- [数据与接口契约](./CONTRACTS.md) — 一切跨组对接以该文档为准
- [效果清单](./CATALOG.md) — 内置效果/转场/遮罩的参数、成本与验收基线
- [性能预算](./PERF-BUDGET.md) — 基准场景、每效果毫秒预算、降级策略
- [effects.schema.json](./effects.schema.json) — 机器可读 JSON Schema

---

## 1. 目标

为 Web 端非线性剪辑器提供一条**预览与导出完全一致**的 GPU 特效渲染管线，并把特效抽象为可序列化数据，使 UI 组可以通过描述符生成参数面板、第三方可以在不改内核的前提下注册新效果。

一句话目标：**同一份项目数据，在浏览器里 1080p 实时可预览、可导出，且导出结果逐帧可复现。**

### 1.1 不做什么（一期边界）

| 不在范围 | 说明 / 后续归属 |
|---|---|
| 文字、字幕、标题动画 | 另立计划；特效侧仅保留合成节点扩展点 |
| 音频特效（EQ、降噪、混响） | 另立计划；导出时音画对齐由导出负责人对接 |
| 3D 图层、摄像机、粒子系统 | 二期评估（需 WebGPU compute 或 WASM 粒子） |
| 多人实时协作 | 数据层预留 schemaVersion 与 id 稳定，不做 CRDT |
| 服务端批量渲染 | 一期用浏览器 Worker 导出；Node 侧只做转码/代理/缩略图 |
| 移动端适配 | 一期不做；RHI 抽象不阻碍后续 |
| 自有素材市场 / 付费 LUT 商店 | 产品决策，不在工程计划内 |

### 1.2 与其它小组的边界

```
┌──────────────┐   事件/参数    ┌───────────────────┐   VideoFrame   ┌──────────────┐
│ UI 面板组     │ ────────────▶ │ 时间线引擎（他组）  │ ─────────────▶ │ 特效渲染内核  │
│ (描述符驱动)  │ ◀──────────── │ 播放时钟/轨道模型   │ ◀───────────── │ (本组)        │
└──────────────┘   统计/错误    └───────────────────┘   渲染结果      └──────────────┘
                                        │  帧请求                        │
                                        ▼                               ▼
                                 ┌──────────────┐                ┌──────────────┐
                                 │ 媒体解码组    │                │ 导出编码组    │
                                 │ VideoFrame   │                │ WebCodecs    │
                                 └──────────────┘                └──────────────┘
```

本组交付：`effects-core`（纯数据/求值）、`effects-render`（GPU 调度）、`effects-shaders`（GLSL）、`effects-library`（内置效果）、`effects-export`（Worker 导出适配器），以及面板描述符与错误码。时间线模型、解码、编码 muxer 由他组负责，接口见 CONTRACTS。

---

## 2. 成功标准

| 维度 | 指标 | 验收方式 |
|---|---|---|
| 预览性能 | 1080p30，3 条视频轨叠加 + 8 个生效效果，端到端帧时间 ≤ 33 ms（目标 ≤ 20 ms） | 基准场景 S1 实测，p95 |
| 预览降级 | 弱 GPU 自动降分辨率（1/2、1/4）仍可播放，丢帧不排队、音画同步偏差 ≤ 1 帧 | 场景 S3 + 人工 |
| 导出一致性 | 导出帧与预览同帧抽帧比对无可察觉差异（随机类效果按固定 seed） | 抽帧人工确认 |
| 导出速度 | 参考机 30 s 1080p30 导出 ≥ 1× 实时 | 基准任务 |
| 效果数量 | ≥ 18 个内置效果、5 个转场、3 类遮罩 | CATALOG 清单 |
| 鲁棒性 | 单效果 shader 失败只禁用该效果；GPU context lost 可重建并恢复播放；导出可取消、可重试 | 人工验证 |
| 内存 | 纹理池峰值 ≤ 512 MB（1080p 代理算），30 分钟连续 scrub 无持续增长 | 长跑观察 |
| 工程质量 | 效果定义与 shader 变更全部经代码评审 | PR review |

---

## 3. 技术决策（ADR 摘要）

| # | 决策 | 理由 | 代价 / 缓解 |
|---|---|---|---|
| A1 | 渲染基线 **WebGL2**，不做 WebGPU 双后端 | `VideoFrame` → `texImage2D` 路径成熟；Safari/移动覆盖率好；调试生态成熟 | 放弃 compute shader；高斯/glow 用多 pass 近似。RHI 接口预留，二期可加 WebGPU 后端 |
| A2 | 时间真值用**整数帧号**，项目 timebase 为有理数（如 30000/1001） | 避免浮点秒累积漂移导致导出错帧 | UI 显示秒、内部换算集中在 `time.ts` 一个模块 |
| A3 | **线性光**工作空间，BT.709 输出 | 混合、模糊、光效物理正确；LUT 在线性空间外单独处理 | 每帧多一次输入转换 pass；sRGB ↔ linear 用查表纹理加速 |
| A4 | 效果以**栈**组织，转场与合成是**独立节点** | 栈符合用户心智、易 UI；转场天然双输入，不能塞进栈 | 栈内 ping-pong FBO，节点图在帧级求值 |
| A5 | 预览与导出**共用同一渲染路径** | 预览/导出一致性的前提 | 导出不依赖 rAF，按固定时间戳驱动；见 M5 |
| A6 | 导出在 **Worker + OffscreenCanvas + WebCodecs**，逐帧拉取 | 主线程不卡 UI；帧序确定可控 | 需要解码组支持按帧请求与背压；无 WebCodecs 时降级 VP9/提示 |
| A7 | 效果即数据：`EffectDefinition`（参数 schema + pass + 成本）注册到 registry；面板由 schema **自动生成** | UI 组零等待接入新效果；第三方扩展可行 | 复杂 UI（曲线、LUT 选择）需专用控件，schema 标注 `ui` 提示 |
| A8 | 半精度（RGBA16F）**能力探测**启用，不可用回落 RGBA8 | 线性空间与 glow 需要 HDR 余量 | 两条路径在 demo 中分别人工比对 |
| A9 | 随机类效果（grain/glitch）由 `(frame, seed)` **完全确定** | 预览/导出/重试一致 | 不用 Math.random，用整数 hash |
| A10 | 一期单机；项目 JSON 带 `schemaVersion` + 迁移函数 | 后续协作与跨版本打开项目的前提 | 迁移函数 + 旧项目样本手工验证 |

---

## 4. 架构

### 4.1 模块划分

```
packages/
  effects-core/      纯 TS，无 DOM/GPU 依赖
    ├─ schema.ts        ParamSchema / EffectDefinition 类型与校验
    ├─ keyframes.ts     关键帧求值、easing、外插策略
    ├─ evaluate.ts      逐帧参数求值 + 记忆化
    ├─ graph.ts         帧级节点图（clip/transition/composite）拓扑与 dirty
    ├─ migration.ts     schemaVersion 迁移
    └─ registry.ts      EffectRegistry（内置 + 插件注册）
  effects-shaders/   GLSL + 构建期编译校验 + 反射生成 uniform 表
  effects-render/    WebGL2 RHI、纹理池、FBO ping-pong、调度器、合成器
  effects-library/   内置效果与转场的 Definition + shader 绑定
  effects-export/    Worker 渲染循环、编码适配、进度/取消、一致性自检
apps/web/            UI 与时间线（他组），消费 effects-* 的公开 API
```

依赖方向严格单向：`library → core`、`render → core`、`export → render`，`core` 不得 import 任何 GPU/DOM 代码（保证可在 Node 中独立验证）。

### 4.2 单帧渲染流程

```
时间线引擎给出 FrameGraph(frame)
        │
        ▼
[1] 参数求值：对每个 EffectInstance 求值所有 animated 参数（缓存命中则复用）
        │
        ▼
[2] 图层循环：
      source VideoFrame → 上传/转换（sRGB→linear，可选 16F）
        → 效果栈（逐效果 ping-pong FBO，分 pass）
        → 遮罩求值（生成 alpha 纹理，作为最后 pass 的输入）
        → 写入图层纹理
        │
        ▼
[3] 合成：按 z-order 与 blendMode 预乘 alpha 合成到输出 FBO
        │   （转场节点在这一步展开：from/to 两个子树先渲染，再按 progress 混合）
        ▼
[4] 输出：预览 → canvas（或 ImageBitmap）；导出 → VideoFrame 交给编码器
```

### 4.3 关键不变量

1. **效果不修改源帧**：所有 pass 读写不同纹理，源 `VideoFrame` 只读。
2. **参数求值纯函数**：`evaluate(instance, frame) → values`，无副作用，可缓存。
3. **渲染顺序确定**：效果栈自底向上；节点图按显式 z；同一项目在任意时刻渲染结果一致。
4. **失败局部化**：任一效果编译/执行失败只影响该效果（跳过 + 报错事件），不中断整帧。
5. **资源有界**：纹理池固定上限，超限走降级而不是无限分配。

---

## 5. 里程碑

> 每周工作量按“2 人全职”估算。R = 渲染负责人，T = 工具链/导出负责人。每两周一次 demo 验收。

### M0 · 地基（W1）

**目标**：能渲染一张视频帧并形成开发闭环。

| 任务 | 负责 | 产出 |
|---|---|---|
| pnpm monorepo 初始化、TS 严格模式、ESLint/Prettier | T | 仓库骨架 |
| `effects-core` 类型骨架：ParamSchema、EffectDefinition、FrameGraph | R | `schema.ts` |
| WebGL2 RHI：context 创建、能力探测、纹理/FBO 池、全屏 quad、program 缓存 | R | `rhi.ts` |
| shader 构建链：GLSL → 编译校验 → uniform 反射元数据 | T | `effects-shaders` 构建脚本 |
| 播放时钟适配 stub（假帧：棋盘/渐变/纯色生成器） | T | 不阻塞后续开发 |
| 与时间线/解码组对齐 CONTRACTS v1（**本周必须完成**） | R+T | 会议纪要 + 契约修订 |

**退出条件**：720p 直通（upload→输出）稳定 60 fps；契约文档签字。

### M1 · 参数与关键帧（W2–W3）

| 任务 | 负责 | 产出 |
|---|---|---|
| ParamSchema 校验与默认值填充；参数夹取、NaN 防护 | R | `schema.ts` 完整 |
| 关键帧求值：linear / hold / cubic-bezier，二分查找，首尾外插（hold） | R | `keyframes.ts` |
| 逐帧求值缓存与 dirty 判定（参数变更只失效相关节点） | R | `evaluate.ts` |
| 效果栈执行器：ping-pong FBO、pass 调度、uniform 绑定 | R | `render/stack.ts` |
| 面板描述符生成器（含 UI 提示、分组、单位、范围） | T | `descriptors.ts` |
| 序列化/反序列化 + schemaVersion 迁移框架 | T | `migration.ts` |
| 撤销/重做集成钩子（命令式 API，不耦合 UI 库） | T | `commands.ts` |
| 曲线参数求值（单调三次）与 LUT 资源引用解析 | T | `curve.ts` / `lut.ts` |

**退出条件**：任意属性可打关键帧并正确播放；UI 组可用描述符渲染出参数面板（联调 demo）。

### M2 · 核心效果（W4–W5）

| 任务 | 负责 |
|---|---|
| 色彩：曝光、亮度对比、饱和度/自然饱和度、色温色调、黑白/单色 | R |
| 模糊：高斯（可分离多 pass）、方向模糊；锐化 | R |
| 3D LUT（三线性 + intensity 混合） | R |
| 变换：transform（位移/缩放/旋转/锚点）、裁剪 crop | T |
| vignette、grain（确定性）、pixelate | T |
| 每个效果在 demo 中与参考实现（如 AE/Resolve 同参数）人工比对 | R+T |
| 性能：1080p 3 层 8 效果压到 ≤ 33 ms（首轮优化：pass 合并、纹理格式） | R |

**退出条件**：CATALOG 中 M2 标注的效果全部完成并经 demo 人工比对确认；基准场景 S1 达到 30 fps。

### M3 · 合成与转场（W6–W7）

| 任务 | 负责 |
|---|---|
| 合成器：预乘 alpha、8 种 blend mode、z-order | R |
| 转场框架：双输入节点、progress 求值、缓动 | R |
| 转场实现：dissolve / wipe / slide / zoom / 模糊交叉 | R |
| 遮罩：矩形、椭圆、线性渐变；羽化、反转、扩展、动画参数 | T |
| 遮罩 UI 描述符（控制点数据结构，供 UI 组画手柄） | T |
| 图层组/嵌套合成（composite 节点） | T |

**退出条件**：两层叠加各 blend mode 视觉正确；5 个转场可参数化并在 demo 演示；遮罩动画可播放。

### M4 · 色键与光效（W8–W9）

| 任务 | 负责 |
|---|---|
| chroma key：相似度、边缘羽化、溢色抑制（despill）、收边 | R |
| 亮度键 luma key | R |
| glow/bloom：阈值 → 降采样 → 多次模糊 → 叠加；tint | R |
| light leak、chromatic aberration、glitch（确定性） | T |
| 质量档位（preview/high）对 glow/gaussian 的 pass 数切换 | T |
| 绿幕素材抠像质量人工验收（边缘溢色、despill 后肤色） | T |

**退出条件**：绿幕素材抠像边缘无明显溢色；S1 场景加入 glow 后仍 ≤ 33 ms（预览档）；导出档单独计时。

### M5 · 导出一致性（W10–W11）

| 任务 | 负责 |
|---|---|
| Worker + OffscreenCanvas 渲染循环：按帧时间戳驱动，非 rAF | R |
| 解码帧背压与生命周期（不 close 他组持有的帧；见 CONTRACTS §6） | R |
| WebCodecs 编码适配：VideoEncoder 配置、关键帧间隔、时间戳对齐 | T |
| 进度、取消、失败重试；导出中断后的清理 | T |
| 同帧预览 vs 导出抽帧比对（人工确认无可察觉差异） | T |
| 长素材导出稳定性（30 min、内存与句柄） | R |

**退出条件**：30 s 1080p30 导出 ≥ 1× 实时，抽帧比对无可察觉差异，取消/重试可用。

### M6 · 硬化与文档（W12）

| 任务 | 负责 |
|---|---|
| 能力探测与降级矩阵：无 WebCodecs / 无 16F / 弱 GPU / context lost | R |
| context lost 重建：资源重建、状态恢复、播放续播 | R |
| 内存长跑、纹理池上限与泄漏检测；GPU 资源统计面板 | T |
| 效果开发指南（如何新增效果：schema → shader → 比对 → 注册） | R |
| 插件 API 草案（第三方效果包格式、签名、隔离策略） | T |
| 性能报告与预算回填（PERF-BUDGET 实测数据） | T |

**退出条件**：低端机降级可用；文档齐全；基准稳定；发布验收清单全绿。

---

## 6. 排期总表

| 周 | R（渲染） | T（工具链/导出） | 里程碑 |
|---|---|---|---|
| W1 | RHI、纹理池、闭环直通 | monorepo、shader 构建、契约对齐 | M0 |
| W2 | 关键帧求值、栈执行器 | 描述符、序列化、迁移、撤销钩子 | M1 |
| W3 | dirty/缓存、曲线/LUT 求值 | 联调 UI 面板 | M1 |
| W4 | 色彩组效果 | 变换/裁剪、vignette | M2 |
| W5 | 高斯/方向模糊、锐化、LUT、首轮性能 | grain/pixelate、S1 基准 | M2 |
| W6 | 合成器、blend modes | 遮罩（形态 + 羽化） | M3 |
| W7 | 转场框架 + 5 个转场 | 遮罩动画、嵌套合成 | M3 |
| W8 | chroma key、luma key | glow | M4 |
| W9 | 质量档位、绿幕验收 | light leak、chromatic aberration、glitch | M4 |
| W10 | Worker 渲染循环、背压 | WebCodecs 编码、进度/取消 | M5 |
| W11 | 抽帧比对、长跑 | 重试、清理 | M5 |
| W12 | 降级矩阵、context lost | 内存长跑、文档、插件草案、性能报告 | M6 |

**里程碑评审**：W1、W3、W5、W7、W9、W11 各一次（与 demo 合并）。**范围变更冻结**：W8 之后不再新增效果，只修缺陷与调优。

---

## 7. 质量保障方式（不做自动化测试体系）

一期不做自动化测试基建（无 CI 测试门禁、无 golden 基线、无 E2E），质量保障方式：

1. **关键纯函数验证**：关键帧插值、参数求值、迁移用 Node 临时脚本手工验证边界情况（不要求框架与覆盖率）。
2. **效果比对**：每个新效果在 demo 中与参考实现（AE/Resolve 同参数）人工比对；随机类效果由 `(frame, seed)` 确定性保证结果可复现。
3. **性能观察**：开发期内置 debug 统计面板（GPU/CPU 毫秒、纹理占用），以 S1 场景手工压测。
4. **代码评审**：shader 与效果定义变更必须 PR review。

若后续团队决定引入自动化测试，可从 §7.1 的思路扩展，本期不排期。

---

## 8. 性能与降级策略

详见 [PERF-BUDGET.md](./PERF-BUDGET.md)。要点：

1. **预算**：1080p 单帧 33.3 ms（30 fps）中，解码/上传 ≤ 4 ms、特效 ≤ 12 ms、合成 ≤ 3 ms、present ≤ 2 ms，余量 ≥ 12 ms。
2. **成本模型**：每个效果声明 `costTier`（low/mid/high）与 `baseMs1080p`；当帧预算超限时按顺序：降预览分辨率 → 降低 quality 档 → 提示用户关闭高开销效果。
3. **预览降级**：代理分辨率 1/2、1/4；丢帧策略为“丢弃过期的待渲染帧”，不排队。
4. **纹理池**：RGBA8 池 32 槽、RGBA16F 池 16 槽；总预算 512 MB，超 400 MB 告警。
5. **导出档**：不受预览分辨率限制，按项目分辨率渲染；编码与渲染流水线重叠（渲染第 N+1 帧时编码第 N 帧）。

---

## 9. 风险登记册

| # | 风险 | 概率 | 影响 | 应对 |
|---|---|---|---|---|
| R1 | 解码组无法按帧同步交付 `VideoFrame`，或生命周期约定不清 | 高 | 高 | W1 定契约；开发期用假帧源；契约中明确所有权与背压；准备 `copyToTexture` 兜底路径 |
| R2 | 低端集显达不到 1080p 实时 | 中 | 高 | 代理分辨率 + 质量档 + 成本提示；性能预算前置到 M2 而非最后 |
| R3 | 导出与预览不一致（色彩/精度/时序） | 中 | 高 | 同路径渲染 + 同帧抽帧人工比对 + 随机效果固定 seed；导出前锁定 quality 档 |
| R4 | 浏览器 GPU 内存/上下文不稳定（标签页切换、驱动重置） | 中 | 中 | 纹理池上限、context lost 重建（M6）、显存监控 |
| R5 | 效果数量膨胀导致排期失控 | 高 | 中 | W8 冻结新增；CATALOG 分级（must/nice）；nice 项顺延 |
| R6 | Safari 半精度/色彩管理差异 | 中 | 中 | 输出端统一转 sRGB；无法对齐时降级 RGBA8 |
| R7 | LUT/光效素材版权 | 中 | 中 | 仅用 CC0/自研；素材入库需登记来源与许可 |
| R8 | UI 组对描述符能力预期不一致（曲线、LUT、遮罩手柄） | 中 | 中 | M1 联调 demo 强制走通；schema 增加 `ui` 提示字段 |

---

## 10. 协作与变更管理

### 10.1 每周节奏

- 周一：15 min 同步（契约变更、阻塞项）
- 周三：联调窗口（UI/时间线/解码组可提 issue）
- 周五：demo + 风险更新

### 10.2 契约变更流程

任何 `CONTRACTS.md` 的破坏性变更：提 PR → 双方 review → 更新 schemaVersion/迁移 → 通知 UI 与时间线组。**禁止口头变更。**

### 10.3 本组对外提供的 API（稳定面）

1. `EffectRegistry`：注册/查询效果定义、校验项目数据。
2. `EffectsRenderer`：attach、configure、renderPreview、renderFrameForExport、dispose、统计回调。
3. `describePanel(effectType)`：参数面板描述符。
4. `migrateProject(project)`：项目特效数据迁移。
5. 错误事件与错误码（见 CONTRACTS §8）。

---

## 11. 发布验收清单

- [ ] CATALOG 中 must 级效果/转场/遮罩全部实现并经 demo 比对确认
- [ ] S1 基准 1080p30 ≤ 33 ms，S2（导出）≥ 1× 实时
- [ ] 导出与预览同帧抽帧比对无可察觉差异
- [ ] 异常场景人工验证：坏 shader、缺 LUT、NaN 参数、context lost、OOM 降级
- [ ] 30 min 长跑内存平稳，纹理池不超预算
- [ ] 项目 JSON 跨 3 个历史版本可打开（迁移）
- [ ] 效果开发指南、插件草案、性能报告交付
- [ ] 与时间线/解码/UI 组的联调清单签字

---

## 12. 术语

| 术语 | 含义 |
|---|---|
| FrameGraph | 某一帧的完整渲染输入：图层、转场子树、分辨率、输出配置 |
| EffectInstance | 用户加到片段上的一个效果实例（含参数与关键帧） |
| EffectDefinition | 效果“类型”的定义：参数 schema、pass 列表、成本 |
| ping-pong FBO | 两个 FBO 交替读写，实现逐效果串联 |
| quality 档 | preview / high，控制 pass 数与采样精度 |
| 代理分辨率 | 预览时按 1/2、1/4 降采样渲染再放大显示 |
| RHI | Render Hardware Interface，对 WebGL2 的薄封装层 |
