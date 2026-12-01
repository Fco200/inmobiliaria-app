'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

test('la versión 2.44 destaca la actualización «la buena» y su banner', () => {
  const meta = JSON.parse(read('backend', 'version.json'));
  assert.equal(meta.version, '2.44');
  assert.equal(meta.date, '2026-12-01');
  assert.ok(meta.spotlight, 'debe existir una novedad destacada');
  // Se conserva el tipo soportado por el modal para no romper la mini guía.
  assert.equal(meta.spotlight.type, 'reports-tabs');
  assert.match(meta.spotlight.title, /LA ACTUALIZACIÓN LA BUENA YA LLEGÓ/);
  assert.match(meta.spotlight.cta, /VER INICIO/);
  assert.equal(meta.spotlight.href, 'home.html');
  assert.equal(meta.spotlight.steps.length, 3);
  assert.match(meta.spotlight.steps[0].text, /inicio del CRM/);
  assert.match(meta.spotlight.steps[1].text, /encuesta FV DIGITAL HMO/);
  assert.match(meta.spotlight.steps[2].text, /5 segundos.*3\.5 segundos/);
  assert.ok(meta.notes.some((n) => /12:00 PM de Hermosillo/i.test(n)));
  assert.ok(meta.notes.some((n) => /banner de lanzamiento/i.test(n)));
  assert.ok(meta.notes.some((n) => /una sola vez por usuario/i.test(n)));
  assert.ok(meta.notes.some((n) => /tablas y gráficas/i.test(n)));
  assert.ok(meta.notes.some((n) => /Calendario/i.test(n)));
});

test('la mini guía también funciona para la novedad de Reportes', () => {
  const appVersion = read('frontend', 'js', 'appVersion.js');
  assert.match(appVersion, /\['calendar-citas', 'reports-tabs'\]/);
  assert.match(appVersion, /spotlight\.href \|\| 'reports\.html'/);
  assert.match(appVersion, /isCalendar \? '&#128197;' : '&#128202;'/);
});

test('el backend reenvía la novedad destacada al frontend', () => {
  const service = read('backend', 'src', 'services', 'version.service.js');
  assert.match(service, /const spotlight = meta\.spotlight/);
  assert.match(service, /notes,\s*commits,\s*spotlight,/);
  assert.match(service, /spotlight: null/);
});

test('el modal de novedades muestra la mini guía animada con botón "Ir ahí"', () => {
  const appVersion = read('frontend', 'js', 'appVersion.js');
  const css = read('frontend', 'css', 'base.css');

  assert.match(appVersion, /buildSpotlightMarkup\(spotlight, versionText\)/);
  assert.match(appVersion, /setupSpotlightGuide\(overlay, spotlight, close\)/);
  assert.match(appVersion, /data-goto-calendar/);
  assert.match(appVersion, /window\.location\.href = spotlight\.type === 'calendar-citas'/);
  assert.match(appVersion, /\? 'calendar\.html'/);
  assert.match(appVersion, /Continuar →/);
  assert.match(appVersion, /Entendido ✓/);
  assert.match(appVersion, /cal-guide-link/);
  assert.match(appVersion, /Clic aquí para agendar tu cita/);
  assert.match(appVersion, /Luego clic aquí en Semanal y ve pintado de color lo que tienes/);
  assert.match(css, /@keyframes calGuideIn/);
  assert.match(css, /\.whatsnew-overlay\.show \.cal-guide-step\.active/);
  assert.match(css, /@keyframes calGuideCta/);
});
