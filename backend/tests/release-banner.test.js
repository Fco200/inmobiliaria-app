'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const exists = (...parts) => fs.existsSync(path.join(ROOT, ...parts));
const service = require('../src/services/release-banner.service');

test('la fecha del lanzamiento es el 1 de diciembre de 2026 a las 12:00 PM de Hermosillo', () => {
  const cfg = service.DEFAULT_CONFIG;
  assert.equal(cfg.timezone, 'America/Hermosillo');
  assert.equal(cfg.releaseAt, '2026-12-01T19:00:00.000Z');
  assert.equal(new Date(cfg.releaseAt).toISOString(), '2026-12-01T19:00:00.000Z');
  assert.equal(service.releaseReached(cfg, new Date('2026-12-01T18:59:59.999Z')), false);
  assert.equal(service.releaseReached(cfg, new Date('2026-12-01T19:00:00.000Z')), true);
  assert.equal(service.releaseReached(cfg, new Date('2026-12-02T00:00:00.000Z')), true);
});

test('el banner usa la imagen de la actualización con 5 s quietos y 3.5 s de fundido', () => {
  const cfg = service.DEFAULT_CONFIG;
  assert.equal(cfg.image, '/BANNERAPP-NUEVA.png');
  assert.equal(cfg.holdMs, 5000);
  assert.equal(cfg.fadeMs, 3500);
  assert.equal(cfg.version, '2.44');
  assert.equal(cfg.enabled, true);
  assert.equal(exists('BANNERAPP-NUEVA.png'), true);
  assert.equal(exists('frontend', 'BANNERAPP-NUEVA.png'), true);
  assert.ok(fs.statSync(path.join(ROOT, 'frontend', 'BANNERAPP-NUEVA.png')).size > 0);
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

test('el banner aparece al entrar al CRM y al terminar la encuesta', () => {
  const shell = read('frontend', 'js', 'multipage.js');
  assert.match(shell, /function loadReleaseBanner\(\)/);
  assert.match(shell, /script\.src = 'js\/releaseBanner\.js'/);
  assert.match(shell, /ReleaseBanner\.showIfDue\(\)/);
  assert.match(shell, /loadReleaseBanner\(\);/);

  const html = read('frontend', 'encuesta.html');
  assert.match(html, /<script src="js\/releaseBanner\.js"><\/script>/);

  const survey = read('frontend', 'js', 'encuesta.js');
  assert.match(survey, /function goHomeAfterBanner\(\)/);
  assert.match(survey, /ReleaseBanner\.showIfDue\(\)/);
  assert.match(survey, /setTimeout\(go, 14000\)/);
  assert.match(survey, /redirectTimer = setTimeout\(goHomeAfterBanner/);
});
