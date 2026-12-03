import { spawn } from 'node:child_process';
import { once } from 'node:events';
async function run(args) {
  const child = spawn(process.execPath, args, {
    stdio: 'inherit',
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
  });
  const [code] = await once(child, 'exit');
  if (code !== 0) process.exit(code ?? 1);
}
await run(['node_modules/next/dist/bin/next', 'build']);
await run([
  'node_modules/@playwright/test/cli.js',
  'test',
  ...process.argv.slice(2),
]);
