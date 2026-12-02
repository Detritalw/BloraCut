# 性能预算（PERF-BUDGET）

| 项 | 内容 |
|---|---|
| 文档版本 | v1.0（2026-11-25） |
| 适用 | 预览实时性与导出速度的预算分配、降级策略、测量方法 |
| 关联 | [PLAN.md](./PLAN.md) §8 · [CATALOG.md](./CATALOG.md) §9 |

---

## 1. 参考机型

| 档位 | 典型配置 | 预览目标 |
|---|---|---|
| 高（开发/演示机） | 独显 + 16GB | 1080p30 全效果流畅，余量 > 30% |
| 中（主流集显，**设计基准**） | 近 4 年集显（Iris Xe / Vega 级） | 1080p30 基准场景 ≤ 33 ms |
| 低（老旧集显/核显） | 2018 年前核显 | 降级到 960×540 或 1/2 scale 可用 |

所有预算数字以**中档集显**为准；高档机不作为验收依据。

---

## 2. 基准场景

| 场景 | 内容 | 用途 |
|---|---|---|
| S1 | 1080p30，3 条视频轨叠加（各 1 个 1080p 片段），共 8 个生效效果（blur、LUT、色彩 ×3、vignette、grain、opacity 动画），无转场 | 预览性能验收：≤ 33 ms/帧 |
| S2 | 与 S1 相同的项目，导出 30 s | 导出速度验收：≥ 1× 实时 |
| S3 | S1 + 1 个 glow + 1 个 chromaKey | 高开销效果压力：预览档允许降级，音画不脱 |
| S4 | 4K 项目直通（无效果） | 上传/合成管线压力 |
| S5 | 100 个效果实例（超量堆叠，仅压力测试） | 纹理池、dirty 求值的极端行为 |

---

## 3. 单帧时间预算（1080p，S1 场景，33.3 ms 总额）

| 阶段 | 预算 | 说明 |
|---|---|---|
| 解码帧交付（他组） | ≤ 4 ms | 从解码组拿到 VideoFrame 的等待摊销 |
| 上传 + 色彩转换 | ≤ 2 ms | 3 个 `texImage2D`（VideoFrame）+ sRGB→linear |
| 效果栈（8 个效果） | ≤ 12 ms | 平均 1.5 ms/效果；low 档 ≤ 1，mid ≤ 3.5，high 按档 |
| 遮罩 | ≤ 1.5 ms | 1 张 alpha 纹理生成 + 应用 |
| 合成（3 层 + 输出转换） | ≤ 3 ms | 预乘 alpha、blend、linear→sRGB |
| present / readback | ≤ 2 ms | canvas 上屏；导出为 readback，单独计 |
| **余量** | ≥ 8.8 ms | 吸收调度抖动、GC |

导出（S2）附加预算：readback ≤ 3 ms/帧、编码 ≤ 8 ms/帧（硬件编码），与渲染流水线重叠后目标 ≥ 1× 实时。

---

## 4. 单效果毫秒预算（1080p 单层，中档集显估计值）

> M2/M4 实测后回填实测列；实测 > 预算 1.5 倍视为不达标，需优化或降级。

| type | 档位 | 预算 ms | 实测 ms（待回填） | 备注 |
|---|---|---|---|---|
| exposure / brightnessContrast / saturation / temperatureTint / blackWhite | low | 0.5 | — | 单 pass 逐像素 |
| transform2D / crop / opacity | low | 0.5 | — | 与纹理采样合并 |
| vignette / grain / pixelate / lightLeak / chromaticAberration / lumaKey | low | 1.0 | — | 单 pass |
| sharpen / gauss 半径 ≤ 4 | low | 1.0 | — | |
| gaussianBlur（mid 档，半径 ≤ 12） | mid | 2.5 | — | 可分离两 pass |
| lut3D | mid | 2.0 | — | 3D 纹理三线性 |
| directionalBlur（16 samples） | high | 4.5 | — | 预览档减半采样 |
| chromaKey | mid | 3.0 | — | 2 pass（key + despill） |
| glow | high | 6.0 | — | 阈值 + 3 次下采样模糊 + 叠加 |
| 转场（crossDissolve/wipe/slide） | low | 1.5 | — | 双输入单 pass |
| 转场（zoomBlur/blurDissolve） | mid | 3.5 | — | 含模糊 pass |

---

## 5. 资源上限

| 资源 | 上限 | 超限行为 |
|---|---|---|
| 纹理池总内存 | 512 MB | 触发 `E_OOM` 降级链 |
| 单帧纹理槽（RGBA8 1080p ≈ 8.3 MB） | RGBA8 32 槽 / RGBA16F 16 槽 | 池外分配需审批式开关（debug） |
| 程序缓存 | 128 个 program | LRU 淘汰 |
| LUT 纹理 | 16 张 33³ RGBA16F | 超出提示用户移除 |
| 同时存在 VideoFrame（含 clone） | 8 | 超出强制 close 最旧 |
| 效果栈长度（单 clip） | 无硬限 | 每超 12 个效果，UI 提示性能风险 |

---

## 6. 降级策略（预览）

触发条件（任一）：连续 5 帧超预算（> 33 ms）、`E_OOM`、显存告警。

```
1. previewScale 1 → 0.5 → 0.25        （纹理开销降 4×/16×）
2. quality high → preview              （glow/gaussian pass 数与采样数减半）
3. 跳过高开销效果（cost.tier=high），从栈顶往下跳
4. 回退直通：仅合成，不跑效果栈，UI 横幅提示
```

恢复条件：连续 60 帧低于 24 ms 时逐级回升（先恢复效果，再升分辨率）。

导出**永不降级**：固定 `quality: "high"`、`previewScale: 1`；速度不达标时提示用户（渲染时长可预估），不静默降质。

---

## 7. 测量方法

1. **内置 debug 面板**（开发构建启用）：每帧 GPU/CPU 毫秒（`EXT_disjoint_timer_query_webgl2` 可用时用 GPU 计时，否则 CPU 粗计）、纹理池占用、效果逐项耗时、降级状态。
2. **采样口径**：连续渲染 300 帧，取 p50/p95；启动后前 60 帧（含编译）不计。
3. **对比口径**：改动前后同一场景、同一机型、同一浏览器版本；仅在 PR 描述中记录，不做自动门禁。
4. **导出计时**：从点击导出到编码完成（含收尾），另计纯渲染与纯编码两段，用于定位瓶颈。

---

## 8. 性能验收清单

- [ ] S1：中档集显 1080p30 p95 ≤ 33 ms
- [ ] S2：30 s 素材导出 ≥ 1× 实时
- [ ] S3：触发降级后音画不脱、可恢复
- [ ] S4：4K 直通预览可用（允许自动 1/2 scale）
- [ ] S5：100 效果不崩溃、纹理池不超限、可正常编辑
- [ ] 降级链每级可观察（状态面板 + UI 提示）
- [ ] 表 §4 实测列全部回填，超标项有优化记录或接受说明
