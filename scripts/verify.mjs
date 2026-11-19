/**
 * Canonical cross-platform verification pipeline:
 * 1. Native Node unit & benchmark suite (tests/run-tests.js)
 * 2. Independent fixture binary/CSV parity check (verify_fixtures.py)
 * 3. ContextRail strict project-memory & code-trace validation
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function runStep(label, cmd, args) {
  console.log(`\n=== [verify] ${label} ===`);
  const res = spawnSync(cmd, args, { cwd: rootDir, stdio: 'inherit', shell: false });
  if (res.error) {
    console.error(`Failed to launch ${cmd}: ${res.error.message}`);
    process.exit(1);
  }
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

runStep('Native unit & regression suite', process.execPath, ['tests/run-tests.js']);

const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
runStep('Fixture binary & CSV parity verification', pyCmd, ['verify_fixtures.py']);

if (process.platform === 'win32') {
  runStep('ContextRail strict validation (Windows)', 'powershell', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    'scripts\\validate-windows.ps1',
    '-Strict'
  ]);
} else if (process.platform === 'darwin') {
  runStep('ContextRail strict validation (macOS)', 'sh', ['scripts/validate-macos.sh', '--strict']);
} else {
  runStep('ContextRail strict validation (Linux)', 'sh', ['scripts/validate-linux.sh', '--strict']);
}

console.log('\n=== [verify] ALL CANONICAL CHECKS PASSED ===');
