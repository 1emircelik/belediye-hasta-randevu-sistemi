"""
main.py
───────
Katmanlı mimarinin kullanım örneği.
Gerçek projede bu dosyanın yerini FastAPI/Flask router'ı alır.
"""
import logging
import sys

from database.connection import db_pool
from exceptions import AppBaseException, DuplicateRecordError, RecordNotFoundError
from models.patient import PatientCreateRequest, PatientUpdateRequest
from services.patient_service import PatientService

# ── Loglama Yapılandırması ─────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger(__name__)


def main() -> None:
    # 1. Bağlantı havuzunu başlat
    db_pool.initialize()

    # 2. Health check
    if not db_pool.health_check():
        logger.critical("Veritabanı erişilemiyor, uygulama durduruluyor.")
        sys.exit(1)

    service = PatientService()

    # ── CREATE ───────────────────────────────────
    print("\n" + "═" * 55)
    print("  HASTA KAYDI OLUŞTURMA")
    print("═" * 55)

    try:
        new_patient = service.register_patient(
            PatientCreateRequest(
                tc_identity_no="10000000146",   # Geçerli TC (algoritma uyumlu)
                first_name="Ahmet",
                last_name="Yılmaz",
                email="ahmet.yilmaz@test.com",
                phone="05551234567",
                password="Gizli@1234",
                date_of_birth="1990-05-15",
                gender="male",
                address="Ankara, Çankaya",
            )
        )
        print(f"✅  Kayıt oluşturuldu  → ID: {new_patient.id} | {new_patient.full_name}")

    except DuplicateRecordError as e:
        print(f"⚠️   Çakışma: {e}")

    # ── READ (ID ile) ─────────────────────────────
    print("\n── GET by ID ──────────────────────────────────")
    try:
        patient = service.get_patient(1)
        print(f"📋  {patient.full_name} | TC: {patient.tc_identity_no} | 📧 {patient.email}")
    except RecordNotFoundError as e:
        print(f"🔍  {e}")

    # ── LIST ──────────────────────────────────────
    print("\n── LISTE (sayfa 1, 5 kayıt) ───────────────────")
    patients = service.list_patients(page=1, page_size=5, search="Ahmet")
    for p in patients:
        print(f"   • [{p.id}] {p.full_name} — {p.email}")

    # ── UPDATE ───────────────────────────────────
    print("\n── GÜNCELLE ───────────────────────────────────")
    try:
        updated = service.update_patient(
            1,
            PatientUpdateRequest(phone="05559876543", address="İstanbul, Kadıköy"),
        )
        print(f"✏️   Güncellendi → Tel: {updated.phone} | Adres: {updated.address}")
    except (RecordNotFoundError, DuplicateRecordError) as e:
        print(f"⚠️   {e}")

    # ── SOFT DELETE ───────────────────────────────
    print("\n── PASİFE AL ──────────────────────────────────")
    try:
        service.deactivate_patient(1)
        print("🗑️   Hasta pasife alındı.")
    except RecordNotFoundError as e:
        print(f"🔍  {e}")

    # 3. Havuzu kapat
    db_pool.close()
    print("\n✅  Tüm işlemler tamamlandı.\n")


if __name__ == "__main__":
    try:
        main()
    except AppBaseException as exc:
        logger.critical("Kritik hata: %s", exc)
        sys.exit(1)
