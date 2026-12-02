# 配乐音轨模块计划

- 负责人标识：`yCY`（按原文件名）
- 项目：BloraCut 首期 Web 视频剪辑软件
- 状态：供模块负责人确认；总计划版本以 `总计划与模块分工.md` 为准
- 依赖：`共享接口契约.md`

## 目标

在主剪辑工作台中添加配乐音轨编辑与实时混音预览。用户可以选择已登记的音频素材，设置起点、循环、音量、淡入淡出及是否保留原视频声音，并将变更保存为统一时间线操作。

## 职责范围

### 负责
- 配乐音轨/片段参数定义：稳定 `assetId`、时间线起点、源内起点/终点、循环、音量、淡入淡出、原声音轨增益/静音状态。
- 浏览器端实时预览 PoC：与主工作台预览视频同步 play/pause/seek，处理 AudioContext 用户手势、解码失败及组件销毁资源清理。
- 可嵌入的音轨 UI 组件或接入说明；操作通过共享 timeline operation 回传，不持有另一份工程数据。
- 参数边界测试、播放同步测试和支持格式说明。

### 不负责
- 独立 Node 静态服务器、8642 端口、素材扫描/项目读写 API、iframe localhost 集成。
- 自建媒体库/项目持久化；音频素材由主产品 Asset 服务登记并授权。
- 最终 WebM/MP4 导出、独立 renderer 或第二套任务队列；正式导出由主计划唯一 render job 执行并混合音频。

## 输入与输出

输入为共享项目/时间线状态、已授权音频 `assetId` 和主预览器能力；输出为音频轨编辑操作（统一 schema 冻结后确定字段）。不要将文件名、机器路径或任意 URL 保存为素材引用。预览组件不得在卸载后继续持有 AudioNode、MediaStream 或媒体对象 URL。

## 里程碑与交付

1. **音轨契约**：提交原声与 BGM 混音语义、音量范围、淡入淡出相对时间、循环和裁切规则。
2. **同步 PoC**：针对同一个主预览 video 验证播放、暂停、跳转、拖动进度后的对齐和漂移；记录可用浏览器/格式。
3. **工作台组件**：晶液风格的音轨控制面板/波形预览，通过共享操作写入时间线。
4. **渲染联调**：只向统一导出管线提供结构化音轨数据；不实现独立导出。

## 验收

- 单测/组件测试覆盖音量合法域、淡入淡出边界、循环、原声音轨开关、播放/跳转同步和卸载释放。
- 有/无 BGM 的时间线状态都可保存并重新加载；组件仅通过共享操作变更状态。
- 在不支持某种音频格式时给出明确提示，不崩溃；真实编码格式由 P0 PoC 确认。
- 里程碑 B 时以短样片验证导出音画同步和音量/淡入淡出结果。

## 原计划保留为研究材料

原计划的 Web Audio API 音频图、AudioBufferSourceNode seek 重建、波形峰值预览和 MediaRecorder 验证思路可供 PoC 参考。原独立服务、素材目录、项目 JSON、iframe 和本地 WebM 导出不作为主产品契约。

---

## 执行进度与剩余工作（2026-12-02 暂停）

> 状态：**任务暂停，尚未完成全部验收**。以下记录只描述当前仓库事实和剩余动作，不把原型说成已冻结契约或已完成里程碑 B。

### 已完成的四个提交

| 提交 | 内容 | 主要文件 |
|---|---|---|
| `a253f34` | 音轨契约 + `audio.music.set` / `audio.original.set` 领域、API、持久化校验与测试 | `src/core/projects/audio-track.js`、`timeline*.js`、`src/api/contracts/timeline-validation.js`、`test/audio-track.test.js`、`docs/audio-track-contract.md` |
| `6e90741` | BGM 实时同步 PoC：裁切/循环/淡入淡出/原声增益/解码错误/卸载清理 | `src/web/bgm-preview-controller.js`、`src/web/preview-controller.js`、`test/bgm-preview-controller.test.js`、`docs/audio-sync-poc.md` |
| `d3b1642` | 时间线晶液风配乐编辑器 + 波形预览，通过共享 operation 保存 | `src/web/timeline/audio-track-editor.js`、`src/web/timeline/waveform.js`、`src/web/panels/timeline.html`、`src/web/styles/audio-track.css`、`test/audio-track-editor.test.js`、`test/waveform.test.js` |
| `bab183f` | 统一 renderer 混音参数：原声增益、BGM 音量/淡入淡出/循环、`amix` | `src/core/renderer/audio-plan.js`、`src/core/renderer/plan.js`、`src/core/renderer.js`、`test/render-audio-plan.test.js`、`test/render-audio-mix.test.js`（FFmpeg 缺失时 skip） |

另有**尚未提交**的收尾改动：`README.md` 更新配乐边界、`src/web/app.js` 把 BGM `decode-error` 显示到错误栏。恢复工作时先提交或复核这些文件。

### 当前交付判定

| 验收项 | 状态 | 说明 |
|---|---|---|
| 音量合法域、淡入淡出边界、循环、原声开关 | 已覆盖单测 | `test/audio-track.test.js`、`test/audio-track-editor.test.js` |
| 播放/暂停/seek/拖动同步 | 已覆盖模拟媒体单测 | `test/bgm-preview-controller.test.js`；真实浏览器未验 |
| 卸载释放 Audio/RAF | 已覆盖单测 | `stop`/`destroy` 清空 `src`、取消 RAF、恢复音量 |
| 有/无 BGM 保存并重新加载 | 领域/持久化单测覆盖 BGM；无 BGM 为既有测试 | 真实工作台刷新未验 |
| 组件仅通过共享 operation 变更状态 | 代码满足 | 编辑器只发 `audio.music.set`/`audio.original.set`/`clip.remove` |
| 不支持格式明确提示且不崩溃 | 代码路径已实现，未真实浏览器验证 | `<audio>.error` → `decode-error`；波形解码失败只显示状态 |
| 里程碑 B 短样片音画同步/音量/淡入淡出 | **未完成** | 本机无 ffmpeg；`test/render-audio-mix.test.js` 被 skip |
| 真实浏览器/格式矩阵 | **未完成** | 本机无 Chrome/Edge，playwright-core 未安装 |

### 剩余工作（按优先级）

#### P0-1 真实浏览器同步/格式验收

目标：把“模拟媒体单测”升级为真实浏览器证据，并补 E2E。

1. 在具备 Chrome/Edge 与 `playwright-core` 的环境执行 `npm install`。
2. 新增 `test/e2e/bgm-audio.e2e.test.js`（或并入现有 workbench 场景）：
   - 生成/上传一条带音轨的短视频和一个短音频素材；
   - 时间线添加视频片段，填写配乐表单并保存；
   - 刷新页面，断言配乐字段、`配乐` 音轨和 BGM 片段从项目恢复；
   - 点击“同步试听”，断言 `#bgmAudio` 未暂停、`currentTime` 与主时间线映射一致；暂停/seek 后再次断言；
   - 删除配乐后保存、刷新，断言无 BGM 状态可恢复；
   - 用浏览器不支持的音频扩展/编码触发 `error`，断言出现明确提示且页面无未捕获异常。
3. 扩展 `test/e2e/helpers/media-fixture.js` 生成短 WAV/MP3 音频（需 FFmpeg 能力检测）。
4. 把实际浏览器版本、格式、结果写回 `docs/audio-sync-poc.md` 的矩阵；skip 不能记为通过。
5. 若发现时序问题，优先检查：用户手势后 `audio.play()`、`seeked` 后 `currentTime` 重建、循环边界取模、`outside-track` 与视频暂停的先后顺序。

#### P0-2 里程碑 B 真实样片

目标：证明统一 renderer 的 BGM 混音真实可跑，而不是只验证参数串。

1. 设置 `FFMPEG_PATH`/`FFPROBE_PATH`，执行 `node --test test/render-audio-mix.test.js`（沙箱内可用 `--test-isolation=none`）。
2. 在样片测试中增加：
   - 普通 BGM（裁切 + 音量 + 淡入淡出）；
   - `loop=true` 的 `loopDurationSec` 覆盖；
   - `originalAudioMuted=true` 与 `originalAudioGain<1`。
3. 用 `ffprobe` 校验输出含 video/audio 流、时长与视频轨一致（当前容差 `max(0.15s, 3%)`）。
4. 用 `volumedetect`/`astats` 或在 FFmpeg 侧抽取区间，至少记录 BGM 段响度与淡入淡出趋势；把实际命令、FFmpeg 版本和结论写入 `docs/audio-sync-poc.md`。
5. 若 `amix=normalize=0` 或 `aloop` 在验收版本不可用：记录最低 FFmpeg 版本要求，或改为兼容的 filter 组合；不得静默降低音量。

#### P1-1 工作台/组件验收与打磨

1. 在真实工作台验证：无项目、无音频素材、只有元数据音频、保存失败、revision 冲突、移除配乐、切换项目。
2. 修复已知体验缺口：
   - `assets.renderAssets()` 每次刷新会重填 `#bgmAsset`，可能清掉用户未保存的选择；需要在素材面板刷新时保留当前选择，或在编辑器内重建选项。
   - 移除配乐后表单应回到默认值（已在 `removeMusic` 中提前重置 `lastProjectId`，仍需真实 UI 确认）。
   - 波形解码失败和“只有元数据”状态要可读；不要让 `#bgmWaveformStatus` 被后续 render 覆盖。
3. 键盘/可访问性检查：`details` 摘要、所有输入 label、按钮 focus、错误 `role=status`，`prefers-reduced-motion` 下无强制动画。
4. 如需组件级测试，优先把 operation payload 构造提取为纯函数，避免引入 jsdom；当前只测了表单解析和波形纯函数。

#### P1-2 契约评审与集成协调

1. 把 `audio.music.set` / `audio.original.set`、`loopDurationSec`、专用 `配乐` 轨、`[0,1]` 增益、淡入淡出和循环语义提交总负责人评审；当前仍是本地原型，不能宣称共享 schema v1 已冻结。
2. 重点待裁决：
   - 循环时长用 `loopDurationSec` 还是时间线终点/项目终点；
   - 原声增益放在 video track 还是项目级 audio mix；
   - 多条 BGM/多 audio 轨的 UI 与 renderer 路由（当前编辑器只维护单条 `配乐` 轨单片段；renderer 实际会混合所有 audio 轨片段）；
   - 淡出起点是片段结束还是 `loopDurationSec` 结束；
   - FFmpeg `normalize=0` 的最低版本与分发许可。
3. 契约批准后同步更新 `PLANS/PLANS/共享接口契约.md`、`docs/decisions.md` 和迁移/兼容测试；不要在未评审前改共享契约正文。

#### P0-3 合并前门禁

1. 在正常环境执行 `npm ci`（若需要）、`npm run check`、`npm test`、`npm run test:e2e`。
   - 本会话沙箱中 `npm run check`/`node --test` 默认子进程 spawn 会报 `EPERM`（DSH 沙箱命名管道限制）；本地用 `node --test --test-isolation=none` 规避，但 CI/合并前必须跑原命令。
   - 已知与本次无关的 Windows 路径分隔问题：`test/web-composition-boundaries.test.js` 在 Windows 上期望 `web/app.js` 实际为 `web\app.js`；CI Linux 通常通过，合并前需确认，不能拿环境失败当成功。
2. `node --check` 所有新增/修改 JS；确认 `scripts/check.js` 的 200 行/800 字符门禁通过。
3. 复核共享集成面 diff：`src/web/app.js`、`src/web/features/preview.js`、`src/web/features/timeline.js`、`src/web/panels/*`、`src/web/styles.css`、`src/core/renderer/*`、`docs/module-map.md`。这些文件由多人共同拥有，需在 PR 模板声明 owner/文件范围/共享边界。
4. 提交剩余 WIP；PR 说明中列出 skip 项（无 FFmpeg/浏览器）和真实验收结果，不能把 skip 计为通过。
5. 最终检查 `README.md` 与实现一致，尤其 renderer 边界、BGM 已保存/可试听/可混音、真实浏览器证据仍缺失。

### 当前已知限制（不要在验收中隐去）

- 真实浏览器和真实 FFmpeg 均未在本机运行；`render-audio-mix` 用例为 skip，不是通过。
- 波形依赖 Web Audio `decodeAudioData`；失败只降级为状态文案，未做服务端波形缓存。
- 编辑器管理单条 `配乐` 轨上的单 BGM 片段；renderer 会混合所有 audio 轨片段，二者能力范围不完全一致。
- 原声设置作用于第一条 video 轨；当前预览/render 也只支持单视频轨，多视频轨路由未实现。
- 音乐循环段的淡出基于 `loopDurationSec` 结束位置；若产品希望每次循环都淡出，需要重新定义。
- 共享 schema 未冻结；`schemaVersion:1` 仍是本地原型格式。

### 恢复执行顺序

1. 先提交/复核 `README.md` 和 `src/web/app.js` 的 WIP。
2. 配好 Chrome/FFmpeg/依赖，跑 P0-1、P0-2，记录真实结果。
3. 跑 P0-3 门禁并修正因真实环境暴露的问题。
4. 把 P1-2 契约问题提交评审；评审通过后再更新共享契约。
5. 最后更新 `docs/audio-sync-poc.md`、`docs/audio-track-contract.md`、`README.md`，完成一个终态提交或 PR。
