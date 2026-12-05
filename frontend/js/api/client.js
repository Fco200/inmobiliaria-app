'use strict';

window.ApiClient = (() => {
  const BASE_URL = window.AppConfig.API_URL;
  const TOKEN_KEY = 'crm_token';
  const USER_KEY = 'crm_user';
  const LOGIN_AT_KEY = 'crm_login_at';
  const TTL_MS = 8 * 60 * 60 * 1000;

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function getStoredUser() {
    try {
      const user = JSON.parse(localStorage.getItem(USER_KEY) || 'null');
      if (!user || typeof user !== 'object') return user;
      // Respuestas antiguas de /auth guardaban solo `id`; el resto del
      // frontend usa `_id`. Se aceptan ambos sin obligar a cerrar sesión.
      if (!user._id && user.id) user._id = user.id;
      if (!user.id && user._id) user.id = user._id;
      return user;
    } catch (error) {
      return null;
    }
  }

  function decodePayload(token) {
    try {
      const part = token.split('.')[1];
      const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
      const json = decodeURIComponent(
        atob(base64).split('').map((c) => `%${('00' + c.charCodeAt(0).toString(16)).slice(-2)}`).join('')
      );
      return JSON.parse(json);
    } catch (error) {
      return null;
    }
  }

  function isExpired() {
    const token = getToken();
    if (!token) return true;
    const payload = decodePayload(token);
    if (payload && payload.exp) {
      return Date.now() >= payload.exp * 1000;
    }
    const loginAt = Number(localStorage.getItem(LOGIN_AT_KEY) || 0);
    if (loginAt) {
      return Date.now() - loginAt > TTL_MS;
    }
    return false;
  }

  function isAuthenticated() {
    return Boolean(getToken()) && !isExpired();
  }

  function setLogin(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user || null));
    localStorage.setItem(LOGIN_AT_KEY, String(Date.now()));
    // Autoriza el banner de actualización SOLO para esta sesión recién
    // iniciada. El banner consume esta marca al mostrarse, por lo que no vuelve
    // a aparecer al cambiar de módulo; se renueva únicamente con otro login.
    try {
      sessionStorage.setItem('crm_release_banner_pending', '1');
      sessionStorage.removeItem('crm_release_banner_shown_session');
    } catch (error) { /* sin almacenamiento */ }
  }

  // Actualiza SOLO el usuario guardado (sin tocar token ni fecha de sesión).
  // Se usa para refrescar el rol y sus permisos sin obligar a re-iniciar sesión.
  function setStoredUser(user) {
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(user || null));
      return true;
    } catch (error) {
      return false;
    }
  }

  function clearToken() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(LOGIN_AT_KEY);
    // Al cerrar sesión se descarta cualquier permiso pendiente del banner: solo
    // debe mostrarse después de meter las credenciales otra vez.
    try {
      sessionStorage.removeItem('crm_release_banner_pending');
      sessionStorage.removeItem('crm_release_banner_shown_session');
    } catch (error) { /* sin almacenamiento */ }
  }

  // Redirige a la pantalla de inicio de sesión si no hay sesión local válida.
  // Devuelve true si hay sesión (para que el llamador continúe) y false si
  // redirigió (el llamador debe detenerse).
  function requireAuth(loginUrl) {
    const url = loginUrl || 'index.html';
    if (!isAuthenticated()) {
      clearToken();
      window.location.replace(url);
      return false;
    }
    return true;
  }

  function handleUnauthorized() {
    // El servidor rechazó el token (401): se limpia localmente y se reutiliza
    // requireAuth para volver al login sin tocar el comportamiento original
    // (no redirigir si ya se está en la pantalla de inicio de sesión).
    clearToken();
    try {
      if (!window.location.pathname.endsWith('index.html') && window.location.pathname !== '/') {
        requireAuth('index.html');
      }
    } catch (error) {
      window.location.href = 'index.html';
    }
  }

  function unwrap(data) {
    if (data && typeof data === 'object') {
      if (data.meta && data.data !== undefined) {
        return { success: data.success, data: data.data, meta: data.meta };
      }
      return data.data !== undefined ? data.data : data;
    }
    return data;
  }

  async function request(path, options = {}) {
    const config = {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    };

    const token = getToken();
    if (token && !isExpired()) config.headers.Authorization = `Bearer ${token}`;

    if (options.body && typeof options.body !== 'string') {
      config.body = JSON.stringify(options.body);
    } else if (options.body) {
      config.body = options.body;
    }

    const url = `${BASE_URL}${path}`;

    let response;
    try {
      response = await fetch(url, config);
    } catch (error) {
      throw new Error('No se pudo conectar con el servidor. Verifica que el backend esté en ejecución.');
    }

    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }

    if (response.status === 401 && getToken()) {
      handleUnauthorized();
      throw new Error('Tu sesión expiró. Inicia sesión nuevamente.');
    }

    if (!response.ok) {
      const message = (data && data.message) || `Error ${response.status}`;
      const error = new Error(message);
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return unwrap(data);
  }

  function buildQuery(params) {
    const query = Object.entries(params || {})
      .filter(([, value]) => value !== '' && value !== null && value !== undefined)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
      .join('&');
    return query ? `?${query}` : '';
  }

  return {
    get: (path, params) => request(`${path}${buildQuery(params)}`),
    post: (path, body) => request(path, { method: 'POST', body }),
    put: (path, body) => request(path, { method: 'PUT', body }),
    patch: (path, body) => request(path, { method: 'PATCH', body }),
    // `body` permite enviar datos en el borrado (p. ej. el asesor al que se
    // reasignan los registros cuando se elimina a otro asesor).
    remove: (path, body) => request(path, { method: 'DELETE', body }),
    postMultipart: (path, form, method = 'POST') => {
      const config = { method, body: form };
      const token = getToken();
      if (token && !isExpired()) {
        config.headers = { Authorization: `Bearer ${token}` };
      }
      return (async () => {
        const response = await fetch(`${BASE_URL}${path}`, config);
        const data = await response.json();
        if (response.status === 401 && getToken()) {
          handleUnauthorized();
          throw new Error('Tu sesión expiró. Inicia sesión nuevamente.');
        }
        if (!response.ok) {
          throw new Error((data && data.message) || `Error ${response.status}`);
        }
        return unwrap(data);
      })();
    },
    // Subida multiparte con progreso real (XMLHttpRequest). Necesaria para
    // archivos grandes: fetch no informa cuánto se ha enviado y el asesor se
    // quedaba sin saber si una carga de cientos de MB seguía avanzando.
    postMultipartProgress: (path, form, onProgress) => new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${BASE_URL}${path}`);
      const token = getToken();
      if (token && !isExpired()) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      // Sin límite de tiempo: una carga de 1 GB en datos móviles puede tardar.
      xhr.timeout = 0;
      xhr.upload.onprogress = (event) => {
        if (onProgress && event.lengthComputable && event.total > 0) {
          onProgress(event.loaded / event.total, event.loaded, event.total);
        }
      };
      xhr.onload = () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch (e) { data = null; }
        if (xhr.status === 401 && getToken()) {
          handleUnauthorized();
          reject(new Error('Tu sesión expiró. Inicia sesión nuevamente.'));
          return;
        }
        if (xhr.status < 200 || xhr.status >= 300) {
          const fallback = xhr.status === 413
            ? 'El servidor de hosting rechazó el archivo por su tamaño. Comprímelo o divídelo.'
            : `Error ${xhr.status}`;
          reject(new Error((data && data.message) || fallback));
          return;
        }
        resolve(unwrap(data));
      };
      xhr.onerror = () => reject(new Error('Se interrumpió la conexión durante la subida. Revisa tu red e intenta de nuevo.'));
      xhr.ontimeout = () => reject(new Error('La subida tardó demasiado. Intenta de nuevo.'));
      xhr.send(form);
    }),
    postBlob: (path, body) => {
      const config = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      };
      const token = getToken();
      if (token && !isExpired()) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      return (async () => {
        const response = await fetch(`${BASE_URL}${path}`, config);
        if (response.status === 401 && getToken()) {
          handleUnauthorized();
          throw new Error('Tu sesión expiró. Inicia sesión nuevamente.');
        }
        if (!response.ok) {
          let data = null;
          try { data = await response.json(); } catch (e) { /* ignore */ }
          throw new Error((data && data.message) || `Error ${response.status}`);
        }
        return response.blob();
      })();
    },
    getBlob: (path, params) => {
      const headers = {};
      const token = getToken();
      if (token && !isExpired()) {
        headers.Authorization = `Bearer ${token}`;
      }
      return (async () => {
        const response = await fetch(`${BASE_URL}${path}${buildQuery(params)}`, { method: 'GET', headers });
        if (response.status === 401 && getToken()) {
          handleUnauthorized();
          throw new Error('Tu sesión expiró. Inicia sesión nuevamente.');
        }
        if (!response.ok) {
          let data = null;
          try { data = await response.json(); } catch (e) { /* ignore */ }
          throw new Error((data && data.message) || `Error ${response.status}`);
        }
        return response.blob();
      })();
    },
    setToken: (token) => localStorage.setItem(TOKEN_KEY, token),
    clearToken,
    getToken,
    getStoredUser,
    setStoredUser,
    setLogin,
    isAuthenticated,
    isExpired,
    requireAuth,
  };
})();
