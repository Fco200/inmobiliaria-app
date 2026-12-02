'use strict';

const { Router } = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middlewares/auth');
const { upload, verifyUpload, uploadErrorHandler } = require('../middlewares/upload');
const {
  soporteLogin,
  soporteSolicitarCodigo,
  soporteConfirmarCodigo,
  soporteMe,
  soporteLogout,
  listarUsuarios,
  actualizarUsuario,
  restablecerPassword,
  eliminarUsuario,
  listarRoles,
  listarConfig,
  guardarConfig,
  estadoBanner,
  guardarBanner,
  subirImagenBanner,
  listarSoporteConfig,
  guardarSoporteConfig,
  resumenSistema,
  listarSesionesSoporte,
  revocarSesionSoporte,
  revocarSesionesUsuarioSoporte,
  listarAnuncios,
  crearAnuncio,
  eliminarAnuncio,
  listarSolicitudesPassword,
  listarRolesPermisos,
  listarLogs,
  listarLogsSistema,
  limpiarLogsSistema,
  estadoMantenimiento,
  cambiarMantenimiento,
  generarRespaldo,
  listarChatsSoporte,
  generalSoporte,
  verChatSoporte,
  enviarMensajeSoporte,
  marcarLeidoSoporte,
  crearChatSoporte,
  monitoreo,
  diagnostico,
  notificarMasivo,
  auditoriaUsuario,
  actividadEquipo,
  limpiarPushSoporte,
  accionMasiva,
  listarSuscriptores,
  eliminarSuscriptor,
  estadoCorreo,
  guardarCorreo,
  eliminarCorreo,
  probarCorreo,
  reenviarBienvenida,
  listarEncuestas,
  eliminarEncuesta,
  listarEncuestasUsuarios,
  reiniciarEncuestaUsuario,
  reenviarAvisoVersion,
} = require('../controllers/soporte.controller');

const router = Router();

// Ruta pública de autenticación de soporte (NO requiere sesión previa).
router.post('/auth/login', soporteLogin);

// Recuperación de contraseña de soporte por código enviado al correo.
const soporteResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.' },
});
router.post('/auth/password-reset/request', soporteResetLimiter, soporteSolicitarCodigo);
router.post('/auth/password-reset/confirm', soporteResetLimiter, soporteConfirmarCodigo);

// ── Todas las rutas siguientes exigen una sesión de SUPERADMIN ──────────────
const requireSoporte = [protect, authorize('superadmin')];

// Sesión
router.get('/auth/me', requireSoporte, soporteMe);
router.post('/auth/logout', requireSoporte, soporteLogout);

// Usuarios
router.get('/usuarios', requireSoporte, listarUsuarios);
router.get('/roles', requireSoporte, listarRoles);
router.put('/usuarios/:id', requireSoporte, actualizarUsuario);
router.delete('/usuarios/:id', requireSoporte, eliminarUsuario);
router.post('/usuarios/:id/restablecer-password', requireSoporte, restablecerPassword);

// Resumen / estado del sistema
router.get('/resumen', requireSoporte, resumenSistema);

// Sesiones (todo el equipo)
router.get('/sesiones', requireSoporte, listarSesionesSoporte);
router.delete('/sesiones/:id', requireSoporte, revocarSesionSoporte);
router.delete('/sesiones/usuario/:id', requireSoporte, revocarSesionesUsuarioSoporte);

// Avisos / anuncios del equipo
router.get('/anuncios', requireSoporte, listarAnuncios);
router.post('/anuncios', requireSoporte, crearAnuncio);
router.delete('/anuncios/:id', requireSoporte, eliminarAnuncio);
router.get('/anuncios/solicitudes-password', requireSoporte, listarSolicitudesPassword);

// Roles y permisos
router.get('/roles-permisos', requireSoporte, listarRolesPermisos);

// Configuración global
router.get('/config', requireSoporte, listarConfig);
router.put('/config', requireSoporte, guardarConfig);

// Banner de actualización: activar/desactivar, imagen fija o rotación de
// imágenes. La subida usa el mismo almacenamiento persistente que las fotos.
router.get('/banner', requireSoporte, estadoBanner);
router.put('/banner', requireSoporte, guardarBanner);
router.post(
  '/banner/imagen',
  requireSoporte,
  upload.single('imagen'),
  uploadErrorHandler,
  verifyUpload,
  subirImagenBanner
);

// Datos del soporte técnico (edición exclusiva de SUPERADMIN)
router.get('/soporte-config', requireSoporte, listarSoporteConfig);
router.put('/soporte-config', requireSoporte, guardarSoporteConfig);

// Modo mantenimiento
router.get('/mantenimiento', requireSoporte, estadoMantenimiento);
router.put('/mantenimiento', requireSoporte, cambiarMantenimiento);

// Logs
router.get('/logs', requireSoporte, listarLogs);
router.get('/logs/errors', requireSoporte, listarLogs);
// Logs en tiempo real del sistema/servidor (buffer en memoria)
router.get('/logs/sistema', requireSoporte, listarLogsSistema);
router.delete('/logs/sistema', requireSoporte, limpiarLogsSistema);

// Respaldos
router.get('/respaldo', requireSoporte, generarRespaldo);

// Chat interno (soporte ve y responde los mensajes del equipo)
router.get('/chat', requireSoporte, listarChatsSoporte);
router.post('/chat', requireSoporte, crearChatSoporte);
router.get('/chat/general', requireSoporte, generalSoporte);
router.get('/chat/:id', requireSoporte, verChatSoporte);
router.post('/chat/:id/messages', requireSoporte, enviarMensajeSoporte);
router.post('/chat/:id/leido', requireSoporte, marcarLeidoSoporte);

// Herramientas avanzadas del panel de soporte
router.get('/monitoreo', requireSoporte, monitoreo);
router.get('/diagnostico', requireSoporte, diagnostico);
router.post('/notificaciones-masivas', requireSoporte, notificarMasivo);
router.get('/usuarios/:id/auditoria', requireSoporte, auditoriaUsuario);
router.get('/actividad', requireSoporte, actividadEquipo);
router.post('/push/limpiar', requireSoporte, limpiarPushSoporte);
router.post('/acciones-masivas', requireSoporte, accionMasiva);
router.get('/newsletter', requireSoporte, listarSuscriptores);
router.post('/newsletter/:id/bienvenida', requireSoporte, reenviarBienvenida);
router.delete('/newsletter/:id', requireSoporte, eliminarSuscriptor);

// Encuestas de satisfacción FV DIGITAL HMO.
router.get('/encuestas', requireSoporte, listarEncuestas);
router.get('/encuestas/usuarios', requireSoporte, listarEncuestasUsuarios);
router.post('/encuestas/usuarios/:id/reiniciar', requireSoporte, reiniciarEncuestaUsuario);
router.delete('/encuestas/:id', requireSoporte, eliminarEncuesta);

// Relanza el aviso de nueva versión (push + aviso dentro de la app).
router.post('/version/notificar', requireSoporte, reenviarAvisoVersion);

// Correo saliente: configurar proveedor HTTPS y probarlo desde el panel.
// Así el correo de producción no depende de editar variables en Render.
router.get('/correo', requireSoporte, estadoCorreo);
router.put('/correo', requireSoporte, guardarCorreo);
router.delete('/correo', requireSoporte, eliminarCorreo);
router.post('/correo/probar', requireSoporte, probarCorreo);

module.exports = router;
