import { spawnSync } from 'node:child_process';
const r = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-concurrency=1', 'tests/api.test.ts'], { stdio: 'inherit' });
process.exit(r.status ?? 1);
