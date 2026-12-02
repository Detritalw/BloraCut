import { createMediaService } from './media/service.js';
import { AnalysisError } from './analyzer/errors.js';
import { aggregateMetrics, HEIGHT, SAMPLE_COUNT, sampleFrameIndexes, WIDTH } from './analyzer/sampling.js';
import { createFrameExtractor } from './analyzer/frame-extractor.js';
import { calculateSceneChanges, measureRgb24, sceneChangeLimitations } from './analyzer/metrics.js';
import { normalizeRecommendationThresholds, recommendMeasuredLook, validateMeasuredMetrics } from './analyzer/recommendation.js';
import { ANALYSIS_BUDGET, ANALYSIS_METHOD_VERSION, ANALYSIS_SCHEMA_VERSION, METRIC_DEFINITIONS, SAMPLING_CONTRACT, metricUnits } from './analyzer/contract.js';

export { AnalysisError } from './analyzer/errors.js';
export { measureRgb24 } from './analyzer/metrics.js';

const DEFAULT_LIMITATIONS = Object.freeze([
  'Samples are selected at evenly spaced timestamps; short scenes between samples may be missed.',
  'Brightness uses mean Rec. 709 luma over gamma-encoded RGB; saturation uses mean HSV (max-min)/max.',
  'Contrast is normalized RMS luma deviation; sharpness is mean adjacent luma gradient; both are spatial technical proxies.',
  'Temperature is a mean R−B cast proxy and is confounded by scene content such as red or blue objects.',
  'Noise is a flat-region luma residual proxy; it does not estimate temporal sensor noise.',
  'Scene changes use luma signatures of sampled frames only; events between samples are missed.',
  'This is a deterministic technical proxy, not perceptual color grading or scene understanding.',
]);

export function createAnalyzer({
  mediaRoot = process.env.BLORACUT_MEDIA_DIR ?? 'data/media',
  ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg',
  timeoutMs = ANALYSIS_BUDGET.timeoutMs,
  maxDurationSec = ANALYSIS_BUDGET.maxDurationSec,
  maxConcurrent = ANALYSIS_BUDGET.maxConcurrent,
  thresholds,
  media = createMediaService({ root: mediaRoot }),
  extractFrames,
} = {}) {
  if (!Number.isFinite(maxDurationSec) || maxDurationSec <= 0 || maxDurationSec > 3600) throw new TypeError('maxDurationSec must be greater than zero and no more than 3600 seconds');
  const policyThresholds = normalizeRecommendationThresholds(thresholds);
  const frames = extractFrames ?? createFrameExtractor({ ffmpeg, timeoutMs, maxConcurrent });

  return {
    limits: {
      maxSamples: SAMPLE_COUNT,
      width: WIDTH,
      height: HEIGHT,
      maxDurationSec,
      maxOutputBytes: SAMPLE_COUNT * WIDTH * HEIGHT * 3,
      timeoutMs,
      maxConcurrent,
    },
    async analyze({ asset, signal }) {
      if (!asset || asset.kind !== 'video' || !asset.storageName || !Number.isFinite(asset.durationSec) || asset.durationSec <= 0 || asset.durationSec > maxDurationSec) {
        throw new AnalysisError('UNSUPPORTED_ASSET', `分析只支持已导入且时长不超过 ${maxDurationSec} 秒的视频素材。`, 415);
      }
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
      const sampledFrames = await frames(filePath, frameIndexes, signal);
      if (sampledFrames.length !== frameIndexes.length) throw new AnalysisError('INCOMPLETE_SAMPLES', '可用抽样帧少于预期，结果不可用于建议。');
      const sampleTimesSec = frameIndexes.map((index) => index / effectiveRate);
      const metrics = aggregateMetrics(sampledFrames);
      const scene = calculateSceneChanges(sampledFrames, sampleTimesSec, policyThresholds.sceneChange);
      metrics.sceneChange = scene.sceneChange;
      const validation = validateMeasuredMetrics(metrics);
      const recommendation = recommendMeasuredLook(metrics, { thresholds: policyThresholds });
      return {
        schemaVersion: ANALYSIS_SCHEMA_VERSION,
        methodVersion: ANALYSIS_METHOD_VERSION,
        sampleCount: sampledFrames.length,
        sampleFrameIndexes: frameIndexes,
        sampleTimesSec,
        samplingFrameRate: effectiveRate,
        samplingTimeBasis: Number.isFinite(frameRate) && frameRate > 0 && frameRate <= 120 ? 'asset nominal frame rate; VFR may differ' : 'fallback 1fps approximate frame index',
        frameSize: { width: WIDTH, height: HEIGHT },
        analysisBudget: {
          maxSamples: SAMPLE_COUNT,
          maxOutputBytes: SAMPLING_CONTRACT.maxOutputBytes,
          timeoutMs,
          maxDurationSec,
          estimatedDurationSec: SAMPLING_CONTRACT.estimatedDurationSec,
        },
        metrics,
        metricUnits: metricUnits(),
        metricDefinitions: METRIC_DEFINITIONS,
        sceneChangeCount: scene.sceneChangeCount,
        sceneChanges: scene.sceneChanges,
        validation,
        recommendation,
        limitations: [...DEFAULT_LIMITATIONS, ...sceneChangeLimitations(scene.sceneChangeCount)],
      };
    },
  };
}