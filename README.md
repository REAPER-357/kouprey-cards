# Kouprey Cards

Khmer card games for family and friends. Offline, points only, no money and no betting.

## First time
    npm install
    npm run android:add
    npm run android:open

## After any change
    npm run android:sync

## Preview in a browser
    npm run build && npm run serve     # http://localhost:8080
    npm test

## Pictures
Put `icon.png` (square, 512px or more) and `small-icon.png` in `www/`.
Without them a built-in emblem is shown. `icon.png` also becomes the Android launcher icon.

## Wi-Fi games
Host from the Android app. Friends on the same Wi-Fi (or the host's hotspot) scan the QR code and play in
their browser. The host keeps each hand private. Keep the app open on the host phone.

## Hosted PWA (GitHub Pages)
In the repository: Settings > Pages > Source: **GitHub Actions**. The workflow builds the CSS and fonts and
publishes `www/`. The hosted page plays solo; hosting needs the Android app.

## Rules
`www/js/engine.js` holds all rules. Ong-Do uses house rules and Ongkalo uses stand-in practice rules:
neither is checked with Cambodian players. Corrections are welcome.
