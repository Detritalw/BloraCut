# P0 决策与能力验证记录

状态：工作记录；不替代总负责人批准的共享接口契约或 renderer 决策。

## 当前环境核验（2026-11-26）

- Node.js：24.13.1；产品包要求 Node.js >=22。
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

`src/core/group-prototypes.js` 提供纯函数：constant speed 反算/时长/数值 atempo factor chain，调用方范围的调色参数规范化，normalized metrics fixture 的 deterministic look recommendation，draft BGM trim/gain/fade envelope，opaque numeric keyframe 插值/单调 curve mapping。API `/api/prototypes/:functionName` 只计算并返回结果、不写 Project/Timeline/revision/audit。主工作台已增加短暂 browser audition：仅连续单视频轨、1×无效果可作 timeline preview；CSS filter 与单独 BGM element 只存在当前页面内，不产生项目 operation。真实浏览器 E2E 未能验证：Playwright 对应 headless shell 缺失，系统 Chrome 在 nobody/default sandbox 下因 crashpad handler 缺 database 启动失败（exit 133）；未下载浏览器、改权限或绕过 sandbox；也未接真实画面分析、正式多轨混音或 renderer。默认范围/阈值是本地示例参数，不等于产品认可值。

## Advisory review 原型（未应用）

Analyze Job 若结果完整且建议 actionable，会与 Job result 在同一 project-store mutation 中建立独立 `advisories[]` 记录，绑定 sourceJobId、assetId、baseRevision、methodVersion 和 recommendation snapshot。Review-only 的 accept/reject/stale 状态和 auditLog 可审计；accept 只表示用户确认查看建议（`applied:false`），不构成 EditProposal，不写 timeline、不加 revision，不会影响 render。颜色参数范围当前仅做有限类型/有限数值校验，不能取代待批准的正式 Effect schema。

## 原型偏离提示

当前产品 `schemaVersion: 1` 只是本地原型格式；revision history 暂存在项目对象中，Job 为 queued mock，SSE 是一次响应式状态事件回放。必须在批准共享 schema 后写正式 migration/adapter，不可直接将本原型字段宣称为冻结 v1。
