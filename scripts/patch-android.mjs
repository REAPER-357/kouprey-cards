// Adds the Wi-Fi host plugin, permissions and launcher icon to the Android project. Safe to re-run.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

const APP_ID = JSON.parse(readFileSync('capacitor.config.json', 'utf8')).appId;
const main = 'android/app/src/main';
if (!existsSync(main)) { console.error('Android project not found. Run: npm run android:add'); process.exit(1); }

const javaDir = join(main, 'java', ...APP_ID.split('.'));
mkdirSync(javaDir, { recursive: true });
for (const f of readdirSync('android-src').filter(f => f.endsWith('.java'))) {
  writeFileSync(join(javaDir, f), readFileSync(join('android-src', f), 'utf8').replaceAll('__PACKAGE__', APP_ID));
}

const activity = join(javaDir, 'MainActivity.java');
writeFileSync(activity, `package ${APP_ID};

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(KoupreyHostPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`);

const manifestPath = join(main, 'AndroidManifest.xml');
let xml = readFileSync(manifestPath, 'utf8');
for (const p of ['INTERNET', 'VIBRATE']) {
  const name = `android.permission.${p}`;
  if (!xml.includes(name)) xml = xml.replace('</manifest>', `    <uses-permission android:name="${name}" />\n</manifest>`);
}

// Launcher icon: uses your www/icon.png when it is there.
if (existsSync('www/icon.png')) {
  const icon = join(main, 'res/drawable-nodpi/kouprey_icon.png');
  mkdirSync(dirname(icon), { recursive: true });
  copyFileSync('www/icon.png', icon);
  xml = xml.replace(/android:icon="[^"]*"/, 'android:icon="@drawable/kouprey_icon"')
           .replace(/android:roundIcon="[^"]*"/, 'android:roundIcon="@drawable/kouprey_icon"');
}
writeFileSync(manifestPath, xml);
console.log('Android patched.');
