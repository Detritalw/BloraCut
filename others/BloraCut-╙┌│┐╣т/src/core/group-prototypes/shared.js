export const PROTOTYPE_VERSION = 1;

export function validNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function failure(code, message) {
  return { ok: false, prototypeVersion: PROTOTYPE_VERSION, error: { code, message } };
}
