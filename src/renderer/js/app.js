'use strict';

/**
 * Arranque do Nyx Optmizer: navegacao, cabecalho, licenca e ciclo de vida.
 */

(function () {
  const OTZ = window.OTZ;
  const { icon, toast, esc, fmtTrial } = OTZ.ui;
  const api = OTZ.api;

  OTZ.pages = OTZ.pages || {};

  const NAV = [
    { id: 'dashboard', label: 'Smart', icon: 'sparkles' },
    { id: 'tweaks', label: 'Performance', icon: 'sliders' },
    { id: 'network', label: 'Network', icon: 'globe' },
    { id: 'cleaner', label: 'Cleanup', icon: 'broom' },
  ];

  const state = { info: null, license: null, account: null, page: null, activity: [] };

  const el = {
    tabs: document.getElementById('tabs'),
    rail: document.getElementById('rail-nav'),
    view: document.getElementById('view'),
    adminPill: document.getElementById('admin-pill'),
    proPill: document.getElementById('pro-pill'),
    previewPill: document.getElementById('preview-pill'),
    statusText: document.getElementById('status-text'),
    statusDot: document.getElementById('status-dot'),
    statusMeta: document.getElementById('status-meta'),
    nyxStatus: document.getElementById('nyx-status'),
    nyxStatusValue: document.getElementById('nyx-status-value'),
    crumb: document.getElementById('crumb'),
  };

  let cleanup = null;
  let navMounted = false;
  let tabGliderFrame = 0;
  let licenseTimer = 0;

  /* ------------------------------------------------------------------ */
  /* Utilitarios expostos as paginas                                    */
  /* ------------------------------------------------------------------ */

  OTZ.ui.busy = function busy(button, active, label) {
    if (!button) return;
    if (active) {
      button.querySelector('.nyx-ripple')?.remove();
      button.dataset.restore = button.innerHTML;
      button.disabled = true;
      button.innerHTML = `${icon('refresh', 'ico spin')} ${esc(label || 'A processar…')}`;
    } else {
      if (button.dataset.restore) button.innerHTML = button.dataset.restore;
      delete button.dataset.restore;
      button.disabled = false;
    }
  };

  function pushActivity(label, detail) {
    state.activity.unshift({ label, detail, at: Date.now() });
    state.activity = state.activity.slice(0, 14);
  }

  function relativeTime(timestamp) {
    const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
    if (seconds < 45) return OTZ.i18n.t('agora');
    if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} h`;
    return `${Math.floor(seconds / 86400)} d`;
  }

  function setStatus(text, tone) {
    if (el.statusText) el.statusText.textContent = text;
    if (el.statusDot) el.statusDot.classList.toggle('is-busy', tone === 'busy');
  }

  let updaterStatus = null;

  function paintNyxStatus() {
    if (!el.nyxStatus) return;

    let state = 'online';
    let label = 'ONLINE';
    let detail = `Nyx ${state.info?.version || ''} ligado`;

    if (!navigator.onLine) {
      state = 'offline';
      label = 'OFFLINE';
      detail = 'Sem ligacao a Internet';
    } else if (updaterStatus?.status === 'checking') {
      state = 'checking';
      label = 'A VERIFICAR';
      detail = 'A procurar uma atualizacao';
    } else if (updaterStatus?.status === 'downloading') {
      state = 'updating';
      label = 'A ATUALIZAR';
      detail = `A descarregar a versao ${updaterStatus.updateVersion || 'nova'}`;
    } else if (updaterStatus?.status === 'ready') {
      state = 'ready';
      label = 'UPDATE PRONTA';
      detail = `Versao ${updaterStatus.updateVersion || 'nova'} pronta a instalar`;
    }

    el.nyxStatus.dataset.state = state;
    el.nyxStatus.title = detail;
    if (el.nyxStatusValue) el.nyxStatusValue.textContent = label;
  }

  /* ------------------------------------------------------------------ */
  /* Navegacao                                                          */
  /* ------------------------------------------------------------------ */

  function positionTabGlider(animate) {
    const glider = el.tabs.querySelector('.tab-glider');
    if (!glider) return;
    const active = el.tabs.querySelector('.tab.active');
    if (!active) {
      glider.classList.remove('is-ready');
      return;
    }

    glider.classList.toggle('no-anim', !animate);
    const tabsRect = el.tabs.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    glider.style.setProperty('--tab-x', `${activeRect.left - tabsRect.left}px`);
    glider.style.setProperty('--tab-w', `${activeRect.width}px`);
    glider.classList.add('is-ready');

    if (!animate) {
      void glider.offsetWidth;
      glider.classList.remove('no-anim');
    }
  }

  function renderNav(animate = false) {
    if (!navMounted) {
      el.tabs.innerHTML =
        NAV.map((item, index) => {
          const active = state.page === item.id;
          return `<button class="tab ${active ? 'active' : ''}" style="--i:${index}" type="button" role="tab"
            aria-selected="${active}" data-nav="${item.id}">
            ${icon(item.icon)}<span>${esc(item.label)}</span>
          </button>`;
        }).join('') + '<span class="tab-glider" aria-hidden="true"></span>';

      el.rail.innerHTML = NAV.map((item, index) => {
        const active = state.page === item.id;
        return `<button class="rail-btn ${active ? 'active' : ''}" style="--i:${index}" type="button"
          data-nav="${item.id}" data-tip="${esc(item.label)}" aria-label="${esc(item.label)}">
          <span class="rail-ico">${icon(item.icon)}</span>
          <span class="rail-label">${esc(item.label)}</span>
          <span class="rail-index">${String(index + 1).padStart(2, '0')}</span>
        </button>`;
      }).join('');
      navMounted = true;
    }

    el.tabs.querySelectorAll('.tab').forEach((button) => {
      const active = state.page === button.dataset.nav;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
      if (!active) button.classList.remove('is-activated');
    });

    if (animate) {
      const active = el.tabs.querySelector('.tab.active');
      if (active) {
        active.classList.remove('is-activated');
        void active.offsetWidth;
        active.classList.add('is-activated');
      }
    }
    el.rail.querySelectorAll('.rail-btn').forEach((button) => {
      button.classList.toggle('active', state.page === button.dataset.nav);
    });
    document.getElementById('rail-license')?.classList.toggle('active', state.page === 'license');
    document.getElementById('rail-settings')?.classList.toggle('active', state.page === 'settings');

    cancelAnimationFrame(tabGliderFrame);
    tabGliderFrame = requestAnimationFrame(() => positionTabGlider(animate));
  }

  function updateChrome() {
    const license = state.license;
    if (!license) return;

    let label = 'ATIVAR';
    let tone = 'is-trial';
    if (license.licensed) {
      label =
        license.plan === 'STAFF'
          ? 'STAFF'
          : license.owner
            ? 'OWNER'
            : license.plan === 'BETA'
              ? 'BETA'
              : 'PRO';
      tone = 'is-pro';
    } else if (license.betaAccess) {
      label = 'BETA';
      tone = 'is-beta';
    } else if (license.trial && license.trial.active) {
      label = `TRIAL ${fmtTrial(license.trial)}`;
    } else {
      label = 'FREE';
      tone = 'is-trial';
    }

    el.proPill.textContent = label;
    el.proPill.className = `plan-pill ${tone}`;
    el.proPill.title = license.licensed
      ? `Licenca ${license.planLabel} ativa`
      : license.trial && license.trial.active
        ? `Avaliacao — ${fmtTrial(license.trial)} restantes`
        : OTZ.i18n.t('Plano gratuito — ativa o Pro para desbloquear tudo');

    if (state.info) el.adminPill.hidden = !state.info.isAdmin;
    renderNav(false);
  }

  async function refreshLicense() {
    const previous = state.license;
    try {
      state.license = await api.license.status();
    } catch {
      state.license = null;
    }
    updateChrome();

    if (previous?.canUsePremium && state.license && !state.license.canUsePremium) {
      toast({
        type: 'info',
        title: OTZ.i18n.t('Trial terminou'),
        text: OTZ.i18n.t('Os tweaks premium foram desativados. Os gratuitos continuam disponiveis.'),
      });
      if (state.page && state.page !== 'license') navigate(state.page);
    }

    return state.license;
  }

  async function navigate(id) {
    const page = OTZ.pages[id];
    if (!page) return;

    const previousPage = state.page;
    if (typeof cleanup === 'function') {
      try {
        cleanup();
      } catch {
        /* ignorado */
      }
    }
    cleanup = null;

    state.page = id;
    const previousIndex = NAV.findIndex((item) => item.id === previousPage);
    const nextIndex = NAV.findIndex((item) => item.id === id);
    el.view.dataset.navDir =
      previousIndex < 0 || nextIndex < 0 || previousIndex === nextIndex
        ? 'none'
        : nextIndex > previousIndex
          ? 'next'
          : 'prev';

    renderNav(true);
    document.title = `Nyx Optmizer · ${OTZ.i18n.t(page.title)}`;
    if (el.crumb) el.crumb.textContent = `NYX / ${OTZ.i18n.t(page.title)}`;

    const wrapper = document.createElement('div');
    wrapper.className = 'page';
    el.view.innerHTML = '';
    el.view.appendChild(wrapper);
    el.view.scrollTop = 0;

    try {
      const result = await page.render(wrapper, context);
      if (typeof result === 'function') cleanup = result;
    } catch (error) {
      wrapper.innerHTML = `<div class="empty">${icon('alert')}<span>Ocorreu um erro a abrir esta pagina.</span></div>`;
      toast({
        type: 'error',
        title: 'Erro na interface',
        text: String(error && error.message ? error.message : error),
      });
    }
  }

  const context = {
    api,
    state,
    navigate,
    refreshLicense,
    pushActivity,
    relativeTime,
    setStatus,
  };

  /* ------------------------------------------------------------------ */
  /* Eventos globais                                                    */
  /* ------------------------------------------------------------------ */

  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) return;
      const control = event.target.closest?.('.btn, .tab, .seg button, .plan-pill, .win-btn');
      if (!control || control.disabled) return;

      const rect = control.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 1.7;
      const ripple = document.createElement('span');
      ripple.className = 'nyx-ripple';
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${event.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${event.clientY - rect.top - size / 2}px`;
      control.appendChild(ripple);
      ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
    },
    { passive: true }
  );

  window.addEventListener('resize', () => positionTabGlider(false));

  document.addEventListener('click', (event) => {
    const navTarget = event.target.closest('[data-nav]');
    if (navTarget) {
      navigate(navTarget.dataset.nav);
      return;
    }
    const goto = event.target.closest('[data-goto]');
    if (goto) navigate(goto.dataset.goto);
  });

  document.addEventListener('keydown', (event) => {
    if (!event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.closest('input, textarea, select')) return;
    const index = Number(event.key) - 1;
    if (index >= 0 && index < NAV.length) {
      event.preventDefault();
      navigate(NAV[index].id);
    }
  });

  document.getElementById('win-min')?.addEventListener('click', () => api.window.minimize());
  document.getElementById('win-max')?.addEventListener('click', () => api.window.toggleMaximize());
  document.getElementById('win-close')?.addEventListener('click', () => api.window.close());

  /* ------------------------------------------------------------------ */
  /* Arranque                                                           */
  /* ------------------------------------------------------------------ */

  async function boot() {
    renderNav(false);
    document.fonts?.ready.then(() => positionTabGlider(false));

    api.window.onMaximized?.((maximized) =>
      document.body.classList.toggle('is-maximized', Boolean(maximized))
    );

    if (OTZ.isMock) {
      document.body.classList.add('is-preview');
      el.previewPill.hidden = false;
    }

    try {
      state.info = await api.app.info();
    } catch {
      state.info = { isAdmin: false, version: '1.0.0' };
    }

    el.statusMeta.textContent = `NYX ${state.info.version || '1.0.0'}`;
    setStatus(state.info.isAdmin ? 'Administrador ativo' : 'Sistema pronto');

    if (api.updater && api.updater.status) {
      updaterStatus = await api.updater.status().catch(() => null);
    }
    paintNyxStatus();
    window.addEventListener('online', paintNyxStatus);
    window.addEventListener('offline', paintNyxStatus);

    let updateAnnounced = false;
    if (api.updater && api.updater.onEvent) {
      api.updater.onEvent((status) => {
        updaterStatus = status;
        paintNyxStatus();
        if (!status || status.status !== 'ready' || updateAnnounced) return;
        updateAnnounced = true;
        toast({
          type: 'info',
          title: 'Atualizacao pronta',
          text: `A versao ${status.updateVersion || 'nova'} instala quando fechares a app.`,
        });
      });
    }

    async function startSession(user) {
      state.account = user || null;
      await refreshLicense();
      await navigate('dashboard');
      if (!licenseTimer) {
        licenseTimer = window.setInterval(() => {
          refreshLicense();
        }, 60000);
      }
    }

    /* Sessao guardada: entra direto, sem passar pelo ecra de login. */
    let saved = null;
    if (api.auth && api.auth.status) {
      try {
        const current = await api.auth.status();
        saved = current && current.ok ? current.user : null;
      } catch {
        saved = null;
      }
    }

    if (saved) {
      const screen = document.getElementById('login-screen');
      if (screen) {
        screen.classList.add('is-leaving');
        screen.hidden = true;
      }
      document.body.classList.add('is-authenticated');
      await startSession(saved);
      return;
    }

    if (OTZ.login && typeof OTZ.login.mount === 'function') {
      OTZ.login.mount({ onSuccess: startSession });
    } else {
      throw new Error('ecra de login indisponivel');
    }
  }

  boot().catch((error) => {
    console.error('[nyx] falha no arranque:', error.message);
  });
})();
