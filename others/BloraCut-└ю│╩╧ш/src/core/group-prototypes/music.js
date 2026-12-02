import { PROTOTYPE_VERSION, failure, validNumber } from './shared.js';

export function validateMusicDraft(draft) {
  if (!draft || typeof draft !== 'object') return failure('INVALID_INPUT', 'Music draft is required.');
  const { sourceInSec, sourceOutSec, timelineStartSec, loop = false, volume = 1, fadeInSec = 0, fadeOutSec = 0, originalAudioGain = 1 } = draft;
  if (![sourceInSec, sourceOutSec, timelineStartSec, volume, fadeInSec, fadeOutSec, originalAudioGain].every(validNumber)) return failure('INVALID_NUMBER', 'Music timing and gain values must be finite numbers.');
  const sourceDurationSec = sourceOutSec - sourceInSec;
  if (sourceInSec < 0 || sourceDurationSec <= 0 || timelineStartSec < 0 || fadeInSec < 0 || fadeOutSec < 0 || fadeInSec + fadeOutSec > sourceDurationSec || volume < 0 || volume > 1 || originalAudioGain < 0 || originalAudioGain > 1 || typeof loop !== 'boolean') return failure('OUT_OF_RANGE', 'Music trim, fade, loop, and gain values are outside prototype bounds.');
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, draft: { sourceInSec, sourceOutSec, timelineStartSec, loop, volume, fadeInSec, fadeOutSec, originalAudioGain }, sourceDurationSec, fadeUnits: 'seconds', gainRange: [0, 1], limitations: ['prototype semantics only; not a persisted audio-track schema'] };
}

export function musicGainAtTime(draft, elapsedSec) {
  const validated = validateMusicDraft(draft);
  if (!validated.ok) return validated;
  if (!validNumber(elapsedSec) || elapsedSec < 0) return failure('INVALID_TIME', 'Elapsed time must be finite and non-negative.');
  const { volume, fadeInSec, fadeOutSec } = validated.draft;
  const duration = validated.sourceDurationSec;
  if (elapsedSec > duration) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, gain: 0, complete: true };
  const inGain = fadeInSec === 0 ? 1 : Math.min(1, elapsedSec / fadeInSec);
  const remaining = duration - elapsedSec;
  const outGain = fadeOutSec === 0 ? 1 : Math.min(1, remaining / fadeOutSec);
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, gain: volume * Math.min(inGain, outGain), complete: elapsedSec >= duration };
}
