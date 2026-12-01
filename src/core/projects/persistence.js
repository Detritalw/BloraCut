export function migrateProjectStore(parsed) {
  if (parsed.schemaVersion === 0 && Array.isArray(parsed.projects)) {
    return {
      migrated: true,
      state: {
        schemaVersion: 1,
        projects: parsed.projects.map((project) => ({
          ...project,
          schemaVersion: 1,
          history: project.history ?? [],
          redoStack: project.redoStack ?? [],
          proposals: project.proposals ?? [],
          advisories: project.advisories ?? [],
          auditLog: project.auditLog ?? [],
        })),
        jobs: [],
      },
    };
  }
  if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.projects) || !Array.isArray(parsed.jobs)) throw new Error('数据文件 schema 无效');
  return { migrated: false, state: parsed };
}

export function recoverInterruptedJobs(state, now = new Date().toISOString()) {
  let recovered = false;
  for (const job of state.jobs) {
    if (job.status !== 'running') continue;
    job.status = 'failed';
    job.error = '服务重启时任务中断；请创建新的任务。';
    job.finishedAt = now;
    job.sequence = (job.sequence ?? 0) + 1;
    job.events ??= [];
    job.events.push({ sequence: job.sequence, type: 'failed', createdAt: job.finishedAt, error: job.error });
    recovered = true;
  }
  return recovered;
}
