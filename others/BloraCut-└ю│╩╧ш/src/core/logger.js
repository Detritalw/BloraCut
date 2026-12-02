const levels = { error: 0, warn: 1, info: 2, debug: 3 };

export function createLogger({ level = process.env.LOG_LEVEL ?? 'info', sink = process.stderr } = {}) {
  const threshold = levels[level] ?? levels.info;
  return {
    log(name, fields = {}) {
      if (!(name in levels) || levels[name] > threshold) return;
      const record = { ...fields, timestamp: new Date().toISOString(), level: name, service: 'bloracut' };
      sink.write(`${JSON.stringify(record)}\n`);
    },
    info(fields) { this.log('info', fields); },
    warn(fields) { this.log('warn', fields); },
    error(fields) { this.log('error', fields); },
    debug(fields) { this.log('debug', fields); },
  };
}
