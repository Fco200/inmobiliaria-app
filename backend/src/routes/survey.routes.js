'use strict';

const { Router } = require('express');
const { protect } = require('../middlewares/auth');
const controller = require('../controllers/survey.controller');

const router = Router();

// Encuesta obligatoria de satisfacción de FV DIGITAL HMO.
// Todas las cuentas con sesión activa pueden consultar su estado y responder.
router.use(protect);
router.get('/status', controller.status);
router.post('/', controller.create);

module.exports = router;
