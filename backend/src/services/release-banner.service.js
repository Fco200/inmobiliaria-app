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
  // El banner se muestra UNA VEZ por inicio de sesión (no en cada cambio de
  // módulo), salvo que Soporte lo desactive o elija mostrarlo solo una vez por
  // usuario. Es la configuración especial pedida por el cliente.
  alwaysShow: true,
  // 'single' = una imagen fija; 'rotating' = varias imágenes que se van
  // mostrando una tras otra dentro del mismo banner.
  mode: 'single',
  // Lanzamiento inmediato: la fecha ya está alcanzada, así que el aviso y el
  // banner salen en cuanto se despliegue la versión.
  releaseAt: '2026-12-01T00:00:00.000Z',
  timezone: 'America/Hermosillo',
  image: '/BANNERAPP-NUEVA.png',
  // Imágenes adicionales del modo rotativo (además de `image`, que se usa como
  // primera imagen si no hay ninguna cargada).
  images: [],
  // Tiempo que permanece cada imagen del modo rotativo antes de cambiar.
  rotateMs: 5000,
  // El banner se ve quieto 5 s y luego se desvanece lentamente 3.5 s.
  holdMs: 5000,
  fadeMs: 3500,
  version: '2.45',
};

const MAX_IMAGES = 12;
const MIN_ROTATE_MS = 1500;
const MAX_ROTATE_MS = 60000;

function clean(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function toBoolean(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  return ['true', '1', 'on', 'si', 'sí', 'yes'].includes(String(value).trim().toLowerCase());
}

// Acepta rutas del propio sitio (/uploads/x.jpg, /BANNER.png) y URLs http(s).
// Todo lo demás se descarta para no inyectar contenido inesperado en el <img>.
function cleanImage(value) {
  const raw = clean(value);
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/')) return raw;
  if (/^uploads\//i.test(raw)) return `/${raw}`;
  return '';
}

function normalizeImages(list) {
  const source = Array.isArray(list) ? list : [];
  const out = [];
  for (const item of source) {
    const url = cleanImage(item);
    if (url && !out.includes(url)) out.push(url);
    if (out.length >= MAX_IMAGES) break;
  }
  return out;
}

function clampMs(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.max(n, min), max);
}

async function getConfig() {
  try {
    const doc = await Config.findOne({ key: CONFIG_KEY }).lean();
    const saved = (doc && doc.value && typeof doc.value === 'object') ? doc.value : {};
    const merged = { ...DEFAULT_CONFIG, ...saved };
    return {
      ...merged,
      enabled: toBoolean(saved.enabled, DEFAULT_CONFIG.enabled),
      alwaysShow: toBoolean(saved.alwaysShow, DEFAULT_CONFIG.alwaysShow),
      mode: merged.mode === 'rotating' ? 'rotating' : 'single',
      releaseAt: clean(saved.releaseAt) || DEFAULT_CONFIG.releaseAt,
      image: cleanImage(saved.image) || DEFAULT_CONFIG.image,
      images: normalizeImages(saved.images),
      rotateMs: clampMs(saved.rotateMs, DEFAULT_CONFIG.rotateMs, MIN_ROTATE_MS, MAX_ROTATE_MS),
      holdMs: clampMs(saved.holdMs, DEFAULT_CONFIG.holdMs, 500, 120000),
      fadeMs: clampMs(saved.fadeMs, DEFAULT_CONFIG.fadeMs, 200, 120000),
      version: clean(saved.version) || DEFAULT_CONFIG.version,
    };
  } catch (error) {
    return { ...DEFAULT_CONFIG };
  }
}

// Guarda la configuración del banner desde el panel de Soporte. Solo se
// persisten las claves conocidas para no arrastrar valores inesperados.
async function updateConfig(patch = {}, { userId } = {}) {
  const current = await getConfig();
  const source = patch && typeof patch === 'object' ? patch : {};
  const next = { ...current };

  if ('enabled' in source) next.enabled = toBoolean(source.enabled, current.enabled);
  if ('alwaysShow' in source) next.alwaysShow = toBoolean(source.alwaysShow, current.alwaysShow);
  if ('mode' in source) next.mode = source.mode === 'rotating' ? 'rotating' : 'single';
  if ('image' in source) next.image = cleanImage(source.image) || current.image;
  if ('images' in source) next.images = normalizeImages(source.images);
  if ('rotateMs' in source) next.rotateMs = clampMs(source.rotateMs, current.rotateMs, MIN_ROTATE_MS, MAX_ROTATE_MS);
  if ('holdMs' in source) next.holdMs = clampMs(source.holdMs, current.holdMs, 500, 120000);
  if ('fadeMs' in source) next.fadeMs = clampMs(source.fadeMs, current.fadeMs, 200, 120000);
  if (source.releaseAt !== undefined && clean(source.releaseAt)) next.releaseAt = clean(source.releaseAt);
  if (source.version !== undefined && clean(source.version)) next.version = clean(source.version);

  const value = {
    enabled: next.enabled,
    alwaysShow: next.alwaysShow,
    mode: next.mode,
    image: next.image,
    images: next.images,
    rotateMs: next.rotateMs,
    holdMs: next.holdMs,
    fadeMs: next.fadeMs,
    releaseAt: next.releaseAt,
    timezone: next.timezone,
    version: next.version,
  };

  await Config.findOneAndUpdate(
    { key: CONFIG_KEY },
    {
      $set: {
        value,
        group: 'sistema',
        description: 'Banner de actualización configurable desde el panel de Soporte.',
        updatedBy: userId || null,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  return getConfig();
}

function releaseReached(config, now = new Date()) {
  const at = new Date(config.releaseAt);
  return Number.isFinite(at.getTime()) && now.getTime() >= at.getTime();
}

// Estado público que consume el frontend. `visible` indica si ya puede mostrar
// el banner (hora alcanzada y no desactivado). El frontend además exige que la
// sesión venga de un inicio de sesión reciente, así que no reaparece al cambiar
// de módulo.
async function getState() {
  const config = await getConfig();
  const now = new Date();
  const at = new Date(config.releaseAt);
  const reached = releaseReached(config, now);
  const images = config.mode === 'rotating' && config.images.length
    ? config.images
    : [config.image].filter(Boolean);
  return {
    enabled: Boolean(config.enabled),
    alwaysShow: Boolean(config.alwaysShow),
    mode: config.mode,
    releaseAt: config.releaseAt,
    releaseAtLocal: Number.isFinite(at.getTime())
      ? at.toLocaleString('es-MX', { timeZone: 'America/Hermosillo', dateStyle: 'full', timeStyle: 'short' })
      : '',
    timezone: config.timezone,
    image: config.image,
    images,
    rotateMs: config.rotateMs,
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
          value: clean(config.version) || '2.45',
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
  updateConfig,
  releaseReached,
  maybeNotify,
  startReleaseBannerJob,
  stopReleaseBannerJob,
};
