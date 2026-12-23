import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const vite = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false } });
await vite.listen();
const address = vite.httpServer.address();
if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');
const devUrl = `http://127.0.0.1:${address.port}`;
console.log(`StudyFlow renderer: ${devUrl}`);
const electron = spawn(require('electron'), ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: devUrl }
});
const stop = async (code = 0) => {
  if (!electron.killed) electron.kill();
  await vite.close();
  process.exit(code);
};
electron.once('error', error => { console.error(error); void stop(1); });
electron.once('exit', code => { void stop(code ?? 0); });
process.once('SIGINT', () => void stop(0));
process.once('SIGTERM', () => void stop(0));
