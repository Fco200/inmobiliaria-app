'use strict';

window.Pages = window.Pages || {};

window.Pages.reports = {
  title: 'Mis reportes',

  async render(container) {
    let me = null;
    try {
      me = await API.auth.me();
    } catch (error) {
      container.innerHTML = UI.errorAlert(error.message);
      return;
    }

    const roleCode = String((me && me.role && (me.role.code || me.role.name || me.role)) || '');
    const permissions = me && me.role && Array.isArray(me.role.permissions)
      ? me.role.permissions.map((p) => (p && p.code ? p.code : String(p))).filter(Boolean)
      : [];

    // Misma regla que el backend (/reports/management): jefes hardcodeados y
    // roles personalizados con reports_gerencia o system_admin.
    const canManagement = ['admin', 'direccion', 'gerencia', 'superadmin'].includes(roleCode)
      || permissions.includes('reports_gerencia')
      || permissions.includes('system_admin');

    let users = [];
    if (canManagement) {
      try {
        const result = await API.users.list({ limit: 100 });
        users = UI.sortByLabel(result.data, (u) => u.name);
      } catch (error) {
        users = [];
      }
    }

    const now = new Date();
    const dateValue = (d) => Format.toLocalInput(d).slice(0, 10);
    let activeTab = canManagement ? 'general' : 'personal';

    const tabButton = (key, label) => `
      <button class="btn ${activeTab === key ? 'btn-primary' : 'btn-secondary'}" type="button"
        data-report-tab="${key}" style="min-width:190px;font-weight:700;letter-spacing:.03em;">${label}</button>`;

    container.innerHTML = `
      <div class="page-header">
        <h2>${canManagement ? 'Reportes' : 'Mis reportes'}</h2>
      </div>
      ${canManagement ? `
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px;">
          ${tabButton('general', 'REPORTES GENERALES')}
          ${tabButton('personal', 'REPORTE PERSONAL')}
        </div>` : ''}
      <div class="card" style="margin-bottom:18px;">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;align-items:end;">
          ${canManagement ? `
            <div id="report-user-field">
              <label style="display:block;font-weight:600;font-size:13px;margin-bottom:4px;">Asesor</label>
              <select class="form-control" id="report-user" style="min-width:220px;">
                <option value="all">Todo el equipo</option>
                ${users.map((u) => `<option value="${u._id}">${UI.escapeHtml(u.name)}</option>`).join('')}
              </select>
            </div>` : ''}
          <div>
            <label style="display:block;font-weight:600;font-size:13px;margin-bottom:4px;">Desde</label>
            <input class="form-control" id="report-from" type="date" value="${dateValue(new Date(now.getFullYear(), now.getMonth(), 1))}">
          </div>
          <div>
            <label style="display:block;font-weight:600;font-size:13px;margin-bottom:4px;">Hasta</label>
            <input class="form-control" id="report-to" type="date" value="${dateValue(now)}">
          </div>
          <div>
            <button class="btn btn-primary" type="button" id="report-apply">Actualizar</button>
          </div>
          <div>
            <button class="btn btn-secondary" type="button" id="report-clear-dates">Limpiar fechas</button>
          </div>
          ${canManagement ? `
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn btn-primary" type="button" id="report-excel">&#128202;&nbsp; Excel con gráficas</button>
            </div>` : ''}
        </div>
      </div>
      <div id="report-content"><div class="loading">Cargando reporte...</div></div>
    `;

    const content = container.querySelector('#report-content');
    const userSel = container.querySelector('#report-user');
    const userField = container.querySelector('#report-user-field');
    const fromEl = container.querySelector('#report-from');
    const toEl = container.querySelector('#report-to');

    const n = (value) => Number(value) || 0;
    const money = (value) => Format.currency(n(value));
    const safeDate = (value) => (value ? Format.date(value) : '—');
    const personName = (person) => String((person && (person.name || person.nombre)) || '').trim() || '—';

    function requestParams() {
      const params = {};
      if (fromEl && fromEl.value) params.from = Format.fromLocalInput(`${fromEl.value}T00:00`);
      if (toEl && toEl.value) params.to = Format.fromLocalInput(`${toEl.value}T23:59`);
      return params;
    }

    function managementParams() {
      const params = requestParams();
      params.userId = activeTab === 'personal' ? 'me' : (userSel && userSel.value ? userSel.value : 'all');
      return params;
    }

    function stat(label, value, sub) {
      return `
        <div class="card stat-card">
          <div class="stat-label">${UI.escapeHtml(label)}</div>
          <div class="stat-value">${value}</div>
          ${sub ? `<div class="stat-sub">${UI.escapeHtml(sub)}</div>` : ''}
        </div>`;
    }

    function tableCard(title, note, headers, body, colspan, emptyMessage) {
      return `
        <div class="table-wrapper card mt-2">
          <h3 style="margin-top:0;">${UI.escapeHtml(title)}${note ? ` <small class="text-muted" style="font-weight:400;">${UI.escapeHtml(note)}</small>` : ''}</h3>
          <table class="table">
            <thead><tr>${headers.map((h) => `<th>${UI.escapeHtml(h)}</th>`).join('')}</tr></thead>
            <tbody>${body || `<tr><td colspan="${colspan}" class="text-muted">${UI.escapeHtml(emptyMessage)}</td></tr>`}</tbody>
          </table>
        </div>`;
    }

    function stageLabel(value) {
      return String(value || '—').replace(/_/g, ' ');
    }

    function ticketBalance(ticket) {
      return Math.max(0, n(ticket.generatedAmount) - n(ticket.collectedAmount));
    }

    function businessAdvisors(business) {
      const names = [];
      [business.mainAdvisor, business.partnerAdvisor, business.asesor_captador_id, business.asesor_cliente_id]
        .forEach((person) => {
          const name = personName(person);
          if (name !== '—' && !names.includes(name)) names.push(name);
        });
      [business.captadorExternalName, business.partnerAdvisorName].forEach((name) => {
        if (name && !names.includes(name)) names.push(name);
      });
      return names.length ? names.join(', ') : '—';
    }

    function businessTarget(business) {
      const client = [business.buyerClient, business.cliente_id]
        .map(personName)
        .find((name) => name !== '—');
      const property = business.property
        ? [business.property.folio, business.property.address, business.property.zone, business.property.city]
          .filter(Boolean).join(' · ')
        : '';
      return [client, business.buyerExternalName, property].filter(Boolean).join(' · ') || '—';
    }

    function activeBusinessesTable(list) {
      const rows = (list || []).map((b) => `
        <tr>
          <td>${UI.escapeHtml(businessAdvisors(b))}</td>
          <td><strong>${UI.escapeHtml(b.name || '—')}</strong></td>
          <td>${UI.escapeHtml(stageLabel(b.currentStage))}</td>
          <td>${UI.escapeHtml(b.operationType || '—')}</td>
          <td>${UI.escapeHtml(businessTarget(b))}</td>
          <td>${money(b.valueOperation)}</td>
          <td>${money(b.ticketValue)}</td>
          <td>${safeDate(b.createdAt)}</td>
        </tr>`).join('');
      return tableCard(
        'Negocios activos', `${(list || []).length} en cartera vigente`,
        ['Asesor', 'Negocio', 'Etapa', 'Operación', 'Cliente / inmueble', 'Valor operación', 'Ticket', 'Creado'],
        rows, 8, 'Sin negocios activos.'
      );
    }

    function pendingTicketsTable(list) {
      const rows = (list || []).map((tk) => `
        <tr>
          <td>${UI.escapeHtml(personName(tk.user))}</td>
          <td>${UI.escapeHtml(tk.business ? tk.business.name : '—')}</td>
          <td>${UI.escapeHtml(stageLabel(tk.business && tk.business.currentStage))}</td>
          <td>${money(tk.generatedAmount)}</td>
          <td>${money(tk.collectedAmount)}</td>
          <td><strong>${money(ticketBalance(tk))}</strong></td>
          <td>${UI.badge(String(tk.status || '').replace(/_/g, ' '), 'info')}</td>
          <td>${safeDate(tk.generatedAt || tk.createdAt)}</td>
        </tr>`).join('');
      return tableCard(
        'Tickets por cobrar', `${(list || []).length} en cartera vigente`,
        ['Asesor', 'Negocio', 'Etapa', 'Generado', 'Cobrado', 'Saldo', 'Estado', 'Fecha gen.'],
        rows, 8, 'Sin tickets por cobrar.'
      );
    }

    function periodTicketsTable(list) {
      const rows = (list || []).map((tk) => `
        <tr>
          <td>${UI.escapeHtml(personName(tk.user))}</td>
          <td>${UI.escapeHtml(tk.business ? tk.business.name : '—')}</td>
          <td>${money(tk.value)}</td>
          <td>${UI.badge(String(tk.status || '').replace(/_/g, ' '), tk.status === 'cobrado' ? 'success' : tk.status === 'cancelado' ? 'danger' : 'info')}</td>
          <td>${money(ticketBalance(tk))}</td>
          <td>${safeDate(tk.generatedAt)}</td>
          <td>${safeDate(tk.collectedAt)}</td>
        </tr>`).join('');
      return tableCard(
        'Tickets del periodo', `${(list || []).length} movimientos`,
        ['Asesor', 'Negocio', 'Ticket', 'Estado', 'Saldo', 'Fecha gen.', 'Fecha cobro'],
        rows, 7, 'Sin tickets en el periodo.'
      );
    }

    function expensesTable(list) {
      const rows = (list || []).map((e) => `
        <tr>
          <td>${safeDate(e.date)}</td>
          <td>${UI.escapeHtml(personName(e.user))}</td>
          <td>${UI.escapeHtml(e.concept || '')}</td>
          <td>${UI.badge(String(e.category || '').replace(/_/g, ' '), 'info')}</td>
          <td>${UI.escapeHtml(e.business ? e.business.name : '—')}</td>
          <td>${money(e.amount)}</td>
        </tr>`).join('');
      return tableCard(
        'Relación de gastos hechos', `${(list || []).length} en el periodo`,
        ['Fecha', 'Asesor', 'Concepto', 'Categoría', 'Negocio', 'Monto'],
        rows, 6, 'Sin gastos en el periodo.'
      );
    }

    function timeOf(value) {
      if (!value) return '—';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '—';
      return date.toLocaleTimeString('es-MX', { timeZone: 'America/Hermosillo', hour: '2-digit', minute: '2-digit' });
    }

    // Mejores 5 asesores (orden: dinero cobrado, luego cierres y citas).
    function rankingCard(list) {
      const top = Array.isArray(list) ? list : [];
      const max = Math.max(1, ...top.map((r) => n(r.cobrado)));
      const body = top.map((r) => `
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;flex-wrap:wrap;">
          <div style="width:28px;font-weight:700;">${r.position}</div>
          <div style="width:200px;font-size:13px;font-weight:600;">${UI.escapeHtml(r.name)}</div>
          <div style="flex:1;min-width:160px;"><div class="progress"><div class="progress-bar" style="width:${(n(r.cobrado) / max) * 100}%;"></div></div></div>
          <div style="min-width:230px;text-align:right;font-size:13px;">${money(r.cobrado)} cobrado · ${n(r.citas)} citas · ${n(r.cierres)} cierres</div>
        </div>`).join('');
      return `
        <div class="card mt-2">
          <h3 style="margin-top:0;">Mejores 5 asesores <small class="text-muted" style="font-weight:400;">ordenados por dinero cobrado, luego cierres y citas</small></h3>
          ${body || '<p class="text-muted">Sin actividad en el periodo.</p>'}
        </div>`;
    }

    // Detalle de todos los movimientos: del más reciente al más antiguo.
    function recordsTable(list) {
      const rows = Array.isArray(list) ? list : [];
      const shown = rows.slice(0, 500);
      const note = rows.length > shown.length ? ` · mostrando ${shown.length}; descarga el Excel para ver todo` : '';
      const body = shown.map((r) => `
        <tr>
          <td>${safeDate(r.at)}</td>
          <td>${timeOf(r.at)}</td>
          <td>${UI.escapeHtml(r.asesor || '—')}</td>
          <td>${UI.escapeHtml(r.type || '—')}</td>
          <td>${UI.escapeHtml(r.detail || '—')}</td>
          <td>${UI.escapeHtml(stageLabel(r.status))}</td>
          <td>${n(r.amount) ? money(r.amount) : '—'}</td>
        </tr>`).join('');
      return tableCard(
        'Detalle de movimientos', `${rows.length} registro${rows.length === 1 ? '' : 's'}${note}`,
        ['Fecha', 'Hora', 'Asesor', 'Tipo', 'Detalle', 'Estado', 'Monto'],
        body, 7, 'Sin movimientos en el periodo.'
      );
    }

    function comparisonTable(rows) {
      const body = (rows || []).map((u) => `
        <tr>
          <td><strong>${UI.escapeHtml(u.userName || personName(u.advisor))}</strong></td>
          <td>${n(u.prospects)}</td>
          <td>${n(u.appointments)}</td>
          <td>${n(u.negotiations)}</td>
          <td>${n(u.promises)}</td>
          <td>${n(u.closures)}</td>
          <td>${n(u.activeBusinesses)}</td>
          <td>${money(u.ticketsPendingAmount ?? u.ticketsNegotiating)}</td>
          <td>${money(u.ticketsCollected)}</td>
          <td>${money(u.investment)}</td>
          <td>${n(u.conversion)}%</td>
        </tr>`).join('');
      return tableCard(
        'Comparativa por asesor', '',
        ['Asesor', 'Prospectos', 'Citas', 'Negoc.', 'Promesas', 'Cierres', 'Activos', 'Por cobrar', 'Cobrados', 'Inversión', 'Conv.'],
        body, 11, 'Sin datos en el periodo.'
      );
    }

    function renderGeneral(report) {
      const t = report.totals || {};
      const p = report.portfolio || {};
      const activeCount = n(p.activeBusinesses ?? t.activeBusinessesCurrent ?? t.activeBusinesses);
      const activeValue = n(p.activeBusinessesValue ?? t.activeBusinessesValue);
      const pendingAmount = n(p.pendingTicketsAmount ?? t.ticketsPendingAmount ?? t.ticketsNegotiating);
      const pendingCount = n(p.pendingTickets ?? t.pendingTicketsCurrent ?? t.ticketsPending);

      content.innerHTML = `
        <div class="grid grid-4">
          ${stat('Prospectos', n(t.prospects), 'Clientes en etapa prospecto')}
          ${stat('Citas', n(t.appointments), 'En el periodo')}
          ${stat('Negociaciones', n(t.negotiations), 'En etapa de negociación')}
          ${stat('Promesas', n(t.promises), 'En etapa de promesa')}
        </div>
        <div class="grid grid-4 mt-1">
          ${stat('Cierres', n(t.closures), `${n(t.concludedBusinesses)} concluidos`)}
          ${stat('Cancelaciones', n(t.cancellations), 'En el periodo')}
          ${stat('Negocios activos', activeCount, `${pendingCount} tickets por cobrar`)}
          ${stat('Valor de la cartera activa', money(activeValue), 'Operaciones vigentes')}
        </div>
        <div class="grid grid-4 mt-1">
          ${stat('Tickets por cobrar', money(pendingAmount), `${pendingCount} tickets pendientes (saldo vigente)`)}
          ${stat('Tickets cobrados', money(t.ticketsCollected), `${n(t.ticketsCollectedCount)} cobros en el periodo`)}
          ${stat('Inversión', money(t.investment), 'Gastos del periodo')}
          ${stat('Conversión', `${n(t.conversion)}%`, 'Concluidos / total')}
        </div>
        ${rankingCard(report.ranking)}
        ${comparisonTable(report.byUser)}
        ${recordsTable(report.records)}
        ${activeBusinessesTable(report.businesses)}
        ${pendingTicketsTable(report.pendingTickets)}
        ${periodTicketsTable(report.tickets)}
        ${expensesTable(report.expenses)}
      `;
    }

    function renderPersonal(report) {
      const t = report.totals || {};
      const p = report.portfolio || {};
      const own = (report.byUser || [])[0] || {};
      const pendingAmount = n(p.pendingTicketsAmount ?? t.ticketsPendingAmount ?? t.ticketsNegotiating);
      const pendingCount = n(p.pendingTickets ?? t.pendingTicketsCurrent ?? t.ticketsPending);

      content.innerHTML = `
        <div class="card" style="margin-bottom:14px;">
          <h3 style="margin:0;">REPORTE PERSONAL · ${UI.escapeHtml((me && me.name) || 'Usuario')}</h3>
          <p class="text-muted" style="margin:4px 0 0;font-size:13px;">Solo tus indicadores, negocios activos, tickets y gastos.</p>
        </div>
        <div class="grid grid-4">
          ${stat('Negocios activos', n(p.activeBusinesses ?? t.activeBusinessesCurrent ?? t.activeBusinesses), `Valor ${money(p.activeBusinessesValue ?? t.activeBusinessesValue)}`)}
          ${stat('Tickets por cobrar', money(pendingAmount), `${pendingCount} tickets pendientes (saldo vigente)`)}
          ${stat('Tickets cobrados', money(t.ticketsCollected), `${n(t.ticketsCollectedCount)} cobros en el periodo`)}
          ${stat('Inversión', money(t.investment), 'Tus gastos del periodo')}
        </div>
        <div class="grid grid-4 mt-1">
          ${stat('Prospectos', n(own.prospects), 'Tus clientes')}
          ${stat('Citas', n(own.appointments), 'En el periodo')}
          ${stat('Cierres', n(own.closures), `${n(own.concludedBusinesses)} concluidos`)}
          ${stat('Conversión', `${n(own.conversion)}%`, 'Tus operaciones')}
        </div>
        ${activeBusinessesTable(report.businesses)}
        ${pendingTicketsTable(report.pendingTickets)}
        ${periodTicketsTable(report.tickets)}
        ${expensesTable(report.expenses)}
      `;
    }

    function renderFunnel(report) {
      const FUNNEL_STAGES = [
        { key: 'prospecto', label: 'Prospectos' },
        { key: 'contacto', label: 'Contactos' },
        { key: 'cita', label: 'Citas' },
        { key: 'negociacion', label: 'Negociación' },
        { key: 'promesa', label: 'Promesa' },
        { key: 'cierre', label: 'Cierres' },
      ];
      const funnel = report.funnel || {};
      const funnelTotal = FUNNEL_STAGES.reduce((acc, s) => acc + n(funnel[s.key]), 0);
      const pendingAmount = n(report.ticketsPendingAmount ?? report.ticketsNegotiating);

      content.innerHTML = `
        <div class="grid grid-4">
          ${stat('Clientes', n(report.clients), `${n(report.prospects)} prospectos`)}
          ${stat('Citas', n(report.appointments), 'Citas registradas')}
          ${stat('Tareas', n(report.tasks), 'Tareas creadas')}
          ${stat('Negocios activos', n(report.activeBusinesses))}
        </div>
        <div class="grid grid-4 mt-1">
          ${stat('Concluidos', n(report.concludedBusinesses), 'Operaciones cerradas')}
          ${stat('Cancelados', n(report.cancelledBusinesses))}
          ${stat('Tickets cobrados', n(report.ticketsCollectedCount), `Monto: ${money(report.ticketsCollected)}`)}
          ${stat('Tickets por cobrar', money(pendingAmount), `${n(report.ticketsPending)} tickets pendientes`)}
        </div>
        <div class="grid grid-4 mt-1">
          ${stat('En negociación', n(report.negotiations), `Saldo de tickets: ${money(pendingAmount)}`)}
          ${stat('Valor de cierres', money(report.closureValue), 'Venta / renta / compra localizada')}
          ${stat('Total de tickets', n(report.ticketsCount), `Monto: ${money(report.ticketsGenerated)}`)}
          ${stat('Gastos / inversión', money(report.expenses), 'Gastos del periodo')}
        </div>
        <div class="card mt-2">
          <h3 style="margin-top:0;">Embudo de ventas (${n(report.goals)} metas registradas)</h3>
          ${funnelTotal
            ? FUNNEL_STAGES.map((s) => {
                const count = n(funnel[s.key]);
                const pct = funnelTotal ? (count / funnelTotal) * 100 : 0;
                return `
                  <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">
                    <div style="width:110px;font-size:13px;font-weight:600;">${s.label}</div>
                    <div style="flex:1;"><div class="progress"><div class="progress-bar" style="width:${pct}%;"></div></div></div>
                    <div style="width:50px;text-align:right;font-size:13px;">${count}</div>
                  </div>`;
              }).join('')
            : '<p class="text-muted">Sin clientes en el embudo todavía.</p>'}
        </div>
      `;
    }

    async function load() {
      if (!content.isConnected) return;
      content.innerHTML = '<div class="loading">Cargando reporte...</div>';
      try {
        if (!canManagement) {
          const report = await API.dashboard.userReport('me', requestParams());
          if (!content.isConnected) return;
          renderFunnel(report || {});
          return;
        }

        const report = await API.reports.management(managementParams());
        if (!content.isConnected) return;
        if (activeTab === 'personal') renderPersonal(report || {});
        else renderGeneral(report || {});
      } catch (error) {
        if (content.isConnected) content.innerHTML = UI.errorAlert(error.message);
      }
    }

    function setTab(key) {
      activeTab = key;
      container.querySelectorAll('[data-report-tab]').forEach((btn) => {
        btn.className = `btn ${btn.dataset.reportTab === key ? 'btn-primary' : 'btn-secondary'}`;
      });
      if (userField) userField.style.display = key === 'general' ? '' : 'none';
      load();
    }

    container.querySelectorAll('[data-report-tab]').forEach((btn) => {
      btn.addEventListener('click', () => setTab(btn.dataset.reportTab));
    });
    if (userSel) userSel.addEventListener('change', load);
    [fromEl, toEl].forEach((el) => {
      if (el) el.addEventListener('change', load);
    });
    const applyBtn = container.querySelector('#report-apply');
    if (applyBtn) applyBtn.addEventListener('click', load);
    const clearDates = container.querySelector('#report-clear-dates');
    if (clearDates) clearDates.addEventListener('click', () => {
      if (fromEl) fromEl.value = '';
      if (toEl) toEl.value = '';
      load();
    });
    const excelBtn = container.querySelector('#report-excel');
    if (excelBtn) excelBtn.addEventListener('click', async () => {
      try {
        excelBtn.disabled = true;
        UI.toast('Generando Excel con tablas y gráficas...', 'info');
        await API.reports.managementExcel(managementParams());
        UI.toast('Excel del reporte exportado', 'success');
      } catch (error) {
        UI.toast(error.message, 'error');
      } finally {
        excelBtn.disabled = false;
      }
    });
    load();
  },
};
