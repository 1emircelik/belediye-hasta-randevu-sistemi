"""
scripts/init_db.py
──────────────────
Belediye Sağlık İşleri Dijital Randevu Portalı — Veritabanı başlatma scripti.

Çalıştırma:
    python scripts/init_db.py          # Tabloları oluşturur + seed data atar
    python scripts/init_db.py --reset  # Mevcut tabloları siler, yeniden oluşturur

İşlem sırası:
    1. Bağlantı testi
    2. ENUM türleri oluştur
    3. Tabloları oluştur (CREATE TABLE IF NOT EXISTS)
    4. İndeksler & trigger'lar oluştur
    5. Seed verisi ekle (idempotent — varsa atlar)
"""
import argparse
import logging
import os
import sys

# Proje kök dizinini sys.path'e ekle
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import psycopg2
from dotenv import load_dotenv

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("init_db")

# ─── Bağlantı ──────────────────────────────────────────────
DSN = (
    f"host={os.getenv('DB_HOST','localhost')} "
    f"port={os.getenv('DB_PORT','5432')} "
    f"dbname={os.getenv('DB_NAME','hasta_randevu')} "
    f"user={os.getenv('DB_USER','postgres')} "
    f"password={os.getenv('DB_PASSWORD','')}"
)

# ─── SQL Blokları ───────────────────────────────────────────

SQL_DROP = """
DROP TABLE IF EXISTS appointments      CASCADE;
DROP TABLE IF EXISTS doctor_schedules  CASCADE;
DROP TABLE IF EXISTS doctors           CASCADE;
DROP TABLE IF EXISTS users             CASCADE;
DROP TABLE IF EXISTS clinics           CASCADE;
DROP TYPE  IF EXISTS appointment_status;
DROP TYPE  IF EXISTS gender_type;
DROP TYPE  IF EXISTS user_role;
"""

SQL_ENUMS = """
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('patient','doctor','admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE appointment_status AS ENUM (
        'pending','confirmed','cancelled','completed','no_show'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE gender_type AS ENUM ('male','female','other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
"""

SQL_TABLES = """
-- ── 1. clinics ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS clinics (
    id          SERIAL       PRIMARY KEY,
    name        VARCHAR(150) NOT NULL,
    description TEXT,
    floor       VARCHAR(20),
    phone       VARCHAR(20),
    is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ── 2. users ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
    id             SERIAL       PRIMARY KEY,
    tc_identity_no CHAR(11)     NOT NULL UNIQUE,
    first_name     VARCHAR(100) NOT NULL,
    last_name      VARCHAR(100) NOT NULL,
    email          VARCHAR(255) NOT NULL UNIQUE,
    phone          VARCHAR(20),
    password_hash  TEXT         NOT NULL,
    date_of_birth  DATE,
    gender         gender_type,
    address        TEXT,
    role           user_role    NOT NULL DEFAULT 'patient',
    is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
    email_verified BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ── 3. doctors ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS doctors (
    id                   SERIAL      PRIMARY KEY,
    user_id              INTEGER     NOT NULL UNIQUE,
    clinic_id            INTEGER     NOT NULL,
    title                VARCHAR(50) NOT NULL,
    specialization       VARCHAR(150) NOT NULL,
    license_number       VARCHAR(50) NOT NULL UNIQUE,
    biography            TEXT,
    appointment_duration INTEGER     NOT NULL DEFAULT 20
                             CHECK (appointment_duration BETWEEN 1 AND 120),
    is_accepting         BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_doctors_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE RESTRICT ON UPDATE CASCADE,

    CONSTRAINT fk_doctors_clinic
        FOREIGN KEY (clinic_id) REFERENCES clinics(id)
        ON DELETE RESTRICT ON UPDATE CASCADE
);

-- ── 4. doctor_schedules ──────────────────────────────
CREATE TABLE IF NOT EXISTS doctor_schedules (
    id          SERIAL   PRIMARY KEY,
    doctor_id   INTEGER  NOT NULL,
    day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time  TIME     NOT NULL,
    end_time    TIME     NOT NULL,
    is_active   BOOLEAN  NOT NULL DEFAULT TRUE,

    CONSTRAINT fk_schedule_doctor
        FOREIGN KEY (doctor_id) REFERENCES doctors(id)
        ON DELETE CASCADE ON UPDATE CASCADE,

    CONSTRAINT chk_schedule_time CHECK (start_time < end_time),
    CONSTRAINT uq_doctor_day UNIQUE (doctor_id, day_of_week)
);

-- ── 5. appointments ──────────────────────────────────
CREATE TABLE IF NOT EXISTS appointments (
    id                  SERIAL             PRIMARY KEY,
    patient_id          INTEGER            NOT NULL,
    doctor_id           INTEGER            NOT NULL,
    clinic_id           INTEGER            NOT NULL,
    appointment_date    DATE               NOT NULL,
    start_time          TIME               NOT NULL,
    end_time            TIME               NOT NULL,
    status              appointment_status NOT NULL DEFAULT 'pending',
    complaint           TEXT,
    notes               TEXT,
    cancellation_reason TEXT,
    cancelled_by        INTEGER,
    cancelled_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ        NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ        NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_appt_patient
        FOREIGN KEY (patient_id) REFERENCES users(id)
        ON DELETE RESTRICT ON UPDATE CASCADE,

    CONSTRAINT fk_appt_doctor
        FOREIGN KEY (doctor_id) REFERENCES doctors(id)
        ON DELETE RESTRICT ON UPDATE CASCADE,

    CONSTRAINT fk_appt_clinic
        FOREIGN KEY (clinic_id) REFERENCES clinics(id)
        ON DELETE RESTRICT ON UPDATE CASCADE,

    CONSTRAINT fk_appt_cancelled_by
        FOREIGN KEY (cancelled_by) REFERENCES users(id)
        ON DELETE SET NULL ON UPDATE CASCADE,

    CONSTRAINT chk_appt_time  CHECK (start_time < end_time),
    CONSTRAINT uq_doctor_slot UNIQUE (doctor_id, appointment_date, start_time)
);


-- ── 6. lab_results ──────────────────────────────────
CREATE TABLE IF NOT EXISTS lab_results (
    id           SERIAL       PRIMARY KEY,
    patient_id   INTEGER      NOT NULL,
    test_name    VARCHAR(150) NOT NULL,
    test_date    DATE         NOT NULL DEFAULT CURRENT_DATE,
    result_value VARCHAR(100),
    unit         VARCHAR(50),
    ref_low      VARCHAR(50),
    ref_high     VARCHAR(50),
    status       VARCHAR(20)  NOT NULL DEFAULT 'normal'
                     CHECK (status IN ('normal','high','low','critical')),
    notes        TEXT,
    ordered_by   INTEGER,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_lab_patient
        FOREIGN KEY (patient_id) REFERENCES users(id)
        ON DELETE CASCADE ON UPDATE CASCADE,

    CONSTRAINT fk_lab_ordered_by
        FOREIGN KEY (ordered_by) REFERENCES users(id)
        ON DELETE SET NULL ON UPDATE CASCADE
);
"""

SQL_VIEWS = """
CREATE OR REPLACE VIEW v_appointment_details AS
SELECT
    a.id,
    a.appointment_date,
    a.start_time,
    a.end_time,
    a.status,
    a.complaint,
    a.cancellation_reason,
    a.cancelled_at,
    a.created_at,
    p.id           AS patient_id,
    p.first_name   AS patient_first,
    p.last_name    AS patient_last,
    p.tc_identity_no AS patient_tc,
    d.id           AS doctor_id,
    d.title        AS doctor_title,
    du.first_name  AS doctor_first,
    du.last_name   AS doctor_last,
    d.specialization AS doctor_spec,
    c.id           AS clinic_id,
    c.name         AS clinic_name,
    c.floor        AS clinic_floor
FROM appointments a
JOIN users   p  ON p.id  = a.patient_id
JOIN doctors d  ON d.id  = a.doctor_id
JOIN users   du ON du.id = d.user_id
JOIN clinics c  ON c.id  = a.clinic_id;
"""

SQL_INDEXES = """
CREATE INDEX IF NOT EXISTS idx_users_tc          ON users (tc_identity_no);
CREATE INDEX IF NOT EXISTS idx_users_email       ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_role        ON users (role);
CREATE INDEX IF NOT EXISTS idx_doctors_clinic    ON doctors (clinic_id);
CREATE INDEX IF NOT EXISTS idx_appt_patient      ON appointments (patient_id);
CREATE INDEX IF NOT EXISTS idx_appt_doctor       ON appointments (doctor_id);
CREATE INDEX IF NOT EXISTS idx_appt_clinic       ON appointments (clinic_id);
CREATE INDEX IF NOT EXISTS idx_appt_date         ON appointments (appointment_date);
CREATE INDEX IF NOT EXISTS idx_appt_status       ON appointments (status);
CREATE INDEX IF NOT EXISTS idx_appt_doctor_date  ON appointments (doctor_id, appointment_date);
"""

SQL_TRIGGERS = """
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DO $$ BEGIN
    CREATE TRIGGER trg_users_upd BEFORE UPDATE ON users
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TRIGGER trg_doctors_upd BEFORE UPDATE ON doctors
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TRIGGER trg_clinics_upd BEFORE UPDATE ON clinics
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TRIGGER trg_appt_upd BEFORE UPDATE ON appointments
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
"""

# ─── Seed Verisi ────────────────────────────────────────────

def _hash(plain: str) -> str:
    """bcrypt ile şifre hash'leme (üretim uyumlu)."""
    import bcrypt
    return bcrypt.hashpw(plain.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


# ─── Belediye Sağlık İşleri Dijital Randevu Portalı — Seed Verisi ───────────

SEED_CLINICS = [
    # (name, description, floor, phone)
    ("Genel Muayene ve Pratisyen Hekimlik",
     "Poliklinik başvurusu, genel sağlık kontrolü ve sevk hizmetleri",
     "Zemin Kat", "0312 444 01 01"),
    ("Ağız ve Diş Sağlığı",
     "Diş muayenesi, diş çekimi, dolgu ve ağız sağlığı hizmetleri",
     "Kat 1", "0312 444 01 02"),
    ("Kadın Sağlığı ve Aile Planlaması",
     "Üreme sağlığı, aile planlaması danışmanlığı ve kadın muayenesi",
     "Kat 2", "0312 444 01 03"),
    ("Diyetisyen ve Sağlıklı Beslenme Danışmanlığı",
     "Kilo yönetimi, kronik hastalık beslenmesi ve diyet programları",
     "Kat 1", "0312 444 01 04"),
    ("Psikolojik Danışmanlık ve Rehberlik",
     "Bireysel psikolojik destek, stres yönetimi ve ruh sağlığı hizmetleri",
     "Kat 3", "0312 444 01 05"),
    ("Evde Sağlık ve Destek Hizmetleri",
     "Kronik hasta takibi, yaşlı bakımı ve evde tıbbi destek koordinasyonu",
     "Kat 2", "0312 444 01 06"),
]

SEED_USERS = [
    # (tc, first, last, email, phone, password, dob, gender, role)
    # ── HASTALAR ─────────────────────────────────────────────────────────
    ("10000000146", "Ahmet",   "Yılmaz",  "ahmet.yilmaz@test.com",  "05551112233", "Hasta@1234", "1990-05-15", "male",   "patient"),
    ("20000000226", "Fatma",   "Kaya",    "fatma.kaya@test.com",    "05552223344", "Hasta@1234", "1985-08-22", "female", "patient"),
    ("30000000303", "Mehmet",  "Demir",   "mehmet.demir@test.com",  "05553334455", "Hasta@1234", "1978-03-10", "male",   "patient"),
    ("40000000044", "Ayşe",    "Arslan",  "ayse.arslan@test.com",   "05554445566", "Hasta@1234", "1992-11-30", "female", "patient"),
    # ── DOKTORLAR — Genel Muayene ve Pratisyen Hekimlik ──────────────────
    ("50000000025", "Zeynep",  "Güler",   "zeynep.guler@belediye-saglik.gov.tr",   "05555556677", "Doktor@999", "1975-04-20", "female", "doctor"),
    ("50000000026", "Murat",   "Yıldız",  "murat.yildiz@belediye-saglik.gov.tr",   "05555556678", "Doktor@999", "1978-05-12", "male",   "doctor"),
    ("50000000027", "Elif",    "Şahin",   "elif.sahin@belediye-saglik.gov.tr",     "05555556679", "Doktor@999", "1982-10-30", "female", "doctor"),
    # ── DOKTORLAR — Ağız ve Diş Sağlığı ────────────────────────────────
    ("60000000061", "Hakan",   "Demir",   "hakan.demir@belediye-saglik.gov.tr",    "05556667788", "Doktor@999", "1970-09-15", "male",   "doctor"),
    ("60000000062", "Selin",   "Aktaş",   "selin.aktas@belediye-saglik.gov.tr",    "05556667789", "Doktor@999", "1985-11-20", "female", "doctor"),
    ("60000000063", "Caner",   "Öztürk",  "caner.ozturk@belediye-saglik.gov.tr",  "05556667790", "Doktor@999", "1977-03-05", "male",   "doctor"),
    # ── DOKTORLAR — Kadın Sağlığı ve Aile Planlaması ────────────────────
    ("70000000108", "Deniz",   "Arslan",  "deniz.arslan@belediye-saglik.gov.tr",   "05557778899", "Doktor@999", "1984-07-14", "female", "doctor"),
    ("70000000109", "Aylin",   "Yılmaz",  "aylin.yilmaz@belediye-saglik.gov.tr",   "05557778900", "Doktor@999", "1979-12-25", "female", "doctor"),
    ("70000000110", "Pınar",   "Doğan",   "pinar.dogan@belediye-saglik.gov.tr",    "05557778901", "Doktor@999", "1983-06-18", "female", "doctor"),
    # ── DOKTORLAR — Diyetisyen ve Sağlıklı Beslenme ─────────────────────
    ("80000000201", "Berk",    "Özkan",   "berk.ozkan@belediye-saglik.gov.tr",     "05558881122", "Doktor@999", "1980-01-08", "male",   "doctor"),
    ("80000000202", "Ece",     "Koç",     "ece.koc@belediye-saglik.gov.tr",        "05558881123", "Doktor@999", "1986-02-19", "female", "doctor"),
    # ── DOKTORLAR — Psikolojik Danışmanlık ──────────────────────────────
    ("90000000301", "Kemal",   "Çelik",   "kemal.celik@belediye-saglik.gov.tr",    "05559992233", "Doktor@999", "1968-12-05", "male",   "doctor"),
    ("90000000302", "Oya",     "Gök",     "oya.gok@belediye-saglik.gov.tr",        "05559992234", "Doktor@999", "1976-09-22", "female", "doctor"),
    ("90000000303", "Levent",  "Erdem",   "levent.erdem@belediye-saglik.gov.tr",   "05559992235", "Doktor@999", "1982-01-14", "male",   "doctor"),
    # ── DOKTORLAR — Evde Sağlık ve Destek Hizmetleri ────────────────────
    ("10000000401", "Merve",   "Polat",   "merve.polat@belediye-saglik.gov.tr",    "05551113344", "Doktor@999", "1980-01-08", "female", "doctor"),
    ("10000000402", "Ali",     "Koç",     "ali.koc@belediye-saglik.gov.tr",        "05551113345", "Doktor@999", "1985-05-30", "male",   "doctor"),
    # ── ADMIN ────────────────────────────────────────────────────────────
    ("80000000104", "Admin",   "Kullanıcı", "admin@belediye-saglik.gov.tr",       "05558889900", "Admin@2026", "1980-01-01", "male",   "admin"),
]

SEED_DOCTORS = [
    # (user_email, clinic_name, title, specialization, license_no, duration)
    # ── Genel Muayene ve Pratisyen Hekimlik ─────────────────────────────
    ("zeynep.guler@belediye-saglik.gov.tr",  "Genel Muayene ve Pratisyen Hekimlik", "Uzm. Dr.",  "Aile Hekimliği",              "LIC-GM-01", 15),
    ("murat.yildiz@belediye-saglik.gov.tr",  "Genel Muayene ve Pratisyen Hekimlik", "Dr.",       "Pratisyen Hekimlik",           "LIC-GM-02", 10),
    ("elif.sahin@belediye-saglik.gov.tr",    "Genel Muayene ve Pratisyen Hekimlik", "Uzm. Dr.",  "Acil ve Genel Muayene",        "LIC-GM-03", 15),
    # ── Ağız ve Diş Sağlığı ─────────────────────────────────────────────
    ("hakan.demir@belediye-saglik.gov.tr",   "Ağız ve Diş Sağlığı", "Uzm. Dt.",  "Genel Diş Hekimliği",         "LIC-DIS-01", 20),
    ("selin.aktas@belediye-saglik.gov.tr",   "Ağız ve Diş Sağlığı", "Uzm. Dt.",  "Pedodonti (Çocuk Diş)",       "LIC-DIS-02", 20),
    ("caner.ozturk@belediye-saglik.gov.tr",  "Ağız ve Diş Sağlığı", "Dt.",       "Diş Çekimi ve Dolgu",         "LIC-DIS-03", 15),
    # ── Kadın Sağlığı ve Aile Planlaması ────────────────────────────────
    ("deniz.arslan@belediye-saglik.gov.tr",  "Kadın Sağlığı ve Aile Planlaması", "Uzm. Dr.", "Kadın Hastalıkları ve Doğum", "LIC-KAD-01", 20),
    ("aylin.yilmaz@belediye-saglik.gov.tr",  "Kadın Sağlığı ve Aile Planlaması", "Uzm. Dr.", "Aile Planlaması Danışmanlığı", "LIC-KAD-02", 20),
    ("pinar.dogan@belediye-saglik.gov.tr",   "Kadın Sağlığı ve Aile Planlaması", "Dr.",      "Üreme Sağlığı",               "LIC-KAD-03", 15),
    # ── Diyetisyen ve Sağlıklı Beslenme ─────────────────────────────────
    ("berk.ozkan@belediye-saglik.gov.tr",    "Diyetisyen ve Sağlıklı Beslenme Danışmanlığı", "Dyt.",  "Klinik Diyetetik",            "LIC-DYT-01", 30),
    ("ece.koc@belediye-saglik.gov.tr",       "Diyetisyen ve Sağlıklı Beslenme Danışmanlığı", "Dyt.",  "Sporcu Beslenmesi",           "LIC-DYT-02", 30),
    # ── Psikolojik Danışmanlık ve Rehberlik ─────────────────────────────
    ("kemal.celik@belediye-saglik.gov.tr",   "Psikolojik Danışmanlık ve Rehberlik", "Uzm. Psk.", "Bilişsel Davranışçı Terapi",  "LIC-PSK-01", 50),
    ("oya.gok@belediye-saglik.gov.tr",       "Psikolojik Danışmanlık ve Rehberlik", "Uzm. Psk.", "Bireysel Psikolojik Destek",  "LIC-PSK-02", 50),
    ("levent.erdem@belediye-saglik.gov.tr",  "Psikolojik Danışmanlık ve Rehberlik", "Uzm. Psk.", "Stres ve Anksiyete Yönetimi", "LIC-PSK-03", 50),
    # ── Evde Sağlık ve Destek Hizmetleri ────────────────────────────────
    ("merve.polat@belediye-saglik.gov.tr",   "Evde Sağlık ve Destek Hizmetleri", "Uzm. Dr.",  "Evde Hasta Takip ve Bakım",   "LIC-EVS-01", 30),
    ("ali.koc@belediye-saglik.gov.tr",       "Evde Sağlık ve Destek Hizmetleri", "Dr.",       "Yaşlı Sağlığı ve Rehabilitasyon", "LIC-EVS-02", 30),
]

# Poliklinik bazlı haftalık program yapılandırması:
# Psikoloji & Diyetisyen: Salı-Çarşamba-Perşembe (3 gün)
# Evde Sağlık: Pazartesi-Çarşamba-Cuma (3 gün, ziyaret planlaması)
# Diğerleri: Pazartesi-Cuma (5 tam gün)
SCHEDULE_OVERRIDES = {
    "LIC-PSK-01": [2, 3, 4],  # Salı, Çarşamba, Perşembe
    "LIC-PSK-02": [2, 3, 4],
    "LIC-PSK-03": [2, 3, 4],
    "LIC-DYT-01": [1, 3, 5],  # Pazartesi, Çarşamba, Cuma
    "LIC-DYT-02": [1, 3, 5],
    "LIC-EVS-01": [1, 3, 5],
    "LIC-EVS-02": [1, 3, 5],
}

# ─── Runner ─────────────────────────────────────────────────

def run(conn, sql_block: str, label: str) -> None:
    with conn.cursor() as cur:
        cur.execute(sql_block)
    conn.commit()
    log.info("✓  %s", label)


def seed(conn) -> None:
    with conn.cursor() as cur:

        # Clinics
        inserted_clinics = 0
        for name, desc, floor, phone in SEED_CLINICS:
            cur.execute(
                "INSERT INTO clinics (name, description, floor, phone) "
                "VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING RETURNING id",
                (name, desc, floor, phone)
            )
            if cur.fetchone():
                inserted_clinics += 1
        log.info("  klinikler   → %d yeni kayıt eklendi", inserted_clinics)

        # Users
        inserted_users = 0
        for tc, fn, ln, email, phone, pw, dob, gender, role in SEED_USERS:
            cur.execute(
                """INSERT INTO users
                   (tc_identity_no, first_name, last_name, email, phone,
                    password_hash, date_of_birth, gender, role)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (tc_identity_no) DO NOTHING RETURNING id""",
                (tc, fn, ln, email, phone, _hash(pw), dob, gender, role)
            )
            if cur.fetchone():
                inserted_users += 1
        log.info("  kullanıcılar → %d yeni kayıt eklendi", inserted_users)

        # Doctors
        inserted_doctors = 0
        for user_email, clinic_name, title, spec, lic, dur in SEED_DOCTORS:
            cur.execute("SELECT id FROM users WHERE email=%s", (user_email,))
            u = cur.fetchone()
            cur.execute("SELECT id FROM clinics WHERE name=%s", (clinic_name,))
            c = cur.fetchone()
            if not u or not c:
                log.warning("  Doktor atlanamadı: %s bulunamadı", user_email)
                continue
            cur.execute(
                """INSERT INTO doctors
                   (user_id, clinic_id, title, specialization, license_number, appointment_duration)
                   VALUES (%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (user_id) DO NOTHING RETURNING id""",
                (u["id"], c["id"], title, spec, lic, dur)
            )
            if cur.fetchone():
                inserted_doctors += 1
        log.info("  doktorlar   → %d yeni kayıt eklendi", inserted_doctors)

        # Schedules - Poliklinik tipine göre farklı haftalık programlar ata
        inserted_sched = 0
        cur.execute("""
            SELECT d.id, d.license_number
            FROM doctors d
        """)
        for row in cur.fetchall():
            doc_id  = row["id"]
            lic_no  = row["license_number"]
            # Lisans numarasına göre çalışma günlerini belirle
            work_days = SCHEDULE_OVERRIDES.get(lic_no, list(range(1, 6)))  # varsayılan: Pzt-Cum
            for day in work_days:
                # Başlangıç saatine çeşitlilik: çift id → 08:30, tek → 09:00
                start_time = "08:30" if (doc_id + day) % 2 == 0 else "09:00"
                # Psikoloji seansları 17:00'a kadar (50dk slot × daha az seans)
                end_time = "17:00"
                cur.execute(
                    """INSERT INTO doctor_schedules (doctor_id, day_of_week, start_time, end_time)
                       VALUES (%s,%s,%s,%s)
                       ON CONFLICT (doctor_id, day_of_week) DO NOTHING RETURNING id""",
                    (doc_id, day, start_time, end_time)
                )
                if cur.fetchone():
                    inserted_sched += 1
        log.info("  programlar  → %d yeni kayıt eklendi (birime göre özelleştirilmiş)", inserted_sched)

        # Örnek randevu — hasta 1 (Ahmet Yılmaz) + Genel Muayene Doktor 1
        cur.execute("SELECT id FROM users WHERE email='ahmet.yilmaz@test.com'")
        patient_row = cur.fetchone()
        cur.execute("""
            SELECT d.id, d.clinic_id FROM doctors d
            JOIN users u ON u.id = d.user_id
            WHERE u.email = 'zeynep.guler@belediye-saglik.gov.tr'
        """)
        doctor_row = cur.fetchone()
        if patient_row and doctor_row:
            cur.execute(
                """INSERT INTO appointments
                   (patient_id, doctor_id, clinic_id,
                    appointment_date, start_time, end_time, status, complaint)
                   VALUES (%s, %s, %s, CURRENT_DATE + 2, '10:00', '10:15', 'confirmed',
                           'Genel kontrol ve kronik hastalık takibi')
                   ON CONFLICT DO NOTHING""",
                (patient_row["id"], doctor_row["id"], doctor_row["clinic_id"])
            )
            # İkinci randevu — geçmişe (tamamlanmış)
            cur.execute(
                """INSERT INTO appointments
                   (patient_id, doctor_id, clinic_id,
                    appointment_date, start_time, end_time, status, complaint)
                   VALUES (%s, %s, %s, CURRENT_DATE - 10, '14:00', '14:15', 'completed',
                           'Sağlık raporu talebi')
                   ON CONFLICT DO NOTHING""",
                (patient_row["id"], doctor_row["id"], doctor_row["clinic_id"])
            )
        log.info("  örnek randevular → eklendi (varsa atlandı)")

        # Örnek lab sonuçları
        if patient_row:
            LAB_SAMPLES = [
                ("Hemoglobin",      "14.2",  "g/dL", "12.0", "17.5", "normal",   None),
                ("Glukoz (AKŞ)",   "112",   "mg/dL","70",   "100",  "high",     "Sınır değerde yüksek"),
                ("Kolesterol (Total)","195", "mg/dL","0",    "200",  "normal",   None),
                ("TSH",             "2.1",   "mIU/L","0.4",  "4.0",  "normal",   None),
                ("Kreatinin",       "0.9",   "mg/dL","0.6",  "1.2",  "normal",   None),
                ("LDL Kolesterol",  "142",   "mg/dL","0",    "130",  "high",     "Diyet önerilir"),
            ]
            for test_name, val, unit, ref_l, ref_h, status, notes in LAB_SAMPLES:
                cur.execute(
                    """INSERT INTO lab_results
                       (patient_id, test_name, test_date, result_value,
                        unit, ref_low, ref_high, status, notes)
                       VALUES (%s,%s,CURRENT_DATE - 5,%s,%s,%s,%s,%s,%s)
                       ON CONFLICT DO NOTHING""",
                    (patient_row["id"], test_name, val, unit, ref_l, ref_h, status, notes)
                )
        log.info("  lab sonuçları → eklendi (varsa atlandı)")

    conn.commit()


def main() -> None:
    parser = argparse.ArgumentParser(description="Hasta Randevu DB Başlatıcı")
    parser.add_argument(
        "--reset", action="store_true",
        help="Mevcut tabloları sil ve yeniden oluştur (DİKKAT: tüm veri silinir!)"
    )
    args = parser.parse_args()

    log.info("━" * 60)
    log.info("  Belediye Sağlık İşleri Dijital Randevu Portalı — DB Başlatıcı")
    log.info("━" * 60)
    log.info("Bağlantı: %s@%s:%s/%s",
             os.getenv("DB_USER"), os.getenv("DB_HOST"),
             os.getenv("DB_PORT"), os.getenv("DB_NAME"))

    try:
        from psycopg2.extras import RealDictCursor
        conn = psycopg2.connect(DSN, cursor_factory=RealDictCursor)
        log.info("✓  PostgreSQL bağlantısı kuruldu")
    except psycopg2.OperationalError as e:
        log.critical("✗  Bağlantı başarısız: %s", e)
        sys.exit(1)

    try:
        if args.reset:
            log.warning("⚠  RESET: Tüm tablolar siliniyor…")
            run(conn, SQL_DROP, "Tablolar temizlendi")

        run(conn, SQL_ENUMS,    "ENUM türleri oluşturuldu")
        run(conn, SQL_TABLES,   "Tablolar oluşturuldu")
        run(conn, SQL_VIEWS,    "View'lar oluşturuldu")
        run(conn, SQL_INDEXES,  "İndeksler oluşturuldu")
        run(conn, SQL_TRIGGERS, "Trigger'lar oluşturuldu")

        log.info("")
        log.info("── Seed verisi ekleniyor…")
        seed(conn)

        log.info("")
        log.info("━" * 60)
        log.info("  ✅  Belediye Sağlık İşleri Dijital Randevu Portalı — Veritabanı hazır!")
        log.info("━" * 60)

    except Exception as e:
        log.error("✗  Hata: %s", e)
        conn.rollback()
        sys.exit(1)
    finally:
        conn.close()


if __name__ == "__main__":
    main()
