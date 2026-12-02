(() => {
  'use strict';

  const API = {
    verify: '/api/auth/verify',
    logout: '/api/auth/logout',
    stats: '/api/admin/stats',
    students: '/api/admin/students',
    create: '/api/admin/students?action=create',
    update: '/api/admin/students?action=update',
    remove: '/api/admin/students?action=delete',
    publish: '/api/admin/students?action=publish',
    importFile: (type) => `/api/admin/imports/${type}`,
    exportData: '/api/admin/export',
  };

  const PAGE_SIZE = 10;
  const VIEW_TITLES = {
    overview: 'نظرة عامة',
    students: 'نتائج الطلاب',
    add: 'إضافة نتيجة',
    import: 'استيراد النتائج',
    export: 'تصدير البيانات',
  };

  const state = {
    students: [],
    page: 1,
    total: 0,
    search: '',
    filter: '',
    importType: 'csv',
    previewRecords: null,
    previewSummary: null,
    csrfToken: '',
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const escapeHtml = (value) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const readCsrfFromCookie = () => {
    const match = document.cookie.match(/(?:^|;\s*)netigty_csrf=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  };

  const toast = (message, tone = 'info') => {
    const stack = $('#toast-stack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = `toast toast-${tone}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(-8px)';
      el.style.transition = 'all .25s';
      setTimeout(() => el.remove(), 260);
    }, 3600);
  };

  const api = async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    const headers = {
      Accept: 'application/json',
      ...(options.headers || {}),
    };

    if (method !== 'GET' && method !== 'HEAD') {
      const token = state.csrfToken || readCsrfFromCookie();
      if (token) headers['X-CSRF-Token'] = token;
    }

    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      method,
      headers,
    });

    if (response.status === 401) {
      window.location.href = '/login-john.html';
      throw new Error('unauthorized');
    }

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.success !== true) {
      throw new Error(payload?.message || 'حدث خطأ غير متوقع.');
    }
    return payload.data ?? payload;
  };

  const confirmDialog = (message) => new Promise((resolve) => {
    const modal = $('#confirm-modal');
    const text = $('#confirm-text');
    const yes = $('#confirm-yes');
    const no = $('#confirm-no');
    if (!modal || !text || !yes || !no) { resolve(false); return; }
    text.textContent = message;
    modal.showModal();
    const cleanup = () => {
      yes.removeEventListener('click', onYes);
      no.removeEventListener('click', onNo);
      modal.close();
    };
    const onYes = () => { cleanup(); resolve(true); };
    const onNo = () => { cleanup(); resolve(false); };
    yes.addEventListener('click', onYes);
    no.addEventListener('click', onNo);
  });

  const setView = (view) => {
    if (!VIEW_TITLES[view]) return;
    $$('.view').forEach((el) => { el.hidden = el.dataset.view !== view; });
    $$('.nav-item[data-view]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.view === view);
    });
    const title = $('#view-title');
    if (title) title.textContent = VIEW_TITLES[view];
    if (view === 'overview') loadStats();
    if (view === 'students') loadStudents();
    closeMobileSidebar();
  };

  const openMobileSidebar = () => {
    $('#sidebar')?.classList.add('is-open');
    const backdrop = $('#sidebar-backdrop');
    if (backdrop) backdrop.hidden = false;
  };
  const closeMobileSidebar = () => {
    $('#sidebar')?.classList.remove('is-open');
    const backdrop = $('#sidebar-backdrop');
    if (backdrop) backdrop.hidden = true;
  };

  const formatDate = (value) => {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const loadStats = async () => {
    try {
      const data = await api(API.stats);
      $('#stat-total').textContent = Number(data.totalStudents ?? 0).toLocaleString('ar-EG');
      $('#stat-published').textContent = Number(data.published ?? 0).toLocaleString('ar-EG');
      $('#stat-unpublished').textContent = Number(data.unpublished ?? 0).toLocaleString('ar-EG');
      $('#stat-imports').textContent = Number(data.imports ?? 0).toLocaleString('ar-EG');

      const recent = Array.isArray(data.recent) ? data.recent : [];
      const tbody = $('#recent-body');
      if (!tbody) return;
      if (recent.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="table-empty">لا توجد نتائج بعد.</td></tr>';
        return;
      }
      tbody.innerHTML = recent.map((row) => `
        <tr>
          <td>${escapeHtml(row.student_name)}</td>
          <td>${escapeHtml(row.seat_number)}</td>
          <td>${escapeHtml(row.total_score)}</td>
          <td>${escapeHtml(row.percentage)}٪</td>
          <td>${row.is_published ? '<span class="badge badge-success">منشورة</span>' : '<span class="badge badge-warn">غير منشورة</span>'}</td>
        </tr>
      `).join('');
    } catch (error) {
      toast(error.message, 'error');
    }
  };

  const loadStudents = async () => {
    const tbody = $('#students-body');
    if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="table-empty">جارِ التحميل…</td></tr>';
    try {
      const params = new URLSearchParams({
        page: String(state.page),
        pageSize: String(PAGE_SIZE),
      });
      if (state.search) params.set('search', state.search);
      if (state.filter) params.set('filter', state.filter);

      const data = await api(`${API.students}?${params.toString()}`);
      state.students = Array.isArray(data.rows) ? data.rows : [];
      state.total = Number(data.total ?? 0);

      if (!tbody) return;
      if (state.students.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="table-empty">لا توجد نتائج مطابقة.</td></tr>';
      } else {
        tbody.innerHTML = state.students.map((row) => `
          <tr>
            <td>${escapeHtml(row.student_name)}</td>
            <td>${escapeHtml(row.seat_number)}</td>
            <td>${escapeHtml(row.academic_year)}</td>
            <td>${escapeHtml(row.total_score)}</td>
            <td>${escapeHtml(row.percentage)}٪</td>
            <td>${row.is_published ? '<span class="badge badge-success">منشورة</span>' : '<span class="badge badge-warn">غير منشورة</span>'}</td>
            <td>${escapeHtml(formatDate(row.created_at))}</td>
            <td>
              <div class="row-actions">
                <button class="icon-btn" data-action="edit" data-id="${row.id}" title="تعديل">✎</button>
                <button class="icon-btn icon-btn-danger" data-action="delete" data-id="${row.id}" title="حذف">🗑</button>
              </div>
            </td>
          </tr>
        `).join('');
      }
      renderPagination();
    } catch (error) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="table-empty">تعذّر تحميل البيانات.</td></tr>';
      toast(error.message, 'error');
    }
  };

  const renderPagination = () => {
    const container = $('#students-pagination');
    if (!container) return;
    const totalPages = Math.max(1, Math.ceil(state.total / PAGE_SIZE));
    if (totalPages <= 1) { container.innerHTML = ''; return; }
    const buttons = [];
    buttons.push(`<button class="page-btn" data-page="${state.page - 1}" ${state.page <= 1 ? 'disabled' : ''}>السابق</button>`);
    for (let i = 1; i <= totalPages; i += 1) {
      if (i === 1 || i === totalPages || Math.abs(i - state.page) <= 1) {
        buttons.push(`<button class="page-btn ${i === state.page ? 'is-active' : ''}" data-page="${i}">${i}</button>`);
      } else if (Math.abs(i - state.page) === 2) {
        buttons.push('<span class="page-btn" aria-hidden="true">…</span>');
      }
    }
    buttons.push(`<button class="page-btn" data-page="${state.page + 1}" ${state.page >= totalPages ? 'disabled' : ''}>التالي</button>`);
    container.innerHTML = buttons.join('');
  };

  const resetStudentForm = () => {
    const form = $('#student-form');
    form?.reset();
    const idInput = $('#edit-id');
    if (idInput) idInput.value = '';
    $('#subjects-editor').innerHTML = '';
    const title = $('#add-form-title');
    if (title) title.textContent = 'إضافة نتيجة جديدة';
    $$('.form-error').forEach((el) => { el.hidden = true; el.textContent = ''; });
  };

  const addSubjectRow = (data = {}) => {
    const editor = $('#subjects-editor');
    if (!editor) return;
    const row = document.createElement('div');
    row.className = 'subject-row';
    row.innerHTML = `
      <input class="form-input" placeholder="اسم المادة" value="${escapeHtml(data.name || '')}" data-subject="name">
      <input class="form-input" type="number" min="0" step="0.01" placeholder="الدرجة" value="${escapeHtml(data.score ?? '')}" data-subject="score">
      <input class="form-input" type="number" min="1" step="0.01" placeholder="من" value="${escapeHtml(data.maximum_score ?? '')}" data-subject="max">
      <button type="button" class="subject-remove" aria-label="حذف المادة">×</button>
    `;
    row.querySelector('.subject-remove').addEventListener('click', () => row.remove());
    editor.appendChild(row);
  };

  const collectSubjects = () => $$('#subjects-editor .subject-row').map((row) => {
    const name = row.querySelector('[data-subject="name"]').value.trim();
    const score = row.querySelector('[data-subject="score"]').value.trim();
    const max = row.querySelector('[data-subject="max"]').value.trim();
    if (!name && !score && !max) return null;
    return {
      name,
      score: score === '' ? null : Number(score),
      maximum_score: max === '' ? null : Number(max),
    };
  }).filter(Boolean);

  const showFieldError = (id, message) => {
    const el = document.querySelector(`[data-error-for="${id}"]`);
    if (!el) return;
    if (!message) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = message;
  };

  const validateStudentForm = () => {
    const rules = [
      ['f-name', $('#f-name')?.value.trim(), 'اسم الطالب مطلوب.'],
      ['f-seat', $('#f-seat')?.value.trim(), 'رقم الجلوس مطلوب.'],
      ['f-year', $('#f-year')?.value.trim(), 'العام الدراسي مطلوب.'],
      ['f-gov', $('#f-gov')?.value.trim(), 'المحافظة مطلوبة.'],
      ['f-school', $('#f-school')?.value.trim(), 'المدرسة مطلوبة.'],
      ['f-dept', $('#f-dept')?.value, 'القسم مطلوب.'],
      ['f-total', $('#f-total')?.value, 'الدرجة الكلية مطلوبة.'],
      ['f-max', $('#f-max')?.value, 'الدرجة العظمى مطلوبة.'],
      ['f-status', $('#f-status')?.value, 'حالة النتيجة مطلوبة.'],
    ];
    let valid = true;
    rules.forEach(([id, value, message]) => {
      showFieldError(id, value ? '' : message);
      if (!value) valid = false;
    });
    return valid;
  };

  const submitStudentForm = async (event) => {
    event.preventDefault();
    if (!validateStudentForm()) return;
    const subjects = collectSubjects();
    const id = $('#edit-id')?.value || '';
    const total = Number($('#f-total').value);
    const max = Number($('#f-max').value);

    const payload = {
      student_name: $('#f-name').value.trim(),
      seat_number: $('#f-seat').value.trim(),
      academic_year: $('#f-year').value.trim(),
      governorate: $('#f-gov').value.trim(),
      school_name: $('#f-school').value.trim(),
      educational_department: $('#f-dept').value,
      total_score: total,
      maximum_score: max,
      percentage: max > 0 ? Number(((total / max) * 100).toFixed(2)) : 0,
      result_status: $('#f-status').value,
      is_published: $('#f-published').value === 'true',
      subjects,
    };

    try {
      const url = id ? API.update : API.create;
      const body = id ? { ...payload, id } : payload;
      await api(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      toast(id ? 'تم تحديث النتيجة.' : 'تمت إضافة النتيجة.', 'success');
      resetStudentForm();
      setView('students');
    } catch (error) {
      toast(error.message, 'error');
    }
  };

  const editStudent = async (id) => {
    try {
      const data = await api(`${API.students}?id=${encodeURIComponent(id)}`);
      const row = data.row || data;
      if (!row) return;
      $('#edit-id').value = row.id;
      $('#f-name').value = row.student_name || '';
      $('#f-seat').value = row.seat_number || '';
      $('#f-year').value = row.academic_year || '';
      $('#f-gov').value = row.governorate || '';
      $('#f-school').value = row.school_name || '';
      $('#f-dept').value = row.educational_department || '';
      $('#f-total').value = row.total_score ?? '';
      $('#f-max').value = row.maximum_score ?? '';
      $('#f-status').value = row.result_status || 'ناجح';
      $('#f-published').value = row.is_published ? 'true' : 'false';
      $('#subjects-editor').innerHTML = '';
      (data.subjects || []).forEach((s) => addSubjectRow({
        name: s.subject_name,
        score: s.score,
        maximum_score: s.maximum_score,
      }));
      $('#add-form-title').textContent = 'تعديل النتيجة';
      setView('add');
    } catch (error) {
      toast(error.message, 'error');
    }
  };

  const deleteStudent = async (id) => {
    const ok = await confirmDialog('هيتم حذف النتيجة نهائياً. متأكد؟');
    if (!ok) return;
    try {
      await api(API.remove, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      toast('تم حذف النتيجة.', 'success');
      loadStudents();
    } catch (error) {
      toast(error.message, 'error');
    }
  };

  const handleImport = async (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast('حجم الملف أكبر من 5 ميجابايت.', 'error');
      return;
    }

    const progress = $('#import-progress');
    const fill = $('#progress-fill');
    const text = $('#progress-text');
    if (progress) progress.hidden = false;
    if (fill) fill.style.width = '0%';
    if (text) text.textContent = 'جارِ الرفع…';

    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const comma = result.indexOf(',');
          resolve(comma >= 0 ? result.slice(comma + 1) : result);
        };
        reader.onerror = () => reject(new Error('تعذّر قراءة الملف.'));
        reader.readAsDataURL(file);
      });

      if (fill) fill.style.width = '40%';
      if (text) text.textContent = 'جارِ التحليل…';

      const result = await api(API.importFile(state.importType), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file: base64, preview: true }),
      });

      if (fill) fill.style.width = '100%';
      if (text) text.textContent = 'تم تحليل الملف.';

      state.previewRecords = result.records || [];
      state.previewSummary = result.summary || {};
      renderPreview();
    } catch (error) {
      toast(error.message, 'error');
      if (progress) progress.hidden = true;
    }
  };

  const renderPreview = () => {
    const preview = $('#import-preview');
    const tbody = $('#preview-body');
    const summary = $('#preview-summary');
    if (!preview || !tbody) return;
    preview.hidden = false;
    const records = state.previewRecords || [];
    const s = state.previewSummary || {};
    if (summary) {
      summary.textContent = `صالح: ${s.valid ?? 0} — غير صالح: ${s.invalid ?? 0} — مكرر: ${s.duplicate ?? 0}`;
    }
    if (records.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="table-empty">لا توجد سجلات في الملف.</td></tr>';
      return;
    }
    tbody.innerHTML = records.slice(0, 50).map((r, i) => {
      const status = r.valid
        ? '<span class="badge badge-success">صالح</span>'
        : `<span class="badge badge-danger" title="${escapeHtml(r.error || '')}">${escapeHtml(r.error || 'غير صالح')}</span>`;
      return `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(r.student_name || '—')}</td>
          <td>${escapeHtml(r.seat_number || '—')}</td>
          <td>${escapeHtml(r.total_score ?? '—')}</td>
          <td>${status}</td>
        </tr>
      `;
    }).join('');
  };

  const confirmImport = async () => {
    const records = state.previewRecords || [];
    if (records.length === 0) return;
    const validRecords = records.filter((r) => r.valid);
    if (validRecords.length === 0) {
      toast('لا توجد سجلات صالحة للاستيراد.', 'error');
      return;
    }
    try {
      const result = await api(API.importFile(state.importType), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: validRecords, confirm: true }),
      });
      toast(`تم استيراد ${result.inserted ?? validRecords.length} سجل بنجاح.`, 'success');
      state.previewRecords = null;
      state.previewSummary = null;
      $('#import-preview').hidden = true;
      $('#import-progress').hidden = true;
    } catch (error) {
      toast(error.message, 'error');
    }
  };

  const exportData = async (scope) => {
    try {
      const response = await fetch(`${API.exportData}?scope=${scope}`, {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.message || 'فشل التصدير.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `netigty-results-${scope}-${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast('تم تصدير البيانات.', 'success');
    } catch (error) {
      toast(error.message, 'error');
    }
  };

  const bindEvents = () => {
    $$('.nav-item[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => setView(btn.dataset.view));
    });
    $('#menu-toggle')?.addEventListener('click', openMobileSidebar);
    $('#sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);

    $('#logout-btn')?.addEventListener('click', async () => {
      try { await api(API.logout, { method: 'POST' }); } catch { /* ignore */ }
      window.location.href = '/login-john.html';
    });

    let searchTimer;
    $('#students-search')?.addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.search = e.target.value.trim();
        state.page = 1;
        loadStudents();
      }, 300);
    });
    $('#students-filter')?.addEventListener('change', (e) => {
      state.filter = e.target.value;
      state.page = 1;
      loadStudents();
    });

    $('#students-pagination')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-page]');
      if (!btn || btn.disabled) return;
      const page = Number(btn.dataset.page);
      if (!Number.isFinite(page) || page < 1) return;
      state.page = page;
      loadStudents();
    });

    $('#students-body')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'edit') editStudent(btn.dataset.id);
      if (btn.dataset.action === 'delete') deleteStudent(btn.dataset.id);
    });

    $('#student-form')?.addEventListener('submit', submitStudentForm);
    $('#student-reset')?.addEventListener('click', resetStudentForm);
    $('#add-subject-btn')?.addEventListener('click', () => addSubjectRow());

    $$('.import-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        $$('.import-tab').forEach((t) => {
          t.classList.remove('is-active');
          t.setAttribute('aria-selected', 'false');
        });
        tab.classList.add('is-active');
        tab.setAttribute('aria-selected', 'true');
        state.importType = tab.dataset.type;
        const hints = {
          csv: 'الأعمدة المطلوبة: student_name, seat_number, academic_year, governorate, school_name, educational_department, total_score, maximum_score, result_status. لإضافة درجات المواد أضف عمود subjects واكتب فيه مصفوفة JSON مثل: [{"name":"اللغة العربية","score":75,"maximum_score":80}].',
          xlsx: 'نفس أعمدة CSV. أضف عمود subjects لدرجات المواد، واكتب قيمة JSON مثل: [{"name":"اللغة العربية","score":75,"maximum_score":80}].',
          xml: 'ارفع ملف XML بالجذر <students> وكل طالب داخل <student>.',
          pdf: 'ارفع PDF نصي (غير ممسوح ضوئياً) بصيغة جداول منظمة.',
        };
        const hint = $('#import-hint');
        if (hint) hint.textContent = hints[state.importType] || '';
        $('#import-preview').hidden = true;
        $('#import-progress').hidden = true;
      });
    });

    const dropzone = $('#dropzone');
    const fileInput = $('#file-input');
    $('#browse-btn')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', (e) => handleImport(e.target.files?.[0]));

    if (dropzone) {
      ['dragenter', 'dragover'].forEach((ev) =>
        dropzone.addEventListener(ev, (e) => {
          e.preventDefault();
          dropzone.classList.add('is-dragover');
        }));
      ['dragleave', 'drop'].forEach((ev) =>
        dropzone.addEventListener(ev, (e) => {
          e.preventDefault();
          dropzone.classList.remove('is-dragover');
        }));
      dropzone.addEventListener('drop', (e) => {
        const file = e.dataTransfer?.files?.[0];
        if (file) handleImport(file);
      });
    }

    $('#confirm-import')?.addEventListener('click', confirmImport);
    $('#cancel-import')?.addEventListener('click', () => {
      state.previewRecords = null;
      state.previewSummary = null;
      $('#import-preview').hidden = true;
      $('#import-progress').hidden = true;
      if (fileInput) fileInput.value = '';
    });

    $$('[data-export]').forEach((btn) => {
      btn.addEventListener('click', () => exportData(btn.dataset.export));
    });
  };

  const init = async () => {
    try {
      const session = await api(API.verify);
      if (!session || session.authenticated !== true) {
        window.location.href = '/login-john.html';
        return;
      }
      state.csrfToken = session.csrfToken || readCsrfFromCookie();
      const userEl = $('#topbar-user');
      if (userEl) userEl.textContent = session.username || 'مشرف';
      $('#auth-check').hidden = true;
      $('#app-shell').hidden = false;
      bindEvents();
      setView('overview');
    } catch {
      window.location.href = '/login-john.html';
    }
  };

  document.addEventListener('DOMContentLoaded', init);
})();