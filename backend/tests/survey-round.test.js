'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const exists = (...parts) => fs.existsSync(path.join(ROOT, ...parts));

test('la encuesta de FV DIGITAL HMO tiene modelo, rutas y controlador', () => {
  assert.ok(exists('backend', 'src', 'models', 'survey.model.js'));
  assert.ok(exists('backend', 'src', 'controllers', 'survey.controller.js'));
  assert.ok(exists('backend', 'src', 'routes', 'survey.routes.js'));

  const model = read('backend', 'src', 'models', 'survey.model.js');
  assert.match(model, /ref: 'User'/);
  assert.match(model, /unique: true/);
  assert.match(model, /satisfaction/);
  assert.match(model, /rating/);
  assert.match(model, /improvementAreas/);
  assert.match(model, /recommend/);
  assert.match(model, /opinion/);

  const index = read('backend', 'src', 'models', 'index.js');
  assert.match(index, /const Survey = require\('\.\/survey\.model'\)/);
  assert.match(index, /Survey,/);

  const routes = read('backend', 'src', 'routes', 'index.js');
  assert.match(routes, /surveyRoutes/);
  assert.match(routes, /router\.use\('\/surveys', surveyRoutes\)/);
});

test('la respuesta queda ligada al usuario y se puede ver desde soporte', () => {
  const controller = read('backend', 'src', 'controllers', 'survey.controller.js');
  assert.match(controller, /user: req\.user\._id/);
  assert.match(controller, /surveyCompletedAt/);
  // Una sola respuesta por usuario: se comprueba antes de crear y el índice
  // único atrapa la condición de carrera.
  assert.match(controller, /Survey\.exists\(\{ user: req\.user\._id \}\)/);
  assert.match(controller, /status\(409\)/);
  assert.match(controller, /error\.code === 11000/);
  assert.match(controller, /Survey\.create\(/);

  const soporte = read('backend', 'src', 'controllers', 'soporte.controller.js');
  assert.match(soporte, /listarEncuestas/);
  assert.match(soporte, /eliminarEncuesta/);
  assert.match(soporte, /Survey\.aggregate/);
  assert.match(soporte, /const listarEncuestasUsuarios = asyncHandler/);
  assert.match(soporte, /const reiniciarEncuestaUsuario = asyncHandler/);
  assert.match(soporte, /Survey\.deleteMany\(\{ user: user\._id \}\)/);

  const soporteRoutes = read('backend', 'src', 'routes', 'soporte.routes.js');
  assert.match(soporteRoutes, /router\.get\('\/encuestas'/);
  assert.match(soporteRoutes, /router\.delete\('\/encuestas\/:id'/);
  assert.match(soporteRoutes, /router\.get\('\/encuestas\/usuarios'/);
  assert.match(soporteRoutes, /router\.post\('\/encuestas\/usuarios\/:id\/reiniciar'/);

  const services = read('frontend', 'js', 'services', 'index.js');
  assert.match(services, /surveys: \{/);
  assert.match(services, /encuestas: \(params\)/);
  assert.match(services, /encuestasUsuarios: \(params\)/);
  assert.match(services, /reiniciarEncuestaUsuario: \(id\)/);
});

test('soporte controla la encuesta por usuario y relanza el aviso de versión', () => {
  const html = read('frontend', 'soporte.html');
  assert.match(html, /data-enc-view="usuarios"/);
  assert.match(html, /id="encuestas-usuarios-container"/);
  assert.match(html, /id="correo-relanzar-version"/);

  const js = read('frontend', 'js', 'pages', 'soporte', 'soporte.js');
  assert.match(js, /function renderEncuestasUsuarios\(/);
  assert.match(js, /window\.API\.soporte\.reiniciarEncuestaUsuario/);
  assert.match(js, /window\.API\.soporte\.notificarVersion/);

  const services = read('frontend', 'js', 'services', 'index.js');
  assert.match(services, /notificarVersion: \(\)/);

  const soporteRoutes = read('backend', 'src', 'routes', 'soporte.routes.js');
  assert.match(soporteRoutes, /router\.post\('\/version\/notificar'/);
});

test('el login y los módulos bloquean hasta responder la encuesta', () => {
  const auth = read('backend', 'src', 'controllers', 'auth.controller.js');
  assert.match(auth, /surveyCompleted: Boolean\(user\.surveyCompletedAt\)/);

  const login = read('frontend', 'js', 'login.js');
  assert.match(login, /function surveyPending\(user\)/);
  assert.match(login, /encuesta\.html/);
  assert.match(login, /landingUrl\(result\.user\)/);

  const shell = read('frontend', 'js', 'multipage.js');
  assert.match(shell, /function enforceSurvey\(user\)/);
  assert.match(shell, /window\.location\.replace\('encuesta\.html'\)/);
});

test('la encuesta es responsiva y muestra INMOBLES + FV DIGITAL HMO', () => {
  const page = read('frontend', 'encuesta.html');
  assert.match(page, /logoinmobles-blanco\.png/);
  assert.match(page, /fv_digital_logo\.png\.webp/);
  assert.match(page, /FV DIGITAL HMO/);
  assert.match(page, /name="satisfaction"/);
  assert.match(page, /name="improvementAreas"/);
  assert.match(page, /name="suggestions"/);
  assert.match(page, /name="rating"/);
  assert.match(page, /name="recommend"/);
  assert.match(page, /name="opinion"/);
  assert.match(page, /@media \(max-width: 640px\)/);
  assert.match(page, /js\/encuesta\.js/);
});

test('el panel de soporte incluye la pestaña de encuestas y su render', () => {
  const html = read('frontend', 'soporte.html');
  assert.match(html, /data-tab="encuestas"/);
  assert.match(html, /id="pane-encuestas"/);
  assert.match(html, /encuestas-container/);
  assert.match(html, /@media \(max-width: 768px\)/);

  const js = read('frontend', 'js', 'pages', 'soporte', 'soporte.js');
  assert.match(js, /function renderEncuestas\(/);
  assert.match(js, /window\.API\.soporte\.encuestas/);
  assert.match(js, /data-enc-del/);
});

test('el login muestra juntos los logos de INMOBLES y FV DIGITAL', () => {
  const html = read('frontend', 'index.html');
  assert.match(html, /login-collab-logo/);
  assert.match(html, /fv_digital_logo\.png\.webp/);
  assert.match(html, /CRM INMOBLES · FV DIGITAL HMO/);

  const css = read('frontend', 'css', 'base.css');
  assert.match(css, /\.login-collab-logo/);
});

test('la versión publicada anuncia la encuesta y los reportes sin perder Calendario', () => {
  const version = JSON.parse(read('backend', 'version.json'));
  assert.equal(version.version, '2.43');
  assert.ok(version.notes.some((note) => /encuesta/i.test(note)));
  assert.ok(version.notes.some((note) => /FV DIGITAL HMO/i.test(note)));
  assert.ok(version.notes.some((note) => /Calendario/i.test(note)));
  assert.equal(version.spotlight.type, 'reports-tabs');
  assert.equal(version.spotlight.steps.length, 3);

  const sw = read('frontend', 'sw.js');
  assert.match(sw, /crm-inmob-v78/);
  assert.match(sw, /VERSION = '2\.43'/);
});
