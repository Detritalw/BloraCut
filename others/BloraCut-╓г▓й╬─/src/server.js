import { createApp } from './api/app.js';
import { createMediaService } from './core/media.js';
import { createAnalyzer } from './core/analyzer.js';
import { createLogger } from './core/logger.js';

const logger = createLogger();
if (!['error', 'warn', 'info', 'debug'].includes(process.env.LOG_LEVEL ?? 'info')) throw new Error('LOG_LEVEL 必须是 error、warn、info 或 debug');

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 必须是 1 至 65535 的整数');

const uploadLimit = Number(process.env.BLORACUT_MAX_UPLOAD_BYTES ?? 100 * 1024 * 1024);
if (!Number.isSafeInteger(uploadLimit) || uploadLimit < 1_048_576 || uploadLimit > 2 * 1024 * 1024 * 1024) throw new Error('BLORACUT_MAX_UPLOAD_BYTES 必须在 1 MiB 至 2 GiB 之间');

const mediaRoot = process.env.BLORACUT_MEDIA_DIR ?? 'data/media';
const analysisTimeoutMs = Number(process.env.BLORACUT_ANALYSIS_TIMEOUT_MS ?? 20_000);
if (!Number.isSafeInteger(analysisTimeoutMs) || analysisTimeoutMs < 1000 || analysisTimeoutMs > 60_000) throw new Error('BLORACUT_ANALYSIS_TIMEOUT_MS 必须在 1000 至 60000 毫秒之间');
const app = createApp({ media: createMediaService({ root: mediaRoot, maxBytes: uploadLimit }), analyzer: createAnalyzer({ mediaRoot, timeoutMs: analysisTimeoutMs, maxConcurrent: 1 }), logger });
await app.store.ready();
app.listen(port, '127.0.0.1', () => {
  logger.info({ event: 'server.started', bind: '127.0.0.1', port, uploadLimitBytes: uploadLimit, analysisTimeoutMs });
});
