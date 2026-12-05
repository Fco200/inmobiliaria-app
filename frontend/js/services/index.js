'use strict';

// Envoltura segura de la caché: si por alguna razón la página no cargó
// js/utils/cache.js, se ejecuta la petición directamente sin cachear (mejor
// pecar de más peticiones que romper la pantalla por un ReferenceError).
const Cache = window.AppCache || {
  wrap: (key, ttl, factory) => Promise.resolve().then(factory),
  invalidate: () => {},
  clear: () => {},
};

window.API = {
  // Descarga un archivo binario (CSV/XLSX) desde el backend y dispara la
  // descarga en el navegador.
  downloadCsv: async (path, filename, params) => {
    const blob = await ApiClient.getBlob(path, params);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  downloadXlsx: async (path, filename, params) => {
    const blob = await ApiClient.getBlob(path, params);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  auth: {
    login: (body) => ApiClient.post('/auth/login', body),
    me: () => ApiClient.get('/auth/me'),
    updateMe: (body) => ApiClient.put('/auth/me', body),
    saveUiPref: (key, value) => ApiClient.put('/auth/me/ui-prefs', { key, value }),
    logout: () => ApiClient.post('/auth/logout'),
    checkRegisterKey: (body) => ApiClient.post('/auth/check-register-key', body),
    google: (body) => ApiClient.post('/auth/google', body),
    completeOnboarding: () => ApiClient.patch('/auth/onboarding-complete'),
    changePassword: (body) => ApiClient.post('/auth/change-password', body),
    forgotPassword: (body) => ApiClient.post('/auth/forgot-password', body),
    requestResetCode: (body) => ApiClient.post('/auth/password-reset/request', body),
    confirmResetCode: (body) => ApiClient.post('/auth/password-reset/confirm', body),
  },

  userRequests: {
    create: (body) => ApiClient.post('/user-requests', body),
    list: (params) => ApiClient.get('/user-requests', params),
    handle: (id, body) => ApiClient.patch(`/user-requests/${id}`, body),
    remove: (id) => ApiClient.remove(`/user-requests/${id}`),
  },

  // Encuesta obligatoria de satisfacción de FV DIGITAL HMO.
  surveys: {
    status: () => ApiClient.get('/surveys/status'),
    submit: (body) => ApiClient.post('/surveys', body),
  },

  sessions: {
    list: (params) => ApiClient.get('/sessions', params),
    revoke: (id) => ApiClient.remove(`/sessions/${id}`),
    logoutAll: () => ApiClient.post('/sessions/logout-all'),
    revokeUser: (userId) => ApiClient.remove(`/sessions/user/${userId}`),
  },

  settings: {
    // Catálogos de configuración: cambian poco, se cachean 2 min en memoria.
    public: () => Cache.wrap('settings:public', 120000, () => ApiClient.get('/settings/public')),
    getRoleKey: () => ApiClient.get('/settings/role-key'),
    setRoleKey: (body) => ApiClient.put('/settings/role-key', body),
    setGoogleClientId: (body) => ApiClient.put('/settings/google-client-id', body),
    setWhatsappNumber: (body) => ApiClient.put('/settings/whatsapp-number', body),
    landing: (body) => ApiClient.put('/settings/landing', body),
  },

  users: {
    list: (params) => ApiClient.get('/users', params),
    create: (body) => ApiClient.post('/users', body),
    update: (id, body) => ApiClient.put(`/users/${id}`, body),
    resetPassword: (id) => ApiClient.post(`/users/${id}/reset-password`, {}),
    impact: (id) => ApiClient.get(`/users/${id}/impact`),
    remove: (id, body) => ApiClient.remove(`/users/${id}`, body),
  },

  roles: {
    list: () => ApiClient.get('/users/roles'),
    create: (body) => ApiClient.post('/users/roles', body),
    update: (id, body) => ApiClient.put(`/users/roles/${id}`, body),
    remove: (id) => ApiClient.remove(`/users/roles/${id}`),
  },

  permissions: {
    list: () => ApiClient.get('/users/permissions'),
  },

  clients: {
    list: (params) => ApiClient.get('/clients', params),
    // Catálogo ligero (id + nombre) para selects con búsqueda, cacheado 60s.
    options: (params) => Cache.wrap(
      `clients:options:${JSON.stringify(params || {})}`,
      60000,
      () => ApiClient.get('/clients/options', params)
    ),
    create: (body) => { Cache.invalidate('clients'); return ApiClient.post('/clients', body); },
    update: (id, body) => { Cache.invalidate('clients'); return ApiClient.put(`/clients/${id}`, body); },
    remove: (id) => { Cache.invalidate('clients'); return ApiClient.remove(`/clients/${id}`); },
    changeEtapa: (id, body) => ApiClient.post(`/clients/${id}/cambiar-etapa`, body),
    registrarLlamada: (id) => ApiClient.post(`/clients/${id}/registrar-llamada`),
    historial: (id) => ApiClient.get(`/clients/${id}/historial`),
    historialCambios: (id) => ApiClient.get(`/clients/${id}/historial-cambios`),
    historialCompleto: (id) => ApiClient.get(`/clients/${id}/historial-completo`),
    addNota: (id, nota) => ApiClient.post(`/clients/${id}/notas`, { nota }),
    conteoEtapas: () => ApiClient.get('/clients/conteo-etapas'),
    exportCsv: (params) => API.downloadCsv('/clients/export', 'clientes.csv', params),
  },

  properties: {
    list: (params) => ApiClient.get('/properties', params),
    // Catálogo ligero (id + folio/ubicación) para selects con búsqueda remota,
    // cacheado 60s. Evita desplegar toda la cartera en cada selector.
    options: (params) => Cache.wrap(
      `properties:options:${JSON.stringify(params || {})}`,
      60000,
      () => ApiClient.get('/properties/options', params)
    ),
    get: (id) => ApiClient.get(`/properties/${id}`),
    create: (body) => ApiClient.post('/properties', body),
    update: (id, body) => ApiClient.put(`/properties/${id}`, body),
    remove: (id) => ApiClient.remove(`/properties/${id}`),
    publish: (id, body) => ApiClient.patch(`/properties/${id}/publish`, body),
    market: (id) => ApiClient.get(`/properties/${id}/market`),
    normalizeFolios: () => ApiClient.post('/properties/normalize-folios'),
    // Sube una o varias fotos a una propiedad (multipart, campo "photos").
    uploadPhotos: (id, files) => {
      const form = new FormData();
      Array.from(files || []).forEach((file) => form.append('photos', file));
      return ApiClient.postMultipart(`/properties/${id}/photos`, form);
    },
    // Sube fotos en LOTES (por defecto 4 por petición) con reporte de progreso.
    // Enviar 12 fotos de golpe rebasa el límite de multer (10 archivos) y hacer
    // una petición por foto tarda demasiado y se "cuelga" en el celular. Los
    // lotes pequeños mantienen cada petición corta y permiten reintentar solo
    // el lote que falló, sin perder las fotos que ya entraron.
    //   onProgress(subidos, total)
    // Devuelve { added, failed, photos }.
    uploadPhotosBatch: async (id, files, opts = {}) => {
      const list = Array.from(files || []);
      const chunkSize = Math.max(1, Math.min(8, Number(opts.chunkSize) || 4));
      const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
      const retries = Number(opts.retries == null ? 1 : opts.retries);
      let added = 0;
      let failed = 0;
      let photos = null;
      const total = list.length;
      onProgress(0, total);
      for (let i = 0; i < total; i += chunkSize) {
        const chunk = list.slice(i, i + chunkSize);
        let attempt = 0;
        let ok = false;
        while (attempt <= retries && !ok) {
          try {
            const res = await window.API.properties.uploadPhotos(id, chunk);
            photos = (res && res.data && res.data.photos) || photos;
            added += chunk.length;
            ok = true;
          } catch (error) {
            attempt += 1;
            if (attempt > retries) {
              failed += chunk.length;
              console.error('[Fotos] Lote rechazado:', error && error.message);
            } else {
              // Pequeña pausa antes de reintentar (red móvil inestable).
              await new Promise((r) => setTimeout(r, 600 * attempt));
            }
          }
        }
        onProgress(added, total);
      }
      return { added, failed, photos };
    },
  },

  inventory: {
    list: (params) => ApiClient.get('/inventory', params),
    general: (params) => ApiClient.get('/inventory/general', params),
    create: (body) => ApiClient.post('/inventory', body),
    uploadProperty: (body) => ApiClient.post('/inventory/upload', body),
    update: (id, body) => ApiClient.put(`/inventory/${id}`, body),
    remove: (id) => ApiClient.remove(`/inventory/${id}`),
    publish: (id, body) => ApiClient.patch(`/inventory/${id}/publish`, body),
    public: (params) => ApiClient.get('/inventory/public', params),
  },

  avaluos: {
    list: (params) => ApiClient.get('/avaluos', params),
    get: (id) => ApiClient.get(`/avaluos/${id}`),
    create: (body) => ApiClient.post('/avaluos', body),
    update: (id, body) => ApiClient.put(`/avaluos/${id}`, body),
    remove: (id) => ApiClient.remove(`/avaluos/${id}`),
    saveChecklist: (id, checklist) => ApiClient.put(`/avaluos/${id}/checklist`, { checklist }),
    addBitacora: (id, message) => ApiClient.post(`/avaluos/${id}/bitacora`, { message }),
    updateBitacora: (id, entryId, message) => ApiClient.patch(`/avaluos/${id}/bitacora/${entryId}`, { message }),
    removeBitacora: (id, entryId) => ApiClient.remove(`/avaluos/${id}/bitacora/${entryId}`),
  },

  businesses: {
    list: (params) => ApiClient.get('/businesses', params),
    // Catálogo ligero (id + nombre/etapa) para selects con búsqueda remota.
    options: (params) => Cache.wrap(
      `businesses:options:${JSON.stringify(params || {})}`,
      60000,
      () => ApiClient.get('/businesses/options', params)
    ),
    stages: () => ApiClient.get('/businesses/stages'),
    flow: () => ApiClient.get('/businesses/flow'),
    saveFlow: (stages) => ApiClient.put('/businesses/flow', { stages }),
    byProperty: (propertyId) => ApiClient.get(`/businesses/property/${propertyId}`),
    create: (body) => ApiClient.post('/businesses', body),
    update: (id, body) => ApiClient.put(`/businesses/${id}`, body),
    remove: (id) => ApiClient.remove(`/businesses/${id}`),
    stage: (id, body) => ApiClient.patch(`/businesses/${id}/stage`, body),
    history: (id) => ApiClient.get(`/businesses/${id}/history`),

    // Bitácora / notas visibles del negocio.
    notes: {
      list: (id) => ApiClient.get(`/businesses/${id}/notes`),
      create: (id, body) => ApiClient.post(`/businesses/${id}/notes`, body),
      update: (id, noteId, body) => ApiClient.patch(`/businesses/${id}/notes/${noteId}`, body),
      remove: (id, noteId) => ApiClient.remove(`/businesses/${id}/notes/${noteId}`),
    },
    addNote: (id, body) => ApiClient.post(`/businesses/${id}/notes`, body),
    updateNote: (id, noteId, body) => ApiClient.patch(`/businesses/${id}/notes/${noteId}`, body),
    removeNote: (id, noteId) => ApiClient.remove(`/businesses/${id}/notes/${noteId}`),

    // Checklist operativo del negocio.
    checklist: {
      list: (id) => ApiClient.get(`/businesses/${id}/checklist`).then((res) => (
        (res && res.data) || res || []
      )),
      create: (id, body) => ApiClient.post(`/businesses/${id}/checklist`, body),
      update: (id, itemId, body) => ApiClient.patch(`/businesses/${id}/checklist/${itemId}`, body),
      remove: (id, itemId) => ApiClient.remove(`/businesses/${id}/checklist/${itemId}`),
    },
    addChecklistItem: (id, body) => ApiClient.post(`/businesses/${id}/checklist`, body),
    updateChecklistItem: (id, itemId, body) => ApiClient.patch(`/businesses/${id}/checklist/${itemId}`, body),
    removeChecklistItem: (id, itemId) => ApiClient.remove(`/businesses/${id}/checklist/${itemId}`),

    // Documentos y fotos ligeras del negocio (multipart, campo "file").
    documents: {
      list: (id) => ApiClient.get(`/businesses/${id}/documents`),
      create: (id, fileOrForm, name) => {
        let form = fileOrForm;
        if (!(form instanceof FormData)) {
          form = new FormData();
          if (fileOrForm) form.append('file', fileOrForm);
          if (name) form.append('name', name);
        }
        return ApiClient.postMultipart(`/businesses/${id}/documents`, form);
      },
      remove: (id, docId) => ApiClient.remove(`/businesses/${id}/documents/${docId}`),
      createWithProgress: (id, form, onProgress) => ApiClient.postMultipartProgress(`/businesses/${id}/documents`, form, onProgress),
    },
    uploadDocument: (id, file, name) => {
      const form = new FormData();
      form.append('file', file);
      if (name) form.append('name', name);
      return ApiClient.postMultipart(`/businesses/${id}/documents`, form);
    },
    removeDocument: (id, docId) => ApiClient.remove(`/businesses/${id}/documents/${docId}`),
  },

  appointments: {
    list: (params) => ApiClient.get('/appointments', params),
    get: (id) => ApiClient.get(`/appointments/${id}`),
    create: (body) => ApiClient.post('/appointments', body),
    update: (id, body) => ApiClient.put(`/appointments/${id}`, body),
    remove: (id) => ApiClient.remove(`/appointments/${id}`),
  },

  tasks: {
    list: (params) => ApiClient.get('/tasks', params),
    create: (body) => ApiClient.post('/tasks', body),
    update: (id, body) => ApiClient.put(`/tasks/${id}`, body),
    remove: (id) => ApiClient.remove(`/tasks/${id}`),
    status: (id, body) => ApiClient.patch(`/tasks/${id}/status`, body),
  },

  goals: {
    list: (params) => ApiClient.get('/goals', params),
    create: (body) => ApiClient.post('/goals', body),
    update: (id, body) => ApiClient.put(`/goals/${id}`, body),
    remove: (id) => ApiClient.remove(`/goals/${id}`),
  },

  expenses: {
    list: (params) => ApiClient.get('/expenses', params),
    create: (body) => ApiClient.post('/expenses', body),
    update: (id, body) => ApiClient.put(`/expenses/${id}`, body),
    remove: (id) => ApiClient.remove(`/expenses/${id}`),
    exportCsv: (params) => API.downloadCsv('/expenses/export', 'gastos.csv', params),
  },

  dashboard: {
    summary: () => ApiClient.get('/dashboard/summary'),
    userReport: (userId, params) => ApiClient.get(`/dashboard/user/${userId}`, params),
    executive: () => ApiClient.get('/dashboard/executive'),
  },

  reminders: {
    upcoming: () => ApiClient.get('/reminders'),
  },

  public: {
    properties: (params) => ApiClient.get('/public/properties', params),
    property: (id) => ApiClient.get(`/public/properties/${id}`),
    asesores: (params) => ApiClient.get('/public/asesores', params),
    asesor: (id) => ApiClient.get(`/public/asesores/${id}`),
    asesorProperties: (params) => ApiClient.get('/public/propiedades', params),
    newsletterSubscribe: (body) => ApiClient.post('/public/newsletter', body),
    assistant: (body) => ApiClient.post('/public/assistant', body),
    // Cualquier visitante puede agendar una cita sobre una propiedad (sin login).
    createAppointment: (body) => ApiClient.post('/public/appointments', body),
  },

  // Boletín y campañas de correo. Lo usan administración/gerencia y el panel
  // de soporte (con su propio token, mediante soporteJson).
  newsletter: {
    subscribers: (params) => ApiClient.get('/newsletter/subscribers', params),
    stats: () => ApiClient.get('/newsletter/stats'),
    updateSubscriber: (id, body) => ApiClient.patch(`/newsletter/subscribers/${id}`, body),
    removeSubscriber: (id) => ApiClient.remove(`/newsletter/subscribers/${id}`),
    campaigns: (params) => ApiClient.get('/newsletter/campaigns', params),
    sendCampaign: (body) => ApiClient.post('/newsletter/campaign', body),
    // Suscripción propia del usuario (Bienvenida y Mi perfil).
    me: () => ApiClient.get('/newsletter/me'),
    subscribeMe: (body) => ApiClient.post('/newsletter/me/subscribe', body),
    unsubscribeMe: () => ApiClient.post('/newsletter/me/unsubscribe'),
    mailStatus: () => ApiClient.get('/newsletter/mail-status'),
    sendTestMail: (body) => ApiClient.post('/newsletter/test-mail', body),
    exportCsv: (params) => API.downloadCsv('/newsletter/subscribers/export', 'suscriptores.csv', params),
  },

  prospecting: {
    list: (params) => ApiClient.get('/prospecting', params),
    create: (body) => ApiClient.post('/prospecting', body),
    update: (id, body) => ApiClient.put(`/prospecting/${id}`, body),
    remove: (id) => ApiClient.remove(`/prospecting/${id}`),
    summary: (params) => ApiClient.get('/prospecting/summary', params),
  },

  calendar: {
    // Eventos agregados (citas+tareas+negocios+metas+prospección) en un rango.
    events: (params) => ApiClient.get('/calendar/events', params),
    // Estado de la integración con Google Calendar.
    status: () => ApiClient.get('/calendar/status'),
    // URL de autorización OAuth de Google.
    authUrl: () => ApiClient.get('/calendar/google/auth-url'),
    disconnect: () => ApiClient.post('/calendar/google/disconnect'),
    toggle: (body) => ApiClient.post('/calendar/google/toggle', body),
    sync: (body) => ApiClient.post('/calendar/google/sync', body),
  },

  // Reuniones de equipo publicadas por administración (visibles para todos).
  meetings: {
    list: (params) => ApiClient.get('/meetings', params),
    get: (id) => ApiClient.get(`/meetings/${id}`),
    create: (body) => ApiClient.post('/meetings', body),
    update: (id, body) => ApiClient.put(`/meetings/${id}`, body),
    remove: (id) => ApiClient.remove(`/meetings/${id}`),
  },

  documents: {
    list: (params) => ApiClient.get('/documents', params),
    create: (body) => ApiClient.post('/documents', body),
    update: (id, body) => ApiClient.put(`/documents/${id}`, body),
    remove: (id) => ApiClient.remove(`/documents/${id}`),

    // Sube un archivo y (opcionalmente) crea el registro del documento en un
    // solo paso. `meta` = { name, type, status, client, property, business, observations }.
    upload: (file, meta = {}) => {
      const form = new FormData();
      form.append('file', file);
      Object.entries(meta).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          form.append(key, value);
        }
      });
      return ApiClient.postMultipart('/documents/upload', form);
    },
  },

  formatos: {
    // Formatos compartidos (cualquier archivo): listado, alta y baja.
    listarCompartidos: () => ApiClient.get('/formatos/compartidos'),
    subirCompartido: (name, file) => {
      const form = new FormData();
      form.append('name', name);
      form.append('archivo', file);
      return ApiClient.postMultipart('/formatos/compartidos', form);
    },
    // Cambia el nombre y, opcionalmente, reemplaza el archivo.
    actualizarCompartido: (id, name, file) => {
      const form = new FormData();
      form.append('name', name);
      if (file) form.append('archivo', file);
      return ApiClient.postMultipart(`/formatos/compartidos/${encodeURIComponent(id)}`, form, 'PATCH');
    },
    descargarCompartido: (id) => ApiClient.getBlob(`/formatos/compartidos/${encodeURIComponent(id)}/descargar`),
    eliminarCompartido: (id) => ApiClient.remove(`/formatos/compartidos/${encodeURIComponent(id)}`),
  },

  notifications: {
    list: (params) => ApiClient.get('/notifications', params),
    unreadCount: () => ApiClient.get('/notifications/unread-count'),
    markRead: (id) => ApiClient.patch(`/notifications/${id}/read`),
    // Marca varias como leídas en una sola petición (al abrir el módulo).
    markReadMany: (ids) => ApiClient.post('/notifications/mark-read', { ids }),
    markAllRead: () => ApiClient.post('/notifications/mark-all-read'),
    generate: () => ApiClient.post('/notifications/generate'),
    // Borra todo el historial de avisos de mi cuenta.
    clearAll: () => ApiClient.remove('/notifications/all'),
  },

  activity: {
    list: (params) => ApiClient.get('/activity', params),
    // Borra todo el historial de actividad de mi cuenta.
    clearAll: () => ApiClient.remove('/activity/all'),
    exportCsv: (params) => API.downloadCsv('/activity/export', 'actividad.csv', params),
  },

  interactions: {
    list: (params) => ApiClient.get('/interactions', params),
    create: (body) => ApiClient.post('/interactions', body),
    remove: (id) => ApiClient.remove(`/interactions/${id}`),
  },

  reports: {
    management: (params) => ApiClient.get('/reports/management', params),
    managementCsv: (params) => API.downloadCsv('/reports/management/export', 'reporte-gerencia.csv', params),
    managementExcel: (params) => API.downloadXlsx(
      '/reports/management/export-excel',
      `reporte-gerencia-${new Date().toISOString().slice(0, 10)}.xlsx`,
      params
    ),
  },

  assistant: {
    ask: (payload) => ApiClient.post('/assistant', payload),
  },

  chats: {
    list: (params) => ApiClient.get('/chats', params),
    general: () => ApiClient.get('/chats/general'),
    soporte: () => ApiClient.get('/chats/soporte'),
    get: (id) => ApiClient.get(`/chats/${id}`),
    create: (body) => ApiClient.post('/chats', body),
    sendMessage: (id, body) => ApiClient.post(`/chats/${id}/messages`, body),
    // Borra TODO el historial de mensajes del chat.
    clearMessages: (id) => ApiClient.remove(`/chats/${id}/messages`),
    markRead: (id) => ApiClient.patch(`/chats/${id}/read`),
    unreadCount: () => ApiClient.get('/chats/unread-count'),
  },

  announcements: {
    list: () => ApiClient.get('/announcements'),
    create: (body) => ApiClient.post('/announcements', body),
    markRead: (id) => ApiClient.patch(`/announcements/${id}/read`),
    remove: (id) => ApiClient.remove(`/announcements/${id}`),
    // Borra TODOS los avisos del equipo (solo admin/gerencia).
    clearAll: () => ApiClient.remove('/announcements/all'),
  },

  config: {
    // Estado del mantenimiento (público) y configuración programada.
    mantenimiento: () => ApiClient.get('/config/mantenimiento'),
    setMantenimiento: (body) => ApiClient.post('/config/mantenimiento', body),
    // Versión actual de la app + changelog (público). La usa el módulo de
    // Actualizaciones y el aviso de "nueva versión disponible".
    version: () => ApiClient.get('/config/version'),
    // Banner de lanzamiento programado (fecha, imagen y tiempos).
    releaseBanner: () => ApiClient.get('/config/release-banner'),
  },

  soporte: {
    // El panel de soporte usa su PROPIA sesión (soporte_token), independiente
    // de la sesión normal del CRM (crm_token). Todas las llamadas se hacen
    // con fetch directo + el token de soporte.
    login: (body) =>
      fetch(`${window.AppConfig.API_URL}/soporte/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error((data && data.message) || 'Error de soporte');
        return data;
      }),
    passwordResetRequest: (body) =>
      fetch(`${window.AppConfig.API_URL}/soporte/auth/password-reset/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error((data && data.message) || 'No se pudo enviar el código.');
        return data;
      }),
    passwordResetConfirm: (body) =>
      fetch(`${window.AppConfig.API_URL}/soporte/auth/password-reset/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error((data && data.message) || 'No se pudo cambiar la contraseña.');
        return data;
      }),
    logout: () => soporteJson('/soporte/auth/logout', { method: 'POST' }),
    me: () => soporteJson('/soporte/auth/me'),

    usuarios: (params) => soporteJson(`/soporte/usuarios${qs(params)}`),
    roles: () => soporteJson('/soporte/roles'),
    actualizarUsuario: (id, body) => soporteJson(`/soporte/usuarios/${id}`, { method: 'PUT', body }),
    restablecerPassword: (id, body) => soporteJson(`/soporte/usuarios/${id}/restablecer-password`, { method: 'POST', body }),
    eliminarUsuario: (id) => soporteJson(`/soporte/usuarios/${id}`, { method: 'DELETE' }),
    actividadEquipo: (params) => soporteJson(`/soporte/actividad${qs(params)}`),
    limpiarPush: () => soporteJson('/soporte/push/limpiar', { method: 'POST' }),

    config: () => soporteJson('/soporte/config'),
    guardarConfig: (body) => soporteJson('/soporte/config', { method: 'PUT', body }),

    // Banner de actualización: estado, guardado y carga de imágenes.
    banner: () => soporteJson('/soporte/banner'),
    guardarBanner: (body) => soporteJson('/soporte/banner', { method: 'PUT', body }),
    subirImagenBanner: (file) => soporteUpload('/soporte/banner/imagen', 'imagen', file),

    soporteConfig: () => soporteJson('/soporte/soporte-config'),
    guardarSoporteConfig: (body) => soporteJson('/soporte/soporte-config', { method: 'PUT', body }),

    mantenimiento: () => soporteJson('/soporte/mantenimiento'),
    cambiarMantenimiento: (body) => soporteJson('/soporte/mantenimiento', { method: 'PUT', body }),

    resumen: () => soporteJson('/soporte/resumen'),

    sesiones: (params) => soporteJson(`/soporte/sesiones${qs(params)}`),
    revocarSesion: (id) => soporteJson(`/soporte/sesiones/${id}`, { method: 'DELETE' }),
    revocarSesionesUsuario: (id) => soporteJson(`/soporte/sesiones/usuario/${id}`, { method: 'DELETE' }),

    anuncios: () => soporteJson('/soporte/anuncios'),
    crearAnuncio: (body) => soporteJson('/soporte/anuncios', { method: 'POST', body }),
    eliminarAnuncio: (id) => soporteJson(`/soporte/anuncios/${id}`, { method: 'DELETE' }),
    solicitudesPassword: () => soporteJson('/soporte/anuncios/solicitudes-password'),

    rolesPermisos: () => soporteJson('/soporte/roles-permisos'),

    logs: (params) => soporteJson(`/soporte/logs${qs(params)}`),
    logsErrores: (params) => soporteJson(`/soporte/logs/errors${qs(params)}`),

    // Visor de logs en tiempo real (buffer de sistema/servidor).
    logsSistema: (params) => soporteJson(`/soporte/logs/sistema${qs(params)}`),
    limpiarLogsSistema: () => soporteJson('/soporte/logs/sistema', { method: 'DELETE' }),

    respaldo: () => {
      const token = localStorage.getItem('soporte_token');
      return fetch(`${window.AppConfig.API_URL}/soporte/respaldo`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }).then(async (r) => {
        if (r.status === 401) { localStorage.removeItem('soporte_token'); window.location.replace('index.html'); throw new Error('Sesión de soporte expirada.'); }
        if (!r.ok) throw new Error('Error al generar el respaldo');
        const blob = await r.blob();
        return {
          blob,
          filename: (r.headers.get('Content-Disposition') || '').match(/filename="?([^";]+)"?/)?.[1] || 'respaldo.json',
        };
      });
    },

    // Chat interno: el soporte ve y responde los mensajes del equipo.
    chats: () => soporteJson('/soporte/chat'),
    chatGeneral: () => soporteJson('/soporte/chat/general'),
    crearChat: (body) => soporteJson('/soporte/chat', { method: 'POST', body }),
    verChat: (id) => soporteJson(`/soporte/chat/${id}`),
    enviarMensajeChat: (id, body) => soporteJson(`/soporte/chat/${id}/messages`, { method: 'POST', body }),
    marcarLeidoChat: (id) => soporteJson(`/soporte/chat/${id}/leido`, { method: 'POST' }),

    // Herramientas avanzadas del panel de soporte.
    monitoreo: () => soporteJson('/soporte/monitoreo'),
    diagnostico: () => soporteJson('/soporte/diagnostico'),
    notificarMasivo: (body) => soporteJson('/soporte/notificaciones-masivas', { method: 'POST', body }),
    auditoriaUsuario: (id, params) => soporteJson(`/soporte/usuarios/${id}/auditoria${qs(params)}`),
    accionMasiva: (body) => soporteJson('/soporte/acciones-masivas', { method: 'POST', body }),
    newsletter: (params) => soporteJson(`/soporte/newsletter${qs(params)}`),
    eliminarSuscriptor: (id) => soporteJson(`/soporte/newsletter/${id}`, { method: 'DELETE' }),
    newsletterList: (params) => soporteJson(`/newsletter/subscribers${qs(params)}`),
    newsletterStats: () => soporteJson('/newsletter/stats'),
    newsletterUpdate: (id, body) => soporteJson(`/newsletter/subscribers/${id}`, { method: 'PATCH', body }),
    newsletterWelcome: (id) => soporteJson(`/soporte/newsletter/${id}/bienvenida`, { method: 'POST' }),
    newsletterRemove: (id) => soporteJson(`/newsletter/subscribers/${id}`, { method: 'DELETE' }),
    newsletterCampaigns: (params) => soporteJson(`/newsletter/campaigns${qs(params)}`),
    newsletterSend: (body) => soporteJson('/newsletter/campaign', { method: 'POST', body }),
    newsletterExport: (params) => soporteBlob(`/newsletter/subscribers/export${qs(params)}`),

    // Encuestas de satisfacción FV DIGITAL HMO respondidas por los usuarios.
    encuestas: (params) => soporteJson(`/soporte/encuestas${qs(params)}`),
    eliminarEncuesta: (id) => soporteJson(`/soporte/encuestas/${id}`, { method: 'DELETE' }),
    encuestasUsuarios: (params) => soporteJson(`/soporte/encuestas/usuarios${qs(params)}`),
    reiniciarEncuestaUsuario: (id) => soporteJson(`/soporte/encuestas/usuarios/${id}/reiniciar`, { method: 'POST' }),

    // Relanza el aviso de nueva versión (push + aviso dentro de la app).
    notificarVersion: () => soporteJson('/soporte/version/notificar', { method: 'POST' }),

    // Correo saliente: el SUPERADMIN configura el proveedor HTTPS desde el
    // panel (sin entrar a Render) y comprueba la entrega con un correo real.
    correoEstado: () => soporteJson('/soporte/correo'),
    guardarCorreo: (body) => soporteJson('/soporte/correo', { method: 'PUT', body }),
    eliminarCorreo: () => soporteJson('/soporte/correo', { method: 'DELETE' }),
    probarCorreo: (body) => soporteJson('/soporte/correo/probar', { method: 'POST', body }),

    // Solicitudes de creación de usuario que llegan desde el login público.
    // Se usan los mismos endpoints del CRM (el token de soporte es SUPERADMIN).
    solicitudesUsuario: (params) => soporteJson(`/user-requests${qs(params)}`),
    atenderSolicitud: (id, body) => soporteJson(`/user-requests/${id}`, { method: 'PATCH', body }),
    eliminarSolicitud: (id) => soporteJson(`/user-requests/${id}`, { method: 'DELETE' }),
    crearUsuarioSoporte: (body) => soporteJson('/users', { method: 'POST', body }),
  },
};

function qs(params) {
  const q = Object.entries(params || {})
    .filter(([, v]) => v !== '' && v !== null && v !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return q ? `?${q}` : '';
}

function soporteBlob(path) {
  const token = localStorage.getItem('soporte_token');
  return fetch(`${window.AppConfig.API_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }).then(async (r) => {
    if (r.status === 401) {
      localStorage.removeItem('soporte_token');
      localStorage.removeItem('soporte_user');
      window.location.replace('index.html');
      throw new Error('Tu sesión de soporte expiró. Inicia sesión nuevamente.');
    }
    if (!r.ok) throw new Error('No se pudo descargar el archivo.');
    return r.blob();
  });
}

function soporteJson(path, options = {}) {
  const token = localStorage.getItem('soporte_token');
  const config = {
    method: options.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  };
  if (token) config.headers.Authorization = `Bearer ${token}`;
  if (options.body !== undefined) config.body = JSON.stringify(options.body);
  return fetch(`${window.AppConfig.API_URL}${path}`, config).then(async (r) => {
    let data = null;
    try { data = await r.json(); } catch (e) { /* ignore */ }
    if (r.status === 401) {
      localStorage.removeItem('soporte_token');
      localStorage.removeItem('soporte_user');
      window.location.replace('index.html');
      throw new Error('Tu sesión de soporte expiró. Inicia sesión nuevamente.');
    }
    if (!r.ok) throw new Error((data && data.message) || `Error ${r.status}`);
    return data && data.data !== undefined ? data.data : data;
  });
}

function soporteUpload(path, field, file) {
  const token = localStorage.getItem('soporte_token');
  const form = new FormData();
  form.append(field, file);
  return fetch(`${window.AppConfig.API_URL}${path}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  }).then(async (r) => {
    let data = null;
    try { data = await r.json(); } catch (e) { /* ignore */ }
    if (r.status === 401) {
      localStorage.removeItem('soporte_token');
      localStorage.removeItem('soporte_user');
      window.location.replace('index.html');
      throw new Error('Tu sesión de soporte expiró. Inicia sesión nuevamente.');
    }
    if (!r.ok) throw new Error((data && data.message) || `Error ${r.status}`);
    return data && data.data !== undefined ? data.data : data;
  });
}
