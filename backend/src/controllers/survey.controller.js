'use strict';

const asyncHandler = require('../middlewares/asyncHandler');
const { Survey, User } = require('../models');
const { logActivity } = require('../services/log.service');

const RECOMMEND_VALUES = ['si', 'tal_vez', 'no'];

function roleInfo(user) {
  const role = user && user.role;
  if (!role) return { code: '', name: '' };
  if (typeof role === 'string') return { code: role, name: role };
  return {
    code: String(role.code || '').trim(),
    name: String(role.name || role.code || '').trim(),
  };
}

function cleanText(value, max) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

// GET /api/surveys/status — indica si el usuario ya respondió la encuesta.
const status = asyncHandler(async (req, res) => {
  const survey = await Survey.findOne({ user: req.user._id }).lean();
  res.json({
    success: true,
    data: {
      completed: Boolean(survey || req.user.surveyCompletedAt),
      completedAt: (survey && survey.createdAt) || req.user.surveyCompletedAt || null,
    },
  });
});

// POST /api/surveys — guarda (o actualiza) la respuesta del usuario actual.
const create = asyncHandler(async (req, res) => {
  const body = req.body || {};

  const satisfaction = Number(body.satisfaction);
  const rating = Number(body.rating);
  const recommend = cleanText(body.recommend, 20).toLowerCase();
  const opinion = cleanText(body.opinion, 3000);
  const suggestions = cleanText(body.suggestions, 2000);

  if (!Number.isInteger(satisfaction) || satisfaction < 1 || satisfaction > 5) {
    return res.status(400).json({ success: false, message: 'Selecciona tu nivel de satisfacción (1 a 5).' });
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) {
    return res.status(400).json({ success: false, message: 'Califica la plataforma con un número del 1 al 10.' });
  }
  if (!RECOMMEND_VALUES.includes(recommend)) {
    return res.status(400).json({ success: false, message: 'Indica si recomendarías esta app o una parecida.' });
  }
  if (!opinion) {
    return res.status(400).json({ success: false, message: 'Escribe tu opinión general sincera.' });
  }

  const areas = Array.isArray(body.improvementAreas)
    ? body.improvementAreas
      .map((area) => cleanText(area, 120))
      .filter(Boolean)
      .slice(0, 12)
    : [];
  if (!areas.length) {
    return res.status(400).json({ success: false, message: 'Elige al menos un área de mejora.' });
  }

  const roles = roleInfo(req.user);
  const now = new Date();

  const survey = await Survey.findOneAndUpdate(
    { user: req.user._id },
    {
      $set: {
        userName: req.user.name || '',
        userEmail: req.user.email || '',
        username: req.user.username || '',
        roleCode: roles.code,
        roleName: roles.name,
        satisfaction,
        rating,
        improvementAreas: areas,
        suggestions,
        recommend,
        opinion,
      },
      $setOnInsert: { user: req.user._id },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );

  // Se marca en el usuario para que el bloqueo del frontend desaparezca en la
  // siguiente carga sin depender de una consulta extra.
  if (!req.user.surveyCompletedAt) {
    await User.updateOne({ _id: req.user._id }, { $set: { surveyCompletedAt: now } });
  }

  await logActivity({
    entityType: 'Survey',
    entityId: survey._id,
    user: req.user._id,
    action: 'crear',
    message: 'Respondió la encuesta de satisfacción FV DIGITAL HMO',
  });

  res.json({
    success: true,
    message: '¡Gracias! Tu respuesta quedó registrada.',
    data: { survey, surveyCompletedAt: now },
  });
});

module.exports = { status, create };
