const fs = require('node:fs');
const path = require('node:path');

function patchFile(file) {
  if (!fs.existsSync(file)) return;
  let code = fs.readFileSync(file, 'utf8');
  if (code.includes('if (!anchor) return { x: 0, y: 0 };')) {
    return;
  }
  const target = 'getAnchor(anchor) {\n        // TODO: contour point, device tables\n        let x = anchor.xCoordinate;';
  const targetCrlf = 'getAnchor(anchor) {\r\n        // TODO: contour point, device tables\r\n        let x = anchor.xCoordinate;';
  const replacement = 'getAnchor(anchor) {\n        if (!anchor) return { x: 0, y: 0 };\n        // TODO: contour point, device tables\n        let x = anchor.xCoordinate;';
  if (code.includes(target)) {
    code = code.replace(target, replacement);
    fs.writeFileSync(file, code);
  } else if (code.includes(targetCrlf)) {
    code = code.replace(targetCrlf, replacement);
    fs.writeFileSync(file, code);
  } else {
    code = code.replace(/getAnchor\(anchor\)\s*\{(\s*)(let x = anchor\.xCoordinate;)/, 'getAnchor(anchor) {\$1if (!anchor) return { x: 0, y: 0 };\$1\$2');
    fs.writeFileSync(file, code);
  }
}

const bases = [
  path.resolve(__dirname, '../node_modules'),
  path.resolve(__dirname, '../../../abra-travels/backend/node_modules'),
];

for (const base of bases) {
  patchFile(path.resolve(base, 'fontkit/dist/main.cjs'));
  patchFile(path.resolve(base, 'fontkit/dist/src/opentype/GPOSProcessor.js'));
}
