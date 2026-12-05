'use strict';

function crudPage(container, config) {
  const state = { page: 1, q: '', status: '', records: [], meta: null, filters: { ...(config.initialFilters || {}) } };
  let filterTimer = null;
  let searchTimer = null;
  // La primera carga de la página empieza arriba; en recargas posteriores se
  // conserva la posición para no perder el registro que se está revisando.
  let firstLoad = true;
  let layoutTimer = null;

  // Distribución de la tabla (anchos de columna y alto de fila) estilo Excel.
  // Se guarda en localStorage al instante y en la base de datos (por usuario)
  // mediante config.onLayoutSave, para que persista entre sesiones.
  const LAYOUT_KEY = config.storageKey ? `crud-layout:${config.storageKey}` : null;
  const DEFAULT_ROW_HEIGHT = 56;
  const layout = loadLayout();

  function loadLayout() {
    const empty = { cols: {}, rowHeight: 0 };
    if (!LAYOUT_KEY) return empty;
    let local = {};
    try { local = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') || {}; } catch (error) { local = {}; }
    const server = config.serverLayout || {};
    return {
      cols: { ...(server.cols || {}), ...(local.cols || {}) },
      rowHeight: local.rowHeight || server.rowHeight || 0,
    };
  }

  function saveLayout() {
    if (!LAYOUT_KEY) return;
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    if (!config.onLayoutSave) return;
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => {
      Promise.resolve(config.onLayoutSave(layout)).catch(() => {});
    }, 800);
  }

  function applyLayout(root) {
    const table = root && root.querySelector('table.table');
    if (!table) return;
    const mobile = isMobile();
    table.classList.toggle('crud-resizable', !mobile);
    table.querySelectorAll('thead th').forEach((th, index) => {
      const col = config.columns[index];
      if (!col) return;
      const width = !mobile ? layout.cols[col.key] : 0;
      th.style.width = width ? `${width}px` : '';
      th.style.minWidth = width ? `${width}px` : '';
      if (!mobile && !th.querySelector('.col-resizer')) attachColResizer(th, col);
    });
    const rowHeight = !mobile && layout.rowHeight ? `${layout.rowHeight}px` : '';
    table.querySelectorAll('tbody tr').forEach((tr) => { tr.style.height = rowHeight; });
  }

  function attachColResizer(th, col) {
    const handle = document.createElement('span');
    handle.className = 'col-resizer';
    handle.setAttribute('aria-hidden', 'true');
    th.appendChild(handle);
    handle.addEventListener('click', (e) => e.stopPropagation());
    handle.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const startX = event.clientX;
      const startWidth = th.getBoundingClientRect().width;
      handle.setPointerCapture(event.pointerId);
      const move = (ev) => {
        const width = Math.max(70, Math.round(startWidth + ev.clientX - startX));
        th.style.width = `${width}px`;
        th.style.minWidth = `${width}px`;
        layout.cols[col.key] = width;
      };
      const end = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        saveLayout();
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
  }

  function renderHeader() {
    const el = document.createElement('div');
    el.className = 'page-header';
    el.innerHTML = `
      <h2>${UI.escapeHtml(config.title)}</h2>
      ${config.hideNew ? '' : `<button class="btn btn-primary" type="button" data-new>+ ${UI.escapeHtml(config.newLabel)}</button>`}
    `;
    const newButton = el.querySelector('[data-new]');
    if (newButton) newButton.addEventListener('click', () => {
      if (config.onNew) config.onNew(openForm);
      else openForm();
    });
    return el;
  }

  function renderToolbar() {
    const el = document.createElement('div');
    el.className = 'crud-toolbar';

    // FILA 1: buscador + acciones de exportación.
    // FILA 2: filtros (estado, cliente, propiedad, tipo…) en rejilla, cada uno
    //         con su etiqueta para que TODO quede alineado.
    // Antes todo iba en una sola fila flexible: los controles con buscador
    // (etiqueta + buscador + leyenda + select) son mucho más altos que un
    // select normal, así que la barra se partía y se veía "desordenada".
    let statusSelect = '';
    if (config.statusOptions) {
      const opts = config.statusOptions
        .map((o) => {
          const val = typeof o === 'object' ? o.value : o;
          const lbl = typeof o === 'object' ? o.label : o;
          const sel = state.status === val ? 'selected' : '';
          return `<option value="${UI.escapeHtml(val)}" ${sel}>${UI.escapeHtml(lbl)}</option>`;
        })
        .join('');
      statusSelect = `
        <div class="crud-filter">
          <label class="form-label" for="crud-status">Estado</label>
          <select class="form-control" id="crud-status" data-status>
            <option value="">Todos los estados</option>
            ${opts}
          </select>
          <div class="crud-filter-legend" aria-hidden="true"></div>
        </div>
      `;
    }
    // Filtros adicionales configurables: { key, label, placeholder, options[] |
    // type | searchSource }. Cada control escribe en state.filters y recarga la
    // página al cambiar.
    //
    // `searchSource` convierte el filtro en un selector con BÚSQUEDA REMOTA
    // (igual que el de los formularios): en vez de desplegar toda la cartera de
    // clientes, el asesor escribe y se consulta al servidor. Se usa el mismo
    // componente UI.searchSelect + UI.wireSearchSelects para no duplicar lógica.
    const filterControls = config.filters && config.filters.length
      ? config.filters.map((f) => {
        if (f.searchSource) {
          return `<div class="crud-filter crud-filter-search" data-toolbar-search="${UI.escapeHtml(f.key)}">${UI.searchSelect(
            `filter-${f.key}`,
            f.label,
            {
              source: { ...f.searchSource, legend: f.searchSource.legend || 'Escribe para buscar y filtrar.' },
              placeholder: f.placeholder || 'Escribe para buscar…',
              options: [{ value: '', label: f.placeholder || `Todos: ${String(f.label).toLowerCase()}` }, ...(f.options || [])],
            }
          )}</div>`;
        }
        if (f.options) {
          const opts = f.options
            .map((o) => `<option value="${UI.escapeHtml(typeof o === 'object' ? o.value : o)}">${UI.escapeHtml(typeof o === 'object' ? o.label : o)}</option>`)
            .join('');
          return `
            <div class="crud-filter">
              <label class="form-label" for="crud-filter-${UI.escapeHtml(f.key)}">${UI.escapeHtml(f.label)}</label>
              <select class="form-control" id="crud-filter-${UI.escapeHtml(f.key)}" data-filter="${UI.escapeHtml(f.key)}">
                <option value="">${UI.escapeHtml(f.placeholder || `Todos los ${String(f.label).toLowerCase()}`)}</option>
                ${opts}
              </select>
              <div class="crud-filter-legend" aria-hidden="true"></div>
            </div>
          `;
        }
        return `
          <div class="crud-filter">
            <label class="form-label" for="crud-filter-${UI.escapeHtml(f.key)}">${UI.escapeHtml(f.label)}</label>
            <input class="form-control" id="crud-filter-${UI.escapeHtml(f.key)}" data-filter="${UI.escapeHtml(f.key)}" type="${f.type || 'text'}" placeholder="${UI.escapeHtml(f.placeholder || f.label)}">
            <div class="crud-filter-legend" aria-hidden="true"></div>
          </div>
        `;
      }).join('')
      : '';

    const hasFilters = Boolean(statusSelect || filterControls);

    el.innerHTML = `
      <div class="crud-toolbar-main">
        <input class="form-control crud-search" data-search placeholder="Buscar..." value="${UI.escapeHtml(state.q)}">
        <div class="crud-toolbar-actions">
          ${hasFilters ? '<button class="btn btn-secondary btn-sm crud-filters-toggle" type="button" data-toggle-filters aria-expanded="false">&#9776;&nbsp; Filtros</button>' : ''}
          ${LAYOUT_KEY && !isMobile() ? `<label class="crud-row-height" title="Alto de las filas">Alto de fila<input type="range" min="40" max="160" step="4" value="${layout.rowHeight || DEFAULT_ROW_HEIGHT}" data-row-height></label>` : ''}
          <button class="btn btn-secondary btn-sm" type="button" data-export-xls title="Exportar a Excel">&#128196;&nbsp; Excel</button>
          <button class="btn btn-secondary btn-sm" type="button" data-export-pdf title="Exportar a PDF (imprime o guarda como PDF)">&#128424;&nbsp; PDF</button>
          ${config.csvExport ? `<button class="btn btn-secondary btn-sm" type="button" data-export-csv title="Exportar a CSV">&#11015;&nbsp; CSV</button>` : ''}
        </div>
      </div>
      ${hasFilters ? `<div class="crud-toolbar-filters${isMobile() ? ' is-collapsed' : ''}">${statusSelect}${filterControls}</div>` : ''}
    `;
    // El buscador se aplica con retardo: antes cada tecla que se pulsaba
    // disparaba una petición al servidor (escribir 10 letras = 10 listados
    // completos). Con 50+ usuarios eso saturaba el backend y terminaba en
    // "Demasiadas peticiones". Ahora solo se consulta cuando el asesor deja
    // de escribir.
    el.querySelector('[data-search]').addEventListener('input', (e) => {
      state.q = e.target.value;
      state.page = 1;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { searchTimer = null; load(); }, 350);
    });
    el.querySelectorAll('[data-filter]').forEach((ctl) => {
      const key = ctl.dataset.filter;
      ctl.value = state.filters[key] || '';
      const isSelect = ctl.tagName === 'SELECT';
      ctl.addEventListener(isSelect ? 'change' : 'input', () => {
        state.filters[key] = ctl.value;
        notifyFiltersChanged();
        clearTimeout(filterTimer);
        // El select aplica al instante; los inputs numéricos debouncean (300 ms).
        filterTimer = setTimeout(() => { state.page = 1; load(); }, isSelect ? 0 : 300);
      });
    });

    // Filtros con búsqueda remota (p. ej. "Cliente"): el buscador filtra contra
    // el servidor y el <select> cambia de valor. Se restauran el valor guardado
    // en el estado (al recargar la página conserva el filtro) y se engancha al
    // mismo flujo de recarga que los demás filtros.
    if (UI.wireSearchSelects) UI.wireSearchSelects(el);
    el.querySelectorAll('[data-toolbar-search]').forEach((wrap) => {
      const key = wrap.dataset.toolbarSearch;
      const select = wrap.querySelector('select');
      if (!select) return;
      select.value = state.filters[key] || '';
      select.addEventListener('change', () => {
        state.filters[key] = select.value;
        notifyFiltersChanged();
        state.page = 1;
        load();
      });
    });
    const statusEl = el.querySelector('[data-status]');
    if (statusEl) {
      statusEl.addEventListener('change', () => {
        state.status = statusEl.value;
        notifyFiltersChanged();
        state.page = 1;
        load();
      });
    }
    // En móvil los filtros se pliegan para dejar ver la tabla de inmediato.
    const toggleFilters = el.querySelector('[data-toggle-filters]');
    const filtersBox = el.querySelector('.crud-toolbar-filters');
    if (toggleFilters && filtersBox) {
      toggleFilters.addEventListener('click', () => {
        const collapsed = filtersBox.classList.toggle('is-collapsed');
        toggleFilters.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      });
    }
    const rowHeightEl = el.querySelector('[data-row-height]');
    if (rowHeightEl) {
      rowHeightEl.addEventListener('input', () => {
        layout.rowHeight = Number(rowHeightEl.value) || 0;
        applyLayout(container);
        saveLayout();
      });
    }
    el.querySelector('[data-export-xls]').addEventListener('click', () => exportXls());
    el.querySelector('[data-export-pdf]').addEventListener('click', () => exportPdf());
    const csvEl = el.querySelector('[data-export-csv]');
    if (csvEl) csvEl.addEventListener('click', () => config.csvExport({
      ...state.filters,
      q: state.q,
      status: state.status,
    }));
    return el;
  }

  // ¿Estamos en una pantalla estrecha? Se usa para plegar los filtros y para
  // adaptar el comportamiento del chat (teclado en móvil, etc.).
  function isMobile() {
    return typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 768px)').matches
      : window.innerWidth <= 768;
  }

  // Filtros actuales y utilidades para que la página pueda aplicar filtros
  // desde otros controles (por ejemplo, los botones del embudo de Negocios)
  // sin duplicar la lógica de recarga.
  function currentFilters() {
    return { ...state.filters };
  }

  function notifyFiltersChanged() {
    if (typeof config.onFilterChange !== 'function') return;
    try {
      config.onFilterChange(currentFilters());
    } catch (error) {
      // Un callback de la vista nunca debe romper el filtrado.
    }
  }

  function setFilter(key, value, options = {}) {
    const next = value == null ? '' : String(value);
    state.filters[key] = next;
    state.page = 1;
    clearTimeout(filterTimer);
    clearTimeout(searchTimer);
    const ctl = container.querySelector(`[data-filter="${CSS.escape(key)}"]`);
    if (ctl) ctl.value = next;
    const searchCtl = container.querySelector(`[data-toolbar-search="${CSS.escape(key)}"] select`);
    if (searchCtl) searchCtl.value = next;
    notifyFiltersChanged();
    if (options.reload !== false) load();
  }

  function currentParams() {
    const params = { page: 1, limit: 100 };
    if (state.q) params.q = state.q;
    if (state.status) params.status = state.status;
    Object.entries(state.filters).forEach(([key, value]) => {
      if (value !== '') params[key] = value;
    });
    if (config.defaultParams) Object.assign(params, config.defaultParams);
    return params;
  }

  async function fetchAllForExport() {
    const first = await config.service.list(currentParams());
    let records = first.data.slice();
    const pages = first.meta ? first.meta.pages : 1;
    for (let p = 2; p <= pages; p += 1) {
      const res = await config.service.list(Object.assign(currentParams(), { page: p }));
      records = records.concat(res.data);
    }
    return records;
  }

  function cellText(record, col) {
    if (col.render) {
      const div = document.createElement('div');
      div.innerHTML = col.render(record) || '';
      return div.textContent.replace(/\s+/g, ' ').trim();
    }
    const value = record[col.key];
    return value == null ? '' : String(value);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    // Se revoca con margen: revocar en 0ms puede cancelar la descarga en
    // algunos navegadores móviles justo cuando el archivo empieza a guardarse.
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1500);
  }

  function buildExcelXml(title, records) {
    const rowXml = records.map((r) => {
      const cells = config.columns.map((c) => {
        const text = cellText(r, c).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const isNumber = /^[0-9]+([.,][0-9]+)?$/.test(text) && !/[A-Za-z]/.test(text);
        return `<Cell><Data ss:Type="${isNumber ? 'Number' : 'String'}">${text.replace(/,/g, '.')}</Data></Cell>`;
      }).join('');
      return `<Row>${cells}</Row>`;
    }).join('');
    const headCells = config.columns.map((c) =>
      `<Cell><Data ss:Type="String">${UI.escapeHtml(c.label)}</Data></Cell>`
    ).join('');
    return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:x="urn:schemas-microsoft-com:office:excel">
<Worksheet ss:Name="Datos">
<Table>
<Row>${headCells}</Row>
${rowXml}
</Table>
</Worksheet>
</Workbook>`;
  }

  async function exportXls() {
    try {
      const records = await fetchAllForExport();
      if (!records.length) { UI.toast('No hay datos para exportar', 'warning'); return; }
      const xml = buildExcelXml(config.title, records);
      downloadBlob(new Blob(['\ufeff', xml], { type: 'application/vnd.ms-excel;charset=utf-8;' }),
        `${config.title.toLowerCase().replace(/\s+/g, '-')}.xls`);
      UI.toast(`${records.length} registros exportados a Excel`, 'success');
    } catch (error) {
      UI.toast(error.message, 'error');
    }
  }

  async function exportPdf() {
    let records;
    try {
      records = await fetchAllForExport();
    } catch (error) {
      UI.toast(error.message, 'error');
      return;
    }
    if (!records.length) { UI.toast('No hay datos para exportar', 'warning'); return; }
    const rows = records.map((r) =>
      `<tr>${config.columns.map((c) => `<td>${UI.escapeHtml(cellText(r, c))}</td>`).join('')}</tr>`
    ).join('');
    const head = config.columns.map((c) => `<th>${UI.escapeHtml(c.label)}</th>`).join('');
    const title = UI.escapeHtml(config.title);
    const when = new Date().toLocaleString('es-MX', { timeZone: 'America/Hermosillo' });
    // Se imprime en un iframe de la MISMA página (no window.open): así el móvil
    // abre el diálogo nativo de "Guardar como PDF" sin sacar al usuario de la app.
    UI.printHtmlDocument(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${title}</title>
      <style>
        body { font-family: Arial, Helvetica, sans-serif; color: #1f2937; margin: 24px; }
        h1 { font-size: 20px; margin: 0 0 4px; }
        .meta { font-size: 12px; color: #6b7280; margin-bottom: 16px; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; }
        th { background: #1e5aa8; color: #fff; }
        tr:nth-child(even) td { background: #f9fafb; }
        @media print { body { margin: 12mm; } }
      </style></head><body>
      <h1>${title}</h1>
      <div class="meta">Generado el ${UI.escapeHtml(when)} &middot; ${records.length} registros</div>
      <table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>
      </body></html>`);
  }

  function renderTable() {
    if (!state.records.length) {
      const el = document.createElement('div');
      el.className = 'card';
      el.innerHTML = '<div class="empty-state"><p>No hay registros.</p></div>';
      return el;
    }

    const table = document.createElement('div');
    table.className = `table-wrapper card${config.compactRows ? ' crud-compact' : ''}`;
    const thead = config.columns.map((c) => `<th>${UI.escapeHtml(c.label)}</th>`).join('');
    let rows = '';
    const editButtons = [];
    state.records.forEach((record) => {
      const cells = config.columns
        .map((c) => {
          const label = UI.escapeHtml(c.label);
          if (c.render) {
            const rendered = c.render(record);
            return `<td data-label="${label}">${rendered == null ? '—' : rendered}</td>`;
          }
          const raw = record[c.key];
          return `<td data-label="${label}">${raw == null ? '—' : UI.escapeHtml(raw)}</td>`;
        })
        .join('');
      let actions = '';
      let removeBtn = '';
      if (config.extraActions) actions += config.extraActions(record);
      const canEdit = typeof config.canEdit === 'function' ? config.canEdit(record) : true;
      if (config.onEdit && canEdit) {
        const editHandler = typeof config.onEdit === 'function' ? config.onEdit : (rec) => openForm(rec);
        actions += `<button class="btn btn-secondary btn-sm" data-edit="${record._id}" style="margin-left:6px;">Editar</button>`;
        editButtons.push({ id: record._id, rec: record, handler: editHandler });
      }
      if (config.onRemove) {
        // `canRemove(record)` permite ocultar el botón Eliminar de ciertas
        // filas (p. ej. no borrar cuentas de Administrador/Gerencia/Soporte).
        const canRemove = typeof config.canRemove === 'function' ? config.canRemove(record) : true;
        if (canRemove) {
          removeBtn += `<button class="btn btn-danger btn-sm" data-remove="${record._id}">Eliminar</button>`;
        }
      }
      const actionsHtml = config.actionsGrid
        ? `<div class="crud-actions-grid">${actions}</div>${removeBtn ? `<div class="crud-actions-solo">${removeBtn}</div>` : ''}`
        : `${actions}${removeBtn}`;
      rows += `<tr data-record="${record._id}">${cells}<td data-label="Acciones">${actionsHtml}</td></tr>`;
    });

    table.innerHTML = `
      <table class="table">
        <thead><tr>${thead}<th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;

    for (const eb of editButtons) {
      table.querySelectorAll(`[data-edit="${eb.id}"]`).forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          eb.handler(eb.rec, openForm);
        });
      });
    }
    table.querySelectorAll('[data-remove]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const record = state.records.find((r) => r._id === btn.dataset.remove);
        if (!record) return;
        let removal = { ok: true };
        if (typeof config.confirmRemove === 'function') {
          // Los módulos con reglas especiales (p. ej. borrar un asesor con
          // negocios/propiedades asignados) pueden pedir datos extra aquí.
          removal = await config.confirmRemove(record);
          if (!removal || !removal.ok) return;
        } else {
          const ok = await UI.confirm(`¿Eliminar este registro?`);
          if (!ok) return;
        }
        try {
          await config.service.remove(record._id, removal.body);
          UI.toast(removal.message || 'Registro eliminado', 'success');
          if (window.Sounds) window.Sounds.confirmation().catch(() => {});
          load();
        } catch (error) {
          UI.toast(error.message, 'error');
        }
      });
    });

    if (config.onExtraAction) {
      // El registro puede venir en el propio botón (data-record) o en la fila
      // (data-record del <tr>), así cualquier control de la fila lo resuelve.
      const recordFor = (el) => {
        const holder = el.dataset.record ? el : (el.closest('[data-record]') || {});
        const id = el.dataset.record || (holder.dataset ? holder.dataset.record : '');
        return state.records.find((r) => r._id === id);
      };
      table.querySelectorAll('[data-extra]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          config.onExtraAction(recordFor(btn), btn, ctx());
        });
      });
      // Guardado rápido: selects marcados con data-extra-auto guardan al
      // cambiar de valor, sin necesidad de pulsar un botón.
      table.querySelectorAll('select[data-extra-auto]').forEach((sel) => {
        sel.addEventListener('change', (e) => {
          e.stopPropagation();
          const record = recordFor(sel);
          if (!record) return;
          const current = sel.dataset.currentValue !== undefined
            ? sel.dataset.currentValue
            : (record[sel.dataset.field || ''] ?? '');
          if (String(current) === sel.value) return;
          sel.disabled = true;
          config.onExtraAction(record, sel, {
            ...ctx(),
            reload: () => { sel.disabled = false; load(); },
          });
          setTimeout(() => { if (document.contains(sel)) sel.disabled = false; }, 4000);
        });
      });
    }

    return table;
  }

  function ctx() {
    return {
      reload: load,
      toast: UI.toast,
      openForm,
    };
  }

  function openForm(record, options) {
    const opts = options || {};
    const isEdit = Boolean(record);
    const allowedNames = opts.allowedNames || null;
    const fieldList = allowedNames
      ? config.fields.filter((f) => allowedNames.includes(f.name))
      : config.fields;
    const fields = fieldList.map((f) => {
      const value = record
        ? (typeof f.value === 'function' ? f.value(record) : record[f.name])
        : (typeof f.value === 'function' ? '' : (f.value || ''));
      // Los campos marcados con `search: true` se dibujan como select con
      // buscador (para listas largas como clientes/propiedades). Si además
      // traen `searchSource`, el buscador consulta al servidor (modo remoto).
      if (f.search) return UI.searchSelect(f.name, f.label, { ...f, source: f.searchSource || null, value });
      return UI.field(f.name, f.label, { ...f, value });
    });

    const footer = `
      <button class="btn btn-secondary" type="button" data-cancel>Cancelar</button>
      <button class="btn btn-primary" type="submit" form="crud-form">${isEdit ? 'Guardar cambios' : 'Crear'}</button>
    `;

    const modal = UI.openModal({
      title: opts.title || (isEdit ? `Editar ${config.title.toLowerCase()}` : `Nuevo ${config.title.toLowerCase()}`),
      body: `
        <form id="crud-form" novalidate>
          <div class="crud-form-grid">
            ${fields.join('')}
            ${opts.hiddenFields || ''}
          </div>
        </form>
      `,
      footer,
      size: config.modalSize || 720,
      // Al editar desde un detalle, el formulario se abre encima para que al
      // guardar/cancelar el usuario regrese al detalle, no a la lista.
      stack: Boolean(opts.stack),
      onMount(bodyEl) {
        const form = bodyEl.querySelector('#crud-form');
        if (typeof UI !== 'undefined' && UI.wireSearchSelects) UI.wireSearchSelects(form || bodyEl);
        if (config.onFormMount) config.onFormMount(form, record, bodyEl);
        if (opts.mount) opts.mount(form, record, bodyEl);
        if (typeof UI !== 'undefined' && UI.syncOtros) UI.syncOtros(form);
        // Foto de los valores tal como quedaron precargados. Al guardar una
        // edición sólo se envían los campos que el usuario realmente cambió:
        // si un campo no se pudo precargar (o el usuario no lo tocó), se omite
        // y el servidor conserva el dato guardado en vez de sobrescribirlo.
        const initialValues = form ? UI.collectForm(form) : {};
        const initialJson = {};
        Object.keys(initialValues).forEach((key) => {
          initialJson[key] = JSON.stringify(initialValues[key]);
        });
        const overlay = bodyEl ? bodyEl.closest('#modal-overlay') : null;
        if (overlay) {
          const cancelBtn = overlay.querySelector('[data-cancel]');
          if (cancelBtn) cancelBtn.addEventListener('click', () => UI.closeModal());
        }
        if (form) form.addEventListener('submit', async (e) => {
          e.preventDefault();
          // Valida los campos requeridos (HTML5) pese a que el form tenga
          // 'novalidate', para que ningún dato obligatorio quede vacío.
          if (form.reportValidity && !form.checkValidity()) {
            form.reportValidity();
            return;
          }
          // El botón de guardar vive en el footer del modal (fuera del <form>),
          // por eso se busca en el overlay y no dentro del formulario. Antes no
          // se encontraba y se podía enviar dos veces el mismo registro.
          const submitBtn = overlay
            ? overlay.querySelector('[type="submit"][form="crud-form"]')
            : form.querySelector('[type="submit"]');
          if (form._crudSubmitting || (submitBtn && submitBtn.disabled)) return;
          form._crudSubmitting = true;
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.dataset.originalText = submitBtn.textContent;
            submitBtn.textContent = 'Guardando...';
          }

          // Aviso persistente mientras suben las fotos y se guarda el registro.
          // El usuario puede cerrar el modal: la petición continúa en segundo
          // plano y al terminar se refresca el listado.
          const noticeText = typeof config.submitNotice === 'function'
            ? config.submitNotice(isEdit)
            : config.submitNotice;
          let noticeEl = null;
          if (noticeText && bodyEl) {
            noticeEl = document.createElement('div');
            noticeEl.className = 'submit-progress';
            noticeEl.setAttribute('role', 'status');
            noticeEl.setAttribute('aria-live', 'polite');
            noticeEl.innerHTML = `
              <span class="submit-progress-spinner" aria-hidden="true"></span>
              <span>${UI.escapeHtml(noticeText)}</span>`;
            bodyEl.insertBefore(noticeEl, bodyEl.firstChild);
          }

          try {
            const values = UI.collectForm(form);
            let body = config.formData ? config.formData(values, record, form) : values;
            if (isEdit && body && typeof body === 'object') {
              body = { ...body };
              // Sólo se envían los campos que cambiaron. Los campos que no
              // forman parte del formulario (calculados por formData) se
              // conservan tal cual.
              Object.keys(body).forEach((key) => {
                if (!Object.prototype.hasOwnProperty.call(initialJson, key)) return;
                if (JSON.stringify(values[key]) === initialJson[key]) delete body[key];
              });
            }
            if (isEdit) {
              await config.service.update(record._id, body);
              UI.toast('Cambios guardados', 'success');
            } else {
              await config.service.create(body);
              UI.toast('Registro creado', 'success');
            }
            if (window.Sounds) window.Sounds.confirmation().catch(() => {});
            // Cierra SOLO el modal desde el que se envió: si el usuario ya lo
            // había cerrado (o abrió otro) no se debe cerrar la ventana nueva.
            if (overlay && document.getElementById('modal-overlay') === overlay) {
              UI.closeModal();
            }
            load();
          } catch (error) {
            UI.toast(error.message, 'error');
            form._crudSubmitting = false;
            if (noticeEl && noticeEl.parentNode) noticeEl.remove();
            if (submitBtn) {
              submitBtn.disabled = false;
              if (submitBtn.dataset.originalText) submitBtn.textContent = submitBtn.dataset.originalText;
            }
          }
        });
      },
    });
  }

  // Enlace directo desde un aviso (?open=ID): abre el registro de la lista. Se
  // quita el parámetro para que no se repita al recargar o paginar.
  function openFromUrl(body) {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('open');
    if (!id) return false;
    params.delete('open');
    const qs = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
    const row = body.querySelector(`tr[data-record="${CSS.escape(id)}"]`);
    if (!row) return false;
    row.scrollIntoView({ block: 'center' });
    const editBtn = row.querySelector('[data-edit]');
    if (editBtn) editBtn.click();
    else row.click();
    return true;
  }

  async function load(options = {}) {
    // Conserva la posición de la lista al recargar (por ejemplo después de
    // guardar o al abrir/cerrar un detalle): en el celular, volver arriba
    // obligaba a buscar de nuevo el negocio. La paginación sí reinicia.
    const preserveScroll = !firstLoad && options.preserveScroll !== false;
    const scrollY = preserveScroll ? window.scrollY : 0;
    firstLoad = false;
    // El encabezado y la barra de búsqueda/filtros se pintan UNA sola vez:
    // reconstruirlos en cada carga hacía perder el foco del buscador y
    // re-ejecutar los listeners de los filtros.
    if (!container.querySelector('[data-crud-body]')) {
      container.innerHTML = '';
      container.appendChild(renderHeader());
      container.appendChild(renderToolbar());
      const body = document.createElement('div');
      body.setAttribute('data-crud-body', '');
      container.appendChild(body);
    }
    const body = container.querySelector('[data-crud-body]');
    body.innerHTML = '';

    const loading = document.createElement('div');
    loading.className = 'loading';
    loading.textContent = 'Cargando...';
    body.appendChild(loading);

    try {
      const params = { page: state.page, limit: 15 };
      if (state.q) params.q = state.q;
      if (state.status) params.status = state.status;
      Object.entries(state.filters).forEach(([key, value]) => {
        if (value !== '') params[key] = value;
      });
      if (config.defaultParams) Object.assign(params, config.defaultParams);

      const result = await config.service.list(params);
      state.records = result.data;
      state.meta = result.meta;

      loading.remove();
      body.appendChild(renderTable());
      applyLayout(body);
      const openedFromUrl = openFromUrl(body);
      if (preserveScroll && !openedFromUrl && scrollY > 0) {
        requestAnimationFrame(() => window.scrollTo(0, scrollY));
      } else if (!preserveScroll) {
        window.scrollTo(0, 0);
      }

      if (state.meta && state.meta.pages > 1) {
        body.appendChild(UI.pagination(state.meta, (page) => {
          state.page = page;
          load({ preserveScroll: false });
        }));
      }
    } catch (error) {
      loading.remove();
      body.appendChild(UI.errorAlert(error.message));
    }
  }

  load();
  // La lista no se recarga sola: se actualiza al guardar, al filtrar o con las
  // acciones manuales. Se expone setFilter para los botones de la vista.
  if (config.onReady) config.onReady(openForm);
  return { reload: load, setFilter, getFilters: currentFilters };
}

window.crudPage = crudPage;
