export class FakeMedia {
  constructor() {
    this.currentTime = 0;
    this.duration = 20;
    this.readyState = 1;
    this.playbackRate = 1;
    this.volume = 1;
    this.loop = false;
    this.style = {};
    this.listeners = new Map();
    this.paused = true;
    this.src = '';
  }

  addEventListener(type, handler, options = {}) {
    const handlers = this.listeners.get(type) ?? [];
    handlers.push({ fn: handler, once: options.once });
    this.listeners.set(type, handlers);
  }

  removeEventListener(type, handler) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((item) => item.fn !== handler));
  }

  removeAttribute(name) { if (name === 'src') this.src = ''; }
  load() { this.currentTime = Math.min(this.currentTime, this.duration); }
  pause() { this.paused = true; }
  async play() { this.paused = false; }

  dispatch(type) {
    for (const item of [...(this.listeners.get(type) ?? [])]) {
      item.fn();
      if (item.once) this.removeEventListener(type, item.fn);
    }
  }
}
