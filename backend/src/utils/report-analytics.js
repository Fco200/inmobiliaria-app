'use strict';

// Agrupa los movimientos del reporte por mes y por semana, y arma el ranking
// de los mejores asesores. Lo usan el JSON del reporte y el libro Excel.

const {
  asDate, monthKey, weekKey, monthKeysBetween, weekKeysBetween,
} = require('./report-time');

const RECORD_TYPES = {
  cita: 'Cita',
  cliente: 'Cliente nuevo',
  negocio: 'Negocio abierto',
  cierre: 'Cierre',
  ticketGenerado: 'Ticket generado',
  cobro: 'Cobro',
  gasto: 'Gasto',
};

function num(value) {
  return Number(value) || 0;
}

function emptyBucket(key) {
  return {
    key,
    citas: 0,
    clientes: 0,
    negocios: 0,
    cierres: 0,
    generado: 0,
    cobrado: 0,
    gastos: 0,
  };
}

function addRecord(bucket, record) {
  switch (record.type) {
    case RECORD_TYPES.cita: bucket.citas += 1; break;
    case RECORD_TYPES.cliente: bucket.clientes += 1; break;
    case RECORD_TYPES.negocio: bucket.negocios += 1; break;
    case RECORD_TYPES.cierre: bucket.cierres += 1; break;
    case RECORD_TYPES.ticketGenerado: bucket.generado += num(record.amount); break;
    case RECORD_TYPES.cobro: bucket.cobrado += num(record.amount); break;
    case RECORD_TYPES.gasto: bucket.gastos += num(record.amount); break;
    default: break;
  }
}

// Agrupa por una clave temporal. Si hay rango (Desde/Hasta) rellena los
// periodos vacíos para que la gráfica muestre también los meses/semanas en cero.
function bucketize(records, keyOf, rangeOf, from, to) {
  const map = new Map();
  records.forEach((record) => {
    const key = keyOf(record.at);
    if (!key) return;
    if (!map.has(key)) map.set(key, emptyBucket(key));
    addRecord(map.get(key), record);
  });

  const dates = records.map((r) => asDate(r.at)).filter(Boolean).sort((a, b) => a - b);
  const start = asDate(from) || dates[0];
  const end = asDate(to) || dates[dates.length - 1];
  if (start && end) {
    rangeOf(keyOf(start), keyOf(end)).forEach((key) => {
      if (!map.has(key)) map.set(key, emptyBucket(key));
    });
  }
  return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
}

function buildTimeline(records, from, to) {
  const list = (Array.isArray(records) ? records : []).filter((r) => asDate(r.at));
  return {
    months: bucketize(list, monthKey, monthKeysBetween, from, to),
    weeks: bucketize(list, weekKey, weekKeysBetween, from, to),
  };
}

// Mejores asesores: primero por dinero cobrado, luego por cierres y citas.
function buildRanking(byUser, limit = 5) {
  return (Array.isArray(byUser) ? byUser : [])
    .map((row) => ({
      userId: String(row.userId || ''),
      name: row.userName || '—',
      prospectos: num(row.prospects),
      citas: num(row.appointments),
      negociaciones: num(row.negotiations),
      cierres: num(row.closures),
      negociosActivos: num(row.activeBusinesses),
      generado: num(row.ticketsGenerated),
      cobrado: num(row.ticketsCollected),
      porCobrar: num(row.ticketsPendingAmount),
    }))
    .filter((r) => r.cobrado || r.generado || r.citas || r.cierres || r.prospectos || r.negociosActivos || r.negociaciones)
    .sort((a, b) => b.cobrado - a.cobrado || b.cierres - a.cierres || b.citas - a.citas || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((r, index) => ({ position: index + 1, ...r }));
}

module.exports = {
  RECORD_TYPES,
  buildTimeline,
  buildRanking,
};
