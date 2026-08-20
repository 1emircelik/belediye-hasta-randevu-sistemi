/**
 * admin.js — Admin Yönetim Paneli İstemcisi
 *
 * Modüller:
 *   AdminLogin   → Giriş ekranı, token yönetimi, rol koruması
 *   AdminApp     → Genel uygulama yöneticisi (section geçişleri, clock, logout)
 *   Dashboard    → Stats + Chart.js grafikleri
 *   DoctorMgr   → Doktor listesi ve CRUD
 *   ClinicMgr   → Klinik listesi ve CRUD
 *   ApptMgr     → Randevu denetimi
 *   UserMgr     → Kullanıcı & rol yönetimi
 *   ConfirmModal → Genel onay modalı
 *   Toast        → Bildirim sistemi
 */

'use strict';

const API = '';   // Aynı origin
let _token = null;

/* ══════════════════════════════════════════════════════════════
   YARDIMCILAR
   ══════════════════════════════════════════════════════════════ */

function apiFetch(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (_token) headers['Authorization'] = `Bearer ${_token}`;
  return fetch(API + path, { ...opts, headers });
}

function fmtDate(str) {
  if (!str) return '—';
  const d = new Date(str + (str.includes('T') ? '' : 'T00:00:00'));
  return d.toLocaleDateString('tr-TR', { day:'2-digit', month:'2-digit', year:'numeric' });
}

function fmtDateTime(str) {
  if (!str) return '—';
  const d = new Date(str);
  return d.toLocaleString('tr-TR', { day:'2-digit', month:'2-digit', year:'numeric',
    hour:'2-digit', minute:'2-digit' });
}

function initials(fn, ln) {
  return `${(fn||'?')[0]}${(ln||'?')[0]}`.toUpperCase();
}

function maskTC(tc) {
  if (!tc || tc.length < 4) return tc || '—';
  return tc.slice(0, 3) + ' *** *** ' + tc.slice(-2);
}

function statusBadge(status) {
  const map = {
    pending:   { label: 'Beklemede',  cls: 'badge-pending'   },
    confirmed: { label: 'Onaylandı',  cls: 'badge-confirmed' },
    completed: { label: 'Tamamlandı', cls: 'badge-completed' },
    cancelled: { label: 'İptal',      cls: 'badge-cancelled' },
    no_show:   { label: 'Gelmedi',    cls: 'badge-no_show'   },
  };
  const m = map[status] || { label: status, cls: '' };
  return `<span class="badge ${m.cls}">${m.label}</span>`;
}

function roleBadge(role) {
  const map = {
    patient: { label: 'Hasta',  cls: 'badge-patient' },
    doctor:  { label: 'Doktor', cls: 'badge-doctor'  },
    admin:   { label: 'Admin',  cls: 'badge-admin'   },
  };
  const m = map[role] || { label: role, cls: '' };
  return `<span class="badge ${m.cls}">${m.label}</span>`;
}

function activeBadge(isActive) {
  return isActive
    ? `<span class="badge badge-active">● Aktif</span>`
    : `<span class="badge badge-inactive">● Pasif</span>`;
}

/* ══════════════════════════════════════════════════════════════
   TOAST
   ══════════════════════════════════════════════════════════════ */

const Toast = {
  show(msg, type = 'info', ms = 3500) {
    const container = document.getElementById('admin-toast-container');
    if (!container) return;
    const t = document.createElement('div');
    t.className = `admin-toast toast-${type}`;
    const icons = { 
      success: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>', 
      error: '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>', 
      info: '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>', 
      warning: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>' 
    };
    t.innerHTML = `<span>${icons[type] || '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>'}</span><span>${msg}</span>`;
    container.appendChild(t);
    setTimeout(() => {
      t.style.animation = 'toastIn 0.3s var(--ease) reverse both';
      setTimeout(() => t.remove(), 300);
    }, ms);
  },
  success: (m) => Toast.show(m, 'success'),
  error:   (m) => Toast.show(m, 'error', 5000),
  info:    (m) => Toast.show(m, 'info'),
  warning: (m) => Toast.show(m, 'warning'),
};

/* ══════════════════════════════════════════════════════════════
   CONFIRM MODAL
   ══════════════════════════════════════════════════════════════ */

const ConfirmModal = {
  _cb: null,
  open(title, message, onConfirm, btnLabel = 'Onayla', btnClass = 'btn-danger') {
    document.getElementById('confirm-title').textContent   = title;
    document.getElementById('confirm-message').textContent = message;
    const btn = document.getElementById('confirm-ok-btn');
    btn.textContent = btnLabel;
    btn.className   = `btn ${btnClass}`;
    this._cb = onConfirm;
    document.getElementById('modal-confirm').style.display = 'flex';
  },
  close() {
    document.getElementById('modal-confirm').style.display = 'none';
    this._cb = null;
  },
  confirm() {
    if (this._cb) this._cb();
    this.close();
  },
};

/* ══════════════════════════════════════════════════════════════
   ADMIN LOGIN
   ══════════════════════════════════════════════════════════════ */

const AdminLogin = {
  fillDemo(role) {
    if (role === 'admin') {
      document.getElementById('admin-identity').value = 'admin@belediye-saglik.gov.tr';
      document.getElementById('admin-password').value = 'Admin@2026';
    } else if (role === 'patient') {
      document.getElementById('admin-identity').value = 'ahmet.yilmaz@test.com';
      document.getElementById('admin-password').value = 'Hasta@1234';
    }
    document.getElementById('admin-login-error').classList.remove('visible');
  },

  showLoginScreen() {
    document.getElementById('admin-login-screen').style.display = 'flex';
    document.getElementById('admin-403-screen').style.display   = 'none';
    document.getElementById('admin-app').style.display          = 'none';
  },

  showUnauthorized() {
    document.getElementById('admin-login-screen').style.display = 'none';
    document.getElementById('admin-403-screen').style.display   = 'flex';
    document.getElementById('admin-app').style.display          = 'none';
  },

  showApp() {
    document.getElementById('admin-login-screen').style.display = 'none';
    document.getElementById('admin-403-screen').style.display   = 'none';
    document.getElementById('admin-app').style.display          = 'flex';
  },

  async submit(e) {
    e.preventDefault();
    const identity = document.getElementById('admin-identity').value.trim();
    const password = document.getElementById('admin-password').value;
    const errEl    = document.getElementById('admin-login-error');
    const btn      = document.getElementById('admin-login-btn');
    const label    = document.getElementById('admin-login-label');
    const spinner  = document.getElementById('admin-login-spinner');

    errEl.classList.remove('visible');
    btn.disabled = true;
    label.textContent = 'Giriş yapılıyor…';
    spinner.style.display = 'inline';

    try {
      const res  = await fetch('/api/auth/login', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ identity, password, role: 'admin' }),
      });
      const data = await res.json();

      if (!data.success) {
        errEl.textContent = data.message || 'Giriş başarısız.';
        errEl.classList.add('visible');
        return;
      }

      if (data.data.user.role !== 'admin') {
        errEl.innerHTML = '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> Bu panel yalnızca admin hesaplarına açıktır.';
        errEl.classList.add('visible');
        return;
      }

      // Token kaydet
      _token = data.data.token;
      localStorage.setItem('auth_token', _token);
      localStorage.setItem('auth_user', JSON.stringify(data.data.user));

      AdminApp.init(data.data.user);
    } catch (_) {
      errEl.textContent = 'Sunucuya bağlanılamadı.';
      errEl.classList.add('visible');
    } finally {
      btn.disabled = false;
      label.textContent = 'Giriş Yap';
      spinner.style.display = 'none';
    }
    return false;
  },
};

/* ══════════════════════════════════════════════════════════════
   ADMIN APP — Ana Yönetici
   ══════════════════════════════════════════════════════════════ */

const AdminApp = {
  _user: null,
  _sections: {
    dashboard:    { icon: '📊', label: 'Dashboard',           load: () => Dashboard.load()    },
    doctors:      { icon: '👨‍⚕️', label: 'Doktor Yönetimi',    load: () => DoctorMgr.load()    },
    clinics:      { icon: '🏥', label: 'Klinik Yönetimi',     load: () => ClinicMgr.load()    },
    appointments: { icon: '📅', label: 'Randevu Denetimi',    load: () => ApptMgr.load()      },
    users:        { icon: '👥', label: 'Kullanıcı Yönetimi',  load: () => UserMgr.load()      },
  },
  _current: 'dashboard',

  boot() {
    // Token kontrolü
    const raw = localStorage.getItem('auth_token');
    if (!raw) { AdminLogin.showLoginScreen(); document.body.style.display = ''; return; }

    try {
      const payload = JSON.parse(atob(raw));
      if (payload.role !== 'admin') {
        AdminLogin.showUnauthorized();
        document.body.style.display = '';
        return;
      }
      _token = raw;
      const userRaw = localStorage.getItem('auth_user');
      const user = userRaw ? JSON.parse(userRaw) : payload;
      this.init(user);
    } catch (_) {
      AdminLogin.showLoginScreen();
      document.body.style.display = '';
    }
  },

  init(user) {
    this._user = user;
    document.body.style.display = '';
    AdminLogin.showApp();

    // Sidebar bilgileri
    document.getElementById('sidebar-admin-name').textContent =
      `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Admin';
    document.getElementById('sidebar-admin-email').textContent = user.email || '';

    this.startClock();
    this.switchSection('dashboard');
  },

  switchSection(name) {
    // Sidebar nav
    document.querySelectorAll('.admin-nav-item').forEach(el => {
      el.classList.toggle('active', el.dataset.section === name);
    });

    // Sections
    document.querySelectorAll('.admin-section').forEach(el => {
      el.classList.toggle('active', el.id === `section-${name}`);
    });

    // Topbar title
    const sec = this._sections[name];
    if (sec) {
      document.getElementById('topbar-section-icon').textContent = sec.icon;
      document.getElementById('topbar-section-name').textContent = sec.label;
      this._current = name;
      sec.load();
    }
  },

  refresh() {
    const sec = this._sections[this._current];
    if (sec) sec.load();
  },

  logout() {
    ConfirmModal.open(
      'Çıkış Yap',
      'Admin panelinden çıkmak istediğinize emin misiniz?',
      () => {
        localStorage.removeItem('auth_token');
        localStorage.removeItem('auth_user');
        _token = null;
        window.location.href = '/';
      },
      'Çıkış Yap', 'btn-danger'
    );
  },

  startClock() {
    const el = document.getElementById('admin-clock');
    const tick = () => {
      const now = new Date();
      el.textContent = now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    };
    tick();
    setInterval(tick, 1000);
  },
};

/* ══════════════════════════════════════════════════════════════
   DASHBOARD
   ══════════════════════════════════════════════════════════════ */

const Dashboard = {
  _chartDaily:  null,
  _chartClinic: null,

  async load() {
    const grid = document.getElementById('stats-grid');
    // Skeleton göster
    grid.innerHTML = Array(6).fill(
      `<div class="stat-card skeleton" style="height:130px"></div>`
    ).join('');

    try {
      const res  = await apiFetch('/api/admin/stats');
      const data = await res.json();
      if (!data.success) { Toast.error(data.message); return; }

      const s = data.data;
      this.renderStats(s);
      this.renderCharts(s.daily_chart || [], s.clinic_chart || []);

      // Pending count badge
      const pendingEl = document.getElementById('nav-pending-count');
      if (s.pending_count > 0) {
        pendingEl.textContent = s.pending_count;
        pendingEl.style.display = 'inline';
      } else {
        pendingEl.style.display = 'none';
      }
    } catch (_) {
      Toast.error('İstatistikler yüklenemedi.');
    }
  },

  renderStats(s) {
    const cards = [
      { icon: '<svg class="icon icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>', label: 'Kayıtlı Hasta',      value: s.total_patients,      color: 'cyan',   sub: 'Aktif hasta' },
      { icon: '<svg class="icon icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg>', label: 'Aktif Doktor',       value: s.total_doctors,       color: 'purple', sub: 'Randevu kabul ediyor' },
      { icon: '<svg class="icon icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg>', label: 'Aktif Poliklinik',   value: s.total_clinics,       color: 'blue',   sub: 'Hizmet veriyor' },
      { icon: '<svg class="icon icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>', label: 'Bugün Randevu',       value: s.today_appointments,  color: 'green',  sub: 'Bugünkü toplam' },
      { icon: '<svg class="icon icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" x2="12" y1="20" y2="10"/><line x1="18" x2="18" y1="20" y2="4"/><line x1="6" x2="6" y1="20" y2="16"/></svg>', label: 'Aylık Randevu',       value: s.monthly_appointments,color: 'amber',  sub: 'Bu ay toplam' },
      { icon: '<svg class="icon icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>', label: 'İptal Oranı',         value: `%${s.cancellation_rate}`, color: 'rose', sub: 'Bu ay' },
    ];

    document.getElementById('stats-grid').innerHTML = cards.map((c, i) => `
      <div class="stat-card ${c.color}" style="animation-delay:${i*0.06}s">
        <div class="stat-icon">${c.icon}</div>
        <div class="stat-label">${c.label}</div>
        <div class="stat-value">${c.value}</div>
        <div class="stat-sub">${c.sub}</div>
      </div>
    `).join('');
  },

  renderCharts(daily, clinic) {
    const chartDefaults = {
      responsive: true,
      plugins: {
        legend: { labels: { color: '#7da0c4', font: { family: 'Inter' } } },
        tooltip: { backgroundColor: 'rgba(7,18,32,0.95)', titleColor: '#e2eeff', bodyColor: '#7da0c4' },
      },
      scales: {
        x: { ticks: { color: '#7da0c4' }, grid: { color: 'rgba(0,212,255,0.06)' } },
        y: { ticks: { color: '#7da0c4' }, grid: { color: 'rgba(0,212,255,0.06)' } },
      },
    };

    // Daily line chart
    const ctxD = document.getElementById('chart-daily')?.getContext('2d');
    if (ctxD) {
      if (this._chartDaily) this._chartDaily.destroy();
      this._chartDaily = new Chart(ctxD, {
        type: 'line',
        data: {
          labels: daily.map(r => {
            const d = new Date(r.day + 'T00:00:00');
            return d.toLocaleDateString('tr-TR', { day:'2-digit', month:'short' });
          }),
          datasets: [{
            label: 'Randevu',
            data: daily.map(r => r.cnt),
            borderColor: '#00d4ff',
            backgroundColor: 'rgba(0,212,255,0.10)',
            fill: true,
            tension: 0.4,
            pointBackgroundColor: '#00d4ff',
            pointRadius: 4,
          }],
        },
        options: { ...chartDefaults },
      });
    }

    // Clinic doughnut chart
    const ctxC = document.getElementById('chart-clinic')?.getContext('2d');
    if (ctxC) {
      if (this._chartClinic) this._chartClinic.destroy();
      const palette = ['#00d4ff','#8b5cf6','#10d48e','#f59e0b','#f43f5e','#38bdf8'];
      this._chartClinic = new Chart(ctxC, {
        type: 'doughnut',
        data: {
          labels: clinic.map(r => r.clinic_name),
          datasets: [{
            data: clinic.map(r => r.cnt),
            backgroundColor: palette.map(c => c + '33'),
            borderColor:     palette,
            borderWidth: 2,
          }],
        },
        options: {
          responsive: true,
          plugins: {
            legend: { position: 'right', labels: { color: '#7da0c4', font: { family: 'Inter' }, padding: 16, boxWidth: 14 } },
            tooltip: { backgroundColor: 'rgba(7,18,32,0.95)', titleColor: '#e2eeff', bodyColor: '#7da0c4' },
          },
        },
      });
    }
  },
};

/* ══════════════════════════════════════════════════════════════
   DOCTOR MANAGER
   ══════════════════════════════════════════════════════════════ */

const DoctorMgr = {
  _data: [],
  _clinics: [],

  async load() {
    const tbody = document.getElementById('doctors-tbody');
    tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">⏳</div><div class="empty-title">Yükleniyor…</div></div></td></tr>`;
    try {
      const [dRes, cRes] = await Promise.all([
        apiFetch('/api/admin/doctors'),
        apiFetch('/api/admin/clinics'),
      ]);
      const dData = await dRes.json();
      const cData = await cRes.json();
      this._data    = dData.data || [];
      this._clinics = cData.data || [];

      // Klinik filtre select
      const sel = document.getElementById('doctor-clinic-filter');
      sel.innerHTML = '<option value="">Tüm Klinikler</option>' +
        this._clinics.map(c => `<option value="${c.id}">${c.name}</option>`).join('');

      this.render(this._data);
    } catch (_) {
      Toast.error('Doktor listesi yüklenemedi.');
    }
  },

  render(list) {
    const tbody = document.getElementById('doctors-tbody');
    document.getElementById('doctor-count-label').textContent = `${list.length} doktor`;
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">🔍</div><div class="empty-title">Sonuç bulunamadı</div></div></td></tr>`;
      return;
    }
    tbody.innerHTML = list.map(d => `
      <tr>
        <td>
          <div class="person-cell">
            <div class="avatar avatar-purple">${initials(d.first_name, d.last_name)}</div>
            <div class="person-info">
              <div class="name">${d.title} ${d.first_name} ${d.last_name}</div>
              <div class="sub">${d.email}</div>
            </div>
          </div>
        </td>
        <td>
          <div style="font-weight:600">${d.specialization}</div>
        </td>
        <td>${d.clinic_name}</td>
        <td style="color:var(--c-text-2)">${d.appointment_duration} dk</td>
        <td>
          ${d.user_active ? activeBadge(d.is_accepting) : `<span class="badge badge-inactive">● Pasif Hesap</span>`}
        </td>
        <td>
          <div style="display:flex;gap:var(--s-2)">
            ${d.user_active
              ? `<button class="btn btn-danger btn-sm" onclick="DoctorMgr.toggleActive(${d.id}, false, '${d.first_name} ${d.last_name}')">Pasife Al</button>`
              : `<button class="btn btn-success btn-sm" onclick="DoctorMgr.toggleActive(${d.id}, true, '${d.first_name} ${d.last_name}')">Aktif Et</button>`
            }
            ${d.is_accepting
              ? `<button class="btn btn-outline btn-sm" onclick="DoctorMgr.toggleAccepting(${d.id}, false)">Randevu Kapat</button>`
              : `<button class="btn btn-success btn-sm"  onclick="DoctorMgr.toggleAccepting(${d.id}, true)">Randevu Aç</button>`
            }
          </div>
        </td>
      </tr>
    `).join('');
  },

  filter() {
    const q          = document.getElementById('doctor-search').value.toLowerCase();
    const clinicId   = document.getElementById('doctor-clinic-filter').value;
    const statusVal  = document.getElementById('doctor-status-filter').value;

    const filtered = this._data.filter(d => {
      const name = `${d.first_name} ${d.last_name} ${d.specialization} ${d.clinic_name}`.toLowerCase();
      const matchQ      = !q || name.includes(q);
      const matchClinic = !clinicId || String(d.clinic_id) === clinicId;
      const matchStatus = !statusVal ||
        (statusVal === 'active'   &&  d.user_active) ||
        (statusVal === 'inactive' && !d.user_active);
      return matchQ && matchClinic && matchStatus;
    });
    this.render(filtered);
  },

  async toggleActive(doctorId, isActive, name) {
    const action = isActive ? 'aktif et' : 'pasife al';
    ConfirmModal.open(
      `Hesap Durumu`,
      `${name} adlı doktoru ${action}mek istediğinize emin misiniz?`,
      async () => {
        const res = await apiFetch(`/api/admin/doctors/${doctorId}`, {
          method: 'PUT',
          body: JSON.stringify({ is_active: isActive }),
        });
        const d = await res.json();
        if (d.success) { Toast.success('Durum güncellendi.'); this.load(); }
        else Toast.error(d.message);
      },
      isActive ? 'Aktif Et' : 'Pasife Al',
      isActive ? 'btn-success' : 'btn-danger'
    );
  },

  async toggleAccepting(doctorId, isAccepting) {
    const res = await apiFetch(`/api/admin/doctors/${doctorId}`, {
      method: 'PUT',
      body: JSON.stringify({ is_accepting: isAccepting }),
    });
    const d = await res.json();
    if (d.success) { Toast.success('Randevu durumu güncellendi.'); this.load(); }
    else Toast.error(d.message);
  },

  openAddModal() {
    // Klinik seçeneklerini doldur
    const sel = document.getElementById('doc-clinic');
    sel.innerHTML = '<option value="">Seçin…</option>' +
      this._clinics.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    document.getElementById('modal-add-doctor').style.display = 'flex';
    document.getElementById('add-doctor-form').reset();
    document.getElementById('add-doctor-error').classList.remove('visible');
  },

  closeAddModal() {
    document.getElementById('modal-add-doctor').style.display = 'none';
  },

  async submitAdd(e) {
    e.preventDefault();
    const errEl = document.getElementById('add-doctor-error');
    const btn   = document.getElementById('add-doctor-submit-btn');
    errEl.classList.remove('visible');
    btn.disabled = true;

    const body = {
      first_name:           document.getElementById('doc-first-name').value.trim(),
      last_name:            document.getElementById('doc-last-name').value.trim(),
      tc_identity_no:       document.getElementById('doc-tc').value.trim(),
      phone:                document.getElementById('doc-phone').value.trim(),
      email:                document.getElementById('doc-email').value.trim(),
      password:             document.getElementById('doc-password').value,
      title:                document.getElementById('doc-title').value,
      clinic_id:            Number(document.getElementById('doc-clinic').value),
      specialization:       document.getElementById('doc-spec').value.trim(),
      license_number:       document.getElementById('doc-license').value.trim(),
      appointment_duration: Number(document.getElementById('doc-duration').value) || 20,
    };

    try {
      const res  = await apiFetch('/api/admin/doctors', { method: 'POST', body: JSON.stringify(body) });
      const data = await res.json();
      if (data.success) {
        Toast.success('Doktor başarıyla eklendi!');
        this.closeAddModal();
        this.load();
      } else {
        errEl.textContent = data.message;
        errEl.classList.add('visible');
      }
    } catch (_) {
      errEl.textContent = 'Sunucu hatası.';
      errEl.classList.add('visible');
    } finally {
      btn.disabled = false;
    }
    return false;
  },
};

/* ══════════════════════════════════════════════════════════════
   CLINIC MANAGER
   ══════════════════════════════════════════════════════════════ */

const ClinicMgr = {
  _data: [],

  async load() {
    const tbody = document.getElementById('clinics-tbody');
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-icon">⏳</div><div class="empty-title">Yükleniyor…</div></div></td></tr>`;
    try {
      const res  = await apiFetch('/api/admin/clinics');
      const data = await res.json();
      this._data = data.data || [];
      this.render(this._data);
    } catch (_) { Toast.error('Klinik listesi yüklenemedi.'); }
  },

  render(list) {
    const tbody = document.getElementById('clinics-tbody');
    document.getElementById('clinic-count-label').textContent = `${list.length} klinik`;
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-icon">🔍</div><div class="empty-title">Sonuç bulunamadı</div></div></td></tr>`;
      return;
    }
    tbody.innerHTML = list.map(c => `
      <tr>
        <td><div style="font-weight:600;color:var(--c-text)">${c.name}</div></td>
        <td style="color:var(--c-text-2);max-width:200px">${c.description || '—'}</td>
        <td>${c.floor || '—'}</td>
        <td style="color:var(--c-text-2)">${c.phone || '—'}</td>
        <td style="text-align:center;font-weight:700;color:var(--c-cyan)">${c.doctor_count}</td>
        <td>${activeBadge(c.is_active)}</td>
        <td>
          <div style="display:flex;gap:var(--s-2)">
            ${c.is_active
              ? `<button class="btn btn-danger btn-sm" onclick="ClinicMgr.toggleActive(${c.id}, false, '${c.name.replace(/'/g,"\\'")}')">Pasife Al</button>`
              : `<button class="btn btn-success btn-sm" onclick="ClinicMgr.toggleActive(${c.id}, true, '${c.name.replace(/'/g,"\\'")}')">Aktif Et</button>`
            }
          </div>
        </td>
      </tr>
    `).join('');
  },

  filter() {
    const q = document.getElementById('clinic-search').value.toLowerCase();
    const filtered = this._data.filter(c =>
      `${c.name} ${c.description || ''}`.toLowerCase().includes(q)
    );
    this.render(filtered);
  },

  async toggleActive(clinicId, isActive, name) {
    ConfirmModal.open(
      'Klinik Durumu',
      `"${name}" kliniğini ${isActive ? 'aktif et' : 'pasife al'}mak istediğinize emin misiniz?`,
      async () => {
        const res  = await apiFetch(`/api/admin/clinics/${clinicId}`, {
          method: 'PUT',
          body: JSON.stringify({ is_active: isActive }),
        });
        const data = await res.json();
        if (data.success) { Toast.success('Klinik güncellendi.'); this.load(); }
        else Toast.error(data.message);
      },
      isActive ? 'Aktif Et' : 'Pasife Al',
      isActive ? 'btn-success' : 'btn-danger'
    );
  },

  openAddModal() {
    document.getElementById('modal-add-clinic').style.display = 'flex';
    document.getElementById('add-clinic-form').reset();
    document.getElementById('add-clinic-error').classList.remove('visible');
  },

  closeAddModal() {
    document.getElementById('modal-add-clinic').style.display = 'none';
  },

  async submitAdd(e) {
    e.preventDefault();
    const errEl = document.getElementById('add-clinic-error');
    errEl.classList.remove('visible');

    const body = {
      name:        document.getElementById('clinic-name').value.trim(),
      description: document.getElementById('clinic-desc').value.trim(),
      floor:       document.getElementById('clinic-floor').value.trim(),
      phone:       document.getElementById('clinic-phone').value.trim(),
    };

    try {
      const res  = await apiFetch('/api/admin/clinics', { method: 'POST', body: JSON.stringify(body) });
      const data = await res.json();
      if (data.success) {
        Toast.success('Klinik oluşturuldu!');
        this.closeAddModal();
        this.load();
      } else {
        errEl.textContent = data.message;
        errEl.classList.add('visible');
      }
    } catch (_) {
      errEl.textContent = 'Sunucu hatası.';
      errEl.classList.add('visible');
    }
    return false;
  },
};

/* ══════════════════════════════════════════════════════════════
   APPOINTMENT MANAGER
   ══════════════════════════════════════════════════════════════ */

const ApptMgr = {
  _data: [],
  _params: {},

  async load(params = {}) {
    this._params = params;
    const tbody = document.getElementById('appointments-tbody');
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-icon">⏳</div><div class="empty-title">Yükleniyor…</div></div></td></tr>`;

    const qs = new URLSearchParams(params).toString();
    try {
      const [aRes, cRes] = await Promise.all([
        apiFetch('/api/admin/appointments?' + qs),
        apiFetch('/api/admin/clinics'),
      ]);
      const aData = await aRes.json();
      const cData = await cRes.json();
      this._data = aData.data || [];

      // Klinik filtre select
      const clinics = cData.data || [];
      const sel = document.getElementById('appt-clinic-filter');
      sel.innerHTML = '<option value="">Tüm Klinikler</option>' +
        clinics.map(c => `<option value="${c.id}">${c.name}</option>`).join('');

      this.render(this._data);
    } catch (_) { Toast.error('Randevular yüklenemedi.'); }
  },

  render(list) {
    const tbody = document.getElementById('appointments-tbody');
    document.getElementById('appt-count-label').textContent = `${list.length} randevu`;
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-icon">📭</div><div class="empty-title">Randevu bulunamadı</div></div></td></tr>`;
      return;
    }
    tbody.innerHTML = list.map(a => `
      <tr>
        <td style="color:var(--c-text-3);font-size:0.8rem">#${a.id}</td>
        <td>
          <div class="person-cell">
            <div class="avatar avatar-cyan">${initials(a.patient_first, a.patient_last)}</div>
            <div class="person-info">
              <div class="name">${a.patient_first} ${a.patient_last}</div>
              <div class="sub">${maskTC(a.patient_tc)}</div>
            </div>
          </div>
        </td>
        <td>
          <div style="font-weight:500">${a.doctor_title} ${a.doctor_first} ${a.doctor_last}</div>
          <div style="font-size:0.75rem;color:var(--c-text-3)">${a.doctor_spec}</div>
        </td>
        <td style="color:var(--c-text-2)">${a.clinic_name}</td>
        <td>
          <div style="font-weight:600">${fmtDate(a.appointment_date)}</div>
          <div style="font-size:0.75rem;color:var(--c-text-3)">${String(a.start_time).slice(0,5)} – ${String(a.end_time).slice(0,5)}</div>
        </td>
        <td>${statusBadge(a.status)}</td>
        <td>
          ${a.status === 'confirmed' || a.status === 'pending'
            ? `<button class="btn btn-danger btn-sm" onclick="ApptMgr.cancelAppt(${a.id})">İptal Et</button>`
            : `<span style="color:var(--c-text-3);font-size:0.8rem">—</span>`
          }
        </td>
      </tr>
    `).join('');
  },

  filter() {
    const q = document.getElementById('appt-search').value.toLowerCase();
    const filtered = this._data.filter(a => {
      const s = `${a.patient_first} ${a.patient_last} ${a.doctor_first} ${a.doctor_last} ${a.doctor_spec}`.toLowerCase();
      return s.includes(q);
    });
    this.render(filtered);
  },

  filterByStatus() {
    const status = document.getElementById('appt-status-filter').value;
    const p = { ...this._params };
    if (status) p.status = status; else delete p.status;
    this.load(p);
  },

  filterByClinic() {
    const clinicId = document.getElementById('appt-clinic-filter').value;
    const p = { ...this._params };
    if (clinicId) p.clinic_id = clinicId; else delete p.clinic_id;
    this.load(p);
  },

  filterByDate() {
    const dateVal = document.getElementById('appt-date-filter').value;
    const p = { ...this._params };
    if (dateVal) p.date = dateVal; else delete p.date;
    this.load(p);
  },

  cancelAppt(apptId) {
    ConfirmModal.open(
      'Randevu İptali',
      `#${apptId} numaralı randevuyu iptal etmek istediğinize emin misiniz?`,
      async () => {
        const res  = await apiFetch(`/api/admin/appointments/${apptId}/status`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'cancelled', reason: 'Admin tarafından iptal edildi.' }),
        });
        const data = await res.json();
        if (data.success) { Toast.warning('Randevu iptal edildi.'); this.load(this._params); }
        else Toast.error(data.message);
      }
    );
  },
};

/* ══════════════════════════════════════════════════════════════
   USER MANAGER
   ══════════════════════════════════════════════════════════════ */

const UserMgr = {
  _data: [],

  async load() {
    const tbody = document.getElementById('users-tbody');
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-icon">⏳</div><div class="empty-title">Yükleniyor…</div></div></td></tr>`;
    try {
      const res  = await apiFetch('/api/admin/users');
      const data = await res.json();
      this._data = data.data || [];
      this.render(this._data);
    } catch (_) { Toast.error('Kullanıcı listesi yüklenemedi.'); }
  },

  render(list) {
    const tbody = document.getElementById('users-tbody');
    document.getElementById('user-count-label').textContent = `${list.length} kullanıcı`;
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-icon">🔍</div><div class="empty-title">Sonuç bulunamadı</div></div></td></tr>`;
      return;
    }
    const avatarCls = { patient: 'avatar-cyan', doctor: 'avatar-purple', admin: 'avatar-amber' };
    tbody.innerHTML = list.map(u => `
      <tr>
        <td>
          <div class="person-cell">
            <div class="avatar ${avatarCls[u.role] || 'avatar-cyan'}">${initials(u.first_name, u.last_name)}</div>
            <div class="person-info">
              <div class="name">${u.first_name} ${u.last_name}</div>
              <div class="sub">${u.phone || '—'}</div>
            </div>
          </div>
        </td>
        <td style="font-family:monospace;font-size:0.82rem;color:var(--c-text-2)">${maskTC(u.tc_identity_no)}</td>
        <td style="color:var(--c-text-2);font-size:0.85rem">${u.email}</td>
        <td>${roleBadge(u.role)}</td>
        <td>${activeBadge(u.is_active)}</td>
        <td style="color:var(--c-text-3);font-size:0.8rem">${fmtDate(u.created_at)}</td>
        <td>
          <div style="display:flex;gap:var(--s-2)">
            ${u.is_active
              ? `<button class="btn btn-danger btn-sm" onclick="UserMgr.toggleActive(${u.id}, false, '${u.first_name} ${u.last_name}')">Devre Dışı</button>`
              : `<button class="btn btn-success btn-sm" onclick="UserMgr.toggleActive(${u.id}, true, '${u.first_name} ${u.last_name}')">Aktif Et</button>`
            }
          </div>
        </td>
      </tr>
    `).join('');
  },

  filter() {
    const q = document.getElementById('user-search').value.toLowerCase();
    const filtered = this._data.filter(u => {
      const s = `${u.first_name} ${u.last_name} ${u.email} ${u.tc_identity_no || ''}`.toLowerCase();
      return s.includes(q);
    });
    this.render(filtered);
  },

  filterByRole() {
    const role = document.getElementById('user-role-filter').value;
    const filtered = !role ? this._data : this._data.filter(u => u.role === role);
    this.render(filtered);
  },

  async toggleActive(userId, isActive, name) {
    ConfirmModal.open(
      'Kullanıcı Durumu',
      `${name} adlı kullanıcıyı ${isActive ? 'aktif et' : 'devre dışı bırak'}mak istediğinize emin misiniz?`,
      async () => {
        const res  = await apiFetch(`/api/admin/users/${userId}/role`, {
          method: 'PUT',
          body: JSON.stringify({ is_active: isActive }),
        });
        const data = await res.json();
        if (data.success) { Toast.success('Kullanıcı güncellendi.'); this.load(); }
        else Toast.error(data.message);
      },
      isActive ? 'Aktif Et' : 'Devre Dışı Bırak',
      isActive ? 'btn-success' : 'btn-danger'
    );
  },
};

/* ══════════════════════════════════════════════════════════════
   BOOT
   ══════════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
  AdminApp.boot();
});
