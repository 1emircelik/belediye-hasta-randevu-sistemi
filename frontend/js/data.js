/**
 * data.js — API Servis Katmanı
 * Mock veriler kaldırıldı. Tüm veri gerçek Flask API'den gelir.
 * Base URL: http://localhost:5000/api
 */

const API_BASE = 'http://localhost:5000/api';

/* ═══════════════════════════════════════════════════════════
   AUTH — Oturum Yönetimi
   LocalStorage tabanlı basit token (demo ortamı).
   ═══════════════════════════════════════════════════════════ */
const Auth = {
  _TOKEN_KEY: 'med_token',
  _USER_KEY:  'med_user',

  /** Token kaydet + kullanıcı bilgisini sakla */
  setSession(token, user) {
    localStorage.setItem(this._TOKEN_KEY, token);
    localStorage.setItem(this._USER_KEY,  JSON.stringify(user));
  },

  /** Oturumu sonlandır */
  clearSession() {
    localStorage.removeItem(this._TOKEN_KEY);
    localStorage.removeItem(this._USER_KEY);
  },

  /** Mevcut token'ı döndürür (yoksa null) */
  getToken() {
    return localStorage.getItem(this._TOKEN_KEY);
  },

  /** Mevcut kullanıcı nesnesini döndürür (yoksa null) */
  getUser() {
    try {
      return JSON.parse(localStorage.getItem(this._USER_KEY));
    } catch {
      return null;
    }
  },

  /** Oturum açık mı? */
  isLoggedIn() {
    return !!this.getToken() && !!this.getUser();
  },

  /** Giriş: POST /api/auth/login */
  async login(identity, password) {
    const data = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identity, password }),
    });
    this.setSession(data.token, data.user);
    return data.user;
  },

  /** Çıkış */
  logout() {
    this.clearSession();
  },
};

/* ═══════════════════════════════════════════════════════════
   ORTAK FETCH YARDIMCISI
   ═══════════════════════════════════════════════════════════ */

/**
 * API'ye istek atar. Başarıda `data` alanını döndürür,
 * hata durumunda kullanıcı dostu mesajla Exception fırlatır.
 * Oturum açıksa Authorization header'ı otomatik eklenir.
 */
async function apiFetch(endpoint, options = {}) {
  const url = `${API_BASE}${endpoint}`;

  // Token varsa Authorization header ekle
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  const token   = Auth.getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(url, { headers, ...options });

  let json;
  try {
    json = await response.json();
  } catch {
    throw new Error(`Sunucudan geçersiz yanıt alındı (HTTP ${response.status})`);
  }

  if (!response.ok || !json.success) {
    throw new Error(json.message || `Sunucu hatası: HTTP ${response.status}`);
  }

  return json.data;
}

/* ═══════════════════════════════════════════════════════════
   GENEL API FONKSİYONLARI
   ═══════════════════════════════════════════════════════════ */

/** Tüm aktif klinikleri listeler */
async function fetchClinics() {
  return apiFetch('/clinics');
}

/** Belirli kliniğin doktorlarını listeler */
async function fetchDoctors(clinicId) {
  return apiFetch(`/clinics/${clinicId}/doctors`);
}

/**
 * Doktorun belirli bir tarihteki müsait slotlarını getirir.
 * @returns { date, doctor_id, slots: [{time, status}], available_count, message? }
 */
async function fetchSlots(doctorId, dateStr) {
  return apiFetch(`/doctors/${doctorId}/slots?date=${dateStr}`);
}

/**
 * Yeni randevu oluşturur.
 * @param {{ patient_id, doctor_id, appointment_date, start_time, complaint }} payload
 */
async function createAppointment(payload) {
  return apiFetch('/appointments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/** Sunucu sağlık durumunu kontrol eder */
async function checkHealth() {
  return apiFetch('/health');
}

/* ═══════════════════════════════════════════════════════════
   HASTA (AUTH KORUMAL) API FONKSİYONLARI
   ═══════════════════════════════════════════════════════════ */

/**
 * Giriş yapan hastanın randevularını getirir.
 * @param {'all'|'upcoming'|'past'} filter
 */
async function fetchPatientAppointments(filter = 'all') {
  return apiFetch(`/patient/appointments?filter=${filter}`);
}

/** Giriş yapan hastanın lab sonuçlarını getirir. */
async function fetchLabResults() {
  return apiFetch('/patient/lab-results');
}

/** Giriş yapan hastanın profil bilgilerini getirir. */
async function fetchPatientProfile() {
  return apiFetch('/patient/profile');
}

/** Randevu iptal eder. */
async function cancelAppointment(apptId, reason = 'Kullanıcı tarafından iptal edildi.') {
  return apiFetch(`/appointments/${apptId}/cancel`, {
    method: 'PUT',
    body: JSON.stringify({ reason }),
  });
}

/* ═══════════════════════════════════════════════════════════
   DOKTOR (AUTH KORUMAL) API FONKSİYONLARI
   ═══════════════════════════════════════════════════════════ */

/** Doktorun günlük KPI istatistiklerini getirir. */
async function fetchDoctorDashboard() {
  return apiFetch('/doctor/dashboard');
}

/**
 * Doktorun randevularını getirir.
 * @param {'today'|'upcoming'|'past'|'all'} filter
 */
async function fetchDoctorAppointments(filter = 'today') {
  return apiFetch(`/doctor/appointments?filter=${filter}`);
}

/**
 * Randevu durumunu günceller (doktor tarafı).
 * @param {number} apptId
 * @param {'completed'|'no_show'|'cancelled'} status
 * @param {string} [reason] - Yalnızca cancelled için
 */
async function updateAppointmentStatus(apptId, status, reason = '') {
  return apiFetch(`/doctor/appointments/${apptId}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status, reason }),
  });
}

/**
 * Muayene notu ve teşhis kaydeder.
 * @param {number} apptId
 * @param {string} notes
 * @param {string} [diagnosis]
 */
async function saveExamNote(apptId, notes, diagnosis = '') {
  return apiFetch(`/doctor/appointments/${apptId}/notes`, {
    method: 'POST',
    body: JSON.stringify({ notes, diagnosis }),
  });
}

/** Doktorun haftalık çalışma programını getirir. */
async function fetchDoctorSchedule() {
  return apiFetch('/doctor/schedule');
}

/** Doktorun kendi profil bilgisini getirir. */
async function fetchDoctorProfile() {
  return apiFetch('/doctor/profile');
}

/* ═══════════════════════════════════════════════════════════
   UI METADATA (API'den gelmeyen görsel bilgiler)
   ═══════════════════════════════════════════════════════════ */

const CLINIC_UI_MAP = {
  'Genel Muayene ve Pratisyen Hekimlik':        { icon: '<svg class="icon icon-md" viewBox="0 0 24 24"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg>', iconClass: 'icon-green'  },
  'Ağız ve Diş Sağlığı':                        { icon: '<svg class="icon icon-md" viewBox="0 0 24 24"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27"/></svg>', iconClass: 'icon-blue'   },
  'Kadın Sağlığı ve Aile Planlaması':           { icon: '<svg class="icon icon-md" viewBox="0 0 24 24"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>', iconClass: 'icon-red'    },
  'Diyetisyen ve Sağlıklı Beslenme Danışmanlığı': { icon: '<svg class="icon icon-md" viewBox="0 0 24 24"><path d="M12 20.94c1.5 0 2.75 1.06 4 1.06 3 0 6-8 6-12.22A4.91 4.91 0 0 0 17 5c-2.22 0-4 1.44-5 2-1-.56-2.78-2-5-2a4.9 4.9 0 0 0-5 4.78C2 14 5 22 8 22c1.25 0 2.5-1.06 4-1.06Z"/><path d="M10 2c1 .5 2 2 2 5"/></svg>', iconClass: 'icon-orange' },
  'Psikolojik Danışmanlık ve Rehberlik':        { icon: '<svg class="icon icon-md" viewBox="0 0 24 24"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4"/></svg>', iconClass: 'icon-purple' },
  'Evde Sağlık ve Destek Hizmetleri':           { icon: '<svg class="icon icon-md" viewBox="0 0 24 24"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>', iconClass: 'icon-cyan'   },
};

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg,#f43f5e,#fb7185)',
  'linear-gradient(135deg,#8b5cf6,#a78bfa)',
  'linear-gradient(135deg,#0ea5e9,#38bdf8)',
  'linear-gradient(135deg,#10b981,#34d399)',
  'linear-gradient(135deg,#f59e0b,#fbbf24)',
  'linear-gradient(135deg,#00d4ff,#0099cc)',
  'linear-gradient(135deg,#ec4899,#f472b6)',
  'linear-gradient(135deg,#7c3aed,#a855f7)',
];

function getClinicUI(name) {
  return CLINIC_UI_MAP[name] || { icon: '<svg class="icon icon-md" viewBox="0 0 24 24"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg>', iconClass: 'icon-cyan' };
}

/** İsim → baş harfler + deterministik renk gradyanı */
function getDoctorAvatar(firstName, lastName) {
  const initials = `${(firstName || '?')[0]}${(lastName || '?')[0]}`.toUpperCase();
  const idx = ((firstName || '').charCodeAt(0) + (lastName || '').charCodeAt(0)) % AVATAR_GRADIENTS.length;
  return { initials, gradient: AVATAR_GRADIENTS[idx] };
}
