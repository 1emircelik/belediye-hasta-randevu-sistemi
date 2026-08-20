/**
 * auth.js — Authentication & Kullanıcı Profil Menüsü
 *
 * Sınıflar:
 *   LoginModal        → Giriş ekranı (modal)
 *   ProfileMenu       → Sağ üst dropdown menü
 *   AppointmentsPanel → Randevularım paneli
 *   LabResultsPanel   → Tahlillerim paneli
 *   ProfilePanel      → Profil Bilgilerim paneli
 *   AuthUI            → Tüm auth UI'ını başlatan ana yönetici
 */

'use strict';

/* ══════════════════════════════════════════════════════════════
   YARDIMCILAR
   ══════════════════════════════════════════════════════════════ */

const TR_MONTHS_SHORT = ['Oca','Şub','Mar','Nis','May','Haz','Tem','Ağu','Eyl','Eki','Kas','Ara'];
const TR_MONTHS_LONG  = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran',
                          'Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];

function formatDateTR(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr + (dateStr.includes('T') ? '' : 'T00:00:00'));
  return `${d.getDate()} ${TR_MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

function getInitials(firstName, lastName) {
  return `${(firstName || '?')[0]}${(lastName || '?')[0]}`.toUpperCase();
}

function maskTC(tc) {
  if (!tc || tc.length < 4) return tc || '—';
  return tc.slice(0, 3) + ' *** *** ' + tc.slice(-2);
}

function apptStatusLabel(status) {
  const map = {
    confirmed: { label: 'Onaylandı',  cls: 'appt-badge-confirmed' },
    completed: { label: 'Tamamlandı', cls: 'appt-badge-completed' },
    cancelled: { label: 'İptal',      cls: 'appt-badge-cancelled' },
    pending:   { label: 'Beklemede',  cls: 'appt-badge-pending'   },
    no_show:   { label: 'Gelmedi',    cls: 'appt-badge-cancelled' },
  };
  return map[status] || { label: status, cls: '' };
}

function labStatusLabel(status) {
  const map = {
    normal:   { label: 'Normal',    cls: 'lab-badge-normal',   icon: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>', iconCls: 'lab-icon-normal'   },
    high:     { label: 'Yüksek',   cls: 'lab-badge-high',     icon: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>', iconCls: 'lab-icon-high'     },
    low:      { label: 'Düşük',    cls: 'lab-badge-low',      icon: '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>', iconCls: 'lab-icon-low'      },
    critical: { label: 'Kritik',   cls: 'lab-badge-critical', icon: '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>', iconCls: 'lab-icon-critical'  },
  };
  return map[status] || { label: status, cls: '', icon: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M10 2v7.31"/><path d="M14 9.3V1.99"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><circle cx="12" cy="13" r="2"/></svg>', iconCls: 'lab-icon-normal' };
}

/** Modal overlay oluştur ve DOM'a ekle */
function createOverlay(content, onClose) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = content;

  const close = () => {
    overlay.classList.add('closing');
    setTimeout(() => overlay.remove(), 200);
    onClose?.();
  };

  // Overlay dışına tıklayınca kapat
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  // ESC tuşuna bas
  const escHandler = (e) => {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', escHandler); }
  };
  document.addEventListener('keydown', escHandler);

  document.body.appendChild(overlay);
  return { overlay, close };
}


/* ══════════════════════════════════════════════════════════════
   LOGIN MODAL
   ══════════════════════════════════════════════════════════════ */
class LoginModal {
  static DEMO_USERS = [
    { name: 'Ahmet Yılmaz',  identity: '10000000146', password: 'Hasta@1234',  role: 'patient', label: 'Hasta' },
    { name: 'Fatma Kaya',    identity: '20000000226', password: 'Hasta@1234',  role: 'patient', label: 'Hasta' },
    { name: 'Mehmet Demir',  identity: '30000000303', password: 'Hasta@1234',  role: 'patient', label: 'Hasta' },
  ];

  static DOCTOR_USERS = [
    { name: 'Uzm. Dr. Zeynep Güler',  identity: 'zeynep.guler@belediye-saglik.gov.tr',  password: 'Doktor@999', role: 'doctor', label: 'Genel Muayene' },
    { name: 'Uzm. Dt. Hakan Demir',   identity: 'hakan.demir@belediye-saglik.gov.tr',   password: 'Doktor@999', role: 'doctor', label: 'Ağız ve Diş Sağlığı' },
    { name: 'Uzm. Psk. Kemal Çelik',  identity: 'kemal.celik@belediye-saglik.gov.tr',   password: 'Doktor@999', role: 'doctor', label: 'Psikolojik Danışmanlık' },
  ];

  open() {
    const chipHTML = LoginModal.DEMO_USERS.map((u, i) => `
      <button class="login-demo-chip" data-demo-idx="${i}" data-demo-type="patient" type="button"
              aria-label="${u.name} ile hızlı giriş">
        <span>
          <div class="login-demo-chip-name">${u.name}</div>
          <div class="login-demo-chip-tc">${u.identity}</div>
        </span>
        <span style="color:var(--c-cyan);font-size:.75rem">→ Doldur</span>
      </button>
    `).join('');

    const doctorChipHTML = LoginModal.DOCTOR_USERS.map((u, i) => `
      <button class="login-demo-chip login-demo-chip--doctor" data-demo-idx="${i}" data-demo-type="doctor" type="button"
              aria-label="${u.name} ile hızlı giriş">
        <span>
          <div class="login-demo-chip-name">${u.name}</div>
          <div class="login-demo-chip-tc">${u.label}</div>
        </span>
        <span style="color:var(--c-purple);font-size:.75rem">→ Doldur</span>
      </button>
    `).join('');

    const html = `
      <div class="login-modal" role="dialog" aria-modal="true" aria-labelledby="login-title" id="login-modal-box">
        <div class="login-modal-header">
          <div class="login-modal-logo" aria-hidden="true"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg></div>
          <div class="login-modal-title" id="login-title">Sisteme Giriş</div>
          <div class="login-modal-subtitle">Sağlık İşleri Müdürlüğü hesabınızla giriş yapın</div>
        </div>
        <div class="login-modal-body">
          <form id="login-form" novalidate>

            <div class="login-field">
              <label class="login-label" for="login-identity">TC Kimlik No veya E-posta</label>
              <div class="login-input-wrap">
                <span class="login-input-icon" aria-hidden="true"><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></span>
                <input class="login-input" type="text" id="login-identity"
                       autocomplete="username" placeholder="11 haneli TC No veya e-posta"
                       spellcheck="false" />
              </div>
            </div>

            <div class="login-field">
              <label class="login-label" for="login-password">Şifre</label>
              <div class="login-input-wrap">
                <span class="login-input-icon" aria-hidden="true"><svg class="icon icon-sm" viewBox="0 0 24 24"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></span>
                <input class="login-input" type="password" id="login-password"
                       autocomplete="current-password" placeholder="Şifrenizi girin" />
              </div>
            </div>

            <div id="login-error" class="login-error" style="display:none" role="alert">
              <span><svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg></span><span id="login-error-msg"></span>
            </div>

            <button class="login-btn" type="submit" id="login-submit-btn">
              Giriş Yap
            </button>

          </form>

          <div class="login-demo-section">
            <div class="login-demo-label"><svg class="icon icon-sm" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> Hızlı Test Girişi — <span style="color:var(--c-cyan)">Hasta</span></div>
            <div class="login-demo-chips">${chipHTML}</div>
          </div>

          <div class="login-demo-section" style="margin-top:.75rem">
            <div class="login-demo-label"><svg class="icon icon-sm" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> Hızlı Test Girişi — <span style="color:var(--c-purple)"><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg> Doktor</span></div>
            <div class="login-demo-chips">${doctorChipHTML}</div>
          </div>
        </div>
      </div>
    `;

    const { overlay, close } = createOverlay(html);
    this._close = close;

    // Hasta demo chip'leri
    overlay.querySelectorAll('.login-demo-chip[data-demo-type="patient"]').forEach(chip => {
      chip.addEventListener('click', () => {
        const u = LoginModal.DEMO_USERS[parseInt(chip.dataset.demoIdx)];
        overlay.querySelector('#login-identity').value = u.identity;
        overlay.querySelector('#login-password').value = u.password;
        overlay.querySelector('#login-identity').focus();
      });
    });

    // Doktor demo chip'leri
    overlay.querySelectorAll('.login-demo-chip[data-demo-type="doctor"]').forEach(chip => {
      chip.addEventListener('click', () => {
        const u = LoginModal.DOCTOR_USERS[parseInt(chip.dataset.demoIdx)];
        overlay.querySelector('#login-identity').value = u.identity;
        overlay.querySelector('#login-password').value = u.password;
        overlay.querySelector('#login-identity').focus();
      });
    });

    // Form gönder
    overlay.querySelector('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await this._handleSubmit(overlay, close);
    });

    // İlk input focus
    setTimeout(() => overlay.querySelector('#login-identity')?.focus(), 100);
  }

  async _handleSubmit(overlay, close) {
    const identity = overlay.querySelector('#login-identity').value.trim();
    const password = overlay.querySelector('#login-password').value;
    const btn      = overlay.querySelector('#login-submit-btn');
    const errBox   = overlay.querySelector('#login-error');
    const errMsg   = overlay.querySelector('#login-error-msg');

    if (!identity || !password) {
      errBox.style.display = 'flex';
      errMsg.textContent   = 'Lütfen tüm alanları doldurun.';
      return;
    }

    btn.disabled    = true;
    btn.textContent = '⏳ Giriş yapılıyor…';
    errBox.style.display = 'none';

    try {
      const user = await Auth.login(identity, password);
      close();
      AuthUI.onLoginSuccess(user);
    } catch (err) {
      errBox.style.display = 'flex';
      errMsg.textContent   = err.message || 'Giriş başarısız.';
      btn.disabled    = false;
      btn.textContent = 'Giriş Yap';
    }
  }
}


/* ══════════════════════════════════════════════════════════════
   RANDEVULARIM PANELİ
   ══════════════════════════════════════════════════════════════ */
class AppointmentsPanel {
  open() {
    const html = `
      <div class="panel-modal" role="dialog" aria-modal="true" aria-labelledby="appt-panel-title">
        <div class="panel-modal-header">
          <div class="panel-modal-title"><svg class="icon icon-md" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg> <span id="appt-panel-title">Randevularım</span></div>
          <button class="panel-close-btn" id="appt-close-btn" aria-label="Kapat">✕</button>
        </div>
        <div class="panel-modal-body">
          <div class="panel-tabs" role="tablist">
            <button class="panel-tab active" data-filter="upcoming" role="tab" id="tab-upcoming">Yaklaşan</button>
            <button class="panel-tab" data-filter="past"     role="tab" id="tab-past">Geçmiş</button>
            <button class="panel-tab" data-filter="all"      role="tab" id="tab-all">Tümü</button>
          </div>
          <div id="appt-list-container">
            <div class="panel-loading"><div class="spinner"></div> Yükleniyor…</div>
          </div>
        </div>
      </div>
    `;

    const { overlay, close } = createOverlay(html);
    overlay.querySelector('#appt-close-btn').addEventListener('click', close);

    let currentFilter = 'upcoming';
    const container = overlay.querySelector('#appt-list-container');

    const loadAppointments = async (filter) => {
      container.innerHTML = '<div class="panel-loading"><div class="spinner"></div> Yükleniyor…</div>';
      try {
        const appts = await fetchPatientAppointments(filter);
        this._renderList(container, appts, close);
      } catch (err) {
        container.innerHTML = `<div class="panel-empty">
          <div class="panel-empty-icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
          <p style="color:var(--c-danger)">${err.message}</p>
        </div>`;
      }
    };

    overlay.querySelectorAll('.panel-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        overlay.querySelectorAll('.panel-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        currentFilter = tab.dataset.filter;
        loadAppointments(currentFilter);
      });
    });

    loadAppointments(currentFilter);
  }

  _renderList(container, appts, closePanel) {
    if (!appts.length) {
      container.innerHTML = `<div class="panel-empty">
        <div class="panel-empty-icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h9"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/><path d="M19 16v6"/><path d="M16 19h6"/></svg></div>
        <p>Bu filtrede randevu bulunamadı.</p>
      </div>`;
      return;
    }

    container.innerHTML = appts.map(a => {
      const { label, cls } = apptStatusLabel(a.status);
      const canCancel      = a.status === 'confirmed' || a.status === 'pending';
      const dateStr        = formatDateTR(a.appointment_date);
      const timeStr        = String(a.start_time).slice(0, 5);
      const doctorName     = `${a.doctor_title || ''} ${a.doctor_first} ${a.doctor_last}`.trim();

      return `
        <div class="appt-card" data-appt-id="${a.id}">
          <div class="appt-card-top">
            <div class="appt-card-info">
              <div class="appt-card-doctor">${doctorName}</div>
              <div class="appt-card-clinic"><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg> ${a.clinic_name}${a.clinic_floor ? ' · ' + a.clinic_floor : ''}</div>
            </div>
            <span class="appt-badge ${cls}">${label}</span>
          </div>
          <div class="appt-card-meta">
            <span><svg class="icon icon-sm" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg> ${dateStr}</span>
            <span><svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> ${timeStr}</span>
            ${a.doctor_spec ? `<span><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg> ${a.doctor_spec}</span>` : ''}
            ${a.complaint   ? `<span title="${a.complaint}"><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg> ${a.complaint.slice(0, 30)}${a.complaint.length > 30 ? '…' : ''}</span>` : ''}
          </div>
          ${canCancel ? `
            <div class="appt-card-actions">
              <button class="appt-cancel-btn" data-cancel-id="${a.id}" aria-label="Randevuyu iptal et">
                ✕ İptal Et
              </button>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    // İptal butonları
    container.querySelectorAll('.appt-cancel-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Bu randevuyu iptal etmek istediğinizden emin misiniz?')) return;
        btn.disabled    = true;
        btn.textContent = '⏳…';
        try {
          await cancelAppointment(parseInt(btn.dataset.cancelId));
          const card  = btn.closest('.appt-card');
          const badge = card.querySelector('.appt-badge');
          badge.textContent = 'İptal';
          badge.className   = 'appt-badge appt-badge-cancelled';
          btn.closest('.appt-card-actions').remove();
          if (typeof showToast === 'function') showToast('Randevu iptal edildi.', 'success');
        } catch (err) {
          btn.disabled    = false;
          btn.textContent = '✕ İptal Et';
          if (typeof showToast === 'function') showToast(err.message, 'error');
        }
      });
    });
  }
}


/* ══════════════════════════════════════════════════════════════
   TAHLİLLERİM PANELİ
   ══════════════════════════════════════════════════════════════ */
class LabResultsPanel {
  open() {
    const html = `
      <div class="panel-modal" role="dialog" aria-modal="true" aria-labelledby="lab-panel-title">
        <div class="panel-modal-header">
          <div class="panel-modal-title"><svg class="icon icon-md" viewBox="0 0 24 24"><path d="M10 2v7.31"/><path d="M14 9.3V1.99"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><circle cx="12" cy="13" r="2"/></svg> <span id="lab-panel-title">Tahlillerim / Laboratuvar Sonuçları</span></div>
          <button class="panel-close-btn" id="lab-close-btn" aria-label="Kapat">✕</button>
        </div>
        <div class="panel-modal-body">
          <div id="lab-list-container">
            <div class="panel-loading"><div class="spinner"></div> Yükleniyor…</div>
          </div>
        </div>
      </div>
    `;

    const { overlay, close } = createOverlay(html);
    overlay.querySelector('#lab-close-btn').addEventListener('click', close);

    const container = overlay.querySelector('#lab-list-container');

    fetchLabResults()
      .then(results => this._renderList(container, results))
      .catch(err => {
        container.innerHTML = `<div class="panel-empty">
          <div class="panel-empty-icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
          <p style="color:var(--c-danger)">${err.message}</p>
        </div>`;
      });
  }

  _renderList(container, results) {
    if (!results.length) {
      container.innerHTML = `<div class="panel-empty">
        <div class="panel-empty-icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="M10 2v7.31"/><path d="M14 9.3V1.99"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><circle cx="12" cy="13" r="2"/></svg></div>
        <p>Henüz laboratuvar sonucunuz bulunmamaktadır.</p>
      </div>`;
      return;
    }

    container.innerHTML = `
      <div style="font-size:.78rem;color:var(--c-text-3);margin-bottom:var(--s-4);text-align:right">
        Son güncelleme: ${formatDateTR(results[0]?.test_date)}
      </div>
      ${results.map(r => {
        const s = labStatusLabel(r.status);
        const refRange = (r.ref_low && r.ref_high)
          ? `Referans: ${r.ref_low} – ${r.ref_high} ${r.unit || ''}`
          : '';
        return `
          <div class="lab-card">
            <div class="lab-card-icon ${s.iconCls}">${s.icon}</div>
            <div class="lab-card-body">
              <div class="lab-card-name">${r.test_name}</div>
              <div class="lab-card-ref">${refRange}</div>
              ${r.notes ? `<div class="lab-card-ref" style="color:var(--c-warning);margin-top:2px">⚠ ${r.notes}</div>` : ''}
            </div>
            <div class="lab-card-right">
              <div class="lab-card-value">${r.result_value ?? '—'} <small style="font-size:.7rem;font-weight:400;color:var(--c-text-3)">${r.unit || ''}</small></div>
              <span class="lab-badge ${s.cls}">${s.label}</span>
            </div>
          </div>
        `;
      }).join('')}
    `;
  }
}


/* ══════════════════════════════════════════════════════════════
   PROFİL BİLGİLERİM PANELİ
   ══════════════════════════════════════════════════════════════ */
class ProfilePanel {
  open() {
    const html = `
      <div class="panel-modal" role="dialog" aria-modal="true" aria-labelledby="prof-panel-title">
        <div class="panel-modal-header">
          <div class="panel-modal-title"><svg class="icon icon-md" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> <span id="prof-panel-title">Profil Bilgilerim</span></div>
          <button class="panel-close-btn" id="prof-close-btn" aria-label="Kapat">✕</button>
        </div>
        <div class="panel-modal-body">
          <div id="prof-container">
            <div class="panel-loading"><div class="spinner"></div> Yükleniyor…</div>
          </div>
        </div>
      </div>
    `;

    const { overlay, close } = createOverlay(html);
    overlay.querySelector('#prof-close-btn').addEventListener('click', close);

    const container = overlay.querySelector('#prof-container');

    fetchPatientProfile()
      .then(profile => this._renderProfile(container, profile))
      .catch(err => {
        container.innerHTML = `<div class="panel-empty">
          <div class="panel-empty-icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
          <p style="color:var(--c-danger)">${err.message}</p>
        </div>`;
      });
  }

  _renderProfile(container, p) {
    const initials  = getInitials(p.first_name, p.last_name);
    const genderMap = { male: 'Erkek', female: 'Kadın', other: 'Diğer' };

    container.innerHTML = `
      <div class="profile-card">
        <div class="profile-avatar-section">
          <div class="profile-big-avatar">${initials}</div>
          <div>
            <div class="profile-full-name">${p.first_name} ${p.last_name}</div>
            <span class="profile-role-badge">Hasta</span>
          </div>
        </div>
        <div class="profile-fields">
          <div class="profile-field">
            <div class="profile-field-label">TC Kimlik No</div>
            <div class="profile-field-value">${maskTC(p.tc_identity_no)}</div>
          </div>
          <div class="profile-field">
            <div class="profile-field-label">E-posta</div>
            <div class="profile-field-value">${p.email || '—'}</div>
          </div>
          <div class="profile-field">
            <div class="profile-field-label">Telefon</div>
            <div class="profile-field-value">${p.phone || '—'}</div>
          </div>
          <div class="profile-field">
            <div class="profile-field-label">Doğum Tarihi</div>
            <div class="profile-field-value">${p.date_of_birth ? formatDateTR(p.date_of_birth) : '—'}</div>
          </div>
          <div class="profile-field">
            <div class="profile-field-label">Cinsiyet</div>
            <div class="profile-field-value">${genderMap[p.gender] || '—'}</div>
          </div>
          <div class="profile-field">
            <div class="profile-field-label">Kayıt Tarihi</div>
            <div class="profile-field-value">${formatDateTR(p.created_at)}</div>
          </div>
          ${p.address ? `
          <div class="profile-field" style="grid-column:1/-1">
            <div class="profile-field-label">Adres</div>
            <div class="profile-field-value">${p.address}</div>
          </div>` : ''}
        </div>
      </div>
    `;
  }
}


/* ══════════════════════════════════════════════════════════════
   PROFİL DROPDOWN MENÜSÜ
   ══════════════════════════════════════════════════════════════ */
class ProfileMenu {
  constructor(triggerEl) {
    this._trigger  = triggerEl;
    this._dropdown = null;
    this._isOpen   = false;

    this._panels = {
      appointments: new AppointmentsPanel(),
      lab:          new LabResultsPanel(),
      profile:      new ProfilePanel(),
    };

    this._trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      this._isOpen ? this.close() : this.open();
    });

    document.addEventListener('click', (e) => {
      if (this._isOpen && !this._dropdown?.contains(e.target)) {
        this.close();
      }
    });
  }

  open() {
    if (this._dropdown) return;
    const user     = Auth.getUser();
    const initials = getInitials(user?.first_name, user?.last_name);
    const isDoctor = user?.role === 'doctor';

    const patientItems = [
      { id: 'menu-appointments', icon: '<svg class="icon icon-sm" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>', label: 'Randevularım',                panel: 'appointments' },
      { id: 'menu-lab',          icon: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M10 2v7.31"/><path d="M14 9.3V1.99"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><circle cx="12" cy="13" r="2"/></svg>', label: 'Tahlillerim / Lab Sonuçları', panel: 'lab'          },
      { id: 'menu-profile',      icon: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>', label: 'Profil Bilgilerim',            panel: 'profile'      },
    ];

    const doctorItems = [
      { id: 'menu-doctor-panel', icon: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg>', label: 'Doktor Paneli',  href: 'doctor.html'   },
      { id: 'menu-profile',      icon: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>', label: 'Profil Bilgilerim', panel: 'profile'      },
    ];

    const items = isDoctor ? doctorItems : patientItems;

    const itemsHTML = items.map(it => {
      if (it.href) {
        return `
          <a class="profile-dropdown-item" id="${it.id}" href="${it.href}"
             role="menuitem" aria-label="${it.label}">
            <span class="item-icon">${it.icon}</span>
            <span>${it.label}</span>
          </a>
        `;
      }
      return `
        <button class="profile-dropdown-item" id="${it.id}" data-panel="${it.panel}"
                role="menuitem" aria-label="${it.label}">
          <span class="item-icon">${it.icon}</span>
          <span>${it.label}</span>
        </button>
      `;
    }).join('');

    const displayName = isDoctor
      ? `${user?.title || ''} ${user?.first_name} ${user?.last_name}`.trim()
      : `${user?.first_name} ${user?.last_name}`;
    const subLine = isDoctor
      ? (user?.specialization || user?.clinic_name || 'Doktor')
      : `TC: ${maskTC(user?.tc)}`;

    const dropdown = document.createElement('div');
    dropdown.className = 'profile-dropdown';
    dropdown.setAttribute('role', 'menu');
    dropdown.innerHTML = `
      <div class="profile-dropdown-header">
        <div class="profile-dropdown-avatar ${isDoctor ? 'profile-dropdown-avatar--doctor' : ''}">${initials}</div>
        <div>
          <div class="profile-dropdown-name">${displayName}</div>
          <div class="profile-dropdown-tc">${subLine}</div>
        </div>
      </div>
      <div class="profile-dropdown-items">
        ${itemsHTML}
        <div class="profile-dropdown-divider"></div>
        <button class="profile-dropdown-item danger" id="menu-logout" role="menuitem" aria-label="Çıkış yap">
          <span class="item-icon"><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg></span>
          <span>Çıkış Yap</span>
        </button>
      </div>
    `;

    this._trigger.after(dropdown);
    this._dropdown = dropdown;
    this._trigger.classList.add('active');
    this._isOpen = true;

    // Panel açıcılar (sadece patient)
    if (!isDoctor) {
      patientItems.forEach(it => {
        dropdown.querySelector(`#${it.id}`)?.addEventListener('click', () => {
          this.close();
          this._panels[it.panel].open();
        });
      });
    }

    // Logout
    dropdown.querySelector('#menu-logout')?.addEventListener('click', () => {
      this.close();
      AuthUI.logout();
    });
  }

  close() {
    if (this._dropdown) {
      this._dropdown.remove();
      this._dropdown = null;
    }
    this._trigger.classList.remove('active');
    this._isOpen = false;
  }
}



/* ══════════════════════════════════════════════════════════════
   AUTH UI — Ana Yönetici
   ══════════════════════════════════════════════════════════════ */
const AuthUI = {
  _menu:       null,
  _loginModal: new LoginModal(),

  /**
   * Sayfa yüklenince çağrılır.
   * /patient sayfasında rol izolasyonu (route guard) uygular:
   *   - Oturum YOK          → standart "Giriş Yap" butonu
   *   - Oturum VAR, role === 'patient' → hasta profil menüsü
   *   - Oturum VAR, role !== 'patient' (doktor/admin) → giriş butonu
   *                          + üstte bilgilendirici banner
   */
  init() {
    this._applyRouteGuard();
    this._renderHeader();
  },

  /**
   * /patient sayfasına özgü rol denetimi.
   * Doktor veya admin oturumu varsa header'ı izole eder,
   * sayfanın üstüne bir bildirim banner'ı ekler.
   */
  _applyRouteGuard() {
    if (!Auth.isLoggedIn()) return; // Oturum yok — sorun yok
    const user = Auth.getUser();
    if (user?.role === 'patient') return; // Hasta oturumu — sorun yok

    // ── Doktor veya Admin oturumu tespit edildi ──────────────────
    // 1. Token'ı geçici olarak gizle (silme! sadece header render'ını kapat)
    //    Bu sayede _renderHeader() "oturum yok" dalına girer → Giriş Yap butonu
    this._shadowedRole = user.role; // Banner için sakla
    this._shadowedUser = user;
    Auth._guardActive  = true;     // _renderHeader için sinyal
  },

  /**
   * Header'daki kullanıcı alanını günceller.
   * Rol izolasyonu aktifse (guardActive) hasta olmayan oturumu gizler.
   */
  _renderHeader() {
    const userArea = document.getElementById('header-user-area');
    if (!userArea) return;

    // ── Rol koruması aktif: doktor/admin oturumunu gizle ─────────
    if (Auth._guardActive) {
      this._renderGuestHeader(userArea);
      this._renderRoleWarningBanner();
      return;
    }

    if (Auth.isLoggedIn()) {
      const user     = Auth.getUser();
      const initials = getInitials(user.first_name, user.last_name);

      // Yalnızca hasta rolü bu header'da tam render alır
      const displayName = `${user.first_name} ${user.last_name}`;

      userArea.innerHTML = `
        <div class="user-name-group">
          <span class="user-name-display">${displayName}</span>
        </div>
        <div class="user-avatar" id="user-avatar-btn"
             title="${displayName} — Profil Menüsü"
             aria-label="Profil menüsü"
             aria-haspopup="true"
             tabindex="0"
             role="button">
          ${initials}
          <span class="user-avatar-pulse" aria-hidden="true"></span>
        </div>
      `;

      const avatarBtn = document.getElementById('user-avatar-btn');
      this._menu = new ProfileMenu(avatarBtn);

      avatarBtn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') avatarBtn.click();
      });

      this._updateConfirmPatientInfo(user);

    } else {
      this._renderGuestHeader(userArea);
    }
  },

  /** Misafir (giriş yapılmamış) header render'ı */
  _renderGuestHeader(userArea) {
    userArea.innerHTML = `
      <button class="btn-login" id="btn-open-login" aria-label="Giriş yapın">
        <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg> Giriş Yap
      </button>
    `;
    document.getElementById('btn-open-login')
            ?.addEventListener('click', () => this._loginModal.open());
  },

  /**
   * Sayfa üstüne doktor/admin oturumu uyarı banner'ı ekler.
   * Kapatılabilir; "Hekim Paneline Geç" ve
   * "Hasta Olarak Giriş Yap" aksiyonları içerir.
   */
  _renderRoleWarningBanner() {
    if (document.getElementById('role-guard-banner')) return; // Zaten var

    const user     = this._shadowedUser;
    const isDoctor = this._shadowedRole === 'doctor';
    const isAdmin  = this._shadowedRole === 'admin';

    const roleLabelTR  = isDoctor ? 'Hekim' : isAdmin ? 'Yönetici' : this._shadowedRole;
    const panelHref    = isDoctor ? '/doctor' : isAdmin ? '/admin' : '/';
    const panelLabel   = isDoctor ? 'Hekim Paneline Geç' : 'Yönetim Paneline Geç';
    const userName     = `${user.first_name} ${user.last_name}`;

    const banner = document.createElement('div');
    banner.id    = 'role-guard-banner';
    banner.setAttribute('role', 'alert');
    banner.setAttribute('aria-live', 'polite');
    banner.innerHTML = `
      <div class="role-guard-banner" id="role-guard-banner-inner">
        <div class="role-guard-banner__icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
        <div class="role-guard-banner__body">
          <span class="role-guard-banner__title">
            <strong>${userName}</strong> adlı <strong>${roleLabelTR}</strong> oturumunuz açık.
          </span>
          <span class="role-guard-banner__sub">
            Hasta randevu ekranını kullanmak için hasta hesabınızla giriş yapın
            ya da ilgili panele geçin.
          </span>
        </div>
        <div class="role-guard-banner__actions">
          <a  class="role-guard-btn role-guard-btn--panel" href="${panelHref}">
            ${isDoctor ? '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg>' : '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>'} ${panelLabel}
          </a>
          <button class="role-guard-btn role-guard-btn--login" id="role-guard-login-btn">
            <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg> Hasta Girişi Yap
          </button>
          <button class="role-guard-btn role-guard-btn--close" id="role-guard-close-btn"
                  aria-label="Uyarıyı kapat">✕</button>
        </div>
      </div>
    `;

    // Uygulamanın en üstüne yerleştir
    const app = document.getElementById('app') || document.body;
    app.prepend(banner);

    // Kapat düğmesi
    banner.querySelector('#role-guard-close-btn')?.addEventListener('click', () => {
      banner.style.transition = 'opacity 0.3s ease, max-height 0.4s ease';
      banner.style.opacity    = '0';
      banner.style.maxHeight  = '0';
      banner.style.overflow   = 'hidden';
      setTimeout(() => banner.remove(), 400);
    });

    // "Hasta Girişi Yap" — önce mevcut oturumu kapat, sonra modal aç
    banner.querySelector('#role-guard-login-btn')?.addEventListener('click', () => {
      Auth.clearSession();
      Auth._guardActive  = false;
      this._shadowedRole = null;
      this._shadowedUser = null;
      banner.remove();
      this._renderHeader();
      this._loginModal.open();
    });
  },

  /** Giriş başarılı callback */
  onLoginSuccess(user) {
    if (typeof showToast === 'function') {
      showToast(`Hoş geldiniz, ${user.first_name}! 👋`, 'success');
    }
    // Rol bazlı yönlendirme
    if (user.role === 'doctor') {
      setTimeout(() => { window.location.href = '/doctor'; }, 800);
      return;
    }
    if (user.role === 'admin') {
      setTimeout(() => { window.location.href = '/admin'; }, 800);
      return;
    }
    // Hasta başarıyla giriş yaptı
    Auth._guardActive  = false;
    this._shadowedRole = null;
    this._shadowedUser = null;
    document.getElementById('role-guard-banner')?.remove();
    this._renderHeader();
  },

  /** Çıkış yap */
  logout() {
    Auth.clearSession();
    Auth._guardActive  = false;
    this._shadowedRole = null;
    this._shadowedUser = null;
    this._menu = null;
    document.getElementById('role-guard-banner')?.remove();
    this._renderHeader();
    if (typeof showToast === 'function') {
      showToast('Oturumunuz kapatıldı.', 'info');
    }
  },

  /** Step 4 onay ekranındaki hasta bilgisini oturum açmış kullanıcıdan doldur */
  _updateConfirmPatientInfo(user) {
    const nameEl = document.querySelector('#step-4 .summary-value[data-patient-name]');
    const tcEl   = document.querySelector('#step-4 .summary-sub[data-patient-tc]');
    if (nameEl) nameEl.textContent = `${user.first_name} ${user.last_name}`;
    if (tcEl)   tcEl.textContent   = `TC: ${maskTC(user.tc)}`;
  },

  // İç durum
  _shadowedRole: null,
  _shadowedUser: null,
};

/* ── Başlat ───────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => AuthUI.init());
