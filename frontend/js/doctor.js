/**
 * doctor.js — Doktor Yönetim Paneli JS
 *
 * Modüller:
 *   DoctorData          → API çağrıları (data.js fonksiyonlarını sarar)
 *   DoctorDashboard     → KPI kartları + sıradaki hasta banner
 *   DoctorAppointments  → Randevu tablosu + filtre
 *   ExamNoteModal       → Muayene notu modalı
 *   WeeklySchedule      → Haftalık program sidebar
 *   DoctorApp           → Ana uygulama, init
 */

'use strict';

/* ═══════════════════════════════════════════════════════════
   YARDIMCILAR
   ═══════════════════════════════════════════════════════════ */

const TR_MONTHS_LONG = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran',
                        'Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
const TR_DAYS_LONG   = ['Pazar','Pazartesi','Salı','Çarşamba','Perşembe','Cuma','Cumartesi'];

function fmtDate(d) {
  if (!d) return '—';
  const dt = new Date(d + (d.includes('T') ? '' : 'T00:00:00'));
  return `${dt.getDate()} ${TR_MONTHS_LONG[dt.getMonth()]} ${dt.getFullYear()}`;
}

function fmtTime(t) { return t ? String(t).slice(0, 5) : '—'; }

function todayStr() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}-${String(n.getDate()).padStart(2,'0')}`;
}

function todayDisplay() {
  const n = new Date();
  return `${TR_DAYS_LONG[n.getDay()]}, ${n.getDate()} ${TR_MONTHS_LONG[n.getMonth()]} ${n.getFullYear()}`;
}

function maskTC(tc) {
  if (!tc || tc.length < 4) return tc || '—';
  return tc.slice(0,3) + ' *** *** ' + tc.slice(-2);
}

function initials(fn, ln) {
  return `${(fn||'?')[0]}${(ln||'?')[0]}`.toUpperCase();
}

function statusInfo(s) {
  const map = {
    confirmed: { label: 'Onaylandı',  cls: 'status-badge--confirmed' },
    pending:   { label: 'Bekliyor',   cls: 'status-badge--pending'   },
    completed: { label: 'Tamamlandı', cls: 'status-badge--completed' },
    cancelled: { label: 'İptal',      cls: 'status-badge--cancelled' },
    no_show:   { label: 'Gelmedi',    cls: 'status-badge--no_show'   },
  };
  return map[s] || { label: s, cls: '' };
}

function showToast(msg, type = 'info', duration = 3500) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  const icons = { 
    success:'<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>', 
    error:'<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>', 
    warning:'<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>', 
    info:'<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>' 
  };
  t.innerHTML = `<span>${icons[type]||'<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>'}</span><span>${msg}</span>`;
  container.appendChild(t);
  setTimeout(() => t.remove(), duration);
}

/* ═══════════════════════════════════════════════════════════
   DOCTOR DASHBOARD — KPI Kartları
   ═══════════════════════════════════════════════════════════ */
const DoctorDashboard = {
  _stats: null,

  async load() {
    try {
      this._stats = await fetchDoctorDashboard();
      this._renderKPIs();
      this._renderNextPatient();
      this._renderQuickStats();
    } catch (e) {
      console.error('Dashboard yüklenemedi:', e);
      showToast('Dashboard verileri yüklenemedi: ' + e.message, 'error');
    }
  },

  _renderKPIs() {
    const s = this._stats;
    if (!s) return;
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val ?? 0;
    };
    set('kpi-today',   s.today_total);
    set('kpi-pending', s.pending);
    set('kpi-done',    s.completed);
    set('kpi-week',    s.upcoming_week);
  },

  _renderNextPatient() {
    const banner = document.getElementById('next-patient-banner');
    if (!banner) return;
    const np = this._stats?.next_patient;
    if (!np) {
      banner.innerHTML = `
        <div class="next-patient-icon">☀️</div>
        <div class="next-patient-content">
          <div class="next-patient-label">Sıradaki Hasta</div>
          <div class="next-patient-name">Bugün için bekleyen hasta yok</div>
          <div class="next-patient-meta">Tüm randevular tamamlandı veya henüz randevu yok.</div>
        </div>
      `;
      return;
    }
    banner.innerHTML = `
      <div class="next-patient-icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>
      <div class="next-patient-content">
        <div class="next-patient-label">⚡ Sıradaki Hasta</div>
        <div class="next-patient-name">${np.patient_first} ${np.patient_last}</div>
        <div class="next-patient-meta">
          TC: ${maskTC(np.patient_tc)}
          ${np.complaint ? ` &nbsp;·&nbsp; 📝 ${np.complaint.slice(0,60)}` : ''}
        </div>
      </div>
      <div class="next-patient-time">${fmtTime(np.start_time)}</div>
    `;
  },

  _renderQuickStats() {
    const s = this._stats;
    if (!s) return;
    const qs = document.getElementById('quick-stats-body');
    if (!qs) return;
    qs.innerHTML = `
      <div class="quick-stat-row">
        <span class="quick-stat-label">Bugün Toplam</span>
        <span class="quick-stat-value quick-stat-value--cyan">${s.today_total || 0}</span>
      </div>
      <div class="quick-stat-row">
        <span class="quick-stat-label">Bekliyor</span>
        <span class="quick-stat-value quick-stat-value--yellow">${s.pending || 0}</span>
      </div>
      <div class="quick-stat-row">
        <span class="quick-stat-label">Tamamlandı</span>
        <span class="quick-stat-value quick-stat-value--green">${s.completed || 0}</span>
      </div>
      <div class="quick-stat-row">
        <span class="quick-stat-label">İptal / Gelmedi</span>
        <span class="quick-stat-value">${(s.cancelled||0) + (s.no_show||0)}</span>
      </div>
      <div class="quick-stat-row">
        <span class="quick-stat-label">Gelecek 7 Gün</span>
        <span class="quick-stat-value quick-stat-value--purple">${s.upcoming_week || 0}</span>
      </div>
    `;
  },
};

/* ═══════════════════════════════════════════════════════════
   APPOINTMENT TABLE
   ═══════════════════════════════════════════════════════════ */
const DoctorAppointments = {
  _data:          [],
  _currentFilter: 'today',

  async load(filter = 'today') {
    this._currentFilter = filter;
    const container = document.getElementById('appt-table-container');
    if (!container) return;
    container.innerHTML = `<div class="table-loading"><div class="spinner"></div> Yükleniyor…</div>`;
    try {
      this._data = await fetchDoctorAppointments(filter);
      this._render(container);
    } catch (e) {
      container.innerHTML = `
        <div class="table-empty">
          <div class="table-empty-icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
          <p style="color:var(--c-danger)">${e.message}</p>
        </div>`;
    }
  },

  _render(container) {
    if (!this._data.length) {
      container.innerHTML = `
        <div class="table-empty">
          <div class="table-empty-icon">📋</div>
          <p>Bu filtre için randevu bulunamadı.</p>
        </div>`;
      return;
    }

    const today = todayStr();
    let firstPending = true;

    const rows = this._data.map(a => {
      const { label, cls } = statusInfo(a.status);
      const isNext = firstPending && a.status === 'pending' || a.status === 'confirmed';
      if (isNext && (a.appointment_date === today)) firstPending = false;
      const rowClass = (a.appointment_date === today && (a.status === 'pending' || a.status === 'confirmed') && firstPending === false)
        ? '' : '';
      // Mark first active as "next"
      const isToday = a.appointment_date === today;
      const isActive = a.status === 'pending' || a.status === 'confirmed';

      const ini = initials(a.patient_first, a.patient_last);
      const canAct = isActive;

      return `
        <tr class="${isToday && isActive && this._data.indexOf(a) === this._data.findIndex(x => (x.status==='pending'||x.status==='confirmed') && x.appointment_date===today) ? 'row-next' : ''}"
            data-appt-id="${a.id}">
          <td>
            <div class="patient-cell">
              <div class="patient-mini-avatar">${ini}</div>
              <div>
                <div class="patient-cell-name">${a.patient_first} ${a.patient_last}</div>
                <div class="patient-cell-tc">${maskTC(a.patient_tc)}</div>
              </div>
            </div>
          </td>
          <td style="font-variant-numeric:tabular-nums;color:var(--c-cyan);font-weight:600">
            ${fmtTime(a.start_time)}
          </td>
          <td style="color:var(--c-text-2);font-size:.8125rem">
            ${isToday ? '<span style="color:var(--c-success);font-weight:600">Bugün</span>' : fmtDate(a.appointment_date)}
          </td>
          <td style="max-width:180px;color:var(--c-text-3);font-size:.8rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${a.complaint||''}">
            ${a.complaint ? a.complaint.slice(0,50) + (a.complaint.length>50?'…':'') : '—'}
          </td>
          <td>
            <span class="status-badge ${cls}">${label}</span>
          </td>
          <td>
            <div class="row-actions">
              ${canAct ? `
                <button class="action-btn action-btn--complete" data-action="complete" data-id="${a.id}" title="Muayeneyi Tamamla">✓ Tamam</button>
                <button class="action-btn action-btn--noshow"   data-action="noshow"   data-id="${a.id}" title="Hasta Gelmedi">✗ Gelmedi</button>
                <button class="action-btn action-btn--cancel"   data-action="cancel"   data-id="${a.id}" title="İptal Et">✕ İptal</button>
              ` : ''}
              <button class="action-btn action-btn--note" data-action="note" data-id="${a.id}"
                      data-name="${a.patient_first} ${a.patient_last}"
                      data-tc="${maskTC(a.patient_tc)}"
                      data-time="${fmtTime(a.start_time)}"
                      data-date="${fmtDate(a.appointment_date)}"
                      data-complaint="${a.complaint||''}"
                      data-notes="${(a.notes||'').replace(/"/g,'&quot;')}"
                      title="Muayene Notu">📝 Not</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    container.innerHTML = `
      <div class="appt-table-wrap">
        <table class="appt-table">
          <thead>
            <tr>
              <th>Hasta</th>
              <th>Saat</th>
              <th>Tarih</th>
              <th>Şikayet</th>
              <th>Durum</th>
              <th>İşlemler</th>
            </tr>
          </thead>
          <tbody id="appt-tbody">${rows}</tbody>
        </table>
      </div>
    `;

    this._bindActions(container);
  },

  _bindActions(container) {
    container.querySelectorAll('[data-action]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const action = btn.dataset.action;
        const id     = parseInt(btn.dataset.id);

        if (action === 'note') {
          ExamNoteModal.open({
            apptId:    id,
            name:      btn.dataset.name,
            tc:        btn.dataset.tc,
            time:      btn.dataset.time,
            date:      btn.dataset.date,
            complaint: btn.dataset.complaint,
            notes:     btn.dataset.notes,
          });
          return;
        }

        if (action === 'cancel') {
          if (!confirm('Bu randevuyu iptal etmek istediğinizden emin misiniz?')) return;
        }

        const statusMap = { complete: 'completed', noshow: 'no_show', cancel: 'cancelled' };
        const newStatus = statusMap[action];
        if (!newStatus) return;

        btn.disabled = true;
        btn.textContent = '⏳';

        try {
          await updateAppointmentStatus(id, newStatus);
          showToast('Durum güncellendi.', 'success');
          await this.load(this._currentFilter);
          DoctorDashboard.load();
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
          btn.textContent = action === 'complete' ? '✓ Tamam' : action === 'noshow' ? '✗ Gelmedi' : '✕ İptal';
        }
      });
    });

    // Satıra tıklayınca not modalı aç (action butonları hariç)
    container.querySelectorAll('.appt-table tbody tr').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-action]')) return;
        const noteBtn = row.querySelector('[data-action="note"]');
        if (noteBtn) noteBtn.click();
      });
    });
  },
};

/* ═══════════════════════════════════════════════════════════
   EXAM NOTE MODAL
   ═══════════════════════════════════════════════════════════ */
const ExamNoteModal = {
  open({ apptId, name, tc, time, date, complaint, notes }) {
    const existing = document.getElementById('exam-modal-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'exam-modal-overlay';
    overlay.id = 'exam-modal-overlay';

    overlay.innerHTML = `
      <div class="exam-modal" role="dialog" aria-modal="true" aria-labelledby="exam-modal-title-text">
        <div class="exam-modal-header">
          <div class="exam-modal-title">
            📋 <span id="exam-modal-title-text">Muayene Notu</span>
          </div>
          <button class="exam-modal-close" id="exam-close-btn" aria-label="Kapat">✕</button>
        </div>
        <div class="exam-modal-body">
          <div class="exam-patient-info">
            <div class="exam-patient-name"><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> ${name}</div>
            <div class="exam-patient-meta">
              <span>TC: ${tc}</span>
              <span>📅 ${date}</span>
              <span>🕐 ${time}</span>
              ${complaint ? `<span>📝 ${complaint}</span>` : ''}
            </div>
          </div>

          ${notes ? `
            <div class="exam-existing-note">
              <div class="exam-existing-note-label">📌 Mevcut Not</div>
              ${notes}
            </div>
          ` : ''}

          <div class="exam-field">
            <label for="exam-diagnosis">Teşhis / Ön Tanı</label>
            <input type="text" id="exam-diagnosis" placeholder="Örn: Hipertansiyon, Tip 2 Diyabet…" />
          </div>

          <div class="exam-field">
            <label for="exam-notes">Muayene Notu / Gözlemler</label>
            <textarea id="exam-notes" placeholder="Muayene bulgularını, tedavi planını ve reçete bilgilerini buraya yazın…"></textarea>
          </div>
        </div>
        <div class="exam-modal-footer">
          <button class="exam-btn exam-btn--ghost" id="exam-cancel-btn">Vazgeç</button>
          <button class="exam-btn exam-btn--primary" id="exam-save-btn">💾 Notu Kaydet</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    // Kapatma
    const close = () => overlay.remove();
    overlay.querySelector('#exam-close-btn').addEventListener('click', close);
    overlay.querySelector('#exam-cancel-btn').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', function esc(e) {
      if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); }
    });

    // Kaydet
    overlay.querySelector('#exam-save-btn').addEventListener('click', async () => {
      const notesVal     = overlay.querySelector('#exam-notes').value.trim();
      const diagnosisVal = overlay.querySelector('#exam-diagnosis').value.trim();
      if (!notesVal && !diagnosisVal) {
        showToast('Lütfen en az bir alan doldurun.', 'warning');
        return;
      }
      const saveBtn = overlay.querySelector('#exam-save-btn');
      saveBtn.disabled = true;
      saveBtn.textContent = '⏳ Kaydediliyor…';
      try {
        await saveExamNote(apptId, notesVal, diagnosisVal);
        showToast('Muayene notu kaydedildi.', 'success');
        close();
        DoctorAppointments.load(DoctorAppointments._currentFilter);
      } catch (err) {
        showToast(err.message, 'error');
        saveBtn.disabled = false;
        saveBtn.textContent = '💾 Notu Kaydet';
      }
    });

    // Focus
    setTimeout(() => overlay.querySelector('#exam-diagnosis')?.focus(), 100);
  },
};

/* ═══════════════════════════════════════════════════════════
   WEEKLY SCHEDULE
   ═══════════════════════════════════════════════════════════ */
const WeeklySchedule = {
  async load() {
    const container = document.getElementById('schedule-list');
    if (!container) return;
    try {
      const schedule = await fetchDoctorSchedule();
      this._render(container, schedule);
    } catch (e) {
      container.innerHTML = `<div style="padding:var(--s-4);color:var(--c-text-3);font-size:.8125rem">Program yüklenemedi.</div>`;
    }
  },

  _render(container, schedule) {
    const dayNames = ['Pazar','Pazartesi','Salı','Çarşamba','Perşembe','Cuma','Cumartesi'];
    const todayDow = new Date().getDay(); // 0=Sun

    // Tam 7 günlük grid (0-6)
    const schedMap = {};
    schedule.forEach(s => { schedMap[s.day_of_week] = s; });

    const rows = [1,2,3,4,5].map(dow => {
      const s = schedMap[dow];
      const isToday = dow === todayDow;
      if (!s || !s.is_active) {
        return `<div class="schedule-row">
          <span class="schedule-day">${dayNames[dow]}</span>
          <span class="schedule-off">Kapalı</span>
        </div>`;
      }
      return `<div class="schedule-row schedule-row--active ${isToday ? 'schedule-row--today' : ''}">
        <span class="schedule-day">${dayNames[dow]}${isToday ? ' 📍' : ''}</span>
        <span class="schedule-time">${fmtTime(s.start_time)} – ${fmtTime(s.end_time)}</span>
      </div>`;
    }).join('');

    container.innerHTML = rows;
  },
};

/* ═══════════════════════════════════════════════════════════
   DOCTOR PORTAL — Giriş Ekranı & Route Guard
   ═══════════════════════════════════════════════════════════ */

/**
 * DoctorPortal: /doctor rotasındaki giriş/rol koruma mantığı.
 * - Token yok      → login ekranı göster
 * - Token var ama role != 'doctor' → 403 ekranı göster + login seçeneği
 * - Token var + role === 'doctor'  → paneli doğrudan aç
 */
const DoctorPortal = {

  /* Hızlı test doldurma (demo chip) */
  fillDemo(who) {
    const demos = {
      zeynep: { email: 'zeynep.guler@belediye-saglik.gov.tr',  pass: 'Doktor@999' },
      hakan:  { email: 'hakan.demir@belediye-saglik.gov.tr',   pass: 'Doktor@999' },
    };
    const d = demos[who];
    if (!d) return;
    const idEl  = document.getElementById('doc-login-identity');
    const pwEl  = document.getElementById('doc-login-password');
    const errEl = document.getElementById('doctor-login-error');
    if (idEl) idEl.value = d.email;
    if (pwEl) pwEl.value = d.pass;
    if (errEl) errEl.style.display = 'none';
  },

  /* Login ekranını göster */
  showLogin() {
    document.getElementById('doctor-login-screen').style.display = 'flex';
    document.getElementById('doctor-403-screen').style.display   = 'none';
    document.getElementById('doctor-panel').style.display        = 'none';
    // Focus e-posta alanına
    setTimeout(() => document.getElementById('doc-login-identity')?.focus(), 100);
  },

  /* 403 ekranını göster */
  show403() {
    document.getElementById('doctor-login-screen').style.display = 'none';
    document.getElementById('doctor-403-screen').style.display   = 'flex';
    document.getElementById('doctor-panel').style.display        = 'none';
  },

  /* Doktor panelini göster */
  showPanel() {
    document.getElementById('doctor-login-screen').style.display = 'none';
    document.getElementById('doctor-403-screen').style.display   = 'none';
    document.getElementById('doctor-panel').style.display        = 'block';
  },

  /* Login form submit */
  async submitLogin(e) {
    e.preventDefault();
    const identity = document.getElementById('doc-login-identity').value.trim();
    const password = document.getElementById('doc-login-password').value;
    const errEl    = document.getElementById('doctor-login-error');
    const btn      = document.getElementById('doc-login-submit');
    const label    = document.getElementById('doc-login-label');

    errEl.style.display = 'none';
    btn.disabled = true;
    label.textContent = 'Giriş yapılıyor…';

    try {
      const res  = await fetch('/api/auth/login', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ identity, password, role: 'doctor' }),
      });
      const data = await res.json();

      if (!data.success) {
        errEl.textContent = data.message || 'Giriş başarısız.';
        errEl.style.display = 'block';
        return;
      }

      const user = data.data.user;
      if (user.role !== 'doctor') {
        errEl.innerHTML = '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> Bu hesap bir doktor hesabı değil. Lütfen hekim bilgilerinizle giriş yapın.';
        errEl.style.display = 'block';
        return;
      }

      // Oturumu kaydet
      Auth.setSession(data.data.token, user);

      // Paneli başlat (sayfayı yenilemeden)
      DoctorApp._launchPanel(user);

    } catch (_) {
      errEl.textContent = 'Sunucuya bağlanılamadı.';
      errEl.style.display = 'block';
    } finally {
      btn.disabled = false;
      label.textContent = 'Giriş Yap';
    }
    return false;
  },

  /* Boot — DOMContentLoaded'da çalışır */
  boot() {
    // Body'yi görünür yap (başlangıçta display:none)
    document.body.style.display = '';

    if (!Auth.isLoggedIn()) {
      // Oturum yok → login ekranı
      this.showLogin();
      return;
    }

    const user = Auth.getUser();
    if (user.role !== 'doctor') {
      // Hasta veya admin hesabıyla gelindi → 403
      this.show403();
      return;
    }

    // Geçerli doktor oturumu → paneli aç
    DoctorApp._launchPanel(user);
  },
};

/* ═══════════════════════════════════════════════════════════
   DOCTOR APP — Ana Uygulama
   ═══════════════════════════════════════════════════════════ */
const DoctorApp = {

  /** Doktor panelini başlatır (login sonrası veya doğrudan). */
  _launchPanel(user) {
    DoctorPortal.showPanel();
    this._renderDoctorInfo(user);
    this._bindFilterTabs();
    this._bindLogout();
    this._updateDate();

    // Verileri yükle
    DoctorDashboard.load();
    DoctorAppointments.load('today');
    WeeklySchedule.load();
  },

  _renderDoctorInfo(user) {
    // Header avatar
    const avatarEl = document.getElementById('doc-header-avatar');
    if (avatarEl) avatarEl.textContent = initials(user.first_name, user.last_name);

    // Header isim
    const nameEl = document.getElementById('doc-header-name');
    if (nameEl) nameEl.textContent = `${user.title || ''} ${user.first_name} ${user.last_name}`.trim();

    // Header uzmanlık
    const specEl = document.getElementById('doc-header-spec');
    if (specEl) specEl.textContent = user.specialization || user.clinic_name || 'Doktor';

    // Page title
    const titleEl = document.getElementById('doc-page-title');
    if (titleEl) titleEl.textContent = `${user.title || ''} ${user.first_name} ${user.last_name}`.trim();

    const subEl = document.getElementById('doc-page-subtitle');
    if (subEl) subEl.textContent = user.specialization
      ? `${user.specialization} · ${user.clinic_name || 'Sağlık İşleri Müdürlüğü'}`
      : (user.clinic_name || 'Sağlık İşleri Müdürlüğü');
  },

  _bindFilterTabs() {
    document.querySelectorAll('.appt-filter-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.appt-filter-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        DoctorAppointments.load(tab.dataset.filter);
      });
    });
  },

  _bindLogout() {
    document.getElementById('doc-logout-btn')?.addEventListener('click', () => {
      Auth.logout();
      window.location.href = '/';
    });
  },

  _updateDate() {
    const el = document.getElementById('today-display');
    if (el) el.textContent = todayDisplay();
  },
};

/* ── Başlat ── */
document.addEventListener('DOMContentLoaded', () => DoctorPortal.boot());

