'use strict';

window.Pages = window.Pages || {};

window.Pages.avaluo = {
  title: 'Avalúo',

  async render(container) {
    const user = ApiClient.getStoredUser() || {};
    const roleCode = String((user.role && (user.role.code || user.role)) || '');
    const permissions = (user.role && Array.isArray(user.role.permissions)) ? user.role.permissions : [];
    // Asesores: solo consulta. Administración, gerencia, asistencia y escrituración: CRUD completo.
    const canManage = ['admin', 'direccion', 'gerencia', 'superadmin', 'asistencia', 'escrituracion'].includes(roleCode)
      || permissions.includes('appraisals_manage');

    // Llega desde el botón "Avalúo" de la lista de negocios: la propiedad y el negocio.
    const prefill = (() => {
      try {
        const raw = sessionStorage.getItem('avaluoPropiedad');
        sessionStorage.removeItem('avaluoPropiedad');
        return raw ? JSON.parse(raw) : null;
      } catch (error) {
        return null;
      }
    })();

    let properties = [];
    try {
      const res = await API.properties.list({ limit: 100 });
      properties = res.data || [];
    } catch (error) {
      // sin opciones
    }
    if (prefill && prefill.propertyId && !properties.some((p) => String(p._id) === String(prefill.propertyId))) {
      try {
        const res = await ApiClient.get(`/properties/${prefill.propertyId}`);
        if (res && res.data) properties.unshift(res.data);
      } catch (error) {
        // la propiedad no está disponible: se captura sin preseleccionar
      }
    }
    const propertyOptions = UI.sortByLabel(properties, UI.propertyOptionLabel)
      .map((p) => ({ value: p._id, label: UI.propertyOptionLabel(p) }));

    const fmtDate = (value) => (value ? Format.date(value) : '—');
    const numberOrEmpty = (value) => (value || value === 0 ? value : '');

    const fields = [
      {
        name: 'property', label: 'Propiedad', type: 'select', required: true, sinOtros: true, search: true,
        searchSource: UI.remoteSources.property,
        options: [{ value: '', label: '— Selecciona la propiedad —' }, ...propertyOptions],
        value: (r) => (r.property ? (r.property._id || r.property) : ''),
      },
      { name: 'appraisalDate', label: 'Fecha de avalúo', type: 'date', required: true, value: (r) => (r.appraisalDate ? Format.toDateInput(r.appraisalDate) : '') },
      { name: 'appraiser', label: 'Valuador', type: 'text', required: true, value: (r) => r.appraiser || '' },
      { name: 'appraiserCP', label: 'Código postal del valuador', type: 'text', placeholder: '5 dígitos', value: (r) => r.appraiserCP || '' },
      { name: 'constructionM2', label: 'm² de construcción', type: 'number', value: (r) => numberOrEmpty(r.constructionM2) },
      { name: 'landM2', label: 'm² de terreno', type: 'number', value: (r) => numberOrEmpty(r.landM2) },
      { name: 'concludedValue', label: 'Valor concluido', type: 'money', value: (r) => numberOrEmpty(r.concludedValue) },
      { name: 'notes', label: 'Observaciones', type: 'textarea', full: true, value: (r) => r.notes || '' },
    ];

    // ApiClient.unwrap ya quita el envoltorio {data}: el get devuelve el avalúo y
    // las listas (checklist, bitácora) llegan como arreglo directo.
    const payload = (res) => (res && res.data !== undefined ? res.data : res);

    const fmtDateTime = (value) => (value ? Format.dateTime(value) : '—');
    const appraisalPropertyLabel = (item) => (item && item.property ? UI.propertyOptionLabel(item.property) : '—');
    const bitacoraEntryKind = (entry) => {
      const action = String((entry && entry.action) || 'nota');
      if (action === 'creacion') return 'Creación';
      if (action === 'actualizacion') return 'Actualización';
      if (action === 'nota') return 'Nota';
      return action.charAt(0).toUpperCase() + action.slice(1);
    };

    // Vista limpia de impresión / guardado como PDF con el mismo diseño que
    // la bitácora de negocios: datos del avalúo, checklist e historial.
    // Se imprime desde la misma página (iframe oculto): abrir otra pestaña
    // sacaba al usuario de la PWA en el celular.
    async function printBitacora(recordId) {
      try {
        const item = payload(await API.avaluos.get(recordId));
        if (!item) throw new Error('No se encontró el avalúo.');
        const checklist = Array.isArray(item.checklist) ? item.checklist : [];
        const entries = (Array.isArray(item.bitacora) ? item.bitacora : [])
          .slice()
          .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
        const hechos = checklist.filter((c) => c.done).length;
        const fmt = (value) => (value ? new Date(value).toLocaleString('es-MX', { timeZone: 'America/Hermosillo', dateStyle: 'medium', timeStyle: 'short' }) : '—');
        const propertyLine = appraisalPropertyLabel(item);

        const result = await UI.bitacoraPdf({
          title: 'Bitácora del avalúo',
          subtitle: `Generada el ${new Date().toLocaleString('es-MX', { timeZone: 'America/Hermosillo' })}`,
          meta: [
            ['Propiedad', propertyLine],
            ['Fecha de avalúo', fmtDate(item.appraisalDate)],
            ['Valuador', item.appraiser || '—'],
            ['C.P. del valuador', item.appraiserCP || '—'],
            ['m² de construcción', item.constructionM2 || 0],
            ['m² de terreno', item.landM2 || 0],
            ['Valor concluido', Format.currency(item.concludedValue)],
            ['Observaciones', item.notes || '—'],
          ],
          checklistTitle: `Checklist (${hechos} de ${checklist.length} completados)`,
          checklist: checklist.map((c) => ({
            done: Boolean(c.done),
            text: c.text || '',
            section: '',
          })),
          emptyChecklist: 'Este avalúo no tiene checklist.',
          eventsTitle: `Historial cronológico (${entries.length})`,
          events: entries.map((entry) => ({
            date: fmt(entry.createdAt),
            kind: bitacoraEntryKind(entry),
            title: '',
            text: entry.message || '',
            by: entry.userName || 'Sistema',
          })),
          emptyEvents: 'No hay registros en la bitácora.',
          filenameBase: `bitacora-avaluo-${propertyLine}`,
        });
        if (result === 'cancelled') UI.toast('PDF generado, pero no se guardó.', 'info');
        else if (result === 'failed') UI.toast('No se pudo entregar el PDF. Intenta de nuevo.', 'error');
        else UI.toast(result === 'shared' ? 'PDF listo para guardar o compartir.' : 'PDF descargado.', 'success');
      } catch (error) {
        UI.toast(error.message || 'No se pudo preparar la bitácora.', 'error');
      }
    }

    function openBitacoraModal(recordId) {
      const modal = UI.openModal({
        title: 'Bitácora del avalúo',
        body: `
          <div style="display:flex;justify-content:flex-end;margin-bottom:10px;">
            <button class="btn btn-secondary btn-sm" type="button" data-print-bitacora>&#128424;&nbsp; Imprimir / Guardar PDF</button>
          </div>
          <div id="avaluo-bitacora-container"><div class="loading">Cargando bitácora...</div></div>`,
        size: 640,
        stack: true,
      });

      const printBtn = modal.bodyEl.querySelector('[data-print-bitacora]');
      if (printBtn) printBtn.addEventListener('click', () => printBitacora(recordId));

      const containerEl = () => modal.bodyEl.querySelector('#avaluo-bitacora-container');

      function render(item) {
        const el = containerEl();
        if (!el) return;
        const entries = (Array.isArray(item.bitacora) ? item.bitacora : [])
          .slice()
          .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        el.innerHTML = `
          <p class="text-muted" style="margin:0 0 12px;font-size:13px;">
            ${UI.escapeHtml(appraisalPropertyLabel(item))} · Valuador: ${UI.escapeHtml(item.appraiser || '—')}
          </p>
          ${canManage ? `
            <form data-add-bitacora style="margin-bottom:16px;display:flex;gap:8px;">
              <input type="text" class="form-control" name="message" maxlength="500" placeholder="Escribe una nueva nota..." required />
              <button class="btn btn-primary" type="submit">Agregar</button>
            </form>` : ''}
          <div style="max-height:420px;overflow-y:auto;padding-right:4px;">
            ${entries.length ? entries.map((entry) => {
              const id = String(entry._id || '');
              return `
                <div data-bitacora-card="${UI.escapeHtml(id)}" style="padding:10px;margin-bottom:8px;border:1px solid var(--border-color,#e2e8f0);border-radius:6px;background:var(--bg-card,#fff);">
                  <div data-bitacora-view>
                    <div style="font-size:10px;font-weight:700;letter-spacing:.04em;color:var(--text-muted);margin-bottom:3px;">${UI.escapeHtml(bitacoraEntryKind(entry))}</div>
                    <div style="font-size:13px;margin-bottom:4px;white-space:pre-wrap;overflow-wrap:anywhere;">${UI.escapeHtml(entry.message || '')}</div>
                    <div class="text-muted" style="font-size:11px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                      <span>${UI.escapeHtml(entry.userName || 'Sistema')} · ${fmtDateTime(entry.createdAt)}</span>
                    </div>
                  </div>
                </div>`;
            }).join('') : '<p class="text-muted">No hay registros en la bitácora.</p>'}
          </div>`;

        const addForm = el.querySelector('[data-add-bitacora]');
        if (addForm) {
          addForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const values = UI.collectForm(addForm);
            const message = String(values.message || '').trim();
            if (!message) return;
            try {
              await API.avaluos.addBitacora(recordId, message);
              UI.toast('Nota agregada', 'success');
              await load();
            } catch (error) {
              UI.toast(error.message, 'error');
            }
          });
        }
      }

      async function load() {
        const el = containerEl();
        if (!el) return;
        try {
          const res = await API.avaluos.get(recordId);
          const item = payload(res);
          if (!item) throw new Error('No se encontró el avalúo.');
          render(item);
        } catch (error) {
          el.innerHTML = UI.errorAlert(error.message);
        }
      }

      load();
    }

    function openChecklistModal(recordId) {
      const modal = UI.openModal({
        title: 'Checklist del avalúo',
        body: '<div id="avaluo-checklist-container"><div class="loading">Cargando checklist...</div></div>',
        size: 600,
        stack: true,
      });

      const containerEl = () => modal.bodyEl.querySelector('#avaluo-checklist-container');

      const saveChecklist = async (checklist) => {
        const res = await API.avaluos.saveChecklist(recordId, checklist.map((c) => ({
          _id: c._id, text: c.text, done: c.done, createdBy: c.createdBy || null,
        })));
        return payload(res) || [];
      };

      function render(item) {
        const el = containerEl();
        if (!el) return;
        const checklist = Array.isArray(item.checklist) ? item.checklist : [];
        item.checklist = checklist;
        const hechos = checklist.filter((c) => c.done).length;
        el.innerHTML = `
          <p class="text-muted" style="margin:0 0 10px;font-size:13px;">
            ${UI.escapeHtml(appraisalPropertyLabel(item))} · Valuador: ${UI.escapeHtml(item.appraiser || '—')}
          </p>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;font-size:13px;">
            <span class="text-muted">Avance</span>
            <strong>${hechos} de ${checklist.length}</strong>
          </div>
          ${canManage ? `
            <form data-add-check style="margin-bottom:16px;display:flex;flex-wrap:wrap;gap:8px;">
              <input type="text" class="form-control" name="text" maxlength="240" placeholder="Nuevo pendiente..." required style="flex:1 1 180px;min-width:0;" />
              <button class="btn btn-primary" type="submit">Agregar</button>
            </form>` : ''}
          <div style="max-height:60vh;overflow-y:auto;padding-right:4px;">
            ${checklist.length ? checklist.map((c, i) => `
              <div data-check-row="${i}" style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);flex-wrap:wrap;">
                <input type="checkbox" data-check="${i}" ${c.done ? 'checked' : ''} ${canManage ? '' : 'disabled'} />
                <span data-check-text="${i}" style="flex:1;min-width:150px;overflow-wrap:anywhere;${c.done ? 'text-decoration:line-through;opacity:.6;' : ''}">${UI.escapeHtml(c.text)}</span>
                <input class="form-control" data-check-input="${i}" value="${UI.escapeHtml(c.text)}" maxlength="240" style="display:none;flex:1;min-width:150px;" />
                ${canManage ? `
                  <span style="display:flex;gap:6px;flex-shrink:0;">
                    <button class="btn btn-secondary btn-sm" type="button" data-edit-check="${i}">Editar</button>
                    <button class="btn btn-primary btn-sm" type="button" data-save-check="${i}" style="display:none;">Guardar</button>
                    <button class="btn btn-secondary btn-sm" type="button" data-cancel-check="${i}" style="display:none;">Cancelar</button>
                    <button class="btn btn-danger btn-sm" type="button" data-del-check="${i}">Quitar</button>
                  </span>` : ''}
              </div>`).join('') : '<p class="text-muted">No hay elementos en el checklist.</p>'}
          </div>`;

        const addForm = el.querySelector('[data-add-check]');
        if (addForm) {
          addForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const values = UI.collectForm(addForm);
            const text = String(values.text || '').trim();
            if (!text) return;
            try {
              item.checklist = await saveChecklist(item.checklist.concat([{ text, done: false }]));
              render(item);
            } catch (error) {
              UI.toast(error.message, 'error');
            }
          });
        }

        el.querySelectorAll('[data-check]').forEach((checkbox) => {
          checkbox.addEventListener('change', async () => {
            const index = Number(checkbox.dataset.check);
            const next = item.checklist.map((c, i) => (i === index ? { ...c, done: checkbox.checked } : c));
            try {
              item.checklist = await saveChecklist(next);
              render(item);
            } catch (error) {
              checkbox.checked = !checkbox.checked;
              UI.toast(error.message, 'error');
            }
          });
        });

        el.querySelectorAll('[data-edit-check]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const row = btn.closest('[data-check-row]');
            if (!row) return;
            const text = row.querySelector('[data-check-text]');
            const input = row.querySelector('[data-check-input]');
            if (text) text.style.display = 'none';
            if (input) {
              input.style.display = '';
              input.focus();
              input.setSelectionRange(input.value.length, input.value.length);
            }
            const editBtn = row.querySelector('[data-edit-check]');
            const saveBtn = row.querySelector('[data-save-check]');
            const cancelBtn = row.querySelector('[data-cancel-check]');
            const delBtn = row.querySelector('[data-del-check]');
            if (editBtn) editBtn.style.display = 'none';
            if (saveBtn) saveBtn.style.display = '';
            if (cancelBtn) cancelBtn.style.display = '';
            if (delBtn) delBtn.style.display = 'none';
          });
        });

        el.querySelectorAll('[data-cancel-check]').forEach((btn) => {
          btn.addEventListener('click', () => render(item));
        });

        el.querySelectorAll('[data-save-check]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const row = btn.closest('[data-check-row]');
            const input = row ? row.querySelector('[data-check-input]') : null;
            const text = String((input && input.value) || '').trim();
            if (!text) {
              UI.toast('Escribe el pendiente.', 'warning');
              return;
            }
            const index = Number(btn.dataset.saveCheck);
            const next = item.checklist.map((c, i) => (i === index ? { ...c, text } : c));
            try {
              item.checklist = await saveChecklist(next);
              render(item);
            } catch (error) {
              UI.toast(error.message, 'error');
            }
          });
        });

        el.querySelectorAll('[data-del-check]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const index = Number(btn.dataset.delCheck);
            if (!confirm('¿Quitar este pendiente del checklist?')) return;
            try {
              item.checklist = await saveChecklist(item.checklist.filter((c, i) => i !== index));
              render(item);
            } catch (error) {
              UI.toast(error.message, 'error');
            }
          });
        });
      }

      async function load() {
        const el = containerEl();
        if (!el) return;
        try {
          const res = await API.avaluos.get(recordId);
          const item = payload(res);
          if (!item) throw new Error('No se encontró el avalúo.');
          render(item);
        } catch (error) {
          el.innerHTML = UI.errorAlert(error.message);
        }
      }

      load();
    }

    crudPage(container, {
      title: 'Avalúo',
      newLabel: 'Nuevo avalúo',
      hideNew: !canManage,
      storageKey: 'avaluos',
      // Filas compactas y acciones en cuadrícula para que la tabla no se
      // estire a la derecha; el usuario puede ajustar anchos y alto de fila.
      compactRows: true,
      actionsGrid: true,
      serverLayout: (user.uiPrefs && user.uiPrefs['crud-layout:avaluos']) || null,
      onLayoutSave: (layout) => API.auth.saveUiPref('crud-layout:avaluos', layout),
      service: {
        list: (params) => API.avaluos.list(params),
        create: (body) => API.avaluos.create(body),
        update: (id, body) => API.avaluos.update(id, body),
        remove: (id) => API.avaluos.remove(id),
      },
      filters: [
        { key: 'property', label: 'Propiedad', placeholder: 'Todas las propiedades', searchSource: UI.remoteSources.property, options: propertyOptions },
        { key: 'appraiser', label: 'Valuador', placeholder: 'Nombre del valuador' },
        { key: 'appraiserCP', label: 'Código postal', placeholder: 'Código postal' },
        { key: 'dateFrom', label: 'Desde (fecha)', type: 'date' },
        { key: 'dateTo', label: 'Hasta (fecha)', type: 'date' },
        { key: 'minValue', label: 'Valor mín. ($)', type: 'number' },
        { key: 'maxValue', label: 'Valor máx. ($)', type: 'number' },
        { key: 'minConstruction', label: 'm² constr. mín.', type: 'number' },
        { key: 'maxConstruction', label: 'm² constr. máx.', type: 'number' },
        { key: 'minLand', label: 'm² terreno mín.', type: 'number' },
        { key: 'maxLand', label: 'm² terreno máx.', type: 'number' },
      ],
      columns: [
        { key: 'appraisalDate', label: 'Fecha', render: (r) => fmtDate(r.appraisalDate) },
        { key: 'property', label: 'Propiedad', render: (r) => (r.property ? UI.escapeHtml(UI.propertyOptionLabel(r.property)) : '—') },
        { key: 'appraiser', label: 'Valuador', render: (r) => UI.escapeHtml(r.appraiser || '—') },
        { key: 'appraiserCP', label: 'C.P.', render: (r) => UI.escapeHtml(r.appraiserCP || '—') },
        { key: 'constructionM2', label: 'm² constr.', render: (r) => `${Number(r.constructionM2) || 0}` },
        { key: 'landM2', label: 'm² terreno', render: (r) => `${Number(r.landM2) || 0}` },
        { key: 'concludedValue', label: 'Valor concluido', render: (r) => Format.currency(r.concludedValue) },
      ],
      fields,
      formData(values, record) {
        const cp = String(values.appraiserCP || '').trim();
        if (cp && !/^\d{5}$/.test(cp)) throw new Error('El código postal del valuador debe tener 5 dígitos.');
        const body = {
          property: values.property || null,
          appraisalDate: Format.fromDateInput(values.appraisalDate),
          appraiser: values.appraiser,
          appraiserCP: values.appraiserCP,
          constructionM2: Number(values.constructionM2) || 0,
          landM2: Number(values.landM2) || 0,
          concludedValue: Number(values.concludedValue) || 0,
          notes: values.notes,
        };
        if (!record && prefill && prefill.businessId) body.business = prefill.businessId;
        return body;
      },
      onFormMount(form, record) {
        if (record || !prefill || !prefill.propertyId || !form) return;
        const select = form.querySelector('#fld-property');
        if (select) {
          select.value = prefill.propertyId;
          select.dispatchEvent(new Event('change'));
        }
      },
      onReady(open) {
        if (prefill && prefill.propertyId && canManage) open();
      },
      onEdit: canManage ? true : undefined,
      onRemove: canManage ? true : undefined,
      extraActions: () => `
        <button class="btn btn-secondary btn-sm" data-extra data-bitacora>Ver bitácora</button>
        <button class="btn btn-secondary btn-sm" data-extra data-print-bitacora>&#128424; Imprimir bitácora</button>
        <button class="btn btn-secondary btn-sm" data-extra data-checklist>Checklist</button>
      `,
      onExtraAction(record, control) {
        if (control.dataset.bitacora !== undefined) {
          openBitacoraModal(record._id);
          return;
        }
        if (control.dataset.printBitacora !== undefined) {
          printBitacora(record._id);
          return;
        }
        if (control.dataset.checklist !== undefined) {
          openChecklistModal(record._id);
          return;
        }
      },
      submitNotice: 'Guardando avalúo…',
    });
  },
};
