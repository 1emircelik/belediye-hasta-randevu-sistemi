/**
 * app.js — Randevu Alma Uygulaması (API Entegrasyonlu)
 *
 * Mimari:
 *   AppState    → tek doğruluk kaynağı
 *   StepManager → async wizard geçişi + doğrulama
 *   Renderer    → async DOM render (loading skeleton + hata yönetimi)
 *   UI          → skeleton, toast, loading helpers
 */

'use strict';

/* ════════════════════════════════════════════════
   STATE
   ════════════════════════════════════════════════ */
const AppState = {
  currentStep: 1,
  totalSteps:  4,

  selectedClinic: null,   // API clinic object
  selectedDoctor: null,   // API doctor object (normalised)
  selectedDate:   null,   // 'YYYY-MM-DD'
  selectedTime:   null,   // 'HH:MM'
  complaint:      '',

  // Cache — her adıma geçişte tekrar çekme
  _clinicsCache:  null,
  _doctorsCache:  {},     // { clinicId: [...] }

  reset() {
    this.currentStep    = 1;
    this.selectedClinic = null;
    this.selectedDoctor = null;
    this.selectedDate   = null;
    this.selectedTime   = null;
    this.complaint      = '';
    // Cacheyi koru — tekrar fetch yapmaya gerek yok
  },
};

/* ════════════════════════════════════════════════
   UTILITY
   ════════════════════════════════════════════════ */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T00:00:00');
  const TR_MONTHS = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran',
                     'Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
  const TR_DAYS   = ['Pazar','Pazartesi','Salı','Çarşamba','Perşembe','Cuma','Cumartesi'];
  return `${TR_DAYS[d.getDay()]}, ${d.getDate()} ${TR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function formatRefNo(apptId) {
  return `RND-${Date.now().toString(36).toUpperCase()}-${String(apptId).padStart(4,'0')}`;
}

/* ════════════════════════════════════════════════
   TOAST
   ════════════════════════════════════════════════ */
function showToast(message, type = 'info') {
  const icons = {
    info: '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
    success: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    error: '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    warning: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
  };
  const container = $('#toast-container');
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `
    <span class="toast-icon" style="color: var(--c-${type === 'error' ? 'danger' : type === 'success' ? 'success' : type === 'warning' ? 'warning' : 'info'})">${icons[type] || '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>'}</span>
    <span class="toast-text">${message}</span>
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity   = '0';
    toast.style.transform = 'translateX(20px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

/* ════════════════════════════════════════════════
   LOADING HELPERS
   ════════════════════════════════════════════════ */

/** Kart iskelet yükleyici (grid içine) */
function skeletonCards(count = 3, tall = false) {
  return Array.from({ length: count }, () => `
    <div class="skeleton-card ${tall ? 'skeleton-card--tall' : ''}">
      <div class="skeleton-line skeleton-icon"></div>
      <div class="skeleton-body">
        <div class="skeleton-line skeleton-line--title"></div>
        <div class="skeleton-line skeleton-line--sub"></div>
        <div class="skeleton-line skeleton-line--sub" style="width:55%"></div>
      </div>
    </div>
  `).join('');
}

/** Slot ızgara iskelet */
function skeletonSlots() {
  return `<div class="skeleton-slots">${
    Array.from({ length: 12 }, () => '<div class="skeleton-slot"></div>').join('')
  }</div>`;
}

/** Nav düğmelerini geçici devre dışı bırak */
function setNavDisabled(disabled) {
  const btns = [$('#btn-next'), $('#btn-prev'), $('#btn-confirm')];
  btns.forEach(b => b && (b.disabled = disabled));
}

/* ════════════════════════════════════════════════
   STEP MANAGER
   ════════════════════════════════════════════════ */
const StepManager = {
  canProceed() {
    switch (AppState.currentStep) {
      case 1: return !!AppState.selectedClinic;
      case 2: return !!AppState.selectedDoctor;
      case 3: return !!AppState.selectedDate && !!AppState.selectedTime;
      case 4: return true;
      default: return false;
    }
  },

  async next() {
    if (!this.canProceed()) {
      const msgs = [
        '', 'Lütfen bir poliklinik seçin.',
        'Lütfen bir doktor seçin.',
        'Lütfen tarih ve saat seçin.',
      ];
      showToast(msgs[AppState.currentStep], 'warning');
      return;
    }
    if (AppState.currentStep < AppState.totalSteps) {
      AppState.currentStep++;
      await this.render();
    }
  },

  async prev() {
    if (AppState.currentStep > 1) {
      AppState.currentStep--;
      await this.render();
    }
  },

  async goTo(step) {
    if (step < AppState.currentStep) {
      AppState.currentStep = step;
      await this.render();
    }
  },

  async render() {
    // Step indicator'ı güncelle
    $$('.step-item').forEach((el, i) => {
      const n = i + 1;
      el.classList.toggle('active', n === AppState.currentStep);
      el.classList.toggle('done',   n < AppState.currentStep);
    });

    // Aktif section'ı göster
    $$('.step-section').forEach(el => el.classList.remove('active'));
    const section = $(`#step-${AppState.currentStep}`);
    if (section) {
      section.classList.add('active');
      await Renderer.renderStep(AppState.currentStep);
    }

    // Nav düğmelerini ayarla
    const btnPrev    = $('#btn-prev');
    const btnNext    = $('#btn-next');
    const btnConfirm = $('#btn-confirm');

    btnPrev.style.display    = AppState.currentStep > 1 ? 'inline-flex' : 'none';
    btnNext.style.display    = AppState.currentStep < 4 ? 'inline-flex' : 'none';
    btnConfirm.style.display = AppState.currentStep === 4 ? 'inline-flex' : 'none';

    window.scrollTo({ top: 0, behavior: 'smooth' });
  },
};

/* ════════════════════════════════════════════════
   RENDERER
   ════════════════════════════════════════════════ */
const Renderer = {
  async renderStep(step) {
    switch (step) {
      case 1: await this.renderClinics();  break;
      case 2: await this.renderDoctors();  break;
      case 3: await this.renderDateTime(); break;
      case 4:      this.renderConfirm();  break;
    }
  },

  /* ── Step 1: Klinikler ─────────────────────────────── */
  async renderClinics() {
    const grid = $('#clinic-grid');

    // Skeleton göster
    grid.innerHTML = skeletonCards(6);
    setNavDisabled(true);

    let clinics;
    try {
      // Cache varsa tekrar fetch yapma
      if (AppState._clinicsCache) {
        clinics = AppState._clinicsCache;
      } else {
        clinics = await fetchClinics();
        AppState._clinicsCache = clinics;
      }
    } catch (err) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1">
          <div class="icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
          <p style="color:var(--c-danger)">Poliklinikler yüklenemedi.<br>${err.message}</p>
          <button class="btn btn-ghost" style="margin-top:1rem" onclick="Renderer.renderClinics()">
            <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/></svg> Tekrar Dene
          </button>
        </div>`;
      setNavDisabled(false);
      showToast('Poliklinikler yüklenemedi: ' + err.message, 'error');
      return;
    }

    setNavDisabled(false);

    grid.innerHTML = clinics.map(c => {
      const ui       = getClinicUI(c.name);
      const selected = AppState.selectedClinic?.id === c.id;
      return `
        <div class="clinic-card ${selected ? 'selected' : ''}"
             data-clinic-id="${c.id}" role="button" tabindex="0"
             aria-label="${c.name} polikliniği seç"
             aria-pressed="${selected}">
          <div class="clinic-card-check"><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg></div>
          <div class="clinic-card-icon ${ui.iconClass}">${ui.icon}</div>
          <div class="clinic-card-body">
            <div class="clinic-card-name">${c.name}</div>
            <div class="clinic-card-desc">${c.description || ''}</div>
            <div class="clinic-card-meta">
              <span><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> ${c.doctor_count ?? '—'} Doktor</span>
              ${c.floor ? `<span><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg> ${c.floor}</span>` : ''}
              ${c.phone ? `<span><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg> ${c.phone}</span>` : ''}
            </div>
          </div>
        </div>`;
    }).join('');

    grid.querySelectorAll('.clinic-card').forEach(card => {
      const select = () => {
        const id = parseInt(card.dataset.clinicId);
        const clinic = clinics.find(c => c.id === id);
        AppState.selectedClinic = clinic;
        // Downstream sıfırla
        AppState.selectedDoctor = null;
        AppState.selectedDate   = null;
        AppState.selectedTime   = null;
        delete AppState._doctorsCache[id];   // doktor cache'ini temizle

        grid.querySelectorAll('.clinic-card').forEach(c => {
          const match = parseInt(c.dataset.clinicId) === id;
          c.classList.toggle('selected', match);
          c.setAttribute('aria-pressed', String(match));
        });
        showToast(`${clinic.name} polikliniği seçildi`, 'success');
      };
      card.addEventListener('click', select);
      card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') select(); });
    });
  },

  /* ── Step 2: Doktorlar ─────────────────────────────── */
  async renderDoctors() {
    const grid  = $('#doctor-grid');
    const title = $('#doctor-section-title');

    if (!AppState.selectedClinic) {
      grid.innerHTML = `<div class="empty-state">
        <div class="icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg></div><p>Önce poliklinik seçin</p>
      </div>`;
      return;
    }

    title.textContent = `${AppState.selectedClinic.name} Doktorları`;
    grid.innerHTML = skeletonCards(3, true);
    setNavDisabled(true);

    let doctors;
    const cid = AppState.selectedClinic.id;
    try {
      if (AppState._doctorsCache[cid]) {
        doctors = AppState._doctorsCache[cid];
      } else {
        doctors = await fetchDoctors(cid);
        AppState._doctorsCache[cid] = doctors;
      }
    } catch (err) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1">
          <div class="icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
          <p style="color:var(--c-danger)">Doktorlar yüklenemedi.<br>${err.message}</p>
          <button class="btn btn-ghost" style="margin-top:1rem" onclick="Renderer.renderDoctors()">
            <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/></svg> Tekrar Dene
          </button>
        </div>`;
      setNavDisabled(false);
      showToast('Doktorlar yüklenemedi: ' + err.message, 'error');
      return;
    }

    setNavDisabled(false);

    if (!doctors.length) {
      grid.innerHTML = `<div class="empty-state">
        <div class="icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M16 16s-1.5-2-4-2-4 2-4 2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg></div>
        <p>Bu poliklinikte aktif doktor bulunamadı.</p>
      </div>`;
      return;
    }

    // API alanlarını normalize et ve render et
    grid.innerHTML = doctors.map(d => {
      const { initials, gradient } = getDoctorAvatar(d.first_name, d.last_name);
      const fullName   = `${d.first_name} ${d.last_name}`;
      const isAccepting = d.is_accepting;
      const selected   = AppState.selectedDoctor?.id === d.id;

      return `
        <div class="doctor-card ${selected ? 'selected' : ''}"
             data-doctor-id="${d.id}" role="button" tabindex="0"
             aria-label="${d.title} ${fullName} seç"
             ${!isAccepting ? 'data-unavailable="true"' : ''}>
          <div class="doctor-card-check"><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg></div>
          <div class="doctor-card-top">
            <div class="doctor-avatar" style="background:${gradient}">
              ${initials}
              ${isAccepting ? '<div class="doctor-avatar-badge"></div>' : ''}
            </div>
            <div class="doctor-info">
              <div class="doctor-title">${d.title}</div>
              <div class="doctor-name">${fullName}</div>
              <div class="doctor-spec">${d.specialization}</div>
            </div>
          </div>
          <div class="doctor-stats">
            <div class="doctor-stat"><svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> ${d.appointment_duration} dk/randevu</div>
            <div class="doctor-stat">${d.clinic_name || ''}</div>
            ${isAccepting
              ? `<span class="badge badge-success badge-dot" style="margin-left:auto">Müsait</span>`
              : `<span class="badge" style="background:rgba(244,63,94,.12);color:#f43f5e;
                          border-color:rgba(244,63,94,.25);margin-left:auto">Randevu Kapalı</span>`
            }
          </div>
        </div>`;
    }).join('');

    grid.querySelectorAll('.doctor-card').forEach(card => {
      const select = () => {
        const id  = parseInt(card.dataset.doctorId);
        const doc = doctors.find(d => d.id === id);
        if (!doc.is_accepting) {
          showToast('Bu doktor şu an randevu kabul etmiyor.', 'warning');
          return;
        }
        // Normalize edilmiş doctor nesnesini sakla
        AppState.selectedDoctor = {
          ...doc,
          name: `${doc.first_name} ${doc.last_name}`,
          spec: doc.specialization,
          isAvailable: doc.is_accepting,
        };
        AppState.selectedDate = null;
        AppState.selectedTime = null;

        grid.querySelectorAll('.doctor-card').forEach(c =>
          c.classList.toggle('selected', parseInt(c.dataset.doctorId) === id)
        );
        showToast(`${doc.title} ${doc.first_name} ${doc.last_name} seçildi`, 'success');
      };
      card.addEventListener('click', select);
      card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') select(); });
    });
  },

  /* ── Step 3: Tarih & Saat ──────────────────────────── */
  _calendar: null,

  async renderDateTime() {
    const calContainer  = $('#calendar-container');
    const timeContainer = $('#time-container');

    // Takvim her zaman sync oluşturulur
    this._calendar = new AppointmentCalendar(calContainer, async (dateStr) => {
      AppState.selectedDate = dateStr;
      AppState.selectedTime = null;
      await this._renderTimeSlots(timeContainer, dateStr);
    });

    if (AppState.selectedDate) {
      this._calendar.setSelected(AppState.selectedDate);
      await this._renderTimeSlots(timeContainer, AppState.selectedDate);
    } else {
      timeContainer.innerHTML = `
        <div class="time-no-date">
          <div class="icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg></div>
          <p>Randevu saatlerini görmek için<br>lütfen tarih seçin</p>
        </div>`;
    }
  },

  async _renderTimeSlots(container, dateStr) {
    // Skeleton göster
    container.innerHTML = skeletonSlots();

    let slotData;
    try {
      slotData = await fetchSlots(AppState.selectedDoctor.id, dateStr);
    } catch (err) {
      container.innerHTML = `
        <div class="time-no-date">
          <div class="icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
          <p style="color:var(--c-danger)">Slotlar yüklenemedi.<br>${err.message}</p>
        </div>`;
      showToast('Slotlar yüklenemedi: ' + err.message, 'error');
      return;
    }

    // Doktor bu gün çalışmıyor mu?
    if (!slotData.slots || slotData.slots.length === 0) {
      container.innerHTML = `
        <div class="time-no-date">
          <div class="icon"><svg class="icon icon-2xl" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M16 16s-1.5-2-4-2-4 2-4 2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg></div>
          <p>${slotData.message || 'Bu tarihte müsait slot bulunamadı.'}</p>
        </div>`;
      return;
    }

    // Slotları sabah / öğleden sonra olarak böl
    const morning   = slotData.slots.filter(s => s.time < '12:00');
    const afternoon = slotData.slots.filter(s => s.time >= '13:00');

    const slotHTML = (slots, label) => {
      if (!slots.length) return `<p style="color:var(--c-text-3);font-size:.8rem;padding:.5rem 0">${label} saatinde müsait slot yok.</p>`;
      return `
        <div class="time-slots-grid" role="group" aria-label="${label} randevuları">
          ${slots.map(s => {
            const taken    = s.status === 'taken';
            const selected = AppState.selectedTime === s.time;
            let cls = 'time-slot';
            if (taken)    cls += ' taken';
            if (selected) cls += ' selected';
            return `<button class="${cls}" data-time="${s.time}"
                      ${taken ? 'disabled aria-disabled="true"' : ''}
                      aria-label="${s.time} ${taken ? '(dolu)' : selected ? '(seçildi)' : '(müsait)'}">
                      ${s.time}${taken ? ' <svg class="icon icon-sm" viewBox="0 0 24 24"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>' : ''}
                    </button>`;
          }).join('')}
        </div>`;
    };

    container.innerHTML = `
      <div class="time-tabs" role="tablist">
        <div class="time-tab active" role="tab" aria-selected="true"
             data-period="morning" id="tab-morning">
          <svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg> Sabah
          <span class="time-tab-count">${morning.filter(s=>s.status==='available').length}</span>
        </div>
        <div class="time-tab" role="tab" aria-selected="false"
             data-period="afternoon" id="tab-afternoon">
          <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M12 2v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="M2 12h2"/><path d="m19.07 4.93-1.41 1.41"/><circle cx="12" cy="12" r="4"/><path d="M22 22H7.2a4.4 4.4 0 0 1-4-4.8 4.7 4.7 0 0 1 5-4.2c.4 0 .7.1 1.1.2.6-2.5 2.7-4.3 5.3-4.3 2.8 0 5 2.3 5 5 0 .4-.1.7-.2 1.1a3 3 0 0 1 2.6 3Z"/></svg> Öğleden Sonra
          <span class="time-tab-count">${afternoon.filter(s=>s.status==='available').length}</span>
        </div>
      </div>

      <div class="time-slots-wrap active" id="slots-morning"
           role="tabpanel" aria-labelledby="tab-morning">
        ${slotHTML(morning, 'Sabah')}
      </div>

      <div class="time-slots-wrap" id="slots-afternoon"
           role="tabpanel" aria-labelledby="tab-afternoon">
        ${slotHTML(afternoon, 'Öğleden sonra')}
      </div>
    `;

    // Tab geçişleri
    container.querySelectorAll('.time-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        container.querySelectorAll('.time-tab').forEach(t => {
          t.classList.remove('active');
          t.setAttribute('aria-selected', 'false');
        });
        container.querySelectorAll('.time-slots-wrap').forEach(w => w.classList.remove('active'));
        tab.classList.add('active');
        tab.setAttribute('aria-selected', 'true');
        $(`#slots-${tab.dataset.period}`, container).classList.add('active');
      });
    });

    // Slot seçimi
    container.querySelectorAll('.time-slot:not(.taken)').forEach(btn => {
      btn.addEventListener('click', () => {
        AppState.selectedTime = btn.dataset.time;
        container.querySelectorAll('.time-slot').forEach(b =>
          b.classList.toggle('selected', b.dataset.time === AppState.selectedTime)
        );
        showToast(`${AppState.selectedTime} saati seçildi`, 'success');
      });
    });
  },

  /* ── Step 4: Onay ──────────────────────────────────── */
  renderConfirm() {
    const { selectedClinic: clinic, selectedDoctor: doc,
            selectedDate: date, selectedTime: time } = AppState;

    const set = (id, val) => { const el = $(`#${id}`); if (el) el.textContent = val; };

    set('confirm-clinic', clinic?.name || '—');
    set('confirm-doctor', doc ? `${doc.title} ${doc.name}` : '—');
    set('confirm-date',   formatDate(date));
    set('confirm-time',   time ? `${time} — ${doc?.spec || ''}` : '—');

    // Hasta bilgisini Auth'dan doldur
    if (typeof Auth !== 'undefined' && Auth.isLoggedIn()) {
      const user    = Auth.getUser();
      const nameEl  = document.querySelector('#step-4 .summary-value[data-patient-name]');
      const tcEl    = document.querySelector('#step-4 .summary-sub[data-patient-tc]');
      if (nameEl) nameEl.textContent = `${user.first_name} ${user.last_name}`;
      if (tcEl) {
        const tc = user.tc || '';
        tcEl.textContent = tc ? `TC: ${tc.slice(0,3)} *** *** ${tc.slice(-2)}` : '';
      }
    }
  },
};

/* ════════════════════════════════════════════════
   CONFIRM ACTION — Gerçek API Çağrısı
   ════════════════════════════════════════════════ */
async function handleConfirm() {
  // Giriş kontrolü
  if (!Auth.isLoggedIn()) {
    showToast('Randevu almak için önce giriş yapmalısınız.', 'warning');
    // Login modal aç (app.js yüklendikten sonra AuthUI kullanılabilir)
    if (typeof AuthUI !== 'undefined') {
      AuthUI._loginModal.open();
    }
    const btn = $('#btn-confirm');
    btn.disabled    = false;
    btn.innerHTML = '<svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> Randevuyu Onayla';
    return;
  }

  const btn = $('#btn-confirm');
  btn.disabled    = true;
  btn.textContent = '⏳ İşleniyor…';

  const { selectedDoctor: doc, selectedDate, selectedTime, complaint } = AppState;
  const currentUser = Auth.getUser();

  try {
    const result = await createAppointment({
      patient_id:       currentUser.id,
      doctor_id:        doc.id,
      appointment_date: selectedDate,
      start_time:       selectedTime,
      complaint:        complaint || '',
    });

    // Başarı: sunucudan dönen ID ile ref numarası oluştur
    showSuccessScreen(formatRefNo(result.id));

  } catch (err) {
    showToast(err.message || 'Randevu oluşturulamadı.', 'error');
    btn.disabled    = false;
    btn.textContent = '🎉 Randevuyu Onayla';
  }
}

function showSuccessScreen(refNo) {
  $('#wizard-container').style.display   = 'none';
  $('#step-nav-container').style.display = 'none';

  const screen = $('#success-screen');
  screen.classList.add('active');
  $('#success-ref-no').textContent = refNo;

  const { selectedDoctor: doc, selectedDate, selectedTime } = AppState;
  $('#success-detail').textContent =
    `${doc?.title} ${doc?.name} ile ${formatDate(selectedDate)} günü saat ${selectedTime} randevunuz onaylandı.`;
}

/* ════════════════════════════════════════════════
   API DURUM BANNER
   ════════════════════════════════════════════════ */
async function checkApiStatus() {
  try {
    const health = await checkHealth();
    if (health.database !== 'connected') {
      showToast('Veritabanı bağlantısı zayıf, bazı özellikler çalışmayabilir.', 'warning');
    }
  } catch {
    // Sunucu kapalı — banner göster
    const banner = document.createElement('div');
    banner.id        = 'api-error-banner';
    banner.innerHTML = `
      <div style="position:fixed;top:70px;left:50%;transform:translateX(-50%);
                  z-index:9998;background:rgba(244,63,94,.15);border:1px solid #f43f5e;
                  border-radius:10px;padding:.75rem 1.5rem;font-size:.85rem;
                  color:#f43f5e;display:flex;align-items:center;gap:.5rem;
                  backdrop-filter:blur(12px)">
        <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> <strong>API sunucusu</strong> erişilemiyor — <code>py server.py</code> komutunu çalıştırın.
      </div>`;
    document.body.appendChild(banner);
  }
}

/* ════════════════════════════════════════════════
   INIT
   ════════════════════════════════════════════════ */
async function initApp() {
  // API durumunu kontrol et
  await checkApiStatus();

  // Step indicator tıklamaları (yalnızca geri)
  $$('.step-item').forEach((el, i) => {
    el.addEventListener('click', async () => {
      const step = i + 1;
      if (step < AppState.currentStep) await StepManager.goTo(step);
    });
    el.style.cursor = 'pointer';
  });

  // Nav butonları
  $('#btn-next').addEventListener('click',    () => StepManager.next());
  $('#btn-prev').addEventListener('click',    () => StepManager.prev());
  $('#btn-confirm').addEventListener('click', handleConfirm);

  // Yeni randevu
  $('#btn-new-appointment')?.addEventListener('click', async () => {
    AppState.reset();
    $('#wizard-container').style.display   = '';
    $('#step-nav-container').style.display = '';
    $('#success-screen').classList.remove('active');
    await StepManager.render();
  });

  // Şikayet alanı
  document.getElementById('complaint-input')?.addEventListener('input', function() {
    AppState.complaint = this.value;
  });

  // İlk render
  await StepManager.render();
}

document.addEventListener('DOMContentLoaded', initApp);
