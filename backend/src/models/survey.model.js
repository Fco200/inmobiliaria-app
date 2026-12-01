'use strict';

const mongoose = require('mongoose');

// Encuesta de satisfacción de la marca FV DIGITAL HMO sobre el CRM INMOBLES.
// Se guarda una respuesta por usuario y queda ligada a su cuenta, además de
// conservar nombre/correo/rol desnormalizados para que el panel de soporte
// pueda mostrar y filtrar las respuestas aunque el usuario cambie después.
const surveySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    userName: { type: String, trim: true, default: '' },
    userEmail: { type: String, trim: true, lowercase: true, default: '' },
    username: { type: String, trim: true, default: '' },
    roleCode: { type: String, trim: true, default: '' },
    roleName: { type: String, trim: true, default: '' },

    // Satisfacción general con el CRM (1 = muy insatisfecho, 5 = excelente).
    satisfaction: {
      type: Number,
      required: [true, 'La satisfacción es obligatoria'],
      min: [1, 'La satisfacción debe ser entre 1 y 5'],
      max: [5, 'La satisfacción debe ser entre 1 y 5'],
    },
    // Calificación numérica de la plataforma (1 = muy mala, 10 = excelente).
    rating: {
      type: Number,
      required: [true, 'La calificación de la plataforma es obligatoria'],
      min: [1, 'La calificación debe ser entre 1 y 10'],
      max: [10, 'La calificación debe ser entre 1 y 10'],
    },
    // Áreas de mejora elegidas (pueden ser varias).
    improvementAreas: {
      type: [{ type: String, trim: true, maxlength: 120 }],
      default: [],
    },
    suggestions: { type: String, trim: true, maxlength: 2000, default: '' },
    recommend: {
      type: String,
      required: [true, 'Indica si recomendarías la app'],
      enum: {
        values: ['si', 'tal_vez', 'no'],
        message: 'Valor de recomendación no válido',
      },
    },
    opinion: {
      type: String,
      required: [true, 'La opinión general es obligatoria'],
      trim: true,
      maxlength: 3000,
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

surveySchema.index({ createdAt: -1 });
surveySchema.index({ satisfaction: 1, recommend: 1 });

module.exports = mongoose.model('Survey', surveySchema);
