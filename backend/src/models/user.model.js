'use strict';

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { roleLabelUpper } = require('../constants/roles');

const userSchema = new mongoose.Schema(
  {
    photo: { type: String, default: null },
    name: { type: String, required: [true, 'El nombre es obligatorio'], trim: true },
    position: { type: String, trim: true, default: '' },
    bio: { type: String, trim: true, default: '' },
    email: {
      type: String,
      required: [true, 'El correo es obligatorio'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: { type: String, trim: true, default: '' },
    facebook: { type: String, trim: true, default: '' },
    instagram: { type: String, trim: true, default: '' },
    username: {
      type: String,
      required: [true, 'El usuario es obligatorio'],
      unique: true,
      trim: true,
    },
    password: {
      type: String,
      required: [true, 'La contraseña es obligatoria'],
      minlength: [8, 'La contraseña debe tener al menos 8 caracteres'],
      select: false,
    },
    role: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Role',
      required: [true, 'El rol es obligatorio'],
    },
    status: {
      type: String,
      enum: ['activo', 'inactivo'],
      default: 'activo',
    },
    joinedAt: { type: Date, default: Date.now },
    lastLoginAt: { type: Date, default: null },
    hasCompletedOnboarding: { type: Boolean, default: false },
    // Fecha en la que el usuario respondió la encuesta obligatoria de
    // satisfacción de FV DIGITAL HMO. Mientras sea null, el CRM le pide
    // responderla antes de seguir usando los módulos.
    surveyCompletedAt: { type: Date, default: null },
    // Ya respondió la pregunta de "recibir noticias por correo" en la bienvenida.
    newsletterPrompted: { type: Boolean, default: false },
    // Código de recuperación de contraseña (se guarda solo el hash, con vencimiento).
    resetCodeHash: { type: String, default: null, select: false },
    resetCodeExpires: { type: Date, default: null, select: false },
    resetCodeAttempts: { type: Number, default: 0, select: false },
    // Bloqueo temporal por intentos fallidos de inicio de sesión.
    failedLoginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, default: null, select: false },
    // Tokens OAuth de Google Calendar para sincronizar citas/eventos.
    googleCalendar: {
      accessToken: { type: String, default: null, select: false },
      refreshToken: { type: String, default: null, select: false },
      scope: { type: String, default: '' },
      email: { type: String, default: '' },
      syncEnabled: { type: Boolean, default: false },
      syncedAt: { type: Date, default: null },
      expiresAt: { type: Date, default: null },
    },
    // Preferencias de interfaz (p. ej. anchos de columnas), una entrada por tabla.
    uiPrefs: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(doc, ret) {
        delete ret.password;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

// `rol` expone el nombre oficial en mayúsculas (DIRECCION, ADMINISTRACION,
// GERENCIA, ASISTENCIA, ESCRITURACION, ASESOR) sin cambiar la fuente de verdad
// `role` (ObjectId → Role.code). Si el rol no está poblado, devuelve ''.
// Se usa solo para lectura/serialización; nunca se persiste.
userSchema.virtual('rol').get(function getRol() {
  const role = this.role;
  const code = role && typeof role === 'object' ? role.code : '';
  return code ? roleLabelUpper(code) : '';
});

userSchema.index({ name: 1 });
userSchema.index({ role: 1 });

module.exports = mongoose.model('User', userSchema);
