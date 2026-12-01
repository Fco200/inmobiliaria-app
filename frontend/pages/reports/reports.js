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

    // Top 5 de asesores por módulo (clientes, citas, negocios, cierres, cobros,
    // gastos). Mismo criterio en todos: dinero primero si el módulo maneja
    // dinero, y cantidad como desempate o si no maneja dinero.
    function moduleCards(list) {
      const modules = Array.isArray(list) ? list : [];
      const cards = modules.map((m) => {
        const value = (r) => (m.money ? n(r.amount) : n(r.count));
        const max = Math.max(1, ...m.list.map(value));
        const rows = m.list.map((r) => `
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
            <div style="width:22px;font-weight:700;">${r.position}</div>
            <div style="flex:1;min-width:120px;font-size:13px;font-weight:600;">${UI.escapeHtml(r.asesor || '—')}</div>
            <div style="flex:1;min-width:80px;"><div class="progress"><div class="progress-bar" style="width:${(value(r) / max) * 100}%;"></div></div></div>
            <div style="min-width:120px;text-align:right;font-size:12px;">${m.money ? `${money(r.amount)} · ${n(r.count)}` : n(r.count)}</div>
          </div>`).join('');
        const total = m.money ? `${money(m.total.amount)} · ${n(m.total.count)} registros` : `${n(m.total.count)} registros`;
        return `
          <div class="card">
            <h3 style="margin-top:0;font-size:16px;">${UI.escapeHtml(m.title)} <small class="text-muted" style="font-weight:400;">${total}</small></h3>
            ${rows || '<p class="text-muted">Sin movimientos en el periodo.</p>'}
            <button class="btn btn-secondary" type="button" data-detail-type="${UI.escapeHtml(m.type)}">Ver todo</button>
          </div>`;
      }).join('');
      return `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px;margin-top:14px;">${cards}</div>`;
    }

    // Ventana especial para gerencia: todo el detalle de movimientos, con filtro
    // por tipo. Se abre con "Ver todo" de cada módulo o con el botón general.
    function openDetailWindow(records, modules, initialType) {
      const all = Array.isArray(records) ? records : [];
      const overlay = document.createElement('div');
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.style.cssText = 'position:fixed;inset:0;z-index:9000;background:rgba(15,23,42,.6);display:flex;align-items:center;justify-content:center;padding:16px;';
      const options = [{ value: '', label: 'Todos los movimientos' }]
        .concat((Array.isArray(modules) ? modules : []).map((m) => ({ value: m.type, label: m.title })));
      overlay.innerHTML = `
        <div class="card" style="width:min(1200px,100%);max-height:92vh;display:flex;flex-direction:column;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
            <h3 style="margin:0;flex:1;">Detalle de movimientos</h3>
            <select class="form-control" id="detail-type" style="min-width:220px;">
              ${options.map((o) => `<option value="${UI.escapeHtml(o.value)}">${UI.escapeHtml(o.label)}</option>`).join('')}
            </select>
            <button class="btn btn-secondary" type="button" id="detail-close">Cerrar &times;</button>
          </div>
          <div id="detail-body" style="overflow:auto;"></div>
        </div>`;

      const body = overlay.querySelector('#detail-body');
      const select = overlay.querySelector('#detail-type');
      const paint = () => {
        const list = all.filter((r) => !select.value || r.type === select.value);
        const rows = list.map((r) => `
          <tr>
            <td>${safeDate(r.at)}</td>
            <td>${timeOf(r.at)}</td>
            <td>${UI.escapeHtml(r.asesor || '—')}</td>
            <td>${UI.escapeHtml(r.type || '—')}</td>
            <td>${UI.escapeHtml(r.detail || '—')}</td>
            <td>${UI.escapeHtml(stageLabel(r.status))}</td>
            <td>${n(r.amount) ? money(r.amount) : '—'}</td>
          </tr>`).join('');
        body.innerHTML = `
          <p class="text-muted" style="margin:0 0 8px;font-size:13px;">${list.length} registro${list.length === 1 ? '' : 's'} · del más reciente al más antiguo</p>
          <table class="table">
            <thead><tr><th>Fecha</th><th>Hora</th><th>Asesor</th><th>Tipo</th><th>Detalle</th><th>Estado</th><th>Monto</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="7" class="text-muted">Sin movimientos.</td></tr>'}</tbody>
          </table>`;
      };
      const close = () => overlay.remove();
      select.value = initialType || '';
      select.addEventListener('change', paint);
      overlay.querySelector('#detail-close').addEventListener('click', close);
      overlay.addEventListener('click', (event) => { if (event.target === overlay) close(); });
      document.body.appendChild(overlay);
      paint();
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
        <div class="card mt-2" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <h3 style="margin:0;flex:1;">Mejores 5 asesores por módulo <small class="text-muted" style="font-weight:400;">mismo criterio en todos los módulos</small></h3>
          <button class="btn btn-primary" type="button" id="report-detail-all">Ver todo el detalle</button>
        </div>
        ${moduleCards(report.moduleRankings)}
        ${comparisonTable(report.byUser)}
        ${activeBusinessesTable(report.businesses)}
        ${pendingTicketsTable(report.pendingTickets)}
        ${periodTicketsTable(report.tickets)}
        ${expensesTable(report.expenses)}
      `;

      content.querySelectorAll('[data-detail-type]').forEach((btn) => {
        btn.addEventListener('click', () => openDetailWindow(report.records, report.moduleRankings, btn.dataset.detailType));
      });
      const allBtn = content.querySelector('#report-detail-all');
      if (allBtn) allBtn.addEventListener('click', () => openDetailWindow(report.records, report.moduleRankings, ''));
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
