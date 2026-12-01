'use strict';

// Fechas del reporte en hora de Hermosillo (UTC-7 todo el año, sin horario de
// verano). El servidor corre en UTC: usar getDate()/getHours() daría días y
// horas equivocadas. Aquí se desplaza el reloj y se leen componentes UTC.

const HERMOSILLO_SHIFT_MS = -7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const WEEKDAYS_ES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function two(value) {
  return String(value).padStart(2, '0');
}

function asDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Reloj de pared de Hermosillo guardado como si fuera UTC. Se usa para leer
// componentes con getUTC* y también para celdas de fecha de Excel.
function wallClock(value) {
  const date = asDate(value);
  return date ? new Date(date.getTime() + HERMOSILLO_SHIFT_MS) : null;
}

function keyFromWall(wall) {
  return `${wall.getUTCFullYear()}-${two(wall.getUTCMonth() + 1)}-${two(wall.getUTCDate())}`;
}

// Clave de día 'AAAA-MM-DD' en hora de Hermosillo.
function dayKey(value) {
  const wall = wallClock(value);
  return wall ? keyFromWall(wall) : '';
}

function monthKey(value) {
  const key = dayKey(value);
  return key ? key.slice(0, 7) : '';
}

// Clave de semana: fecha del lunes (las semanas empiezan en lunes).
function weekKey(value) {
  const wall = wallClock(value);
  if (!wall) return '';
  const back = (wall.getUTCDay() + 6) % 7;
  return keyFromWall(new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() - back)));
}

function dateLabel(value) {
  const wall = wallClock(value);
  return wall ? `${two(wall.getUTCDate())}/${two(wall.getUTCMonth() + 1)}/${wall.getUTCFullYear()}` : '';
}

function timeLabel(value) {
  const wall = wallClock(value);
  return wall ? `${two(wall.getUTCHours())}:${two(wall.getUTCMinutes())}` : '';
}

function weekdayLabel(value) {
  const wall = wallClock(value);
  return wall ? WEEKDAYS_ES[wall.getUTCDay()] : '';
}

function parseKey(key) {
  const [year, month, day] = String(key).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day || 1));
}

function keyLabel(key) {
  const d = parseKey(key);
  return `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

function monthLabel(key) {
  const d = parseKey(`${key}-01`);
  return `${MONTHS_ES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function weekLabel(key) {
  const start = parseKey(key);
  const end = new Date(start.getTime() + 6 * DAY_MS);
  return `${keyLabel(key)} al ${two(end.getUTCDate())}/${two(end.getUTCMonth() + 1)}/${end.getUTCFullYear()}`;
}

// Lista de claves mensuales entre dos fechas (inclusive), con tope de seguridad.
function monthKeysBetween(startKey, endKey, max = 60) {
  const keys = [];
  const start = parseKey(`${startKey.slice(0, 7)}-01`);
  const end = parseKey(`${endKey.slice(0, 7)}-01`);
  for (let d = start; d <= end && keys.length < max; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
    keys.push(`${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}`);
  }
  return keys;
}

// Lista de lunes entre dos fechas (inclusive), con tope de seguridad.
function weekKeysBetween(startKey, endKey, max = 260) {
  const keys = [];
  const start = parseKey(weekKey(parseKey(startKey).getTime() + 12 * 60 * 60 * 1000));
  const end = parseKey(endKey);
  for (let d = start; d <= end && keys.length < max; d = new Date(d.getTime() + 7 * DAY_MS)) {
    keys.push(keyFromWall(d));
  }
  return keys;
}

module.exports = {
  asDate,
  wallClock,
  dayKey,
  monthKey,
  weekKey,
  dateLabel,
  timeLabel,
  weekdayLabel,
  keyLabel,
  monthLabel,
  weekLabel,
  monthKeysBetween,
  weekKeysBetween,
};
