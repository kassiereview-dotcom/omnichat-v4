const fs = require('fs');
const path = require('path');

const srcRenderer = path.resolve(__dirname, '..', '..', 'renderer');
const srcIcon = path.resolve(__dirname, '..', '..', 'assets', 'icon.png');
const destWww = path.resolve(__dirname, '..', 'www');

fs.rmSync(destWww, { recursive: true, force: true });
fs.mkdirSync(destWww, { recursive: true });
fs.cpSync(srcRenderer, destWww, { recursive: true });

if (fs.existsSync(srcIcon)) {
  fs.mkdirSync(path.join(destWww, 'assets'), { recursive: true });
  fs.copyFileSync(srcIcon, path.join(destWww, 'assets', 'icon.png'));
}

// Inject viewport-fit=cover for iPhone notch/Dynamic Island safe areas
const indexPath = path.join(destWww, 'index.html');
if (fs.existsSync(indexPath)) {
  let html = fs.readFileSync(indexPath, 'utf8');
  html = html.replace(
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />'
  );
  fs.writeFileSync(indexPath, html, 'utf8');
}

console.log('[OmniChat iOS] Copied renderer/ into ios-client/www/');
