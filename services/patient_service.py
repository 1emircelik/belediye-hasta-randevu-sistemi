"""
services/patient_service.py
────────────────────────────
Hasta iş mantığı katmanı (Service Layer).

Katman rolü: Domain / İş Mantığı
  - Repository'ye erişen TEK katmandır.
  - İş kurallarını (şifre hashleme, TC doğrulama vb.) burada uygular.
  - Pydantic modellerini alır → Repository'ye dict gönderir → Model döndürür.
  - API / CLI katmanı yalnızca bu servisi çağırır; SQL bilmez.
"""
import hashlib
import logging
import os
from typing import Optional

import psycopg2

from exceptions import BusinessRuleError, DuplicateRecordError, RecordNotFoundError
from models.patient import PatientCreateRequest, PatientResponse, PatientUpdateRequest
from repositories.patient_repository import PatientRepository

logger = logging.getLogger(__name__)


def _hash_password(plain: str) -> str:
    """
    Basit SHA-256 hashleme (demo amaçlı).
    Üretim ortamında bcrypt veya Argon2 kullanın:
        pip install bcrypt
        bcrypt.hashpw(plain.encode(), bcrypt.gensalt()).decode()
    """
    salt = os.urandom(16).hex()
    digest = hashlib.sha256(f"{salt}{plain}".encode()).hexdigest()
    return f"sha256${salt}${digest}"


class PatientService:
    """
    Hasta yönetimi iş mantığı.

    Bağımlılık enjeksiyonu (DI) ile repo alır → test edilebilirlik ↑
    """

    def __init__(self, repository: Optional[PatientRepository] = None) -> None:
        self._repo = repository or PatientRepository()

    # ──────────────────────────────────────────
    # Kayıt Oluştur
    # ──────────────────────────────────────────

    def register_patient(self, request: PatientCreateRequest) -> PatientResponse:
        """
        Yeni hasta kaydı oluşturur.

        İş Kuralları
        ────────────
        1. TC Kimlik Numarası sistemde kayıtlı olmamalı.
        2. E-posta adresi benzersiz olmalı.
        3. Şifre hashlenerek saklanır (düz metin asla).

        Parametreler
        ------------
        request : PatientCreateRequest
            Pydantic modeli (doğrulama zaten yapılmış).

        Döndürür
        --------
        PatientResponse : Oluşturulan hasta bilgileri (şifresiz).
        """
        # Çakışma kontrolü (DB constraint'ten önce erken hata)
        if self._repo.get_by_tc(request.tc_identity_no):
            raise DuplicateRecordError("tc_identity_no", request.tc_identity_no)

        if self._repo.get_by_email(str(request.email)):
            raise DuplicateRecordError("email", request.email)

        data = {
            "tc_identity_no": request.tc_identity_no,
            "first_name":     request.first_name,
            "last_name":      request.last_name,
            "email":          str(request.email),
            "phone":          request.phone,
            "password_hash":  _hash_password(request.password),
            "date_of_birth":  request.date_of_birth,
            "gender":         request.gender,
            "address":        request.address,
        }

        row = self._repo.create(data)
        return PatientResponse(**row)

    # ──────────────────────────────────────────
    # Tek Kayıt Getir
    # ──────────────────────────────────────────

    def get_patient(self, patient_id: int) -> PatientResponse:
        """ID ile hastayı getirir. Bulunamazsa RecordNotFoundError fırlatır."""
        row = self._repo.get_by_id(patient_id)
        return PatientResponse(**row)

    def get_patient_by_tc(self, tc_identity_no: str) -> PatientResponse:
        """TC Kimlik No ile hastayı getirir."""
        row = self._repo.get_by_tc(tc_identity_no)
        if row is None:
            raise RecordNotFoundError("Hasta", tc_identity_no)
        return PatientResponse(**row)

    # ──────────────────────────────────────────
    # Liste Getir
    # ──────────────────────────────────────────

    def list_patients(
        self,
        *,
        is_active: Optional[bool] = True,
        search: Optional[str] = None,
        page: int = 1,
        page_size: int = 20,
    ) -> list[PatientResponse]:
        """
        Hastaları sayfalama ile listeler.

        Parametreler
        ------------
        page      : 1'den başlayan sayfa numarası.
        page_size : Sayfa başına kayıt (max 100).
        """
        if page < 1:
            raise BusinessRuleError("Sayfa numarası en az 1 olmalıdır.")
        page_size = min(page_size, 100)   # Güvenlik: max 100 kayıt

        offset = (page - 1) * page_size
        rows = self._repo.list_all(
            is_active=is_active,
            search=search,
            limit=page_size,
            offset=offset,
        )
        return [PatientResponse(**r) for r in rows]

    # ──────────────────────────────────────────
    # Güncelle
    # ──────────────────────────────────────────

    def update_patient(
        self, patient_id: int, request: PatientUpdateRequest
    ) -> PatientResponse:
        """
        Hastanın bilgilerini kısmen günceller (PATCH semantiği).
        Yalnızca None olmayan alanlar veritabanına yazılır.
        """
        fields = request.model_dump(exclude_none=True)   # None alanları atla

        if not fields:
            raise BusinessRuleError("Güncellenecek en az bir alan gönderilmelidir.")

        # E-posta değişiyorsa çakışma kontrolü
        if "email" in fields:
            existing = self._repo.get_by_email(fields["email"])
            if existing and existing["id"] != patient_id:
                raise DuplicateRecordError("email", fields["email"])

        row = self._repo.update(patient_id, fields)
        return PatientResponse(**row)

    # ──────────────────────────────────────────
    # Pasife Al / Sil
    # ──────────────────────────────────────────

    def deactivate_patient(self, patient_id: int) -> bool:
        """Hastayı pasife alır (soft delete). Randevuları korunur."""
        return self._repo.soft_delete(patient_id)

    def delete_patient(self, patient_id: int) -> bool:
        """
        Hastayı fiziksel siler.

        ⚠️  Üretimde dikkatli kullanın!
        Randevusu olan hasta silinemez (FK RESTRICT).
        """
        logger.warning("Hasta fiziksel silme isteği: id=%s", patient_id)
        return self._repo.hard_delete(patient_id)
