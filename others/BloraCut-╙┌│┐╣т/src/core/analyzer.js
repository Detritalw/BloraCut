import { createMediaService } from './media/service.js';
import { AnalysisError } from './analyzer/errors.js';
import { aggregateMetrics, HEIGHT, SAMPLE_COUNT, sampleFrameIndexes, WIDTH } from './analyzer/sampling.js';
import { createFrameExtractor } from './analyzer/frame-extractor.js';
import { recommendMeasuredLook, validateMeasuredMetrics } from './analyzer/recommendation.js';

export { AnalysisError } from './analyzer/errors.js';
export { measureRgb24 } from './analyzer/sampling.js';

export function createAnalyzer({ mediaRoot = process.env.BLORACUT_MEDIA_DIR ?? 'data/media', ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg', timeoutMs = 20_000, maxDurationSec = 3600, maxConcurrent = 1 } = {}) {
  if (!Number.isFinite(maxDurationSec) || maxDurationSec <= 0 || maxDurationSec > 3600) throw new TypeError('maxDurationSec must be greater than zero and no more than 3600 seconds');
  const media = createMediaService({ root: mediaRoot });
  const extractFrames = createFrameExtractor({ ffmpeg, timeoutMs, maxConcurrent });

  return {
    limits: { maxSamples: SAMPLE_COUNT, width: WIDTH, height: HEIGHT, maxDurationSec, maxOutputBytes: SAMPLE_COUNT * WIDTH * HEIGHT * 3, timeoutMs, maxConcurrent },
    async analyze({ asset, signal }) {
      if (!asset || asset.kind !== 'video' || !asset.storageName || !Number.isFinite(asset.durationSec) || asset.durationSec <= 0 || asset.durationSec > maxDurationSec) throw new AnalysisError('UNSUPPORTED_ASSET', `分析只支持已导入且时长不超过 ${maxDurationSec} 秒的视频素材。`, 415);
      if (signal?.aborted) throw new AnalysisError('ANALYSIS_CANCELLED', '媒体分析已取消。', 409);
      let opened;
      try { opened = await media.openAsset(asset.storageName); }
      catch (error) { throw new AnalysisError('ASSET_UNAVAILABLE', '待分析素材不可用。', error.status ?? 404); }
      const filePath = opened.filePath;
      await opened.handle.close();
      const parsedRate = String(asset.frameRate ?? '').match(/^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
      const frameRate = parsedRate ? Number(parsedRate[1]) / Number(parsedRate[2]) : Number(asset.frameRate);
      const effectiveRate = Number.isFinite(frameRate) && frameRate > 0 && frameRate <= 120 ? frameRate : 1;
      const frameIndexes = sampleFrameIndexes(asset.durationSec, effectiveRate);
      const frames = await extractFrames(filePath, frameIndexes, signal);
      if (frames.length !== frameIndexes.length) throw new AnalysisError('INCOMPLETE_SAMPLES', '可用抽样帧少于预期，结果不可用于建议。');
      const sampleTimesSec = frameIndexes.map((index) => index / effectiveRate);
      const metrics = aggregateMetrics(frames);
      const validation = validateMeasuredMetrics(metrics);
      const recommendation = recommendMeasuredLook(metrics);
      return {
        methodVersion: 'rgb24-sampled-v1',
        sampleCount: frames.length,
        sampleFrameIndexes: frameIndexes,
        sampleTimesSec,
        samplingFrameRate: effectiveRate,
        samplingTimeBasis: Number.isFinite(frameRate) && frameRate > 0 && frameRate <= 120 ? 'asset nominal frame rate; VFR may differ' : 'fallback 1fps approximate frame index',
        frameSize: { width: WIDTH, height: HEIGHT },
        metrics,
        validation,
        recommendation,
        limitations: [
          'Samples are selected at evenly spaced timestamps; short scenes may be missed.',
          'Brightness uses mean Rec. 709 luma over gamma-encoded RGB; saturation uses mean (max-min)/max.',
          'This is a deterministic technical proxy, not perceptual color grading or scene understanding.',
          'Only brightness and saturation are measured; contrast and temperature are not inferred.',
        ],
      };
    },
  };
}
