export function createManualFrames() {
  let nextId = 0;
  const callbacks = new Map();
  return {
    request(callback) { const id = ++nextId; callbacks.set(id, callback); return id; },
    cancel(id) { callbacks.delete(id); },
    tick(timestamp = 16) {
      const pending = [...callbacks.values()];
      callbacks.clear();
      for (const callback of pending) callback(timestamp);
    },
    size() { return callbacks.size; },
  };
}
