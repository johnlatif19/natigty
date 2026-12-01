(() => {
  'use strict';

  const LOGIN_ENDPOINT = '/api/auth/login';
  const DASHBOARD_PAGE = '/dashboard-john.html';

  const form = document.getElementById('login-form');
  const usernameInput = document.getElementById('username');
  const passwordInput = document.getElementById('password');
  const submitBtn = document.getElementById('login-submit');
  const submitLabel = submitBtn?.querySelector('.btn-label');
  const spinner = submitBtn?.querySelector('.btn-spinner');
  const errorEl = document.getElementById('login-error');
  const toggleBtn = document.getElementById('password-toggle');

  const setError = (message) => {
    if (!errorEl) return;
    if (!message) {
      errorEl.hidden = true;
      errorEl.textContent = '';
      return;
    }
    errorEl.hidden = false;
    errorEl.textContent = message;
  };

  const setFieldError = (name, message) => {
    const el = document.querySelector(`[data-error-for="${name}"]`);
    const input = document.getElementById(name);
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = '';
      input?.removeAttribute('aria-invalid');
      return;
    }
    el.hidden = false;
    el.textContent = message;
    input?.setAttribute('aria-invalid', 'true');
  };

  const setLoading = (loading) => {
    if (!submitBtn) return;
    submitBtn.disabled = loading;
    if (submitLabel) submitLabel.textContent = loading ? 'بندخل…' : 'دخول';
    if (spinner) spinner.hidden = !loading;
    submitBtn.setAttribute('aria-busy', loading ? 'true' : 'false');
  };

  const validate = () => {
    let valid = true;
    setFieldError('username', '');
    setFieldError('password', '');

    if (!usernameInput?.value.trim()) {
      setFieldError('username', 'اكتب اسم المستخدم.');
      valid = false;
    }
    if (!passwordInput?.value) {
      setFieldError('password', 'اكتب كلمة المرور.');
      valid = false;
    }
    return valid;
  };

  if (toggleBtn && passwordInput) {
    toggleBtn.addEventListener('click', () => {
      const isPassword = passwordInput.type === 'password';
      passwordInput.type = isPassword ? 'text' : 'password';
      toggleBtn.textContent = isPassword ? 'إخفاء' : 'إظهار';
      toggleBtn.setAttribute('aria-pressed', String(isPassword));
      toggleBtn.setAttribute('aria-label', isPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
    });
  }

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      setError('');
      if (!validate()) return;

      setLoading(true);
      try {
        const response = await fetch(LOGIN_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            username: usernameInput.value.trim(),
            password: passwordInput.value,
          }),
        });

        const payload = await response.json().catch(() => null);

        if (!response.ok || !payload || payload.success !== true) {
          const message = payload?.message || 'بيانات الدخول غير صحيحة.';
          setError(message);
          return;
        }

        window.location.href = DASHBOARD_PAGE;
      } catch (error) {
        setError('تعذّر الاتصال بالخادم. حاول تاني.');
      } finally {
        setLoading(false);
      }
    });
  }
})();