"""
server.py
─────────
Flask REST API sunucusu — Hasta Randevu Sistemi

Çalıştırma:
    python server.py

Endpointler:
    GET  /api/health                             → Sunucu & DB durumu
    POST /api/auth/login                         → Hasta/Doktor/Admin girişi
    GET  /api/clinics                            → Tüm aktif poliklinikler
    GET  /api/clinics/<id>/doctors               → Pokliniğin doktorları
    GET  /api/doctors/<id>/slots?date=...        → Doktorun müsait slotları
    GET  /api/patients/<id>                      → Hasta detayı
    POST /api/patients                           → Yeni hasta kaydı
    GET  /api/appointments?patient_id=...        → Hasta randevuları
    POST /api/appointments                       → Yeni randevu
    PUT  /api/appointments/<id>/cancel           → Randevu iptali
    GET  /api/patient/appointments               → Giriş yapan hastanın randevuları
    GET  /api/patient/lab-results                → Giriş yapan hastanın lab sonuçları
    GET  /api/patient/profile                    → Giriş yapan hastanın profili
    --- DOKTOR PANELİ ---
    GET  /api/doctor/dashboard                   → Doktor KPI istatistikleri
    GET  /api/doctor/appointments?filter=        → Doktorun hasta listesi
    PUT  /api/doctor/appointments/<id>/status    → Randevu durumu güncelle
    POST /api/doctor/appointments/<id>/notes     → Muayene notu ekle
    GET  /api/doctor/schedule                    → Haftalık çalışma programı
    GET  /api/doctor/profile                     → Doktorun kendi profil bilgisi
    --- ADMİN PANELİ (admin_required) ---
    GET  /api/admin/stats                        → Sistem metrikleri
    GET  /api/admin/doctors                      → Tüm doktorlar listesi
    POST /api/admin/doctors                      → Yeni doktor ekle
    PUT  /api/admin/doctors/<id>                 → Doktor güncelle / pasife al
    GET  /api/admin/clinics                      → Tüm klinikler
    POST /api/admin/clinics                      → Yeni klinik ekle
    PUT  /api/admin/clinics/<id>                 → Klinik güncelle
    GET  /api/admin/appointments                 → Tüm randevular (filtreli)
    PUT  /api/admin/appointments/<id>/status     → Randevu durumu güncelle (admin)
    GET  /api/admin/users                        → Kullanıcı listesi
    PUT  /api/admin/users/<id>/role              → Kullanıcı rolü güncelle
"""
import logging
import os
import sys
import base64
import json
from datetime import date, datetime, timedelta, time as dt_time
from functools import wraps

import bcrypt
from flask import Flask, jsonify, request, send_from_directory, g
from flask_cors import CORS

# Proje kökünü path'e ekle
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from database.connection import db_pool
from exceptions import (
    DatabaseConnectionError, DuplicateRecordError,
    RecordNotFoundError, DatabaseQueryError,
)
from models.patient import PatientCreateRequest
from services.patient_service import PatientService

# ─── Uygulama ───────────────────────────────────────────────
FRONTEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'frontend')

app = Flask(__name__, static_folder=FRONTEND_DIR, static_url_path='')
CORS(app, resources={r"/api/*": {"origins": "*"}})


@app.get('/')
def serve_landing():
    """Landing / portal seçim ekranını servis eder."""
    return send_from_directory(FRONTEND_DIR, 'landing.html')


@app.get('/patient')
def serve_patient():
    """Hasta portalını servis eder (randevu + profil ekranı)."""
    return send_from_directory(FRONTEND_DIR, 'index.html')


@app.get('/doctor')
def serve_doctor():
    """Doktor portalını servis eder."""
    return send_from_directory(FRONTEND_DIR, 'doctor.html')


@app.get('/admin')
def serve_admin():
    """Admin yönetim panelini servis eder."""
    return send_from_directory(FRONTEND_DIR, 'admin.html')

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s  %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("server")

patient_service = PatientService()

# ─── Yardımcılar ────────────────────────────────────────────

def ok(data=None, message: str = "OK", status: int = 200):
    return jsonify({"success": True,  "message": message, "data": data}), status

def err(message: str, status: int = 400):
    return jsonify({"success": False, "message": message, "data": None}), status

def row_to_dict(row) -> dict:
    """psycopg2 RealDictRow → JSON-serializable dict."""
    if row is None:
        return {}
    d = dict(row)
    for k, v in d.items():
        if isinstance(v, (date, datetime)):
            d[k] = v.isoformat()
        elif isinstance(v, dt_time):
            d[k] = str(v)[:5]          # 'HH:MM'
    return d

# ─── Hata İşleyiciler ───────────────────────────────────────

@app.errorhandler(404)
def not_found(_):
    return err("Kaynak bulunamadı.", 404)

@app.errorhandler(405)
def method_not_allowed(_):
    return err("Bu metod desteklenmiyor.", 405)

@app.errorhandler(Exception)
def handle_exception(e):
    log.exception("Beklenmeyen hata: %s", e)
    return err("Sunucu hatası. Lütfen daha sonra tekrar deneyin.", 500)

# ─── Token Yardımcıları ──────────────────────────────────

def _make_token(user: dict) -> str:
    """Kullanıcı bilgilerini base64 ile encode eder (demo token)."""
    payload = {
        "id":         user["id"],
        "first_name": user["first_name"],
        "last_name":  user["last_name"],
        "email":      user["email"],
        "tc":         user["tc_identity_no"],
        "role":       user["role"],
    }
    return base64.b64encode(json.dumps(payload).encode()).decode()


def _decode_token(token: str) -> dict | None:
    """Token'dan payload'u çözer. Geçersizse None döndürür."""
    try:
        return json.loads(base64.b64decode(token.encode()).decode())
    except Exception:
        return None


def token_required(f):
    """Genel token doğrulama dekoratörü (hasta ve doktor). g.user_id + g.user_info yazar."""
    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return err("Kimlik doğrulama gereklidir.", 401)
        token = auth_header[len("Bearer "):].strip()
        payload = _decode_token(token)
        if not payload or payload.get("role") not in ("patient", "doctor", "admin"):
            return err("Geçersiz veya süresi dolmuş token.", 401)
        g.user_id   = payload["id"]
        g.user_info = payload
        return f(*args, **kwargs)
    return decorated


def patient_required(f):
    """Sadece 'patient' rolüne izin verir."""
    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return err("Kimlik doğrulama gereklidir.", 401)
        token = auth_header[len("Bearer "):].strip()
        payload = _decode_token(token)
        if not payload or payload.get("role") != "patient":
            return err("Bu işlem yalnızca hasta hesaplarına açıktır.", 403)
        g.user_id   = payload["id"]
        g.user_info = payload
        return f(*args, **kwargs)
    return decorated


def doctor_required(f):
    """Sadece 'doctor' rolüne izin verir; g.doctor_id'yi doctors tablosundan çeker."""
    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return err("Kimlik doğrulama gereklidir.", 401)
        token = auth_header[len("Bearer "):].strip()
        payload = _decode_token(token)
        if not payload or payload.get("role") != "doctor":
            return err("Bu işlem yalnızca doktor hesaplarına açıktır.", 403)
        # doctors tablosundan doctor_id, title, specialization çek
        with db_pool.get_cursor(commit=False) as cur:
            cur.execute(
                "SELECT id, title, specialization, clinic_id FROM doctors WHERE user_id = %s",
                (payload["id"],)
            )
            doc = cur.fetchone()
        if not doc:
            return err("Doktor kaydı bulunamadı.", 403)
        g.user_id       = payload["id"]
        g.user_info     = payload
        g.doctor_id     = doc["id"]
        g.doctor_title  = doc["title"]
        g.doctor_spec   = doc["specialization"]
        g.doctor_clinic = doc["clinic_id"]
        return f(*args, **kwargs)
    return decorated


def admin_required(f):
    """Sadece 'admin' rolüne izin verir."""
    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return err("Kimlik doğrulama gereklidir.", 401)
        token = auth_header[len("Bearer "):].strip()
        payload = _decode_token(token)
        if not payload or payload.get("role") != "admin":
            return err("Bu işlem yalnızca yönetici hesaplarına açıktır.", 403)
        g.user_id   = payload["id"]
        g.user_info = payload
        return f(*args, **kwargs)
    return decorated


# ══════════════════════════════════════════════════════════════
# ENDPOINTS
# ══════════════════════════════════════════════════════════════

# ─── Health Check ──────────────────────────────────────────
@app.get("/api/health")
def health():
    db_ok = db_pool.health_check()
    return ok({
        "server": "running",
        "database": "connected" if db_ok else "disconnected",
        "timestamp": datetime.utcnow().isoformat() + "Z",
    }, status=200 if db_ok else 503)

# ─── Authentication ─────────────────────────────────
@app.post("/api/auth/login")
def login():
    """
    Hasta veya doktor girişi.
    Body: { "identity": "<TC veya e-posta>", "password": "<şifre>", "role": "patient|doctor" }
    role belirtilmezse her iki rol de denenir (önce patient, sonra doctor).
    """
    body     = request.get_json(silent=True) or {}
    identity = body.get("identity", "").strip()
    password = body.get("password", "")
    role_hint = body.get("role", "").strip()  # isteğe bağlı

    if not identity or not password:
        return err("Kimlik ve şifre zorunludur.")

    # Rol filtresi: belirtilmişse sadece o rol; belirtilmemişse patient + doctor
    allowed_roles = [role_hint] if role_hint in ("patient", "doctor", "admin") \
                    else ["patient", "doctor", "admin"]
    role_sql = "(" + ", ".join(["'" + r + "'" for r in allowed_roles]) + ")"

    with db_pool.get_cursor(commit=False) as cur:
        cur.execute(f"""
            SELECT id, tc_identity_no, first_name, last_name, email,
                   phone, password_hash, role, is_active, date_of_birth, gender
            FROM   users
            WHERE  (tc_identity_no = %s OR email = %s)
              AND  role IN {role_sql}
            LIMIT 1
        """, (identity, identity))
        user = cur.fetchone()

    if not user:
        return err("Kullanıcı bulunamadı veya giriş yetkisi yok.", 401)

    if not user["is_active"]:
        return err("Hesabınız devre dışı bırakılmış.", 403)

    # Şifre doğrulama — bcrypt
    try:
        pw_ok = bcrypt.checkpw(password.encode("utf-8"),
                                user["password_hash"].encode("utf-8"))
    except Exception:
        pw_ok = False

    if not pw_ok:
        return err("Şifre hatalı.", 401)

    user_dict = row_to_dict(user)
    token     = _make_token(user_dict)

    # Doktor ise ek bilgileri döndür
    extra = {}
    if user_dict["role"] == "doctor":
        with db_pool.get_cursor(commit=False) as cur:
            cur.execute("""
                SELECT d.id, d.title, d.specialization, c.name AS clinic_name
                FROM   doctors d
                JOIN   clinics c ON c.id = d.clinic_id
                WHERE  d.user_id = %s
            """, (user_dict["id"],))
            doc = cur.fetchone()
        if doc:
            extra = {
                "doctor_id":    doc["id"],
                "title":        doc["title"],
                "specialization": doc["specialization"],
                "clinic_name":  doc["clinic_name"],
            }

    return ok({
        "token": token,
        "user": {
            "id":         user_dict["id"],
            "first_name": user_dict["first_name"],
            "last_name":  user_dict["last_name"],
            "email":      user_dict["email"],
            "tc":         user_dict["tc_identity_no"],
            "role":       user_dict["role"],
            **extra,
        },
    }, "Giriş başarılı.")

# ─── Clinics ───────────────────────────────────────────────
@app.get("/api/clinics")
def get_clinics():
    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("""
            SELECT c.id, c.name, c.description, c.floor, c.phone,
                   COUNT(d.id) AS doctor_count
            FROM   clinics c
            LEFT JOIN doctors d ON d.clinic_id = c.id AND d.is_accepting = TRUE
            WHERE  c.is_active = TRUE
            GROUP  BY c.id
            ORDER  BY c.name
        """)
        rows = [row_to_dict(r) for r in cur.fetchall()]
    return ok(rows)

@app.get("/api/clinics/<int:clinic_id>")
def get_clinic(clinic_id: int):
    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("SELECT * FROM clinics WHERE id=%s AND is_active=TRUE", (clinic_id,))
        row = cur.fetchone()
    if not row:
        return err("Klinik bulunamadı.", 404)
    return ok(row_to_dict(row))

# ─── Doctors ───────────────────────────────────────────────
@app.get("/api/clinics/<int:clinic_id>/doctors")
def get_clinic_doctors(clinic_id: int):
    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("""
            SELECT d.id, d.title, d.specialization, d.appointment_duration, d.is_accepting,
                   u.first_name, u.last_name,
                   c.name AS clinic_name
            FROM   doctors d
            JOIN   users   u ON u.id = d.user_id
            JOIN   clinics c ON c.id = d.clinic_id
            WHERE  d.clinic_id = %s
            ORDER  BY u.last_name, u.first_name
        """, (clinic_id,))
        rows = [row_to_dict(r) for r in cur.fetchall()]
    return ok(rows)

@app.get("/api/doctors/<int:doctor_id>")
def get_doctor(doctor_id: int):
    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("""
            SELECT d.id, d.title, d.specialization, d.appointment_duration,
                   d.biography, d.is_accepting,
                   u.first_name, u.last_name,
                   c.name AS clinic_name, c.floor
            FROM   doctors d
            JOIN   users   u ON u.id = d.user_id
            JOIN   clinics c ON c.id = d.clinic_id
            WHERE  d.id = %s
        """, (doctor_id,))
        row = cur.fetchone()
    if not row:
        return err("Doktor bulunamadı.", 404)
    return ok(row_to_dict(row))

# ─── Available Slots ───────────────────────────────────────
@app.get("/api/doctors/<int:doctor_id>/slots")
def get_available_slots(doctor_id: int):
    """
    Belirli bir doktor ve tarihe ait müsait slotları döndürür.
    Query: ?date=YYYY-MM-DD
    """
    date_str = request.args.get("date")
    if not date_str:
        return err("'date' parametresi zorunludur (YYYY-MM-DD).")

    try:
        appt_date = date.fromisoformat(date_str)
    except ValueError:
        return err("Geçersiz tarih formatı. YYYY-MM-DD kullanın.")

    if appt_date < date.today():
        return err("Geçmiş tarih için slot sorgulanamaz.")

    # Haftanın günü (0=Pazar…6=Cumartesi) → Türkçe: 0=Pazar
    day_of_week = appt_date.weekday()   # 0=Mon…6=Sun
    # DB'de: 0=Sun,1=Mon,…,6=Sat → dönüşüm
    db_day = (day_of_week + 1) % 7

    with db_pool.get_cursor(commit=False) as cur:
        # Doktor bu gün çalışıyor mu?
        cur.execute("""
            SELECT start_time, end_time, d.appointment_duration
            FROM   doctor_schedules ds
            JOIN   doctors d ON d.id = ds.doctor_id
            WHERE  ds.doctor_id=%s AND ds.day_of_week=%s AND ds.is_active=TRUE
        """, (doctor_id, db_day))
        schedule = cur.fetchone()

        if not schedule:
            return ok({"date": date_str, "slots": [], "message": "Doktor bu gün çalışmıyor."})

        # Dolu slotları getir
        cur.execute("""
            SELECT start_time FROM appointments
            WHERE  doctor_id=%s AND appointment_date=%s
              AND  status NOT IN ('cancelled', 'no_show')
        """, (doctor_id, appt_date))
        taken = {str(r["start_time"])[:5] for r in cur.fetchall()}

    # Slot üret
    start   = schedule["start_time"]
    end     = schedule["end_time"]
    dur_min = schedule["appointment_duration"]

    slots = []
    current = datetime.combine(appt_date, start)
    end_dt  = datetime.combine(appt_date, end)

    # Öğle arası 12:00-13:00
    LUNCH_START = dt_time(12, 0)
    LUNCH_END   = dt_time(13, 0)

    while current + timedelta(minutes=dur_min) <= end_dt:
        t = current.time()
        if not (LUNCH_START <= t < LUNCH_END):
            t_str = t.strftime("%H:%M")
            slots.append({
                "time":   t_str,
                "status": "taken" if t_str in taken else "available",
            })
        current += timedelta(minutes=dur_min)

    available_count = sum(1 for s in slots if s["status"] == "available")
    return ok({
        "date":            date_str,
        "doctor_id":       doctor_id,
        "slots":           slots,
        "available_count": available_count,
    })

# ─── Patients ──────────────────────────────────────────────
@app.get("/api/patients/<int:patient_id>")
def get_patient(patient_id: int):
    try:
        p = patient_service.get_patient(patient_id)
        return ok(p.model_dump(mode="json"))
    except RecordNotFoundError as e:
        return err(str(e), 404)

@app.post("/api/patients")
def create_patient():
    body = request.get_json(silent=True)
    if not body:
        return err("JSON gövdesi gereklidir.")
    try:
        req = PatientCreateRequest(**body)
        p   = patient_service.register_patient(req)
        return ok(p.model_dump(mode="json"), "Hasta kaydı oluşturuldu.", 201)
    except DuplicateRecordError as e:
        return err(str(e), 409)
    except Exception as e:
        return err(str(e))

# ─── Appointments ──────────────────────────────────────────
@app.get("/api/appointments")
def list_appointments():
    """
    Randevuları listeler.
    Query params: patient_id, doctor_id, date, status
    """
    patient_id = request.args.get("patient_id", type=int)
    doctor_id  = request.args.get("doctor_id",  type=int)
    appt_date  = request.args.get("date")
    status     = request.args.get("status")

    conditions = []
    params: list = []

    if patient_id:
        conditions.append("a.patient_id = %s"); params.append(patient_id)
    if doctor_id:
        conditions.append("a.doctor_id  = %s"); params.append(doctor_id)
    if appt_date:
        conditions.append("a.appointment_date = %s"); params.append(appt_date)
    if status:
        conditions.append("a.status = %s"); params.append(status)

    where = ("WHERE " + " AND ".join(conditions)) if conditions else ""

    with db_pool.get_cursor(commit=False) as cur:
        cur.execute(f"""
            SELECT
                a.id, a.appointment_date, a.start_time, a.end_time, a.status,
                a.complaint, a.notes, a.created_at,
                u.first_name  AS patient_first, u.last_name AS patient_last,
                doc.title     AS doctor_title,
                du.first_name AS doctor_first,  du.last_name AS doctor_last,
                c.name        AS clinic_name
            FROM   appointments a
            JOIN   users    u   ON u.id   = a.patient_id
            JOIN   doctors  doc ON doc.id = a.doctor_id
            JOIN   users    du  ON du.id  = doc.user_id
            JOIN   clinics  c   ON c.id   = a.clinic_id
            {where}
            ORDER  BY a.appointment_date DESC, a.start_time DESC
        """, params)
        rows = [row_to_dict(r) for r in cur.fetchall()]
    return ok(rows)

@app.post("/api/appointments")
def create_appointment():
    """
    Yeni randevu oluşturur.
    Body: { patient_id, doctor_id, appointment_date, start_time, complaint? }
    """
    body = request.get_json(silent=True) or {}

    required = ["patient_id", "doctor_id", "appointment_date", "start_time"]
    missing  = [f for f in required if not body.get(f)]
    if missing:
        return err(f"Eksik alanlar: {', '.join(missing)}")

    try:
        appt_date = date.fromisoformat(body["appointment_date"])
    except ValueError:
        return err("Geçersiz appointment_date. YYYY-MM-DD kullanın.")

    if appt_date < date.today():
        return err("Geçmiş tarih için randevu alınamaz.")

    try:
        with db_pool.get_cursor(commit=False) as cur:
            # Doktor bilgisi
            cur.execute(
                "SELECT id, clinic_id, appointment_duration FROM doctors WHERE id=%s AND is_accepting=TRUE",
                (body["doctor_id"],)
            )
            doctor = cur.fetchone()
        if not doctor:
            return err("Doktor bulunamadı veya randevu kabul etmiyor.", 404)

        start_str  = body["start_time"]
        start_time = datetime.strptime(start_str, "%H:%M").time()
        end_time   = (
            datetime.combine(appt_date, start_time)
            + timedelta(minutes=doctor["appointment_duration"])
        ).time()

        with db_pool.get_cursor() as cur:
            cur.execute("""
                INSERT INTO appointments
                    (patient_id, doctor_id, clinic_id,
                     appointment_date, start_time, end_time,
                     status, complaint)
                VALUES (%s, %s, %s, %s, %s, %s, 'confirmed', %s)
                RETURNING id, appointment_date, start_time, end_time, status
            """, (
                body["patient_id"],
                doctor["id"],
                doctor["clinic_id"],
                appt_date,
                start_time,
                end_time,
                body.get("complaint", ""),
            ))
            new_appt = row_to_dict(cur.fetchone())

        return ok(new_appt, "Randevu başarıyla oluşturuldu.", 201)

    except Exception as e:
        if "uq_doctor_slot" in str(e) or "unique" in str(e).lower():
            return err("Bu saat dilimi dolu. Lütfen başka bir saat seçin.", 409)
        log.exception("Randevu oluşturma hatası")
        return err(str(e))

@app.put("/api/appointments/<int:appt_id>/cancel")
def cancel_appointment(appt_id: int):
    """Randevuyu iptal eder."""
    body   = request.get_json(silent=True) or {}
    reason = body.get("reason", "Kullanıcı tarafından iptal edildi.")

    with db_pool.get_cursor() as cur:
        cur.execute("""
            UPDATE appointments
            SET    status = 'cancelled',
                   cancellation_reason = %s,
                   cancelled_at = NOW()
            WHERE  id = %s
              AND  status NOT IN ('cancelled', 'completed')
            RETURNING id, status
        """, (reason, appt_id))
        row = cur.fetchone()

    if not row:
        return err("Randevu bulunamadı veya zaten iptal edilmiş.", 404)
    return ok(row_to_dict(row), "Randevu iptal edildi.")

# ─── Patient (Auth Korumalı) ──────────────────────────

@app.get("/api/patient/appointments")
@token_required
def patient_appointments():
    """
    Giriş yapan hstanın randevularını döndürür.
    Query: ?filter=upcoming|past|all  (varsayılan: all)
    """
    filter_type = request.args.get("filter", "all")
    patient_id  = g.user_id

    with db_pool.get_cursor(commit=False) as cur:
        base_q = """
            SELECT
                a.id, a.appointment_date, a.start_time, a.end_time, a.status,
                a.complaint, a.cancellation_reason, a.cancelled_at, a.created_at,
                d.title      AS doctor_title,
                du.first_name AS doctor_first,
                du.last_name  AS doctor_last,
                d.specialization AS doctor_spec,
                c.name        AS clinic_name,
                c.floor       AS clinic_floor
            FROM   appointments a
            JOIN   doctors  d  ON d.id  = a.doctor_id
            JOIN   users    du ON du.id = d.user_id
            JOIN   clinics  c  ON c.id  = a.clinic_id
            WHERE  a.patient_id = %s
        """
        params = [patient_id]

        if filter_type == "upcoming":
            base_q += " AND a.appointment_date >= CURRENT_DATE AND a.status NOT IN ('cancelled','completed')"
        elif filter_type == "past":
            base_q += " AND (a.appointment_date < CURRENT_DATE OR a.status IN ('completed','cancelled'))"

        base_q += " ORDER BY a.appointment_date DESC, a.start_time DESC"

        cur.execute(base_q, params)
        rows = [row_to_dict(r) for r in cur.fetchall()]

    return ok(rows)


@app.get("/api/patient/lab-results")
@token_required
def patient_lab_results():
    """Giriş yapan hstanın lab sonuçlarını döndürür."""
    patient_id = g.user_id
    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("""
            SELECT id, test_name, test_date, result_value, unit,
                   ref_low, ref_high, status, notes, created_at
            FROM   lab_results
            WHERE  patient_id = %s
            ORDER  BY test_date DESC, id DESC
        """, (patient_id,))
        rows = [row_to_dict(r) for r in cur.fetchall()]
    return ok(rows)


@app.get("/api/patient/profile")
@token_required
def patient_profile():
    """Giriş yapan hstanın profil bilgilerini döndürür."""
    patient_id = g.user_id
    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("""
            SELECT id, tc_identity_no, first_name, last_name, email,
                   phone, date_of_birth, gender, address, created_at
            FROM   users
            WHERE  id = %s AND role = 'patient' AND is_active = TRUE
        """, (patient_id,))
        row = cur.fetchone()
    if not row:
        return err("Kullanıcı bulunamadı.", 404)
    return ok(row_to_dict(row))

# ══════════════════════════════════════════════════════════════
# DOKTOR PANELİ (Auth Korumalı — doctor_required)
# ══════════════════════════════════════════════════════════════

@app.get("/api/doctor/dashboard")
@doctor_required
def doctor_dashboard():
    """
    Giriş yapan doktorun günlük KPI istatistiklerini döndürür.
    Response: { today_total, pending, completed, cancelled, no_show, next_patient }
    """
    doctor_id = g.doctor_id
    today = date.today()

    with db_pool.get_cursor(commit=False) as cur:
        # Bugünkü randevu sayıları
        cur.execute("""
            SELECT
                COUNT(*)                                                   AS today_total,
                COUNT(*) FILTER (WHERE status IN ('pending','confirmed'))  AS pending,
                COUNT(*) FILTER (WHERE status = 'completed')               AS completed,
                COUNT(*) FILTER (WHERE status = 'cancelled')               AS cancelled,
                COUNT(*) FILTER (WHERE status = 'no_show')                 AS no_show
            FROM appointments
            WHERE doctor_id = %s AND appointment_date = %s
        """, (doctor_id, today))
        stats = row_to_dict(cur.fetchone())

        # Gelecek 7 gün toplam
        cur.execute("""
            SELECT COUNT(*) AS upcoming_week
            FROM appointments
            WHERE doctor_id = %s
              AND appointment_date > %s
              AND appointment_date <= %s + INTERVAL '7 days'
              AND status NOT IN ('cancelled','no_show')
        """, (doctor_id, today, today))
        week = cur.fetchone()
        stats["upcoming_week"] = week["upcoming_week"] if week else 0

        # Sıradaki bekleyen hasta (bugün, en erken saat)
        cur.execute("""
            SELECT
                a.id, a.start_time, a.complaint,
                u.first_name AS patient_first,
                u.last_name  AS patient_last,
                u.tc_identity_no AS patient_tc
            FROM appointments a
            JOIN users u ON u.id = a.patient_id
            WHERE a.doctor_id = %s
              AND a.appointment_date = %s
              AND a.status IN ('pending','confirmed')
            ORDER BY a.start_time ASC
            LIMIT 1
        """, (doctor_id, today))
        nxt = cur.fetchone()

    stats["next_patient"] = row_to_dict(nxt) if nxt else None
    return ok(stats)


@app.get("/api/doctor/appointments")
@doctor_required
def doctor_appointments():
    """
    Giriş yapan doktorun randevularını listeler.
    Query: ?filter=today|upcoming|past|all  (varsayılan: today)
    """
    doctor_id   = g.doctor_id
    filter_type = request.args.get("filter", "today")
    today       = date.today()

    base_q = """
        SELECT
            v.id, v.appointment_date, v.start_time, v.end_time, v.status,
            v.complaint, v.cancellation_reason, v.cancelled_at, v.created_at,
            v.patient_id, v.patient_first, v.patient_last, v.patient_tc,
            v.clinic_name, v.clinic_floor
        FROM v_appointment_details v
        WHERE v.doctor_id = %s
    """
    params = [doctor_id]

    if filter_type == "today":
        base_q += " AND v.appointment_date = %s"
        params.append(today)
        base_q += " ORDER BY v.start_time ASC"
    elif filter_type == "upcoming":
        base_q += " AND v.appointment_date > %s AND v.status NOT IN ('cancelled','no_show')"
        params.append(today)
        base_q += " ORDER BY v.appointment_date ASC, v.start_time ASC"
    elif filter_type == "past":
        base_q += " AND (v.appointment_date < %s OR v.status IN ('completed','cancelled','no_show'))"
        params.append(today)
        base_q += " ORDER BY v.appointment_date DESC, v.start_time DESC"
    else:  # all
        base_q += " ORDER BY v.appointment_date DESC, v.start_time DESC"

    with db_pool.get_cursor(commit=False) as cur:
        cur.execute(base_q, params)
        rows = [row_to_dict(r) for r in cur.fetchall()]

    return ok(rows)


@app.put("/api/doctor/appointments/<int:appt_id>/status")
@doctor_required
def doctor_update_status(appt_id: int):
    """
    Randevu durumunu günceller.
    Body: { "status": "completed"|"no_show"|"cancelled", "reason": "..." (isteğe bağlı) }
    Yalnızca bu doktora ait randevular güncellenebilir.
    """
    doctor_id = g.doctor_id
    body   = request.get_json(silent=True) or {}
    status = body.get("status", "").strip()

    allowed = ("completed", "no_show", "cancelled", "confirmed", "pending")
    if status not in allowed:
        return err(f"Geçersiz durum. İzin verilen: {', '.join(allowed)}")

    reason  = body.get("reason", None)
    now     = datetime.utcnow()

    with db_pool.get_cursor() as cur:
        if status == "cancelled":
            cur.execute("""
                UPDATE appointments
                SET    status = %s,
                       cancellation_reason = %s,
                       cancelled_by = %s,
                       cancelled_at = %s
                WHERE  id = %s AND doctor_id = %s
                  AND  status NOT IN ('cancelled','completed')
                RETURNING id, status
            """, (status, reason or "Doktor tarafından iptal edildi.",
                  g.user_id, now, appt_id, doctor_id))
        else:
            cur.execute("""
                UPDATE appointments
                SET    status = %s
                WHERE  id = %s AND doctor_id = %s
                RETURNING id, status
            """, (status, appt_id, doctor_id))
        row = cur.fetchone()

    if not row:
        return err("Randevu bulunamadı veya bu randevu size ait değil.", 404)
    return ok(row_to_dict(row), "Durum güncellendi.")


@app.post("/api/doctor/appointments/<int:appt_id>/notes")
@doctor_required
def doctor_save_notes(appt_id: int):
    """
    Muayene notu ve ön teşhis ekler / günceller.
    Body: { "notes": "...", "diagnosis": "..." (isteğe bağlı) }
    diagnosis varsa notes alanının başına [Teşhis: ...] olarak eklenir.
    """
    doctor_id = g.doctor_id
    body      = request.get_json(silent=True) or {}
    notes     = body.get("notes", "").strip()
    diagnosis = body.get("diagnosis", "").strip()

    if not notes and not diagnosis:
        return err("En az bir alan (notes veya diagnosis) doldurulmalıdır.")

    # Birleştir
    combined = ""
    if diagnosis:
        combined += f"[Teşhis: {diagnosis}]\n"
    combined += notes

    with db_pool.get_cursor() as cur:
        cur.execute("""
            UPDATE appointments
            SET    notes = %s
            WHERE  id = %s AND doctor_id = %s
            RETURNING id, notes
        """, (combined.strip(), appt_id, doctor_id))
        row = cur.fetchone()

    if not row:
        return err("Randevu bulunamadı veya bu randevu size ait değil.", 404)
    return ok(row_to_dict(row), "Muayene notu kaydedildi.")


@app.get("/api/doctor/schedule")
@doctor_required
def doctor_schedule():
    """
    Doktorun haftalık çalışma programını döndürür.
    Response: [ { day_of_week, day_name, start_time, end_time, is_active } ]
    """
    doctor_id = g.doctor_id
    day_names = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"]

    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("""
            SELECT day_of_week, start_time, end_time, is_active
            FROM   doctor_schedules
            WHERE  doctor_id = %s
            ORDER  BY day_of_week
        """, (doctor_id,))
        rows = cur.fetchall()

    schedule = []
    for r in rows:
        d = row_to_dict(r)
        d["day_name"] = day_names[d["day_of_week"]]
        schedule.append(d)

    return ok(schedule)


@app.get("/api/doctor/profile")
@doctor_required
def doctor_profile():
    """Giriş yapan doktorun profil ve istatistik bilgilerini döndürür."""
    doctor_id = g.doctor_id
    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("""
            SELECT
                d.id, d.title, d.specialization, d.biography,
                d.appointment_duration, d.is_accepting,
                u.first_name, u.last_name, u.email, u.phone,
                u.tc_identity_no, u.date_of_birth, u.gender,
                c.name AS clinic_name, c.floor AS clinic_floor, c.phone AS clinic_phone
            FROM   doctors d
            JOIN   users   u ON u.id = d.user_id
            JOIN   clinics c ON c.id = d.clinic_id
            WHERE  d.id = %s
        """, (doctor_id,))
        row = cur.fetchone()
    if not row:
        return err("Doktor bulunamadı.", 404)
    return ok(row_to_dict(row))


# ══════════════════════════════════════════════════════════════
# ADMİN PANELİ (admin_required)
# ══════════════════════════════════════════════════════════════

@app.get("/api/admin/stats")
@admin_required
def admin_stats():
    """
    Sistem geneli metrikler.
    Response: { total_patients, total_doctors, total_clinics,
                today_appointments, monthly_appointments,
                cancellation_rate, pending_count }
    """
    today = date.today()
    month_start = today.replace(day=1)

    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("SELECT COUNT(*) AS cnt FROM users WHERE role='patient' AND is_active=TRUE")
        total_patients = cur.fetchone()["cnt"]

        cur.execute("SELECT COUNT(*) AS cnt FROM doctors WHERE is_accepting=TRUE")
        total_doctors = cur.fetchone()["cnt"]

        cur.execute("SELECT COUNT(*) AS cnt FROM clinics WHERE is_active=TRUE")
        total_clinics = cur.fetchone()["cnt"]

        cur.execute("SELECT COUNT(*) AS cnt FROM appointments WHERE appointment_date = %s", (today,))
        today_appointments = cur.fetchone()["cnt"]

        cur.execute("""
            SELECT
                COUNT(*) AS total,
                COUNT(*) FILTER (WHERE status='cancelled') AS cancelled
            FROM appointments
            WHERE appointment_date >= %s
        """, (month_start,))
        month_row = cur.fetchone()
        monthly_appointments = month_row["total"]
        cancelled_count = month_row["cancelled"]
        cancellation_rate = round(
            (cancelled_count / monthly_appointments * 100) if monthly_appointments > 0 else 0, 1
        )

        cur.execute("""
            SELECT COUNT(*) AS cnt FROM appointments
            WHERE status IN ('pending','confirmed') AND appointment_date >= %s
        """, (today,))
        pending_count = cur.fetchone()["cnt"]

        # Son 7 gün günlük randevu sayısı (grafik için)
        cur.execute("""
            SELECT appointment_date::text AS day, COUNT(*) AS cnt
            FROM appointments
            WHERE appointment_date >= %s - INTERVAL '6 days'
              AND appointment_date <= %s
            GROUP BY appointment_date
            ORDER BY appointment_date
        """, (today, today))
        daily_chart = [row_to_dict(r) for r in cur.fetchall()]

        # Klinik bazlı randevu dağılımı
        cur.execute("""
            SELECT c.name AS clinic_name, COUNT(a.id) AS cnt
            FROM clinics c
            LEFT JOIN appointments a ON a.clinic_id = c.id
              AND a.appointment_date >= %s
            WHERE c.is_active = TRUE
            GROUP BY c.name
            ORDER BY cnt DESC
        """, (month_start,))
        clinic_chart = [row_to_dict(r) for r in cur.fetchall()]

    return ok({
        "total_patients":      total_patients,
        "total_doctors":       total_doctors,
        "total_clinics":       total_clinics,
        "today_appointments":  today_appointments,
        "monthly_appointments": monthly_appointments,
        "cancellation_rate":   cancellation_rate,
        "pending_count":       pending_count,
        "daily_chart":         daily_chart,
        "clinic_chart":        clinic_chart,
    })


@app.get("/api/admin/doctors")
@admin_required
def admin_list_doctors():
    """Tüm doktorları listeler (aktif/pasif dahil)."""
    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("""
            SELECT
                d.id, d.title, d.specialization, d.license_number,
                d.appointment_duration, d.is_accepting,
                d.created_at,
                u.id AS user_id, u.first_name, u.last_name,
                u.email, u.phone, u.is_active AS user_active,
                c.id AS clinic_id, c.name AS clinic_name
            FROM doctors d
            JOIN users   u ON u.id = d.user_id
            JOIN clinics c ON c.id = d.clinic_id
            ORDER BY c.name, u.last_name, u.first_name
        """)
        rows = [row_to_dict(r) for r in cur.fetchall()]
    return ok(rows)


@app.post("/api/admin/doctors")
@admin_required
def admin_create_doctor():
    """
    Yeni doktor ekler. Önce users tablosuna kayıt, ardından doctors'a.
    Body: { first_name, last_name, email, phone, tc_identity_no,
            password, clinic_id, title, specialization,
            license_number, appointment_duration }
    """
    body = request.get_json(silent=True) or {}
    required = ["first_name","last_name","email","tc_identity_no",
                "password","clinic_id","title","specialization","license_number"]
    missing = [f for f in required if not body.get(f)]
    if missing:
        return err(f"Eksik alanlar: {', '.join(missing)}")

    pw_hash = None
    try:
        import bcrypt as _bcrypt
        pw_hash = _bcrypt.hashpw(
            body["password"].encode("utf-8"), _bcrypt.gensalt(rounds=12)
        ).decode("utf-8")
    except Exception as e:
        return err(f"Şifre hash hatası: {e}")

    try:
        with db_pool.get_cursor() as cur:
            cur.execute("""
                INSERT INTO users
                    (tc_identity_no, first_name, last_name, email, phone,
                     password_hash, role)
                VALUES (%s,%s,%s,%s,%s,%s,'doctor')
                RETURNING id
            """, (
                body["tc_identity_no"], body["first_name"], body["last_name"],
                body["email"], body.get("phone",""), pw_hash
            ))
            user_id = cur.fetchone()["id"]

            cur.execute("""
                INSERT INTO doctors
                    (user_id, clinic_id, title, specialization,
                     license_number, appointment_duration)
                VALUES (%s,%s,%s,%s,%s,%s)
                RETURNING id
            """, (
                user_id, body["clinic_id"], body["title"],
                body["specialization"], body["license_number"],
                body.get("appointment_duration", 20)
            ))
            doctor_id = cur.fetchone()["id"]

        return ok({"doctor_id": doctor_id, "user_id": user_id}, "Doktor eklendi.", 201)
    except Exception as e:
        if "unique" in str(e).lower() or "duplicate" in str(e).lower():
            return err("Bu TC kimlik no veya e-posta zaten kayıtlı.", 409)
        log.exception("Doktor oluşturma hatası")
        return err(str(e))


@app.put("/api/admin/doctors/<int:doctor_id>")
@admin_required
def admin_update_doctor(doctor_id: int):
    """
    Doktor günceller (unvan, poliklinik, is_accepting, user is_active).
    Body: { title?, clinic_id?, specialization?, appointment_duration?,
            is_accepting?, is_active? }
    """
    body = request.get_json(silent=True) or {}
    if not body:
        return err("Güncellenecek alan belirtilmedi.")

    with db_pool.get_cursor() as cur:
        # doctors tablosu güncellemeleri
        doc_fields, doc_vals = [], []
        for col in ("title","clinic_id","specialization","appointment_duration","is_accepting"):
            if col in body:
                doc_fields.append(f"{col} = %s")
                doc_vals.append(body[col])
        if doc_fields:
            doc_vals.append(doctor_id)
            cur.execute(
                f"UPDATE doctors SET {', '.join(doc_fields)} WHERE id=%s RETURNING id",
                doc_vals
            )
            if not cur.fetchone():
                return err("Doktor bulunamadı.", 404)

        # users tablosu güncellemeleri (is_active)
        if "is_active" in body:
            cur.execute("""
                UPDATE users u SET is_active = %s
                FROM doctors d
                WHERE d.user_id = u.id AND d.id = %s
            """, (body["is_active"], doctor_id))

    return ok({"id": doctor_id}, "Doktor güncellendi.")


@app.get("/api/admin/clinics")
@admin_required
def admin_list_clinics():
    """Tüm klinikleri listeler (aktif/pasif dahil)."""
    with db_pool.get_cursor(commit=False) as cur:
        cur.execute("""
            SELECT c.id, c.name, c.description, c.floor, c.phone,
                   c.is_active, c.created_at,
                   COUNT(d.id) AS doctor_count
            FROM clinics c
            LEFT JOIN doctors d ON d.clinic_id = c.id
            GROUP BY c.id
            ORDER BY c.name
        """)
        rows = [row_to_dict(r) for r in cur.fetchall()]
    return ok(rows)


@app.post("/api/admin/clinics")
@admin_required
def admin_create_clinic():
    """
    Yeni klinik ekler.
    Body: { name, description?, floor?, phone? }
    """
    body = request.get_json(silent=True) or {}
    if not body.get("name"):
        return err("Klinik adı zorunludur.")
    try:
        with db_pool.get_cursor() as cur:
            cur.execute("""
                INSERT INTO clinics (name, description, floor, phone)
                VALUES (%s,%s,%s,%s)
                RETURNING id, name
            """, (
                body["name"], body.get("description",""),
                body.get("floor",""), body.get("phone","")
            ))
            row = row_to_dict(cur.fetchone())
        return ok(row, "Klinik oluşturuldu.", 201)
    except Exception as e:
        if "unique" in str(e).lower():
            return err("Bu isimde bir klinik zaten var.", 409)
        return err(str(e))


@app.put("/api/admin/clinics/<int:clinic_id>")
@admin_required
def admin_update_clinic(clinic_id: int):
    """
    Klinik günceller.
    Body: { name?, description?, floor?, phone?, is_active? }
    """
    body = request.get_json(silent=True) or {}
    if not body:
        return err("Güncellenecek alan belirtilmedi.")

    fields, vals = [], []
    for col in ("name","description","floor","phone","is_active"):
        if col in body:
            fields.append(f"{col} = %s")
            vals.append(body[col])

    if not fields:
        return err("Geçerli alan bulunamadı.")

    vals.append(clinic_id)
    with db_pool.get_cursor() as cur:
        cur.execute(
            f"UPDATE clinics SET {', '.join(fields)} WHERE id=%s RETURNING id",
            vals
        )
        if not cur.fetchone():
            return err("Klinik bulunamadı.", 404)

    return ok({"id": clinic_id}, "Klinik güncellendi.")


@app.get("/api/admin/appointments")
@admin_required
def admin_list_appointments():
    """
    Tüm randevuları filtreli getirir.
    Query: ?doctor_id=, ?patient_id=, ?clinic_id=, ?date=, ?status=, ?limit=50
    """
    doctor_id  = request.args.get("doctor_id",  type=int)
    patient_id = request.args.get("patient_id", type=int)
    clinic_id  = request.args.get("clinic_id",  type=int)
    appt_date  = request.args.get("date")
    status     = request.args.get("status")
    limit      = request.args.get("limit", 100, type=int)

    conditions, params = [], []
    if doctor_id:  conditions.append("v.doctor_id  = %s"); params.append(doctor_id)
    if patient_id: conditions.append("v.patient_id = %s"); params.append(patient_id)
    if clinic_id:  conditions.append("v.clinic_id  = %s"); params.append(clinic_id)
    if appt_date:  conditions.append("v.appointment_date = %s"); params.append(appt_date)
    if status:     conditions.append("v.status = %s"); params.append(status)

    where = ("WHERE " + " AND ".join(conditions)) if conditions else ""
    params.append(limit)

    with db_pool.get_cursor(commit=False) as cur:
        cur.execute(f"""
            SELECT
                v.id, v.appointment_date, v.start_time, v.end_time, v.status,
                v.complaint, v.cancellation_reason, v.cancelled_at, v.created_at,
                v.patient_id, v.patient_first, v.patient_last, v.patient_tc,
                v.doctor_id, v.doctor_title, v.doctor_first, v.doctor_last, v.doctor_spec,
                v.clinic_id, v.clinic_name, v.clinic_floor
            FROM v_appointment_details v
            {where}
            ORDER BY v.appointment_date DESC, v.start_time DESC
            LIMIT %s
        """, params)
        rows = [row_to_dict(r) for r in cur.fetchall()]
    return ok(rows)


@app.put("/api/admin/appointments/<int:appt_id>/status")
@admin_required
def admin_update_appointment_status(appt_id: int):
    """
    Admin tarafından randevu durumu güncelleme.
    Body: { "status": "pending|confirmed|completed|cancelled|no_show", "reason"? }
    """
    body   = request.get_json(silent=True) or {}
    status = body.get("status", "").strip()
    allowed = ("pending", "confirmed", "completed", "cancelled", "no_show")
    if status not in allowed:
        return err(f"Geçersiz durum. İzin verilen: {', '.join(allowed)}")

    reason = body.get("reason", "")
    with db_pool.get_cursor() as cur:
        if status == "cancelled":
            cur.execute("""
                UPDATE appointments
                SET status='cancelled',
                    cancellation_reason=%s,
                    cancelled_by=%s,
                    cancelled_at=NOW()
                WHERE id=%s
                  AND status NOT IN ('cancelled','completed')
                RETURNING id, status
            """, (reason or "Admin tarafından iptal edildi.", g.user_id, appt_id))
        else:
            cur.execute("""
                UPDATE appointments SET status=%s WHERE id=%s
                RETURNING id, status
            """, (status, appt_id))
        row = cur.fetchone()

    if not row:
        return err("Randevu bulunamadı veya güncellenemez.", 404)
    return ok(row_to_dict(row), "Durum güncellendi.")


@app.get("/api/admin/users")
@admin_required
def admin_list_users():
    """
    Tüm kullanıcıları listeler.
    Query: ?role=patient|doctor|admin  (isteğe bağlı)
    """
    role_filter = request.args.get("role", "").strip()
    params = []
    where  = ""
    if role_filter in ("patient", "doctor", "admin"):
        where = "WHERE role = %s"
        params.append(role_filter)

    with db_pool.get_cursor(commit=False) as cur:
        cur.execute(f"""
            SELECT id, tc_identity_no, first_name, last_name,
                   email, phone, role, is_active, created_at
            FROM users
            {where}
            ORDER BY role, last_name, first_name
        """, params)
        rows = [row_to_dict(r) for r in cur.fetchall()]
    return ok(rows)


@app.put("/api/admin/users/<int:user_id>/role")
@admin_required
def admin_update_user_role(user_id: int):
    """
    Kullanıcı rolünü veya is_active durumunu günceller.
    Body: { "role"?: "patient|doctor|admin", "is_active"?: bool }
    """
    body = request.get_json(silent=True) or {}
    new_role  = body.get("role", "").strip()
    is_active = body.get("is_active")

    if new_role and new_role not in ("patient", "doctor", "admin"):
        return err("Geçersiz rol.")

    if user_id == g.user_id:
        return err("Kendi hesabınızı güncelleyemezsiniz.", 403)

    fields, vals = [], []
    if new_role:
        fields.append("role = %s"); vals.append(new_role)
    if is_active is not None:
        fields.append("is_active = %s"); vals.append(bool(is_active))

    if not fields:
        return err("Güncellenecek alan belirtilmedi.")

    vals.append(user_id)
    with db_pool.get_cursor() as cur:
        cur.execute(
            f"UPDATE users SET {', '.join(fields)} WHERE id=%s RETURNING id, role, is_active",
            vals
        )
        row = cur.fetchone()

    if not row:
        return err("Kullanıcı bulunamadı.", 404)
    return ok(row_to_dict(row), "Kullanıcı güncellendi.")


# ══════════════════════════════════════════════════════════════
# STARTUP
# ══════════════════════════════════════════════════════════════

def create_app() -> Flask:
    db_pool.initialize()
    if not db_pool.health_check():
        raise RuntimeError("Veritabanına bağlanılamadı. Sunucu başlatılamıyor.")
    log.info("✓  Veritabanı bağlantısı hazır")
    return app


if __name__ == "__main__":
    try:
        create_app()
    except RuntimeError as e:
        log.critical("✗  %s", e)
        sys.exit(1)

    host = os.getenv("FLASK_HOST", "0.0.0.0")
    port = int(os.getenv("FLASK_PORT", "5000"))
    debug = os.getenv("FLASK_DEBUG", "true").lower() == "true"

    log.info("━" * 52)
    log.info("  🚀  Sunucu başlatılıyor…")
    log.info("  📡  http://%s:%d", host, port)
    log.info("  🔧  Debug modu: %s", debug)
    log.info("━" * 52)

    app.run(host=host, port=port, debug=debug)
