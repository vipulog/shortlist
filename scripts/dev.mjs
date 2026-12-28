import { spawn } from 'node:child_process';

const children = [
  spawn('pnpm', ['--filter', '@shortlist/api', 'dev'], {
    stdio: 'inherit',
    env: process.env,
  }),
  spawn('pnpm', ['--filter', '@shortlist/web', 'dev'], {
    stdio: 'inherit',
    env: process.env,
  }),
];

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill(signal);
    }
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

for (const child of children) {
  child.on('exit', (code, signal) => {
    if (shuttingDown) {
      return;
    }
    if (code !== null && code !== 0) {
      process.exitCode = code;
      shutdown('SIGTERM');
    } else if (signal) {
      shutdown(signal);
    }
  });
}
