'use strict';

// Libro Excel del reporte de gerencia, a partir de los mismos datos que entrega
// GET /reports/management. Hojas:
//   · RESUMEN            datos generales, cartera, indicadores y 4 gráficas
//   · MESES              movimientos agrupados por mes + gráficas
//   · SEMANAS            movimientos agrupados por semana (lunes a domingo) + gráficas
//   · TOP 5              mejores 5 asesores + gráficas
//   · COMPARATIVA ASESORES  tabla por asesor + gráficas
//   · DETALLE            todos los movimientos, con día y hora de Hermosillo
//   · NEGOCIOS ACTIVOS, TICKETS POR COBRAR, TICKETS DEL PERIODO y GASTOS
//
// Regla del reporte: la cartera vigente (negocios activos y tickets por cobrar)
// NO se recorta por fechas; el rango aplica a la actividad del periodo.
// Todas las fechas y horas se muestran en hora de Hermosillo (UTC-7).

const { buildWorkbook } = require('./xlsx');
const { buildTimeline, buildRanking, buildModuleRankings } = require('./report-analytics');
const T = require('./report-time');

const COLORS = {
  navy: '0E2233',
  blue: '1D4E6C',
  gold: 'C9A227',
  green: '1B7F4B',
  red: 'B91C1C',
  gray: '64748B',
  teal: '0F766E',
  purple: '6D28D9',
};

function money(value) {
  return Number(value) || 0;
}

function integer(value) {
  return Math.round(Number(value) || 0);
}

function percent(value) {
  return (Number(value) || 0) / 100;
}

function periodLabel(from, to) {
  if (!from && !to) return 'Histórico completo (sin límite de fechas)';
  if (from && to) return `${T.dateLabel(from)} al ${T.dateLabel(to)}`;
  if (from) return `Desde ${T.dateLabel(from)}`;
  return `Hasta ${T.dateLabel(to)}`;
}

function humanize(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return '—';
  const lower = text.toLowerCase();
  const known = {
    negociacion: 'Negociación',
    integracion: 'Integración',
    avaluo: 'Avalúo',
    revision_avaluo: 'Revisión de avalúo',
    notaria: 'Notaría',
    dictamen_presupuesto: 'Dictamen de presupuesto',
    promesa: 'Promesa',
    firma: 'Firma',
    pago: 'Pago',
    entrega: 'Entrega',
    activo: 'Activo',
    concluido: 'Concluido',
    cancelado: 'Cancelado',
    pendiente: 'Pendiente',
    generado: 'Generado',
    parcial: 'Parcial',
    cobrado: 'Cobrado',
  };
  return known[lower] || text.replace(/_/g, ' ');
}

function personName(person) {
  if (!person) return '';
  if (typeof person === 'string') return person;
  return String(person.name || person.nombre || '').trim();
}

function businessAdvisors(business) {
  const names = [];
  [
    business.mainAdvisor,
    business.partnerAdvisor,
    business.asesor_captador_id,
    business.asesor_cliente_id,
  ].forEach((person) => {
    const name = personName(person);
    if (name && !names.includes(name)) names.push(name);
  });
  [business.captadorExternalName, business.partnerAdvisorName].forEach((name) => {
    const clean = String(name || '').trim();
    if (clean && !names.includes(clean)) names.push(clean);
  });
  return names.join(', ') || '—';
}

function businessClient(business) {
  const names = [business.buyerClient, business.cliente_id, business.sellerClient]
    .map(personName)
    .filter(Boolean);
  return names.length ? Array.from(new Set(names)).join(', ') : '—';
}

function businessProperty(business) {
  const property = business.property;
  if (!property) return '—';
  const parts = [
    property.folio ? `#${property.folio}` : '',
    property.address,
    property.zone,
    property.city,
    property.type,
  ].filter(Boolean);
  return parts.join(' · ') || '—';
}

function ticketBalance(ticket) {
  return Math.max(0, money(ticket.generatedAmount) - money(ticket.collectedAmount));
}

function sectionRow(title, columns) {
  return {
    height: 24,
    cells: [{ v: title, s: 'section' }, ...Array(Math.max(0, columns - 1)).fill(null)],
  };
}

function headerRow(labels) {
  return {
    height: 32,
    cells: labels.map((label) => ({ v: label, s: 'header' })),
  };
}

function titleRows(title, subtitle, columns) {
  return [
    { height: 34, cells: [{ v: title, s: 'coverTitle' }, ...Array(columns - 1).fill(null)] },
    { height: 20, cells: [{ v: subtitle, s: 'subtitle' }, ...Array(columns - 1).fill(null)] },
  ];
}

function padRows(rows, target) {
  while (rows.length < target) rows.push({ height: 15, cells: [] });
}

function summaryRows(totals, portfolio, data, options) {
  const rows = [];
  const merges = [];
  const sections = {};
  const pushes = (row) => rows.push(row);
  const section = (key, title, columns) => {
    sections[key] = rows.length;
    pushes(sectionRow(title, columns));
    merges.push([rows.length - 1, 0, rows.length - 1, columns - 1]);
  };

  pushes({ height: 34, cells: [{ v: 'INMOBLES · REPORTE GENERAL DE OPERACIÓN', s: 'coverTitle' }] });
  pushes({ height: 20, cells: [{ v: `Generado el ${T.dateLabel(new Date())} ${T.timeLabel(new Date())} (hora de Hermosillo)`, s: 'subtitle' }] });
  pushes({ height: 20, cells: [{ v: `${periodLabel(options.from, options.to)} · ${options.scope}`, s: 'subtitle' }] });
  merges.push([0, 0, 0, 5], [1, 0, 1, 5], [2, 0, 2, 5]);
  pushes({ height: 8, cells: [] });

  section('general', 'DATOS GENERALES', 6);
  const general = [
    ['Periodo analizado', periodLabel(options.from, options.to)],
    ['Alcance', options.scope],
    ['Asesores incluidos', `${integer(options.advisorCount)} asesor${integer(options.advisorCount) === 1 ? '' : 'es'}`],
    ['Movimientos registrados', `${integer((data.records || []).length)} (citas, clientes, negocios, cierres, tickets y gastos)`],
    ['Filtros aplicados', options.filtersText],
    ['Moneda', 'Peso mexicano (MXN)'],
  ];
  general.forEach(([label, value]) => {
    pushes({ height: 22, cells: [{ v: label, s: 'kpiLabel' }, { v: value, s: 'kpiValueText' }] });
  });

  pushes({ height: 8, cells: [] });
  section('portfolio', 'CARTERA VIGENTE (sin recorte por fechas)', 6);
  pushes(headerRow(['Concepto', 'Cantidad', 'Monto', '', '', '']));
  const portfolioRows = [
    ['Negocios activos', portfolio.activeBusinesses, portfolio.activeBusinessesValue],
    ['Tickets por cobrar', portfolio.pendingTickets, portfolio.pendingTicketsAmount],
    ['Tickets cobrados en el periodo', integer(totals.ticketsCollectedCount), totals.ticketsCollected],
    ['Tickets generados en el periodo', integer(totals.ticketsCount), totals.ticketsGenerated],
  ];
  portfolioRows.forEach(([label, count, amount]) => {
    pushes({
      height: 20,
      cells: [
        { v: label, s: 'text' },
        { v: integer(count), s: 'number' },
        { v: money(amount), s: 'money' },
      ],
    });
  });

  pushes({ height: 8, cells: [] });
  section('indicators', 'INDICADORES DEL EQUIPO (periodo)', 6);
  pushes(headerRow(['Indicador', 'Valor', '', '', '', '']));
  const indicators = [
    ['Prospectos', integer(totals.prospects), 'number'],
    ['Contactos', integer(totals.contacts), 'number'],
    ['Citas', integer(totals.appointments), 'number'],
    ['Tareas', integer(totals.tasks), 'number'],
    ['Negociaciones', integer(totals.negotiations), 'number'],
    ['Promesas', integer(totals.promises), 'number'],
    ['Cierres', integer(totals.closures), 'number'],
    ['Valor de cierres', money(totals.closureValue), 'money'],
    ['Comisión (ticket)', money(totals.commission), 'money'],
    ['Cancelaciones', integer(totals.cancellations), 'number'],
    ['Gastos / inversión', money(totals.investment), 'money'],
    ['Metas activas', integer(totals.goals), 'number'],
    ['Conversión', percent(totals.conversion), 'percent'],
  ];
  indicators.forEach(([label, value, style]) => {
    pushes({ height: 20, cells: [{ v: label, s: 'text' }, { v: value, s: style }] });
  });

  pushes({ height: 10, cells: [] });
  section('charts', 'GRÁFICAS DEL PERIODO', 6);

  const top = rows.length;
  const charts = [];
  charts.push({
    type: 'bar',
    title: 'Embudo comercial del periodo',
    anchor: { fromCol: 0, fromRow: top, toCol: 7, toRow: top + 20 },
    categories: ['Prospectos', 'Contactos', 'Citas', 'Negociaciones', 'Promesas', 'Cierres'],
    series: [{
      name: 'Cantidad',
      values: [totals.prospects, totals.contacts, totals.appointments, totals.negotiations, totals.promises, totals.closures].map(integer),
      color: COLORS.blue,
    }],
    numberFormat: '#,##0',
    showValues: true,
  });
  charts.push({
    type: 'pie',
    title: 'Estado de los negocios',
    anchor: { fromCol: 8, fromRow: top, toCol: 15, toRow: top + 20 },
    categories: ['Activos', 'Concluidos', 'Cancelados'],
    series: [{
      name: 'Negocios',
      values: [totals.activeBusinesses, totals.concludedBusinesses, totals.cancelledBusinesses].map(integer),
    }],
    colors: [COLORS.gold, COLORS.green, COLORS.red],
    numberFormat: '#,##0',
  });
  charts.push({
    type: 'pie',
    title: 'Tickets: cobrado vs por cobrar',
    anchor: { fromCol: 0, fromRow: top + 21, toCol: 7, toRow: top + 41 },
    categories: ['Cobrado', 'Por cobrar'],
    series: [{ name: 'Monto', values: [money(totals.ticketsCollected), money(totals.ticketsPendingAmount)] }],
    colors: [COLORS.green, COLORS.red],
    numberFormat: '$#,##0.00',
  });
  charts.push({
    type: 'bar',
    title: 'Cierres vs gastos del periodo (MXN)',
    anchor: { fromCol: 8, fromRow: top + 21, toCol: 15, toRow: top + 41 },
    categories: ['Valor de cierres', 'Gastos / inversión'],
    series: [{ name: 'Monto', values: [money(totals.closureValue), money(totals.investment)], color: COLORS.purple }],
    numberFormat: '$#,##0.00',
    showValues: true,
  });

  padRows(rows, top + 42);

  return {
    name: 'RESUMEN',
    tabSelected: true,
    freezeRows: 0,
    columns: [30, 24, 18, 16, 16, 16, 3, 10, 10, 10, 10, 10, 10, 10, 10, 10],
    rows,
    merges,
    charts,
  };
}

// Hoja de periodos (meses o semanas): tabla con totales y dos gráficas.
function periodSheet({ name, title, unit, buckets, labelOf, options }) {
  const list = Array.isArray(buckets) ? buckets : [];
  const labels = [
    'Periodo', 'Citas', 'Clientes nuevos', 'Negocios abiertos', 'Cierres',
    'Tickets generados (MXN)', 'Cobrado (MXN)', 'Gastos (MXN)', 'Cobrado menos gastos (MXN)',
  ];
  const columns = labels.length;
  const rows = [
    ...titleRows(title, `${periodLabel(options.from, options.to)} · ${options.scope} · ${list.length} ${unit}${list.length === 1 ? '' : 's'}`, columns),
    headerRow(labels),
  ];
  const headerIndex = 2;

  const totals = list.reduce((acc, b) => {
    acc.citas += b.citas;
    acc.clientes += b.clientes;
    acc.negocios += b.negocios;
    acc.cierres += b.cierres;
    acc.generado += money(b.generado);
    acc.cobrado += money(b.cobrado);
    acc.gastos += money(b.gastos);
    return acc;
  }, { citas: 0, clientes: 0, negocios: 0, cierres: 0, generado: 0, cobrado: 0, gastos: 0 });

  list.forEach((b) => {
    rows.push({
      height: 22,
      cells: [
        { v: labelOf(b.key), s: 'text' },
        { v: b.citas, s: 'number' },
        { v: b.clientes, s: 'number' },
        { v: b.negocios, s: 'number' },
        { v: b.cierres, s: 'number' },
        { v: money(b.generado), s: 'money' },
        { v: money(b.cobrado), s: 'money' },
        { v: money(b.gastos), s: 'money' },
        { v: money(b.cobrado) - money(b.gastos), s: 'money' },
      ],
    });
  });
  if (!list.length) rows.push({ height: 22, cells: [{ v: 'Sin movimientos en el periodo', s: 'muted' }] });

  rows.push({
    height: 24,
    cells: [
      { v: 'TOTAL', s: 'totalText' },
      { v: totals.citas, s: 'totalNumber' },
      { v: totals.clientes, s: 'totalNumber' },
      { v: totals.negocios, s: 'totalNumber' },
      { v: totals.cierres, s: 'totalNumber' },
      { v: totals.generado, s: 'totalMoney' },
      { v: totals.cobrado, s: 'totalMoney' },
      { v: totals.gastos, s: 'totalMoney' },
      { v: totals.cobrado - totals.gastos, s: 'totalMoney' },
    ],
  });

  const chartTop = rows.length + 2;
  const chartBottom = chartTop + 22;
  padRows(rows, chartBottom);

  const categories = list.map((b) => labelOf(b.key));
  const charts = [
    {
      type: 'bar',
      title: `Cobrado vs gastos por ${unit} (MXN)`,
      anchor: { fromCol: 0, fromRow: chartTop, toCol: 4, toRow: chartBottom },
      categories,
      series: [
        { name: 'Cobrado', values: list.map((b) => money(b.cobrado)), color: COLORS.green },
        { name: 'Gastos', values: list.map((b) => money(b.gastos)), color: COLORS.red },
      ],
      numberFormat: '$#,##0.00',
    },
    {
      type: 'bar',
      title: `Citas y cierres por ${unit}`,
      anchor: { fromCol: 4, fromRow: chartTop, toCol: 9, toRow: chartBottom },
      categories,
      series: [
        { name: 'Citas', values: list.map((b) => b.citas), color: COLORS.blue },
        { name: 'Cierres', values: list.map((b) => b.cierres), color: COLORS.gold },
      ],
      numberFormat: '#,##0',
      showValues: true,
    },
  ];

  return {
    name,
    freezeRows: headerIndex + 1,
    columns: [24, 10, 14, 16, 12, 20, 18, 16, 22],
    rows,
    merges: [[0, 0, 0, columns - 1], [1, 0, 1, columns - 1]],
    tables: list.length ? [{
      name: name === 'MESES' ? 'TablaMeses' : 'TablaSemanas',
      fromRow: headerIndex,
      toRow: headerIndex + list.length,
      fromCol: 0,
      toCol: columns - 1,
    }] : [],
    charts,
  };
}

function rankingSheet(data, options) {
  const top = buildRanking(data.byUser);
  const labels = [
    'Lugar', 'Asesor', 'Cobrado (MXN)', 'Generado (MXN)', 'Por cobrar vigente (MXN)',
    'Prospectos', 'Citas', 'Negociaciones', 'Cierres', 'Negocios activos',
  ];
  const columns = labels.length;
  const rows = [
    ...titleRows('MEJORES 5 ASESORES', `${periodLabel(options.from, options.to)} · ${options.scope} · orden: dinero cobrado, luego cierres y citas`, columns),
    headerRow(labels),
  ];
  const headerIndex = 2;

  top.forEach((r) => {
    rows.push({
      height: 22,
      cells: [
        { v: r.position, s: 'center' },
        { v: r.name, s: 'text' },
        { v: money(r.cobrado), s: 'money' },
        { v: money(r.generado), s: 'money' },
        { v: money(r.porCobrar), s: 'money' },
        { v: r.prospectos, s: 'number' },
        { v: r.citas, s: 'number' },
        { v: r.negociaciones, s: 'number' },
        { v: r.cierres, s: 'number' },
        { v: r.negociosActivos, s: 'number' },
      ],
    });
  });
  if (!top.length) rows.push({ height: 22, cells: [{ v: 'Sin actividad en el periodo', s: 'muted' }] });

  const tables = top.length ? [{
    name: 'TablaTop5',
    fromRow: headerIndex,
    toRow: headerIndex + top.length,
    fromCol: 0,
    toCol: columns - 1,
  }] : [];
  const merges = [[0, 0, 0, columns - 1], [1, 0, 1, columns - 1]];

  // Top 5 de cada módulo (clientes, citas, negocios, cierres, cobros y gastos)
  // con el mismo criterio que la pantalla.
  rows.push({ height: 10, cells: [] });
  const moduleSection = rows.length;
  rows.push(sectionRow('TOP 5 POR MÓDULO (clientes, citas, negocios, cierres, cobros y gastos)', columns));
  merges.push([moduleSection, 0, moduleSection, columns - 1]);
  const moduleHeader = rows.length;
  rows.push(headerRow(['Lugar', 'Asesor', 'Módulo', 'Cantidad', 'Monto (MXN)']));
  const modules = buildModuleRankings(data.records);
  modules.forEach((module) => {
    module.list.forEach((r) => {
      rows.push({
        height: 22,
        cells: [
          { v: r.position, s: 'center' },
          { v: r.asesor || '—', s: 'text' },
          { v: module.title, s: 'text' },
          { v: r.count, s: 'number' },
          { v: money(r.amount), s: 'money' },
        ],
      });
    });
  });
  if (rows.length - 1 > moduleHeader) {
    tables.push({
      name: 'TablaTop5Modulos',
      fromRow: moduleHeader,
      toRow: rows.length - 1,
      fromCol: 0,
      toCol: 4,
    });
  }

  const chartTop = rows.length + 2;
  const chartBottom = chartTop + 22;
  padRows(rows, chartBottom);

  const names = top.map((r) => r.name);
  return {
    name: 'TOP 5',
    freezeRows: headerIndex + 1,
    columns: [8, 30, 18, 18, 22, 13, 11, 15, 12, 16],
    rows,
    merges,
    tables,
    charts: [
      {
        type: 'bar',
        title: 'Top 5 por dinero cobrado (MXN)',
        anchor: { fromCol: 0, fromRow: chartTop, toCol: 5, toRow: chartBottom },
        categories: names,
        series: [{ name: 'Cobrado', values: top.map((r) => money(r.cobrado)), color: COLORS.green }],
        numberFormat: '$#,##0.00',
        showValues: true,
      },
      {
        type: 'bar',
        title: 'Top 5 por citas y cierres',
        anchor: { fromCol: 5, fromRow: chartTop, toCol: 10, toRow: chartBottom },
        categories: names,
        series: [
          { name: 'Citas', values: top.map((r) => r.citas), color: COLORS.blue },
          { name: 'Cierres', values: top.map((r) => r.cierres), color: COLORS.gold },
        ],
        numberFormat: '#,##0',
        showValues: true,
      },
    ],
  };
}

function advisorRows(byUser) {
  return byUser.map((row) => [
    { v: row.userName || '—', s: 'text' },
    { v: (row.advisor && (row.advisor.role || row.advisor.roleCode)) || '—', s: 'text' },
    { v: integer(row.prospects), s: 'number' },
    { v: integer(row.contacts), s: 'number' },
    { v: integer(row.appointments), s: 'number' },
    { v: integer(row.tasks), s: 'number' },
    { v: integer(row.negotiations), s: 'number' },
    { v: integer(row.promises), s: 'number' },
    { v: integer(row.closures), s: 'number' },
    { v: money(row.closureValue), s: 'money' },
    { v: money(row.commission), s: 'money' },
    { v: integer(row.activeBusinesses), s: 'number' },
    { v: integer(row.concludedBusinesses), s: 'number' },
    { v: integer(row.cancelledBusinesses), s: 'number' },
    { v: money(row.investment), s: 'money' },
    { v: money(row.ticketsGenerated), s: 'money' },
    { v: money(row.ticketsCollected), s: 'money' },
    { v: money(row.ticketsPendingAmount), s: 'money' },
    { v: percent(row.conversion), s: 'percent' },
  ]);
}

function comparisonSheet(data, options) {
  const byUser = Array.isArray(data.byUser) ? data.byUser : [];
  const labels = [
    'Asesor', 'Rol', 'Prospectos', 'Contactos', 'Citas', 'Tareas', 'Negociaciones',
    'Promesas', 'Cierres', 'Valor de cierres', 'Comisión', 'Negocios activos',
    'Concluidos', 'Cancelados', 'Gastos', 'Tickets generados', 'Tickets cobrados',
    'Tickets por cobrar', 'Conversión',
  ];
  const rows = [
    ...titleRows('COMPARATIVA POR ASESOR', `${periodLabel(options.from, options.to)} · ${options.scope}`, labels.length),
    headerRow(labels),
    ...advisorRows(byUser).map((cells) => ({ height: 22, cells })),
  ];

  const totals = data.totals || {};
  rows.push({
    height: 24,
    cells: [
      { v: 'TOTAL DEL EQUIPO', s: 'totalText' },
      { v: '—', s: 'totalText' },
      { v: integer(totals.prospects), s: 'totalNumber' },
      { v: integer(totals.contacts), s: 'totalNumber' },
      { v: integer(totals.appointments), s: 'totalNumber' },
      { v: integer(totals.tasks), s: 'totalNumber' },
      { v: integer(totals.negotiations), s: 'totalNumber' },
      { v: integer(totals.promises), s: 'totalNumber' },
      { v: integer(totals.closures), s: 'totalNumber' },
      { v: money(totals.closureValue), s: 'totalMoney' },
      { v: money(totals.commission), s: 'totalMoney' },
      { v: integer(totals.activeBusinesses), s: 'totalNumber' },
      { v: integer(totals.concludedBusinesses), s: 'totalNumber' },
      { v: integer(totals.cancelledBusinesses), s: 'totalNumber' },
      { v: money(totals.investment), s: 'totalMoney' },
      { v: money(totals.ticketsGenerated), s: 'totalMoney' },
      { v: money(totals.ticketsCollected), s: 'totalMoney' },
      { v: money(totals.ticketsPendingAmount), s: 'totalMoney' },
      { v: percent(totals.conversion), s: 'percent' },
    ],
  });

  const headerIndex = 2;
  const tableLastRow = headerIndex + byUser.length;
  const chartTop = rows.length + 2;
  const chartBottom = chartTop + 22;
  padRows(rows, chartBottom);

  const ranking = byUser
    .slice()
    .sort((a, b) => money(b.ticketsCollected) - money(a.ticketsCollected))
    .slice(0, 8);

  const charts = [];
  if (ranking.length) {
    charts.push({
      type: 'bar',
      title: 'Cobranza por asesor (MXN)',
      anchor: { fromCol: 0, fromRow: chartTop, toCol: 9, toRow: chartBottom },
      categories: ranking.map((row) => row.userName || 'Asesor'),
      series: [
        { name: 'Cobrado', values: ranking.map((row) => money(row.ticketsCollected)), color: COLORS.green },
        { name: 'Por cobrar', values: ranking.map((row) => money(row.ticketsPendingAmount)), color: COLORS.red },
      ],
      numberFormat: '$#,##0.00',
    });
  }

  const portfolio = data.portfolio || {};
  if (money(portfolio.pendingTicketsAmount) > 0 || money(totals.ticketsCollected) > 0) {
    charts.push({
      type: 'pie',
      title: 'Tickets por cobrar del equipo',
      anchor: { fromCol: 10, fromRow: chartTop, toCol: 19, toRow: chartBottom },
      categories: ['Por cobrar', 'Cobrado en el periodo'],
      series: [{
        name: 'Monto',
        values: [money(portfolio.pendingTicketsAmount), money(totals.ticketsCollected)],
      }],
      colors: [COLORS.red, COLORS.green],
      numberFormat: '$#,##0.00',
    });
  }

  return {
    name: 'COMPARATIVA ASESORES',
    freezeRows: headerIndex + 1,
    columns: [26, 16, 11, 11, 10, 10, 13, 11, 10, 16, 15, 13, 11, 11, 15, 17, 17, 18, 11],
    rows,
    tables: byUser.length ? [{
      name: 'TablaComparativa',
      fromRow: headerIndex,
      toRow: tableLastRow,
      fromCol: 0,
      toCol: labels.length - 1,
    }] : [],
    merges: [
      [0, 0, 0, labels.length - 1],
      [1, 0, 1, labels.length - 1],
    ],
    charts,
  };
}

// Todos los movimientos del periodo, del más reciente al más antiguo, con día y
// hora de Hermosillo para poder filtrar por fecha u hora en Excel.
function detailSheet(data, options) {
  const list = Array.isArray(data.records) ? data.records : [];
  const labels = ['Fecha', 'Hora', 'Día', 'Asesor', 'Tipo', 'Detalle', 'Estado', 'Monto (MXN)'];
  const rows = [
    ...titleRows('DETALLE DE MOVIMIENTOS', `${list.length} registro${list.length === 1 ? '' : 's'} · ${periodLabel(options.from, options.to)} · ${options.scope}`, labels.length),
    headerRow(labels),
  ];
  const headerIndex = 2;

  list.forEach((r) => {
    const at = T.asDate(r.at);
    rows.push({
      height: 20,
      cells: [
        { v: T.wallClock(at), s: 'date' },
        { v: T.timeLabel(at), s: 'center' },
        { v: T.weekdayLabel(at), s: 'center' },
        { v: r.asesor || '—', s: 'text' },
        { v: r.type, s: 'text' },
        { v: r.detail || '—', s: 'wrap' },
        { v: humanize(r.status), s: 'center' },
        r.amount ? { v: money(r.amount), s: 'money' } : { v: '—', s: 'center' },
      ],
    });
  });
  if (!list.length) rows.push({ height: 22, cells: [{ v: 'Sin movimientos en el periodo', s: 'muted' }] });

  return {
    name: 'DETALLE',
    freezeRows: headerIndex + 1,
    columns: [13, 8, 12, 24, 18, 42, 16, 16],
    rows,
    merges: [[0, 0, 0, labels.length - 1], [1, 0, 1, labels.length - 1]],
    tables: list.length ? [{
      name: 'TablaDetalle',
      fromRow: headerIndex,
      toRow: headerIndex + list.length,
      fromCol: 0,
      toCol: labels.length - 1,
    }] : [],
  };
}

function businessesSheet(data, options) {
  const list = Array.isArray(data.businesses) ? data.businesses : [];
  const labels = [
    'Negocio', 'Etapa', 'Operación', 'Valor de operación', 'Ticket', 'Asesores',
    'Cliente', 'Propiedad', 'Fecha de alta',
  ];
  const rows = [
    ...titleRows('NEGOCIOS ACTIVOS (CARTERA VIGENTE)', `${list.length} negocio${list.length === 1 ? '' : 's'} activo${list.length === 1 ? '' : 's'} · sin recorte por fechas · ${options.scope}`, labels.length),
    headerRow(labels),
  ];

  list.forEach((business) => {
    rows.push({
      height: 30,
      cells: [
        { v: business.name || '—', s: 'text' },
        { v: humanize(business.currentStage), s: 'text' },
        { v: humanize(business.operationType || (business.property && business.property.operationType)), s: 'text' },
        { v: money(business.valueOperation), s: 'money' },
        { v: money(business.ticketValue), s: 'money' },
        { v: businessAdvisors(business), s: 'wrap' },
        { v: businessClient(business), s: 'wrap' },
        { v: businessProperty(business), s: 'wrap' },
        { v: T.wallClock(business.createdAt), s: 'date' },
      ],
    });
  });

  const sumValue = list.reduce((acc, business) => acc + money(business.valueOperation), 0);
  const sumTicket = list.reduce((acc, business) => acc + money(business.ticketValue), 0);
  rows.push({
    height: 22,
    cells: [
      { v: 'TOTAL', s: 'totalText' },
      { v: '—', s: 'totalText' },
      { v: '—', s: 'totalText' },
      { v: sumValue, s: 'totalMoney' },
      { v: sumTicket, s: 'totalMoney' },
      { v: '', s: 'totalText' },
      { v: '', s: 'totalText' },
      { v: '', s: 'totalText' },
      { v: '', s: 'totalText' },
    ],
  });

  const headerIndex = 2;
  return {
    name: 'NEGOCIOS ACTIVOS',
    freezeRows: headerIndex + 1,
    columns: [30, 18, 15, 18, 15, 30, 28, 38, 14],
    rows,
    tables: list.length ? [{
      name: 'TablaNegocios',
      fromRow: headerIndex,
      toRow: headerIndex + list.length,
      fromCol: 0,
      toCol: labels.length - 1,
    }] : [],
    merges: [
      [0, 0, 0, labels.length - 1],
      [1, 0, 1, labels.length - 1],
    ],
  };
}

function ticketsSheet(name, title, subtitle, list) {
  const labels = [
    'Negocio', 'Asesor', 'Generado', 'Cobrado', 'Saldo', 'Estado',
    'Fecha de generación', 'Fecha de cobro',
  ];
  const items = Array.isArray(list) ? list : [];
  const rows = [
    ...titleRows(title, subtitle, labels.length),
    headerRow(labels),
  ];

  items.forEach((ticket) => {
    rows.push({
      height: 22,
      cells: [
        { v: (ticket.business && ticket.business.name) || '—', s: 'text' },
        { v: personName(ticket.user) || '—', s: 'text' },
        { v: money(ticket.generatedAmount), s: 'money' },
        { v: money(ticket.collectedAmount), s: 'money' },
        { v: ticketBalance(ticket), s: 'money' },
        { v: humanize(ticket.status), s: 'center' },
        { v: T.wallClock(ticket.generatedAt || ticket.createdAt), s: 'date' },
        { v: T.wallClock(ticket.collectedAt), s: 'date' },
      ],
    });
  });

  const totals = items.reduce((acc, ticket) => {
    acc.generated += money(ticket.generatedAmount);
    acc.collected += money(ticket.collectedAmount);
    acc.pending += ticketBalance(ticket);
    return acc;
  }, { generated: 0, collected: 0, pending: 0 });

  rows.push({
    height: 22,
    cells: [
      { v: 'TOTAL', s: 'totalText' },
      { v: '—', s: 'totalText' },
      { v: totals.generated, s: 'totalMoney' },
      { v: totals.collected, s: 'totalMoney' },
      { v: totals.pending, s: 'totalMoney' },
      { v: '', s: 'totalText' },
      { v: '', s: 'totalText' },
      { v: '', s: 'totalText' },
    ],
  });

  const headerIndex = 2;
  return {
    name,
    freezeRows: headerIndex + 1,
    columns: [32, 22, 15, 15, 15, 12, 16, 16],
    rows,
    tables: items.length ? [{
      name: `Tabla${String(name).replace(/[^A-Za-z0-9]/g, '')}`,
      fromRow: headerIndex,
      toRow: headerIndex + items.length,
      fromCol: 0,
      toCol: labels.length - 1,
    }] : [],
    merges: [
      [0, 0, 0, labels.length - 1],
      [1, 0, 1, labels.length - 1],
    ],
  };
}

function expensesSheet(data, options) {
  const list = Array.isArray(data.expenses) ? data.expenses : [];
  const labels = ['Fecha', 'Asesor', 'Concepto', 'Categoría', 'Negocio', 'Monto', 'Observaciones'];
  const rows = [
    ...titleRows('GASTOS E INVERSIÓN DEL PERIODO', `${periodLabel(options.from, options.to)} · ${options.scope}`, labels.length),
    headerRow(labels),
  ];

  list.forEach((expense) => {
    rows.push({
      height: 26,
      cells: [
        { v: T.wallClock(expense.date), s: 'date' },
        { v: personName(expense.user) || '—', s: 'text' },
        { v: expense.concept || '—', s: 'wrap' },
        { v: humanize(expense.category), s: 'text' },
        { v: (expense.business && expense.business.name) || '—', s: 'text' },
        { v: money(expense.amount), s: 'money' },
        { v: expense.observations || '', s: 'wrap' },
      ],
    });
  });

  const total = list.reduce((acc, expense) => acc + money(expense.amount), 0);
  rows.push({
    height: 22,
    cells: [
      { v: 'TOTAL', s: 'totalText' },
      { v: '—', s: 'totalText' },
      { v: '—', s: 'totalText' },
      { v: '—', s: 'totalText' },
      { v: '—', s: 'totalText' },
      { v: total, s: 'totalMoney' },
      { v: '', s: 'totalText' },
    ],
  });

  const headerIndex = 2;
  return {
    name: 'GASTOS',
    freezeRows: headerIndex + 1,
    columns: [14, 22, 32, 14, 30, 15, 42],
    rows,
    tables: list.length ? [{
      name: 'TablaGastos',
      fromRow: headerIndex,
      toRow: headerIndex + list.length,
      fromCol: 0,
      toCol: labels.length - 1,
    }] : [],
    merges: [
      [0, 0, 0, labels.length - 1],
      [1, 0, 1, labels.length - 1],
    ],
  };
}

// filters: { userId, from, to, propertyType, operationType, businessStage }
function buildManagementWorkbook(data, filters) {
  const report = data || {};
  const query = filters || {};
  const byUser = Array.isArray(report.byUser) ? report.byUser : [];
  const scope = query.userId && query.userId !== 'all'
    ? `Reporte personal: ${byUser[0] ? byUser[0].userName : 'usuario seleccionado'}`
    : 'Todo el equipo';

  const filterBits = [];
  if (query.propertyType) filterBits.push(`Tipo de propiedad: ${humanize(query.propertyType)}`);
  if (query.operationType) filterBits.push(`Operación: ${humanize(query.operationType)}`);
  if (query.businessStage) filterBits.push(`Etapa: ${humanize(query.businessStage)}`);
  const filtersText = filterBits.length ? filterBits.join(' · ') : 'Sin filtros adicionales';

  const options = {
    from: query.from || report.from || null,
    to: query.to || report.to || null,
    scope,
    advisorCount: byUser.length,
    filtersText,
  };

  const timeline = report.timeline || buildTimeline(report.records || [], options.from, options.to);
  const pending = Array.isArray(report.pendingTickets) ? report.pendingTickets : [];
  const collected = Array.isArray(report.tickets) ? report.tickets : [];

  return buildWorkbook([
    summaryRows(report.totals || {}, report.portfolio || {}, report, options),
    periodSheet({
      name: 'MESES',
      title: 'MOVIMIENTOS POR MES',
      unit: 'mes',
      buckets: timeline.months,
      labelOf: T.monthLabel,
      options,
    }),
    periodSheet({
      name: 'SEMANAS',
      title: 'MOVIMIENTOS POR SEMANA (lunes a domingo)',
      unit: 'semana',
      buckets: timeline.weeks,
      labelOf: T.weekLabel,
      options,
    }),
    rankingSheet(report, options),
    comparisonSheet(report, options),
    detailSheet(report, options),
    businessesSheet(report, options),
    ticketsSheet(
      'TICKETS POR COBRAR',
      'TICKETS POR COBRAR (CARTERA VIGENTE)',
      `${pending.length} ticket${pending.length === 1 ? '' : 's'} pendiente${pending.length === 1 ? '' : 's'} · saldo vigente sin recorte por fechas`,
      pending
    ),
    ticketsSheet(
      'TICKETS DEL PERIODO',
      'TICKETS GENERADOS O COBRADOS EN EL PERIODO',
      `${periodLabel(options.from, options.to)} · ${collected.length} movimiento${collected.length === 1 ? '' : 's'}`,
      collected
    ),
    expensesSheet(report, options),
  ]);
}

module.exports = {
  buildManagementWorkbook,
  _private: {
    periodLabel,
    humanize,
    ticketBalance,
  },
};
