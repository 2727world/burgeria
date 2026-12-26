/**
 * 语法检查：server + public 下所有 JS 文件跑一遍 `node --check`
 * 跨平台，不依赖 shell 的 for 语法
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const targets = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.js') || name.endsWith('.mjs')) targets.push(p);
  }
}

walk('server');
walk('public/js');
walk('scripts');

let bad = 0;
for (const file of targets) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    bad += 1;
    console.error(`✗ ${file}\n${err.stderr?.toString() || err.message}`);
  }
}

console.log(bad ? `\n${bad} 个文件语法错误` : `✓ ${targets.length} 个文件语法正常`);
process.exit(bad ? 1 : 0);
