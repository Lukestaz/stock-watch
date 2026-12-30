// Inline workflow scripts run only on GitHub, so a typo would otherwise surface in the middle of a release.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const dir = new URL('../.github/workflows/', import.meta.url);
test('inline Node and Python scripts in workflows have valid syntax', () => {
  let checked = 0;
  for (const name of readdirSync(dir).filter(n => n.endsWith('.yml'))) {
    const lines = readFileSync(new URL(name, dir), 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const start = lines[i].match(/^(\s*).*\b(node|python3?)\b.*<<-?\s*'(\w+)'/);
      if (!start) continue;
      const end = lines.findIndex((line, n) => n > i && line.trim() === start[3]);
      assert.ok(end > i, `${name}:${i + 1} script has no end marker`);
      const pad = lines[end].match(/^\s*/)[0].length, code = lines.slice(i + 1, end).map(line => line.slice(pad)).join('\n');
      const run = start[2] === 'node'
        ? spawnSync(process.execPath, ['--input-type=module', '--check'], { input: code, encoding: 'utf8' })
        : spawnSync('python3', ['-c', 'import ast,sys; ast.parse(sys.stdin.read())'], { input: code, encoding: 'utf8' });
      assert.equal(run.status, 0, `${name}:${i + 1}\n${run.stderr}`);
      checked++; i = end;
    }
  }
  assert.ok(checked > 5, 'Found only ' + checked + ' scripts');
});
