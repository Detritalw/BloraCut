# BloraCut 模块地图与多人协作约定

本文描述当前代码责任及推荐的并行所有权。它是开发协作约定，不冻结共享 Project/Timeline/Effect/Job schema，也不改变现有 API。

## 依赖方向

```text
src/server.js (runtime composition)
  └─ src/api/app.js (HTTP composition root)
       ├─ src/api/http.js + src/api/contracts/* (transport and pure API contracts)
       ├─ src/api/routes/* (route groups; injected context only)
       └─ src/application/* (cross-route workflow orchestration)
             ├─ src/core/projects.js (single state + mutation boundary)
             ├─ src/core/media.js
             ├─ src/core/analyzer.js
             └─ src/core/renderer.js

src/core/* never imports api/* or src/web/*.
src/web/app.js (browser composition root)
  ├─ src/web/lib/* (DOM, API, project state)
  ├─ src/web/features/* (panel UI; callbacks injected by app)
  └─ focused domains: analysis, assets, export, preview, review
       ↑ consumed by owning feature or composition root; never imports a panel
```

- Route modules不得 import `api/app.js` 或其他 route modules；共享的纯 API contract 放在 `api/contracts/`，services 由 composition root 显式注入。
- Core domain不得依赖 HTTP response、DOM、浏览器存储或 UI 文案。
- ProjectStore 的内存 JSON state 与 serialized mutation queue 由 `core/projects.js` 单一持有；文件 IO 由 `core/projects/file-persistence.js` 承担，schema migration 与 interrupted-job recovery 由 `core/projects/persistence.js` 纯逻辑处理；domain helpers 不创建第二个 store/queue。
- 媒体路径仅在 server/core 内解析；跨模块与浏览器只传 `projectId`/`assetId` 等稳定引用。
- Prototype/advisory 不等于已批准的 schema/operation。改变共享语义需独立评审，不能藏在纯拆文件变更中。

## 代码区域与建议 owner

生产代码、测试文件、fixture 与运行资产的责任归属均列于本表；覆盖测试要求新增路径必须只有一个 owner。

| 区域 | 当前/目标模块 | 责任范围 | 并行协作规则 |
|---|---|---|---|
| 协作基线与 CI | `.github/workflows/validate.yml`, `.github/pull_request_template.md`, `package.json`, `package-lock.json`, `README.md`, `docs/module-map.md`, `scripts/check.js`, `test/{module-map-coverage,source-map-coverage,collaboration-map-coverage}.test.js` | PR 与 main push 自动执行 Node 22 `npm ci`、`npm run validate`；Node 自动发现并运行测试，浏览器 E2E 也可通过 `npm run test:e2e` 单独运行；PR 模板要求声明 owner、文件范围、契约、共享边界与实际验证结果；独立 suites 分别覆盖测试、源码/资源、协作入口 owner；module map 定义开发入口与 owner 合约 | 由 integration owner 统筹；脚本、依赖/锁文件、CI 触发和协作规范同步调整；门禁变化需说明其保护的约束，不能把环境 skip 伪装为通过；测试调度调整不得减少 suite 范围 |
| 产品集成规划 | `PLANS/PLANS/总计划与模块分工.md`, `PLANS/PLANS/共享接口契约.md` | 总计划与共享接口讨论稿由产品总负责人维护；契约只作跨功能组协调基线，未经裁决不视为已批准 schema；变更需同步更新受影响功能组计划并标记未决项 |
| 产品决策记录 | `docs/decisions.md`, `docs/p0-decision-checklist.md` | 记录已裁决事项与待裁决 P0 选项；清单不自行冻结接口，决策批准后由产品集成 owner 回写并协调契约版本 |
| 并行协作观测 | `docs/collaboration-log.md` | 按实际并行观察周期记录工作包范围、路径交集、同文件冲突及解决耗时；维护跨周期可比较的数据，不将无样本周期计为零冲突 |
| 特效规划 | `PLANS/PLANS/特效 ycg/ycg.md`, `PLANS/PLANS/b114514 zbw/docs/effects/CATALOG.md`, `PLANS/PLANS/b114514 zbw/docs/effects/CONTRACTS.md`, `PLANS/PLANS/b114514 zbw/docs/effects/PERF-BUDGET.md`, `PLANS/PLANS/b114514 zbw/docs/effects/PLAN.md` | 特效工作组维护其计划、目录、契约提案和性能预算；共享 Effect/Keyframe schema 冲突提交产品集成 owner 裁决，不单方面修改共享契约 |
| 基础变速与调色规划 | `PLANS/PLANS/dyx变速，调色.md`, `docs/speed-color-contract.md` | 维护基础常量倍率和基础调色功能边界、参数表与结构化操作契约；共享 Effect/Clip 字段仍受产品集成规划约束 |
| 配乐规划 | `PLANS/PLANS/yCY配乐.md` | 维护配乐工作组计划与自身职责；共享时间线、音频增益及 Job contract 变更需与产品集成 owner 协调 |
| 运行配置与日志 | `src/server.js`, `src/core/logger.js` | 校验配置、创建 logger/store/media/analyzer/renderer、启动与关闭服务；logger 独占结构化日志格式/敏感字段过滤 | 初期由 integration owner 单独维护；日志 contract 变更需同步 request-handler 与 logger tests |
| Backup CLI | `src/cli/backup.js` | 解析 create/verify/preview 命令参数、调用 Backup facade 并映射进程退出码；不实现备份格式、文件遍历或校验逻辑 | CLI 参数与 stdout/stderr contract 归 CLI owner；备份格式和安全规则由 Backup domain owner 维护 |
| HTTP app composition | `src/api/app.js` | 唯一装配 services/workers/runner/router/request-handler 并创建 HTTP server；维护 server lifecycle | 只维护 dependency wiring/lifecycle，不实现 route dispatch 或 request/error policy；新 service 接线由 integration owner 协调 |
| HTTP request/error policy | `src/api/request-handler.js`, `src/api/http.js` | request-handler 负责 request id、route label/logging 与错误到 HTTP response 边界；http 提供 JSON/body transport helpers 与动态路径参数解码 | error/status/headers/body semantics 需 API contract review；不创建 server 或 route registry |
| HTTP route registry/precedence | `src/api/router.js`, `src/api/route-order.js` | router 组装 route groups 并 dispatch；route-order 是 route precedence 的单一声明 | 新 route 注册/顺序变化需 review precedence 与冲突路径；route handlers 不归此 owner |
| Project HTTP routes | `src/api/routes/projects.js` | 项目创建、读取及项目级 HTTP contract | 只消费注入的 Project service；公开响应或错误 contract 变更需 API review |
| Asset/media HTTP routes | `src/api/routes/{assets,media}.js` | Asset route 映射素材管理；Media route 映射上传、读取/范围传输及媒体 probe | 分别维护各自 HTTP contract；asset upload 仅调用 Media service 的 filename preflight，不重复维护媒体扩展名规则；跨素材/媒体传输变更协调 review |
| Job/render-result HTTP routes | `src/api/routes/{jobs,render-results}.js` | Job route 映射所有 Job HTTP endpoints 并调用注入的 application workflow；render-results route 独占产物读取/传输 contract | HTTP 层不拥有 runner 生命周期或 worker 执行规则；状态/schema 变更与 application/Store owners 协调 |
| Review HTTP routes | `src/api/routes/{advisories,proposals}.js` | Advisory 与 proposal 决策各自映射对应 Project service 操作 | 两组 route 不互相调用；决策/audit contract 变更与 Project domain owner 协调 |
| Timeline HTTP route/contract | `src/api/routes/timeline.js`, `src/api/contracts/timeline-validation.js` | timeline route 负责 HTTP 映射；validation contract 纯校验允许操作形状与素材源范围 | route 不实现领域校验或事务；公开 timeline contract 变更需 API 与 Project domain review |
| Web asset HTTP transport | `src/api/routes/web-assets.js`, `src/api/web-assets/{catalog,document}.js` | route 负责首页读取/传输；document 纯函数校验并替换 shell placeholders；catalog 独占静态资源白名单与路径映射 | 仅此组可读静态文件或处理文件路径；新资源目录/类型必须显式更新 catalog；文档组装逻辑不进入 route handler |
| Job runner lifecycle | `src/application/job-runner.js` | queued→running 调度、abort controller、process-local active set、取消/关闭及失败终态清理；只依赖 worker registry contract | runner 不依赖具体 worker 实现；取消终态不可被 late result 覆盖；与 Store Job state transition 合约协调 |
| Job submission workflow | `src/application/job-workflow.js` | POST /api/jobs 的提交前 validation、idempotency 与 Store create/runner scheduling | 预检不能代替 worker 对排队期间变化的执行期复核；request/status contract 需 API review；不维护 runner lifecycle |
| Job worker adapters | `src/application/job-workers/{analyze,render}.js` | 各自负责执行期输入/revision 复核、service 调用与 Store 完成提交 | worker 只通过注入 context 更新 Job；执行/取消错误映射分别归 worker contract；不能创建 runner 或第二份 Job state |
| Job worker registry | `src/application/job-workers/registry.js` | 唯一装配 worker handlers 与 service adapters | 新增已支持 Job kind 由 registry owner 接入；公开 kind/schema 则协调 workflow、Project Job schema 与 API owner；不改 runner 生命周期 |
| Dependency readiness | `src/application/dependency-health.js` | 带缓存/超时的 FFmpeg/FFprobe readiness 检查 | 只负责 dependency probe/status，不承担 Job worker 执行或 API request policy |
| ProjectStore composition/state | `src/core/projects.js` | 唯一持有 Project/Job state、serialized mutation queue、文件持久化接线与跨领域事务组合；公开 Store API 通过领域 adapter 装配 | 只由 integration owner 改动；不得复制 queue/state；Asset 删除与 timeline 引用检查、分析完成与 advisory 记录须保留同 mutation 原子性 |
| Project schema/recovery | `src/core/projects/{project-record,persistence,timeline-validation}.js` | `project-record.js` 独占初始 Project shape；`persistence.js` 独占 schema migration、Project/Asset/Job identity、Proposal/Advisory record 与跨实体来源引用校验及 interrupted-job recovery；`timeline-validation.js` 提供共享纯 Timeline/snapshot validator，允许历史快照引用已删除素材 | schema/version/recovery contract 需与 Store 与 file persistence 协调；纯逻辑不拥有文件 IO，validator 仅由 persistence 消费 |
| Project file persistence | `src/core/projects/file-persistence.js` | Project 文件读写、原子替换并调用纯逻辑 schema persistence | 独占文件 IO；migration 规则由 schema owner 维护 |
| Asset records/operations | `src/core/projects/{asset-record,assets}.js` | `asset-record.js` 只创建/删除 Asset record；`assets.js` 适配 Store 的素材操作 | 不拥有 state/queue；Asset 删除与 timeline 引用检查由 ProjectStore 在同一 mutation 组合 |
| Timeline domain operations | `src/core/projects/timeline.js` | optimistic revision check、timeline operation/revision/audit 与素材引用查询；领域层独立拒绝非法 operation，并限制 source range 在已知素材时长内，API 校验仅作为协议层早期反馈 | 不拥有 queue；ProjectStore 提供唯一 mutation boundary；operation contract 需与 API/Web timeline owners 协调 |
| Project history operations | `src/core/projects/{history,revision}.js` | history 负责 undo/redo；`revision.js` 统一定义可持久化 revision 的递增边界，由 Timeline、Proposal 与 history 操作复用 | 通过注入的 Store mutation boundary 操作；revision semantics 变更需协调 Timeline/ProjectStore |
| Job records/state operations | `src/core/projects/{job-record,jobs}.js` | `job-record.js` 独占纯 Job 创建/idempotency/状态转移/取消记录；`jobs.js` 作为 Store adapter，保留需与 Project/advisory 同事务的分析完成；sequence 耗尽时转移原子拒绝 | 不持有第二份 Job store/queue；状态转换与 worker/runner contract 需协调；分析完成与 advisory 创建保持原子 |
| Job event projection | `src/core/projects/{job-events,event-sequence}.js` | `job-events.js` 负责 SSE event 序列过滤和 DTO 投影；`event-sequence.js` 提供纯递增上限校验供 Job lifecycle 与 persistence 共用 | projection 不拥有状态；sequence helper 不依赖 persistence 或 Job record 实现 |
| Proposal operations | `src/core/projects/proposals.js` | proposal 业务规则与 Store operation adapter | 通过注入 Store mutation boundary 更新；accept/reject/audit contract 需协调 Web/API review owners |
| Advisory operations | `src/core/projects/advisories.js` | advisory 创建规则及 review operation adapter | 通过注入 Store mutation boundary 更新；分析完成创建 advisory 的事务由 ProjectStore/Job owner 组合 |
| Media service/API contract | `src/core/media.js`, `src/core/media/service.js`, `src/core/media/types.js`, `src/core/media/errors.js` | facade 只提供兼容 exports；service 负责受控路径 open/remove、filename preflight 与服务组装；types 独占扩展名/MIME/存储名 contract，Asset 与 Backup 复用纯存储名校验 | facade 不容纳实现；storage API/schema 变更需协调 upload/probe consumers、Project Asset 与 Backup；route 只能消费 `supportsFilename` |
| Media upload | `src/core/media/upload.js` | 限额流式写入、失败清理与媒体类型校验 | 只依赖已注入/导入的 media contract；不维护第二份扩展名规则；上传限制变化协调 service/API owners |
| Media probe | `src/core/media/probe.js` | ffprobe process、输出限制与 metadata normalization | probe process policy 可独立维护；metadata contract 变化协调 Analyzer/Renderer consumers |
| Analyzer | `src/core/analyzer.js`, `src/core/analyzer/{errors,frame-extractor,recommendation,sampling}.js`, `test/frame-extractor.test.js` | `analyzer.js` 负责资产校验、采样计划与分析结果编排；`frame-extractor.js` 负责受限 FFmpeg 进程生命周期与 RGB 帧解码；`sampling.js` 负责帧索引、RGB 指标和聚合；`recommendation.js` 独占生产测量结果 validation/recommendation，不依赖 prototype | 分析编排、采样/进程 worker 与生产推荐可分别维护；Analyzer 内核单测固定采样输入与子进程生命周期边界，`test/analyzer-module-boundaries.test.js` 固定 Analyzer 不依赖 Prototype；指标单位与 Effect contract 尚未冻结 |
| Prototype compatibility facade | `src/core/group-prototypes.js` | 显式维护实验 family 的兼容 exports，不包含算法实现 | 仅由 facade integration owner 更新；新增导出需与对应 family/API consumers 协调 |
| Prototype shared helpers | `src/core/group-prototypes/shared.js` | family 共用的纯数据/数值 helper | 不包含 family policy；helper contract 变化需通知全部 family owners |
| 基础变速与调色实现 | `src/core/speed-color/{contracts,speed,color,operations}.js` | 基础常量倍率、atempo 链、参数表、基础调色 pure functions 与结构化 operation 校验；不依赖 DOM/HTTP/renderer | 只由 dyx 维护；输出不得包含路径、URL 或命令文本；公开参数/操作语义变更需同步契约文档、时间线 operation 与 Web controls |
| Prototype speed family | `src/core/group-prototypes/speed.js` | speed 实验兼容导出，实际策略委托 `core/speed-color/speed.js` | 不新增第二套算法；仅维护兼容 re-export，生产时间线直接依赖 `speed-color` |
| Prototype color family | `src/core/group-prototypes/color.js` | color 实验指标/建议逻辑，并兼容 re-export `core/speed-color/color.js` | 指标/建议与基础调色分离；不新增第二套基础调色参数 |
| Prototype music family | `src/core/group-prototypes/music.js` | music 实验建议纯逻辑 | 只维护本 family；结果为 draft/advisory，不修改 Project/Job |
| Prototype keyframes family | `src/core/group-prototypes/keyframes.js` | keyframe 实验建议纯逻辑 | 只维护本 family；结果为 draft/advisory，不修改 Project/Job |
| Prototype HTTP route | `src/api/routes/prototypes.js` | 函数名 allowlist 与实验建议 API 输入/输出映射 | 不实现算法、不写 Project/Job；新增函数需同步 facade/API contract tests；production Analyzer 不得依赖 prototype suggestions |
| Renderer orchestration/contract | `src/core/renderer.js`, `src/core/renderer/errors.js` | 负责渲染编排、输入素材受控打开、输出大小/时长校验与 RenderResult DTO；errors 定义 renderer failure contract | orchestration 与 helper 可分别维护；DTO 字段变化需 Renderer、Project Job、API route、Web export owners 协调 |
| Render plan | `src/core/renderer/plan.js` | 输入约束、路径映射、filter graph/FFmpeg args 构造 | 不启动进程、不打开输出文件；支持序列语义仅按评审 contract 扩展 |
| Render process | `src/core/renderer/process.js` | FFmpeg 子进程生命周期、stderr 上限、超时和取消 | 不构造 domain plan/DTO；process contract 变化协调 renderer orchestration |
| Render output store | `src/core/renderer/output-store.js` | 受控 render artifact 文件打开 | 独占产物文件访问；HTTP route 只处理 stream，不解析 renderRoot |
| Backup facade/orchestration | `src/core/backup.js`, `src/core/backup/{create,verify,preview}.js` | facade 只提供兼容 exports；create 编排 snapshot/bundle；verify 与 preview 各自拥有 use-case，preview 直接使用 inspection 而不调用 verify | format/security contract 需显式 review；use-case 调用保持单向 |
| Backup inspection/format | `src/core/backup/{inspection,format,manifest-consistency,store-validation}.js` | inspection 验证成员路径/类型/大小/hash/清单一致性；format 拥有版本/限制 contract；store-validation 复用 Project persistence schema 校验后生成素材库存，manifest-consistency 检查 bundle 交叉引用 | schema/manifest format 变更需备份兼容 review；纯校验模块不做 IO |
| Backup filesystem safety/inventory | `src/core/backup/{copy,paths,media-inventory,bundle-inventory,errors}.js` | copy 限额复制、源变化检测与 SHA-256；paths 提供路径安全；inventory modules 各自盘点媒体与 bundle 内容 | 普通文件成员、媒体目录与 bundle 根目录可分 owner；路径与 symlink 安全规则变更需交叉 review |
| Browser app/state composition | `src/web/app.js`, `src/web/composition.js`, `src/web/lib/project-state.js` | app 创建 browser services 与唯一 Project state；composition 注入 callbacks、装配 panel/controller；project-state 独占 current-project state/revision mutation queue，generation 改变时拒绝过期 mutation，通知 callback 错误不毒化队列 | `app.js`/`composition.js` 是 integration surface；state callback contract 变化需各 panel owner 协调；不得复制 state/queue |
| Browser project navigation | `src/web/project-navigation.js` | 项目创建/列表、切换串行化、加载与初始化 | 只通过注入 callbacks 操作唯一 state；导航操作不可跨项目切换迁移 |
| Browser API client | `src/web/lib/api.js` | JSON API 请求与错误映射 | 公开 API contract 变化需 route owner review；不持有 Project state |
| Browser DOM/markup helpers | `src/web/lib/{query,html}.js` | query 提供 DOM 查询；html 提供 HTML escaping | 两个小型通用工具有意维持在独立 shared utility owner 下；行为变更需对应消费者测试 |
| Browser preferences | `src/web/lib/preferences.js` | 独立本地 layout preferences 与 reset 行为 | 不持有/修改 Project state；偏好 schema 变化需 layout owner 协调 |
| Web preview state/controller | `src/web/preview-controller.js`, `src/web/features/preview.js` | 拥有时间线时间/播放状态/seek，并连接视频 play/pause/seeked 与试听生命周期 | 不持久化 preview-only state；source-time mapping 变更需 clip-player/BGM owners 协调 |
| Web base speed/color controls | `src/web/lib/speed-color.js`, `src/web/features/clip-settings.js` | 浏览器参数表、CSS 近似 filter、片段选择与 `clip.speed.set` / `effect.set` / `effect.remove` 提交；通过唯一 Project mutation queue 保存 | 参数表必须与 `core/speed-color` 同步测试；不复制 Project state；panel selector 变更与 preview/timeline markup owners 协调 |
| Web preview media player | `src/web/preview/clip-player.js` | 视频源、媒体事件与 source-time 同步 | 不拥有 timeline playback state；媒体 source contract 变更需 preview controller review |
| Web preview sequence/presenter/clock | `src/web/preview/{sequence,presenter,timeline-clock}.js` | sequence 校验试听序列；presenter 管理播放头/状态 DOM；timeline-clock 提供有界 RAF 增量 | 纯序列校验、DOM projection 与时钟可各自维护；时间映射契约变更需 preview controller review |
| Web BGM audition | `src/web/bgm-preview-controller.js` | 音频对齐、淡入淡出与播放控制 | 不改 Project state/renderer；音频时间映射变化需 Preview controller review |
| Web export | `src/web/features/export.js`, `src/web/features/export.css`, `src/web/export/{job-controller,view}.js` | feature 负责 dialog 生命周期与任务协调；`export.css` 独占导出 dialog 样式；`view.js` 负责轨道选择、busy/status、错误及产物 DOM；`job-controller.js` 负责 render Job submit、SSE/polling、取消与终态回调 | 样式、view 与 transport 可分别维护；view 不持有 Job transport，job controller 不操作 DOM |
| Web asset panel behavior | `src/web/features/assets.js`, `src/web/assets/upload-controller.js` | 素材列表、上传和删除 UI；upload controller 映射上传请求与状态 | 不编辑 composition root 或 timeline command；DOM contract 变更需同步 Asset panel owner |
| Web timeline panel behavior | `src/web/features/timeline.js`, `src/web/timeline/{asset-clip-controller,presenter}.js` | timeline panel 显示与 command wiring；asset-clip controller 经唯一 mutation queue 提交加片；presenter 只输出已转义 markup | 不复制 Project state/queue；DOM 与 timeline operation contract 变更需同步相关 owner |
| Web analysis Job panel | `src/web/features/analysis-review.js`, `src/web/analysis/job-controller.js` | 分析 Job 提交、状态跟踪、取消与 UI 状态协调 | 通过注入 API/Project callbacks 工作；结果 markup 由 presenter 负责，决策动作由 advisory controller 负责 |
| Web analysis result presenter | `src/web/analysis/result-presenter.js` | 画面分析结果 HTML/指标/限制展示，并连接 advisory markup/bind contract | 只负责呈现与 escaping；不提交 Job、不改变 Project state |
| Web proposal review behavior | `src/web/features/proposals.js`, `src/web/review/proposal-controller.js` | proposal 展示及接受/拒绝交互 | 通过唯一 Project mutation boundary 更新；不拥有 advisory review 或 composition |
| Web advisory review behavior | `src/web/review/advisory-controller.js` | advisory review/记录/拒绝动作 | 通过注入的 API 与 project callbacks；与分析结果显示分离，decision/audit contract 变更需协调 |
| Web layout behavior | `src/web/features/layout.js` | 面板尺寸与折叠偏好 UI | 偏好由 `lib/preferences.js` 持久化；不修改 Project state |
| Web prototype controls | `src/web/analysis/prototype-demos.js` | 实验建议 demo 控件与只读 API 展示 | 不创建 proposal 或修改 Project；生产分析行为归 Analyzer owner |
| Web document shell | `src/web/index.html`, `test/web.test.js` | 仅维护页面 metadata、全局导航、工作区挂载顺序与 panel placeholder，不包含具体 panel DOM | panel owner 不编辑 shell；新增/重排 placeholder 需同步 web-assets assembly 与 shell test |
| Agent panel markup | `src/web/panels/agent.html` | 独占 Agent panel 静态 DOM/ID contract | DOM ID 与对应 feature/controller selectors 变更需同步；不改变 shell placeholder 编排 |
| Asset panel markup | `src/web/panels/assets.html` | 独占素材 panel 静态 DOM/ID contract | DOM ID 与对应 feature/controller selectors 变更需同步；不改变 shell placeholder 编排 |
| Export panel markup | `src/web/panels/export.html` | 独占导出 panel 与 export dialog 静态 DOM/ID contract | DOM ID 与对应 feature/controller selectors 变更需同步；不改变 shell placeholder 编排 |
| Preview panel markup | `src/web/panels/preview.html` | 独占预览 panel 静态 DOM/ID contract | DOM ID 与对应 feature/controller selectors 变更需同步；不改变 shell placeholder 编排 |
| Timeline panel markup | `src/web/panels/timeline.html` | 独占时间线 panel 静态 DOM/ID contract | DOM ID 与对应 feature/controller selectors 变更需同步；不改变 shell placeholder 编排 |
| Web shell/DOM integration tests | `test/web-document.test.js`, `test/web-dom-contract.test.js`, `test/web-asset-graph.test.js` | document assembly 的缺失/重复/未知占位符错误 contract、完整 DOM ID/selector、HTML/JS/CSS asset graph 与每份 partial 正好组装一次 | 跨 panel DOM/HTML resource 的测试归集成 owner；panel owner 只更新自己的静态 markup 与针对性测试 |
| Web style entrypoint | `src/web/styles.css` | 全局 CSS import order | 样式编排由 integration owner 维护；子样式内容不放回该文件 |
| Web design tokens | `src/web/styles/tokens.css` | 共享颜色、间距、字体与基础变量 | token 语义变更需各 CSS area owners review |
| Web layout styles | `src/web/styles/layout.css` | 工作区布局与面板基础结构样式 | 不编辑其他区域样式；布局 DOM contract 变更与 shell/panel owner 协调 |
| Web preview styles | `src/web/styles/preview.css` | Preview 区域样式 | 与 preview panel markup owner 协调 selector 变更 |
| Web timeline styles | `src/web/styles/timeline.css` | Timeline 区域样式 | 与 timeline panel markup owner 协调 selector 变更 |
| Web controls styles | `src/web/styles/controls.css` | 通用控件样式 | shared token contract 变更需 tokens owner 协调 |
| Web responsive styles | `src/web/styles/responsive.css` | 响应式与动效偏好样式 | 与各区域 owner review breakpoint/visibility contract |
| Web browser syntax tests | `test/web-module-syntax.test.js` | 自动发现并验证所有 browser JS module 可解析 | 与 CSS 模块 owner 分开维护；HTTP allowlist/transport suite 归 Web asset transport owner |
| API composition boundary tests | `test/api-composition-boundaries.test.js`, `test/api-router.test.js` | app/server lifecycle, router dependency wiring 与 route precedence | 变更 composition/precedence contract 时维护；不重复归入 individual route suites |
| API integration fixtures | `test/helpers/app.js`, `test/{api-input-errors,api-logging,api-request-handler,dependency-health,health-readiness,logger}.test.js` | app helper 提供隔离 HTTP server/ProjectStore 生命周期；测试分别保护 request parsing/security/logging、路径参数解码、错误映射、route precedence/readiness 与 logger contract | fixture lifecycle 变更需 app helper consumers 协调；route policy、request handling、logging tests 可分别认领 |
| API route contract tests | `test/{analysis-api,asset-api,job-routes,proposal-api,render-result-route,review-routes}.test.js`, `test/api-route-boundaries.test.js` | 各 route suite 独立验证对应 HTTP contract；route-boundaries 保护导入依赖 | route group tests 随对应 API owner 独立编辑；跨 route precedence 与公开 schema 需 API integration review |
| Application boundary tests | `test/application-module-boundaries.test.js` | 固定 runner 对 worker registry contract 的依赖边界 | application layer refactor 的独立 architecture owner |
| Job workflow/runner tests | `test/helpers/job-runner.js`, `test/{job-workflow,job-runner-cancellation,job-runner-registry,job-worker-analyze,job-worker-render,job-worker-registry}.test.js` | workflow submission/idempotency、runner cancellation/registry、worker execution/revalidation 与 runner dependency boundary 分 suite 验证；helper 提供 fake Store/tick | fake runner fixture 由此 owner 维护并协调 consumers；workflow、runner lifecycle、registry、worker tests 可分别维护；Job state contract 需 Project/API review |
| Timeline contract tests | `test/timeline-validation.test.js`, `test/timeline-job-api.test.js`, `test/timeline-routes.test.js` | 纯输入校验、Job cross-contract 与 timeline HTTP contract 分别保护 | API shape 和 domain operation 的跨层变化需 route/Project/Web owners 协调 |
| Project route contract tests | `test/project-routes.test.js` | 项目创建/读取 API contract | 对应 Project route owner 维护；Store schema contract 变化需 ProjectStore owner review |
| Renderer tests | `test/helpers/renderer.js`, `test/{renderer,renderer-config,render-output-store,render-plan,render-process,renderer-module-boundaries}.test.js` | helper 统一合成媒体与项目/时间线 fixture；renderer suite 验证渲染编排及不支持序列；renderer-config 验证输出资源限制；output-store suite 验证文件安全与打开边界；plan suite 纯测参数图；process suite 以 fake child 验证 spawn/错误/超时/取消；module-boundaries suite 固定 facade exports | core orchestration、配置边界、output-store、纯 plan、process lifecycle 与 public facade owners 可独立维护 |
| Media/Analyzer tests | `test/helpers/{media-file-fixture,media-server,analyzer,ffmpeg}.js`, `test/{analyzer-sampling,analyzer-recommendation,analyzer,media-module-boundaries,media-upload,media-probe}.test.js` | `media-file-fixture.js` 只管理合成媒体样本及临时目录；`media-server.js` 只配置 Media service 并复用 `helpers/app.js` 的 ProjectStore/HTTP server 生命周期；`ffmpeg.js` 统一探测可选 FFmpeg 依赖、可用视频编码器并执行测试媒体命令；analyzer helper 独占 analyzer workspace、合成分析视频及导入媒体过程；`analyzer-sampling.test.js` 纯测 RGB 公式、采样与聚合，`analyzer.test.js` 的资源限制构造测试不依赖 FFmpeg，其余测试验证 analyzer 与媒体/FFmpeg 集成；`analyzer-recommendation.test.js` 纯测生产指标校验与建议算法；`media-module-boundaries.test.js` 固定 facade 公共 exports；upload cleanup 与 ffprobe validation 分开验证 | analyzer orchestration、sampling 算法、生产 recommendation、media facade contract 与 storage/probe owners 可独立维护；共享 server lifecycle 仅由 app fixture owner 维护 |
| Render Job/API contract test | `test/render-job-api.test.js` | 验证 render Job/SSE/download 在 API、Job 与 Renderer 间的端到端接缝 | DTO/status/下载行为变化需 API、Project Job、Renderer 和 Web export owners review |
| Media API contract tests | `test/media-api.test.js`, `test/media-route.test.js` | 验证 Media upload/range HTTP adapter 与 Media storage service 的跨层行为；独立 route suite 验证 Range/HEAD 与文件句柄清理 | API 与 Media owners 共同 review；不要归给单一 Core 或 route 实现 owner |
| Web asset transport tests | `test/web-assets.test.js`, `test/web-asset-catalog.test.js` | 首页 document assembly、静态资源 allowlist/传输及越权路径拒绝 | API transport 与 Web asset owners 共同 review；catalog security contract 不放入泛化 route suite |
| ProjectStore integration/history tests | `test/helpers/project-store.js`, `test/project-store-integration.test.js`, `test/project-store-initialization.test.js`, `test/project-revision-history.test.js`, `test/project-asset-timeline-transaction.test.js` | helper 统一临时 Store 生命周期；integration 验证 restart restore 与 mutation queue；initialization suite 验证初始化失败可重试与并发 ready 合并；revision/history suite 验证 optimistic revision、undo/redo 与失败 operation 原子性；asset/timeline transaction suite 验证引用保护 | Store lifecycle fixture 与跨域 transaction tests 需 ProjectStore integration owner 协调 |
| Project record/timeline tests | `test/{project-record,asset-record,timeline-domain,timeline-store-operations}.test.js`, `test/project-record-boundaries.test.js` | Project/Asset record shape、timeline domain operation 与唯一 Store mutation boundary 分离验证 | 各领域行为独立维护；事务组合与公开 schema changes 由 integration owner review |
| Project Job/persistence tests | `test/project-job-boundaries.test.js`, `test/project-persistence-boundaries.test.js`, `test/project-jobs.test.js`, `test/job-record.test.js`, `test/project-job-events.test.js`, `test/project-persistence.test.js` | Job state/event projection 与 persistence/schema/recovery 各有独立 suites；边界 suite 固定纯 schema 与 Timeline validator 的依赖方向；持久化 suite 覆盖 schema 迁移、Job event sequence、Project revision、Timeline identity、Asset 引用、undo/redo 快照和审计日志序列 | Job terminal/recovery semantics 需 Store/application owner review；不修改无关 Project record/timeline tests |
| Project review domain tests | `test/project-review.test.js`, `test/project-advisories.test.js` | proposal decisions/audit 与 advisory decision rules 分别保护 | accept/reject/audit transaction 与分析完成/advisory 原子性需 ProjectStore integration review |
| Backup tests | `test/helpers/backup.js`, `test/backup-create.test.js`, `test/backup-verify.test.js`, `test/backup-bundle-inventory.test.js`, `test/backup-manifest-consistency.test.js`, `test/backup-cli.test.js`, `test/backup-module-boundaries.test.js` | helper 提供隔离的 store/media/render fixture；create suite 覆盖安全创建、输出流失败及 staging 清理，verify suite 覆盖成员完整性与哈希，bundle-inventory suite 覆盖根目录/媒体目录安全，manifest-consistency suite 纯测资产清单和媒体成员双向一致性，CLI suite 覆盖命令边界，module-boundaries suite 保护 use-case 单向依赖并锁定 facade exports | backup create、文件成员验证、目录完整性、清单一致性、CLI 与模块依赖/public facade owners 可独立编辑及运行 |
| Prototype tests | `test/prototype-{speed,color,music,keyframes}.test.js`, `test/prototype-routes.test.js`, `test/prototype-module-boundaries.test.js` | 每个纯算法家族独立验证范围、确定性和输入不变性；独立 module-boundaries suite 保护兼容 facade exports；route suite 验证 API 只读边界 | speed/color/music/keyframe algorithm owners 可独立维护；共享 facade exports 归集成协调，route contract 由 API owner 维护 |
| Speed/color module tests | `test/{speed-color-speed,speed-color-color,speed-color-operations,speed-color-controls,timeline-speed-color,timeline-speed-color-api}.test.js` | 验证倍率上下限、目标时长、atempo 链、调色参数/effect 映射、CSS 近似、浏览器/服务端参数同步、operation 白名单与时间线/API 原子持久化 | 由 dyx 与时间线/API operation owners 共同 review；不把实验指标/建议混入基础调色 |
| Browser preview/timeline tests | `test/{asset-clip-controller,bgm-preview-controller,preview-controller,preview-clip-player,preview-presenter,timeline-clock,timeline-presenter}.test.js` | preview playback/source mapping、BGM audition、timeline clock/presenter 与 asset-clip command 分 suite 验证 | preview state/time mapping 变更需 controller/clip-player/BGM owners 协调；共享媒体/RAF fixture 由 Browser test fixtures owner 维护 |
| Browser job/review tests | `test/{analysis-job-controller,export-job-controller,proposal-review-controller,prototype-demos}.test.js` | analysis/export Job event lifecycle 与 proposal review/mutation/stale refresh、prototype demo 独立验证 | Project review contract 需 API/Store owners review；SSE fixture 由 Browser test fixtures owner 维护 |
| Browser navigation/state tests | `test/{project-navigation,project-state}.test.js` | project switch serialization、单一 active state 与 mutation generation contract | state generation/callback interface 是共享集成边界；navigation 与 Project state 行为可分开维护 |
| Browser asset upload tests | `test/asset-upload-controller.test.js` | upload request/progress/error lifecycle | 与 Media API contract 变更协调；不归 preview clip controller suite |
| Browser test fixtures | `test/helpers/{event-source,fake-media,manual-frames}.js` | 共享 SSE、media element 与 RAF fixtures | fixture shape/lifecycle 变更需通知各 consumer suite；业务行为归对应 controller tests |
| Browser analysis presentation test | `test/analysis-result-presenter.test.js` | 验证结果 presenter 的 escaping、指标/限制展示与 advisory bind delegation | presenter contract 专属测试；advisory policy 归 review domain suites |
| Browser E2E scenarios | `test/e2e/{project-workbench,proposal-review,render-export}.e2e.test.js`, `test/e2e/helpers/project-scenario.js` | 场景 suite 分别负责项目/时间线恢复、提案审核、导出下载/取消；project-scenario 只封装浏览器中的项目编辑步骤 | 场景 owner 可独立维护；变更共享项目操作流程需协调场景 owners；不负责 browser/server lifecycle 或 media generation |
| Browser E2E lifecycle | `test/e2e/helpers/workbench.js` | 临时 ProjectStore/HTTP server/Chrome 生命周期、page error 汇总、环境能力 skip contract | lifecycle owner 维护 cleanup/启动条件；media fixture 与 UI 场景步骤分开维护 |
| Browser E2E media fixture | `test/e2e/helpers/media-fixture.js` | 生成浏览器场景使用的短 H.264/AAC 输入视频 | 编码参数/格式变化需 E2E scenario owners review；FFmpeg capability discovery/command wrapper 复用通用 helper |
| Generic source scanner | `test/architecture/source-scanner.js`, `test/architecture/source-scanner.test.js` | 统一静态 import/re-export/dynamic import 提取、相对导入解析与源码枚举 | 只提供通用源码分析原语，不承载 Web 或 module-map 专属策略 |
| Web feature import analyzer | `test/architecture/web-feature-imports.js`, `test/architecture/web-feature-imports.test.js` | 解析 Web feature sibling-import 约束所需的路径归属 | Web-specific policy 与通用 scanner 分开；由 Web boundary owner 维护 |
| Module-map scanner | `test/architecture/module-map-scanner.js`, `test/architecture/fixtures/index.js` | 提供路径枚举、glob 匹配、fixture consumer 与 owner 断言；fixture 为 scanner test 输入 | module-map 规则与 fixture consumer 算法变化需协作门禁 owner review |
| Core/dependency architecture tests | `test/module-boundaries.test.js`, `test/source-dependency-graph.test.js` | 固定 Core facade/layer dependencies 与全仓循环依赖禁止规则 | 只维护依赖架构约束，不含 Web panel contract |
| Browser architecture tests | `test/web-panel-boundaries.test.js`, `test/web-composition-boundaries.test.js`, `test/web-navigation-boundaries.test.js`, `test/web-import-boundaries.test.js` | 分别保护 panel import、所有 browser domain controller 对 Project state/preferences 的注入边界、composition/state、navigation 与 browser domain isolation | Web boundary contract 可按职责 suite 独立维护；持久状态只由 project-state/preferences owners 直接访问 |

## 并行开发规则

1. 先指派模块 owner，确认文件清单/公开 exports/错误和输入输出，再并行开发。
2. 开始编辑前，将申报文件范围与同一观察周期内其他工作包逐路径比较。范围相交时必须指定唯一文件 owner，并写明拆分交付顺序或解耦方案；只写“已协调”不算处理。合并后按实际修改文件复核申报范围。
3. `api/app.js`、`core/projects.js` Store composition/state queue、shared HTTP/error helpers、`web/lib/project-state.js` browser Project state、`package.json` 与 `package-lock.json` 是 shared integration surface，一次只由一名 integration owner 修改；依赖声明变化须与锁文件在同一改动中同步，脚本变更则需协调 CI 与本地验证入口；不要把新业务规则加回 facade。持久化文件 IO 归 `core/projects/file-persistence.js`，schema migration 与启动 job recovery 归纯逻辑 `core/projects/persistence.js`；浏览器唯一 Project state 由 `web/lib/project-state.js` 实例拥有，`web/app.js` 负责创建并注入 callbacks；偏好设置由 `web/lib/preferences.js` 单独拥有；feature 通过注入的 `getProject`/`setProject`/`requireProject`/`mutateProject` callbacks 访问或变更，不得导入 state owner、复制当前 Project 或自行创建 mutation queue。
4. `core/projects/{project-record,asset-record,timeline,assets,history,jobs,job-events,proposals,advisories}.js`、`core/backup/*`、`core/media/probe.js`、`core/renderer/{plan,process}.js`、`core/group-prototypes/*`、各 API route group 与 `web/features/*`/配套 controller 可按本表 owner 并行；公开输入输出需先对齐，Project operation 必须经唯一 Store mutation boundary，不得复制全局 state、Job store、HTTP server、route 或 renderer。
5. `npm run check`（scripts/check.js）自动发现 src/test/scripts 下全部 .js 做语法门禁，并约束 JS 源码、测试和脚本模块以及 `src/web` 下 HTML/CSS 均不超过 200 行；JS 单行不超过 800 字符，Web CSS/HTML 单行不超过 500 字符。职责扩展到阈值前应按 owner 抽分，不得通过压缩单行绕过可读性。HTML shell 按语义区域保持可读换行，不得插入改变 inline 文本的格式空白。语法门禁不需登记新增文件；新增职责模块仍须更新本地图、相邻测试与静态资源白名单（如适用）。测试沿用 `node:test` 和各自 tmpdir fixture。媒体测试通过 `test/helpers/ffmpeg.js` 尊重 `FFMPEG_PATH`/`FFPROBE_PATH`，并按所需 encoder 明确 skip。浏览器 E2E 按项目恢复、proposal review、render/export 三个 owner 场景拆于 `test/e2e/`，共享 `test/e2e/helpers/workbench.js`，用 `npm run test:e2e` 单独运行；普通场景需要 Chrome 与任一受支持 H.264 encoder，渲染验收额外要求 `libx264`，不得把跳过计作通过。
6. Pull request 的目标是 cohesive module + 兼容 facade + tests；单一职责模块应保持可独立理解，不得只为缩短文件引入彼此循环调用的小文件。兼容 facade 只供 composition root、CLI 与对外 route 使用；core 实现模块和 application worker 直接依赖职责模块。架构门禁按 owner 拆在 `test/module-boundaries.test.js`（Core facade/层依赖）、`test/application-module-boundaries.test.js`、`test/analyzer-module-boundaries.test.js`、`test/backup-module-boundaries.test.js`、`test/project-record-boundaries.test.js`、`test/project-job-boundaries.test.js`、`test/project-persistence-boundaries.test.js`、`test/api-route-boundaries.test.js`、`test/api-composition-boundaries.test.js`、`test/web-panel-boundaries.test.js`、`test/web-composition-boundaries.test.js`、`test/web-navigation-boundaries.test.js`、`test/web-import-boundaries.test.js` 与 `test/source-dependency-graph.test.js`；有意保留的兼容 barrel 必须显式列出 exports。新模块需同步更新静态资源白名单（如适用）、module map 和邻近测试。
7. 产品仓库已有共同基线提交（2026-11-29 `first commit`）；后续改动走正常 commit/PR 流程，不要用 clean/reset 清除他人未提交工作。`PLANS/` 规划材料已放入产品仓库根目录（原 `../PLANS/PLANS/` 路径保留为历史引用）。

## 任务认领边界

| 工作包 | 默认独立编辑范围 | 必须协调的共享边界 |
|---|---|---|
| Runtime/API composition | `src/server.js`、`src/api/{app,request-handler,router,http}.js` 与对应 composition/route 测试 | `server.js` 是进程生命周期与配置入口；`app.js` 是唯一 service/worker 装配点；`request-handler.js` 独占 HTTP 错误/logging policy；`http.js` 独占动态路径参数解码；`router.js` 独占 route precedence。新增服务由 integration owner 接线，其他 owner 不在领域任务里重复创建 server、store 或 runner |
| API route/contract | 单一 `src/api/routes/<group>.js`、对应 contract 与该 group 测试 | route 只做 HTTP 映射并用注入的 service/workflow；route 间不相互调用；公开 method/path/body/status/header/SSE/Range 变更需要 API contract review；多组联动由 API integration owner 协调 |
| ProjectStore integration | `src/core/projects.js` 与 ProjectStore integration tests | 唯一维护 state、mutation queue、adapter wiring 与跨域原子事务；领域实现交给下列 owner；不得复制 Store/state/queue |
| Project schema/persistence | `src/core/projects/{project-record,persistence,timeline-validation,file-persistence}.js` 与各自测试 | record shape、纯 migration/recovery、共享 Timeline/snapshot validator、Project/Asset/Timeline/Job identity、Proposal/Advisory record 及 Advisory 对已完成同 Project analyze Job/Asset 的引用、当前素材引用、历史快照与审计日志序列约束、文件 IO 各自维护；version/recovery contract 与 ProjectStore integration 协调 |
| Project domain operations | 单一 `src/core/projects/<domain-module>.js` 与对应测试（timeline/assets/history/jobs/job-record/job-events/proposals/advisories/asset-record） | 各 owner 只改自身领域模块；跨领域 mutation 不得移出 `projects.js`；Job/advisory、Asset/timeline 的原子操作由 integration owner 组合 |
| Media storage/service | `src/core/media/{upload,probe,service,types,errors}.js` 与 Media domain tests | Core media storage/metadata contract 独立维护；不得与 API route 同一认领范围；不得在 route 再定义文件类型/路径或绕过 Media facade |
| Asset/media HTTP transport | 单一 `src/api/routes/{assets,media}.js` group 与对应 HTTP tests | route 只映射 API contract 并调用注入的 Media/Project service；跨 upload/range contract 变化需 API 与 Media owners review |
| Job 类型扩展 | 专属 `src/application/job-workers/<kind>.js`、对应 domain adapter 与 worker contract 测试 | 若 kind 已被 Job persistence schema、workflow validator 和 API 接受，只需由 integration owner 在 `src/application/job-workers/registry.js` 注册；新增公开 kind 时另需协调 `src/application/job-workflow.js`、`src/core/projects/jobs.js` 状态/schema 与 `api/routes/jobs.js`/Web Job contract；runner 只依赖 registry contract，不能因为新 worker 修改 runner 生命周期；仅当依赖装配变化时由 integration owner 修改 `api/app.js`/`api/router.js` |
| Timeline contract/UI | `src/api/contracts/timeline-validation.js`、`src/api/routes/timeline.js` 或 `src/web/features/timeline.js`/`src/web/timeline/*` 中单一层级与对应测试 | API validation、HTTP transport、Store domain operation、Web command/UI 分层独立认领；operation contract 跨层变更需各 owner review，唯一 Store mutation boundary 不归此包 |
| Job HTTP/workflow | `src/api/routes/jobs.js`、`src/application/job-workflow.js` 与 `test/job-routes.test.js`/`test/job-workflow.test.js` | HTTP route 负责协议映射，workflow 负责提交前输入预检/idempotency/创建调度；预检不替代 worker 执行前针对排队期间变化的复核；不改 Job 持久化状态机或 runner 生命周期 |
| Job 执行生命周期 | `src/application/job-runner.js`、`src/application/job-workers/{analyze,render,registry}.js`、`test/helpers/job-runner.js`、`test/job-runner-{cancellation,registry}.test.js` 与 `test/job-worker-{analyze,render,registry}.test.js` | runner 负责唯一运行中集合、abort/cancel/close 和失败终态；registry 为唯一 worker 装配点；worker 在执行时复核 asset 可用性或 Project revision，处理提交后状态变化；worker 通过明确 context 注入，不能新建 runner 或 Job state；取消生命周期、worker 注册/失败策略和每个 worker 的测试分属独立 owner，fake Store/tick fixture 由 runner-test integration owner 维护 |
| Analysis/renderer | `src/core/analyzer.js`、`src/core/analyzer/{frame-extractor,recommendation,sampling,errors}.js`、`src/core/renderer.js`、`src/core/renderer/{output-store,plan,process,errors}.js` 与各自测试 | analyzer orchestration、sampling、生产推荐、render plan、output-store 与 process lifecycle 分属独立 owner；facade/对外 exports 与 API composition 是集成边界；共享媒体存储格式、Job 终态与 RenderResult DTO（含持久化 filename 到下载打开）需协调 |
| Prototype algorithms | 单一 `src/core/group-prototypes/<family>.js` 与同 family 纯逻辑测试 | 算法结果为 draft/advisory，不得修改 Project/Job；输入输出字段变更需与 Web/API demo adapter owner 协调；兼容 facade exports 由 integration owner 维护 |
| Web preview | `src/web/preview/**`、`src/web/preview-controller.js`、`src/web/bgm-preview-controller.js`、`src/web/features/preview.js` 与专属测试 | clock/source-time mapping、video/BGM audition contract 可分别维护；不改唯一 Project state；panel selectors 变更需 Preview markup owner 协调 |
| Web export | `src/web/export/**`、`src/web/features/{export.js,export.css}` 与专属测试 | Job transport、view 与 dialog wiring 可分别维护；不改唯一 Project state；RenderResult API contract 需 API/Renderer owners review |
| Browser navigation/panels | `src/web/project-navigation.js` 或单一 `src/web/features/<panel>.js` 与相关专属测试 | navigation、各 panel 独立认领；`app.js` mount contract、state callbacks、唯一 Project state 与 web asset catalog 是集成边界 |
| Browser navigation boundaries | `test/web-navigation-boundaries.test.js` | 固定 navigation 仅通过注入 state 交互，不直接依赖 composition、Project state owner 或具体 panel，也不持有第二份 active project |
| Browser composition/state | `src/web/app.js`、`src/web/composition.js`、`src/web/lib/{api,query,html,preferences,project-state}.js`、`test/web-composition-boundaries.test.js` | `app.js` 创建 browser services 与唯一 Project state；`composition.js` 只负责注入依赖并挂载 panel/navigation/controller；`query.js` 仅提供 DOM 查询，`html.js` 仅提供 HTML escaping；panel owner 仅通过注入 callback 操作，不重复创建 state/API client；DOM ID 与 callback interface 变更需相关 panel 协调 |
| Web asset transport | `src/api/routes/web-assets.js`、`src/api/web-assets/catalog.js`、`test/web-assets.test.js`、`test/web-asset-catalog.test.js` | `/` route 读取 shell 与 panels、调用纯 document assembly 并回传完整 HTML；catalog allowlist 资源类型/目录严格受限，transport suite 验证实际首页 DOM、静态资源传输与越权路径拒绝 |
| Test fixtures | `test/helpers/{analyzer,app,backup,event-source,fake-media,ffmpeg,job-runner,manual-frames,media-file-fixture,media-server,project-store,renderer}.js`；消费者：`test/{analysis-api,analyzer,api-input-errors,api-logging,asset-api,backup-create,backup-verify,bgm-preview-controller,health-readiness,job-runner-cancellation,job-runner-registry,media-api,media-probe,preview-clip-player,preview-controller,project-advisories,project-asset-timeline-transaction,project-jobs,project-persistence,project-review,project-revision-history,project-store-integration,proposal-api,prototype-routes,render-job-api,renderer,timeline-clock,timeline-job-api,web-assets}.test.js`、`test/{analysis-job-controller,export-job-controller}.test.js`、`test/e2e/helpers/{workbench,media-fixture}.js` | 每个 fixture owner 维护 lifecycle/clean-up；媒体文件生成与 API server 生命周期由不同 fixture 隔离；共享 app/store/media/browser fixture 变更前按消费 suite 协调；模块地图测试从静态 import 自动验证消费者均列入本责任区，避免遗漏共享影响面；domain suite 不复制 lifecycle helper |
| Browser/real-media E2E | `test/e2e/<scenario>.e2e.test.js`、共享场景夹具由 `test/e2e/helpers/workbench.js` owner 维护 | 场景 owner 维护独立端到端验收；`workbench.js` 统一 HTTP/Chrome/media lifecycle；共享生命周期或 fixture 格式需协调；CI/报告必须区分实际执行、环境跳过与失败，跳过不能作为真实媒体验收通过 |
| Backup | `src/core/backup/<use-case>.js` 与安全夹具测试 | manifest format、路径安全 helpers、兼容 facade exports；format/restore 策略需显式 review |

认领任务时在 PR/任务描述列出上述文件范围、公开输入输出和待协调边界。跨两个工作包的改动由 integration owner 拆分或确认，避免多人同时编辑 composition root、schema facade、Job lifecycle 或持久化队列。

任务/PR 描述至少填写以下信息；不涉及的项标记为“不涉及”，不要留空：

```text
Owner / 工作包：
并行观察周期（开始 / 结束，含时区）：
负责文件（允许新增的路径）：
实际修改文件（合并后填写）：
公开 contract（输入、输出、错误/状态）：
不负责及禁止触碰的共享边界：
依赖的其他 owner / 需要的集成决定：
验证命令与预期结果：
并行协作者 / 同期工作包：
与同期工作包的文件范围重叠及协调方式：
因并行编辑产生的冲突、类型、首次发现时间、确认解决时间、耗时与解决方式：
```

协作效果按实际并行工作包和带时区的观察周期记录，不以模块数量或文件行数替代：每个并行工作包都记录 owner、申报文件范围、合并后的实际修改文件、与其他工作包的路径交集，以及合并期间发生的同文件冲突和解决方式。文件范围重叠率按“至少与另一个工作包申报路径有交集的工作包数 / 观察周期内并行工作包总数”统计；冲突解决耗时用首次发现与双方确认解决的时间戳计算。没有并行工作的周期标记为“无并行样本”，不能记作零冲突。

## 重构验收约定

- Route 抽取保持 path/method precedence、status、headers、body、SSE/Range 行为一致。
- Job runner保持 queued/running/terminal、取消竞争、幂等与重启语义一致；取消之后不可被 late result 覆盖。
- Project revisions、proposal/advisory决策与 audit 必须在同一 mutation queue 内原子完成；分析成功结果与 advisory创建保持同一事务。
- Backup path/symlink/size/hash保护不因搬动而退化。
- Web feature 通过注入的 API/getProject/setProject/requireProject/mutateProject callbacks 操作唯一 Project state；preview-only状态不得进入持久化。
