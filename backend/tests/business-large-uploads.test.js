'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

test('los documentos de negocio aceptan hasta 1 GB y avisan cuando el archivo es pesado', () => {
  const upload = read('backend', 'src', 'middlewares', 'upload.js');

  // El límite sube a 1 GB, pero se guarda en disco temporal y se sube por
  // streaming: un buffer de 1 GB en memoria tumbaba el proceso de Node.
  assert.match(upload, /const uploadBusiness = multer\(\{[\s\S]*?fileSize:\s*1024 \* 1024 \* 1024/);
  assert.match(upload, /multer\.diskStorage\(/, 'los documentos grandes deben usar disco temporal');
  assert.match(upload, /1 GB en negocios/, 'el error debe explicar el nuevo límite');

  const storage = read('backend', 'src', 'services', 'storage.service.js');
  assert.match(storage, /putFile\(key, file\.path, contentType\)/, 'el archivo temporal debe subirse por streaming');

  const businesses = read('frontend', 'pages', 'businesses', 'businesses.js');
  assert.match(businesses, /MAX_DOC_BYTES = 1024 \* 1024 \* 1024/);
  assert.match(businesses, /WARN_DOC_BYTES = 8 \* 1024 \* 1024/);
  assert.match(businesses, /comprimirlo/, 'debe recomendar comprimir el archivo');
  assert.match(businesses, /la subida puede tardar varios minutos/i, 'debe advertir que la carga será lenta');
  assert.match(businesses, /hasta 1 GB/);
  assert.match(businesses, /createWithProgress/, 'la carga debe mostrar progreso');

  const services = read('frontend', 'js', 'services', 'index.js');
  assert.match(services, /postMultipartProgress/);

  const client = read('frontend', 'js', 'api', 'client.js');
  assert.match(client, /xhr\.upload\.onprogress/, 'falta el progreso real de la subida');
});

test('la bitácora se genera como PDF con jsPDF y se puede compartir o descargar', () => {
  const ui = read('frontend', 'js', 'components', 'ui.js');

  assert.match(ui, /async function bitacoraPdf/, 'falta el generador de PDF de bitácora');
  assert.match(ui, /navigator\.canShare\(\{ files: \[file\] \}\)/, 'debe ofrecer compartir el PDF en el celular');
  assert.match(ui, /link\.download = filename/, 'debe descargar el PDF como respaldo');
  assert.match(ui, /new JsPDF\(\{ unit: 'pt', format: 'letter' \}\)/, 'debe crear un PDF real');

  for (const page of ['businesses', 'avaluo']) {
    const html = read('frontend', `${page}.html`);
    assert.match(html, /js\/lib\/jspdf\.umd\.min\.js/, `${page}.html no carga jsPDF`);
  }
});
