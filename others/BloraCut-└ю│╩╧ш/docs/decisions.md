# P0 决策与能力验证记录

状态：工作记录；不替代总负责人批准的共享接口契约或 renderer 决策。

## 当前环境核验（2026-11-26）

- Node.js：24.13.1（2026-11-29 复核为 24.11.0）；产品包要求 Node.js >=22。
- Blora CLI：`0.1.0-beta.3`。`blora --help` 显示独立命令行 harness；`blora acp --help` 仅说明 ACP over stdin/stdout，没有可见的 permissions/tool allowlist、proposal-only 或 mock 开关。安装包是 GPL-3.0-or-later 的 binary installer；当前没有本地 Node SDK/source 证明 ACP 的工具限制、事件顺序、重连、取消、session 生命周期或无模型 mock 能力。未启动/调用真实 Agent。基于本机证据，当前不允许生产服务启动此 subprocess；需拿到匹配版本源码/协议文档，完成 fake ACP subprocess/权限隔离测试并审查 GPL 后再重评。不要把 CLI 本机存在视为 P2 完成。
- `ffmpeg`/`ffprobe` 可执行。已生成 160×90、12fps、2 秒合成 H.264/AAC 媒体；通过单视频轨连续片段 PoC 输出 MP4，并用 ffprobe 验证 video/audio 流及约 2 秒时长，统一 Job 能完成并下载产物；带时间线间隙输入会拒绝，任务取消/超时会清理输出。当前另有真实有界分析：只接受服务端 assetId 对应视频，按名义帧率等间隔最多抽样 5 帧，每帧 scale/pad 为 160×90 RGB24，stdout 固定上限；亮度为 gamma-encoded RGB 的 Rec.709 luma 平均后取帧中位数，saturation 为每像素 (max-min)/max 平均后取帧中位数。结论仅是确定性技术代理，VFR/色彩元数据、短场景、感知饱和度均有限制；指标仅进入 Job result/advisory，不自动修改 timeline。渲染 PoC 只证明本机有限子集可行，尚未验证浏览器自动播放、授权真实素材、音画复杂同步、长视频/资源上限、GPU/并发、生产 renderer 决策或编码许可。PoC 固定输出 H.264/AAC 仅作测试，不等于团队批准 codec。
- 设计参考和 Blora 均涉及 GPL 许可；当前 UI 未复制归档代码/图像。发布前仍需团队审查许可证与分发义务。

## 尚待总负责人确认（共享契约仍为讨论稿）

1. 时间轴规范采用浮点秒、整数 tick 还是帧；混合帧率舍入、片段边界和时长求值。
2. 项目/sequence/track/clip schema，空隙/重叠、多轨路由、原声与 BGM 增益/淡入淡出语义。
3. revision/edit record 与撤销/重做持久化模型、operation 白名单、Proposal 用户确认及冲突行为。
4. Effect/Keyframe 表达与共享 registry；当前不同计划在秒/帧及字段命名上不一致。
5. Job 状态终态、取消/重试/幂等、重启恢复、SSE 持久序列和临时产物保留策略。
6. 首期本地/托管运行边界、资产导入/存储目录/格式/大小/素材规模，以及公开部署认证授权。
7. Blora Node 集成协议/版本与 GPL 分发方式；B 的唯一 renderer、编码格式、资源预算、产物留存。

## 功能组算法 PoC（非共享契约）

`src/core/group-prototypes.js` 提供纯函数：constant speed 反算/时长/数值 atempo factor chain，调用方范围的调色参数规范化，normalized metrics fixture 的 deterministic look recommendation，draft BGM trim/gain/fade envelope，opaque numeric keyframe 插值/单调 curve mapping。API `/api/prototypes/:functionName` 只计算并返回结果、不写 Project/Timeline/revision/audit。主工作台已增加短暂 browser audition：仅连续单视频轨、1×无效果可作 timeline preview；CSS filter 与单独 BGM element 只存在当前页面内，不产生项目 operation。浏览器 E2E 已于 2026-11-29 跑通：改用 playwright-core（devDependency，无运行时依赖）+ 本机已安装 Chrome channel，headless、默认 sandbox、当前用户运行，不下载浏览器、不改权限、不绕过 sandbox；此前 exit 133 是 nobody 用户下 crashpad 缺可写目录所致，正常用户会话不复现。E2E 覆盖建项目/加轨/undo/redo/上传/加片段/刷新恢复/demo proposal 接受（`npm run test:e2e`）。窄屏与完整可访问性验收仍未做；也未接真实 Agent、正式多轨混音或 renderer。默认范围/阈值是本地示例参数，不等于产品认可值。

## Advisory review 原型（未应用）

Analyze Job 若结果完整且建议 actionable，会与 Job result 在同一 project-store mutation 中建立独立 `advisories[]` 记录，绑定 sourceJobId、assetId、baseRevision、methodVersion 和 recommendation snapshot。Recommendation snapshot 含 `schemaVersion`、`presetId`/`presetIds`、可选的 `structuredEffect`/`structuredEffects`（共享 `{effectId,type,params,keyframes}` 形状）与 reasons；API 只接受注册表内 type 和参数域，旧版有限数值 `params` 记录仍可审核。Review-only 的 accept/reject/stale 状态和 auditLog 可审计；accept 只表示用户确认查看建议（`applied:false`），不构成 EditProposal，不写 timeline、不加 revision，不会影响 render。该结构化建议仍不能取代待总负责人批准的正式共享 Effect schema。

## 原型偏离提示

当前产品 `schemaVersion: 1` 只是本地原型格式；revision history 暂存在项目对象中，Job 为 queued mock，SSE 是一次响应式状态事件回放。必须在批准共享 schema 后写正式 migration/adapter，不可直接将本原型字段宣称为冻结 v1。

## 2026-11-29 工程修复记录（不改变待裁决状态）

- POST /api/jobs 的 validation/idempotency/调度从 `api/app.js` 迁入 `application/job-workflow.js`（错误码/status/检查顺序保持一致，新增 `test/job-workflow.test.js`）。
- Web 前端按 module-map 拆分完成：`index.html` 仅剩 document shell；样式在 `styles.css`；composition 在 `web/app.js`；共享 state/API/preferences 在 `web/lib/`；五个 feature panel 在 `web/features/`（新增导出面板后为六个），通过注入 callbacks 操作唯一 project state。服务端静态路由带路径白名单 + webRoot 前缀校验，越界/未知模块返回 404。
- 修复两个真实缺陷：(1) `core/media.js` 上传中途失败（如超限）时 write stream 未先 destroy/close 即 rm，可能把部分写入的文件残留在媒体目录；现先 destroy、等 close 再删除。(2) 预览占位层/画布溢出会遮挡 transport 按钮点击（E2E 发现）；placeholder 设 pointer-events:none，canvas 加 overflow:hidden。
- 测试基建：`test/helpers/ffmpeg.js` 统一尊重 FFMPEG_PATH/FFPROBE_PATH，ffmpeg 缺失时相关用例显式 skip 并给出可执行提示（此前报 "Unable to create fixture: undefined"）；health/log 测试改为与实际依赖可用性一致断言。`npm run check` 改为 scripts/check.js 自动发现全部模块。
- 本机 ffmpeg/ffprobe 曾整体缺失（与 2026-11-26 核验记录不符，环境已变化）；现以 `.tools/`（gitignored）本地二进制 + FFMPEG_PATH/FFPROBE_PATH 恢复全量 68 项单测通过。`.tools` 内二进制来源为 npm @ffmpeg-installer/@ffprobe-installer darwin-x64 包（evermeet tessus 构建，GPL），仅本机开发用，不随产品分发；正式分发许可仍属 P0 第 7 项待裁决。

## 2026-11-29 P3/里程碑 B 工作台导出面板（不改变待裁决状态）

- 新增 `web/features/export.js` 与顶栏“导出”入口（`<dialog>`）：选择当前 revision 的单一视频轨，经既有 `POST /api/jobs`（kind: render，带 revision/trackId 与 Idempotency-Key）提交，SSE 进度 + 轮询兜底，支持取消、失败原因显示；完成后在浏览器播放并下载 `GET /api/jobs/:jobId/result` 产物。
- 边界仍是 PoC 子集：单视频轨、连续无空隙、1×、无效果、H.264/AAC MP4；不作为正式导出管线，也不改变第 8 项 renderer/codec 待裁决。产物留存/TTL、多轨、进度持久化与授权真实素材音画同步验收仍未做。
- 同时补齐布局可发现性：顶栏“重置布局”清除本机尺寸偏好并恢复默认/折叠状态；“素材/Agent”窄屏标签按钮输出 `aria-expanded`，Escape 关闭抽屉。
- 浏览器核验（playwright-core + 本机 Chrome，1440×900 与 390×780）：导出成功产物可播放（160×90、约 2–3s）并可下载；取消后回到可重试状态；无视频轨时导出按钮禁用；窄屏无整页横向溢出、导出弹窗不越界。该流程已并入 `npm run test:e2e`。
