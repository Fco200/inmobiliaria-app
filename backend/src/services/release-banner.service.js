'use strict';

// ── Banner de lanzamiento de la actualización "la buena" ──────────────────────
//
// Publicación programada: 1 de diciembre de 2026, 12:00 PM (mediodía) de
// Hermosillo, Sonora, México. Hermosillo es UTC-7 todo el año (no aplica horario
// de verano), por lo que 12:00 PM local = 19:00 UTC = 2026-12-01T19:00:00.000Z.
//
// Este servicio:
//   1. expone la configuración del banner (imagen, tiempos y fecha de lanzamiento)
//      para que el frontend sepa cuándo y cómo mostrarlo;
//   2. comprueba periódicamente si ya llegó la hora y, una sola vez, dispara el
//      aviso de nueva versión (push + Socket.IO) a través de version-notice.
//
// El aviso NO envía correo. Si el servidor está apagado a las 12:00, el aviso se
// envía en cuanto vuelve a arrancar (siempre que la hora ya haya pasado).

const { Config } = require('../models');
const logger = require('./logger.service');

const CONFIG_KEY = 'releaseBanner';
const CHECK_INTERVAL_MS = 60 * 1000; // revisar cada minuto

// Configuración por defecto. Se puede sobrescribir desde el panel de Soporte
// guardando un documento Config con key = 'releaseBanner'.
const DEFAULT_CONFIG = {
  enabled: true,
  // Lanzamiento inmediato: la fecha ya está alcanzada, así que el aviso y el
  // banner salen en cuanto se despliegue la versión.
  releaseAt: '2026-12-01T00:00:00.000Z',
  timezone: 'America/Hermosillo',
  image: '/BANNERAPP-NUEVA.png',
  // El banner se ve quieto 5 s y luego se desvanece lentamente 3.5 s.
  holdMs: 5000,
  fadeMs: 3500,
  version: '2.44',
};

function clean(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

async function getConfig() {
  try {
    const doc = await Config.findOne({ key: CONFIG_KEY }).lean();
    const saved = (doc && doc.value && typeof doc.value === 'object') ? doc.value : {};
    return {
      ...DEFAULT_CONFIG,
      ...saved,
      releaseAt: clean(saved.releaseAt) || DEFAULT_CONFIG.releaseAt,
      image: clean(saved.image) || DEFAULT_CONFIG.image,
      holdMs: Number(saved.holdMs) > 0 ? Number(saved.holdMs) : DEFAULT_CONFIG.holdMs,
      fadeMs: Number(saved.fadeMs) > 0 ? Number(saved.fadeMs) : DEFAULT_CONFIG.fadeMs,
    };
  } catch (error) {
    return { ...DEFAULT_CONFIG };
  }
}

function releaseReached(config, now = new Date()) {
  const at = new Date(config.releaseAt);
  return Number.isFinite(at.getTime()) && now.getTime() >= at.getTime();
}

// Estado público que consume el frontend. `visible` indica si ya puede mostrar
// el banner (hora alcanzada y no desactivado). El frontend decide además no
// repetirlo para el mismo usuario, usando su propia bandera.
async function getState() {
  const config = await getConfig();
  const now = new Date();
  const at = new Date(config.releaseAt);
  const reached = releaseReached(config, now);
  return {
    enabled: Boolean(config.enabled),
    releaseAt: config.releaseAt,
    releaseAtLocal: Number.isFinite(at.getTime())
      ? at.toLocaleString('es-MX', { timeZone: 'America/Hermosillo', dateStyle: 'full', timeStyle: 'short' })
      : '',
    timezone: config.timezone,
    image: config.image,
    holdMs: config.holdMs,
    fadeMs: config.fadeMs,
    version: config.version,
    visible: Boolean(config.enabled && reached),
    serverTime: now.toISOString(),
  };
}

// Dispara el aviso de versión una sola vez, y sólo después de la hora.
// Se guarda la marca en Config para no repetirlo en cada reinicio.
async function maybeNotify({ io, force } = {}) {
  try {
    const config = await getConfig();
    if (!config.enabled && !force) return { skipped: true, reason: 'desactivado' };
    if (!force && !releaseReached(config)) {
      return { skipped: true, reason: 'Aún no llega la fecha de lanzamiento', releaseAt: config.releaseAt };
    }

    const markKey = 'releaseBanner.notified';
    const mark = await Config.findOne({ key: markKey }).lean();
    const lastNotified = await Config.findOne({ key: 'lastNotifiedVersion' }).lean();
    if (!force && (
      (mark && clean(mark.value) === clean(config.version))
      || (lastNotified && clean(lastNotified.value) === clean(config.version))
    )) {
      return { skipped: true, reason: 'ya-notificado', version: config.version };
    }

    const result = await require('./version-notice.service').notifyNewVersion({ io, force: true });
    if (result && result.error) return result;

    // Se guarda la marca aunque push no esté configurado: el objetivo es que
    // el aviso dentro de la app (Socket.IO / banner) se emita una sola vez.
    await Config.findOneAndUpdate(
      { key: markKey },
      {
        $set: {
          value: clean(config.version) || '2.44',
          group: 'sistema',
          description: 'Aviso del banner de lanzamiento ya enviado.',
        },
      },
      { upsert: true }
    );

    logger.info('Banner de lanzamiento: aviso de versión enviado', {
      version: config.version,
      releaseAt: config.releaseAt,
      force: Boolean(force),
    }, 'version');

    return { ...result, version: config.version, releaseAt: config.releaseAt };
  } catch (error) {
    logger.warn('No se pudo procesar el banner de lanzamiento', {
      reason: error && error.message,
    }, 'version');
    return { error: error && error.message };
  }
}

let timer = null;
let exactTimer = null;
let running = null;
let notifiedThisProcess = false;

// Job en segundo plano. Se llama desde server.js justo después de configurar
// Socket.IO. Hace tres cosas:
//   1. comprueba al arrancar (por si el servidor inició después del mediodía),
//   2. programa un disparo EXACTO a las 12:00:00 PM de Hermosillo,
//   3. mantiene un chequeo cada minuto como respaldo (reloj, reinicios o si se
//      cambia la fecha desde Config).
// `running` evita que el disparo exacto y el intervalo se pisen en el mismo
// instante; la marca en Config evita repetirlo tras un reinicio.
function startReleaseBannerJob({ io } = {}) {
  if (timer || exactTimer) return;
  const run = () => {
    if (notifiedThisProcess || running) return running;
    running = (async () => {
      const result = await maybeNotify({ io });
      if (result && !result.skipped && !result.error) notifiedThisProcess = true;
      return result;
    })().finally(() => { running = null; });
    return running;
  };

  // 1. Comprobación inmediata (si el servidor arranca después de la hora).
  run();

  // 2. Disparo exacto: 2026-12-01T19:00:00.000Z = 12:00:00 PM Hermosillo.
  getConfig().then((cfg) => {
    if (!cfg.enabled) return;
    const at = new Date(cfg.releaseAt).getTime();
    const delay = at - Date.now();
    if (delay > 0 && delay < 2147483647) {
      exactTimer = setTimeout(() => {
        exactTimer = null;
        run();
      }, delay);
      if (exactTimer.unref) exactTimer.unref();
    }
  }).catch(() => {});

  // 3. Respaldo cada minuto.
  timer = setInterval(run, CHECK_INTERVAL_MS);
  timer.unref();
}

function stopReleaseBannerJob() {
  if (timer) clearInterval(timer);
  if (exactTimer) clearTimeout(exactTimer);
  timer = null;
  exactTimer = null;
  running = null;
  notifiedThisProcess = false;
}

module.exports = {
  DEFAULT_CONFIG,
  CONFIG_KEY,
  getConfig,
  getState,
  releaseReached,
  maybeNotify,
  startReleaseBannerJob,
  stopReleaseBannerJob,
};
