'use strict';

const asyncHandler = require('../middlewares/asyncHandler');
const { toCsv, sendCsv } = require('../utils/csv');
const { buildManagementWorkbook } = require('../utils/report-excel');
const {
  Client, Appointment, Business, Expense, Ticket, User, Task, Goal,
} = require('../models');
const { isBoss, isCustomRole, hasPermission } = require('../utils/scope');
const { buildTimeline, buildRanking, buildModuleRankings, RECORD_TYPES } = require('../utils/report-analytics');

const RECORD_LIMIT = 5000;
const BUSINESS_OWNER_FIELDS = 'name currentStage valueOperation createdAt finishedAt status mainAdvisor partnerAdvisor asesor_captador_id asesor_cliente_id captadorExternalName partnerAdvisorName';

function idOf(value) {
  if (!value) return '';
  return String(value._id || value);
}

function nameOf(value) {
  if (!value || typeof value !== 'object') return '';
  return String(value.name || value.nombre || '').trim();
}

function label(value) {
  return String(value || '').replace(/_/g, ' ').trim();
}

// Mismos códigos canónicos que usa el módulo de Negocios (PROMESA, FIRMA…).
const NEGOTIATION_STAGES = ['negociacion', 'INTEGRACION', 'AVALUO', 'REVISION_AVALUO', 'NOTARIA', 'DICTAMEN_PRESUPUESTO'];
const PROMESA_STAGES = ['promesa', 'PROMESA', 'FIRMA', 'PAGO', 'ENTREGA'];

function canViewManagement(req) {
  return isBoss(req) || (isCustomRole(req) && hasPermission(req, 'reports_gerencia'));
}

function buildPeriodFilter(from, to, field = 'date') {
  const f = {};
  if (from || to) {
    f[field] = {};
    if (from) f[field].$gte = new Date(from);
    if (to) f[field].$lte = new Date(to);
  }
  return f;
}

// Expresión de fecha para tickets: usa la fecha del evento (generado/cobrado)
// y cae a createdAt en registros antiguos que no la tengan guardada.
function ticketDateExpr(field, from, to) {
  if (!from && !to) return {};
  const effective = { $ifNull: [`$${field}`, '$createdAt'] };
  const conditions = [];
  if (from) conditions.push({ $gte: [effective, new Date(from)] });
  if (to) conditions.push({ $lte: [effective, new Date(to)] });
  return { $expr: { $and: conditions } };
}

// Ventana del ticket: interesa si se generó o se cobró dentro del periodo.
function ticketPeriodExpr(from, to) {
  if (!from && !to) return {};
  const generated = { $ifNull: ['$generatedAt', '$createdAt'] };
  const collected = { $ifNull: ['$collectedAt', '$createdAt'] };
  const window = (value) => {
    const conditions = [];
    if (from) conditions.push({ $gte: [value, new Date(from)] });
    if (to) conditions.push({ $lte: [value, new Date(to)] });
    return { $and: conditions };
  };
  return { $expr: { $or: [window(generated), window(collected)] } };
}

const CLOSURE_OPERATIONS = ['venta', 'renta', 'compra_localizada'];

// Saldo pendiente de cada ticket (nunca negativo). Se usa para la cartera
// vigente de "por cobrar", que NO debe depender del rango Desde/Hasta.
const TICKET_PENDING_EXPR = { $max: [{ $subtract: ['$generatedAmount', '$collectedAmount'] }, 0] };

// El reporte general admite "me" para que administración y gerencia puedan
// separar su REPORTE PERSONAL sin duplicar el endpoint ni la lógica.
function resolveSelectedUserId(value, req) {
  const raw = String(value || '').trim();
  if (!raw || raw === 'all') return null;
  if (raw === 'me' || raw === 'self') return String(req.user._id);
  return raw;
}

// Un negocio pertenece al asesor si lo captó, lo atiende o es socio. Se usan
// los alias históricos para no perder negocios antiguos.
function businessOwnerMatch(userIds) {
  return {
    $or: [
      { mainAdvisor: { $in: userIds } },
      { partnerAdvisor: { $in: userIds } },
      { asesor_captador_id: { $in: userIds } },
      { asesor_cliente_id: { $in: userIds } },
    ],
  };
}

async function advisorIndicators(userId, { from, to, propertyType, operationType, businessStage }) {
  const period = buildPeriodFilter(from, to);
  // Los clientes se registran con fechaRegistro (no existe un campo "date").
  const clientPeriod = buildPeriodFilter(from, to, 'fechaRegistro');
  const businessPeriod = buildPeriodFilter(from, to, 'createdAt');
  const finishedPeriod = buildPeriodFilter(from, to, 'finishedAt');
  // Mismo criterio de propiedad que la cartera: un negocio cuenta para el
  // asesor si lo captó, lo atiende o participa como socio.
  const ownsBusiness = businessOwnerMatch([userId]);

  const [prospects, contacts, appointments, tasks, activeBusinesses, concludedBusinesses, cancelledBusinesses, expenses, goals] =
    await Promise.all([
      Client.countDocuments({ ...clientPeriod, asesorAsignado: userId, status: 'activo' }),
      Client.countDocuments({ ...clientPeriod, asesorAsignado: userId, funnelStage: { $in: ['contacto', 'perfilado', 'cita', 'negociacion', 'promesa', 'cierre'] } }),
      Appointment.countDocuments({ ...period, user: userId }),
      Task.countDocuments({ assignedTo: userId }),
      Business.countDocuments({ ...businessPeriod, ...ownsBusiness, status: 'activo' }),
      Business.countDocuments({ ...finishedPeriod, ...ownsBusiness, status: 'concluido' }),
      Business.countDocuments({ ...businessPeriod, ...ownsBusiness, status: 'cancelado' }),
      Expense.aggregate([
        { $match: { user: userId, ...period } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      Goal.countDocuments({ user: userId, status: 'activa' }),
    ]);

  const businessMatch = { ...ownsBusiness, ...businessPeriod };
  if (businessStage) businessMatch.currentStage = businessStage;

  // La operación (venta/renta/compra localizada) vive en la propiedad, no en el
  // negocio. Se resuelve con $lookup para que los filtros de tipo/operación y
  // el "Valor de cierres" cuenten sólo operaciones inmobiliarias.
  const propertyStages = [];
  if (businessStage) propertyStages.push({ $match: { currentStage: businessStage } });
  if (propertyType) propertyStages.push({ $match: { 'propertyDoc.type': propertyType } });
  if (operationType) propertyStages.push({ $match: { 'propertyDoc.operationType': operationType } });

  const [negotiations, promises, concludedAgg, cancelledAgg] = await Promise.all([
    Business.countDocuments({ ...businessMatch, currentStage: { $in: [...NEGOTIATION_STAGES, ...PROMESA_STAGES] } }),
    Business.countDocuments({ ...businessMatch, currentStage: { $in: PROMESA_STAGES } }),
    Business.aggregate([
      { $match: { ...ownsBusiness, ...finishedPeriod, status: 'concluido' } },
      {
        $lookup: {
          from: 'properties',
          localField: 'property',
          foreignField: '_id',
          as: 'propertyDoc',
        },
      },
      { $unwind: { path: '$propertyDoc', preserveNullAndEmptyArrays: true } },
      ...propertyStages,
      {
        $match: {
          $or: [
            { 'propertyDoc.operationType': { $in: CLOSURE_OPERATIONS } },
            // Negocios sin propiedad vinculada: se conservan para no perder
            // captaciones externas, pero las operaciones distintas a venta,
            // renta o compra localizada no inflan el valor de cierres.
            { propertyDoc: null },
          ],
        },
      },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          value: { $sum: '$valueOperation' },
          commission: { $sum: '$closing.commission' },
        },
      },
    ]),
    Business.countDocuments({ ...businessMatch, status: 'cancelado' }),
  ]);

  // Los tickets se filtran por fecha de generación/cobro. Antes se sumaban
  // siempre todos y el reporte de gerencia ignoraba el rango "Desde/Hasta".
  const generatedMatch = { user: userId, status: { $ne: 'cancelado' }, ...ticketDateExpr('generatedAt', from, to) };
  const collectedMatch = { user: userId, collectedAmount: { $gt: 0 }, ...ticketDateExpr('collectedAt', from, to) };

  // Saldo ACTUAL por cobrar: se consulta sin rango de fechas para que un ticket
  // pendiente generado en un mes anterior no desaparezca del reporte. El rango
  // Desde/Hasta sigue aplicando a los importes generados/cobrados del periodo.
  const [ticketGeneratedAgg, ticketCollectedAgg, ticketBalanceAgg] = await Promise.all([
    Ticket.aggregate([
      { $match: generatedMatch },
      {
        $group: {
          _id: null,
          generated: { $sum: '$generatedAmount' },
          pendingAmount: { $sum: { $subtract: ['$generatedAmount', '$collectedAmount'] } },
          count: { $sum: 1 },
          pendingCount: { $sum: { $cond: [{ $ne: ['$status', 'cobrado'] }, 1, 0] } },
        },
      },
    ]),
    Ticket.aggregate([
      { $match: collectedMatch },
      {
        $group: {
          _id: null,
          collected: { $sum: '$collectedAmount' },
          count: { $sum: 1 },
        },
      },
    ]),
    Ticket.aggregate([
      { $match: { user: userId, status: { $ne: 'cancelado' } } },
      {
        $group: {
          _id: null,
          pendingAmount: {
            $sum: { $max: [{ $subtract: ['$generatedAmount', '$collectedAmount'] }, 0] },
          },
          pendingCount: {
            $sum: {
              $cond: [
                { $and: [{ $ne: ['$status', 'cobrado'] }, { $ne: ['$status', 'cancelado'] }] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
  ]);

  const generated = ticketGeneratedAgg[0] || {};
  const collected = ticketCollectedAgg[0] || {};
  const balance = ticketBalanceAgg[0] || {};
  const ticketsPendingAmount = Math.max(0, Number(balance.pendingAmount) || 0);
  const total = activeBusinesses + concludedBusinesses + cancelledBusinesses;
  const conversion = total ? Math.round((concludedBusinesses / total) * 100) : 0;

  return {
    userId,
    prospects,
    contacts,
    appointments,
    tasks,
    negotiations,
    promises,
    closures: concludedAgg[0] ? concludedAgg[0].count : 0,
    closureValue: concludedAgg[0] ? concludedAgg[0].value : 0,
    commission: concludedAgg[0] ? concludedAgg[0].commission : 0,
    cancellations: cancelledAgg,
    activeBusinesses,
    concludedBusinesses,
    cancelledBusinesses,
    investment: expenses[0] ? expenses[0].total : 0,
    ticketsGenerated: generated.generated || 0,
    ticketsCollected: collected.collected || 0,
    // Saldo vigente (no diferencia entre importes de fechas distintas).
    ticketsNegotiating: ticketsPendingAmount,
    ticketsPendingAmount,
    ticketsCount: generated.count || 0,
    ticketsPending: balance.pendingCount || 0,
    ticketsCollectedCount: collected.count || 0,
    goals,
    conversion,
  };
}

// Movimientos del periodo en una sola lista (citas, clientes, negocios, cierres,
// tickets y gastos), cada uno con su fecha y hora exactas para ordenar y filtrar.
async function collectRecords(targetIds, advisorNames, { from, to }) {
  const users = { $in: targetIds };
  const businessQuery = (filter) => Business.find(filter)
    .select(BUSINESS_OWNER_FIELDS)
    .populate('mainAdvisor', 'name')
    .populate('partnerAdvisor', 'name')
    .populate('asesor_captador_id', 'name')
    .populate('asesor_cliente_id', 'name')
    .sort({ createdAt: -1 })
    .limit(RECORD_LIMIT)
    .lean();

  const [appointments, clients, opened, closed, generated, collected, expenses] = await Promise.all([
    Appointment.find({ user: users, ...buildPeriodFilter(from, to, 'date') })
      .select('user date type typeOther concepto place status client')
      .populate('client', 'nombre')
      .sort({ date: -1 })
      .limit(RECORD_LIMIT)
      .lean(),
    Client.find({ asesorAsignado: users, ...buildPeriodFilter(from, to, 'fechaRegistro') })
      .select('nombre asesorAsignado fechaRegistro funnelStage')
      .sort({ fechaRegistro: -1 })
      .limit(RECORD_LIMIT)
      .lean(),
    businessQuery({ ...businessOwnerMatch(targetIds), ...buildPeriodFilter(from, to, 'createdAt') }),
    businessQuery({ ...businessOwnerMatch(targetIds), status: 'concluido', ...buildPeriodFilter(from, to, 'finishedAt') }),
    Ticket.find({ user: users, status: { $ne: 'cancelado' }, ...ticketDateExpr('generatedAt', from, to) })
      .select('user business generatedAmount generatedAt createdAt status')
      .populate('business', 'name')
      .populate('user', 'name')
      .limit(RECORD_LIMIT)
      .lean(),
    Ticket.find({ user: users, collectedAmount: { $gt: 0 }, ...ticketDateExpr('collectedAt', from, to) })
      .select('user business collectedAmount collectedAt status')
      .populate('business', 'name')
      .populate('user', 'name')
      .limit(RECORD_LIMIT)
      .lean(),
    Expense.find({ user: users, ...buildPeriodFilter(from, to, 'date') })
      .select('user date concept category amount business')
      .populate('business', 'name')
      .populate('user', 'name')
      .sort({ date: -1 })
      .limit(RECORD_LIMIT)
      .lean(),
  ]);

  const targetSet = new Set(targetIds.map(String));
  const records = [];
  const push = (type, at, owner, detail, status, amount) => {
    if (!at) return;
    records.push({
      type,
      at,
      asesorId: owner.id,
      asesor: owner.name || '—',
      detail: detail || '—',
      status: label(status),
      amount: Number(amount) || 0,
    });
  };
  const ownerById = (id) => ({ id, name: advisorNames.get(id) || '' });

  appointments.forEach((a) => {
    const id = idOf(a.user);
    push(
      RECORD_TYPES.cita,
      a.date,
      ownerById(id),
      `${label(a.typeOther || a.type) || 'cita'} · ${nameOf(a.client) || a.place || a.concepto || '—'}`,
      a.status,
      0
    );
  });

  clients.forEach((c) => {
    const id = idOf(c.asesorAsignado);
    push(RECORD_TYPES.cliente, c.fechaRegistro, ownerById(id), c.nombre, c.funnelStage, 0);
  });

  const businessOwner = (business) => {
    const candidates = [business.mainAdvisor, business.partnerAdvisor, business.asesor_captador_id, business.asesor_cliente_id];
    const hit = candidates.find((c) => c && targetSet.has(idOf(c)));
    if (hit) return { id: idOf(hit), name: nameOf(hit) || advisorNames.get(idOf(hit)) || '' };
    return { id: '', name: business.captadorExternalName || '' };
  };

  opened.forEach((b) => push(RECORD_TYPES.negocio, b.createdAt, businessOwner(b), b.name, b.currentStage, b.valueOperation));
  closed.forEach((b) => push(RECORD_TYPES.cierre, b.finishedAt, businessOwner(b), b.name, 'concluido', b.valueOperation));

  generated.forEach((t) => {
    const owner = { id: idOf(t.user), name: nameOf(t.user) || advisorNames.get(idOf(t.user)) || '' };
    push(RECORD_TYPES.ticketGenerado, t.generatedAt || t.createdAt, owner, nameOf(t.business), t.status, t.generatedAmount);
  });

  collected.forEach((t) => {
    const owner = { id: idOf(t.user), name: nameOf(t.user) || advisorNames.get(idOf(t.user)) || '' };
    push(RECORD_TYPES.cobro, t.collectedAt, owner, nameOf(t.business), t.status, t.collectedAmount);
  });

  expenses.forEach((e) => {
    const owner = { id: idOf(e.user), name: nameOf(e.user) || advisorNames.get(idOf(e.user)) || '' };
    const detail = [e.concept, label(e.category)].filter(Boolean).join(' · ');
    push(RECORD_TYPES.gasto, e.date, owner, detail, '', e.amount);
  });

  return records.sort((a, b) => new Date(b.at) - new Date(a.at));
}

// Prepara los indicadores por asesor (solo gerencia/admin). Compartido entre el
// JSON (GET /management) y el CSV (GET /management/export).
async function buildManagementData(req) {
  const { from, to, userId, propertyType, operationType, businessStage } = req.query;

  const selectedUserId = resolveSelectedUserId(userId, req);

  // Incluye a todo el equipo activo y también a quienes ya no lo estén pero
  // siguen teniendo tickets pendientes: si no, su saldo queda invisible.
  // El asesor elegido (o "me") se incluye siempre, aunque esté inactivo, para
  // que el REPORTE PERSONAL de jefes nunca quede vacío por error.
  const ticketUserIds = await Ticket.distinct('user');
  const advisorFilter = {
    $or: [{ status: 'activo' }, { _id: { $in: ticketUserIds } }],
  };
  if (selectedUserId) advisorFilter.$or.push({ _id: selectedUserId });
  const advisors = await User.find(advisorFilter)
    .populate('role')
    .sort({ name: 1 });

  const selected = selectedUserId ? [selectedUserId] : null;
  // Antes se excluía a dirección, superadmin y roles personalizados, por lo que
  // sus tickets nunca aparecían en la relación. Ahora se incluye a todo el
  // equipo activo (o solo al asesor elegido en el filtro).
  const targets = advisors.filter((u) => !selected || selected.includes(String(u._id)));

  const rows = await Promise.all(
    targets.map((u) =>
      advisorIndicators(u._id, { from, to, propertyType, operationType, businessStage }).then((r) => ({
        ...r,
        userName: u.name,
        userId: u._id,
        advisor: {
          _id: u._id,
          name: u.name,
          username: u.username,
          email: u.email,
          photo: u.photo,
          position: u.position,
          phone: u.phone,
          role: u.role ? u.role.name : '',
          roleCode: u.role ? u.role.code : '',
          joinedAt: u.joinedAt,
          lastLoginAt: u.lastLoginAt,
        },
      }))
    )
  );

  const sum = (key) => rows.reduce((acc, r) => acc + (Number(r[key]) || 0), 0);
  const totals = {
    prospects: sum('prospects'),
    contacts: sum('contacts'),
    appointments: sum('appointments'),
    tasks: sum('tasks'),
    negotiations: sum('negotiations'),
    promises: sum('promises'),
    closures: sum('closures'),
    closureValue: sum('closureValue'),
    commission: sum('commission'),
    cancellations: sum('cancellations'),
    activeBusinesses: sum('activeBusinesses'),
    concludedBusinesses: sum('concludedBusinesses'),
    cancelledBusinesses: sum('cancelledBusinesses'),
    investment: sum('investment'),
    ticketsGenerated: sum('ticketsGenerated'),
    ticketsCollected: sum('ticketsCollected'),
    ticketsNegotiating: sum('ticketsNegotiating'),
    // Total del equipo: saldo vigente concentrado de todos los asesores.
    ticketsPendingAmount: sum('ticketsPendingAmount'),
    ticketsCount: sum('ticketsCount'),
    ticketsPending: sum('ticketsPending'),
    ticketsCollectedCount: sum('ticketsCollectedCount'),
    goals: sum('goals'),
  };
  const grand = totals.activeBusinesses + totals.concludedBusinesses + totals.cancelledBusinesses;
  totals.conversion = grand ? Math.round((totals.concludedBusinesses / grand) * 100) : 0;

  // Relación detallada para gerencia: tickets de cada asesor y gastos hechos
  // en el periodo. Antes el reporte sólo mostraba totales y el usuario no podía
  // revisar la relación de tickets ni de gastos.
  const targetIds = targets.map((u) => u._id);
  const ticketFilter = { user: { $in: targetIds }, ...ticketPeriodExpr(from, to) };
  const expenseFilter = { user: { $in: targetIds }, ...buildPeriodFilter(from, to) };

  // Cartera vigente: los negocios activos y el saldo por cobrar NO se recortan
  // con Desde/Hasta. El rango aplica a la actividad del periodo (cierres,
  // citas, gastos, tickets generados/cobrados), no a lo que sigue abierto hoy.
  const activeBusinessFilter = { status: 'activo', ...businessOwnerMatch(targetIds) };
  const pendingTicketFilter = {
    user: { $in: targetIds },
    status: { $nin: ['cobrado', 'cancelado'] },
  };

  const [tickets, expenseList, businessList, activeBusinessAgg, pendingTicketList, pendingTicketAgg] = await Promise.all([
    Ticket.find(ticketFilter)
      .populate('business', 'name valueOperation status currentStage')
      .populate('user', 'name photo')
      .sort({ generatedAt: -1, createdAt: -1 })
      .limit(1000)
      .lean(),
    Expense.find(expenseFilter)
      .populate('business', 'name')
      .populate('user', 'name')
      .sort({ date: -1 })
      .limit(1000)
      .lean(),
    Business.find(activeBusinessFilter)
      .select([
        'name', 'currentStage', 'status', 'operationType', 'valueOperation', 'ticketValue',
        'processType', 'createdAt', 'closing.closingDate', 'mainAdvisor', 'partnerAdvisor',
        'asesor_captador_id', 'asesor_cliente_id', 'captadorExternalName', 'partnerAdvisorName',
        'buyerClient', 'buyerExternalName', 'cliente_id', 'sellerClient', 'property',
      ].join(' '))
      .populate('mainAdvisor', 'name photo')
      .populate('partnerAdvisor', 'name photo')
      .populate('asesor_captador_id', 'name photo')
      .populate('asesor_cliente_id', 'name photo')
      .populate('buyerClient', 'nombre name')
      .populate('cliente_id', 'nombre name')
      .populate('sellerClient', 'nombre name')
      .populate('property', 'folio address zone city type operationType price status')
      .sort({ createdAt: -1 })
      .limit(1000)
      .lean(),
    Business.aggregate([
      { $match: activeBusinessFilter },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          value: { $sum: '$valueOperation' },
          ticketValue: { $sum: '$ticketValue' },
        },
      },
    ]),
    Ticket.find(pendingTicketFilter)
      .populate('business', 'name valueOperation status currentStage')
      .populate('user', 'name photo')
      .sort({ generatedAt: -1, createdAt: -1 })
      .limit(1000)
      .lean(),
    Ticket.aggregate([
      { $match: pendingTicketFilter },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          amount: { $sum: TICKET_PENDING_EXPR },
        },
      },
    ]),
  ]);

  const advisorNames = new Map(advisors.map((u) => [String(u._id), u.name]));
  const records = await collectRecords(targetIds, advisorNames, { from, to });
  const timeline = buildTimeline(records, from, to);
  const ranking = buildRanking(rows);
  const moduleRankings = buildModuleRankings(records);

  const activePortfolio = activeBusinessAgg[0] || {};
  const pendingPortfolio = pendingTicketAgg[0] || {};
  const portfolio = {
    activeBusinesses: Number(activePortfolio.count) || 0,
    activeBusinessesValue: Number(activePortfolio.value) || 0,
    activeBusinessesTicketValue: Number(activePortfolio.ticketValue) || 0,
    pendingTickets: Number(pendingPortfolio.count) || 0,
    pendingTicketsAmount: Math.max(0, Number(pendingPortfolio.amount) || 0),
  };
  // Alias en totales para que cualquier vista (incluido el CSV futuro) pueda
  // mostrar la cartera actual sin depender del rango de fechas.
  totals.activeBusinessesCurrent = portfolio.activeBusinesses;
  totals.activeBusinessesValue = portfolio.activeBusinessesValue;
  totals.pendingTicketsCurrent = portfolio.pendingTickets;

  return {
    from: from || null,
    to: to || null,
    filters: {
      userId: selectedUserId || 'all',
      from: from || null,
      to: to || null,
    },
    totals,
    portfolio,
    byUser: rows,
    businesses: businessList,
    pendingTickets: pendingTicketList,
    tickets,
    expenses: expenseList,
    records,
    timeline,
    ranking,
    moduleRankings,
  };
}

const management = asyncHandler(async (req, res) => {
  if (!canViewManagement(req)) {
    return res.status(403).json({ success: false, message: 'Solo gerencia, dirección o administración pueden ver este reporte' });
  }

  const data = await buildManagementData(req);
  res.json({ success: true, data });
});

const managementCsv = asyncHandler(async (req, res) => {
  if (!canViewManagement(req)) {
    return res.status(403).json({ success: false, message: 'Solo gerencia, dirección o administración pueden ver este reporte' });
  }

  const { byUser } = await buildManagementData(req);
  const rows = byUser.map((r) => ({
    asesor: r.userName || '',
    prospectos: r.prospects || 0,
    contactos: r.contacts || 0,
    citas: r.appointments || 0,
    tareas: r.tasks || 0,
    negociaciones: r.negotiations || 0,
    promesas: r.promises || 0,
    cierres: r.closures || 0,
    valorCierres: Number(r.closureValue) || 0,
    comision: Number(r.commission) || 0,
    cancelaciones: r.cancellations || 0,
    negociosActivos: r.activeBusinesses || 0,
    concluidos: r.concludedBusinesses || 0,
    cancelados: r.cancelledBusinesses || 0,
    inversion: Number(r.investment) || 0,
    ticketsGenerados: r.ticketsGenerated || 0,
    ticketsPorCobrar: Number(r.ticketsPendingAmount || r.ticketsNegotiating) || 0,
    ticketsCobrados: r.ticketsCollected || 0,
    ticketsCantidad: r.ticketsCount || 0,
    ticketsPendientes: r.ticketsPending || 0,
    metas: r.goals || 0,
    conversion: r.conversion || 0,
  }));

  sendCsv(res, 'reporte-gerencia.csv', toCsv(rows, [
    { key: 'asesor', label: 'Asesor' },
    { key: 'prospectos', label: 'Prospectos' },
    { key: 'contactos', label: 'Contactos' },
    { key: 'citas', label: 'Citas' },
    { key: 'tareas', label: 'Tareas' },
    { key: 'negociaciones', label: 'Negociaciones' },
    { key: 'promesas', label: 'Promesas' },
    { key: 'cierres', label: 'Cierres' },
    { key: 'valorCierres', label: 'Valor de cierres (venta/renta/compra localizada)' },
    { key: 'comision', label: 'Comisión (ticket)' },
    { key: 'cancelaciones', label: 'Cancelaciones' },
    { key: 'negociosActivos', label: 'Negocios activos' },
    { key: 'concluidos', label: 'Negocios concluidos' },
    { key: 'cancelados', label: 'Negocios cancelados' },
    { key: 'inversion', label: 'Gastos / inversión' },
    { key: 'ticketsGenerados', label: 'Tickets generados (monto)' },
    { key: 'ticketsPorCobrar', label: 'Tickets por cobrar (monto)' },
    { key: 'ticketsCobrados', label: 'Tickets cobrados (monto)' },
    { key: 'ticketsCantidad', label: 'Tickets (cantidad)' },
    { key: 'ticketsPendientes', label: 'Tickets pendientes (cantidad)' },
    { key: 'metas', label: 'Metas activas' },
    { key: 'conversion', label: 'Conversión (%)' },
  ]));
});

// Exportación Excel enriquecida: datos generales, tablas con totales y
// gráficas nativas. Se conserva el CSV (/management/export) para quien lo use.
const managementXlsx = asyncHandler(async (req, res) => {
  if (!canViewManagement(req)) {
    return res.status(403).json({ success: false, message: 'Solo gerencia, dirección o administración pueden ver este reporte' });
  }

  const data = await buildManagementData(req);
  const workbook = buildManagementWorkbook(data, req.query || {});
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="reporte-gerencia-${stamp}.xlsx"`);
  res.setHeader('Content-Length', String(workbook.length));
  res.send(workbook);
});

module.exports = { management, managementCsv, managementXlsx };
