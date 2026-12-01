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

// Módulos del reporte. Cada uno tiene su propio top 5 de asesores con el mismo
// criterio: si el módulo maneja dinero se ordena por monto y luego por cantidad;
// si no, por cantidad.
const MODULES = [
  { key: 'clientes', title: 'Clientes registrados', type: RECORD_TYPES.cliente, money: false },
  { key: 'citas', title: 'Citas', type: RECORD_TYPES.cita, money: false },
  { key: 'negocios', title: 'Negocios abiertos', type: RECORD_TYPES.negocio, money: true },
  { key: 'cierres', title: 'Cierres', type: RECORD_TYPES.cierre, money: true },
  { key: 'cobros', title: 'Cobros (tickets cobrados)', type: RECORD_TYPES.cobro, money: true },
  { key: 'gastos', title: 'Gastos', type: RECORD_TYPES.gasto, money: true },
];

function buildModuleRankings(records, limit = 5) {
  const list = Array.isArray(records) ? records : [];
  return MODULES.map((module) => {
    const ofType = list.filter((r) => r.type === module.type);
    const byAdvisor = new Map();
    ofType.filter((r) => r.asesorId).forEach((r) => {
      const entry = byAdvisor.get(r.asesorId) || { asesorId: r.asesorId, asesor: r.asesor, count: 0, amount: 0 };
      entry.count += 1;
      entry.amount += num(r.amount);
      byAdvisor.set(r.asesorId, entry);
    });
    const top = Array.from(byAdvisor.values())
      .sort((a, b) => (module.money ? b.amount - a.amount : 0) || b.count - a.count || a.asesor.localeCompare(b.asesor))
      .slice(0, limit)
      .map((entry, index) => ({ position: index + 1, ...entry }));
    return {
      key: module.key,
      title: module.title,
      type: module.type,
      money: module.money,
      total: {
        count: ofType.length,
        amount: ofType.reduce((acc, r) => acc + num(r.amount), 0),
      },
      list: top,
    };
  });
}

module.exports = {
  RECORD_TYPES,
  MODULES,
  buildTimeline,
  buildRanking,
  buildModuleRankings,
};
