'use strict';

(function () {
  const OTZ = (window.OTZ = window.OTZ || {});

  function mount(options = {}) {
    const api = OTZ.api;
    const onSuccess = typeof options.onSuccess === 'function' ? options.onSuccess : async () => {};
    const screen = document.getElementById('login-screen');
    const form = document.getElementById('login-form');
    const identifier = document.getElementById('login-identifier');
    const password = document.getElementById('login-password');
    const error = document.getElementById('login-error');
    const submit = document.getElementById('login-submit');
    const submitLabel = submit?.querySelector('.login-submit-label');
    const free = document.getElementById('login-free');
    const reveal = document.getElementById('login-reveal');
    const remember = document.getElementById('login-remember');

    if (!screen || !form || !identifier || !password || !submit || !free) return;

    let busy = false;

    function showError(message) {
      if (!error) return;
      error.textContent = message;
      error.classList.add('is-visible');
      form.classList.remove('is-shaking');
      void form.offsetWidth;
      form.classList.add('is-shaking');
      password.focus();
      password.select();
    }

    function clearError() {
      error?.classList.remove('is-visible');
      form.classList.remove('is-shaking');
    }

    function setBusy(value, label) {
      busy = value;
      submit.disabled = value;
      free.disabled = value;
      identifier.disabled = value;
      password.disabled = value;
      submit.classList.toggle('is-busy', value);
      if (submitLabel && label) submitLabel.dataset.busyLabel = label;
      if (!value) submitLabel?.removeAttribute('data-busy-label');
    }

    function setFreeBusy(value) {
      busy = value;
      submit.disabled = value;
      free.disabled = value;
      identifier.disabled = value;
      password.disabled = value;
      free.classList.toggle('is-busy', value);
    }

    async function enterApp(user) {
      if (!user) {
        showError('Nao foi possivel abrir a sessao.');
        setBusy(false);
        setFreeBusy(false);
        return;
      }

      OTZ.session = user;
      submitLabel && (submitLabel.dataset.busyLabel = 'A preparar…');
      if (submit.classList.contains('is-busy')) {
        /* mantem o spinner enquanto a app prepara o primeiro ecra */
      } else {
        setFreeBusy(true);
      }

      try {
        await onSuccess(user);
      } catch (bootError) {
        console.error('[nyx] falha ao preparar a app:', bootError);
        showError('A conta foi validada, mas a app nao abriu. Tenta novamente.');
        setBusy(false);
        setFreeBusy(false);
        return;
      }

      document.body.classList.add('is-authenticated');
      screen.classList.add('is-leaving');
      window.setTimeout(() => {
        screen.hidden = true;
      }, 680);
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;

      const login = identifier.value.trim();
      const secret = password.value;
      if (!login) {
        showError('Introduz o teu email ou utilizador.');
        identifier.focus();
        return;
      }
      if (!secret) {
        showError('Introduz a tua palavra-passe.');
        password.focus();
        return;
      }

      clearError();
      setBusy(true, 'A validar…');

      try {
        if (!api.auth || !api.auth.login) {
          throw new Error('Modulo de autenticacao indisponivel.');
        }
        const result = await api.auth.login(login, secret, Boolean(remember && remember.checked));
        if (!result || !result.ok) {
          setBusy(false);
          showError((result && result.message) || 'Conta ou palavra-passe incorreta.');
          return;
        }
        await enterApp(result.user);
      } catch (loginError) {
        setBusy(false);
        showError(String(loginError && loginError.message ? loginError.message : loginError));
      }
    });

    free.addEventListener('click', async () => {
      if (busy) return;
      clearError();
      setFreeBusy(true);
      try {
        if (!api.auth || !api.auth.guest) {
          throw new Error('Modo Free indisponivel.');
        }
        const result = await api.auth.guest();
        if (!result || !result.ok) {
          setFreeBusy(false);
          showError((result && result.message) || 'Nao foi possivel entrar no modo Free.');
          return;
        }
        await enterApp(result.user);
      } catch (loginError) {
        setFreeBusy(false);
        showError(String(loginError && loginError.message ? loginError.message : loginError));
      }
    });

    reveal?.addEventListener('click', () => {
      const visible = password.type === 'text';
      password.type = visible ? 'password' : 'text';
      reveal.classList.toggle('is-active', !visible);
      reveal.setAttribute('aria-pressed', String(!visible));
      reveal.setAttribute('aria-label', visible ? 'Mostrar palavra-passe' : 'Ocultar palavra-passe');
      password.focus();
    });

    identifier.addEventListener('input', clearError);
    password.addEventListener('input', clearError);

    document.getElementById('login-min')?.addEventListener('click', () => api.window.minimize());
    document.getElementById('login-max')?.addEventListener('click', () => api.window.toggleMaximize());
    document.getElementById('login-close')?.addEventListener('click', () => api.window.close());

    window.setTimeout(() => identifier.focus(), 420);
  }

  OTZ.login = { mount };
})();
