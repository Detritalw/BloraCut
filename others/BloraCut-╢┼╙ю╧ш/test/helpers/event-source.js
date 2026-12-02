export class FakeEventSource {
  static current;

  constructor(url) {
    this.url = url;
    this.listeners = new Map();
    this.closed = false;
    FakeEventSource.current = this;
  }

  addEventListener(type, handler) { this.listeners.set(type, handler); }
  close() { this.closed = true; }
  dispatch(type, job, lastEventId = '2') { this.listeners.get(type)?.({ data: JSON.stringify(job), lastEventId }); }
}
