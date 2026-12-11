// Builds the generated files: CSS, bundled Khmer font and the QR library. No network needed after npm install.
import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';

for (const d of ['www/css', 'www/fonts', 'www/js/vendor']) mkdirSync(d, { recursive: true });
for (const w of [400, 700]) copyFileSync(`node_modules/@fontsource/noto-sans-khmer/files/noto-sans-khmer-khmer-${w}-normal.woff2`, `www/fonts/khmer-${w}.woff2`);
copyFileSync('node_modules/qrcode-generator/dist/qrcode.js', 'www/js/vendor/qrcode.js');
execSync('npx tailwindcss -i styles/app.css -o www/css/app.css --minify', { stdio: 'inherit' });
