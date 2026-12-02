# P0 裁决清单（供总负责人会议使用）

状态：工作稿，2026-11-29。依据 `PLANS/PLANS/总计划与模块分工.md` §6 P0 与 `docs/decisions.md`。
每项列出：现状证据 → 可选方案 → 影响面 → 建议。**本清单不冻结任何契约**；批准结果请回写 decisions.md 并升版共享 schema。

## 1. 时间单位（阻塞等级：高）

- 现状：renderer/analyzer/group-prototypes/preview 四处均用浮点秒；ycg 关键帧用 opaque numeric unit；`PLANS/PLANS/特效 ycg/ycg.md` 与 dyx 计划在秒/帧命名上不一致。
- 方案 A：浮点秒 + 明确舍入规则（迁移成本最低，混合帧率边界需定义容差）。
- 方案 B：整数 tick（如 1/100000s，专业 NLE 惯例；需要全量迁移现有 PoC 与测试）。
- 方案 C：帧号 + 序列帧率（对 VFR 素材不友好）。
- 影响：schema v1、全部 operation 参数域、renderer 拼接容差（当前 1ms）、关键帧 registry。
- 建议：越晚裁决迁移成本越大；先定单位再冻结 schema。

## 2. Project/Track/Clip schema 最小字段（阻塞等级：高）

- 现状：本地 `schemaVersion:1` 是原型格式；空隙允许、重叠未定义；多轨路由/原声与 BGM gain/fade 语义仅在 group-prototypes 有示例实现。
- 待裁决：空隙/重叠政策、多轨混音求值顺序、gain/fade 曲线类型、image kind 是否首期保留。
- 影响：domain.js 校验、renderer 序列语义、yCY/dyx 组接口。

## 3. revision/undo 持久化模型（阻塞等级：中）

- 现状：history/redoStack 全量 timeline 快照存于项目对象内，随 projects.json 整体重写；无跨进程锁。
- 待裁决：快照 vs operation log、历史上限、undo 是否跨会话、audit 与 edit record 关系。
- 影响：store 事务边界、备份 bundle 大小、多人阶段冲突合并。

## 4. Effect/Keyframe registry（阻塞等级：中）

- 现状：clip.effects 恒为空数组；调色参数只有有限数值校验；CSS audition 与导出语义未对齐。
- 待裁决：首批 effect 类型（brightness/contrast/saturation/temperature?）、参数域、关键帧插值类型、registry 版本化方式。
- 影响：P4 各组交付格式、正式 renderer 能力面。

## 5. Job 生命周期（阻塞等级：中）

- 现状：queued/running/completed/failed/cancelled 已实现且有测试；SSE 是一次性回放非长连接；幂等键 per-project；重启 running→failed 不自动重试；产物无保留策略。
- 待裁决：终态集合是否冻结、重试策略、SSE 持久序列/断线补取协议、render 产物 TTL 与配额。
- 影响：P2 Agent run 事件映射、P3 导出 UX。

## 6. 运行边界与媒体限额（阻塞等级：中）

- 现状：127.0.0.1 单人无认证；上传默认 100 MiB（1 MiB–2 GiB 可调）；分析≤5帧160×90、时长≤1h；render 输出≤512 MiB、超时 60s。
- 待裁决：以上数值是否成为正式预算；素材格式白名单；公开部署时的认证授权方案（首期后）。
- 影响：server.js 配置校验、B 组规模验收。

## 7. Blora 集成协议与 GPL 分发（阻塞等级：高，P2 硬前置）

- 现状：CLI 0.1.0-beta.3 为 GPL-3.0-or-later binary installer；总计划已核实 npm SDK `@bloret-crew/blora-agent-sdk 27.0.0-beta`（stdio JSON-RPC 管理 `blora sdk --stdio`）。ACP/SDK 的 permissions/tool allowlist、mock provider、session 生命周期尚无本地安全 PoC。产品仓库当前无 LICENSE 文件。
- 待裁决：(a) 取得匹配版本源码/协议文档并完成 fake subprocess 权限隔离测试；(b) GPL 分发方式（独立进程 + 安装器分发 vs 其他合规路径）与产品自身 LICENSE；(c) FFmpeg/编码器分发条件（本机 .tools 二进制仅开发用，不随产品分发）；(d) 设计归档资产许可审查。
- 影响：P2 一切真实接入、产品发布合法性。

## 8. 唯一 renderer 与编码路径（阻塞等级：高，P3 硬前置）

- 现状：ffmpeg-poc 仅支持连续单视频轨、1×、无效果 → H.264/AAC MP4；时长偏差容忍 max(0.15s,3%)；浏览器播放验证已由 E2E 基建具备条件但未对 render 产物做。
- 待裁决：正式 renderer 选型（FFmpeg 管线 vs 其他）、codec/容器、资源预算（并发/GPU/内存）、产物留存、B 验收样片清单。
- 影响：P3 全部工作、第 6 项预算数值。

---

### 可立即执行、不依赖会议的两件事（已完成，2026-11-29）

- 浏览器 E2E 环境修复并跑通（playwright-core + 本机 Chrome，默认 sandbox）。
- Web 前端按 module-map 拆分 + POST /jobs workflow 迁移（见 decisions.md 工程修复记录）。
