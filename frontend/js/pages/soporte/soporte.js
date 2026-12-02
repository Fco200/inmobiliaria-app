'use strict';

window.SoportePanel = (() => {
  const TOKEN_KEY = 'soporte_token';
  const USER_KEY = 'soporte_user';

  function getToken() { return localStorage.getItem(TOKEN_KEY); }
  function getSavedUser() {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { return null; }
  }
  function saveSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user || null));
  }
  function clearSession() { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); }

  function escapeHtml(value) {
    const div = document.createElement('div');
    div.textContent = value == null ? '' : String(value);
    return div.innerHTML;
  }

  function fmtDate(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (isNaN(d.getTime())) return escapeHtml(value);
    return d.toLocaleString('es-MX', { timeZone: 'America/Hermosillo', dateStyle: 'short', timeStyle: 'short' });
  }

  function showAlert(box, message, type) {
    if (!box) return;
    box.className = `alert show alert-${type}`;
    box.textContent = message;
  }
  function hideAlert(box) { if (box) { box.className = 'alert'; box.textContent = ''; } }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 800);
  }

  // ── Navegación por pestañas ───────────────────────────────────────────────
  function activarTab(tab) {
    document.querySelectorAll('.sp-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    document.querySelectorAll('.sp-pane').forEach((p) => p.classList.toggle('active', p.id === 'pane-' + tab));
    onTabChanged(tab);
  }

  function initTabs() {
    document.querySelectorAll('.sp-tab').forEach((tab) => {
      tab.addEventListener('click', () => activarTab(tab.dataset.tab));
    });
  }

  // Pausa/reactiva los temporizadores y sockets según la pestaña visible para
  // evitar fugas de memoria y peticiones innecesarias en segundo plano.
  function onTabChanged(tab) {
    if (tab === 'logs') startLogs();
    else stopLogs();
    if (tab === 'chat') startChatTimer();
    else stopChatTimer();
    if (tab === 'sesiones') renderSesiones();
    if (tab === 'solicitudes') renderSolicitudes();
    if (tab === 'usuarios') renderUsuarios();
    if (tab === 'anuncios') renderAnuncios();
    if (tab === 'herramientas') renderHerramientas();
    if (tab === 'actividad') renderActividad();
    if (tab === 'suscriptores') {
      cargarSuscriptores(subsFiltros.page);
      cargarHistorialCampanas();
    }
    if (tab === 'encuestas') {
      if (encuestasVista === 'usuarios') renderEncuestasUsuarios();
      else renderEncuestas();
    }
    if (tab === 'correo') initCorreo();
    if (tab === 'banner') renderBanner();
  }

  // ── Pestaña Usuarios ──────────────────────────────────────────────────────
  let rolesCache = [];
  let usuariosCache = [];
  const usuariosFiltros = { q: '', status: '', role: '' };

  async function renderUsuarios() {
    const box = document.getElementById('usuarios-container');
    box.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando usuarios…</div>';
    try {
      const [usuarios, roles] = await Promise.all([
        window.API.soporte.usuarios(),
        window.API.soporte.roles(),
      ]);
      rolesCache = roles;
      usuariosCache = Array.isArray(usuarios) ? usuarios : [];

      const stats = {
        total: usuariosCache.length,
        activos: usuariosCache.filter((u) => u.status === 'activo').length,
        conectados: usuariosCache.filter((u) => Number(u.sessions) > 0).length,
        push: usuariosCache.filter((u) => Number(u.pushDevices) > 0).length,
      };

      box.innerHTML = `
        <div class="sp-card">
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;">
            <div class="fgroup" style="flex:1 1 220px;">
              <label for="usuarios-search">Buscar</label>
              <input id="usuarios-search" type="text" placeholder="Nombre, usuario, correo o puesto…" value="${escapeHtml(usuariosFiltros.q)}">
            </div>
            <div class="fgroup" style="min-width:130px;">
              <label for="usuarios-status">Estado</label>
              <select id="usuarios-status">
                <option value="">Todos</option>
                <option value="activo" ${usuariosFiltros.status === 'activo' ? 'selected' : ''}>Activos</option>
                <option value="inactivo" ${usuariosFiltros.status === 'inactivo' ? 'selected' : ''}>Inactivos</option>
              </select>
            </div>
            <div class="fgroup" style="min-width:150px;">
              <label for="usuarios-role">Rol</label>
              <select id="usuarios-role">
                <option value="">Todos</option>
                ${roles.map((r) => `<option value="${escapeHtml(r.code)}" ${usuariosFiltros.role === r.code ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('')}
              </select>
            </div>
            <button class="btn btn-gold btn-sm" id="usuarios-refresh" type="button">&#8635; Actualizar</button>
          </div>
        </div>
        <div class="stat-cards">
          <div class="stat-card"><b>${stats.total}</b><span>Total</span></div>
          <div class="stat-card"><b>${stats.activos}</b><span>Activos</span></div>
          <div class="stat-card"><b>${stats.conectados}</b><span>Con sesión activa</span></div>
          <div class="stat-card"><b>${stats.push}</b><span>Con push</span></div>
        </div>
        <div id="usuarios-tabla"></div>
      `;

      const search = document.getElementById('usuarios-search');
      const statusSel = document.getElementById('usuarios-status');
      const roleSel = document.getElementById('usuarios-role');
      search.addEventListener('input', () => {
        usuariosFiltros.q = search.value;
        pintarTablaUsuarios();
      });
      statusSel.addEventListener('change', () => {
        usuariosFiltros.status = statusSel.value;
        pintarTablaUsuarios();
      });
      roleSel.addEventListener('change', () => {
        usuariosFiltros.role = roleSel.value;
        pintarTablaUsuarios();
      });
      document.getElementById('usuarios-refresh').addEventListener('click', renderUsuarios);

      pintarTablaUsuarios();
    } catch (error) {
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  function usuariosFiltrados() {
    const term = usuariosFiltros.q.trim().toLowerCase();
    return usuariosCache.filter((u) => {
      if (usuariosFiltros.status && u.status !== usuariosFiltros.status) return false;
      if (usuariosFiltros.role && (!u.role || u.role.code !== usuariosFiltros.role)) return false;
      if (!term) return true;
      return `${u.name || ''} ${u.username || ''} ${u.email || ''} ${u.position || ''}`.toLowerCase().includes(term);
    });
  }

  function pintarTablaUsuarios() {
    const box = document.getElementById('usuarios-tabla');
    if (!box) return;
    const lista = usuariosFiltrados();
    if (!lista.length) {
      box.innerHTML = '<div class="sp-empty">No hay usuarios que coincidan con los filtros.</div>';
      return;
    }
    box.innerHTML = `
      <div class="sp-card">
        <div class="sp-table-wrap">
          <table>
            <thead><tr>
              <th>Usuario</th><th>Rol</th><th>Accesos</th><th>Estado</th><th>Último acceso</th><th>Acciones</th>
            </tr></thead>
            <tbody>
              ${lista.map((u, i) => renderUsuarioRow(u, i)).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    box.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        const id = btn.dataset.id;
        if (action === 'toggle') toggleUsuario(id, btn);
        else if (action === 'edit') editarUsuario(id);
        else if (action === 'reset') resetPassword(id);
        else if (action === 'sessions') cerrarSesionesUsuario(id);
        else if (action === 'activity') verActividadUsuario(id);
        else if (action === 'delete') eliminarUsuario(id);
      });
    });
    box.querySelectorAll('[data-role-select]').forEach((sel) => {
      sel.addEventListener('change', () => changeRole(sel, sel.dataset.userId, sel.value));
    });
  }

  function renderUsuarioRow(u, i) {
    const roleCode = u.role ? u.role.code : '—';
    const roleName = u.role ? u.role.name : '—';
    const isSoporte = roleCode === 'superadmin';
    const isSelf = String(u._id) === String((getSavedUser() || {}).id || '');
    const options = rolesCache.map((r) =>
      `<option value="${r._id}" ${roleCode === r.code ? 'selected' : ''}>${escapeHtml(r.name)}</option>`
    ).join('');
    const conectado = Number(u.sessions) > 0;

    return `
      <tr>
        <td>
          <div style="font-weight:600;">${escapeHtml(u.name)} ${isSelf ? '<span class="badge badge-role">tú</span>' : ''}</div>
          <div style="color:var(--text-muted);font-size:11px;">@${escapeHtml(u.username)} · ${escapeHtml(u.email)}</div>
          ${u.position ? `<div style="color:var(--text-muted);font-size:11px;">${escapeHtml(u.position)}</div>` : ''}
        </td>
        <td>
          ${isSoporte
            ? `<span class="badge badge-role">${escapeHtml(roleName)}</span>`
            : `<select class="role-select" data-role-select data-user-id="${u._id}" style="background:var(--bg-2);border:1px solid var(--border);color:var(--text);border-radius:7px;padding:5px 8px;font-size:12px;">${options}</select>`
          }
        </td>
        <td style="font-size:12px;">
          <div>${conectado ? '<span class="badge badge-on">En línea</span>' : '<span class="badge badge-off">Sin sesión</span>'} <span style="color:var(--text-muted);">${u.sessions || 0} sesión(es)</span></div>
          <div style="color:var(--text-muted);font-size:11px;margin-top:3px;">${u.pushDevices ? `&#128276; ${u.pushDevices} dispositivo(s) push` : 'Sin push'}</div>
          ${u.lastSeenAt ? `<div style="color:var(--text-muted);font-size:11px;">Visto: ${fmtDate(u.lastSeenAt)}</div>` : ''}
        </td>
        <td><span class="badge ${u.status === 'activo' ? 'badge-on' : 'badge-off'}">${escapeHtml(u.status)}</span></td>
        <td style="font-size:12px;">${fmtDate(u.lastLoginAt)}</td>
        <td>
          <div class="row-actions" style="flex-wrap:wrap;">
            <button class="btn btn-ghost btn-sm" data-action="edit" data-id="${u._id}" title="Editar datos">&#9998; Editar</button>
            ${isSoporte ? '' : `
              <button class="btn btn-ghost btn-sm" data-action="reset" data-id="${u._id}" title="Cambiar contraseña">&#128273; Contraseña</button>
              <button class="btn btn-ghost btn-sm" data-action="sessions" data-id="${u._id}" title="Cerrar todas sus sesiones">&#128274; Sesiones</button>
              <button class="btn btn-ghost btn-sm" data-action="toggle" data-id="${u._id}">${u.status === 'activo' ? 'Desactivar' : 'Activar'}</button>
            `}
            <button class="btn btn-ghost btn-sm" data-action="activity" data-id="${u._id}" title="Ver actividad">&#128269; Actividad</button>
            ${isSoporte || isSelf ? '' : `<button class="btn btn-danger btn-sm" data-action="delete" data-id="${u._id}" title="Eliminar usuario">&#128465; Eliminar</button>`}
          </div>
        </td>
      </tr>
    `;
  }

  function editarUsuario(id) {
    const user = usuariosCache.find((u) => String(u._id) === String(id));
    if (!user) return;
    const isSoporte = user.role && user.role.code === 'superadmin';
    const roleOptions = rolesCache.map((r) =>
      `<option value="${r._id}" ${user.role && user.role.code === r.code ? 'selected' : ''}>${escapeHtml(r.name)}</option>`
    ).join('');

    const modal = UI.openModal({
      title: `Editar usuario — ${escapeHtml(user.name)}`,
      size: 560,
      body: `
        <div class="form-grid">
          <div class="fgroup fgroup-full">
            <label for="eu-name">Nombre completo</label>
            <input id="eu-name" type="text" value="${escapeHtml(user.name || '')}">
          </div>
          <div class="fgroup">
            <label for="eu-username">Usuario</label>
            <input id="eu-username" type="text" value="${escapeHtml(user.username || '')}" ${isSoporte ? 'disabled' : ''}>
          </div>
          <div class="fgroup">
            <label for="eu-email">Correo</label>
            <input id="eu-email" type="email" value="${escapeHtml(user.email || '')}" ${isSoporte ? 'disabled' : ''}>
          </div>
          <div class="fgroup">
            <label for="eu-phone">Teléfono</label>
            <input id="eu-phone" type="tel" value="${escapeHtml(user.phone || '')}">
          </div>
          <div class="fgroup">
            <label for="eu-position">Puesto</label>
            <input id="eu-position" type="text" value="${escapeHtml(user.position || '')}">
          </div>
          <div class="fgroup">
            <label for="eu-role">Rol</label>
            <select id="eu-role" ${isSoporte ? 'disabled' : ''}>${roleOptions}</select>
          </div>
          <div class="fgroup">
            <label for="eu-status">Estado</label>
            <select id="eu-status" ${isSoporte ? 'disabled' : ''}>
              <option value="activo" ${user.status === 'activo' ? 'selected' : ''}>Activo</option>
              <option value="inactivo" ${user.status === 'inactivo' ? 'selected' : ''}>Inactivo</option>
            </select>
          </div>
        </div>
        ${isSoporte ? '<p style="color:var(--text-muted);font-size:12px;margin:12px 0 0;">El acceso, rol y estado de la cuenta de soporte están protegidos.</p>' : ''}
        <div id="eu-error" class="alert alert-error"></div>
      `,
      footer: `
        <button class="btn btn-ghost" type="button" data-cancel>Cancelar</button>
        <button class="btn btn-gold" type="button" data-ok>Guardar cambios</button>
      `,
    });

    const bodyEl = modal.bodyEl;
    const overlay = bodyEl.closest('#modal-overlay');
    if (!overlay) return;
    overlay.querySelector('[data-cancel]').addEventListener('click', () => UI.closeModal());
    const errBox = bodyEl.querySelector('#eu-error');
    overlay.querySelector('[data-ok]').addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      const payload = {
        name: bodyEl.querySelector('#eu-name').value.trim(),
        phone: bodyEl.querySelector('#eu-phone').value.trim(),
        position: bodyEl.querySelector('#eu-position').value.trim(),
      };
      if (!isSoporte) {
        payload.username = bodyEl.querySelector('#eu-username').value.trim();
        payload.email = bodyEl.querySelector('#eu-email').value.trim();
        payload.role = bodyEl.querySelector('#eu-role').value;
        payload.status = bodyEl.querySelector('#eu-status').value;
      }
      if (!payload.name) { showModalError(errBox, 'El nombre es obligatorio.'); return; }
      btn.disabled = true;
      try {
        await window.API.soporte.actualizarUsuario(user._id, payload);
        UI.closeModal();
        renderUsuarios();
      } catch (error) {
        btn.disabled = false;
        showModalError(errBox, error.message || 'No se pudo actualizar el usuario.');
      }
    });
  }

  async function toggleUsuario(id, btn) {
    const user = usuariosCache.find((u) => String(u._id) === String(id));
    if (!user) return;
    const next = user.status === 'activo' ? 'inactivo' : 'activo';
    const ok = await UI.confirm(`¿${next === 'activo' ? 'Activar' : 'Desactivar'} a ${user.name}?`);
    if (!ok) return;
    btn.disabled = true;
    try {
      await window.API.soporte.actualizarUsuario(id, { status: next });
      renderUsuarios();
    } catch (error) {
      alert(error.message);
      renderUsuarios();
    }
  }

  async function changeRole(sel, userId, value) {
    const roleId = value || (sel && sel.value);
    if (!roleId) return;
    const ok = await UI.confirm('¿Cambiar el rol de este usuario?');
    if (!ok) { renderUsuarios(); return; }
    try {
      await window.API.soporte.actualizarUsuario(userId, { role: roleId });
      renderUsuarios();
    } catch (error) {
      alert(error.message);
      renderUsuarios();
    }
  }

  async function cerrarSesionesUsuario(id) {
    const user = usuariosCache.find((u) => String(u._id) === String(id));
    if (!user) return;
    const ok = await UI.confirm(`¿Cerrar todas las sesiones de ${user.name}? Deberá iniciar sesión de nuevo en todos sus dispositivos.`);
    if (!ok) return;
    try {
      const res = await window.API.soporte.revocarSesionesUsuario(id);
      alert(`Sesiones cerradas: ${(res && res.cerradas) || 0}.`);
      renderUsuarios();
    } catch (error) {
      alert(error.message);
    }
  }

  async function verActividadUsuario(id) {
    actividadUserId = String(id);
    actividadPagina = 1;
    await cargarUsuariosActividad();
    const sel = document.getElementById('act-user');
    if (sel) sel.value = actividadUserId;
    activarTab('actividad');
  }

  async function eliminarUsuario(id) {
    const user = usuariosCache.find((u) => String(u._id) === String(id));
    if (!user) return;
    const ok = await UI.confirm(
      `¿Eliminar definitivamente a ${user.name} (${user.email})? Se cerrarán sus sesiones, se borrarán sus avisos y sus dispositivos push. Esta acción no se puede deshacer.`
    );
    if (!ok) return;
    try {
      const res = await window.API.soporte.eliminarUsuario(id);
      alert((res && res.message) || 'Usuario eliminado.');
      renderUsuarios();
    } catch (error) {
      alert(error.message);
    }
  }

  function generarPassword(longitud = 12) {
    const mayus = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const minus = 'abcdefghijkmnopqrstuvwxyz';
    const nums = '23456789';
    const symbols = '!@#$%&*';
    const all = mayus + minus + nums + symbols;
    const pick = (set) => set[Math.floor(Math.random() * set.length)];
    const chars = [pick(mayus), pick(minus), pick(nums), pick(symbols)];
    while (chars.length < longitud) chars.push(pick(all));
    for (let i = chars.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
  }

  function resetPassword(id) {
    const user = usuariosCache.find((u) => String(u._id) === String(id));
    if (!user) return;
    const sugerida = generarPassword();

    const modal = UI.openModal({
      title: `Cambiar contraseña — ${escapeHtml(user.name)}`,
      size: 500,
      body: `
        <p style="color:var(--text-muted);font-size:13px;margin-top:0;">
          La nueva contraseña debe tener al menos 8 caracteres e incluir mayúsculas, minúsculas y números.
          Al guardarla se cerrarán todas las sesiones de <strong>${escapeHtml(user.name)}</strong>.
        </p>
        <div class="fgroup fgroup-full">
          <label for="pw-new">Nueva contraseña</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input id="pw-new" type="text" autocomplete="new-password" value="${escapeHtml(sugerida)}" style="flex:1 1 200px;">
            <button class="btn btn-ghost btn-sm" type="button" data-generate title="Generar otra contraseña">&#8635; Generar</button>
            <button class="btn btn-ghost btn-sm" type="button" data-copy title="Copiar contraseña">&#128203; Copiar</button>
          </div>
        </div>
        <div id="pw-error" class="alert alert-error"></div>
      `,
      footer: `
        <button class="btn btn-ghost" type="button" data-cancel>Cancelar</button>
        <button class="btn btn-gold" type="button" data-ok>Restablecer contraseña</button>
      `,
    });

    const bodyEl = modal.bodyEl;
    const overlay = bodyEl.closest('#modal-overlay');
    if (!overlay) return;
    const input = bodyEl.querySelector('#pw-new');
    const errBox = bodyEl.querySelector('#pw-error');
    overlay.querySelector('[data-cancel]').addEventListener('click', () => UI.closeModal());
    bodyEl.querySelector('[data-generate]').addEventListener('click', () => {
      input.value = generarPassword();
      input.focus();
      input.select();
    });
    bodyEl.querySelector('[data-copy]').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(input.value);
        showModalError(errBox, '');
        errBox.className = 'alert alert-success show';
        errBox.textContent = 'Contraseña copiada al portapapeles.';
      } catch (error) {
        input.focus();
        input.select();
        document.execCommand && document.execCommand('copy');
      }
    });
    overlay.querySelector('[data-ok]').addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      const newPassword = input.value;
      if (!newPassword || newPassword.length < 8) return showModalError(errBox, 'La contraseña debe tener al menos 8 caracteres.');
      if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        return showModalError(errBox, 'Debe incluir mayúsculas, minúsculas y números.');
      }
      btn.disabled = true;
      try {
        await window.API.soporte.restablecerPassword(user._id, { newPassword });
        UI.closeModal();
        alert(`Contraseña actualizada para ${user.name}. Sesiones cerradas.`);
        renderUsuarios();
      } catch (error) {
        btn.disabled = false;
        showModalError(errBox, error.message || 'No se pudo cambiar la contraseña.');
      }
    });
    setTimeout(() => { input.focus(); input.select(); }, 120);
  }

  // ── Pestaña Actividad del equipo ──────────────────────────────────────────
  let actividadPagina = 1;
  let actividadUserId = '';
  let actividadUsuariosCargados = false;
  let actividadLogsCache = [];

  async function cargarUsuariosActividad(force) {
    const sel = document.getElementById('act-user');
    if (!sel) return;
    if (actividadUsuariosCargados && !force) return;
    try {
      const usuarios = await window.API.soporte.usuarios();
      const current = sel.value || actividadUserId;
      sel.innerHTML = '<option value="">Todo el equipo</option>' +
        usuarios.map((u) => `<option value="${u._id}">${escapeHtml(u.name || u.username || 'Usuario')}${u.role ? ` · ${escapeHtml(u.role.name || u.role.code)}` : ''}</option>`).join('');
      if (current) sel.value = current;
      actividadUsuariosCargados = true;
    } catch (error) { /* se conserva la lista previa */ }
  }

  function filtrosActividad() {
    const val = (id) => {
      const el = document.getElementById(id);
      return el ? el.value : '';
    };
    return {
      page: actividadPagina,
      limit: Number(val('act-limit')) || 50,
      userId: val('act-user'),
      scope: val('act-scope'),
      action: val('act-action').trim(),
      q: val('act-q').trim(),
      from: val('act-from'),
      to: val('act-to'),
    };
  }

  function renderResumenActividad(d, params) {
    const box = document.getElementById('act-resumen');
    if (!box) return;
    const summary = (d && d.summary) || {};
    const byUser = (d && d.byUser) || [];
    const topAction = summary.byAction && summary.byAction[0];
    const topScope = summary.byScope && summary.byScope[0];
    const alcance = params.userId
      ? (byUser.find((u) => String(u.userId) === String(params.userId)) || {}).name || 'Usuario'
      : 'Todo el equipo';

    box.innerHTML = `
      <div class="stat-cards">
        <div class="stat-card"><b>${d.total || 0}</b><span>Eventos</span></div>
        <div class="stat-card"><b>${escapeHtml(alcance)}</b><span>Alcance</span></div>
        <div class="stat-card"><b>${topAction ? escapeHtml(topAction.count) : 0}</b><span>${topAction ? escapeHtml(topAction.action) : 'Sin acciones'}</span></div>
        <div class="stat-card"><b>${topScope ? escapeHtml(topScope.count) : 0}</b><span>${topScope ? escapeHtml(topScope.scope) : 'Sin módulo'}</span></div>
      </div>
      <div class="sp-card" style="display:flex;gap:18px;flex-wrap:wrap;">
        <div style="flex:1 1 220px;">
          <h3 style="margin:0 0 8px;font-size:13px;">Acciones más frecuentes</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${(summary.byAction || []).length
              ? summary.byAction.map((a) => `<span class="role-chip" title="${a.count} eventos">${escapeHtml(a.action)} · ${a.count}</span>`).join('')
              : '<span style="color:var(--text-muted);font-size:12px;">Sin datos.</span>'}
          </div>
        </div>
        <div style="flex:1 1 220px;">
          <h3 style="margin:0 0 8px;font-size:13px;">Módulos con actividad</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${(summary.byScope || []).length
              ? summary.byScope.map((s) => `<span class="role-chip">${escapeHtml(s.scope)} · ${s.count}</span>`).join('')
              : '<span style="color:var(--text-muted);font-size:12px;">Sin datos.</span>'}
          </div>
        </div>
        <div style="flex:1 1 220px;">
          <h3 style="margin:0 0 8px;font-size:13px;">Usuarios más activos</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${byUser.length
              ? byUser.slice(0, 6).map((u) => `<button type="button" class="role-chip" data-act-user="${u.userId}" title="Filtrar por este usuario" style="cursor:pointer;border:none;font-family:inherit;">${escapeHtml(u.name)} · ${u.count}</button>`).join('')
              : '<span style="color:var(--text-muted);font-size:12px;">Sin datos.</span>'}
          </div>
        </div>
      </div>
    `;

    box.querySelectorAll('[data-act-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        actividadUserId = btn.dataset.actUser;
        const sel = document.getElementById('act-user');
        if (sel) sel.value = actividadUserId;
        actividadPagina = 1;
        renderActividad();
      });
    });
  }

  function renderListaActividad(d) {
    const box = document.getElementById('actividad-container');
    if (!box) return;
    const logs = (d && d.logs) || [];
    actividadLogsCache = logs;
    if (!logs.length) {
      box.innerHTML = '<div class="sp-empty">No hay actividad que coincida con los filtros.</div>';
      return;
    }

    box.innerHTML = `
      <div class="sp-card">
        <div class="sp-logs">
          ${logs.map((l, index) => {
            const u = l.user || {};
            return `
              <div class="log-row" style="align-items:flex-start;">
                <span class="log-time" style="min-width:112px;">${fmtDate(l.createdAt)}</span>
                <span class="log-badge log-badge-INFO">${escapeHtml(l.action || 'evento')}</span>
                <span class="log-msg">
                  <strong>${escapeHtml(u.name || 'Usuario eliminado')}</strong>
                  ${u.email ? `<small style="color:var(--text-muted);"> · ${escapeHtml(u.email)}</small>` : ''}
                  <br>${escapeHtml(l.message || '')}
                  <small style="color:var(--text-muted);display:block;margin-top:2px;">${escapeHtml(l.entityType || 'sistema')}</small>
                </span>
                ${l.data ? `<button class="btn btn-ghost btn-sm" type="button" data-log-detail="${index}">Detalle</button>` : ''}
              </div>`;
          }).join('')}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px;">
          <span style="color:var(--text-muted);font-size:12px;">Página ${d.page || 1} de ${d.pages || 1} · ${d.total || 0} eventos</span>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-ghost btn-sm" type="button" data-act-page="prev" ${d.page <= 1 ? 'disabled' : ''}>&#8592; Anterior</button>
            <button class="btn btn-ghost btn-sm" type="button" data-act-page="next" ${d.page >= d.pages ? 'disabled' : ''}>Siguiente &#8594;</button>
          </div>
        </div>
      </div>
    `;

    box.querySelectorAll('[data-log-detail]').forEach((btn) => {
      btn.addEventListener('click', () => verDetalleActividad(Number(btn.dataset.logDetail)));
    });
    box.querySelectorAll('[data-act-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        actividadPagina = btn.dataset.actPage === 'next'
          ? Math.min((d.pages || 1), (d.page || 1) + 1)
          : Math.max(1, (d.page || 1) - 1);
        renderActividad();
      });
    });
  }

  function verDetalleActividad(index) {
    const log = actividadLogsCache[index];
    if (!log) return;
    UI.openModal({
      title: 'Detalle del evento',
      size: 620,
      body: `
        <div class="kv-grid" style="margin-bottom:12px;">
          <div class="kv"><b>${escapeHtml(log.action || '—')}</b><span>Acción</span></div>
          <div class="kv"><b>${escapeHtml(log.entityType || '—')}</b><span>Entidad</span></div>
          <div class="kv"><b>${escapeHtml((log.user && (log.user.name || log.user.email)) || '—')}</b><span>Usuario</span></div>
          <div class="kv"><b>${fmtDate(log.createdAt)}</b><span>Fecha</span></div>
        </div>
        <p style="margin:0 0 10px;">${escapeHtml(log.message || 'Sin descripción.')}</p>
        ${log.data ? `<pre style="background:var(--bg-2);border:1px solid var(--border);border-radius:8px;padding:12px;font-size:12px;overflow:auto;max-height:280px;">${escapeHtml(JSON.stringify(log.data, null, 2))}</pre>` : ''}
      `,
      footer: '<button class="btn btn-gold" type="button" data-close>Cerrar</button>',
    });
  }

  async function renderActividad() {
    const box = document.getElementById('actividad-container');
    if (!box) return;
    await cargarUsuariosActividad();
    const params = filtrosActividad();
    actividadUserId = params.userId;
    box.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando actividad…</div>';
    try {
      const d = await window.API.soporte.actividadEquipo(params);
      renderResumenActividad(d, params);
      renderListaActividad(d);
    } catch (error) {
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  function csvCell(value) {
    const text = String(value == null ? '' : value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  async function exportarActividad() {
    const btn = document.getElementById('act-export');
    if (btn) { btn.disabled = true; btn.textContent = 'Exportando…'; }
    try {
      const base = filtrosActividad();
      const rows = [['Fecha', 'Usuario', 'Correo', 'Acción', 'Entidad', 'Mensaje']];
      let page = 1;
      let pages = 1;
      do {
        const d = await window.API.soporte.actividadEquipo(Object.assign({}, base, { page, limit: 200 }));
        (d.logs || []).forEach((l) => {
          const u = l.user || {};
          rows.push([
            l.createdAt ? new Date(l.createdAt).toISOString() : '',
            u.name || 'Usuario eliminado',
            u.email || '',
            l.action || '',
            l.entityType || '',
            l.message || '',
          ]);
        });
        pages = d.pages || 1;
        page += 1;
      } while (page <= pages && page <= 10);

      const csv = '\ufeff' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
      downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `actividad_${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (error) {
      alert(error.message || 'No se pudo exportar la actividad.');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '⬇ Exportar CSV'; }
    }
  }

  function initActividad() {
    cargarUsuariosActividad();
    const apply = document.getElementById('act-apply');
    if (apply) apply.addEventListener('click', () => { actividadPagina = 1; renderActividad(); });
    const clear = document.getElementById('act-clear');
    if (clear) clear.addEventListener('click', () => {
      ['act-user', 'act-scope', 'act-action', 'act-q', 'act-from', 'act-to'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      const limit = document.getElementById('act-limit');
      if (limit) limit.value = '50';
      actividadUserId = '';
      actividadPagina = 1;
      renderActividad();
    });
    const search = document.getElementById('act-q');
    if (search) search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); actividadPagina = 1; renderActividad(); }
    });
    const userSel = document.getElementById('act-user');
    if (userSel) userSel.addEventListener('change', () => { actividadPagina = 1; renderActividad(); });
    const scopeSel = document.getElementById('act-scope');
    if (scopeSel) scopeSel.addEventListener('change', () => { actividadPagina = 1; renderActividad(); });
    const exportBtn = document.getElementById('act-export');
    if (exportBtn) exportBtn.addEventListener('click', exportarActividad);
  }

  // ── Pestaña Config ────────────────────────────────────────────────────────
  async function renderConfig() {
    const box = document.getElementById('config-container');
    box.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando configuración…</div>';
    try {
      const [configs, sopConfig] = await Promise.all([
        window.API.soporte.config(),
        window.API.soporte.soporteConfig(),
      ]);
      const byKey = {};
      configs.forEach((c) => { byKey[c.key] = c; });

      const def = (key, fallback) => byKey[key] ? byKey[key].value : fallback;
      const sp = (k) => escapeHtml(sopConfig[k] || '');

      box.innerHTML = `
        <div class="sp-card">
          <h3 style="margin-bottom:16px;">Datos de la Inmobiliaria</h3>
          <form id="config-empresa-form">
            <div class="form-grid">
              <div class="fgroup">
                <label>Nombre de la inmobiliaria</label>
                <input name="empresa.nombre" value="${escapeHtml(def('empresa.nombre', ''))}">
              </div>
              <div class="fgroup">
                <label>Teléfonos (separados por coma)</label>
                <input name="empresa.telefonos" value="${escapeHtml(def('empresa.telefonos', ''))}">
              </div>
              <div class="fgroup">
                <label>URL del logo</label>
                <input name="empresa.logo" value="${escapeHtml(def('empresa.logo', ''))}">
              </div>
              <div class="fgroup">
                <label>Comisión base (%)</label>
                <input name="comisiones.base" type="number" value="${escapeHtml(def('comisiones.base', '5'))}">
              </div>
            </div>
            <div style="margin-top:18px;display:flex;gap:10px;">
              <button class="btn btn-gold" type="submit">Guardar ajustes</button>
            </div>
            <div class="alert" id="config-alert"></div>
          </form>
        </div>

        <div class="sp-card">
          <h3 style="margin-bottom:16px;">Datos de Soporte Técnico</h3>
          <p style="margin:0 0 16px;color:var(--text-muted);font-size:13px;">
            Estos datos se muestran en el módulo <b>Ayuda</b> para todos los usuarios del sistema.
            Solo el panel de soporte puede modificarlos (el administrador del CRM ya no tiene acceso a ellos).
          </p>
          <form id="config-soporte-form">
            <div class="form-grid">
              <div class="fgroup">
                <label>Nombre del soporte</label>
                <input name="name" value="${sp('name')}" placeholder="Ej. Juan Pérez">
              </div>
              <div class="fgroup">
                <label>Cargo / Título</label>
                <input name="title" value="${sp('title')}" placeholder="Ej. Gerente general">
              </div>
              <div class="fgroup">
                <label>WhatsApp (con código de país)</label>
                <input name="whatsapp" value="${sp('whatsapp')}" placeholder="Ej. 5216623188580">
              </div>
              <div class="fgroup">
                <label>Correo de soporte</label>
                <input name="email" type="email" value="${sp('email')}" placeholder="soporte@inmobles.com">
              </div>
              <div class="fgroup">
                <label>Facebook</label>
                <input name="facebook" value="${sp('facebook')}" placeholder="https://facebook.com/...">
              </div>
              <div class="fgroup">
                <label>Instagram</label>
                <input name="instagram" value="${sp('instagram')}" placeholder="https://instagram.com/...">
              </div>
              <div class="fgroup">
                <label>URL de la foto</label>
                <input name="photo" value="${sp('photo')}" placeholder="https://.../foto.png">
              </div>
              <div class="fgroup fgroup-full">
                <label>Mensaje de introducción</label>
                <input name="intro" value="${sp('intro')}" placeholder="¿Necesitas ayuda? Escríbenos...">
              </div>
            </div>
            <div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap;">
              <button class="btn btn-gold" type="submit">Guardar datos de soporte</button>
              <a class="btn btn-ghost" href="ayuda.html" target="_blank" rel="noopener">Ver página de ayuda</a>
            </div>
            <div class="alert" id="soporte-config-alert"></div>
          </form>
        </div>
      `;

      document.getElementById('config-empresa-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.target;
        const alertBox = document.getElementById('config-alert');
        hideAlert(alertBox);
        const campos = [
          'empresa.nombre',
          'empresa.telefonos',
          'empresa.logo',
          'comisiones.base',
        ];
        try {
          for (const key of campos) {
            const input = form.querySelector(`[name="${key}"]`);
            await window.API.soporte.guardarConfig({ key, value: input ? input.value : '' });
          }
          showAlert(alertBox, 'Ajustes guardados correctamente.', 'success');
          setTimeout(() => hideAlert(alertBox), 3000);
        } catch (error) {
          showAlert(alertBox, error.message, 'error');
        }
      });

      document.getElementById('config-soporte-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.target;
        const alertBox = document.getElementById('soporte-config-alert');
        hideAlert(alertBox);
        const campos = ['name', 'title', 'whatsapp', 'email', 'facebook', 'instagram', 'photo', 'intro'];
        const payload = {};
        campos.forEach((name) => {
          const input = form.querySelector(`[name="${name}"]`);
          payload[name] = input ? input.value : '';
        });
        try {
          await window.API.soporte.guardarSoporteConfig(payload);
          showAlert(alertBox, 'Datos de soporte guardados correctamente.', 'success');
          setTimeout(() => hideAlert(alertBox), 3000);
        } catch (error) {
          showAlert(alertBox, error.message, 'error');
        }
      });
    } catch (error) {
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  // ── Pestaña Resumen ───────────────────────────────────────────────────────
  function fmtBytes(bytes) {
    if (!bytes && bytes !== 0) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let n = bytes;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
    return `${n.toFixed(1)} ${units[i]}`;
  }

  function fmtUptime(seconds) {
    const s = Math.floor(seconds || 0);
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${d}d ${h}h ${m}m`;
  }

  async function renderResumen() {
    const box = document.getElementById('resumen-container');
    box.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando resumen…</div>';
    try {
      const r = await window.API.soporte.resumen();
      const dbOk = r.baseDatos && r.baseDatos.estado === 'conectado';
      const conteos = r.conteos || {};

      const counts = [
        ['Usuarios', conteos.usuarios], ['Clientes', conteos.clientes], ['Propiedades', conteos.propiedades],
        ['Inventario', conteos.inventario], ['Negocios', conteos.negocios], ['Citas', conteos.citas],
        ['Tareas', conteos.tareas], ['Metas', conteos.metas], ['Gastos', conteos.gastos],
        ['Documentos', conteos.documentos], ['Sesiones activas', conteos.sesiones], ['Avisos', conteos.avisos],
      ];

      const roleRows = Object.entries(r.usuariosPorRol || {}).map(([code, v]) => `
        <div class="kv">
          <b>${v.total}</b>
          <span>${escapeHtml(v.name || code)} (${v.activos} activos)</span>
        </div>
      `).join('');

      box.innerHTML = `
        <div class="stat-cards">
          <div class="stat-card"><b style="color:${dbOk ? 'var(--success)' : 'var(--danger)'}">${dbOk ? 'En línea' : 'Caído'}</b><span>Base de datos</span></div>
          <div class="stat-card"><b>${conteos.usuarios || 0}</b><span>Usuarios</span></div>
          <div class="stat-card"><b>${r.sesionesActivas || 0}</b><span>Sesiones activas</span></div>
          <div class="stat-card"><b>${fmtUptime(r.fechas && r.fechas.uptime)}</b><span>Uptime</span></div>
        </div>

        <div class="sp-card">
          <h3 style="margin-bottom:14px;">Estado del servidor</h3>
          <div class="kv-grid">
            <div class="kv"><b>${escapeHtml(r.servidor.hostname || '—')}</b><span>Hostname</span></div>
            <div class="kv"><b>${escapeHtml(r.baseDatos.nombre || '—')}</b><span>Base de datos</span></div>
            <div class="kv"><b class="${dbOk ? '' : 'estado-bad'}">${escapeHtml(r.baseDatos.estado || '—')}</b><span>Estado conexión</span></div>
            <div class="kv"><b>${escapeHtml(r.servidor.plataforma || '—')}</b><span>Plataforma</span></div>
            <div class="kv"><b>${escapeHtml(r.servidor.arquitectura || '—')}</b><span>Arquitectura</span></div>
            <div class="kv"><b>${r.servidor.cpus || 0}</b><span>CPUs</span></div>
            <div class="kv"><b>${fmtBytes(r.servidor.memoriaTotal)}</b><span>Memoria total</span></div>
            <div class="kv"><b>${fmtBytes(r.servidor.memoriaLibre)}</b><span>Memoria libre</span></div>
          </div>
        </div>

        <div class="sp-card">
          <h3 style="margin-bottom:14px;">Registros por módulo</h3>
          <div class="kv-grid">
            ${counts.map(([label, n]) => `<div class="kv"><b>${n || 0}</b><span>${label}</span></div>`).join('')}
          </div>
        </div>

        <div class="sp-card">
          <h3 style="margin-bottom:14px;">Usuarios por rol</h3>
          <div class="kv-grid">${roleRows || '<div class="sp-empty">Sin datos</div>'}</div>
        </div>
      `;
    } catch (error) {
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  // ── Pestaña Sesiones ──────────────────────────────────────────────────────
  function deviceLabel(ua) {
    if (!ua) return 'Dispositivo desconocido';
    let browser = 'Navegador';
    if (/Edg\//.test(ua)) browser = 'Edge';
    else if (/OPR\//.test(ua)) browser = 'Opera';
    else if (/Chrome\//.test(ua)) browser = 'Chrome';
    else if (/Firefox\//.test(ua)) browser = 'Firefox';
    else if (/Safari\//.test(ua)) browser = 'Safari';
    let os = 'desconocido';
    if (/Windows/.test(ua)) os = 'Windows';
    else if (/Android/.test(ua)) os = 'Android';
    else if (/iPhone|iPad/.test(ua)) os = 'iOS';
    else if (/Mac OS X/.test(ua)) os = 'macOS';
    else if (/Linux/.test(ua)) os = 'Linux';
    return `${browser} · ${os}`;
  }

  async function renderSesiones() {
    const box = document.getElementById('sesiones-container');
    box.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando sesiones…</div>';
    try {
      const sesiones = await window.API.soporte.sesiones({ limit: 300 });
      if (!sesiones.length) {
        box.innerHTML = '<div class="sp-empty">No hay sesiones activas.</div>';
        return;
      }

      box.innerHTML = `
        <div class="sp-card sp-table-wrap">
          <table class="mega-table">
            <thead><tr>
              <th>Usuario</th><th>Rol</th><th>Dispositivo</th><th>Duración</th><th>IP</th><th>Última actividad</th><th>Expira</th><th>Estado</th><th></th>
            </tr></thead>
            <tbody>
              ${sesiones.map((s) => {
                const u = s.user || {};
                const isCurrent = s.isCurrent;
                const role = s.role || {};
                return `
                  <tr>
                    <td>
                      <strong>${escapeHtml(u.name || 'Usuario')}</strong>
                      ${isCurrent ? ' <span class="badge badge-role">actual</span>' : ''}
                      <br><small class="text-muted">${escapeHtml(u.email || '')}</small>
                    </td>
                    <td>
                      ${role.code ? `<span class="role-chip">${escapeHtml(role.name || role.code)}</span>` : '<span style="color:var(--text-muted)">—</span>'}
                    </td>
                    <td>${escapeHtml(deviceLabel(s.device))}</td>
                    <td>${s.remember ? '<span class="badge badge-on">Recordada</span>' : '<span class="badge badge-off">Temporal</span>'}</td>
                    <td>${escapeHtml(s.ip || '—')}</td>
                    <td>${fmtDate(s.lastSeenAt)}</td>
                    <td>${fmtDate(s.expiresAt)}</td>
                    <td>${isCurrent ? '<span class="badge badge-role">Este panel</span>' : '<span class="badge badge-on">Activa</span>'}</td>
                    <td><button class="btn btn-danger btn-sm" data-rs="${s._id}" ${isCurrent ? 'disabled' : ''}>Cerrar Sesión</button></td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;

      box.querySelectorAll('[data-rs]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!confirm('¿Cerrar esta sesión? El dispositivo perderá el acceso.')) return;
          try {
            await window.API.soporte.revocarSesion(btn.dataset.rs);
            renderSesiones();
          } catch (error) { alert(error.message); }
        });
      });
    } catch (error) {
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  function initSesiones() {
    const btn = document.getElementById('btn-sesiones-refresh');
    if (btn) btn.addEventListener('click', renderSesiones);
    renderSesiones();
  }

  // ── Pestaña Avisos ────────────────────────────────────────────────────────
  function prioBadge(p) {
    const cls = p === 'urgente' ? 'prio-urgente' : p === 'importante' ? 'prio-importante' : 'prio-normal';
    return `<span class="prio ${cls}">${escapeHtml(p)}</span>`;
  }

  async function renderAnuncios() {
    const box = document.getElementById('anuncios-container');
    box.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando avisos…</div>';
    try {
      const anuncios = await window.API.soporte.anuncios();
      if (!anuncios.length) {
        box.innerHTML = '<div class="sp-empty">No hay avisos publicados.</div>';
        return;
      }
      box.innerHTML = `
        <div class="sp-card sp-table-wrap">
          <table class="mega-table">
            <thead><tr><th>Título</th><th>Mensaje</th><th>Prioridad</th><th>Autor</th><th>Fecha</th><th>Vence</th><th>Lecturas</th><th></th></tr></thead>
            <tbody>
              ${anuncios.map((a) => `
                <tr>
                  <td><strong>${escapeHtml(a.title)}</strong></td>
                  <td>${escapeHtml(a.message || '')}</td>
                  <td>${prioBadge(a.priority)}</td>
                  <td>${escapeHtml((a.author && (a.author.name || a.author.email)) || '—')}</td>
                  <td>${fmtDate(a.createdAt)}</td>
                  <td>${a.expiresAt ? fmtDate(a.expiresAt) : '<span class="prio prio-normal">Sin vencimiento</span>'}</td>
                  <td>${Array.isArray(a.readBy) ? a.readBy.length : 0}</td>
                  <td><button class="btn btn-danger btn-sm" data-aviso="${a._id}">Eliminar</button></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;
      box.querySelectorAll('[data-aviso]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!confirm('¿Eliminar este aviso?')) return;
          try {
            await window.API.soporte.eliminarAnuncio(btn.dataset.aviso);
            renderAnuncios();
          } catch (error) { alert(error.message); }
        });
      });
    } catch (error) {
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  async function renderSolicitudesPassword() {
    const box = document.getElementById('solicitudes-password-container');
    if (!box) return;
    box.innerHTML = '<div class="sp-empty">Cargando solicitudes…</div>';
    try {
      const solicitudes = await window.API.soporte.solicitudesPassword();
      if (!solicitudes.length) {
        box.innerHTML = '<div class="sp-empty">No hay solicitudes de restablecimiento.</div>';
        return;
      }
      box.innerHTML = `
        <div class="sp-table-wrap">
          <table class="mega-table">
            <thead><tr><th>Asesor</th><th>Usuario / Correo</th><th>Fecha</th><th>Estado</th></tr></thead>
            <tbody>
              ${solicitudes.map((s) => `
                <tr>
                  <td><strong>${escapeHtml((s.data && s.data.nombre) || '—')}</strong></td>
                  <td>${escapeHtml((s.data && s.data.usuario) || '—')}</td>
                  <td>${fmtDate(s.createdAt)}</td>
                  <td>${s.read ? '<span class="prio prio-normal">Atendida</span>' : '<span class="prio prio-importante">Pendiente</span>'}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;
    } catch (error) {
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  function initAnuncios() {
    const form = document.getElementById('anuncio-form');
    if (form) form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const alertBox = document.getElementById('anuncio-alert');
      hideAlert(alertBox);
      try {
        const payload = {
          title: data.get('title'),
          message: data.get('message'),
          priority: data.get('priority'),
        };
        const expRaw = data.get('expiresAt');
        if (expRaw) payload.expiresAt = new Date(expRaw).toISOString();
        await window.API.soporte.crearAnuncio(payload);
        form.reset();
        showAlert(alertBox, 'Aviso publicado correctamente.', 'success');
        setTimeout(() => hideAlert(alertBox), 3000);
        renderAnuncios();
      } catch (error) {
        showAlert(alertBox, error.message, 'error');
      }
    });
    renderAnuncios();
    renderSolicitudesPassword();
  }

  // ── Pestaña Solicitudes de Nuevo Usuario ───────────────────────────────────
  function initSolicitudes() {
    const refresh = document.getElementById('btn-solicitudes-refresh');
    if (refresh) refresh.addEventListener('click', renderSolicitudes);
    renderSolicitudes();
  }

  async function renderSolicitudes() {
    const box = document.getElementById('solicitudes-usuario-container');
    if (!box) return;
    box.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando solicitudes…</div>';
    try {
      if (!rolesCache.length) {
        rolesCache = await window.API.soporte.roles();
      }
      const solicitudes = await window.API.soporte.solicitudesUsuario();

      const stats = {
        total: solicitudes.length,
        pendientes: solicitudes.filter((s) => s.status === 'pendiente').length,
        aprobadas: solicitudes.filter((s) => s.status === 'aprobada').length,
        rechazadas: solicitudes.filter((s) => s.status === 'rechazada').length,
      };

      if (!solicitudes.length) {
        box.innerHTML = `
          <div class="stat-cards">
            <div class="stat-card"><b>0</b><span>Total</span></div>
            <div class="stat-card"><b>0</b><span>Pendientes</span></div>
          </div>
          <div class="sp-empty">No hay solicitudes de nuevo usuario.</div>
        `;
        return;
      }

      box.innerHTML = `
        <div class="stat-cards">
          <div class="stat-card"><b>${stats.total}</b><span>Total</span></div>
          <div class="stat-card"><b>${stats.pendientes}</b><span>Pendientes</span></div>
          <div class="stat-card"><b>${stats.aprobadas}</b><span>Aprobadas</span></div>
          <div class="stat-card"><b>${stats.rechazadas}</b><span>Rechazadas</span></div>
        </div>
        <div class="sp-card">
          <div class="sp-table-wrap">
            <table class="mega-table">
              <thead><tr>
                <th>Solicitante</th><th>Correo</th><th>Teléfono</th><th>Rol</th><th>Estado</th><th>Fecha</th><th>Mensaje</th><th>Acciones</th>
              </tr></thead>
              <tbody>
                ${solicitudes.map((s, i) => renderSolicitudRow(s, i)).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      box.querySelectorAll('[data-srq]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.srq;
          const action = btn.dataset.srqAction;
          const request = solicitudes.find((x) => String(x._id) === String(id));
          if (!request) return;
          if (action === 'aprobar') aprobarSolicitud(request, rolesCache);
          else if (action === 'rechazar') rechazarSolicitud(request);
          else if (action === 'eliminar') eliminarSolicitud(request);
        });
      });
    } catch (error) {
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  function renderSolicitudRow(s, i) {
    const estado = s.status === 'pendiente'
      ? '<span class="prio prio-importante">Pendiente</span>'
      : s.status === 'aprobada'
        ? '<span class="prio prio-normal">Aprobada</span>'
        : '<span class="prio" style="background:rgba(224,83,61,0.15);color:var(--danger);">Rechazada</span>';
    const rolLabel = { asesor: 'Asesor', admin: 'Administrador', gerencia: 'Gerencia' }[s.role] || escapeHtml(s.role);

    return `
      <tr>
        <td><strong>${escapeHtml(s.name)}</strong></td>
        <td>${escapeHtml(s.email)}</td>
        <td>${escapeHtml(s.phone || '—')}</td>
        <td><span class="role-chip">${rolLabel}</span></td>
        <td>${estado}</td>
        <td style="font-size:12px;">${fmtDate(s.createdAt)}</td>
        <td style="max-width:260px;white-space:normal;color:var(--text-muted);">${escapeHtml(s.message || '—')}</td>
        <td>
          <div class="row-actions">
            ${s.status === 'pendiente' ? `
              <button class="btn btn-gold btn-sm" data-srq="${s._id}" data-srq-action="aprobar">&#128994;&nbsp; Aprobar</button>
              <button class="btn btn-danger btn-sm" data-srq="${s._id}" data-srq-action="rechazar">&#10060;&nbsp; Rechazar</button>
            ` : `
              <span style="font-size:11px;color:var(--text-muted);">${escapeHtml(s.comment || '')}</span>
            `}
            <button class="btn btn-ghost btn-sm" data-srq="${s._id}" data-srq-action="eliminar" title="Eliminar solicitud">&#128465;&#65039;</button>
          </div>
        </td>
      </tr>
    `;
  }

  function defaultUsernameFromEmail(email) {
    const base = String(email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9._]/g, '').replace(/^[.\-_]+|[.\-_]+$/g, '');
    const result = (base || 'usuario').slice(0, 18);
    return result.length >= 3 ? result : result + (result.length === 1 ? 'ux' : 'x');
  }

  function mostrarResultadoAprobacion(result) {
    const account = (result && result.account) || {};
    if (account.temporaryPassword) {
      const modal = UI.openModal({
        title: 'Cuenta creada: entrega la contraseña',
        size: 480,
        body: `
          <p class="text-muted" style="margin-top:0;">${escapeHtml((result && result.message) || '')}</p>
          <div class="sp-card" style="padding:12px;">
            <div><strong>Usuario:</strong> ${escapeHtml(account.username || '')}</div>
            <div><strong>Contraseña temporal:</strong> <code>${escapeHtml(account.temporaryPassword)}</code></div>
            <div style="color:var(--text-muted);font-size:12px;margin-top:6px;">Se muestra una sola vez. La persona debe cambiarla al entrar por primera vez.</div>
          </div>
        `,
        footer: '<button class="btn btn-gold" type="button" data-cancel>Entendido</button>',
      });
      const overlay = modal.bodyEl ? modal.bodyEl.closest('#modal-overlay') : null;
      const doneBtn = overlay ? overlay.querySelector('[data-cancel]') : null;
      if (doneBtn) doneBtn.addEventListener('click', () => UI.closeModal());
      return;
    }
    alert((result && result.message) || 'Solicitud aprobada.');
  }

  async function aprobarSolicitud(request, roles) {
    const roleList = (roles || []).filter((r) => r && r.code && r.code !== 'superadmin');
    const options = roleList.map((r) => `<option value="${escapeHtml(r.code)}" ${r.code === request.role ? 'selected' : ''}>${escapeHtml(r.name || r.code)}</option>`).join('');

    const modal = UI.openModal({
      title: '&#128994;&nbsp; Aprobar solicitud',
      size: 520,
      body: `
        <p class="text-muted" style="margin-top:0;">Se creará la cuenta de <strong>${escapeHtml(request.name)}</strong> (${escapeHtml(request.email)}). El sistema genera el usuario y una contraseña temporal, y los envía por correo junto con el enlace de acceso.</p>
        <div class="fgroup fgroup-full">
          <label for="srq-role">Rol *</label>
          <select id="srq-role">${options}</select>
        </div>
        <p style="color:var(--text-muted);font-size:12px;">Si el correo ya tiene una cuenta, no se cambia su rol ni su estado: solo recibe un aviso.</p>
        <div id="srq-error" class="alert alert-error"></div>
      `,
      footer: `
        <button class="btn btn-ghost" type="button" data-cancel>Cancelar</button>
        <button class="btn btn-gold" type="button" data-ok>&#128994;&nbsp; Aprobar y enviar credenciales</button>
      `,
    });

    const bodyEl = modal.bodyEl;
    const overlay = bodyEl.closest('#modal-overlay');
    if (!overlay) return;
    const errBox = bodyEl.querySelector('#srq-error');
    const okBtn = overlay.querySelector('[data-ok]');
    const cancelBtn = overlay.querySelector('[data-cancel]');

    if (cancelBtn) cancelBtn.addEventListener('click', () => UI.closeModal());

    if (okBtn) {
      okBtn.addEventListener('click', async () => {
        const role = bodyEl.querySelector('#srq-role').value;
        errBox.className = 'alert alert-error';
        errBox.textContent = '';
        const originalText = okBtn.textContent;
        okBtn.disabled = true;
        okBtn.textContent = 'Aprobando y enviando...';
        try {
          const result = await window.API.soporte.atenderSolicitud(request._id, { action: 'aprobada', role });
          UI.closeModal();
          renderSolicitudes();
          mostrarResultadoAprobacion(result);
        } catch (error) {
          okBtn.disabled = false;
          okBtn.textContent = originalText;
          showModalError(errBox, error.message || 'No se pudo aprobar la solicitud.');
        }
      });
    }
  }

  function showModalError(box, message) {
    box.className = 'alert show alert-error';
    box.textContent = message;
  }

  async function rechazarSolicitud(request) {
    const modal = UI.openModal({
      title: '&#10060;&nbsp; Rechazar solicitud',
      size: 460,
      body: `
        <p class="text-muted" style="margin-top:0;">¿Rechazar la solicitud de <strong>${escapeHtml(request.name)}</strong>? Puedes escribir un motivo.</p>
        <div class="fgroup fgroup-full">
          <label for="srq-reason">Motivo (opcional)</label>
          <textarea id="srq-reason" rows="3" placeholder="Ej. Ya existe un correo alternativo del solicitante…"></textarea>
        </div>
        <div id="srq-err-reject" class="alert alert-error"></div>
      `,
      footer: `
        <button class="btn btn-ghost" type="button" data-cancel>Cancelar</button>
        <button class="btn btn-danger" type="button" data-ok>&#10060;&nbsp; Rechazar</button>
      `,
    });

    const bodyEl = modal.bodyEl;
    const overlay = bodyEl.closest('#modal-overlay');
    if (!overlay) return;

    const errBox = bodyEl.querySelector('#srq-err-reject');
    const okBtn = overlay.querySelector('[data-ok]');
    const cancelBtn = overlay.querySelector('[data-cancel]');
    if (cancelBtn) cancelBtn.addEventListener('click', () => UI.closeModal());

    if (okBtn) {
      okBtn.addEventListener('click', async () => {
        okBtn.disabled = true;
        try {
          await window.API.soporte.atenderSolicitud(request._id, { action: 'rechazada', comment: bodyEl.querySelector('#srq-reason').value.trim() });
          UI.closeModal();
          renderSolicitudes();
        } catch (error) {
          okBtn.disabled = false;
          errBox.className = 'alert show alert-error';
          errBox.textContent = error.message;
        }
      });
    }
  }

  async function eliminarSolicitud(request) {
    if (!confirm(`¿Eliminar la solicitud de ${request.name}? Esta acción no se puede deshacer.`)) return;
    try {
      await window.API.soporte.eliminarSolicitud(request._id);
      renderSolicitudes();
    } catch (error) {
      alert(error.message);
    }
  }

  // ── Pestaña Roles y Permisos ──────────────────────────────────────────────
  async function renderRolesPermisos() {
    const box = document.getElementById('roles-container');
    box.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando roles…</div>';
    try {
      const { roles, permisos } = await window.API.soporte.rolesPermisos();

      box.innerHTML = `
        <div class="sp-card sp-table-wrap">
          <table class="mega-table">
            <thead><tr><th>Rol</th><th>Código</th><th>Descripción</th><th>Permisos</th><th>Estado</th></tr></thead>
            <tbody>
              ${roles.map((r) => `
                <tr>
                  <td><strong>${escapeHtml(r.name)}</strong></td>
                  <td><span class="role-chip">${escapeHtml(r.code)}</span></td>
                  <td>${escapeHtml(r.description || '—')}</td>
                  <td>${(r.permissions || []).length}</td>
                  <td>${r.isSystem ? '<span class="badge badge-role">Sistema</span>' : (r.status === 'activo' ? '<span class="badge badge-on">Activo</span>' : '<span class="badge badge-off">Inactivo</span>')}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>

        <div class="sp-card">
          <h3 style="margin-bottom:14px;">Catálogo de permisos (${permisos.length})</h3>
          <div class="kv-grid">
            ${permisos.map((p) => `<div class="kv"><b style="font-size:13px;">${escapeHtml(p.name)}</b><span>${escapeHtml(p.module)} · ${escapeHtml(p.code)}</span></div>`).join('')}
          </div>
        </div>
      `;
    } catch (error) {
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  // ── Pestaña Logs (visor en tiempo real) ───────────────────────────────────
  let logLevel = null;      // null = todos, o 'ERROR' | 'WARN' | 'INFO'
  let logTimer = null;
  let logSocket = null;
  let logLiveCache = [];

  function logLevelClass(level) {
    if (level === 'ERROR') return 'error';
    if (level === 'WARN') return 'warn';
    return 'info';
  }

  function renderLogs(rows) {
    const box = document.getElementById('logs-container');
    if (!rows.length) {
      box.innerHTML = '<div class="sp-empty">No hay eventos registrados.</div>';
      return;
    }
    const filtered = logLevel ? rows.filter((r) => r.level === logLevel) : rows;
    if (!filtered.length) {
      box.innerHTML = `<div class="sp-empty">No hay eventos de nivel <b>${escapeHtml(logLevel)}</b>.</div>`;
      return;
    }
    box.innerHTML = `
      <div class="sp-card sp-logs">
        ${filtered.map((r) => `
          <div class="log-row">
            <span class="log-badge log-badge-${logLevelClass(r.level)}">${escapeHtml(r.level)}</span>
            <span class="log-time">${fmtDate(r.timestamp || r.createdAt)}</span>
            <span class="log-msg ${r.level === 'ERROR' ? 'error' : ''}">
              ${escapeHtml(r.message || r.action || '')}
              ${r.source ? `<small style="color:var(--text-muted)"> [${escapeHtml(r.source)}]</small>` : ''}
            </span>
            ${r.user && r.user.name ? `<span class="log-user">${escapeHtml(r.user.name)}</span>` : ''}
          </div>
        `).join('')}
      </div>
    `;
  }

  function applyLogFilter() {
    renderLogs(logLiveCache);
  }

  async function loadLogs() {
    const box = document.getElementById('logs-container');
    box.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando logs…</div>';
    try {
      const params = { limit: 100 };
      if (logLevel) params.level = logLevel;
      logLiveCache = await window.API.soporte.logsSistema(params);
      renderLogs(logLiveCache);
    } catch (error) {
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  function pushLiveLog(entry) {
    if (!entry) return;
    // Inserta en la cabecera y recorta a 100 entradas.
    logLiveCache.unshift(entry);
    if (logLiveCache.length > 100) logLiveCache.length = 100;
    if (logLevel && entry.level !== logLevel) return;
    const box = document.getElementById('logs-container');
    if (box) renderLogs(logLiveCache);
  }

  function stopLogs() {
    if (logTimer) { clearInterval(logTimer); logTimer = null; }
    if (logSocket) { try { logSocket.removeAllListeners(); logSocket.disconnect(); } catch (e) { /* ignore */ } logSocket = null; }
  }

  // Cierre forzado de la sesión de soporte (la revocaron desde otra parte o
  // desde el propio panel). Vuelve al login mostrando el motivo.
  function panelLogout(message) {
    if (message) {
      try { localStorage.setItem('crm_logout_msg', String(message)); } catch (e) { /* ignore */ }
    }
    clearSession();
    try {
      if (logSocket) { logSocket.removeAllListeners(); logSocket.disconnect(); }
    } catch (e) { /* ignore */ }
    logSocket = null;
    window.location.replace('index.html');
  }

  function startLogs() {
    if (logTimer || logSocket) return;
    // Conexión en tiempo real: si hay Socket.io disponible se escucha el evento
    // 'server-log'; si no, se cae en un polling cada 4 segundos. Además, el
    // panel se mantiene al día con la lista de sesiones ('sessions-changed') y
    // se cierra solo si su propia sesión es revocada ('session-revoked').
    try {
      if (window.io && typeof window.io === 'function') {
        const socket = window.io(window.AppConfig.BASE_URL || window.AppConfig.API_URL, {
          transports: ['websocket', 'polling'],
          auth: { token: getToken() },
          reconnectionAttempts: 3,
        });
        socket.on('connect', () => {
          socket.on('server-log', pushLiveLog);
          socket.on('sessions-changed', () => {
            const pane = document.getElementById('pane-sesiones');
            if (pane && pane.classList.contains('active')) renderSesiones();
          });
          socket.on('session-revoked', (payload) => {
            panelLogout((payload && payload.message) || 'Tu sesión de soporte fue cerrada. Inicia sesión de nuevo.');
          });
        });
        socket.on('disconnect', () => {});
        logSocket = socket;
      }
    } catch (e) { /* sin socket */ }

    if (!logSocket) {
      logTimer = setInterval(loadLogs, 4000);
    }
  }

  function initLogs() {
    const lvlBtns = {
      'all': document.getElementById('btn-log-lvl-all'),
      'ERROR': document.getElementById('btn-log-lvl-ERROR'),
      'WARN': document.getElementById('btn-log-lvl-WARN'),
      'INFO': document.getElementById('btn-log-lvl-INFO'),
    };
    function setActive() {
      Object.entries(lvlBtns).forEach(([key, btn]) => btn.classList.toggle('active', key === (logLevel || 'all')));
    }
    Object.entries(lvlBtns).forEach(([key, btn]) => {
      btn.addEventListener('click', () => {
        logLevel = key === 'all' ? null : key;
        setActive();
        loadLogs();
      });
    });

    document.getElementById('btn-logs-refresh').addEventListener('click', loadLogs);
    document.getElementById('btn-logs-clear').addEventListener('click', async () => {
      if (!confirm('¿Eliminar todos los logs del visor en tiempo real?')) return;
      try {
        await window.API.soporte.limpiarLogsSistema();
        logLiveCache = [];
        renderLogs([]);
      } catch (error) {
        alert(error.message);
      }
    });
  }

  // ── Pestaña Respaldo ──────────────────────────────────────────────────────
  function initRespaldo() {
    document.getElementById('btn-respaldo').addEventListener('click', async () => {
      const btn = document.getElementById('btn-respaldo');
      btn.disabled = true;
      const orig = btn.textContent;
      btn.textContent = 'Generando respaldo…';
      try {
        const res = await window.API.soporte.respaldo();
        downloadBlob(res.blob, res.filename || `respaldo_${new Date().toISOString().slice(0, 10)}.json`);
      } catch (error) {
        alert(error.message || 'No se pudo generar el respaldo.');
      } finally {
        btn.disabled = false;
        btn.textContent = orig;
      }
    });
  }

  // ── Pestaña Chat Interno ──────────────────────────────────────────────────
  let chatListCache = [];
  let activeChatId = null;
  let chatReloadTimer = null;
  let soporteUserId = null;

  function chatParticipantName(chat) {
    if (!chat || !chat.type) return 'Chat';
    if (chat.name) return chat.name;
    const me = String(soporteUserId || '');
    const other = (chat.participants || []).find((p) => p && p._id && String(p._id) !== me);
    return (other && (other.name || other.username)) || 'Chat';
  }

  function renderChatList() {
    const root = document.getElementById('sp-chat-root');
    const list = chatListCache;
    root.innerHTML = `
      <div class="sp-chat">
        <div class="sp-chat-list">
          <div class="sp-chat-list-head">
            <button class="btn btn-gold" id="sp-chat-new" type="button">&#43; Nuevo chat 1 a 1</button>
          </div>
          <div class="sp-loading" style="display:none" id="sp-chat-loading"><span class="spinner"></span> Cargando chats…</div>
          <div id="sp-chat-items">
            ${list.length ? list.map((chat) => `
              <button class="sp-chat-item ${chat._id === activeChatId ? 'active' : ''}" data-chat="${chat._id}">
                <div class="name">${escapeHtml(chatParticipantName(chat))}${chat.unread ? ` <span class="sp-chat-unread">${chat.unread}</span>` : ''}</div>
                <div class="meta">${chat.type === 'grupal' ? 'Grupal' : 'Directo'}${chat.lastMessageAt ? ' · ' + fmtDate(chat.lastMessageAt) : ''}</div>
                <div class="last">${escapeHtml(chat.lastMessage || 'Sin mensajes')}</div>
              </button>
            `).join('') : '<div class="sp-empty">No hay chats disponibles.</div>'}
          </div>
        </div>
        <div class="sp-chat-win">
          <div class="sp-chat-win-head">
            <strong id="sp-chat-win-title">Selecciona un chat</strong>
            <button class="btn btn-ghost" id="sp-chat-refresh" type="button">&#8635; Actualizar</button>
          </div>
          <div class="sp-chat-msgs" id="sp-chat-msgs">
            <div class="sp-empty">Elige una conversación para ver y responder los mensajes.</div>
          </div>
          <div class="sp-chat-input">
            <textarea id="sp-chat-text" placeholder="Escribe un mensaje…" disabled></textarea>
            <button class="btn btn-gold" id="sp-chat-send" type="button" disabled>Enviar</button>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-chat]').forEach((btn) => {
      btn.addEventListener('click', () => openChat(btn.dataset.chat));
    });
    document.getElementById('sp-chat-refresh').addEventListener('click', loadChatList);
    const newChatBtn = document.getElementById('sp-chat-new');
    if (newChatBtn) newChatBtn.addEventListener('click', openNewChatPicker);

    const sendBtn = document.getElementById('sp-chat-send');
    const textEl = document.getElementById('sp-chat-text');
    const doSend = async () => {
      const text = textEl.value.trim();
      if (!text || !activeChatId) return;
      sendBtn.disabled = true;
      try {
        await window.API.soporte.enviarMensajeChat(activeChatId, { message: text });
        textEl.value = '';
        textEl.focus();
        await loadChatList(true);
      } catch (error) {
        alert(error.message);
      } finally {
        sendBtn.disabled = false;
      }
    };
    sendBtn.addEventListener('click', doSend);
    textEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(); }
    });
  }

  async function renderChatDetail(chat) {
    const titleEl = document.getElementById('sp-chat-win-title');
    const msgsEl = document.getElementById('sp-chat-msgs');
    const textEl = document.getElementById('sp-chat-text');
    const sendBtn = document.getElementById('sp-chat-send');
    if (!titleEl) return;

    titleEl.textContent = chatParticipantName(chat);
    const me = String(soporteUserId || '');
    const msgs = (chat.messages || []).map((m) => {
      const sender = m.sender || {};
      const mine = String(m.emisor || (sender._id || '')) === me || String(sender._id || '') === me;
      const sentBy = sender && (sender.name || sender.username) || 'Usuario';
      return `
        <div class="sp-msg ${mine ? 'mine' : 'theirs'}">
          <div class="head">${mine ? 'Tú' : escapeHtml(sentBy)}<span class="t">${fmtDate(m.createdAt)}</span></div>
          <div>${escapeHtml(m.message || m.text || '')}</div>
        </div>`;
    }).join('');

    msgsEl.innerHTML = msgs ? msgs : '<div class="sp-empty">Sin mensajes todavía.</div>';
    msgsEl.scrollTop = msgsEl.scrollHeight;

    textEl.disabled = !chat;
    sendBtn.disabled = !chat;
    if (chat) {
      window.API.soporte.marcarLeidoChat(chat._id).catch(() => {});
    }
  }

  async function openChat(chatId) {
    activeChatId = chatId;
    renderChatList();
    const msgsEl = document.getElementById('sp-chat-msgs');
    if (msgsEl) msgsEl.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando conversación…</div>';
    try {
      const chat = await window.API.soporte.verChat(chatId);
      renderChatDetail(chat);
    } catch (error) {
      const el = document.getElementById('sp-chat-msgs');
      if (el) el.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  async function loadChatList(silent) {
    const textEl = document.getElementById('sp-chat-text');
    // No interrumpir al usuario mientras escribe en un refresco silencioso.
    if (silent && textEl && document.activeElement === textEl) return;

    if (!silent) {
      const loading = document.getElementById('sp-chat-loading');
      if (loading) loading.style.display = 'flex';
    }
    try {
      chatListCache = await window.API.soporte.chats();
      // Primero reconstruir la lista (reemplaza el DOM de sp-chat-root).
      renderChatList();
      // Luego cargar y renderizar el detalle del chat activo (si existe).
      if (activeChatId) {
        const chat = await window.API.soporte.verChat(activeChatId).catch(() => null);
        if (chat && document.getElementById('sp-chat-win-title')) {
          renderChatDetail(chat);
        } else if (document.getElementById('sp-chat-msgs')) {
          document.getElementById('sp-chat-msgs').innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando conversación…</div>';
        }
      }
    } catch (error) {
      /* mantener estado actual */
    } finally {
      const loading = document.getElementById('sp-chat-loading');
      if (loading) loading.style.display = 'none';
    }
  }

  function stopChatTimer() {
    if (chatReloadTimer) { clearInterval(chatReloadTimer); chatReloadTimer = null; }
  }

  function startChatTimer() {
    if (chatReloadTimer || !soporteUserId) return;
    chatReloadTimer = setInterval(() => loadChatList(true), 15000);
  }

  function initChat() {
    const me = getSavedUser() || {};
    soporteUserId = me.id || null;
    if (soporteUserId) {
      loadChatList();
      startChatTimer();
    }
  }

  // Abre un selector para iniciar (o retomar) una conversación 1 a 1 con
  // cualquier miembro activo del equipo.
  async function openNewChatPicker() {
    let usuarios = [];
    try {
      const data = await window.API.soporte.usuarios();
      usuarios = (Array.isArray(data) ? data : []).filter((u) => u && String(u._id) !== String(soporteUserId || ''));
    } catch (error) {
      alert(error.message);
      return;
    }

    const modal = UI.openModal({
      title: 'Iniciar conversación',
      size: 520,
      body: `
        <input type="text" id="sp-new-chat-search" class="input" placeholder="Buscar por nombre, usuario o correo…" style="width:100%;margin-bottom:10px;">
        <div id="sp-new-chat-list" style="max-height:340px;overflow:auto;border:1px solid var(--border);border-radius:8px;"></div>
      `,
      footer: '<button class="btn btn-secondary" type="button" data-close>Cancelar</button>',
    });

    const listEl = modal.bodyEl.querySelector('#sp-new-chat-list');
    const searchEl = modal.bodyEl.querySelector('#sp-new-chat-search');

    const renderList = (q) => {
      const term = String(q || '').toLowerCase();
      const filtered = usuarios.filter((u) => {
        const n = `${u.name || ''} ${u.username || ''} ${u.email || ''}`.toLowerCase();
        return !term || n.includes(term);
      });
      listEl.innerHTML = filtered.length
        ? filtered.map((u) => {
            const role = u.role && (u.role.name || u.role.code);
            return `<button type="button" data-user="${u._id}" style="display:flex;width:100%;text-align:left;align-items:center;gap:8px;background:none;border:none;border-bottom:1px solid var(--border);padding:10px 12px;cursor:pointer;">
              <span style="font-weight:600;">${escapeHtml(u.name || u.username || 'Usuario')}</span>
              ${role ? `<span style="opacity:.6;font-size:12px;">· ${escapeHtml(role)}</span>` : ''}
            </button>`;
          }).join('')
        : '<div class="sp-empty">Sin resultados.</div>';

      listEl.querySelectorAll('[data-user]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            const chat = await window.API.soporte.crearChat({ participantId: btn.dataset.user });
            UI.closeModal();
            activeChatId = chat && chat._id ? chat._id : null;
            await loadChatList();
            if (activeChatId) await openChat(activeChatId);
          } catch (error) {
            alert(error.message);
            btn.disabled = false;
          }
        });
      });
    };

    renderList('');
    searchEl.addEventListener('input', () => renderList(searchEl.value));
    searchEl.focus();
  }

  // ── Inicio / autenticación ────────────────────────────────────────────────
  async function refreshSession() {
    try {
      const data = await window.API.soporte.me();
      saveSession(getToken(), data);
      return data;
    } catch (error) {
      return null;
    }
  }

  // ── Modo mantenimiento ────────────────────────────────────────────────────
  function showAlert2(element, boxId, message, type) {
    const box = document.getElementById(boxId);
    if (!box) return;
    box.className = `alert show alert-${type}`;
    box.textContent = message;
    setTimeout(() => { box.className = 'alert'; box.textContent = ''; }, 3000);
  }

  async function renderMantenimiento() {
    const track = document.getElementById('mt-switch');
    const label = document.getElementById('mt-label');
    const input = document.getElementById('mt-mensaje');
    const hastaInput = document.getElementById('mt-hasta');
    const fechaInput = document.getElementById('mt-fecha');
    const avisoInput = document.getElementById('mt-aviso');
    try {
      const state = await window.API.soporte.mantenimiento();
      const activo = Boolean(state && state.activo);
      track.classList.toggle('on', activo);
      track.setAttribute('aria-checked', String(activo));
      label.innerHTML = activo
        ? '<span class="st">ON · Sistema en mantenimiento</span>'
        : '<span class="off">OFF</span>';
      if (input && document.activeElement !== input) input.value = (state && state.mensaje) || '';
      if (hastaInput && document.activeElement !== hastaInput) {
        hastaInput.value = toDatetimeLocal(state && state.hasta) || '';
      }
      if (fechaInput && document.activeElement !== fechaInput) {
        fechaInput.value = toDatetimeLocal(state && state.fechaProgramada) || '';
      }
      if (avisoInput) avisoInput.checked = Boolean(state && state.mostrarAvisoPrevio);
    } catch (error) {
      /* mantener estado actual */
    }
  }

  // Convierte un ISO string a valor aceptado por <input type="datetime-local">
  // (YYYY-MM-DDTHH:mm) en la zona horaria local.
  function toDatetimeLocal(value) {
    if (!value) return '';
    const d = new Date(String(value));
    if (isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function initMantenimiento() {
    const track = document.getElementById('mt-switch');
    const input = document.getElementById('mt-mensaje');
    const hastaInput = document.getElementById('mt-hasta');
    const fechaInput = document.getElementById('mt-fecha');
    const avisoInput = document.getElementById('mt-aviso');
    if (!track) return;

    const save = async (activo, message) => {
      track.disabled = true;
      showAlert2(track, 'mt-alert', 'Guardando…', 'success');
      try {
        const body = { activo };
        const msg = input ? input.value.trim() : '';
        body.mensaje = msg;
        // Convierte el valor datetime-local a ISO (o vacío si no se definió).
        body.hasta = hastaInput && hastaInput.value ? new Date(hastaInput.value).toISOString() : '';
        // Programación del inicio automático + aviso previo.
        body.fechaProgramada = fechaInput && fechaInput.value ? new Date(fechaInput.value).toISOString() : '';
        body.mostrarAvisoPrevio = avisoInput ? avisoInput.checked : false;
        await window.API.soporte.cambiarMantenimiento(body);
        showAlert2(track, 'mt-alert', message, activo ? 'warning' : 'success');
      } catch (error) {
        showAlert2(track, 'mt-alert', error.message, 'error');
      } finally {
        track.disabled = false;
        renderMantenimiento();
      }
    };

    track.addEventListener('click', async () => {
      const activo = !track.classList.contains('on');
      await save(activo, activo
        ? 'Mantenimiento activado. La app queda bloqueada para todos; solo Soporte Técnico conserva acceso.'
        : 'Mantenimiento desactivado.');
    });

    // Aplicar la programación (inicio + aviso) sin apagar/encender el switch.
    const scheduleFields = [fechaInput, avisoInput];
    scheduleFields.forEach((el) => {
      if (!el) return;
      el.addEventListener('change', () => {
        const activo = track.classList.contains('on');
        save(activo, 'Configuración programada guardada.');
      });
    });

    renderMantenimiento();
  }

  // ── Pestaña Guía ─────────────────────────────────────────────────────────
  function guiaCard(icon, title, steps, extraClass) {
    const items = (steps || []).map((s) =>
      `<li><b>${escapeHtml(s.title)}</b><span>${s.text}</span></li>`
    ).join('');
    return `
      <div class="sp-card ${extraClass || ''}">
        <h3 style="margin-bottom:12px;color:var(--gold);">${icon}&nbsp; ${escapeHtml(title)}</h3>
        <ul class="guia-list">${items}</ul>
      </div>`;
  }

  function renderGuia() {
    const box = document.getElementById('guia-container');
    if (!box) return;

    const mantenimiento = guiaCard('&#128681;&#65039;', 'Modo mantenimiento', [
      { title: 'Activarlo / desactivarlo', text: 'Usa el interruptor del panel Resumen o esta guía. Al activarlo, el bloqueo se aplica: ADMIN y SUPERADMIN conservan acceso; Asesores/Operadores ven la cuenta regresiva y luego la pantalla de mantenimiento.' },
      { title: 'Mensaje y fin estimado', text: 'Puedes escribir el mensaje que verán los usuarios y programar una fecha/hora estimada de fin. Se muestran en la pantalla de mantenimiento y en el login.' },
      { title: 'Cómo revertirlo', text: 'Entra al panel de soporte e inicia sesión (sigue permitido durante el mantenimiento) y apaga el interruptor.' },
    ]);

    const sesiones = guiaCard('&#128275;&#65039;', 'Gestión de sesiones', [
      { title: 'Ver usuarios conectados', text: 'La pestaña Sesiones muestra Nombre, Rol, IP, última actividad y estado de cada sesión activa.' },
      { title: 'Cerrar sesión forzada', text: 'Pulsa «Cerrar Sesión» en cualquier fila para revocar el token de ese dispositivo de inmediato.' },
      { title: 'Recomendación de seguridad', text: 'Al detectar un acceso sospechoso, cierra la sesión y restablece la contraseña del usuario desde la pestaña Usuarios.' },
    ]);

    const actividad = guiaCard('&#128202;', 'Actividad y auditoría', [
      { title: 'Historial del equipo', text: 'La pestaña Actividad reúne los eventos de todos los usuarios con filtros por persona, módulo, acción, texto y fechas.' },
      { title: 'Ver la actividad de alguien', text: 'En Usuarios pulsa «Actividad» en la fila de la persona para abrir su historial filtrado.' },
      { title: 'Exportar', text: 'El botón «Exportar CSV» descarga el historial filtrado para revisarlo en Excel o compartirlo.' },
    ]);

    const logs = guiaCard('&#128220;', 'Logs y errores en tiempo real', [
      { title: 'Últimos 100 registros', text: 'El visor lee el buffer del servidor: errores de consultas, caídas de Socket.io y fallas de PDFs.' },
      { title: 'Filtrar por nivel', text: 'Usa los botones ERROR / WARN / INFO para aislar el tipo de evento. Se actualiza en vivo vía Socket.io (con polling de respaldo).' },
      { title: 'Limpiar buffer', text: 'El botón «Limpiar Logs» vacía el visor en memoria. Los eventos persisten en ActivityLog/Historial de actividad para auditoría.' },
    ]);

    const boletin = guiaCard('&#128231;', 'Suscriptores y campañas', [
      { title: 'Ver suscriptores', text: 'La pestaña Suscriptores muestra quién se dio de alta desde la página pública o desde Inicio, con búsqueda, filtro por estado y exportación a CSV.' },
      { title: 'Administrar la lista', text: 'Puedes dar de baja, reactivar o eliminar un registro. Las bajas dejan de recibir campañas del boletín.' },
      { title: 'Enviar campaña', text: 'Elige audiencia (suscriptores, usuarios, clientes o todos sin duplicados), asunto, introducción y contenido. Los correos se envían uno por destinatario.' },
      { title: 'Historial', text: 'Cada envío queda registrado con asunto, audiencia, autor, entregados y fallidos. En modo desarrollo el envío se simula.' },
    ]);

    const soporte = guiaCard('&#128172;', 'Atención al equipo (Chat)', [
      { title: 'Ver y responder chats', text: 'La pestaña Chat Interno lista todas las conversaciones; el soporte puede responder en cualquiera.' },
      { title: 'Avisos', text: 'Publica anuncios (normal/importante/urgente) que aparecerán como banners para todos los usuarios.' },
      { title: 'Solicitudes de contraseña', text: 'Desde la pestaña Avisos atiende los pedidos de «Olvidé mi contraseña» y restablece el acceso.' },
      { title: 'Aprobar solicitudes de acceso', text: 'Al aprobar, el sistema crea la cuenta con un usuario único y una contraseña temporal, y envía esos datos junto con el enlace de acceso al correo de la persona.' },
    ]);

    const respaldo = guiaCard('&#128190;', 'Respaldos', [
      { title: 'Generar backup', text: 'La pestaña Respaldos descarga un JSON completo con todas las colecciones y conteos por módulo.' },
      { title: 'Frecuencia sugerida', text: 'Genera un respaldo periódicamente antes de cambios importantes para poder restaurar información.' },
    ]);

    box.innerHTML = `
      <div class="guia-grid">
        ${mantenimiento}
        ${sesiones}
        ${actividad}
        ${logs}
        ${boletin}
        ${soporte}
        ${respaldo}
      </div>
    `;
  }

  // ── Pestaña Herramientas ──────────────────────────────────────────────────
  let herramientasUsersLoaded = false;

  function estadoPill(ok, labelOk, labelBad) {
    return `<span class="estado-pill ${ok ? 'estado-ok' : 'estado-bad'}"><span class="dot"></span>${escapeHtml(ok ? labelOk : labelBad)}</span>`;
  }

  async function renderMonitoreo() {
    const box = document.getElementById('ht-monitor');
    if (!box) return;
    box.className = 'sp-loading';
    box.innerHTML = '<span class="spinner"></span> Cargando…';
    try {
      const d = await window.API.soporte.monitoreo();
      const usuarios = (d && d.usuarios) || [];
      box.className = '';
      box.innerHTML = `
        <div class="stat-cards">
          <div class="stat-card"><b>${d.totalUsuarios || 0}</b><span>En línea</span></div>
          <div class="stat-card"><b>${d.totalConexiones || 0}</b><span>Conexiones</span></div>
          <div class="stat-card"><b>${d.sesionesActivas || 0}</b><span>Sesiones guardadas</span></div>
        </div>
        <div class="sp-table-wrap">
          <table>
            <thead><tr><th>Usuario</th><th>Rol</th><th>Dispositivos</th></tr></thead>
            <tbody>
              ${usuarios.length ? usuarios.map((u) => `
                <tr>
                  <td>${escapeHtml(u.name)} <span style="color:var(--text-muted);">@${escapeHtml(u.username || '')}</span></td>
                  <td>${escapeHtml(u.role || '—')}</td>
                  <td><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--success);margin-right:6px;"></span>${u.sockets}</td>
                </tr>`).join('') : '<tr><td colspan="3" class="sp-empty">Nadie conectado ahora mismo.</td></tr>'}
            </tbody>
          </table>
        </div>
        <p style="color:var(--text-muted);font-size:11px;margin:10px 0 0;">Actualizado: ${fmtDate(d.generadoEn)}</p>
      `;
    } catch (error) {
      box.className = 'sp-empty';
      box.innerHTML = escapeHtml(error.message);
    }
  }

  async function renderDiagnostico() {
    const box = document.getElementById('ht-diag');
    if (!box) return;
    box.className = 'sp-loading';
    box.innerHTML = '<span class="spinner"></span> Cargando…';
    try {
      const d = await window.API.soporte.diagnostico();
      const ms = d.memoriaSistema || {};
      const memPct = ms.total ? Math.round(((ms.total - ms.libre) / ms.total) * 100) : 0;
      const dbOk = d.baseDatos && d.baseDatos.estado === 'conectado';
      const ver = d.versionApp || {};
      box.className = '';
      box.innerHTML = `
        <div class="kv-grid">
          <div class="kv"><b>${estadoPill(dbOk, 'Conectada', (d.baseDatos && d.baseDatos.estado) || 'n/d')}</b><span>Base de datos</span></div>
          <div class="kv"><b>${escapeHtml(fmtUptime(d.uptime))}</b><span>Encendido</span></div>
          <div class="kv"><b>${escapeHtml(d.node || '')}</b><span>Node.js</span></div>
          <div class="kv"><b>${escapeHtml((d.platform || '') + ' / ' + (d.arch || ''))}</b><span>Plataforma</span></div>
          <div class="kv"><b>${d.cpus || 0}</b><span>Núcleos CPU</span></div>
          <div class="kv"><b>${memPct}%</b><span>Memoria usada</span></div>
          <div class="kv"><b>${fmtBytes(d.memoria ? d.memoria.rss : 0)}</b><span>RAM proceso</span></div>
          <div class="kv"><b>${fmtBytes(ms.total)}</b><span>RAM sistema</span></div>
          <div class="kv"><b>${escapeHtml((ver && ver.version) || '—')}</b><span>Versión app</span></div>
          <div class="kv"><b>${escapeHtml(d.hostname || '')}</b><span>Servidor</span></div>
        </div>`;
    } catch (error) {
      box.className = 'sp-empty';
      box.innerHTML = escapeHtml(error.message);
    }
  }

  async function cargarUsuariosHerramientas() {
    const sel = document.getElementById('ht-aud-user');
    if (!sel) return;
    try {
      const usuarios = await window.API.soporte.usuarios();
      herramientasUsersLoaded = true;
      sel.innerHTML = '<option value="">Selecciona un usuario…</option>' +
        usuarios.map((u) => `<option value="${u._id}">${escapeHtml(u.name || u.username || 'Usuario')}</option>`).join('');
    } catch (error) { /* ignore */ }
  }

  async function cargarAuditoria() {
    const sel = document.getElementById('ht-aud-user');
    const box = document.getElementById('ht-auditoria');
    if (!sel || !box) return;
    const id = sel.value;
    if (!id) {
      box.innerHTML = '<div class="sp-empty">Selecciona un usuario para ver su actividad.</div>';
      return;
    }
    box.innerHTML = '<div class="sp-loading"><span class="spinner"></span> Cargando actividad…</div>';
    try {
      const d = await window.API.soporte.auditoriaUsuario(id);
      const logs = (d && d.logs) || [];
      box.innerHTML = logs.length ? `
        <div class="sp-logs">
          ${logs.map((l) => `
            <div class="log-row">
              <span class="log-time">${fmtDate(l.createdAt)}</span>
              <span class="log-badge log-badge-INFO">${escapeHtml(l.action || '')}</span>
              <span class="log-msg">${escapeHtml(l.message || '')}</span>
            </div>`).join('')}
        </div>` : '<div class="sp-empty">Sin actividad registrada.</div>';
    } catch (error) {
      box.innerHTML = `<div class="sp-empty">${escapeHtml(error.message)}</div>`;
    }
  }

  // ── Pestaña Suscriptores / Boletín ──────────────────────────────────────
  const subsFiltros = { q: '', status: '', page: 1 };
  let subsReady = false;

  function setSubsAlert(message, type) {
    const box = document.getElementById('subs-alert');
    if (!box) return;
    if (!message) { hideAlert(box); return; }
    showAlert(box, message, type || 'info');
  }

  function renderSubsStats(stats) {
    const box = document.getElementById('subs-stats');
    if (!box) return;
    const s = stats || {};
    box.innerHTML = `
      <div class="stat-card"><b>${s.total || 0}</b><span>Registros</span></div>
      <div class="stat-card"><b>${s.suscritos || 0}</b><span>Suscritos</span></div>
      <div class="stat-card"><b>${s.bajas || 0}</b><span>Dados de baja</span></div>
      <div class="stat-card"><b>${s.usuarios || 0}</b><span>Usuarios activos</span></div>
      <div class="stat-card"><b>${s.clientes || 0}</b><span>Clientes con correo</span></div>
    `;
  }

  async function cargarSuscriptores(page) {
    const box = document.getElementById('subs-container');
    if (!box) return;
    subsFiltros.page = Math.max(1, Number(page) || 1);
    box.className = 'sp-loading';
    box.innerHTML = '<span class="spinner"></span> Cargando suscriptores…';
    try {
      const d = await window.API.soporte.newsletterList({
        q: subsFiltros.q,
        status: subsFiltros.status,
        page: subsFiltros.page,
        limit: 50,
      });
      renderSubsStats(d && d.stats);
      const subs = (d && d.subscribers) || [];
      const total = (d && d.total) || 0;
      const pages = (d && d.pages) || 1;
      subsFiltros.page = (d && d.page) || subsFiltros.page;

      box.className = '';
      box.innerHTML = subs.length ? `
        <div class="sp-card">
          <div class="sp-table-wrap">
            <table>
              <thead><tr><th>Correo</th><th>Nombre</th><th>Origen</th><th>Estado</th><th>Bienvenida</th><th>Alta</th><th>Acciones</th></tr></thead>
              <tbody>
                ${subs.map((s) => {
                  const activo = s.status === 'suscrito';
                  const welcome = s.welcomeStatus || '';
                  const welcomeText = welcome === 'enviado' ? 'Enviada' : welcome === 'fallido' ? 'Fallida' : welcome === 'pendiente' ? 'Pendiente' : '—';
                  const welcomeClass = welcome === 'enviado' ? 'badge-on' : welcome === 'fallido' ? 'badge-off' : '';
                  return `
                  <tr>
                    <td>${escapeHtml(s.email || '')}</td>
                    <td>${escapeHtml(s.name || '—')}</td>
                    <td>${escapeHtml(s.source || '—')}</td>
                    <td><span class="badge ${activo ? 'badge-on' : 'badge-off'}">${activo ? 'Suscrito' : 'Dado de baja'}</span></td>
                    <td>${welcomeClass ? `<span class="badge ${welcomeClass}">${welcomeText}</span>` : welcomeText}</td>
                    <td>${fmtDate(s.createdAt)}</td>
                    <td style="white-space:nowrap;">
                      <button class="btn btn-ghost btn-sm" data-sub-welcome="${escapeHtml(s._id)}" type="button">Enviar bienvenida</button>
                      <button class="btn btn-ghost btn-sm" data-sub-toggle="${escapeHtml(s._id)}" data-next="${activo ? 'dado_baja' : 'suscrito'}" type="button">${activo ? 'Dar de baja' : 'Reactivar'}</button>
                      <button class="btn btn-danger btn-sm" data-sub-del="${escapeHtml(s._id)}" type="button">Eliminar</button>
                    </td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px;">
            <span style="color:var(--text-muted);font-size:12px;">${total} registro${total === 1 ? '' : 's'} · Página ${subsFiltros.page} de ${pages}</span>
            <span style="display:flex;gap:8px;">
              <button class="btn btn-ghost btn-sm" type="button" data-subs-prev ${subsFiltros.page <= 1 ? 'disabled' : ''}>← Anterior</button>
              <button class="btn btn-ghost btn-sm" type="button" data-subs-next ${subsFiltros.page >= pages ? 'disabled' : ''}>Siguiente →</button>
            </span>
          </div>
        </div>` : '<div class="sp-card"><div class="sp-empty">No hay suscriptores que coincidan con el filtro.</div></div>';

      box.querySelectorAll('[data-sub-welcome]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          setSubsAlert('');
          try {
            const r = await window.API.soporte.newsletterWelcome(btn.dataset.subWelcome);
            setSubsAlert((r && r.message) || 'Bienvenida en cola. Se enviará en los próximos minutos.', 'success');
            cargarSuscriptores(subsFiltros.page);
          } catch (error) {
            btn.disabled = false;
            setSubsAlert(error.message, 'error');
          }
        });
      });

      box.querySelectorAll('[data-sub-toggle]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const next = btn.dataset.next;
          btn.disabled = true;
          try {
            await window.API.soporte.newsletterUpdate(btn.dataset.subToggle, { status: next });
            setSubsAlert(next === 'suscrito' ? 'Suscriptor reactivado.' : 'Suscriptor dado de baja.', 'success');
            cargarSuscriptores(subsFiltros.page);
          } catch (error) {
            btn.disabled = false;
            setSubsAlert(error.message, 'error');
          }
        });
      });

      box.querySelectorAll('[data-sub-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!window.confirm('¿Eliminar este suscriptor del boletín? Esta acción no se puede deshacer.')) return;
          btn.disabled = true;
          try {
            await window.API.soporte.newsletterRemove(btn.dataset.subDel);
            setSubsAlert('Suscriptor eliminado.', 'success');
            cargarSuscriptores(subsFiltros.page);
          } catch (error) {
            btn.disabled = false;
            setSubsAlert(error.message, 'error');
          }
        });
      });

      const prev = box.querySelector('[data-subs-prev]');
      if (prev) prev.addEventListener('click', () => cargarSuscriptores(subsFiltros.page - 1));
      const next = box.querySelector('[data-subs-next]');
      if (next) next.addEventListener('click', () => cargarSuscriptores(subsFiltros.page + 1));
    } catch (error) {
      box.className = 'sp-empty';
      box.innerHTML = escapeHtml(error.message);
    }
  }

  function audienceLabel(value) {
    return {
      suscriptores: 'Suscriptores',
      usuarios: 'Usuarios del CRM',
      clientes: 'Clientes',
      todos: 'Todos (sin duplicados)',
    }[value] || value || '—';
  }

  const CAMPAIGN_STATUS_LABELS = { en_cola: 'En cola', en_proceso: 'Enviando…', completada: 'Completada', interrumpida: 'Interrumpida', fallida: 'Fallida' };

  async function cargarHistorialCampanas() {
    const box = document.getElementById('subs-history');
    if (!box) return;
    box.className = 'sp-loading';
    box.innerHTML = '<span class="spinner"></span> Cargando historial…';
    try {
      const logs = await window.API.soporte.newsletterCampaigns({ limit: 15 });
      const rows = Array.isArray(logs) ? logs : [];
      const pending = rows.some((l) => ['en_cola', 'en_proceso'].includes((l.data || {}).status));
      if (pending) setTimeout(cargarHistorialCampanas, 4000);
      box.className = '';
      box.innerHTML = rows.length ? `
        <div class="sp-table-wrap">
          <table>
            <thead><tr><th>Asunto</th><th>Destinatarios</th><th>Entregados</th><th>Fallidos</th><th>Enviada por</th><th>Fecha</th></tr></thead>
            <tbody>
              ${rows.map((l) => {
                const d = l.data || {};
                const autor = l.user ? (l.user.name || l.user.username || l.user.email) : '—';
                return `
                <tr>
                  <td>${escapeHtml(d.subject || l.message || '—')}${CAMPAIGN_STATUS_LABELS[d.status] ? ` <span class="badge badge-role">${CAMPAIGN_STATUS_LABELS[d.status]}</span>` : ''}</td>
                  <td>${escapeHtml(audienceLabel(d.audience))} · ${d.total || 0}</td>
                  <td><span class="badge badge-on">${d.enviados || 0}</span></td>
                  <td>${d.fallidos ? `<span class="badge badge-off">${d.fallidos}</span>` : '0'}</td>
                  <td>${escapeHtml(autor || '—')}</td>
                  <td>${fmtDate(l.createdAt)}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>` : '<div class="sp-empty">Todavía no se han enviado campañas.</div>';
    } catch (error) {
      box.className = 'sp-empty';
      box.innerHTML = escapeHtml(error.message);
    }
  }

  async function cargarRolesCampana() {
    const sel = document.getElementById('camp-role');
    if (!sel) return;
    try {
      if (!rolesCache.length) rolesCache = await window.API.soporte.roles();
      const roles = (rolesCache || []).filter((r) => r && r.code !== 'superadmin');
      sel.innerHTML = '<option value="">Todos los roles</option>' + roles.map((r) =>
        `<option value="${escapeHtml(r.code)}">${escapeHtml(r.name || r.code)}</option>`
      ).join('');
    } catch (error) {
      // Si falla, se conserva la opción "Todos los roles".
    }
  }

  function initSuscriptores() {
    if (subsReady) return;
    subsReady = true;

    const search = document.getElementById('subs-search');
    if (search) {
      let timer = null;
      search.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          subsFiltros.q = search.value.trim();
          cargarSuscriptores(1);
        }, 350);
      });
    }

    const status = document.getElementById('subs-status');
    if (status) {
      status.addEventListener('change', () => {
        subsFiltros.status = status.value;
        cargarSuscriptores(1);
      });
    }

    const refresh = document.getElementById('subs-refresh');
    if (refresh) refresh.addEventListener('click', () => cargarSuscriptores(subsFiltros.page));

    const exportBtn = document.getElementById('subs-export');
    if (exportBtn) {
      exportBtn.addEventListener('click', async () => {
        exportBtn.disabled = true;
        try {
          const blob = await window.API.soporte.newsletterExport({ status: subsFiltros.status });
          downloadBlob(blob, `suscriptores_${new Date().toISOString().slice(0, 10)}.csv`);
          setSubsAlert('Listado exportado en CSV.', 'success');
        } catch (error) {
          setSubsAlert(error.message, 'error');
        } finally {
          exportBtn.disabled = false;
        }
      });
    }

    const form = document.getElementById('subs-campaign-form');
    if (form) {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const alertBox = document.getElementById('subs-campaign-alert');
        const submit = document.getElementById('camp-send');
        const subject = document.getElementById('camp-subject').value.trim();
        const audience = document.getElementById('camp-audience').value;
        const role = document.getElementById('camp-role').value;
        const intro = document.getElementById('camp-intro').value.trim();
        const message = document.getElementById('camp-message').value.trim();

        if (!subject || !message) {
          showAlert(alertBox, 'Escribe el asunto y el contenido del correo.', 'error');
          return;
        }

        const audienceText = audienceLabel(audience).toLowerCase();
        if (!window.confirm(`¿Enviar la campaña "${subject}" a ${audienceText}?\n\nRevisa el contenido: esta acción no se puede deshacer.`)) return;

        if (submit) submit.disabled = true;
        hideAlert(alertBox);
        try {
          const r = await window.API.soporte.newsletterSend({ subject, audience, role, intro, message });
          showAlert(alertBox, (r && r.message) || 'Campaña en cola.', 'success');
          form.reset();
          cargarHistorialCampanas();
        } catch (error) {
          showAlert(alertBox, error.message, 'error');
        } finally {
          if (submit) submit.disabled = false;
        }
      });
    }

    cargarRolesCampana();
  }

  // ── Encuestas de satisfacción FV DIGITAL HMO ──────────────────────────────
  const encuestasFiltros = { q: '', role: '', recommend: '', satisfaction: '', page: 1 };
  let encuestasRolesCargados = false;

  function encuestaReviewLabel(value) {
    return { si: 'Sí la recomienda', tal_vez: 'Tal vez', no: 'No la recomienda' }[value] || '—';
  }

  function encuestaReviewClass(value) {
    return { si: 'ok', tal_vez: 'warn', no: 'bad' }[value] || 'mute';
  }

  function encuestaSatisfactionLabel(value) {
    return { 1: '1 · Muy mal', 2: '2 · Mal', 3: '3 · Regular', 4: '4 · Bien', 5: '5 · Excelente' }[value] || '—';
  }

  function renderEncuestasStats(stats) {
    const box = document.getElementById('encuestas-stats');
    if (!box) return;
    const s = stats || {};
    box.innerHTML = `
      <div class="stat-card"><b>${Number(s.total) || 0}</b><span>Respuestas</span></div>
      <div class="stat-card"><b>${(Number(s.avgSatisfaction) || 0).toFixed(1)}</b><span>Satisfacción / 5</span></div>
      <div class="stat-card"><b>${(Number(s.avgRating) || 0).toFixed(1)}</b><span>Plataforma / 10</span></div>
      <div class="stat-card"><b>${Number(s.recommendSiPct) || 0}%</b><span>Recomiendan la app</span></div>`;
  }

  function renderEncuestaCard(s) {
    const name = s.userName || s.username || 'Usuario';
    const initial = String(name).charAt(0).toUpperCase();
    const areas = Array.isArray(s.improvementAreas) ? s.improvementAreas : [];
    return `
      <article class="enc-card" data-encuesta="${escapeHtml(s._id)}">
        <div class="enc-head">
          <div class="enc-avatar">${escapeHtml(initial)}</div>
          <div class="enc-ident">
            <b>${escapeHtml(name)}</b>
            <span>${escapeHtml(s.userEmail || '')}${s.username ? ` · @${escapeHtml(s.username)}` : ''}</span>
          </div>
          <div class="enc-date">${fmtDate(s.createdAt)}</div>
        </div>
        <div class="enc-pills">
          <span class="enc-pill">&#11088; ${escapeHtml(encuestaSatisfactionLabel(s.satisfaction))}</span>
          <span class="enc-pill">&#128200; ${escapeHtml(String(s.rating || '—'))}/10</span>
          <span class="enc-pill ${encuestaReviewClass(s.recommend)}">${escapeHtml(encuestaReviewLabel(s.recommend))}</span>
          ${s.roleName || s.roleCode ? `<span class="enc-pill mute">${escapeHtml(s.roleName || s.roleCode)}</span>` : ''}
        </div>
        <div class="enc-body">
          <div class="enc-block">
            <h4>Áreas de mejora</h4>
            <div class="enc-chips">${areas.length ? areas.map((a) => `<span>${escapeHtml(a)}</span>`).join('') : '<span class="enc-pill mute">Sin áreas seleccionadas</span>'}</div>
          </div>
          ${s.suggestions ? `<div class="enc-block"><h4>Sugerencias</h4><p>${escapeHtml(s.suggestions)}</p></div>` : ''}
          <div class="enc-block">
            <h4>Opinión general</h4>
            <p>${escapeHtml(s.opinion || '')}</p>
          </div>
        </div>
        <div class="enc-actions">
          <button class="btn btn-danger btn-sm" type="button" data-enc-del="${escapeHtml(s._id)}" data-enc-name="${escapeHtml(name)}">Eliminar respuesta</button>
        </div>
      </article>`;
  }

  async function renderEncuestas() {
    const box = document.getElementById('encuestas-container');
    if (!box) return;
    box.className = 'sp-loading';
    box.innerHTML = '<span class="spinner"></span> Cargando encuestas…';
    try {
      const data = await window.API.soporte.encuestas({
        q: encuestasFiltros.q,
        role: encuestasFiltros.role,
        recommend: encuestasFiltros.recommend,
        satisfaction: encuestasFiltros.satisfaction,
        page: encuestasFiltros.page,
        limit: 20,
      });
      const items = (data && Array.isArray(data.items)) ? data.items : [];
      renderEncuestasStats(data && data.stats);

      // El selector de roles se llena con los roles que ya tienen respuestas,
      // sin depender de otra petición.
      const roleSelect = document.getElementById('encuestas-role');
      if (roleSelect && !encuestasRolesCargados && data && Array.isArray(data.roles)) {
        encuestasRolesCargados = true;
        const current = encuestasFiltros.role;
        roleSelect.innerHTML = '<option value="">Todos</option>' + data.roles
          .filter((r) => r.code)
          .map((r) => `<option value="${escapeHtml(r.code)}" ${current === r.code ? 'selected' : ''}>${escapeHtml(r.code)} (${Number(r.total) || 0})</option>`)
          .join('');
      }

      box.className = '';
      if (!items.length) {
        box.innerHTML = '<div class="sp-card"><div class="sp-empty">Aún no hay respuestas que coincidan con el filtro.</div></div>';
        return;
      }

      const total = Number(data.total) || 0;
      const pages = Math.max(1, Number(data.pages) || 1);
      const page = Math.max(1, Number(data.page) || 1);
      box.innerHTML = `
        <div class="enc-list">${items.map(renderEncuestaCard).join('')}</div>
        <div class="enc-pager">
          <span>${total} respuesta${total === 1 ? '' : 's'} · Página ${page} de ${pages}</span>
          <span style="display:flex;gap:8px;">
            <button class="btn btn-ghost btn-sm" type="button" data-enc-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>&#8592; Anterior</button>
            <button class="btn btn-ghost btn-sm" type="button" data-enc-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>Siguiente &#8594;</button>
          </span>
        </div>`;

      box.querySelectorAll('[data-enc-page]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = Number(btn.dataset.encPage);
          if (!Number.isFinite(next) || next < 1) return;
          encuestasFiltros.page = next;
          renderEncuestas();
          const main = document.getElementById('sp-main');
          if (main) main.scrollTop = 0;
        });
      });

      box.querySelectorAll('[data-enc-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.encDel;
          const name = btn.dataset.encName || 'este usuario';
          if (!window.confirm(`¿Eliminar la respuesta de ${name}? El usuario deberá contestar la encuesta de nuevo.`)) return;
          btn.disabled = true;
          try {
            const r = await window.API.soporte.eliminarEncuesta(id);
            showAlert(document.getElementById('encuestas-alert'), (r && r.message) || 'Encuesta eliminada.', 'success');
            renderEncuestas();
          } catch (error) {
            showAlert(document.getElementById('encuestas-alert'), error.message, 'error');
            btn.disabled = false;
          }
        });
      });
    } catch (error) {
      box.className = '';
      box.innerHTML = `<div class="sp-card"><div class="sp-empty">No se pudieron cargar las encuestas: ${escapeHtml(error.message)}</div></div>`;
    }
  }

  function initEncuestas() {
    const search = document.getElementById('encuestas-search');
    const role = document.getElementById('encuestas-role');
    const recommend = document.getElementById('encuestas-recommend');
    const satisfaction = document.getElementById('encuestas-satisfaction');
    const refresh = document.getElementById('encuestas-refresh');
    if (!search || search._wired) return;
    search._wired = true;

    let timer = null;
    const reload = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        encuestasFiltros.q = search.value.trim();
        encuestasFiltros.page = 1;
        renderEncuestas();
      }, 320);
    };
    search.addEventListener('input', reload);

    if (role) role.addEventListener('change', () => { encuestasFiltros.role = role.value; encuestasFiltros.page = 1; renderEncuestas(); });
    if (recommend) recommend.addEventListener('change', () => { encuestasFiltros.recommend = recommend.value; encuestasFiltros.page = 1; renderEncuestas(); });
    if (satisfaction) satisfaction.addEventListener('change', () => { encuestasFiltros.satisfaction = satisfaction.value; encuestasFiltros.page = 1; renderEncuestas(); });
    if (refresh) refresh.addEventListener('click', () => renderEncuestas());

    document.querySelectorAll('[data-enc-view]').forEach((btn) => {
      btn.addEventListener('click', () => setEncuestasVista(btn.dataset.encView));
    });
    initEncuestasUsuarios();
  }

  // ── Control de la encuesta por usuario ────────────────────────────────────
  // Cada usuario responde UNA sola vez. Esta vista muestra quién respondió,
  // quién sigue pendiente y permite reiniciar la encuesta de una cuenta.
  let encuestasVista = 'respuestas';
  const encuestasUserFiltros = { q: '', status: '', page: 1 };
  let encuestasUsersWired = false;

  function encuestaUserBadge(status) {
    if (status === 'answered') return '<span class="badge badge-on">Respondió</span>';
    if (status === 'exempt') return '<span class="badge badge-off">Exento</span>';
    return '<span class="badge badge-role">Pendiente</span>';
  }

  function renderEncuestasUserStats(stats) {
    const box = document.getElementById('encuestas-user-stats');
    if (!box) return;
    const s = stats || {};
    box.innerHTML = `
      <div class="stat-card"><b>${Number(s.total) || 0}</b><span>Usuarios</span></div>
      <div class="stat-card"><b>${Number(s.answered) || 0}</b><span>Respondieron</span></div>
      <div class="stat-card"><b>${Number(s.pending) || 0}</b><span>Pendientes</span></div>
      <div class="stat-card"><b>${Number(s.completionPct) || 0}%</b><span>Avance</span></div>`;
  }

  async function renderEncuestasUsuarios() {
    const box = document.getElementById('encuestas-usuarios-container');
    if (!box) return;
    box.className = 'sp-loading';
    box.innerHTML = '<span class="spinner"></span> Cargando usuarios…';
    try {
      const data = await window.API.soporte.encuestasUsuarios({
        q: encuestasUserFiltros.q,
        status: encuestasUserFiltros.status,
        page: encuestasUserFiltros.page,
        limit: 25,
      });
      const items = (data && Array.isArray(data.items)) ? data.items : [];
      renderEncuestasUserStats(data && data.stats);
      box.className = '';
      if (!items.length) {
        box.innerHTML = '<div class="sp-card"><div class="sp-empty">No hay usuarios que coincidan con el filtro.</div></div>';
        return;
      }

      const total = Number(data.total) || 0;
      const pages = Math.max(1, Number(data.pages) || 1);
      const page = Math.max(1, Number(data.page) || 1);

      box.innerHTML = `
        <div class="sp-card sp-table-wrap">
          <table class="mega-table">
            <thead><tr><th>Usuario</th><th>Correo</th><th>Rol</th><th>Estado</th><th>Respondió</th><th>Acción</th></tr></thead>
            <tbody>
              ${items.map((item) => {
                const name = item.name || item.username || 'Usuario';
                return `
                <tr>
                  <td><strong>${escapeHtml(name)}</strong>${item.username ? `<div style="font-size:11px;color:var(--text-muted);">@${escapeHtml(item.username)}</div>` : ''}</td>
                  <td>${escapeHtml(item.email || '—')}</td>
                  <td>${escapeHtml(item.roleName || item.roleCode || '—')}</td>
                  <td>${encuestaUserBadge(item.status)}</td>
                  <td>${item.answeredAt ? fmtDate(item.answeredAt) : '—'}</td>
                  <td>${item.status === 'answered'
                    ? `<button class="btn btn-danger btn-sm" type="button" data-enc-reset="${escapeHtml(item._id)}" data-enc-reset-name="${escapeHtml(name)}">Reiniciar encuesta</button>`
                    : '<span style="color:var(--text-muted);font-size:12px;">Sin respuesta</span>'}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
          <div class="enc-pager">
            <span>${total} usuario${total === 1 ? '' : 's'} · Página ${page} de ${pages}</span>
            <span style="display:flex;gap:8px;">
              <button class="btn btn-ghost btn-sm" type="button" data-enc-user-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>&#8592; Anterior</button>
              <button class="btn btn-ghost btn-sm" type="button" data-enc-user-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>Siguiente &#8594;</button>
            </span>
          </div>
        </div>`;

      box.querySelectorAll('[data-enc-user-page]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = Number(btn.dataset.encUserPage);
          if (!Number.isFinite(next) || next < 1) return;
          encuestasUserFiltros.page = next;
          renderEncuestasUsuarios();
          const main = document.getElementById('sp-main');
          if (main) main.scrollTop = 0;
        });
      });

      box.querySelectorAll('[data-enc-reset]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.encReset;
          const name = btn.dataset.encResetName || 'este usuario';
          if (!window.confirm(`¿Reiniciar la encuesta de ${name}? Su respuesta actual se eliminará y volverá a aparecerle al entrar.`)) return;
          btn.disabled = true;
          try {
            const r = await window.API.soporte.reiniciarEncuestaUsuario(id);
            showAlert(document.getElementById('encuestas-alert'), (r && r.message) || 'Encuesta reiniciada.', 'success');
            renderEncuestasUsuarios();
            renderEncuestas();
          } catch (error) {
            showAlert(document.getElementById('encuestas-alert'), error.message, 'error');
            btn.disabled = false;
          }
        });
      });
    } catch (error) {
      box.className = '';
      box.innerHTML = `<div class="sp-card"><div class="sp-empty">No se pudieron cargar los usuarios: ${escapeHtml(error.message)}</div></div>`;
    }
  }

  function setEncuestasVista(view) {
    encuestasVista = view === 'usuarios' ? 'usuarios' : 'respuestas';
    document.querySelectorAll('[data-enc-view]').forEach((btn) => {
      const active = btn.dataset.encView === encuestasVista;
      btn.className = `btn ${active ? 'btn-gold' : 'btn-ghost'} btn-sm`;
    });
    const respFilters = document.getElementById('encuestas-vista-respuestas');
    const userFilters = document.getElementById('encuestas-vista-usuarios');
    const respBox = document.getElementById('encuestas-container');
    const usersBox = document.getElementById('encuestas-usuarios-container');
    if (respFilters) respFilters.style.display = encuestasVista === 'respuestas' ? '' : 'none';
    if (userFilters) userFilters.style.display = encuestasVista === 'usuarios' ? '' : 'none';
    if (respBox) respBox.style.display = encuestasVista === 'respuestas' ? '' : 'none';
    if (usersBox) usersBox.style.display = encuestasVista === 'usuarios' ? '' : 'none';
    if (encuestasVista === 'usuarios') renderEncuestasUsuarios();
    else renderEncuestas();
  }

  function initEncuestasUsuarios() {
    if (encuestasUsersWired) return;
    encuestasUsersWired = true;
    const search = document.getElementById('encuestas-user-search');
    const status = document.getElementById('encuestas-user-status');
    const refresh = document.getElementById('encuestas-user-refresh');
    let timer = null;
    if (search) {
      search.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          encuestasUserFiltros.q = search.value.trim();
          encuestasUserFiltros.page = 1;
          renderEncuestasUsuarios();
        }, 320);
      });
    }
    if (status) {
      status.addEventListener('change', () => {
        encuestasUserFiltros.status = status.value;
        encuestasUserFiltros.page = 1;
        renderEncuestasUsuarios();
      });
    }
    if (refresh) refresh.addEventListener('click', () => renderEncuestasUsuarios());

    document.querySelectorAll('[data-enc-view]').forEach((btn) => {
      const active = btn.dataset.encView === encuestasVista;
      btn.className = `btn ${active ? 'btn-gold' : 'btn-ghost'} btn-sm`;
    });
  }

  // ── Correo y actualizaciones ──────────────────────────────────────────────
  let correoReady = false;

  function setCorreoAlert(id, message, type) {
    const box = document.getElementById(id);
    if (!box) return;
    if (!message) { hideAlert(box); return; }
    showAlert(box, message, type || 'info');
  }

  function renderCorreoStatus(status) {
    const box = document.getElementById('correo-status');
    if (!box) return;
    const data = status || {};
    const cfg = data.config || {};
    const providerName = { brevo: 'Brevo', resend: 'Resend', sendgrid: 'SendGrid' }[data.provider] || (data.provider || 'Sin configurar');
    const origin = data.source === 'panel' ? 'Panel de soporte' : (data.source === 'env' ? 'Servidor (Render)' : 'Sin configurar');
    const active = Boolean(data.configured && !data.simulated);
    const stateText = active ? 'Activo' : 'Sin envío real';
    const lastSuccess = data.lastSuccessAt ? fmtDate(data.lastSuccessAt) : 'Sin envíos recientes';
    const lastError = data.lastError
      ? `<div style="margin-top:8px;color:#b91c1c;font-size:12px;"><b>Último error:</b> ${escapeHtml(data.lastError)}</div>`
      : '';

    box.innerHTML = `
      <div class="stat-cards" style="margin-bottom:0;">
        <div class="stat-card"><b>${escapeHtml(providerName)}</b><span>Proveedor</span></div>
        <div class="stat-card"><b>${escapeHtml(stateText)}</b><span>Estado</span></div>
        <div class="stat-card"><b>${escapeHtml(origin)}</b><span>Origen</span></div>
      </div>
      <div style="margin-top:12px;font-size:12px;color:var(--text-muted);line-height:1.7;">
        <div><b>Remitente:</b> ${escapeHtml(data.from || '—')}</div>
        <div><b>Responder a:</b> ${escapeHtml(data.replyTo || '—')}</div>
        <div><b>Último envío correcto:</b> ${escapeHtml(lastSuccess)}</div>
        ${data.hint ? `<div style="margin-top:8px;color:var(--gold);"><b>Aviso:</b> ${escapeHtml(data.hint)}</div>` : ''}
        ${lastError}
        ${cfg.apiKeyPreview ? `<div style="margin-top:8px;"><b>Clave guardada:</b> ${escapeHtml(cfg.apiKeyPreview)}</div>` : ''}
      </div>
    `;
  }

  async function cargarEstadoCorreo() {
    const box = document.getElementById('correo-status');
    if (!box) return;
    box.className = 'sp-loading';
    box.innerHTML = '<span class="spinner"></span> Consultando estado del correo…';
    try {
      const status = await window.API.soporte.correoEstado();
      box.className = '';
      renderCorreoStatus(status);
      const cfg = (status && status.config) || {};
      const provider = document.getElementById('correo-provider');
      const senderEmail = document.getElementById('correo-sender-email');
      const senderName = document.getElementById('correo-sender-name');
      const replyTo = document.getElementById('correo-reply-to');
      const enabled = document.getElementById('correo-enabled');
      if (provider && cfg.provider && ['brevo', 'resend', 'sendgrid'].includes(cfg.provider)) provider.value = cfg.provider;
      if (senderEmail && cfg.senderEmail) senderEmail.value = cfg.senderEmail;
      if (senderName && cfg.senderName) senderName.value = cfg.senderName;
      if (replyTo && cfg.replyTo) replyTo.value = cfg.replyTo;
      if (enabled) enabled.checked = cfg.enabled !== false;
    } catch (error) {
      box.className = '';
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  // ── Pestaña Banner de actualización ───────────────────────────────────────
  let bannerState = null;

  function bannerAttr(value) {
    return escapeHtml(value == null ? '' : String(value)).replace(/"/g, '&quot;');
  }

  // Las imágenes recién subidas aún no están referenciadas por la config del
  // banner, así que /uploads las protege. En la vista previa del panel se pasa
  // el token de soporte; al guardar quedan públicas para el banner del CRM.
  function bannerPreviewUrl(url) {
    const value = String(url || '');
    if (!value || !/^\/uploads\//i.test(value)) return value;
    let token = '';
    try { token = localStorage.getItem('soporte_token') || ''; } catch (e) { /* ignore */ }
    if (!token) return value;
    return `${value}${value.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
  }

  function bannerImages(state) {
    const list = Array.isArray(state && state.images) ? state.images.filter(Boolean) : [];
    if (list.length) return list;
    return state && state.image ? [state.image] : [];
  }

  function setBannerAlertMessage(message, type) {
    const box = document.getElementById('banner-save-alert');
    if (!box) return;
    if (!message) { hideAlert(box); return; }
    showAlert(box, message, type || 'info');
  }

  async function renderBanner() {
    const box = document.getElementById('banner-container');
    if (!box) return;
    box.className = 'sp-loading';
    box.innerHTML = '<span class="spinner"></span> Cargando banner…';
    try {
      bannerState = await window.API.soporte.banner();
      renderBannerForm();
    } catch (error) {
      box.className = '';
      box.innerHTML = `<div class="alert show alert-error">${escapeHtml(error.message)}</div>`;
    }
  }

  function renderBannerForm() {
    const box = document.getElementById('banner-container');
    if (!box || !bannerState) return;

    const state = bannerState;
    const mode = state.mode === 'rotating' ? 'rotating' : 'single';
    const images = bannerImages(state);
    const singleSrc = state.image || '/BANNERAPP-NUEVA.png';
    const visible = Boolean(state.visible);

    const thumbs = images.length
      ? images.map((url, index) => `
          <div style="position:relative;border:1px solid var(--border);border-radius:10px;overflow:hidden;background:#140c1e;">
            <img src="${bannerAttr(bannerPreviewUrl(url))}" alt="Imagen ${index + 1}" style="display:block;width:100%;height:110px;object-fit:cover;">
            <button class="btn btn-danger btn-sm" type="button" data-banner-remove="${index}" style="position:absolute;top:6px;right:6px;padding:2px 7px;font-size:11px;">Quitar</button>
          </div>`).join('')
      : '<div style="color:var(--text-muted);font-size:12px;padding:10px 0;">Aún no hay imágenes cargadas en el modo rotativo.</div>';

    box.className = '';
    box.innerHTML = `
      <div class="sp-card">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;">
          <div style="flex:1 1 320px;">
            <h3 style="margin-bottom:4px;color:var(--gold);">&#128444;&#65039; Estado del banner</h3>
            <p style="color:var(--text-muted);font-size:12px;margin:0;">${visible ? 'El banner está <b>visible</b> ahora mismo al entrar al CRM.' : 'El banner está <b>oculto</b> o todavía no llega la fecha de lanzamiento.'} Fecha de lanzamiento: ${escapeHtml(state.releaseAtLocal || state.releaseAt || '—')}.</p>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--text);white-space:nowrap;">
            <input id="banner-enabled" type="checkbox" ${state.enabled ? 'checked' : ''} style="width:auto;accent-color:var(--gold);"> Mostrar banner
          </label>
        </div>
        <div style="margin-top:14px;display:flex;flex-direction:column;gap:8px;font-size:13px;color:var(--text);">
          <label style="display:flex;align-items:center;gap:8px;">
            <input id="banner-always" type="checkbox" ${state.alwaysShow !== false ? 'checked' : ''} style="width:auto;accent-color:var(--gold);">
            Mostrar siempre al entrar al CRM (sin esperar a que el usuario lo haya visto)
          </label>
        </div>
        <div id="banner-alert" class="alert" style="margin-top:12px;"></div>
      </div>

      <div class="sp-card">
        <h3 style="margin-bottom:6px;color:var(--gold);">&#127912; Imagen y modo</h3>
        <p style="color:var(--text-muted);font-size:12px;margin:0 0 14px;">Elige una imagen fija o carga varias para mostrarlas una tras otra. Formatos permitidos: JPG, PNG, WEBP, GIF, BMP, AVIF, TIFF o HEIC (máx. 15 MB por imagen).</p>

        <div class="fgroup" style="max-width:320px;">
          <label for="banner-mode">Modo del banner</label>
          <select id="banner-mode">
            <option value="single" ${mode === 'single' ? 'selected' : ''}>Una imagen fija</option>
            <option value="rotating" ${mode === 'rotating' ? 'selected' : ''}>Varias imágenes en rotación</option>
          </select>
        </div>

        <div id="banner-single" style="margin-top:14px;${mode === 'single' ? '' : 'display:none;'}">
          <div style="display:grid;grid-template-columns:minmax(180px,260px) 1fr;gap:14px;align-items:start;">
            <img id="banner-single-preview" src="${bannerAttr(bannerPreviewUrl(singleSrc))}" alt="Vista previa" style="display:block;width:100%;max-height:220px;object-fit:contain;border:1px solid var(--border);border-radius:10px;background:#140c1e;">
            <div>
              <div class="fgroup">
                <label for="banner-image-url">Imagen fija (ruta o URL)</label>
                <input id="banner-image-url" type="text" value="${bannerAttr(singleSrc)}" placeholder="/uploads/imagen.jpg">
              </div>
              <div class="fgroup">
                <label for="banner-file-single">O sube una imagen desde tu equipo</label>
                <input id="banner-file-single" type="file" accept="image/*">
              </div>
            </div>
          </div>
        </div>

        <div id="banner-rotating" style="margin-top:14px;${mode === 'rotating' ? '' : 'display:none;'}">
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-bottom:12px;">${thumbs}</div>
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;">
            <div class="fgroup" style="flex:1 1 260px;">
              <label for="banner-file-multiple">Agregar imágenes (puedes elegir varias)</label>
              <input id="banner-file-multiple" type="file" accept="image/*" multiple>
            </div>
            <div class="fgroup" style="max-width:180px;">
              <label for="banner-rotate-ms">Segundos por imagen</label>
              <input id="banner-rotate-ms" type="number" min="1.5" max="60" step="0.5" value="${Number(state.rotateMs || 5000) / 1000}">
            </div>
          </div>
          <p style="color:var(--text-muted);font-size:12px;margin:10px 0 0;">El banner muestra cada imagen el tiempo indicado y luego continúa con la siguiente, con el mismo diseño y fundido actual.</p>
        </div>

        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:16px;">
          <button class="btn btn-gold" id="banner-save" type="button">Guardar banner</button>
          <button class="btn btn-ghost" id="banner-refresh" type="button">Recargar</button>
        </div>
        <div id="banner-save-alert" class="alert" style="margin-top:12px;"></div>
      </div>
    `;

    const modeEl = document.getElementById('banner-mode');
    const singleBox = document.getElementById('banner-single');
    const rotatingBox = document.getElementById('banner-rotating');
    if (modeEl) {
      modeEl.addEventListener('change', () => {
        const isRotating = modeEl.value === 'rotating';
        if (singleBox) singleBox.style.display = isRotating ? 'none' : '';
        if (rotatingBox) rotatingBox.style.display = isRotating ? '' : 'none';
      });
    }

    const urlEl = document.getElementById('banner-image-url');
    const preview = document.getElementById('banner-single-preview');
    if (urlEl && preview) {
      urlEl.addEventListener('input', () => {
        preview.src = bannerPreviewUrl(urlEl.value.trim() || '/BANNERAPP-NUEVA.png');
      });
    }

    const singleFile = document.getElementById('banner-file-single');
    if (singleFile) {
      singleFile.addEventListener('change', async () => {
        const file = singleFile.files && singleFile.files[0];
        if (!file) return;
        await uploadBannerImages([file], 'single');
      });
    }

    const multipleFile = document.getElementById('banner-file-multiple');
    if (multipleFile) {
      multipleFile.addEventListener('change', async () => {
        const files = Array.from(multipleFile.files || []);
        if (!files.length) return;
        await uploadBannerImages(files, 'multiple');
      });
    }

    box.querySelectorAll('[data-banner-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const index = Number(btn.dataset.bannerRemove);
        bannerState.images = bannerImages(bannerState).filter((_, i) => i !== index);
        renderBannerForm();
        setBannerAlertMessage('Imagen quitada de la lista. Guarda para aplicar el cambio.', 'info');
      });
    });

    const save = document.getElementById('banner-save');
    if (save) {
      save.addEventListener('click', async () => {
        const selectedMode = document.getElementById('banner-mode').value === 'rotating' ? 'rotating' : 'single';
        const rotateEl = document.getElementById('banner-rotate-ms');
        const payload = {
          enabled: document.getElementById('banner-enabled').checked,
          alwaysShow: document.getElementById('banner-always').checked,
          mode: selectedMode,
        };
        if (selectedMode === 'rotating') {
          payload.images = bannerImages(bannerState);
          if (rotateEl) payload.rotateMs = Number(rotateEl.value || 5) * 1000;
        } else {
          payload.image = document.getElementById('banner-image-url').value.trim();
        }

        save.disabled = true;
        setBannerAlertMessage('Guardando banner…', 'info');
        try {
          bannerState = await window.API.soporte.guardarBanner(payload);
          renderBannerForm();
          setBannerAlertMessage('Banner guardado. Los cambios se aplican al instante en el CRM.', 'success');
        } catch (error) {
          setBannerAlertMessage(error.message, 'error');
        } finally {
          save.disabled = false;
        }
      });
    }

    const refresh = document.getElementById('banner-refresh');
    if (refresh) refresh.addEventListener('click', renderBanner);
  }

  async function uploadBannerImages(files, target) {
    if (!bannerState) return;
    bannerState.mode = target === 'single' ? 'single' : 'rotating';
    setBannerAlertMessage('Subiendo imagen…', 'info');
    try {
      for (const file of files) {
        const data = await window.API.soporte.subirImagenBanner(file);
        if (!data || !data.url) continue;
        if (target === 'single') {
          bannerState.image = data.url;
        } else {
          const list = bannerImages(bannerState);
          if (!list.includes(data.url)) list.push(data.url);
          bannerState.images = list;
        }
      }
      renderBannerForm();
      setBannerAlertMessage('Imagen cargada. Guarda el banner para aplicarla.', 'success');
    } catch (error) {
      setBannerAlertMessage(error.message, 'error');
    }
  }

  function initCorreo() {
    if (correoReady) {
      cargarEstadoCorreo();
      return;
    }
    correoReady = true;

    const form = document.getElementById('correo-form');
    if (form) {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const alertBox = 'correo-alert';
        const save = document.getElementById('correo-save');
        const provider = document.getElementById('correo-provider').value;
        const apiKey = document.getElementById('correo-api-key').value.trim();
        const senderEmail = document.getElementById('correo-sender-email').value.trim();
        const senderName = document.getElementById('correo-sender-name').value.trim();
        const replyTo = document.getElementById('correo-reply-to').value.trim();
        const enabled = document.getElementById('correo-enabled').checked;

        if (!senderEmail) {
          setCorreoAlert(alertBox, 'Escribe el correo remitente verificado en el proveedor.', 'error');
          return;
        }
        if (!apiKey) {
          const hint = window.confirm('No escribiste una clave API. Si ya habías guardado una, se conservará. ¿Continuar?');
          if (!hint) return;
        }

        if (save) save.disabled = true;
        setCorreoAlert(alertBox, '');
        try {
          const status = await window.API.soporte.guardarCorreo({ provider, apiKey, senderEmail, senderName, replyTo, enabled });
          renderCorreoStatus(status);
          document.getElementById('correo-api-key').value = '';
          setCorreoAlert(alertBox, 'Configuración guardada. Envía un correo de prueba para confirmar que llega.', 'success');
        } catch (error) {
          setCorreoAlert(alertBox, error.message, 'error');
        } finally {
          if (save) save.disabled = false;
        }
      });
    }

    const reset = document.getElementById('correo-reset');
    if (reset) {
      reset.addEventListener('click', async () => {
        if (!window.confirm('¿Quitar la configuración de correo guardada? El envío volverá a usar las variables del servidor.')) return;
        reset.disabled = true;
        setCorreoAlert('correo-alert', '');
        try {
          const status = await window.API.soporte.eliminarCorreo();
          renderCorreoStatus(status);
          const apiKey = document.getElementById('correo-api-key');
          if (apiKey) apiKey.value = '';
          setCorreoAlert('correo-alert', 'Configuración eliminada. El correo usa ahora las variables del servidor.', 'success');
        } catch (error) {
          setCorreoAlert('correo-alert', error.message, 'error');
        } finally {
          reset.disabled = false;
        }
      });
    }

    const test = document.getElementById('correo-test');
    if (test) {
      test.addEventListener('click', async () => {
        const email = document.getElementById('correo-test-email').value.trim();
        if (!email) {
          setCorreoAlert('correo-test-alert', 'Escribe un correo de destino para la prueba.', 'error');
          return;
        }
        test.disabled = true;
        setCorreoAlert('correo-test-alert', '');
        try {
          await window.API.soporte.probarCorreo({ email });
          setCorreoAlert('correo-test-alert', `Correo de prueba enviado a ${email}. Revisa la bandeja de entrada y la carpeta de spam.`, 'success');
          cargarEstadoCorreo();
        } catch (error) {
          setCorreoAlert('correo-test-alert', error.message, 'error');
          cargarEstadoCorreo();
        } finally {
          test.disabled = false;
        }
      });
    }

    const testEmail = document.getElementById('correo-test-email');
    const savedUser = getSavedUser();
    if (testEmail && !testEmail.value && savedUser && savedUser.email) {
      testEmail.value = savedUser.email;
    }

    const goCampaign = document.getElementById('correo-ir-campana');
    if (goCampaign) {
      goCampaign.addEventListener('click', () => {
        activarTab('suscriptores');
        setTimeout(() => {
          const subject = document.getElementById('camp-subject');
          if (subject) { subject.focus(); subject.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        }, 120);
      });
    }

    // Relanza el banner "nueva versión" y el push sin esperar a reiniciar el
    // servidor (por ejemplo, justo después de publicar un bump de versión).
    const relanzarVersion = document.getElementById('correo-relanzar-version');
    if (relanzarVersion) {
      relanzarVersion.addEventListener('click', async () => {
        if (!window.confirm('¿Volver a lanzar el aviso de actualización? Llegará a todos los dispositivos suscritos y a las sesiones abiertas.')) return;
        relanzarVersion.disabled = true;
        setCorreoAlert('correo-version-alert', 'Enviando aviso de la nueva versión…', 'info');
        try {
          const result = await window.API.soporte.notificarVersion();
          setCorreoAlert(
            'correo-version-alert',
            (result && result.message) || 'Aviso de actualización relanzado.',
            'success'
          );
        } catch (error) {
          setCorreoAlert('correo-version-alert', error.message, 'error');
        } finally {
          relanzarVersion.disabled = false;
        }
      });
    }

    cargarEstadoCorreo();
  }

  function renderHerramientas() {
    renderMonitoreo();
    renderDiagnostico();
    if (!herramientasUsersLoaded) cargarUsuariosHerramientas();
  }

  function initHerramientas() {
    const mon = document.getElementById('ht-mon-refresh');
    if (mon) mon.addEventListener('click', renderMonitoreo);
    const diag = document.getElementById('ht-diag-refresh');
    if (diag) diag.addEventListener('click', renderDiagnostico);
    const audBtn = document.getElementById('ht-aud-load');
    if (audBtn) audBtn.addEventListener('click', cargarAuditoria);

    const accion = async (name) => {
      const preguntas = {
        'limpiar-cache': '¿Limpiar la caché y actualizar la app en TODOS los dispositivos conectados?',
        recargar: '¿Recargar la aplicación en TODOS los dispositivos conectados?',
        'cerrar-sesiones': '¿Cerrar TODAS las sesiones del equipo? Solo se conservará la tuya; los demás deberán iniciar sesión de nuevo.',
      };
      if (!window.confirm(preguntas[name] || '¿Continuar?')) return;
      try {
        const r = await window.API.soporte.accionMasiva({ accion: name });
        showAlert2(null, 'ht-mt-alert', (r && r.message) || 'Acción enviada.', 'success');
      } catch (error) {
        showAlert2(null, 'ht-mt-alert', error.message, 'error');
      }
    };
    const b1 = document.getElementById('ht-limpiar');
    if (b1) b1.addEventListener('click', () => accion('limpiar-cache'));
    const b2 = document.getElementById('ht-recargar');
    if (b2) b2.addEventListener('click', () => accion('recargar'));
    const b3 = document.getElementById('ht-cerrar-ses');
    if (b3) b3.addEventListener('click', () => accion('cerrar-sesiones'));

    // Reparación de suscripciones push duplicadas (avisos repetidos en celular).
    const pushFix = document.getElementById('ht-push-fix');
    if (pushFix) {
      pushFix.addEventListener('click', async () => {
        if (!window.confirm('¿Reparar las notificaciones push? Se eliminarán las suscripciones repetidas del mismo dispositivo.')) return;
        pushFix.disabled = true;
        try {
          const r = await window.API.soporte.limpiarPush();
          showAlert2(null, 'ht-mt-alert', (r && r.message) || 'Suscripciones push revisadas.', 'success');
        } catch (error) {
          showAlert2(null, 'ht-mt-alert', error.message, 'error');
        } finally {
          pushFix.disabled = false;
        }
      });
    }

    const form = document.getElementById('ht-notif-form');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = new FormData(form);
        const body = { title: data.get('title'), message: data.get('message'), audience: data.get('audience') };
        try {
          const r = await window.API.soporte.notificarMasivo(body);
          form.reset();
          showAlert2(null, 'ht-notif-alert', `Notificación enviada a ${r.enviadas} de ${r.total} usuarios.`, 'success');
        } catch (error) {
          showAlert2(null, 'ht-notif-alert', error.message, 'error');
        }
      });
    }
  }

  async function init() {
    const token = getToken();
    if (!token) {
      window.location.replace('index.html');
      return;
    }

    const session = await refreshSession();
    if (!session) {
      clearSession();
      window.location.replace('index.html');
      return;
    }

    const nameEl = document.getElementById('sp-user-name');
    const photoEl = document.getElementById('sp-user-photo');
    if (nameEl) nameEl.textContent = (session && session.name) || (getSavedUser() || {}).name || 'Soporte';
    if (photoEl) {
      if (!photoEl._wired) {
        photoEl._wired = true;
        photoEl.addEventListener('error', () => { photoEl.style.display = 'none'; });
      }
      if (session && session.photo) {
        photoEl.style.display = '';
        photoEl.src = session.photo;
      } else {
        photoEl.style.display = 'none';
        photoEl.removeAttribute('src');
      }
    }

    document.getElementById('btn-sp-logout').addEventListener('click', async () => {
      try { await window.API.soporte.logout(); } catch (e) { /* ignore */ }
      clearSession();
      window.location.replace('index.html');
    });

    // Salida rápida al CRM: permite volver a la aplicación sin tener que
    // cerrar la sesión de soporte. Si no hay sesión CRM activa, se manda al
    // login para que el usuario elija cómo entrar.
    const backBtn = document.getElementById('btn-sp-back');
    if (backBtn && !backBtn._wired) {
      backBtn._wired = true;
      backBtn.addEventListener('click', () => {
        const crmActiva = Boolean(window.ApiClient && window.ApiClient.isAuthenticated && window.ApiClient.isAuthenticated());
        window.location.href = crmActiva ? 'home.html' : 'index.html';
      });
    }

    initTabs();
    initLogs();
    initRespaldo();
    initSesiones();
    initAnuncios();
    initSolicitudes();
    initChat();
    initMantenimiento();
    initHerramientas();
    initSuscriptores();
    initEncuestas();
    initActividad();

    renderResumen();
    renderGuia();
    renderUsuarios();
    renderConfig();
    renderRolesPermisos();
    loadLogs();
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', () => window.SoportePanel.init());
