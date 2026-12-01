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
  assert.match(reports, /id="report-csv"/, 'debe poder exportar CSV');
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
