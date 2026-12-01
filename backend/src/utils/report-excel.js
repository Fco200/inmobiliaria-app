'use strict';

// Construye el libro Excel enriquecido del reporte de gerencia a partir de los
// mismos datos que entrega GET /reports/management. Incluye datos generales,
// tablas con totales y gráficas nativas de Excel:
//   · RESUMEN (datos generales, cartera, indicadores y 4 gráficas)
//   · COMPARATIVA ASESORES (tabla + gráfica de cobranza)
//   · NEGOCIOS ACTIVOS, TICKETS POR COBRAR, TICKETS DEL PERIODO y GASTOS.
//
// Regla del reporte: la cartera vigente (negocios activos y tickets por cobrar)
// NO se recorta por fechas; el rango aplica a la actividad del periodo.

const { buildWorkbook } = require('./xlsx');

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

function asDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function two(value) {
  return String(value).padStart(2, '0');
}

function dateLabel(value) {
  const date = asDate(value);
  if (!date) return '';
  return `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function dateTimeLabel(value) {
  const date = asDate(value);
  if (!date) return '';
  return `${dateLabel(date)} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

function periodLabel(from, to) {
  if (!from && !to) return 'Histórico completo (sin límite de fechas)';
  if (from && to) return `${dateLabel(from)} al ${dateLabel(to)}`;
  if (from) return `Desde ${dateLabel(from)}`;
  return `Hasta ${dateLabel(to)}`;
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

function summaryRows(totals, portfolio, data, options) {
  const rows = [];
  const pushes = (row) => rows.push(row);

  pushes({ height: 34, cells: [{ v: 'INMOBLES · REPORTE GENERAL DE OPERACIÓN', s: 'coverTitle' }] });
  pushes({ height: 20, cells: [{ v: `Generado el ${dateTimeLabel(new Date())}`, s: 'subtitle' }] });
  pushes({
    height: 20,
    cells: [{ v: `${periodLabel(options.from, options.to)} · ${options.scope}`, s: 'subtitle' }],
  });
  pushes({ height: 8, cells: [] });

  pushes(sectionRow('DATOS GENERALES', 6));
  const general = [
    ['Periodo analizado', periodLabel(options.from, options.to)],
    ['Alcance', options.scope],
    ['Asesores incluidos', `${integer(options.advisorCount)} asesor${integer(options.advisorCount) === 1 ? '' : 'es'}`],
    ['Filtros aplicados', options.filtersText],
    ['Moneda', 'Peso mexicano (MXN)'],
  ];
  general.forEach(([label, value]) => {
    pushes({ height: 22, cells: [{ v: label, s: 'kpiLabel' }, { v: value, s: 'kpiValueText' }] });
  });

  pushes({ height: 8, cells: [] });
  pushes(sectionRow('CARTERA VIGENTE (sin recorte por fechas)', 6));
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
  pushes(sectionRow('INDICADORES DEL EQUIPO', 6));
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
  pushes(sectionRow('GRÁFICAS DEL PERIODO', 6));
  // Espacio para las gráficas ancladas abajo (no es necesario llenar celdas).
  while (rows.length < 76) pushes({ height: 15, cells: [] });

  const charts = [];
  const funnel = [
    totals.prospects,
    totals.contacts,
    totals.appointments,
    totals.negotiations,
    totals.promises,
    totals.closures,
  ].map(integer);
  if (funnel.some((value) => value > 0)) {
    charts.push({
      type: 'bar',
      title: 'Embudo comercial del periodo',
      anchor: { fromCol: 0, fromRow: 38, toCol: 7, toRow: 57 },
      categories: ['Prospectos', 'Contactos', 'Citas', 'Negociaciones', 'Promesas', 'Cierres'],
      series: [{ name: 'Cantidad', values: funnel, color: COLORS.blue }],
      numberFormat: '#,##0',
      showValues: true,
    });
  }

  const businessStates = [
    integer(totals.activeBusinesses),
    integer(totals.concludedBusinesses),
    integer(totals.cancelledBusinesses),
  ];
  if (businessStates.some((value) => value > 0)) {
    charts.push({
      type: 'pie',
      title: 'Estado de los negocios',
      anchor: { fromCol: 8, fromRow: 38, toCol: 15, toRow: 57 },
      categories: ['Activos', 'Concluidos', 'Cancelados'],
      series: [{ name: 'Negocios', values: businessStates }],
      colors: [COLORS.gold, COLORS.green, COLORS.red],
      numberFormat: '#,##0',
    });
  }

  const ticketMoney = [money(totals.ticketsCollected), money(totals.ticketsPendingAmount)];
  if (ticketMoney.some((value) => value > 0)) {
    charts.push({
      type: 'pie',
      title: 'Tickets: cobrado vs por cobrar',
      anchor: { fromCol: 0, fromRow: 58, toCol: 7, toRow: 76 },
      categories: ['Cobrado', 'Por cobrar'],
      series: [{ name: 'Monto', values: ticketMoney }],
      colors: [COLORS.green, COLORS.red],
      numberFormat: '$#,##0.00',
    });
  }

  const valueSplit = [money(totals.closureValue), money(totals.investment)];
  if (valueSplit.some((value) => value > 0)) {
    charts.push({
      type: 'bar',
      title: 'Cierres vs gastos del periodo (MXN)',
      anchor: { fromCol: 8, fromRow: 58, toCol: 15, toRow: 76 },
      categories: ['Valor de cierres', 'Gastos / inversión'],
      series: [{ name: 'Monto', values: valueSplit, color: COLORS.purple }],
      numberFormat: '$#,##0.00',
      showValues: true,
    });
  }

  return {
    name: 'RESUMEN',
    tabSelected: true,
    freezeRows: 0,
    columns: [30, 24, 18, 16, 16, 16, 3, 10, 10, 10, 10, 10, 10, 10, 10, 10],
    rows,
    merges: [
      [0, 0, 0, 5],
      [1, 0, 1, 5],
      [2, 0, 2, 5],
      [4, 0, 4, 5],
      [11, 0, 11, 5],
      [18, 0, 18, 5],
      [34, 0, 34, 5],
    ],
    charts,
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
    {
      height: 34,
      cells: [{ v: 'COMPARATIVA POR ASESOR', s: 'coverTitle' }, ...Array(labels.length - 1).fill(null)],
    },
    {
      height: 20,
      cells: [{ v: `${periodLabel(options.from, options.to)} · ${options.scope}`, s: 'subtitle' }, ...Array(labels.length - 1).fill(null)],
    },
    headerRow(labels),
    ...advisorRows(byUser),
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
  const lastDataIndex = headerIndex + byUser.length; // incluye la fila de totales
  const tableLastRow = headerIndex + byUser.length;
  const chartTop = lastDataIndex + 4;
  const chartBottom = chartTop + 20;

  while (rows.length < chartBottom) rows.push({ height: 15, cells: [] });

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
  if (money(portfolio.pendingTicketsAmount) > 0) {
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
    autoFilter: {
      fromRow: headerIndex,
      toRow: headerIndex + byUser.length,
      fromCol: 0,
      toCol: labels.length - 1,
    },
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

function businessesSheet(data, options) {
  const list = Array.isArray(data.businesses) ? data.businesses : [];
  const labels = [
    'Negocio', 'Etapa', 'Operación', 'Valor de operación', 'Ticket', 'Asesores',
    'Cliente', 'Propiedad', 'Fecha de alta',
  ];
  const rows = [
    {
      height: 34,
      cells: [{ v: 'NEGOCIOS ACTIVOS (CARTERA VIGENTE)', s: 'coverTitle' }, ...Array(labels.length - 1).fill(null)],
    },
    {
      height: 20,
      cells: [{ v: `${list.length} negocio${list.length === 1 ? '' : 's'} activo${list.length === 1 ? '' : 's'} · sin recorte por fechas · ${options.scope}`, s: 'subtitle' }, ...Array(labels.length - 1).fill(null)],
    },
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
        { v: asDate(business.createdAt), s: 'date' },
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
    autoFilter: {
      fromRow: headerIndex,
      toRow: headerIndex + Math.max(0, list.length - 1),
      fromCol: 0,
      toCol: labels.length - 1,
    },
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
  const rows = [
    {
      height: 34,
      cells: [{ v: title, s: 'coverTitle' }, ...Array(labels.length - 1).fill(null)],
    },
    {
      height: 20,
      cells: [{ v: subtitle, s: 'subtitle' }, ...Array(labels.length - 1).fill(null)],
    },
    headerRow(labels),
  ];

  (Array.isArray(list) ? list : []).forEach((ticket) => {
    rows.push({
      height: 22,
      cells: [
        { v: (ticket.business && ticket.business.name) || '—', s: 'text' },
        { v: personName(ticket.user) || '—', s: 'text' },
        { v: money(ticket.generatedAmount), s: 'money' },
        { v: money(ticket.collectedAmount), s: 'money' },
        { v: ticketBalance(ticket), s: 'money' },
        { v: humanize(ticket.status), s: 'center' },
        { v: asDate(ticket.generatedAt || ticket.createdAt), s: 'date' },
        { v: asDate(ticket.collectedAt), s: 'date' },
      ],
    });
  });

  const totals = (Array.isArray(list) ? list : []).reduce((acc, ticket) => {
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
  const listLength = Array.isArray(list) ? list.length : 0;
  return {
    name,
    freezeRows: headerIndex + 1,
    columns: [32, 22, 15, 15, 15, 12, 16, 16],
    rows,
    autoFilter: {
      fromRow: headerIndex,
      toRow: headerIndex + Math.max(0, listLength - 1),
      fromCol: 0,
      toCol: labels.length - 1,
    },
    tables: listLength ? [{
      name: `Tabla${String(name).replace(/[^A-Za-z0-9]/g, '')}`,
      fromRow: headerIndex,
      toRow: headerIndex + listLength,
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
    {
      height: 34,
      cells: [{ v: 'GASTOS E INVERSIÓN DEL PERIODO', s: 'coverTitle' }, ...Array(labels.length - 1).fill(null)],
    },
    {
      height: 20,
      cells: [{ v: `${periodLabel(options.from, options.to)} · ${options.scope}`, s: 'subtitle' }, ...Array(labels.length - 1).fill(null)],
    },
    headerRow(labels),
  ];

  list.forEach((expense) => {
    rows.push({
      height: 26,
      cells: [
        { v: asDate(expense.date), s: 'date' },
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
    autoFilter: {
      fromRow: headerIndex,
      toRow: headerIndex + Math.max(0, list.length - 1),
      fromCol: 0,
      toCol: labels.length - 1,
    },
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

  return buildWorkbook([
    summaryRows(report.totals || {}, report.portfolio || {}, report, options),
    comparisonSheet(report, options),
    businessesSheet(report, options),
    ticketsSheet(
      'TICKETS POR COBRAR',
      'TICKETS POR COBRAR (CARTERA VIGENTE)',
      `${(report.pendingTickets || []).length} ticket${(report.pendingTickets || []).length === 1 ? '' : 's'} pendiente${(report.pendingTickets || []).length === 1 ? '' : 's'} · saldo vigente sin recorte por fechas`,
      report.pendingTickets
    ),
    ticketsSheet(
      'TICKETS DEL PERIODO',
      'TICKETS GENERADOS O COBRADOS EN EL PERIODO',
      `${periodLabel(options.from, options.to)} · ${(report.tickets || []).length} movimiento${(report.tickets || []).length === 1 ? '' : 's'}`,
      report.tickets
    ),
    expensesSheet(report, options),
  ]);
}

module.exports = {
  buildManagementWorkbook,
  _private: {
    dateLabel,
    periodLabel,
    humanize,
    ticketBalance,
  },
};
