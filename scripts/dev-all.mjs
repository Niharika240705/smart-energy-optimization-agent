import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const python = path.join(root, '.venv', 'bin', 'python');

const children = [
  spawn(
    python,
    [
      '-m',
      'uvicorn',
      'api:app',
      '--app-dir',
      'python',
      '--reload',
      '--host',
      '127.0.0.1',
      '--port',
      '8000'
    ],
    {
      cwd: root,
      env: { ...process.env, PJM_DATA_DIR: path.join(root, 'archive') },
      stdio: 'inherit'
    }
  ),
  spawn('npx', ['vite'], { cwd: root, stdio: 'inherit' })
];

function shutdown() {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

for (const child of children) {
  child.on('exit', (code) => {
    shutdown();
    process.exit(code ?? 0);
  });
}
