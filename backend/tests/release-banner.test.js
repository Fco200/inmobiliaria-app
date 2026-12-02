'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const exists = (...parts) => fs.existsSync(path.join(ROOT, ...parts));
const service = require('../src/services/release-banner.service');

test('el lanzamiento es inmediato: la fecha configurada ya está alcanzada', () => {
  const cfg = service.DEFAULT_CONFIG;
  assert.equal(cfg.timezone, 'America/Hermosillo');
  assert.equal(service.releaseReached(cfg, new Date()), true);
});

test('la regla de hora programada sigue funcionando si se vuelve a programar', () => {
  const cfg = { releaseAt: '2026-12-01T19:00:00.000Z' };
  assert.equal(service.releaseReached(cfg, new Date('2026-12-01T18:59:59.999Z')), false);
  assert.equal(service.releaseReached(cfg, new Date('2026-12-01T19:00:00.000Z')), true);
});

test('el banner usa la imagen de la actualización con 5 s quietos y 3.5 s de fundido', () => {
  const cfg = service.DEFAULT_CONFIG;
  assert.equal(cfg.image, '/BANNERAPP-NUEVA.png');
  assert.equal(cfg.holdMs, 5000);
  assert.equal(cfg.fadeMs, 3500);
  assert.equal(cfg.version, '2.45');
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.alwaysShow, true);
  assert.equal(cfg.mode, 'single');
  assert.deepEqual(cfg.images, []);
  assert.equal(cfg.rotateMs, 5000);
  assert.equal(exists('BANNERAPP-NUEVA.png'), true);
  assert.equal(exists('frontend', 'BANNERAPP-NUEVA.png'), true);
  assert.ok(fs.statSync(path.join(ROOT, 'frontend', 'BANNERAPP-NUEVA.png')).size > 0);
});

test('el banner se administra desde Soporte y permite rotar varias imágenes', () => {
  const routes = read('backend', 'src', 'routes', 'soporte.routes.js');
  assert.match(routes, /router\.get\('\/banner', requireSoporte, estadoBanner\)/);
  assert.match(routes, /router\.put\('\/banner', requireSoporte, guardarBanner\)/);
  assert.match(routes, /'\/banner\/imagen'/);
  assert.match(routes, /upload\.single\('imagen'\)/);

  const controller = read('backend', 'src', 'controllers', 'soporte.controller.js');
  assert.match(controller, /const estadoBanner = asyncHandler/);
  assert.match(controller, /const guardarBanner = asyncHandler/);
  assert.match(controller, /const subirImagenBanner = asyncHandler/);
  assert.match(controller, /storageService\.persistFile\(req\.file\)/);
  assert.match(controller, /releaseBannerService\.updateConfig/);

  const job = read('backend', 'src', 'services', 'release-banner.service.js');
  assert.match(job, /async function updateConfig/);
  assert.match(job, /alwaysShow: true/);
  assert.match(job, /mode: 'single'/);
  assert.match(job, /mode === 'rotating'/);
  assert.match(job, /rotateMs/);
  assert.match(job, /updateConfig,/);

  const banner = read('frontend', 'js', 'releaseBanner.js');
  assert.match(banner, /state\.mode === 'rotating'/);
  assert.match(banner, /rotateTimer = setInterval/);
  assert.match(banner, /state\.alwaysShow !== false/);
  assert.match(banner, /release-dots/);

  const services = read('frontend', 'js', 'services', 'index.js');
  assert.match(services, /banner: \(\) => soporteJson\('\/soporte\/banner'\)/);
  assert.match(services, /guardarBanner: \(body\) => soporteJson\('\/soporte\/banner'/);
  assert.match(services, /subirImagenBanner: \(file\) => soporteUpload\('\/soporte\/banner\/imagen'/);

  const panel = read('frontend', 'js', 'pages', 'soporte', 'soporte.js');
  assert.match(panel, /function renderBanner\(/);
  assert.match(panel, /window\.API\.soporte\.subirImagenBanner/);

  const html = read('frontend', 'soporte.html');
  assert.match(html, /data-tab="banner"/);
  assert.match(html, /id="pane-banner"/);
});

test('el backend expone el estado del banner y programa un aviso único', () => {
  const controller = read('backend', 'src', 'controllers', 'config.controller.js');
  assert.match(controller, /releaseBannerService = require\('\.\.\/services\/release-banner\.service'\)/);
  assert.match(controller, /const getReleaseBanner = asyncHandler/);
  assert.match(controller, /getReleaseBanner,/);

  const routes = read('backend', 'src', 'routes', 'config.routes.js');
  assert.match(routes, /router\.get\('\/release-banner', configController\.getReleaseBanner\)/);

  const job = read('backend', 'src', 'services', 'release-banner.service.js');
  assert.match(job, /CHECK_INTERVAL_MS = 60 \* 1000/);
  assert.match(job, /startReleaseBannerJob/);
  assert.match(job, /stopReleaseBannerJob/);
  assert.match(job, /const delay = at - Date\.now\(\)/);
  assert.match(job, /setTimeout\(\(\) => \{/);
  assert.match(job, /clearTimeout\(exactTimer\)/);
  assert.match(job, /if \(notifiedThisProcess \|\| running\) return running/);
  assert.match(job, /Config\.findOneAndUpdate/);
  assert.match(job, /reason: 'ya-notificado'/);
  assert.match(job, /lastNotifiedVersion/);

  const server = read('backend', 'server.js');
  assert.match(server, /releaseBannerJob\.startReleaseBannerJob\(\{ io \}\)/);
  assert.match(server, /stopReleaseBannerJob\(\)/);
});

test('el aviso de arranque no se envía antes de la hora programada', () => {
  const notice = read('backend', 'src', 'services', 'version-notice.service.js');
  assert.match(notice, /require\('\.\/release-banner\.service'\)/);
  assert.match(notice, /release\.getConfig\(\)/);
  assert.match(notice, /release\.releaseReached\(cfg\)/);
  assert.match(notice, /reason: 'programado'/);
  assert.match(notice, /if \(!force\)/);
});

test('el frontend consulta al backend y muestra el banner una vez por usuario', () => {
  const services = read('frontend', 'js', 'services', 'index.js');
  assert.match(services, /releaseBanner: \(\) => ApiClient\.get\('\/config\/release-banner'\)/);

  const banner = read('frontend', 'js', 'releaseBanner.js');
  assert.match(banner, /window\.ReleaseBanner = \(\(\) =>/);
  assert.match(banner, /SEEN_PREFIX = 'crm_release_banner_seen'/);
  assert.match(banner, /String\(version \|\| 'release'\)/);
  assert.match(banner, /fetchState/);
  assert.match(banner, /state\.visible/);
  assert.match(banner, /hasSeen\(version\)/);
  assert.match(banner, /markSeen\(version\)/);
  assert.match(banner, /object-fit: contain/);
  assert.match(banner, /holdMs\) > 0 \? Number\(state\.holdMs\) : 5000/);
  assert.match(banner, /fadeMs\) > 0 \? Number\(state\.fadeMs\) : 3500/);
  assert.match(banner, /is-leaving/);
  assert.match(banner, /release-banner-overlay/);
  assert.match(banner, /version-updated-overlay/);
  assert.match(banner, /@media \(max-width: 640px\)/);
  assert.match(banner, /role', 'dialog'/);
});

test('el banner solo se muestra tras iniciar sesión y no al cambiar de módulo', () => {
  const client = read('frontend', 'js', 'api', 'client.js');
  assert.match(client, /sessionStorage\.setItem\('crm_release_banner_pending', '1'\)/);
  assert.match(client, /sessionStorage\.removeItem\('crm_release_banner_pending'\)/);

  const banner = read('frontend', 'js', 'releaseBanner.js');
  assert.match(banner, /PENDING_KEY = 'crm_release_banner_pending'/);
  assert.match(banner, /SESSION_SHOWN_KEY = 'crm_release_banner_shown_session'/);
  assert.match(banner, /if \(!hasPendingLogin\(\)\) return false/);
  assert.match(banner, /consumePendingLogin\(\)/);

  // El banner espera a que se cierre el mensaje motivacional de bienvenida.
  const shell = read('frontend', 'js', 'multipage.js');
  assert.match(shell, /function ensureWelcomeGate\(\)/);
  assert.match(shell, /window\.__welcomeGate/);
  assert.match(shell, /ensureWelcomeGate\(\)\.resolve\(\)/);
});

test('el banner aparece al iniciar sesión y al terminar la encuesta', () => {
  const shell = read('frontend', 'js', 'multipage.js');
  assert.match(shell, /function loadReleaseBanner\(\)/);
  assert.match(shell, /script\.src = 'js\/releaseBanner\.js'/);
  assert.match(shell, /ReleaseBanner\.showIfDue\(\)/);
  assert.match(shell, /loadReleaseBanner\(\);/);
  assert.match(shell, /ensureWelcomeGate\(\);/);

  const html = read('frontend', 'encuesta.html');
  assert.match(html, /<script src="js\/releaseBanner\.js"><\/script>/);

  const survey = read('frontend', 'js', 'encuesta.js');
  assert.match(survey, /function goHomeAfterBanner\(\)/);
  assert.match(survey, /ReleaseBanner\.showIfDue\(\)/);
  assert.match(survey, /setTimeout\(go, 14000\)/);
  assert.match(survey, /redirectTimer = setTimeout\(goHomeAfterBanner/);
});
