# BloraCut App

BloraCut 的本地 Node.js 模块化单体工作台。当前为 P1 原型及 P2 审核流程/ P3 renderer PoC 的一部分，仍不是总计划完成状态，也不是可用于生产或公开部署的完整剪辑器。总计划的共享接口契约仍是讨论稿；代码中 `schemaVersion: 1` 是本地原型格式，不代表团队批准/冻结的共享 schema v1。

## 环境与运行

- Node.js 22 或更新版本（开发环境验证 Node 24）
- 无第三方运行时依赖

```sh
npm run dev
# 打开 http://127.0.0.1:3000
```

`PORT` 可指定端口；`LOG_LEVEL` 支持 `error|warn|info|debug`（默认 `info`），服务启动和 HTTP 请求以 JSON Lines 写入 stderr（包含 request id、路径模板、状态码和耗时，不包含查询字符串、请求体、媒体路径或 FFmpeg 命令）；`FFMPEG_PATH`/`FFPROBE_PATH` 可指定受信任可执行文件。`BLORACUT_DATA_FILE` 可指定数据 JSON 文件，默认是当前工作目录下 `data/projects.json`。数据文件写入权限为仅当前用户可读写，并通过临时文件 + rename 更新。可用下面的本地工具创建新目录形式的 bundle 和只读校验；无 restore/覆盖能力：

```sh
# 先正常停止 BloraCut，避免跨进程快照不一致
npm run backup -- /safe/path/bloracut-backup-2026-11-26
npm run backup:verify -- /safe/path/bloracut-backup-2026-11-26
npm run backup:preview -- /safe/path/bloracut-backup-2026-11-26
```

Bundle 包含项目 JSON 与其引用的受控媒体文件，记录每个 member 的 SHA-256/size；render outputs、未引用媒体不包含，并在 manifest 统计 orphan/metadata-only assets。默认限制 5000 个成员、单媒体文件 2 GiB、项目 store 32 MiB、总计 4 GiB、manifest 1 MiB。目标必须是不存在的新目录，且在 live data/media/render roots 之外；遇引用媒体缺失、symlink、拷贝期间源变动或完整性错误即失败，不会修改源数据。此为 offline best-effort 快照，不是全局原子备份；校验与 preview 只读。`schemaVersion:1` 仍是本地 prototype 格式，bundle 不提供共享 schema 兼容保证。没有 restore/import 功能；请勿把它用于覆盖恢复。当前 store 仍无跨进程锁或正式迁移框架。服务固定监听 `127.0.0.1`，没有认证，不可直接暴露到局域网或公网。

## 当前实现边界

- 项目持久化、项目读取/列表、素材元数据登记及媒体文件流式导入到本地受控目录。存储文件名由服务端生成，不接受客户端路径。单文件默认限制 100 MiB，可由 `BLORACUT_MAX_UPLOAD_BYTES` 调整（1 MiB–2 GiB）；媒体目录由 `BLORACUT_MEDIA_DIR` 指定，默认为 `data/media`。
- 通过 `track.add`、`clip.add`、`clip.move`、`clip.remove` 操作基础时间线；revision 乐观冲突保护和内存历史 undo/redo。时间用浮点秒只是待评审的本地原型选择；操作与提案决定写入本地 auditLog。
- `POST /api/jobs` 创建 Job，可查询、按 `Last-Event-ID` 回放事件、取消，并支持项目级幂等键。当前真实 worker 为 `analyze` 与 `render`，其余已声明 kind 仍会停在 queued 且不执行。`render` 是显式调用的 FFmpeg PoC：只支持连续单视频轨、1×、无效果，输出 H.264/AAC MP4 并校验时长；不是批准的正式 renderer/codec。`analyze` 对已导入视频执行有界 RGB24 抽样并生成 advisory，不修改时间线或 revision。服务重启会将 running 任务标记失败，不自动重复执行；probe 当前在上传请求内同步完成，`proxy`/`agent` 尚无 worker。
- 工作台可以建/选项目、导入媒体、对符合子集的连续单视频轨进行时间线试听/seek、对所选片段保存常量倍率（0.25×–4×）和基础调色（亮度/对比度/饱和度/色温/轻锐化），以及独立 BGM gain/fade audition。变速与调色以结构化 operation 写入项目并可撤销；BGM 时间线试听仍是临时预览值，不保存、不导出。还可建/加/移动/删片段、撤销/重做、创建 mock job 并审核确定性演示 proposal（非 Agent 输出）。布局尺寸/开合偏好仅本机保存，顶栏提供“重置布局”。顶栏“导出”打开导出面板：对当前 revision 的单一视频轨提交 render Job，显示进度、支持取消与失败原因，完成后在浏览器播放并下载 MP4；它复用统一 Job/产物接口，仍是 PoC 子集而非正式导出。画面 `analyze` Job 现在支持已导入视频的受限 RGB24 抽样指标与确定性 advisory 建议；actionable 结果建立独立 pending review record，可确认“仅记录审核，不应用”或拒绝/标记过期；不会自动创建/接受编辑 proposal 或修改 revision。指标最多五帧、160×90，采用 Rec.709 gamma-encoded RGB luma 与 `(max-min)/max` 饱和度代理，不是感知色彩分析。真实 Blora Agent、正式 renderer/export、自动化浏览器验收与多人协作尚未实现。

## 总计划阶段状态（2026-12-02）

- **P0**：仅完成本机工具能力核验；共享 schema、Agent ACP 安全协议、媒体支持/资源限额、许可证和正式 renderer 决策仍待批准。
- **P1**：已实现本地原型核心、基础配置校验、request ID/结构化日志和依赖 health check；本地 schema 0→1 迁移与 running Job 重启恢复已有测试，但共享 schema 仍待冻结，项目/媒体 restore/import 与完整窄屏/可访问性验收仍缺失；本地非覆盖 backup/verify/preview 已实现。浏览器 E2E 已跑通（2026-11-29）：`npm run test:e2e` 用 playwright-core + 本机 Chrome channel（headless、默认 sandbox、不下载浏览器），覆盖建项目/时间线编辑/undo/redo/上传/刷新恢复/demo proposal 以及 render 导出（产物浏览器可播放、下载、取消）流程。
- **P2/A**：具备 deterministic demo proposal 的显式审核/接受/拒绝/过期处理；真实 Blora Agent adapter/session/SSE stream 尚未接入或验收。
- **P3/B**：具备单轨连续 1× 无效果 synthetic FFmpeg renderer PoC，且工作台已有导出面板（选择视频轨、进度/取消/失败、浏览器播放与下载产物）；正式 renderer/codec 决策、授权真实素材音画同步验收、规模/资源/分发预算及正式导出 UI（多轨/进度持久化/产物留存）仍未完成。
- **P4**：dyx 常量变速/基础调色已以结构化 operation 保存到时间线并接入工作台（参数表、纯函数、CSS 近似预览、API/时间线测试）；画面阈值建议、yCY 淡入淡出与 ycg 关键帧仍为纯逻辑 PoC。主工作台另有 timeline video 与 BGM 浏览器 audition，但不写入项目且不导出。现有 `analyze` 提供受限 RGB24 亮度和饱和度代理并生成 advisory，尚未实现感知色彩分析、正式多轨音频/高级效果 renderer 或多人协作；跨组 schema/能力评审和多人身份/租户隔离仍未完成。

P0 本机工具核验及尚未裁决事项见 [`docs/decisions.md`](docs/decisions.md)；供裁决会议使用的逐项清单见 [`docs/p0-decision-checklist.md`](docs/p0-decision-checklist.md)。基础变速/调色参数与 operation 的模块内部契约见 [`docs/speed-color-contract.md`](docs/speed-color-contract.md)。这些记录不冻结接口或导出选择。总计划位于仓库内 [`PLANS/PLANS/总计划与模块分工.md`](PLANS/PLANS/总计划与模块分工.md)。

功能组纯逻辑原型位于 `src/core/group-prototypes.js`，可通过只读计算 API `POST /api/prototypes/:functionName` 调用（请求 `{ "input": ... }`，或多参数函数使用 `{ "args": [...] }`）。它只返回计算结果，不保存或修改项目。默认调色范围/推荐阈值及音乐 gain/fade 语义仅是示例，必须由调用方显式确认；关键帧 time 是 opaque numeric prototype unit，不代表秒或帧。现有 renderer 会继续拒绝非 1× speed/effects。

## API（原型，非冻结契约）

- `GET /api/health` 返回 store/ffmpeg/ffprobe 的可用性；必要依赖不可用时返回 `503 degraded`。
- `GET|POST /api/projects`（创建：`{ "name": "项目名" }`）
- `GET /api/projects/:projectId`
- `GET|POST /api/projects/:projectId/assets`（登记元数据 `{kind, displayName, durationSec?}`）；`DELETE /api/projects/:projectId/assets/:assetId`（被片段引用时拒绝）
- `GET /api/projects/:projectId/advisories`；`POST /api/projects/:projectId/advisories/:advisoryId/accept|reject`（颜色建议只记录审核，不会应用）
- `POST /api/projects/:projectId/assets/upload`（原始媒体流，`application/octet-stream`，文件名放 `X-File-Name`）
- `GET|HEAD /api/projects/:projectId/assets/:assetId/media`（支持 Range）
- `POST /api/projects/:projectId/proposals` 与 `POST .../proposals/:proposalId/accept|reject`（deterministic demo only）
- `GET /api/projects/:projectId/timeline`
- `POST /api/projects/:projectId/operations`（要求 `baseRevision` 和白名单 operation：`track.add`、`clip.add`、`clip.move`、`clip.remove`、`clip.speed.set`、`effect.set`、`effect.remove`）
- `POST /api/projects/:projectId/undo|redo`（要求 `baseRevision`）
- `GET|POST /api/jobs`（GET 可用 `projectId` 过滤；POST 支持 `Idempotency-Key`，`kind: analyze` 需 `assetId`，`kind: render` 需 `revision` 和 `trackId`）、`GET /api/jobs/:jobId`、`GET /api/jobs/:jobId/events`、`POST /api/jobs/:jobId/cancel`、`GET /api/jobs/:jobId/result`（render PoC completed 后）；`analyze`/`render` 由对应 worker 驱动

错误统一为 `{ "error": { "code", "message", "details?" } }`。接口不提供用户/租户认证授权；只有本机单人开发时使用。

## 验证

```sh
npm test          # 使用 Node 自动发现并运行测试
npm run check     # scripts/check.js 自动发现全部 src/test/scripts 模块做语法门禁
npm run validate  # 合并门禁：check + test
npm run test:e2e  # 浏览器 E2E（devDependency playwright-core + 本机 Chrome，不下载浏览器）
```

GitHub Actions 会在 Pull Request 和 `main` push 上运行 `npm run validate`；该 CI 不把依赖本机 Chrome/FFmpeg 的 E2E 环境跳过计作成功验收。

媒体相关测试尊重 `FFMPEG_PATH`/`FFPROBE_PATH`。`npm run validate` 自动发现集成/API、模块边界和浏览器 E2E 套件。也可以通过 `npm run test:e2e` 单独运行浏览器场景。依赖 `playwright-core`、本机 Chrome 或 FFmpeg 的场景会按实际能力显式跳过。E2E skip 不算真实媒体验收通过。仍缺授权真实素材端到端验收、完整可访问性验收以及正式 renderer/codec 决策。

## 代码模块地图（便于组内认领）

模块职责、依赖方向、owner 与任务认领边界以 [`docs/module-map.md`](docs/module-map.md) 为准，避免在 README 复制易过期的文件清单。架构采用单一 Node 服务 composition root、分组 API routes、Application Job workflow/worker、Core domain modules，以及由唯一 ProjectStore mutation queue 保证原子性的 Project operations；浏览器按 panel、controller、composition 与唯一 Project state owner 拆分。新增或拆分模块时同步维护 module map、邻近测试和适用的静态资源 catalog；`npm run check` 会自动发现 JS 模块，并约束文件行数和单行宽度。

仓库具备模块级 owner 映射、边界门禁与 PR 协作记录模板，便于多人分工编辑；这不等于已实现多人身份/租户协作，也不证明真实并行冲突率已经下降。并行样本、范围重叠及冲突解决耗时仅按 [`docs/collaboration-log.md`](docs/collaboration-log.md) 中的实际观察周期报告；没有并行样本时不得宣称零冲突。

## 多人协作与许可约定

- 本目录是产品实现仓库；总计划等规划材料在仓库内 `PLANS/PLANS/`；`BloraDesign3-ARCHIVE/` 是独立设计归档仓库（嵌套 checkout，已在 .gitignore 排除，不随产品仓库提交）。
- 共享接口契约仍未冻结；将时间单位、音频混音、Effect/Keyframe 表达、Job 生命周期、首批 Agent operations 等讨论完成并获总负责人批准前，不把本地原型格式当跨组协议。
- Blora Agent 是独立 Rust harness；SDK/CLI 版本、协议、安全 PoC 和 GPL-3.0-or-later 分发影响需先核实。设计归档中的资产也需许可审查。当前工作台使用原创 HTML/CSS，不复制归档源码/素材。
- 功能组只能通过主应用共享数据和 Job 边界集成，不另建项目存储、主服务或正式导出器。
- 目录结构：`src/core` 领域/存储逻辑，`src/api` HTTP 适配，`src/web` 工作台；核心和 API 行为有对应 `test/` 测试。
