# 配乐音轨契约（本地原型 v0）

- 归属：`yCY` 配乐模块；状态为**待总负责人评审**的本地原型契约，不冻结共享 schema。
- 依赖：`PLANS/PLANS/yCY配乐.md`、`PLANS/PLANS/共享接口契约.md`。
- 原则：项目只保存 `assetId`；音频素材由主产品 Asset 服务登记/授权；配乐模块不建第二份工程数据或独立导出器。

## 1. 时间线表达

配乐是普通 `audio` 轨道上的片段，不新增 `timeline.music` 之类的旁路结构：

```json
{
  "trackId": "trk_…",
  "kind": "audio",
  "name": "配乐",
  "clips": [{
    "clipId": "clip_…",
    "assetId": "ast_…",
    "sourceInSec": 1.0,
    "sourceOutSec": 9.0,
    "timelineStartSec": 3.0,
    "speed": { "type": "constant", "rate": 1 },
    "effects": [],
    "volume": 0.6,
    "fadeInSec": 1.0,
    "fadeOutSec": 2.0,
    "loop": false
  }]
}
```

`audio.music.set` 只维护一条名为 `配乐` 的专用 audio 轨道，并把该轨内容替换成单条 BGM 片段。其它 audio 轨/片段可由通用 `track.add`/`clip.add` 创建，不归本契约的 UI 管理。

视频轨可选保存原声混音参数：

```json
{ "trackId": "trk_…", "kind": "video", "originalAudioGain": 0.5, "originalAudioMuted": false, "clips": [] }
```

缺省值：`volume=1`、`fadeInSec=0`、`fadeOutSec=0`、`loop=false`、`originalAudioGain=1`、`originalAudioMuted=false`。

## 2. 语义

- 时间单位：秒（当前本地原型选择）；源时间是素材内时间，`timelineStartSec` 是时间线位置。
- 音量：`volume`、`originalAudioGain` 均为 `[0, 1]` 的线性增益；0 静音，1 为原始电平。否定/超界/`NaN`/`Infinity` 拒绝。
- 淡入淡出：`fadeInSec`、`fadeOutSec` 是相对片段开始/结束的时间长度，非负有限数，且 `fadeInSec + fadeOutSec <= 片段有效时长`。增益包络为 `volume * min(elapsed/fadeIn, remaining/fadeOut)`（无淡入/淡出时对应因子为 1）。
- 循环：`loop=true` 时必须提供 `loopDurationSec>0`，它定义片段在时间线上的有效时长；素材 `[sourceInSec, sourceOutSec)` 作为循环单元重复。`loop=false` 时不接受 `loopDurationSec`。循环片段要求 1×，不支持变速。
- 裁切：所有片段必须满足 `0 <= sourceInSec < sourceOutSec`，且已知素材时长时 `sourceOutSec <= durationSec`。
- 原声：`originalAudioGain`/`originalAudioMuted` 只作用于所选视频轨的原声；`muted=true` 等价增益 0。BGM 的原声开关不影响其它轨。
- 无 BGM：`配乐` 轨可为空或不存在；项目可正常保存/加载/渲染。
- 组件只通过共享 operation 修改项目；试听中的临时拖动不写入项目，保存后才产生 revision。

## 3. 共享 operation

### `audio.music.set`

```json
{
  "op": "audio.music.set",
  "trackId": "trk_optional",
  "assetId": "ast_…",
  "sourceInSec": 1,
  "sourceOutSec": 9,
  "timelineStartSec": 3,
  "volume": 0.6,
  "fadeInSec": 1,
  "fadeOutSec": 2,
  "loop": false,
  "loopDurationSec": 8
}
```

- `trackId` 省略时使用名为 `配乐` 的 audio 轨；不存在则创建。显式 `trackId` 必须是 audio 轨。
- `loopDurationSec` 仅在 `loop=true` 时允许且必填。
- 成功时产生一个新 revision + 一条 `timeline.operation` 审计记录；失败不改变 revision/history。
- 不支持把文件名、机器路径、任意 URL 写进 operation。

### `audio.original.set`

```json
{ "op": "audio.original.set", "trackId": "trk_video", "gain": 0.5, "muted": false }
```

只接受现存 video 轨；`gain` 必须是 `[0,1]` 数值，`muted` 必须是布尔值。

### 错误码（本地原型）

`INVALID_AUDIO_SETTINGS`、`INVALID_ORIGINAL_AUDIO`、`ASSET_NOT_FOUND`、`ASSET_TRACK_KIND_MISMATCH`、`SOURCE_RANGE_EXCEEDED`、`TRACK_NOT_FOUND`、`TRACK_KIND_MISMATCH`。HTTP 层统一返回 400，具体映射由主 API contract 决定。

## 4. 浏览器预览

- 使用独立 `<audio>` 跟随主预览时钟；`play/pause/seek` 与视频同步。
- 每次 tick 以主时间线时间计算 `sourceTime = sourceInSec + elapsed`（循环时对循环单元取模），漂移超过约 0.2s 时重建 `currentTime`。
- 有效区间外暂停并把音量置 0；重新进入区间时恢复。
- 播放被浏览器手势策略拒绝时返回 `play-blocked`，不抛异常；`error`/解码失败返回 `decode-error` 并停止。
- 组件销毁时取消 RAF、移除媒体事件、暂停、清空 `src` 并恢复音量，不遗留 AudioNode/媒体对象 URL。

浏览器支持以 `<audio>` 解码能力为准；主产品可上传的扩展名见 `src/core/media/types.js`（`.mp3/.wav/.m4a/.ogg`）。实际可用格式仍需在目标浏览器复核，不能把扩展名白名单当成解码保证。

## 5. 统一渲染管线

- 本模块只把上述结构化字段交给唯一 render Job；不实现独立导出。
- 当前 FFmpeg PoC 混音路径：视频原声 `volume=originalAudioGain`（mute 为 0），BGM 做 `atrim`/`volume`/`afade`/`adelay`，循环片段用 `aloop` 重复循环单元后裁到 `loopDurationSec`，最后与视频原声 `amix`。
- 输出时长以视频轨为准；超出视频结尾的 BGM 被截断。BGM 混音要求 FFmpeg 支持 `amix=normalize=0`。
- 这部分仍是 PoC，不改变总计划的正式 renderer/codec 待裁决状态。

## 6. 验收对应

- `test/audio-track.test.js`：合法域、淡入淡出边界、循环、原声开关、持久化错误。
- `test/bgm-preview-controller.test.js`：播放/暂停/seek/循环同步、解码错误与卸载释放。
- `test/render-audio-plan.test.js`：结构化 BGM 到统一 renderer 的参数映射。
- 浏览器真实格式/音画同步样片需要在具备 Chrome/FFmpeg 的验收环境补充；本机缺依赖时相关用例显式 skip，不能计为通过。