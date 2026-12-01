(() => {
  'use strict';

  const RESULT_ENDPOINT = '/api/public/result';

  const loadingState = document.getElementById('loading-state');
  const errorState = document.getElementById('error-state');
  const emptyState = document.getElementById('empty-state');
  const errorMessageEl = document.getElementById('error-message');
  const sheet = document.getElementById('result-sheet');
  const printBtn = document.getElementById('print-btn');

  const showState = (state) => {
    [loadingState, errorState, emptyState, sheet].forEach((el) => {
      if (el) el.hidden = true;
    });
    if (state) state.hidden = false;
  };

  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value ?? '—';
  };

  const formatNumber = (value) => {
    if (value === null || value === undefined || value === '') return '—';
    const num = Number(value);
    if (Number.isNaN(num)) return String(value);
    return num.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
  };

  const formatPercent = (value) => {
    if (value === null || value === undefined || value === '') return '—';
    const num = Number(value);
    if (Number.isNaN(num)) return String(value);
    return `${num.toLocaleString('ar-EG', { maximumFractionDigits: 2 })}٪`;
  };

  const getStatusClass = (status) => {
    const value = String(status || '').trim();
    if (value.includes('ناجح')) return 'is-success';
    if (value.includes('راسب')) return 'is-fail';
    return '';
  };

  const renderSubjects = (subjects) => {
    const tbody = document.getElementById('subjects-body');
    const noSubjects = document.getElementById('no-subjects');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (!Array.isArray(subjects) || subjects.length === 0) {
      if (noSubjects) noSubjects.hidden = false;
      return;
    }
    if (noSubjects) noSubjects.hidden = true;

    subjects.forEach((subject, index) => {
      const tr = document.createElement('tr');

      const tdIndex = document.createElement('td');
      tdIndex.textContent = String(index + 1);
      tr.appendChild(tdIndex);

      const tdName = document.createElement('td');
      tdName.textContent = subject.name ?? subject.subject_name ?? '—';
      tr.appendChild(tdName);

      const score = subject.score ?? subject.subject_score;
      const max = subject.maximum_score ?? subject.max_score;
      const pct = max ? (Number(score) / Number(max)) * 100 : null;

      const tdScore = document.createElement('td');
      tdScore.className = 'score';
      if (pct !== null && !Number.isNaN(pct) && pct < 50) tdScore.classList.add('score-low');
      tdScore.textContent = formatNumber(score);
      tr.appendChild(tdScore);

      const tdMax = document.createElement('td');
      tdMax.textContent = formatNumber(max);
      tr.appendChild(tdMax);

      const tdPct = document.createElement('td');
      tdPct.className = 'pct';
      tdPct.textContent = pct !== null && !Number.isNaN(pct) ? formatPercent(pct) : '—';
      tr.appendChild(tdPct);

      tbody.appendChild(tr);
    });
  };

  const renderResult = (data) => {
    setText('r-student-name', data.student_name ?? data.studentName ?? '—');
    setText('r-seat-number', data.seat_number ?? data.seatNumber ?? '—');
    setText('r-academic-year', data.academic_year ?? data.academicYear ?? '—');
    setText('r-department', data.educational_department ?? data.department ?? '—');
    setText('r-school', data.school_name ?? data.schoolName ?? '—');
    setText('r-governorate', data.governorate ?? '—');
    setText('r-total-score', formatNumber(data.total_score ?? data.totalScore));
    setText('r-max-score', formatNumber(data.maximum_score ?? data.maximumScore));
    setText('r-percentage', formatPercent(data.percentage));

    const statusEl = document.getElementById('r-status');
    if (statusEl) {
      const status = data.result_status ?? data.resultStatus ?? '—';
      statusEl.textContent = status;
      statusEl.className = `summary-value summary-status ${getStatusClass(status)}`;
    }

    renderSubjects(data.subjects);
  };

  const loadResult = async () => {
    const params = new URLSearchParams(window.location.search);
    const seat = (params.get('seat') || '').trim();
    const id = (params.get('id') || '').trim();

    if (!seat && !id) {
      showState(emptyState);
      return;
    }

    showState(loadingState);

    const query = new URLSearchParams();
    if (seat) query.set('seatNumber', seat);
    if (id) query.set('id', id);

    try {
      const response = await fetch(`${RESULT_ENDPOINT}?${query.toString()}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 404) {
          showState(emptyState);
          return;
        }
        const message = payload?.message || 'حصل خطأ أثناء تحميل النتيجة.';
        if (errorMessageEl) errorMessageEl.textContent = message;
        showState(errorState);
        return;
      }

      if (!payload || payload.success !== true || !payload.data) {
        showState(emptyState);
        return;
      }

      renderResult(payload.data);
      showState(sheet);
    } catch (error) {
      if (errorMessageEl) errorMessageEl.textContent = 'تعذّر الاتصال بالخادم. تأكد من اتصالك بالإنترنت.';
      showState(errorState);
    }
  };

  if (printBtn) {
    printBtn.addEventListener('click', () => window.print());
  }

  loadResult();
})();