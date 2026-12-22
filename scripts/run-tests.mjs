import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';

function findTestFiles(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      findTestFiles(fullPath, acc);
    } else if (entry.endsWith('.test.ts') || entry.endsWith('.test.tsx')) {
      acc.push(relative(process.cwd(), fullPath).replace(/\\/g, '/'));
    }
  }
  return acc;
}

const testFiles = findTestFiles(join(process.cwd(), 'src')).sort();

if (testFiles.length === 0) {
  console.error('No *.test.ts files found under src/');
  process.exit(1);
}

console.log(`Running ${testFiles.length} test files via tsx --test...`);

const tsxBin = join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
const result = spawnSync(process.execPath, [tsxBin, '--test', ...testFiles], {
  stdio: 'inherit',
  cwd: process.cwd(),
});

process.exit(result.status ?? 1);
