'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

// Lee una entrada del ZIP generado por xlsx.js (local headers, deflate).
function zipEntry(buffer, wanted) {
  let pos = 0;
  while (pos + 30 <= buffer.length && buffer.readUInt32LE(pos) === 0x04034b50) {
    const compressedSize = buffer.readUInt32LE(pos + 18);
    const nameLength = buffer.readUInt16LE(pos + 26);
    const extraLength = buffer.readUInt16LE(pos + 28);
    const nameStart = pos + 30;
    const name = buffer.toString('utf8', nameStart, nameStart + nameLength);
    const dataStart = nameStart + nameLength + extraLength;
    if (name === wanted) {
      return zlib.inflateRawSync(buffer.subarray(dataStart, dataStart + compressedSize)).toString('utf8');
    }
    pos = dataStart + compressedSize;
  }
  return null;
}
const time = require('../src/utils/report-time');
const analytics = require('../src/utils/report-analytics');
const { buildManagementWorkbook } = require('../src/utils/report-excel');

test('las fechas del reporte se leen en hora de Hermosillo (UTC-7)', () => {
  // 12:00 PM de Hermosillo del 1 de diciembre de 2026 = 19:00 UTC.
  assert.equal(time.dateLabel('2026-12-01T19:00:00.000Z'), '01/12/2026');
  assert.equal(time.timeLabel('2026-12-01T19:00:00.000Z'), '12:00');
  // 06:00 UTC del 1 de diciembre aún es 30 de noviembre en Hermosillo.
  assert.equal(time.dayKey('2026-12-01T06:00:00.000Z'), '2026-11-30');
  assert.equal(time.monthKey('2026-12-01T06:00:00.000Z'), '2026-11');
  assert.equal(time.timeLabel('2026-12-01T06:30:00.000Z'), '23:30');
});

test('las semanas empiezan en lunes y los meses se agrupan por mes de Hermosillo', () => {
  // 2 de diciembre de 2026 es miércoles: su semana empieza el lunes 30 de noviembre.
  assert.equal(time.weekKey('2026-12-02T15:00:00.000Z'), '2026-11-30');
  assert.equal(time.weekLabel('2026-11-30'), '30/11/2026 al 06/12/2026');
  assert.equal(time.monthLabel('2026-11'), 'Nov 2026');
});

test('los rangos de meses y semanas cubren Desde/Hasta sin huecos', () => {
  assert.deepEqual(time.monthKeysBetween('2026-10-15', '2026-12-01'), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(time.weekKeysBetween('2026-11-25', '2026-12-10'), ['2026-11-23', '2026-11-30', '2026-12-07']);
});

test('la línea de tiempo agrupa citas, cierres, cobros y gastos por mes y por semana', () => {
  const records = [
    { type: 'Cita', at: '2026-11-03T18:00:00.000Z', amount: 0 },
    { type: 'Cobro', at: '2026-11-04T18:00:00.000Z', amount: 1000 },
    { type: 'Gasto', at: '2026-11-04T19:00:00.000Z', amount: 300 },
    { type: 'Cierre', at: '2026-12-01T19:00:00.000Z', amount: 500000 },
    { type: 'Cobro', at: '2026-12-02T19:00:00.000Z', amount: 250 },
  ];
  const timeline = analytics.buildTimeline(records, '2026-10-01T07:00:00.000Z', '2026-12-31T06:59:00.000Z');

  const nov = timeline.months.find((b) => b.key === '2026-11');
  const dec = timeline.months.find((b) => b.key === '2026-12');
  const oct = timeline.months.find((b) => b.key === '2026-10');
  assert.equal(nov.citas, 1);
  assert.equal(nov.cobrado, 1000);
  assert.equal(nov.gastos, 300);
  assert.equal(dec.cierres, 1);
  assert.equal(dec.cobrado, 250);
  assert.equal(oct.citas, 0, 'los meses vacíos del rango deben aparecer en cero');

  const week = timeline.weeks.find((b) => b.key === '2026-11-30');
  assert.ok(week, 'la semana del 30 de noviembre debe existir');
  assert.equal(week.cierres, 1);
});

test('el top 5 ordena por dinero cobrado y luego por cierres', () => {
  const byUser = [
    { userName: 'Ana', prospects: 3, appointments: 2, closures: 1, ticketsCollected: 1000, ticketsGenerated: 2000 },
    { userName: 'Beto', prospects: 9, appointments: 1, closures: 0, ticketsCollected: 5000, ticketsGenerated: 6000 },
    { userName: 'Caro', prospects: 1, appointments: 1, closures: 2, ticketsCollected: 1000, ticketsGenerated: 0 },
    { userName: 'Dani', prospects: 0, appointments: 0, closures: 0, ticketsCollected: 0, ticketsGenerated: 0 },
  ];
  const top = analytics.buildRanking(byUser);
  assert.deepEqual(top.map((r) => r.name), ['Beto', 'Caro', 'Ana']);
  assert.deepEqual(top.map((r) => r.position), [1, 2, 3]);
  assert.ok(!top.some((r) => r.name === 'Dani'), 'sin actividad no entra al top');
});

test('el libro incluye hojas por mes, por semana, top 5 y detalle completo con gráficas', () => {
  const data = {
    totals: { prospects: 2, appointments: 1, closures: 1, ticketsCollected: 1000, ticketsPendingAmount: 0 },
    portfolio: { activeBusinesses: 0, pendingTickets: 0, pendingTicketsAmount: 0 },
    byUser: [{ userName: 'Ana', prospects: 2, appointments: 1, closures: 1, ticketsCollected: 1000 }],
    records: [
      { type: 'Cita', at: '2026-11-03T18:00:00.000Z', asesor: 'Ana', detail: 'visita · Juan', status: 'pendiente', amount: 0 },
      { type: 'Cobro', at: '2026-11-04T18:00:00.000Z', asesor: 'Ana', detail: 'Casa Lomas', status: 'parcial', amount: 1000 },
    ],
  };
  const workbook = buildManagementWorkbook(data, { from: '2026-10-01T07:00:00.000Z', to: '2026-11-30T06:59:00.000Z' });
  assert.equal(workbook.subarray(0, 2).toString('latin1'), 'PK');
  assert.ok(workbook.includes(Buffer.from('xl/worksheets/sheet10.xml')), 'debe tener 10 hojas');
  assert.ok(workbook.includes(Buffer.from('xl/tables/table1.xml')), 'la hoja MESES debe tener tabla nativa');
  assert.ok(workbook.includes(Buffer.from('xl/charts/chart8.xml')), 'debe incluir varias gráficas');
});

test('las gráficas del Excel apuntan a rangos de una hoja oculta (se dibujan en cualquier visor)', () => {
  const data = {
    totals: { prospects: 2, appointments: 1, closures: 1, ticketsCollected: 1000, ticketsPendingAmount: 0 },
    portfolio: { activeBusinesses: 0, pendingTickets: 0, pendingTicketsAmount: 0 },
    byUser: [{ userName: 'Ana', prospects: 2, appointments: 1, closures: 1, ticketsCollected: 1000 }],
    records: [
      { type: 'Cita', at: '2026-11-03T18:00:00.000Z', asesor: 'Ana', detail: 'visita · Juan', status: 'pendiente', amount: 0 },
      { type: 'Cobro', at: '2026-11-04T18:00:00.000Z', asesor: 'Ana', detail: 'Casa Lomas', status: 'parcial', amount: 1000 },
    ],
  };
  const workbook = buildManagementWorkbook(data, { from: '2026-10-01T07:00:00.000Z', to: '2026-11-30T06:59:00.000Z' });

  const workbookXml = zipEntry(workbook, 'xl/workbook.xml');
  assert.ok(workbookXml, 'el paquete debe incluir workbook.xml');
  assert.match(workbookXml, /name="DATOS GRAFICAS"/, 'existe la hoja oculta de datos');
  assert.match(workbookXml, /name="DATOS GRAFICAS"[^>]*state="hidden"/, 'la hoja de datos está oculta');
  assert.equal((workbookXml.match(/state="hidden"/g) || []).length, 1, 'sólo la hoja de datos se oculta');

  const chart1 = zipEntry(workbook, 'xl/charts/chart1.xml');
  assert.ok(chart1, 'debe existir chart1.xml');
  assert.match(chart1, /<c:strRef>/, 'las categorías se enlazan a celdas');
  assert.match(chart1, /<c:numRef>/, 'los valores se enlazan a celdas');
  assert.match(chart1, /'DATOS GRAFICAS'!\$A\$2:\$A\$7/, 'la categoría usa el rango real de la hoja');

  const dataSheet = zipEntry(workbook, 'xl/worksheets/sheet11.xml');
  assert.ok(dataSheet, 'la hoja oculta de datos debe existir');
  assert.match(dataSheet, /Prospectos|Contactos|Citas/, 'la hoja de datos guarda las categorías de las gráficas');
});

test('el reporte muestra solo el botón de Excel, top 5 por módulo y la ventana de detalle', () => {
  const reports = read('frontend', 'pages', 'reports', 'reports.js');
  assert.match(reports, /id="report-excel"/);
  assert.doesNotMatch(reports, /id="report-csv"/);
  assert.match(reports, /function moduleCards\(list\)/);
  assert.match(reports, /function openDetailWindow\(records, modules, initialType\)/);
  assert.match(reports, /\$\{moduleCards\(report\.moduleRankings\)\}/);
  assert.match(reports, /id="report-detail-all"/);
  assert.match(reports, /data-detail-type="\$\{UI\.escapeHtml\(m\.type\)\}"/);
});

test('el top 5 usa un solo criterio para todos los módulos y el controlador lo calcula', () => {
  const analytics = require('../src/utils/report-analytics');
  const records = [
    { type: 'Cliente nuevo', asesorId: 'a', asesor: 'Ana', amount: 0 },
    { type: 'Cliente nuevo', asesorId: 'a', asesor: 'Ana', amount: 0 },
    { type: 'Cliente nuevo', asesorId: 'b', asesor: 'Beto', amount: 0 },
    { type: 'Cobro', asesorId: 'b', asesor: 'Beto', amount: 900 },
    { type: 'Cobro', asesorId: 'a', asesor: 'Ana', amount: 100 },
    { type: 'Gasto', asesorId: 'a', asesor: 'Ana', amount: 50 },
  ];
  const modules = analytics.buildModuleRankings(records);
  const clients = modules.find((m) => m.key === 'clientes');
  const cobros = modules.find((m) => m.key === 'cobros');
  assert.equal(clients.money, false);
  assert.deepEqual(clients.list.map((r) => r.asesor), ['Ana', 'Beto'], 'sin dinero se ordena por cantidad');
  assert.deepEqual(cobros.list.map((r) => r.asesor), ['Beto', 'Ana'], 'con dinero se ordena por monto');
  assert.equal(cobros.total.amount, 1000);
  assert.equal(modules.length, analytics.MODULES.length);

  const controller = read('backend', 'src', 'controllers', 'report.controller.js');
  assert.match(controller, /moduleRankings = buildModuleRankings\(records\)/);
  assert.match(controller, /moduleRankings,\r?\n/);
});

test('el controlador usa fechas reales para prospectos y contactos', () => {
  const controller = read('backend', 'src', 'controllers', 'report.controller.js');
  assert.match(controller, /clientPeriod = buildPeriodFilter\(from, to, 'fechaRegistro'\)/);
  assert.doesNotMatch(controller, /Client\.countDocuments\(\{ \.\.\.period, asesorAsignado/);
  assert.match(controller, /const records = await collectRecords/);
  assert.match(controller, /const timeline = buildTimeline\(records, from, to\)/);
  assert.match(controller, /const ranking = buildRanking\(rows\)/);
});
