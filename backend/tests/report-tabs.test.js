'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

test('Mis reportes separa REPORTES GENERALES y REPORTE PERSONAL para jefes', () => {
  const reports = read('frontend', 'pages', 'reports', 'reports.js');

  assert.match(reports, /REPORTES GENERALES/, 'debe existir la pestaña general');
  assert.match(reports, /REPORTE PERSONAL/, 'debe existir la pestaña personal');
  assert.match(reports, /data-report-tab=/, 'los botones llevan el atributo de pestaña');
  assert.match(reports, /tabButton\('general', 'REPORTES GENERALES'\)/);
  assert.match(reports, /tabButton\('personal', 'REPORTE PERSONAL'\)/);
  assert.match(reports, /permissions\.includes\('reports_gerencia'\)/, 'los roles personalizados con permiso también entran');
  assert.match(reports, /permissions\.includes\('system_admin'\)/, 'system_admin also ve reportes generales');
  assert.match(reports, /Todo el equipo/, 'el selector general debe permitir todo el equipo');
  assert.match(reports, /id="report-from"/);
  assert.match(reports, /id="report-to"/);
  assert.match(reports, /id="report-apply"/, 'debe haber botón de actualizar');
  assert.doesNotMatch(reports, /id="report-csv"/, 'el botón CSV se quitó: solo queda el Excel');
  assert.doesNotMatch(reports, /card\('Comisiones'/, 'no debe duplicar tickets cobrados como comisiones');
});

test('la vista personal de jefes usa management con userId=me', () => {
  const reports = read('frontend', 'pages', 'reports', 'reports.js');

  assert.match(reports, /params\.userId = activeTab === 'personal' \? 'me'/, 'la pestaña personal consulta solo al jefe');
  assert.match(reports, /API\.reports\.management\(managementParams\(\)\)/, 'reutiliza el endpoint de gerencia');
  assert.match(reports, /API\.dashboard\.userReport\('me', requestParams\(\)\)/, 'los asesores conservan su reporte personal');
});

test('Mis reportes lista negocios, tickets por cobrar y gastos, no solo totales', () => {
  const reports = read('frontend', 'pages', 'reports', 'reports.js');

  assert.match(reports, /Negocios activos/, 'debe listar negocios activos');
  assert.match(reports, /Tickets por cobrar/, 'debe listar tickets pendientes');
  assert.match(reports, /Relación de gastos hechos/, 'debe listar los gastos');
  assert.match(reports, /activeBusinessesTable\(report\.businesses\)/);
  assert.match(reports, /pendingTicketsTable\(report\.pendingTickets\)/);
  assert.match(reports, /expensesTable\(report\.expenses\)/);
});

test('el backend de gerencia resuelve me y devuelve la cartera vigente', () => {
  const controller = read('backend', 'src', 'controllers', 'report.controller.js');

  assert.match(controller, /function resolveSelectedUserId\(value, req\)/);
  assert.match(controller, /raw === 'me' \|\| raw === 'self'/, 'acepta me como propio usuario');
  assert.match(controller, /businessOwnerMatch\(userIds\)/, 'negocios por captador, responsable o socio');
  assert.match(controller, /TICKET_PENDING_EXPR/, 'saldo pendiente nunca negativo');
  assert.match(controller, /activeBusinessFilter = \{ status: 'activo'/, 'cartera de negocios activos');
  assert.match(controller, /pendingTicketFilter = \{/, 'cartera de tickets por cobrar');
  assert.match(controller, /portfolio,/, 'expone el resumen de cartera');
  assert.match(controller, /businesses: businessList/, 'expone el detalle de negocios');
  assert.match(controller, /pendingTickets: pendingTicketList/, 'expone el detalle de tickets pendientes');
  assert.match(controller, /userId: selectedUserId \|\| 'all'/, 'informa el filtro aplicado');

  // El saldo vigente se consulta sin $expr de fechas; el rango sigue aplicando
  // al detalle de tickets/gastos del periodo.
  const balanceBlock = controller.slice(
    controller.indexOf('// Saldo ACTUAL por cobrar'),
    controller.indexOf('const generated = ticketGeneratedAgg')
  );
  assert.match(balanceBlock, /match: \{ user: userId, status: \{ \$ne: 'cancelado' \} \}/);
  assert.doesNotMatch(balanceBlock, /ticketDateExpr/);
});

test('Reportes exporta un Excel con datos generales, tablas nativas y gráficas', () => {
  const routes = read('backend', 'src', 'routes', 'general.routes.js');
  const controller = read('backend', 'src', 'controllers', 'report.controller.js');
  const services = read('frontend', 'js', 'services', 'index.js');
  const reports = read('frontend', 'pages', 'reports', 'reports.js');
  const excel = read('backend', 'src', 'utils', 'report-excel.js');
  const engine = read('backend', 'src', 'utils', 'xlsx.js');

  assert.match(routes, /management\/export-excel/);
  assert.match(controller, /const managementXlsx = asyncHandler/);
  assert.match(controller, /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
  assert.match(services, /managementExcel:/);
  assert.match(services, /downloadXlsx:/);
  assert.match(reports, /id="report-excel"/, 'debe existir el botón de Excel');
  assert.match(reports, /API\.reports\.managementExcel/);

  // El libro usa tablas nativas de Excel y gráficas de barras/pastel.
  assert.match(engine, /function tableXml\(/);
  assert.match(engine, /<tableParts count="/);
  assert.match(excel, /name: 'TablaComparativa'/);
  assert.match(excel, /name: 'TablaNegocios'/);
  assert.match(excel, /name: 'TablaGastos'/);
  assert.match(excel, /type: 'bar'/);
  assert.match(excel, /type: 'pie'/);
});

test('el libro Excel de gerencia se genera como un XLSX real', () => {
  const { buildManagementWorkbook } = require('../src/utils/report-excel');

  const byUser = [{
    userName: 'Ana López',
    advisor: { role: 'Asesora', roleCode: 'asesor' },
    prospects: 10, contacts: 8, appointments: 4, tasks: 5,
    negotiations: 3, promises: 2, closures: 1,
    closureValue: 500000, commission: 25000, cancellations: 0,
    activeBusinesses: 2, concludedBusinesses: 1, cancelledBusinesses: 0,
    investment: 1500, ticketsGenerated: 300000, ticketsCollected: 200000,
    ticketsPendingAmount: 100000, ticketsCount: 2, ticketsPending: 1,
    ticketsCollectedCount: 1, goals: 1, conversion: 30,
  }];
  const totals = {
    ...byUser[0],
    ticketsPendingAmount: 100000,
  };
  const data = {
    from: '2026-11-01',
    to: '2026-11-30',
    totals,
    portfolio: {
      activeBusinesses: 2,
      activeBusinessesValue: 1200000,
      pendingTickets: 1,
      pendingTicketsAmount: 100000,
    },
    byUser,
    businesses: [{
      name: 'Casa Lomas',
      currentStage: 'NOTARIA',
      operationType: 'venta',
      valueOperation: 1200000,
      ticketValue: 500000,
      mainAdvisor: { name: 'Ana López' },
      buyerClient: { name: 'María García' },
      property: { folio: 'F-1', address: 'Lomas 45', city: 'Querétaro', type: 'Casa' },
      createdAt: new Date('2026-11-10T12:00:00Z'),
    }],
    pendingTickets: [{
      business: { name: 'Casa Lomas' },
      user: { name: 'Ana López' },
      generatedAmount: 500000,
      collectedAmount: 400000,
      status: 'parcial',
      generatedAt: new Date('2026-11-10T12:00:00Z'),
      collectedAt: null,
      createdAt: new Date('2026-11-10T12:00:00Z'),
    }],
    tickets: [{
      business: { name: 'Casa Lomas' },
      user: { name: 'Ana López' },
      generatedAmount: 500000,
      collectedAmount: 200000,
      status: 'parcial',
      generatedAt: new Date('2026-11-10T12:00:00Z'),
      collectedAt: new Date('2026-11-20T12:00:00Z'),
      createdAt: new Date('2026-11-10T12:00:00Z'),
    }],
    expenses: [{
      date: new Date('2026-11-12T12:00:00Z'),
      user: { name: 'Ana López' },
      concept: 'Publicidad',
      category: 'marketing',
      business: { name: 'Casa Lomas' },
      amount: 1500,
      observations: '',
    }],
  };

  const workbook = buildManagementWorkbook(data, { from: '2026-11-01', to: '2026-11-30' });
  assert.ok(Buffer.isBuffer(workbook), 'debe devolver un Buffer');
  assert.equal(workbook.subarray(0, 2).toString('latin1'), 'PK', 'debe ser un ZIP/XLSX');
  assert.ok(workbook.includes(Buffer.from('xl/charts/chart1.xml')), 'incluye gráficas');
  assert.ok(workbook.includes(Buffer.from('xl/tables/table1.xml')), 'incluye tablas nativas');
  assert.ok(workbook.includes(Buffer.from('xl/worksheets/sheet6.xml')), 'incluye las 6 hojas');

  assert.doesNotThrow(() => buildManagementWorkbook({}, {}), 'sin datos también debe generar un libro válido');
});
