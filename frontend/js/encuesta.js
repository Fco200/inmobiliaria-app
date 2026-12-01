'use strict';

// Encuesta obligatoria de satisfacción de FV DIGITAL HMO sobre el CRM
// INMOBLES. Es una página independiente (no incluye multipage.js) para evitar
// bucles de redirección: aquí no se renderizan módulos del CRM.
window.EncuestaPage = (() => {
  const form = document.getElementById('survey-form');
  const formWrap = document.getElementById('survey-form-wrap');
  const doneBox = document.getElementById('survey-done');
  const alertBox = document.getElementById('survey-alert');
  const submitBtn = document.getElementById('survey-submit');
  const ratingInput = document.getElementById('survey-rating');
  const ratingValue = document.getElementById('rating-value');
  const opinion = document.getElementById('survey-opinion');
  const suggestions = document.getElementById('survey-suggestions');
  const progressBar = document.getElementById('survey-progress-bar');
  const progressText = document.getElementById('survey-progress-text');
  let redirectTimer = null;

  function showAlert(message, type) {
    if (!alertBox) return;
    alertBox.textContent = message || '';
    alertBox.className = `survey-alert show ${type || 'error'}`;
  }

  function clearAlert() {
    if (!alertBox) return;
    alertBox.className = 'survey-alert';
    alertBox.textContent = '';
  }

  function storedUser() {
    try {
      return window.ApiClient.getStoredUser() || {};
    } catch (error) {
      return {};
    }
  }

  function markUserCompleted() {
    const user = storedUser();
    if (!user || !(user._id || user.id)) return;
    user.surveyCompleted = true;
    user.surveyCompletedAt = new Date().toISOString();
    try { window.ApiClient.setStoredUser(user); } catch (error) { /* sin almacenamiento */ }
  }

  function fillUser() {
    const user = storedUser();
    const name = user.name || user.username || 'Usuario';
    const email = user.email || '';
    const nameEl = document.getElementById('survey-user-name');
    const emailEl = document.getElementById('survey-user-email');
    const avatarEl = document.getElementById('survey-avatar');
    if (nameEl) nameEl.textContent = name;
    if (emailEl) emailEl.textContent = email;
    if (avatarEl) avatarEl.textContent = String(name).charAt(0).toUpperCase();
  }

  // Tras responder (o si ya había respondido) muestra el banner de lanzamiento
  // si ya llegó la fecha programada y luego regresa al inicio. Si el banner no
  // corresponde, va directo a home.html.
  function goHomeAfterBanner() {
    let settled = false;
    const go = () => {
      if (settled) return;
      settled = true;
      window.location.replace('home.html');
    };
    if (window.ReleaseBanner && typeof window.ReleaseBanner.showIfDue === 'function') {
      // showIfDue resuelve cuando el banner termina (o enseguida si no toca).
      Promise.resolve(window.ReleaseBanner.showIfDue()).then(go).catch(go);
      // Respaldo: si por cualquier motivo el banner no resuelve, no dejar al
      // usuario atrapado en la encuesta.
      setTimeout(go, 14000);
    } else {
      go();
    }
  }

  function showDone(already) {
    if (formWrap) formWrap.classList.add('hidden');
    if (doneBox) doneBox.classList.remove('hidden');
    const title = doneBox && doneBox.querySelector('h2');
    const text = doneBox && doneBox.querySelector('p');
    if (already) {
      if (title) title.textContent = 'Ya respondiste esta encuesta';
      if (text) text.textContent = 'Tu respuesta ya está registrada y ligada a tu cuenta. Gracias por ayudar a mejorar el CRM de FV DIGITAL HMO.';
    }
    clearTimeout(redirectTimer);
    redirectTimer = setTimeout(goHomeAfterBanner, already ? 1800 : 2600);
  }

  function checkedValues(name) {
    return Array.from(form.querySelectorAll(`input[name="${name}"]:checked`)).map((input) => input.value);
  }

  function updateProgress() {
    const satisfaction = checkedValues('satisfaction').length > 0;
    const areas = checkedValues('improvementAreas').length > 0;
    const recommend = checkedValues('recommend').length > 0;
    const opinionOk = Boolean(opinion && opinion.value.trim());
    const total = [satisfaction, areas, recommend, opinionOk].filter(Boolean).length;
    const pct = Math.round((total / 4) * 100);
    if (progressBar) progressBar.style.width = `${pct}%`;
    if (progressText) progressText.textContent = `${pct}%`;
  }

  function collect() {
    const satisfaction = Number(checkedValues('satisfaction')[0]);
    const rating = Number(ratingInput ? ratingInput.value : 0);
    const recommend = checkedValues('recommend')[0] || '';
    const areas = checkedValues('improvementAreas').slice();
    let opinionText = opinion ? opinion.value.trim() : '';
    if (opinionText.length > 3000) opinionText = opinionText.slice(0, 3000);

    if (!satisfaction) return { error: 'Selecciona qué tan satisfecho estás con el CRM.' };
    if (!areas.length) return { error: 'Elige al menos un área de mejora.' };
    if (!recommend) return { error: 'Indica si recomendarías esta app o una parecida.' };
    if (!opinionText) return { error: 'Escribe tu opinión general sincera para continuar.' };

    return {
      body: {
        satisfaction,
        rating,
        recommend,
        improvementAreas: areas,
        suggestions: suggestions ? suggestions.value.trim() : '',
        opinion: opinionText,
      },
    };
  }

  async function submit(event) {
    event.preventDefault();
    clearAlert();

    const result = collect();
    if (result.error) {
      showAlert(result.error, 'error');
      const invalid = form.querySelector('input[name="satisfaction"]');
      if (invalid && !checkedValues('satisfaction').length) invalid.focus();
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Enviando respuestas…';
    }

    try {
      await window.API.surveys.submit(result.body);
      markUserCompleted();
      showAlert('¡Gracias! Tu respuesta quedó registrada.', 'success');
      showDone(false);
    } catch (error) {
      showAlert((error && error.message) || 'No se pudo enviar la encuesta. Intenta de nuevo.', 'error');
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Enviar mis respuestas';
      }
    }
  }

  function wireCounters() {
    if (opinion) {
      const count = document.getElementById('opinion-count');
      const update = () => { if (count) count.textContent = String(opinion.value.length); };
      opinion.addEventListener('input', () => { update(); updateProgress(); });
      update();
    }
    if (suggestions) {
      const count = document.getElementById('suggestions-count');
      const update = () => { if (count) count.textContent = String(suggestions.value.length); };
      suggestions.addEventListener('input', update);
      update();
    }
    if (ratingInput) {
      const update = () => {
        if (ratingValue) ratingValue.textContent = ratingInput.value;
      };
      ratingInput.addEventListener('input', update);
      update();
    }
  }

  function wireLogoFallbacks() {
    document.querySelectorAll('img[data-fallback]').forEach((img) => {
      img.addEventListener('error', () => {
        const fallback = img.getAttribute('data-fallback');
        if (fallback && img.getAttribute('src') !== fallback) img.src = fallback;
      });
    });
  }

  async function checkStatus() {
    try {
      const data = await window.API.surveys.status();
      if (data && data.completed) {
        markUserCompleted();
        showDone(true);
        return true;
      }
    } catch (error) {
      // Sin conexión o error temporal: se deja el formulario visible para que
      // el usuario pueda intentar responder; el backend sigue siendo la
      // autoridad y guardará la respuesta ligada a su cuenta.
    }
    return false;
  }

  async function init() {
    if (!window.ApiClient || !window.ApiClient.requireAuth('index.html')) return;
    fillUser();
    wireLogoFallbacks();
    wireCounters();

    if (form) {
      form.addEventListener('submit', submit);
      form.addEventListener('change', updateProgress);
      form.addEventListener('input', updateProgress);
    }
    updateProgress();

    const already = await checkStatus();
    if (!already && progressBar) progressBar.style.width = '0%';
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', () => window.EncuestaPage.init());
