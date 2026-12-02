import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { assertDisjointOwnerScopes, collaborationFiles, collaborationRoots, listCollaborationDocuments, listCollaborationFiles, matchesSourcePattern, ownerDeclarations, root } from './architecture/module-map-scanner.js';

test('collaboration and validation entrypoints have one integration owner', async () => {
  const map = await readFile(path.join(root, 'docs/module-map.md'), 'utf8');
  const declarations = ownerDeclarations(map.split('## 并行开发规则')[0], ['.github/', 'package', 'README', 'docs/', 'PLANS/', 'scripts/', 'test/']);
  const trackedRoots = [...(await Promise.all(collaborationRoots.map((directory) => listCollaborationDocuments(path.join(root, directory))))).flat(), ...await listCollaborationFiles(path.join(root, '.github'))];
  const discovered = trackedRoots.map((file) => path.relative(root, file).split(path.sep).join('/'));
  const files = [...new Set([...collaborationFiles, ...discovered])];
  const ownership = files.map((file) => [file, declarations.filter(({ paths }) => paths.some((pattern) => matchesSourcePattern(pattern, file)))]);
  const unassigned = ownership.filter(([, owners]) => owners.length === 0).map(([file]) => file);
  const duplicates = ownership.filter(([, owners]) => owners.length > 1).map(([file, owners]) => `${file} (${owners.length} owners)`);
  assert.deepEqual(unassigned, [], `unassigned collaboration entrypoints: ${unassigned.join(', ')}`);
  assert.deepEqual(duplicates, [], `collaboration entrypoints assigned to multiple owners: ${duplicates.join(', ')}`);
  assertDisjointOwnerScopes(assert, files, declarations, matchesSourcePattern);
});

test('pull request template and CI preserve the collaboration and validation contract', async () => {
  const template = await readFile(path.join(root, '.github/pull_request_template.md'), 'utf8');
  const collaborationLog = await readFile(path.join(root, 'docs/collaboration-log.md'), 'utf8');
  const workflow = await readFile(path.join(root, '.github/workflows/validate.yml'), 'utf8');
  const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  for (const field of ['Owner / 工作包', '并行观察周期', '负责文件', '实际修改文件', '公开 contract', '共享边界', '依赖的其他 owner', '并行协作者', '开工前对照的同期申报范围', '文件范围交集', '唯一文件 owner', '拆分交付顺序', '验证命令', '实际结果', '首次发现时间', '确认解决时间', '耗时', '并行编辑产生的冲突']) {
    assert.ok(template.includes(field), `pull request template is missing ${field}`);
  }
  for (const field of ['并行工作包总数', '文件范围重叠率', '同文件并行冲突数', '冲突解决耗时', '无并行样本']) {
    assert.ok(collaborationLog.includes(field), `collaboration log is missing ${field}`);
  }
  assert.match(workflow, /run: npm ci/);
  assert.match(workflow, /run: npm run validate/);
  assert.match(packageJson.scripts.validate, /npm run check/);
  assert.match(packageJson.scripts.validate, /npm test/);
  assert.match(packageJson.scripts['test:e2e'], /test\/e2e\/\*\.e2e\.test\.js/);
  const moduleMap = await readFile(path.join(root, 'docs/module-map.md'), 'utf8');
  assert.match(moduleMap, /开始编辑前[\s\S]*指定唯一文件 owner[\s\S]*拆分交付顺序或解耦方案/);
});
