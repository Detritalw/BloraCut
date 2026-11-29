# BloraCut 模块地图与多人协作约定

本文描述当前代码责任及推荐的并行所有权。它是开发协作约定，不冻结共享 Project/Timeline/Effect/Job schema，也不改变现有 API。

## 依赖方向

```text
src/server.js (runtime composition)
  └─ src/api/app.js (HTTP composition root)
       ├─ src/api/http.js (transport helpers)
       ├─ src/api/routes/* (route groups; injected context only)
       └─ src/application/* (cross-route workflow orchestration)
             ├─ src/core/projects.js (single persistence + mutation boundary)
             ├─ src/core/media.js
             ├─ src/core/analyzer.js
             └─ src/core/renderer.js

src/core/* never imports api/* or src/web/*.
src/web/app.js (browser composition) → web/lib/* → web/features/*
```

- Route modules不得 import `api/app.js` 或其他 route modules；shared services 由 composition root 显式注入。
- Core domain不得依赖 HTTP response、DOM、浏览器存储或 UI 文案。
- ProjectStore 当前 JSON state、serialized mutation queue、migration 与 persistence 必须维持单一所有者；domain helpers 不创建第二个 store/queue。
- 媒体路径仅在 server/core 内解析；跨模块与浏览器只传 `projectId`/`assetId` 等稳定引用。
- Prototype/advisory 不等于已批准的 schema/operation。改变共享语义需独立评审，不能藏在纯拆文件变更中。

## 代码区域与建议 owner

| 区域 | 当前/目标模块 | 责任范围 | 并行协作规则 |
|---|---|---|---|
| 运行配置 | `src/server.js` | 校验配置、创建 logger/store/media/analyzer/renderer、启动与关闭服务 | 初期由集成 owner 单独维护 |
| HTTP composition | `src/api/app.js`, `src/api/http.js` | 注入 context、request id/logging、错误边界、route 注册顺序 | route module API 冻结前单一 integration owner |
| HTTP routes | `src/api/routes/prototypes.js`, `projects.js`, `assets.js`, `reviews.js`, `jobs.js` | 每个模块负责单一 route group。`jobs.js` 负责读取/取消/SSE；POST /jobs 输入验证、幂等创建和调度已迁至 `application/job-workflow.js` | group已分文件；共享 helpers 与 error policy由 app 显式注入 |
| Job workflow | `src/application/job-runner.js`, `src/application/job-workflow.js` | runner：analyze/render worker、abort controller、process-local active set、terminal cleanup；server close时abort活跃任务。workflow：POST /api/jobs 的validation/idempotency/store create，成功后调 runner.start；错误以 JobWorkflowError(status/code) 抛出，由 app 统一错误边界转 HTTP | runner/workflow均由app composition注入；语义变更需独立评审 |
| Project domain/persistence | `src/core/projects.js`, `src/core/projects/domain.js` | `projects.js` 是 store facade/persistence/serialized mutation queue及review/job事务；`domain.js` 是无IO的Project/Asset/Timeline变换 | Store facade/transaction context 必须单一 owner；纯domain rules可独立维护但不能自建queue/persist |
| Media | `src/core/media.js` | 受控 upload/open/range storage 与 ffprobe | 单一 media interface owner；analyzer/renderer消费注入接口 |
| Analyzer | `src/core/analyzer.js`, `group-prototypes.js` | 有界RGB sample与确定性建议算法 | 算法 owner；指标单位与Effect contract尚未冻结 |
| Renderer | `src/core/renderer.js` | 当前受限 synthetic FFmpeg PoC | 独立 owner；只有评审支持能力才可扩序列语义 |
| Backup | `src/core/backup.js`, `src/cli/backup.js` | 非覆盖本机bundle/manifest/verify | 独立 owner；bundle format与恢复流程变更要review |
| Web composition/state | `src/web/app.js`, `web/lib/{dom,api,project-state}.js` | 一个 browser current-project state（createProjectState）、JSON API client、preferences（含重置布局）、panel mount；index.html 只是 document shell 加导出 `<dialog>` | 单一 frontend integrator拥有共享 project state |
| Web features | `web/features/assets.js`, `timeline.js`, `analysis-review.js`, `preview.js`, `export.js`, `layout.js` | 单 panel UI/state 与明确 callbacks（已落地；features 不得互相 import，preview-only 状态只在 preview panel 内，export 只经统一 Job API 读产物） | panel owners不编辑 composition root，先约定mount interface |
| Web presentation | `index.html`, `styles.css` | document shell与共享 tokens/responsive rules | style owner；不复制其它 feature state |

## 并行开发规则

1. 先指派模块 owner，确认文件清单/公开 exports/错误和输入输出，再并行开发。
2. `api/app.js`、`core/projects.js` mutation boundary、shared HTTP/error helpers、browser Project state、`package.json` scripts 是短期 shared hotspot，一次只由一名 integration owner 修改。
3. 纯函数/服务模块可由独立成员实现，前提是不用自建 Project/Job store、HTTP server、route 或 renderer。
4. `npm run check`（scripts/check.js）自动发现 src/test/scripts 下全部 .js 做语法门禁，新增文件无需手工登记；测试沿用 `node:test` 和各自 tmpdir fixture。媒体依赖测试通过 `test/helpers/ffmpeg.js` 尊重 `FFMPEG_PATH`/`FFPROBE_PATH`，缺 ffmpeg 时显式 skip 而非误报。浏览器 E2E 在 `test/e2e/`，用 `npm run test:e2e` 单独运行（playwright-core + 本机 Chrome channel，不下载浏览器、不绕过 sandbox）。
5. Pull request 的目标是 cohesive module + 兼容 facade + tests；不能只为缩短文件而引入彼此循环调用的小文件。
6. 产品仓库已有共同基线提交（2026-11-29 `first commit`）；后续改动走正常 commit/PR 流程，不要用 clean/reset 清除他人未提交工作。`PLANS/` 规划材料已放入产品仓库根目录（原 `../PLANS/PLANS/` 路径保留为历史引用）。

## 重构验收约定

- Route 抽取保持 path/method precedence、status、headers、body、SSE/Range 行为一致。
- Job runner保持 queued/running/terminal、取消竞争、幂等与重启语义一致；取消之后不可被 late result 覆盖。
- Project revisions、proposal/advisory决策与 audit 必须在同一 mutation queue 内原子完成；分析成功结果与 advisory创建保持同一事务。
- Backup path/symlink/size/hash保护不因搬动而退化。
- Web feature 通过注入的 API/getProject/updateProject callbacks 操作唯一 Project state；preview-only状态不得进入持久化。
