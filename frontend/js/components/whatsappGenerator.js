'use strict';

// Compartir una propiedad. Abre un modal para elegir el cliente/teléfono
// (opcional) y genera un PDF real con:
//   · Portada destacada (primera foto del editor de fotos).
//   · Descripción completa respetando los saltos de línea.
//   · Ubicación y datos clave de la propiedad.
//   · Datos de contacto del asesor que COMPARTE (usuario activo del CRM),
//     nunca los del creador original de la ficha.
//
// Flujo: ver propiedad → Compartir → Crear PDF → el asesor elige dónde
// compartirlo (menú del sistema, descarga directa o chat de WhatsApp).
// El mensaje de texto ya NO incluye el "valor ticket": ese dato es interno.
window.WhatsAppGenerator = (() => {
  // Enlace oficial de la inmobiliaria. Las fichas compartidas nunca llevan un
  // enlace directo a la propiedad: siempre se invita al sitio principal.
  const SITE_URL = 'https://inmobles.com';

  const TYPE_LABELS = {
    casa: 'Casa',
    departamento: 'Departamento',
    local: 'Local',
    bodega: 'Bodega',
    rancho: 'Rancho',
    terreno: 'Terreno',
    playa: 'Playa',
    otro: 'Otro',
  };

  function digits(value) {
    return String(value || '').replace(/\D/g, '');
  }

  // Número listo para wa.me: dígitos + lada del país (52) una sola vez.
  // Format es un const global de <script> clásico; se usa el global lexical
  // con guarda typeof (window.Format también existe desde format.js).
  function waDigits(value) {
    if (typeof Format !== 'undefined' && Format.waNumber) return Format.waNumber(value);
    return digits(value);
  }

  // Los clientes pueden llegar con campos canónicos (nombre/telefono) o con
  // los virtuals name/phone del API; se aceptan ambos.
  function clientPhone(c) {
    return (c && (c.phone || c.telefono)) || '';
  }

  function clientName(c) {
    return (c && (c.name || c.nombre)) || 'Cliente';
  }

  function descripcion(prop) {
    if (!prop) return 'La propiedad';
    const type = TYPE_LABELS[prop.type] || prop.type || 'Propiedad';
    const op = prop.operationType ? ` en ${prop.operationType}` : '';
    const place = [prop.zone, prop.city, prop.state].filter(Boolean).join(', ');
    return `${type}${op}${place ? ` en ${place}` : ''}`;
  }

  function caracteristicas(prop) {
    const c = prop && prop.characteristics;
    if (!c) return [];
    if (Array.isArray(c)) {
      return c
        .map((item) => {
          if (item && typeof item === 'object') {
            return item.name && item.value ? `${item.name}: ${item.value}` : item.value || item.name || '';
          }
          return String(item);
        })
        .filter(Boolean);
    }
    return [String(c)];
  }

  // Texto corto que acompaña al PDF en el chat (sin valor ticket: dato interno).
  function textoMensaje(prop, asesor) {
    const lines = [
      'Hola, te comparto esta propiedad que creo que te puede interesar:',
      '',
      `${descripcion(prop)}`,
    ];
    if (prop && prop.price) lines.push(`Precio: ${typeof Format !== 'undefined' && Format.currency ? Format.currency(prop.price) : prop.price}`);
    const chars = caracteristicas(prop);
    if (chars.length) lines.push(`Características: ${chars.join(', ')}`);
    const place = [prop.zone, prop.city, prop.state].filter(Boolean).join(', ');
    if (place) lines.push(`Ubicación: ${place}`);
    lines.push('', 'Te envío el detalle en el archivo adjunto 📄');
    lines.push(`Visita nuestro sitio: ${SITE_URL}`);
    if (asesor && (asesor.name || asesor.phone)) {
      lines.push('');
      lines.push('Para más información puedes contactarme:');
      if (asesor.name) lines.push(`Asesor: ${asesor.name}`);
      if (asesor.phone) lines.push(`Tel / WhatsApp: ${asesor.phone}`);
      if (asesor.email) lines.push(`Correo: ${asesor.email}`);
    }
    return lines.join('\n');
  }

  function currentUser() {
    return (window.ApiClient && ApiClient.getStoredUser()) || {};
  }

  // Clientes con teléfono, cargados bajo demanda si la página no los pasó.
  async function loadClients(clients) {
    if (Array.isArray(clients) && clients.length) return clients;
    try {
      const res = await API.clients.list({ limit: 100 });
      return (res && res.data) || [];
    } catch (e) {
      return [];
    }
  }

  /**
   * Abre el modal de compartir. Recibe:
   *   · property  — objeto Property (o item de inventario poblado)
   *   · clients   — lista opcional de clientes (si no, se carga)
   *   · asesor    — opcional {name, phone, email}; por defecto el usuario ACTIVO
   */
  async function open({ property, clients = [], asesor = null }) {
    const prop = property || {};
    // El contacto que viaja en el PDF y el mensaje es SIEMPRE quien comparte.
    const me = currentUser();
    const contact = asesor || {
      name: me.name || '',
      phone: me.phone || '',
      email: me.email || '',
      // ID del usuario del CRM que comparte: se imprime en el PDF para saber
      // quién envió la ficha.
      id: me._id || me.id || '',
    };

    const list = await loadClients(clients);
    const conTelefono = (list || []).filter((c) => c && digits(clientPhone(c)));

    // El value ya va normalizado con lada (52 + 10 dígitos): así el enlace de
    // WhatsApp nunca sale con el número local "desnudo", que era lo que hacía
    // que WhatsApp marcara el número como inexistente.
    const clientOptions = conTelefono.length
      ? conTelefono
        .map((c) => `<option value="${UI.escapeHtml(waDigits(clientPhone(c)))}">${UI.escapeHtml(clientName(c))} — ${UI.escapeHtml(clientPhone(c))}</option>`)
        .join('')
      : '<option value="">No hay clientes con teléfono registrado</option>';

    const body = `
      <div style="display:grid;gap:14px;">
        <div class="stage-notice">
          📄 Se generará un <strong>PDF con fotos, descripción y tus datos de contacto</strong>.
          Al crearlo podrás elegir por dónde compartirlo (WhatsApp, correo u otra app).
        </div>
        <div>
          <label style="display:block;font-size:13px;font-weight:600;margin-bottom:6px;">Selecciona un cliente (opcional)</label>
          <select class="form-control" data-wa-client>
            <option value="">— Sin cliente / captura el número —</option>
            ${clientOptions}
          </select>
        </div>
        <div>
          <label style="display:block;font-size:13px;font-weight:600;margin-bottom:6px;">Número de WhatsApp (opcional)</label>
          <input class="form-control" data-wa-phone type="tel" placeholder="Ej. 662 123 4567 o +52 662 123 4567" autocomplete="off">
          <small class="text-muted" style="display:block;margin-top:4px;font-size:12px;">Si capturas solo los 10 dígitos, se agrega automáticamente la lada +52.</small>
        </div>
        <div>
          <label style="display:block;font-size:13px;font-weight:600;margin-bottom:6px;">Mensaje que acompaña al PDF</label>
          <textarea class="form-control" data-wa-text rows="7" readonly></textarea>
        </div>
        <div data-wa-result style="display:none;gap:10px;">
          <div class="stage-notice" data-wa-result-info></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary" type="button" data-wa-share>Compartir PDF</button>
            <button class="btn btn-secondary" type="button" data-wa-download>Descargar PDF</button>
            <a class="btn btn-secondary" data-wa-preview target="_blank" rel="noopener">Abrir PDF</a>
            <button class="btn btn-success" type="button" data-wa-send>Enviar por WhatsApp</button>
          </div>
          <small class="text-muted" style="font-size:12px;">
            En celular, "Compartir PDF" o "Enviar por WhatsApp" abren el menú del sistema para elegir WhatsApp y <strong>adjuntar el PDF</strong>.
            En computadora se descarga el PDF para adjuntarlo manualmente: los enlaces de WhatsApp solo envían texto.
          </small>
        </div>
      </div>
    `;

    const modal = UI.openModal({
      title: `Compartir propiedad — ${descripcion(prop)}`,
      body,
      footer: `
        <button class="btn btn-secondary" type="button" data-wa-cancel>Cancelar</button>
        <button class="btn btn-primary" type="button" data-wa-pdf>Crear PDF</button>
      `,
      size: 680,
      // Se abre encima del detalle (propiedad/negocio) para regresar a él al cerrar.
      stack: true,
    });

    const overlay = modal.bodyEl ? modal.bodyEl.closest('#modal-overlay') : null;
    if (!overlay) return;

    const textArea = overlay.querySelector('[data-wa-text]');
    const phoneInput = overlay.querySelector('[data-wa-phone]');
    const clientSel = overlay.querySelector('[data-wa-client]');
    const pdfBtn = overlay.querySelector('[data-wa-pdf]');
    const resultBox = overlay.querySelector('[data-wa-result]');
    const resultInfo = overlay.querySelector('[data-wa-result-info]');
    const shareBtn = overlay.querySelector('[data-wa-share]');
    const downloadBtn = overlay.querySelector('[data-wa-download]');
    const previewLink = overlay.querySelector('[data-wa-preview]');
    const sendBtn = overlay.querySelector('[data-wa-send]');
    const cancelBtn = overlay.querySelector('[data-wa-cancel]');

    let lastPdf = null;
    let previewUrl = null;

    const phoneNumber = () => {
      // El campo manual manda: al elegir un cliente se autocompleta con su
      // número normalizado, y si el asesor lo corrige, se usa esa corrección.
      const raw = (phoneInput && phoneInput.value) || (clientSel && clientSel.value) || '';
      return waDigits(raw);
    };

    const cleanup = () => {
      if (previewUrl) {
        try { URL.revokeObjectURL(previewUrl); } catch (e) { /* noop */ }
        previewUrl = null;
      }
    };

    const refresh = () => {
      if (textArea) textArea.value = textoMensaje(prop, contact);
    };

    const showResult = (pdf) => {
      lastPdf = pdf;
      cleanup();
      previewUrl = URL.createObjectURL(pdf.blob);
      if (previewLink) previewLink.href = previewUrl;
      if (resultBox) {
        resultBox.style.display = 'grid';
        try { resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { /* noop */ }
      }
      const used = pdf.photosUsed || 0;
      const total = pdf.photosTotal || 0;
      if (resultInfo) {
        const fotos = total > 0 && used === 0
          ? ' Sin fotos: no se pudieron cargar (si son HEIC, súbelas en JPG/PNG).'
          : used > 0
            ? ` Con ${used} foto${used === 1 ? '' : 's'}.`
            : '';
        resultInfo.innerHTML = `✅ <strong>PDF listo:</strong> ${UI.escapeHtml(pdf.filename || 'propiedad.pdf')}${UI.escapeHtml(fotos)}`;
      }
    };

    // Descarga directa (sin pasar por el menú del sistema).
    const downloadPdf = (silent = false) => {
      if (!lastPdf || !lastPdf.blob) return;
      const url = URL.createObjectURL(lastPdf.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = lastPdf.filename || 'propiedad.pdf';
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => {
        try { URL.revokeObjectURL(url); } catch (e) { /* noop */ }
      }, 4000);
      if (!silent) UI.toast('PDF descargado. Adjúntalo en WhatsApp, correo u otra app.', 'success');
    };

    // Comparte con el menú del sistema; si el navegador no puede, descarga.
    const sharePdf = async () => {
      if (!lastPdf) return;
      const msg = textoMensaje(prop, contact);
      const result = await PropertyPdf.share(lastPdf, phoneNumber(), msg);
      if (result === 'shared') {
        UI.toast('PDF compartido.', 'success');
        cleanup();
        modal.close();
      } else if (result === 'cancelled') {
        UI.toast('No se compartió. Puedes intentarlo de nuevo o descargar el PDF.', 'info');
      } else if (result === 'downloaded') {
        UI.toast('PDF descargado. Elige WhatsApp, correo u otra app para enviarlo.', 'success');
      } else {
        UI.toast('No se pudo compartir el PDF. Usa "Descargar PDF".', 'error');
      }
    };

    // OJO: wa.me?text=... SOLO envía texto, nunca puede adjuntar un archivo.
    // Por eso en celular se usa navigator.share({ files }), que abre la hoja
    // de compartir del sistema: al elegir WhatsApp SÍ va el PDF adjunto.
    const sendWhatsApp = async () => {
      const num = phoneNumber();
      if (!num) {
        UI.toast('Selecciona un cliente o captura un número de WhatsApp', 'warning');
        return;
      }
      if (!lastPdf || !lastPdf.blob) {
        UI.toast('Primero genera el PDF con el botón "Crear PDF".', 'warning');
        return;
      }
      const msg = textoMensaje(prop, contact);

      let canAttach = false;
      try {
        if (typeof File !== 'undefined' && navigator.share && navigator.canShare) {
          const file = new File([lastPdf.blob], lastPdf.filename || 'propiedad.pdf', { type: 'application/pdf' });
          canAttach = Boolean(navigator.canShare({ files: [file] }));
        }
      } catch (e) {
        canAttach = false;
      }

      if (canAttach) {
        try {
          const result = await PropertyPdf.share(lastPdf, num, msg);
          if (result === 'shared') {
            UI.toast('PDF y mensaje enviados por WhatsApp.', 'success');
            cleanup();
            modal.close();
            return;
          }
          if (result === 'cancelled') {
            UI.toast('No se envió. Puedes intentarlo de nuevo.', 'info');
            return;
          }
          if (result === 'downloaded') {
            UI.toast('PDF descargado. Adjúntalo en WhatsApp para enviarlo.', 'success');
            return;
          }
        } catch (e) {
          // Si compartir falla, se cae al respaldo de abajo.
        }
      }

      // Respaldo de escritorio / navegadores sin compartir archivos: se
      // descarga el PDF y se abre el chat con el mensaje; el asesor adjunta el
      // archivo descargado (WhatsApp Web no permite adjuntarlo desde un link).
      downloadPdf(true);
      try {
        window.open(`https://wa.me/${num}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
        UI.toast('PDF descargado: adjúntalo en WhatsApp antes de enviar el mensaje.', 'info');
      } catch (e) {
        UI.toast('No se pudo abrir WhatsApp. El PDF quedó descargado para adjuntarlo.', 'error');
      }
    };

    if (clientSel) clientSel.addEventListener('change', () => {
      // Refleja el número normalizado (con lada) en el campo manual para que
      // el asesor vea exactamente qué número se usará al enviar.
      if (phoneInput) phoneInput.value = clientSel.value ? `+${clientSel.value}` : '';
      refresh();
    });
    if (phoneInput) phoneInput.addEventListener('input', refresh);
    if (cancelBtn) cancelBtn.addEventListener('click', () => { cleanup(); modal.close(); });
    if (shareBtn) shareBtn.addEventListener('click', sharePdf);
    if (downloadBtn) downloadBtn.addEventListener('click', () => downloadPdf());
    if (sendBtn) sendBtn.addEventListener('click', sendWhatsApp);
    refresh();

    if (pdfBtn) {
      pdfBtn.addEventListener('click', async () => {
        pdfBtn.disabled = true;
        pdfBtn.textContent = 'Generando PDF…';
        try {
          const pdf = await PropertyPdf.build({ property: prop, asesor: contact });
          showResult(pdf);
          UI.toast('PDF creado. Elige cómo compartirlo.', 'success');
        } catch (error) {
          UI.toast(error.message || 'No se pudo generar el PDF', 'error');
        } finally {
          pdfBtn.disabled = false;
          pdfBtn.textContent = 'Crear PDF de nuevo';
        }
      });
    }
  }

  return { open };
})();
