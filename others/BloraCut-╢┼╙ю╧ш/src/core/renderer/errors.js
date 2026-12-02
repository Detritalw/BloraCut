export class RenderError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
