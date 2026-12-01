'use strict';

const asyncHandler = require('../middlewares/asyncHandler');
const {
  Client, Property, Business, Appointment, Task, Ticket, Expense, Goal, ProspectingActivity, Notification, User,
} = require('../models');
const { updateGoalsAuto } = require('../services/goal-auto.service');
const { normalizeStage } = require('../constants/business-stages');
const { isBoss, isCustomRole, hasPermission } = require('../utils/scope');

function seesAllDashboard(req) {
  return isBoss(req) || (isCustomRole(req) && hasPermission(req, 'reports_gerencia'));
}

// Un solo vocabulario para el embudo, compartido por dashboard y reportes.
const FUNNEL_STAGES = ['prospecto', 'contacto', 'cita', 'negociacion', 'promesa', 'cierre'];
const FUNNEL_WEIGHT = { prospecto: 1, contacto: 2, cita: 3, negociacion: 4, promesa: 5, cierre: 6 };
const NEGOTIATION_STAGES = ['negociacion', 'INTEGRACION', 'AVALUO', 'REVISION_AVALUO', 'NOTARIA', 'DICTAMEN_PRESUPUESTO'];
const PROMESA_STAGES = ['promesa', 'PROMESA', 'FIRMA', 'PAGO', 'ENTREGA'];

function emptyFunnel() {
  return FUNNEL_STAGES.reduce((acc, stage) => ({ ...acc, [stage]: 0 }), {});
}

function clientFunnelStage(client) {
  const funnel = String(client.funnelStage || '').toLowerCase().trim();
  if (['cierre', 'postventa'].includes(funnel)) return 'cierre';
  if (funnel === 'promesa') return 'promesa';
  if (funnel === 'negociacion' || funnel === 'negociación') return 'negociacion';
  if (funnel === 'cita') return 'cita';
  if (['contacto', 'perfilado'].includes(funnel)) return 'contacto';
  if (funnel === 'prospecto') return 'prospecto';

  // Datos donde solo se guardó la etapa del módulo de clientes.
  const etapa = String(client.etapaActual || '').toUpperCase();
  if (['POSTVENTA'].includes(etapa)) return 'cierre';
  if (etapa === 'NEGOCIACION_CIERRE') return 'negociacion';
  if (etapa === 'CITA') return 'cita';
  if (['PERFILADO', 'SEGUIMIENTO'].includes(etapa)) return 'contacto';
  if (etapa === 'PROSPECTO') return 'prospecto';
  return null;
}

function businessFunnelStage(business) {
  const status = String(business.status || '').toLowerCase().trim();
  if (status === 'cancelado') return null;

  // Los alias antiguos del kanban se cuentan en su etapa visible del embudo,
  // antes de normalizarlos a códigos de negocio (negociacion -> PROMESA).
  const raw = String(business.currentStage || '').toLowerCase().trim();
  if (['negociacion', 'negociación'].includes(raw)) return 'negociacion';
  if (['postventa', 'concluido'].includes(raw)) return 'cierre';

  const stage = normalizeStage(business.currentStage);
  if (status === 'concluido' || stage === 'concluido') return 'cierre';
  if (PROMESA_STAGES.includes(stage)) return 'promesa';
  if (NEGOTIATION_STAGES.includes(stage)) return 'negociacion';
  return null;
}

/**
 * El embudo ya no depende solo de Client.funnelStage: toma la etapa más
 * avanzada de tres fuentes (clientes, negocios y citas) para cada cliente.
 * Así, mover un negocio a promesa/cierre o agendar una cita se refleja de
 * inmediato sin duplicar contactos.
 */
async function buildFunnel({ clientMatch = {}, businessMatch = {}, appointmentMatch = {} } = {}) {
  const [clients, businesses, appointments] = await Promise.all([
    Client.find(clientMatch).select('funnelStage etapaActual').lean(),
    Business.find(businessMatch).select('currentStage status cliente_id buyerClient').lean(),
    Appointment.find(appointmentMatch).select('client status').lean(),
  ]);

  const stages = new Map();
  const setStage = (key, stage) => {
    if (!stage || !key) return;
    const id = String(key);
    const previous = stages.get(id);
    if (!previous || FUNNEL_WEIGHT[stage] > FUNNEL_WEIGHT[previous]) stages.set(id, stage);
  };

  clients.forEach((client) => setStage(client._id, clientFunnelStage(client)));
  businesses.forEach((business) => {
    const stage = businessFunnelStage(business);
    const clientId = business.cliente_id || business.buyerClient;
    setStage(clientId || `negocio:${business._id}`, stage);
  });
  appointments.forEach((appointment) => {
    if (['cancelada', 'no_asistio'].includes(appointment.status)) return;
    setStage(appointment.client || `cita:${appointment._id}`, 'cita');
  });

  const funnel = emptyFunnel();
  stages.forEach((stage) => { funnel[stage] += 1; });
  return funnel;
}

// Rango inclusivo para los reportes por asesor ("Desde / Hasta").
function buildPeriodFilter(from, to, field = 'date') {
  const filter = {};
  if (from || to) {
    filter[field] = {};
    if (from) filter[field].$gte = new Date(from);
    if (to) filter[field].$lte = new Date(to);
  }
  return filter;
}

// La fecha del ticket puede ser generadoAt/collectedAt; los registros viejos
// sin esa fecha caen a createdAt.
function ticketDateExpr(field, from, to) {
  if (!from && !to) return {};
  const effective = { $ifNull: [`$${field}`, '$createdAt'] };
  const conditions = [];
  if (from) conditions.push({ $gte: [effective, new Date(from)] });
  if (to) conditions.push({ $lte: [effective, new Date(to)] });
  return { $expr: { $and: conditions } };
}

const CLOSURE_OPERATIONS = ['venta', 'renta', 'compra_localizada'];
// Saldo por cobrar de cada ticket (un cobro mayor no debe dar negativo).
const TICKET_PENDING_EXPR = { $max: [{ $subtract: ['$generatedAmount', '$collectedAmount'] }, 0] };

const summary = asyncHandler(async (req, res) => {
  const user = req.user;
  updateGoalsAuto().catch(() => {});

  const isAdminOrGerencia = seesAllDashboard(req);
  // Un negocio cuenta para el asesor si lo captó (mainAdvisor) o si lo atiende
  // (partnerAdvisor); antes los cobrados donde solo atendía no aparecían.
  const myFilter = isAdminOrGerencia ? {} : { $or: [{ mainAdvisor: user._id }, { partnerAdvisor: user._id }] };

  const [clients, properties, businessesActive, businessesConcluded, businessesCancelled, businessesNegotiation, businessesPromesa, appointmentsUpcoming, tasksPending, unread, expensesThisMonth, activeGoals, pipelineAgg, thisMonthAgg] =
    await Promise.all([
      Client.countDocuments(isAdminOrGerencia ? {} : { asesorAsignado: user._id }),
      Property.countDocuments(isAdminOrGerencia ? {} : { responsibleUser: user._id }),
      Business.countDocuments({ ...myFilter, status: 'activo' }),
      Business.countDocuments({ ...myFilter, status: 'concluido' }),
      Business.countDocuments({ ...myFilter, status: 'cancelado' }),
      Business.countDocuments({ ...myFilter, currentStage: { $in: NEGOTIATION_STAGES } }),
      Business.countDocuments({ ...myFilter, currentStage: { $in: PROMESA_STAGES } }),
      Appointment.countDocuments({ user: user._id, status: { $in: ['pendiente', 'confirmada'] }, date: { $gte: new Date() } }),
      Task.countDocuments({ assignedTo: user._id, status: 'pendiente' }),
      Notification.countDocuments({ user: user._id, read: false }),
      Expense.aggregate([
        {
          $match: {
            user: user._id,
            date: { $gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
          },
        },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      Goal.countDocuments({ user: user._id, status: 'activa' }),
      Business.aggregate([
        { $match: { ...myFilter, status: 'activo' } },
        { $group: { _id: null, value: { $sum: '$valueOperation' } } },
      ]),
      Business.aggregate([
        {
          $match: {
            ...myFilter,
            status: 'concluido',
            finishedAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
          },
        },
        { $group: { _id: null, value: { $sum: '$valueOperation' }, count: { $sum: 1 } } },
      ]),
    ]);

  // Antes se filtraba siempre por el usuario logueado: como el ticket se
  // asigna a los asesores del negocio, Dirección/Gerencia veían cero aunque el
  // equipo tuviera tickets por cobrar. El alcance global ya se usa para el
  // resto del resumen de jefatura.
  const ticketMatch = isAdminOrGerencia ? {} : { user: user._id };
  const ticketAgg = await Ticket.aggregate([
    { $match: ticketMatch },
    {
      $group: {
        _id: null,
        generated: { $sum: '$generatedAmount' },
        collected: { $sum: '$collectedAmount' },
        negotiating: { $sum: { $subtract: ['$generatedAmount', '$collectedAmount'] } },
        pendingCount: { $sum: { $cond: [{ $and: [{ $ne: ['$status', 'cobrado'] }, { $ne: ['$status', 'cancelado'] }] }, 1, 0] } },
        totalCount: { $sum: { $cond: [{ $ne: ['$status', 'cancelado'] }, 1, 0] } },
      },
    },
  ]);

  const [funnelMap, prospectingAgg] = await Promise.all([
    buildFunnel({
      clientMatch: isAdminOrGerencia ? {} : { asesorAsignado: user._id },
      businessMatch: myFilter,
      appointmentMatch: isAdminOrGerencia ? {} : { user: user._id },
    }),
    ProspectingActivity.aggregate([
      { $match: isAdminOrGerencia ? {} : { user: user._id } },
      {
        $group: {
          _id: null,
          investment: { $sum: '$investment' },
          prospects: { $sum: '$prospectsObtained' },
        },
      },
    ]),
  ]);

  const recentAppointments = await Appointment.find({ user: user._id, date: { $gte: new Date() } })
    .sort({ date: 1 })
    .limit(5)
    .populate('client');

  const recentTasks = await Task.find({ assignedTo: user._id, status: { $in: ['pendiente', 'en_proceso'] } })
    .sort({ date: 1 })
    .limit(5)
    .populate('client');

  res.json({
    success: true,
    data: {
      counters: {
        clients,
        properties,
        businessesActive,
        businessesConcluded,
        businessesCancelled,
        businessesNegotiation,
        businessesPromesa,
        appointmentsUpcoming,
        tasksPending,
        ticketsGenerated: ticketAgg[0] ? ticketAgg[0].generated : 0,
        ticketsCollected: ticketAgg[0] ? ticketAgg[0].collected : 0,
        ticketsNegotiating: ticketAgg[0] ? ticketAgg[0].negotiating : 0,
        // El conteo se conserva por compatibilidad; el monto real es el que
        // necesitan Dirección y Gerencia para ver el total por cobrar.
        ticketsPendingAmount: ticketAgg[0] ? Math.max(0, Number(ticketAgg[0].negotiating) || 0) : 0,
        ticketsPorCobrar: ticketAgg[0] ? ticketAgg[0].pendingCount : 0,
        ticketsTotal: ticketAgg[0] ? ticketAgg[0].totalCount : 0,
        notificationsUnread: unread,
        expensesThisMonth: expensesThisMonth[0] ? expensesThisMonth[0].total : 0,
        activeGoals,
        pipelineValue: pipelineAgg[0] ? pipelineAgg[0].value : 0,
        thisMonthValue: thisMonthAgg[0] ? thisMonthAgg[0].value : 0,
        thisMonthCount: thisMonthAgg[0] ? thisMonthAgg[0].count : 0,
      },
      funnel: funnelMap,
      prospection: {
        investment: prospectingAgg[0] ? prospectingAgg[0].investment : 0,
        prospects: prospectingAgg[0] ? prospectingAgg[0].prospects : 0,
      },
      recentAppointments,
      recentTasks,
    },
  });
});

const userReport = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const target = userId === 'me' ? req.user._id : userId;
  const { from, to } = req.query;

  // Fechas de alta (clientes, citas, gastos…) y de cierre (negocios
  // concluidos) para que "Desde/Hasta" aplique a todo el reporte.
  const period = buildPeriodFilter(from, to);
  const createdPeriod = buildPeriodFilter(from, to, 'createdAt');
  const finishedPeriod = buildPeriodFilter(from, to, 'finishedAt');

  const generatedMatch = { user: target, status: { $ne: 'cancelado' }, ...ticketDateExpr('generatedAt', from, to) };
  const collectedMatch = { user: target, collectedAmount: { $gt: 0 }, ...ticketDateExpr('collectedAt', from, to) };

  const [clients, activeBusinesses, concludedBusinesses, cancelledBusinesses, tasks, goals, tickets, expenses] =
    await Promise.all([
      Client.countDocuments({ ...period, asesorAsignado: target }),
      Business.countDocuments({ ...createdPeriod, mainAdvisor: target, status: 'activo' }),
      Business.countDocuments({ ...finishedPeriod, mainAdvisor: target, status: 'concluido' }),
      Business.countDocuments({ ...createdPeriod, mainAdvisor: target, status: 'cancelado' }),
      Task.countDocuments({ ...createdPeriod, assignedTo: target }),
      Goal.countDocuments({ user: target }),
      Promise.all([
        Ticket.aggregate([
          { $match: generatedMatch },
          {
            $group: {
              _id: null,
              generated: { $sum: '$generatedAmount' },
              count: { $sum: 1 },
              pendingCount: { $sum: { $cond: [{ $ne: ['$status', 'cobrado'] }, 1, 0] } },
            },
          },
        ]),
        Ticket.aggregate([
          { $match: collectedMatch },
          { $group: { _id: null, collected: { $sum: '$collectedAmount' }, count: { $sum: 1 } } },
        ]),
        // Saldo actual, sin depender del rango del reporte.
        Ticket.aggregate([
          { $match: { user: target, status: { $ne: 'cancelado' } } },
          {
            $group: {
              _id: null,
              pendingAmount: { $sum: TICKET_PENDING_EXPR },
            },
          },
        ]),
      ]).then(([generatedAgg, collectedAgg, balanceAgg]) => ({
        generated: generatedAgg[0] || {},
        collected: collectedAgg[0] || {},
        balance: balanceAgg[0] || {},
      })),
      Expense.aggregate([
        { $match: { user: target, ...period } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
    ]);

  const funnelMap = await buildFunnel({
    clientMatch: { asesorAsignado: target, ...period },
    businessMatch: { ...createdPeriod, $or: [{ mainAdvisor: target }, { partnerAdvisor: target }] },
    appointmentMatch: { user: target, ...period },
  });

  const [appointments, prospects, negotiations, closuresAgg] = await Promise.all([
    Appointment.countDocuments({ ...period, user: target }),
    Client.countDocuments({ ...period, asesorAsignado: target, status: 'activo' }),
    Business.countDocuments({ ...createdPeriod, mainAdvisor: target, currentStage: { $in: [...NEGOTIATION_STAGES, ...PROMESA_STAGES] } }),
    Business.aggregate([
      { $match: { ...finishedPeriod, mainAdvisor: target, status: 'concluido' } },
      {
        $lookup: {
          from: 'properties',
          localField: 'property',
          foreignField: '_id',
          as: 'propertyDoc',
        },
      },
      { $unwind: { path: '$propertyDoc', preserveNullAndEmptyArrays: true } },
      {
        $match: {
          $or: [
            { 'propertyDoc.operationType': { $in: CLOSURE_OPERATIONS } },
            { propertyDoc: null },
          ],
        },
      },
      { $group: { _id: null, value: { $sum: '$valueOperation' }, commission: { $sum: '$closing.commission' } } },
    ]),
  ]);

  res.json({
    success: true,
    data: {
      from: from || null,
      to: to || null,
      clients,
      prospects,
      appointments,
      tasks,
      activeBusinesses,
      concludedBusinesses,
      cancelledBusinesses,
      negotiations,
      closureValue: closuresAgg[0] ? closuresAgg[0].value : 0,
      commission: closuresAgg[0] ? closuresAgg[0].commission : 0,
      ticketsGenerated: tickets.generated.generated || 0,
      ticketsCollected: tickets.collected.collected || 0,
      ticketsNegotiating: Math.max(0, Number(tickets.balance.pendingAmount) || 0),
      ticketsPendingAmount: Math.max(0, Number(tickets.balance.pendingAmount) || 0),
      ticketsCount: tickets.generated.count || 0,
      ticketsPending: tickets.generated.pendingCount || 0,
      ticketsCollectedCount: tickets.collected.count || 0,
      expenses: expenses[0] ? expenses[0].total : 0,
      goals,
      funnel: funnelMap,
    },
  });
});

const executive = asyncHandler(async (req, res) => {
  if (!seesAllDashboard(req)) {
    return res.status(403).json({ success: false, message: 'Reporte solo para gerencia y administración' });
  }

  await updateGoalsAuto();

  const now = new Date();
  // Últimos 6 meses COMPLETOS: se excluye el mes en curso (aún sin cerrar).
  const start = new Date(now.getFullYear(), now.getMonth() - 6, 1);
  const endMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  const [monthly, pipeline, topAdvisors, goalAgg, ticketsByAdvisorAgg] = await Promise.all([
    Business.aggregate([
      {
        $match: {
          status: 'concluido',
          finishedAt: { $gte: start, $lt: endMonth },
        },
      },
      {
        $group: {
          _id: { $month: '$finishedAt' },
          total: { $sum: '$valueOperation' },
          count: { $sum: 1 },
        },
      },
    ]),
    Business.aggregate([
      { $match: { status: 'activo' } },
      { $group: { _id: null, value: { $sum: '$valueOperation' }, count: { $sum: 1 } } },
    ]),
    Business.aggregate([
      {
        $match: { status: 'concluido', finishedAt: { $gte: new Date(now.getFullYear(), 0, 1) } },
      },
      {
        $group: {
          _id: '$mainAdvisor',
          value: { $sum: '$valueOperation' },
          count: { $sum: 1 },
        },
      },
      { $sort: { value: -1 } },
      { $limit: 5 },
    ]),
    Goal.aggregate([
      { $match: { status: 'activa' } },
      {
        $group: {
          _id: null,
          objective: { $sum: '$objectiveAmount' },
          current: { $sum: '$currentResult' },
        },
      },
    ]),
    // Tickets pendientes concentrados por asesor; el total del equipo se
    // obtiene sumando estas filas (no existe campo "team" en User).
    Ticket.aggregate([
      { $match: { status: { $ne: 'cancelado' } } },
      {
        $group: {
          _id: '$user',
          generatedAmount: { $sum: '$generatedAmount' },
          collectedAmount: { $sum: '$collectedAmount' },
          pendingAmount: { $sum: TICKET_PENDING_EXPR },
          count: { $sum: 1 },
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
      { $sort: { pendingAmount: -1 } },
    ]),
  ]);

  // Orden: el mes anterior al actual primero, seguido de los 5 anteriores.
  const monthlyMap = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 1 - i, 1);
    return {
      month: monthNames[d.getMonth()],
      total: 0,
      count: 0,
    };
  });
  monthly.forEach((m) => {
    const idx = monthlyMap.findIndex((x) => x.month === monthNames[m._id - 1]);
    if (idx >= 0) {
      monthlyMap[idx].total = m.total;
      monthlyMap[idx].count = m.count;
    }
  });

  const advisorIds = topAdvisors.map((a) => a._id);
  const advisors = await User.find({ _id: { $in: advisorIds } }).select('name photo role');
  const advisorMap = {};
  advisors.forEach((u) => { advisorMap[String(u._id)] = u; });
  const top = topAdvisors.map((a) => ({
    user: advisorMap[String(a._id)] || null,
    value: a.value,
    count: a.count,
  }));

  const ticketUserIds = ticketsByAdvisorAgg.map((t) => t._id).filter(Boolean);
  const ticketUsers = ticketUserIds.length
    ? await User.find({ _id: { $in: ticketUserIds } }).select('name photo role')
    : [];
  const ticketUserMap = {};
  ticketUsers.forEach((u) => { ticketUserMap[String(u._id)] = u; });
  const ticketsByAdvisor = ticketsByAdvisorAgg.map((t) => ({
    user: ticketUserMap[String(t._id)] || null,
    generatedAmount: t.generatedAmount || 0,
    collectedAmount: t.collectedAmount || 0,
    pendingAmount: t.pendingAmount || 0,
    count: t.count || 0,
    pendingCount: t.pendingCount || 0,
  }));
  const ticketsTeam = ticketsByAdvisor.reduce((acc, t) => ({
    generatedAmount: acc.generatedAmount + t.generatedAmount,
    collectedAmount: acc.collectedAmount + t.collectedAmount,
    pendingAmount: acc.pendingAmount + t.pendingAmount,
    count: acc.count + t.count,
    pendingCount: acc.pendingCount + t.pendingCount,
  }), { generatedAmount: 0, collectedAmount: 0, pendingAmount: 0, count: 0, pendingCount: 0 });

  res.json({
    success: true,
    data: {
      monthly: monthlyMap,
      pipeline: pipeline[0] ? { value: pipeline[0].value, count: pipeline[0].count } : { value: 0, count: 0 },
      goals: goalAgg[0] ? { objective: goalAgg[0].objective, current: goalAgg[0].current } : { objective: 0, current: 0 },
      topAdvisors: top,
      tickets: { byAdvisor: ticketsByAdvisor, team: ticketsTeam },
      ticketsPendingAmount: ticketsTeam.pendingAmount,
    },
  });
});

module.exports = { summary, userReport, executive };
