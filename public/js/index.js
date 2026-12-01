(() => {
  'use strict';

  const SEARCH_ENDPOINT = '/api/public/search';
  const RESULT_PAGE = '/result.html';
  const SEAT_MIN = 6;
  const SEAT_MAX = 12;

  const form = document.getElementById('search-form');
  const seatInput = document.getElementById('seat-number');
  const seatError = document.getElementById('seat-error');
  const submitBtn = document.getElementById('search-submit');
  const submitLabel = submitBtn?.querySelector('.btn-label');
  const spinner = submitBtn?.querySelector('.btn-spinner');
  const statusEl = document.getElementById('search-status');

  const normalizeDigits = (value) => {
    const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
    const easternArabic = '۰۱۲۳۴۵۶۷۸۹';
    return String(value)
      .replace(/[٠-٩]/g, (d) => arabicIndic.indexOf(d))
      .replace(/[۰-۹]/g, (d) => easternArabic.indexOf(d))
      .replace(/[^\d]/g, '');
  };

  const setStatus = (message, tone) => {
    if (!statusEl) return;
    if (!message) {
      statusEl.hidden = true;
      statusEl.textContent = '';
      statusEl.removeAttribute('data-tone');
      return;
    }
    statusEl.hidden = false;
    statusEl.textContent = message;
    statusEl.setAttribute('data-tone', tone || 'info');
  };

  const setSeatError = (message) => {
    if (!seatError) return;
    if (!message) {
      seatError.hidden = true;
      seatError.textContent = '';
      seatInput.removeAttribute('aria-invalid');
      return;
    }
    seatError.hidden = false;
    seatError.textContent = message;
    seatInput.setAttribute('aria-invalid', 'true');
  };

  const setLoading = (loading) => {
    if (!submitBtn) return;
    submitBtn.disabled = loading;
    if (submitLabel) submitLabel.textContent = loading ? 'بنبحث…' : 'استعلم الآن';
    if (spinner) spinner.hidden = !loading;
    submitBtn.setAttribute('aria-busy', loading ? 'true' : 'false');
  };

  const validateSeat = (value) => {
    if (!value) return 'من فضلك اكتب رقم الجلوس.';
    if (value.length < SEAT_MIN) return 'رقم الجلوس قصير جداً، تأكد منه.';
    if (value.length > SEAT_MAX) return 'رقم الجلوس طويل جداً، تأكد منه.';
    return '';
  };

  if (seatInput) {
    seatInput.addEventListener('input', () => {
      const digits = normalizeDigits(seatInput.value);
      if (seatInput.value !== digits) seatInput.value = digits;
      if (seatError && !seatError.hidden) setSeatError('');
    });
  }

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      setStatus('');

      const seatNumber = normalizeDigits(seatInput?.value || '');
      if (seatInput) seatInput.value = seatNumber;

      const validationError = validateSeat(seatNumber);
      if (validationError) {
        setSeatError(validationError);
        seatInput?.focus();
        return;
      }
      setSeatError('');
      setLoading(true);

      try {
        const response = await fetch(`${SEARCH_ENDPOINT}?seatNumber=${encodeURIComponent(seatNumber)}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          credentials: 'same-origin',
        });

        const payload = await response.json().catch(() => null);

        if (!response.ok || !payload || payload.success !== true) {
          const message = payload?.message || 'حصل خطأ أثناء البحث. حاول تاني.';
          setStatus(message, 'error');
          return;
        }

        const data = payload.data || {};
        if (!data.found) {
          setStatus('مفيش نتيجة منشورة للرقم ده حالياً. تأكد من رقم الجلوس أو جرّب لاحقاً.', 'info');
          return;
        }

        const id = data.resultId || data.seatNumber || seatNumber;
        window.location.href = `${RESULT_PAGE}?seat=${encodeURIComponent(seatNumber)}&id=${encodeURIComponent(id)}`;
      } catch (error) {
        setStatus('تعذّر الاتصال بالخادم. تأكد من اتصالك بالإنترنت وحاول تاني.', 'error');
      } finally {
        setLoading(false);
      }
    });
  }

  const navToggle = document.querySelector('.nav-toggle');
  const mobileNav = document.getElementById('mobile-nav');
  if (navToggle && mobileNav) {
    navToggle.addEventListener('click', () => {
      const expanded = navToggle.getAttribute('aria-expanded') === 'true';
      navToggle.setAttribute('aria-expanded', String(!expanded));
      mobileNav.hidden = expanded;
    });
    mobileNav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        navToggle.setAttribute('aria-expanded', 'false');
        mobileNav.hidden = true;
      });
    });
  }

  const yearEl = document.getElementById('footer-year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();
})();