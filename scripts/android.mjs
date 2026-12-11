// "add" creates the Android project the first time; "sync" does everything needed afterwards.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const run = cmd => execSync(cmd, { stdio: 'inherit' });
const mode = process.argv[2];
if (mode === 'sync' && !existsSync('android')) {
  console.error('No android folder yet. Run once: npm run android:add');
  process.exit(1);
}
run('node scripts/build.mjs');
if (mode === 'add' && !existsSync('android')) run('npx cap add android');
run('npx cap sync android');
run('node scripts/patch-android.mjs');
