# BGM 实时同步 PoC 记录

- 归属：`yCY` 配乐模块；状态：本地 PoC，不是正式播放引擎或混音验收。
- 代码：`src/web/bgm-preview-controller.js`、`src/web/preview-controller.js`。
- 测试：`test/bgm-preview-controller.test.js`、`test/preview-controller.test.js`。

## 实现语义

- 主预览 `<video>` 由 `preview-controller` 驱动时间线时钟；BGM 使用独立 `<audio>`，通过 `clock()` 读取主时间线秒数。
- 播放/暂停：视频 `play`/`pause` 事件桥接到 BGM 的 `resume`/`pause`；显式“同步试听”从用户手势直接启动音频。
- 跳转/拖动：视频 `seeked` 触发 BGM `seek`，当前时间线时间立即重算源时间；漂移超过 0.2s 才写 `currentTime`，避免持续抖动。
- 裁切：`sourceTime = sourceInSec + elapsed`；`elapsed` 超出 `[0, 片段时长)` 时暂停并把音量置 0。
- 循环：`loop=true` 时以 `[sourceInSec, sourceOutSec)` 为一个循环单元，对 `loopDurationSec` 内的 `elapsed` 取模。
- 音量：`volume * min(elapsed/fadeIn, remaining/fadeOut)`，无淡入淡出时因子为 1。
- 原声：`preview-controller.setOriginalAudio({gain, muted})` 设置视频元素 `volume`/`muted`，与 BGM 独立。
- 生命周期：`stop`/`destroy` 取消 RAF、移除 `error` 监听、暂停、清空 `src`、恢复音量/静音状态。
- 失败：`play()` 被手势策略拒绝返回 `play-blocked`；媒体 `error` 返回 `decode-error` 并停止，不抛出未捕获异常。

## 本机验证范围

| 项目 | 结果 |
|---|---|
| Node 单元/模拟媒体测试 | 通过：trim、fade、loop、outside-track、pause/resume、seek、drift、autoplay reject、decode error、stop/destroy 清理 |
| 真实浏览器 + 真实音频解码 | **未执行**：本机未安装 Chrome/Edge，`playwright-core` 依赖也未安装；不能把模拟测试当作浏览器验收 |
| FFmpeg 音画同步样片 | 未执行：本机无 ffmpeg/ffprobe；renderer 参数由纯单元测试覆盖，真实样片需在具备依赖的环境补测 |

## 浏览器/格式预期

- 主产品允许登记的音频扩展名来自 `src/core/media/types.js`：`.mp3`、`.wav`、`.m4a`、`.ogg`。
- 实际解码取决于浏览器：Chromium 系通常支持 MP3、WAV(PCM)、AAC-in-M4A、Vorbis/Opus-in-Ogg；Safari/Firefox 对容器/codec 组合支持不同。
- 缓存/密钥/HTTPS/自动播放策略由部署环境决定；本地 `127.0.0.1` 首期仍需要用户手势启动音频。
- 扩展名白名单不是解码保证；组件对 `error` 事件给出明确提示，不崩溃。

## 与 MoC 的边界

- 不是采样级同步或 AudioContext 音频图；不实现正式混音/导出。
- 不持有另一份项目数据；试听只读取当前项目快照与时间线时钟。
- 真实浏览器格式矩阵、长时漂移、蓝牙/系统音频延迟、后台标签页行为需要在有 Chrome/FFmpeg 的验收环境补充。