'use strict';

/*
 * Banner de lanzamiento de la actualización "la buena".
 *
 * Se muestra UNA VEZ por usuario, a partir de la fecha programada en el servidor
 * (1 de diciembre de 2026, 12:00 PM de Hermosillo). La fecha y los tiempos los
 * decide el backend (/api/config/release-banner) para que no dependan del reloj
 * del dispositivo.
 *
 * Flujo (opción elegida por el cliente):
 *   - Quien ya respondió la encuesta lo ve directo al entrar al CRM.
 *   - Quien todavía no la respondió pasa primero por la encuesta y, al
 *     terminar, ve el banner antes de regresar al inicio.
 *
 * Comportamiento: aparece 5 s quieto y luego se desvanece lentamente 3.5 s
 * (valores configurables desde el backend). Se adapta a PC, tablet, celular y
 * PWA mostrando la imagen completa (sin recortes) centrada.
 */
window.ReleaseBanner = (() => {
  const SEEN_PREFIX = 'crm_release_banner_seen';
  const OVERLAY_ID = 'release-banner-overlay';
  const BLOCKING = '#welcome-overlay, #modal-overlay, #mtn-overlay, #idle-overlay, #ccarta-overlay, #whatsnew-overlay, #version-updated-overlay, #release-banner-overlay';

  let stateCache = null;
  let shownThisSession = false;

  function storedUser() {
    try {
      return (window.ApiClient && window.ApiClient.getStoredUser && window.ApiClient.getStoredUser()) || {};
    } catch (error) {
      return {};
    }
  }

  function userId() {
    const user = storedUser();
    return String(user._id || user.id || 'anon');
  }

  function seenKey(version) {
    return `${SEEN_PREFIX}_${String(version || 'release')}_${userId()}`;
  }

  function hasSeen(version) {
    try {
      return localStorage.getItem(seenKey(version)) === '1';
    } catch (error) {
      return false;
    }
  }

  function markSeen(version) {
    try {
      localStorage.setItem(seenKey(version), '1');
    } catch (error) { /* sin almacenamiento */ }
  }

  async function fetchState() {
    if (stateCache) return stateCache;
    if (!window.API || !window.API.config || typeof window.API.config.releaseBanner !== 'function') return null;
    try {
      const data = await window.API.config.releaseBanner();
      stateCache = data && typeof data === 'object' ? data : null;
      return stateCache;
    } catch (error) {
      return null;
    }
  }

  function injectStyles() {
    if (document.getElementById('release-banner-style')) return;
    const style = document.createElement('style');
    style.id = 'release-banner-style';
    style.textContent = `
      #${OVERLAY_ID} {
        position: fixed;
        inset: 0;
        z-index: 9800;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: clamp(10px, 3vw, 32px);
        background: radial-gradient(circle at 50% 30%, rgba(59, 22, 90, 0.86), rgba(10, 5, 20, 0.94));
        -webkit-backdrop-filter: blur(6px);
        backdrop-filter: blur(6px);
        opacity: 0;
        transition: opacity 360ms ease;
      }
      #${OVERLAY_ID}.is-visible { opacity: 1; }
      #${OVERLAY_ID}.is-leaving {
        opacity: 0;
        transition: opacity var(--release-fade, 3.5s) ease;
        pointer-events: none;
      }
      #${OVERLAY_ID} .release-card {
        position: relative;
        width: min(100%, 1000px);
        max-height: 92vh;
        border-radius: clamp(14px, 2vw, 24px);
        overflow: hidden;
        background: #1a1026;
        box-shadow: 0 30px 90px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(212, 175, 55, 0.35);
        display: flex;
        align-items: center;
        justify-content: center;
        transform: scale(0.96);
        transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      #${OVERLAY_ID}.is-visible .release-card { transform: scale(1); }
      #${OVERLAY_ID} .release-img {
        display: block;
        width: 100%;
        height: auto;
        max-height: 92vh;
        object-fit: contain;
        background: #1a1026;
      }
      #${OVERLAY_ID} .release-close {
        position: absolute;
        top: 10px;
        right: 10px;
        width: 38px;
        height: 38px;
        border: none;
        border-radius: 50%;
        cursor: pointer;
        font-size: 20px;
        line-height: 1;
        color: #fff;
        background: rgba(0, 0, 0, 0.5);
        display: grid;
        place-items: center;
        transition: background 160ms ease, transform 160ms ease;
      }
      #${OVERLAY_ID} .release-close:hover { background: rgba(0, 0, 0, 0.75); transform: scale(1.05); }
      @media (max-width: 640px) {
        #${OVERLAY_ID} { padding: 8px; }
        #${OVERLAY_ID} .release-card { width: 100%; max-height: 94vh; border-radius: 16px; }
        #${OVERLAY_ID} .release-img { max-height: 94vh; }
        #${OVERLAY_ID} .release-close { top: 6px; right: 6px; width: 34px; height: 34px; font-size: 18px; }
      }
      @media (prefers-reduced-motion: reduce) {
        #${OVERLAY_ID}, #${OVERLAY_ID} .release-card { transition: opacity 200ms ease; }
        #${OVERLAY_ID} .release-card { transform: none; }
      }
    `;
    document.head.appendChild(style);
  }

  // Muestra el overlay y resuelve cuando termina (auto-ocultado o cerrado).
  function open(state) {
    injectStyles();
    const holdMs = Number(state.holdMs) > 0 ? Number(state.holdMs) : 5000;
    const fadeMs = Number(state.fadeMs) > 0 ? Number(state.fadeMs) : 3500;

    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', 'Nueva actualización de INMOBLES');
      overlay.style.setProperty('--release-fade', `${fadeMs}ms`);
      overlay.innerHTML = `
        <div class="release-card">
          <button class="release-close" type="button" aria-label="Cerrar">&times;</button>
          <img class="release-img" alt="Nueva actualización de INMOBLES" src="${String(state.image || '/BANNERAPP-NUEVA.png')}">
        </div>`;

      let finishTimer = null;
      let fadeTimer = null;
      let done = false;

      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(finishTimer);
        clearTimeout(fadeTimer);
        overlay.remove();
        resolve(true);
      };

      const startFade = () => {
        overlay.classList.add('is-leaving');
        fadeTimer = setTimeout(finish, fadeMs + 120);
      };

      const img = overlay.querySelector('.release-img');
      if (img) {
        img.addEventListener('error', () => {
          // Sin imagen no hay nada que celebrar: se cierra sin bloquear.
          finish();
        });
      }

      overlay.querySelector('.release-close').addEventListener('click', () => {
        overlay.classList.add('is-leaving');
        clearTimeout(finishTimer);
        fadeTimer = setTimeout(finish, fadeMs + 120);
      });
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) {
          overlay.classList.add('is-leaving');
          clearTimeout(finishTimer);
          fadeTimer = setTimeout(finish, fadeMs + 120);
        }
      });

      document.body.appendChild(overlay);
      // Forzar reflow para que la transición de entrada se reproduzca.
      // eslint-disable-next-line no-unused-expressions
      overlay.offsetWidth;
      requestAnimationFrame(() => overlay.classList.add('is-visible'));

      // 5 s visible + fundido lento controlado por CSS.
      finishTimer = setTimeout(startFade, holdMs);
    });
  }

  // Decide si corresponde mostrarlo y lo muestra. Devuelve true si se mostró
  // (y ya terminó), false si no correspondía.
  async function showIfDue() {
    if (shownThisSession) return false;
    if (document.getElementById(OVERLAY_ID)) return false;

    const state = await fetchState();
    if (!state || !state.visible) return false;

    const version = state.version || 'release';
    if (hasSeen(version)) return false;

    // No encimar el banner con otro modal (bienvenida, guía, mantenimiento).
    if (document.querySelector(BLOCKING)) {
      for (let i = 0; i < 18; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        if (document.getElementById(OVERLAY_ID)) return false;
        if (!document.querySelector(BLOCKING)) break;
      }
    }

    // Se marca como visto al abrirlo: una recarga a mitad del fundido no lo
    // vuelve a mostrar.
    shownThisSession = true;
    markSeen(version);
    const overridden = { ...state, image: state.image || '/BANNERAPP-NUEVA.png' };
    await open(overridden);
    return true;
  }

  // Fuerza la comprobación sin importar la marca previa (uso manual desde
  // Soporte o pruebas). No se usa automáticamente.
  async function forceShow() {
    const state = await fetchState();
    if (!state) return false;
    return open({ ...state, image: state.image || '/BANNERAPP-NUEVA.png' });
  }

  return { showIfDue, forceShow, open };
})();
