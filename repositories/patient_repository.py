"""
repositories/patient_repository.py
────────────────────────────────────
Hasta veri erişim katmanı (Repository Pattern).

Katman rolü: Altyapı / Veri Erişim
  - Doğrudan SQL çalıştıran tek katmandır.
  - Parametre bağlama (%s) ile SQL Injection'a karşı koruma.
  - Sonuçları ham dict olarak döndürür; servis katmanı modele çevirir.
  - Veritabanı hataları özel exception'lara dönüştürülür.
"""
import logging
from typing import Any, Optional

import psycopg2

from database.connection import db_pool
from exceptions import (
    DatabaseQueryError,
    DuplicateRecordError,
    RecordNotFoundError,
)

logger = logging.getLogger(__name__)


class PatientRepository:
    """
    users tablosundaki hasta (role='patient') kayıtları için
    Create / Read / Update / Delete metodları.
    """

    # ──────────────────────────────────────────
    # CREATE
    # ──────────────────────────────────────────

    def create(self, data: dict[str, Any]) -> dict:
        """
        Yeni hasta kaydı oluşturur.

        Parametreler
        ------------
        data : dict
            Alanlar: tc_identity_no, first_name, last_name, email,
                     phone, password_hash, date_of_birth, gender, address

        Döndürür
        --------
        dict : Oluşturulan satırın tamamı (id dahil).

        Fırlatır
        --------
        DuplicateRecordError : tc_identity_no veya email zaten kayıtlı.
        DatabaseQueryError   : Başka bir SQL hatası.
        """
        sql = """
            INSERT INTO users (
                tc_identity_no, first_name, last_name, email,
                phone, password_hash, date_of_birth, gender, address,
                role
            ) VALUES (
                %(tc_identity_no)s, %(first_name)s, %(last_name)s, %(email)s,
                %(phone)s, %(password_hash)s, %(date_of_birth)s, %(gender)s, %(address)s,
                'patient'
            )
            RETURNING
                id, tc_identity_no, first_name, last_name, email,
                phone, date_of_birth, gender, address,
                is_active, created_at, updated_at;
        """
        try:
            with db_pool.get_cursor() as cur:
                cur.execute(sql, data)
                row = cur.fetchone()
                logger.info("Hasta oluşturuldu: id=%s, tc=%s", row["id"], row["tc_identity_no"])
                return dict(row)

        except psycopg2.errors.UniqueViolation as exc:
            # Hangi alan çakışıyor? (constraint adından anlıyoruz)
            detail = str(exc.diag.constraint_name or "")
            if "tc_identity_no" in detail:
                raise DuplicateRecordError("tc_identity_no", data.get("tc_identity_no")) from exc
            if "email" in detail:
                raise DuplicateRecordError("email", data.get("email")) from exc
            raise DuplicateRecordError("bilinmeyen alan", detail) from exc

        except psycopg2.Error as exc:
            logger.error("Hasta oluşturma hatası: %s", exc)
            raise DatabaseQueryError(str(exc)) from exc

    # ──────────────────────────────────────────
    # READ — Tekil
    # ──────────────────────────────────────────

    def get_by_id(self, patient_id: int) -> dict:
        """
        ID ile hasta getirir.

        Fırlatır
        --------
        RecordNotFoundError : Kayıt bulunamazsa.
        """
        sql = """
            SELECT id, tc_identity_no, first_name, last_name, email,
                   phone, date_of_birth, gender, address,
                   is_active, created_at, updated_at
            FROM   users
            WHERE  id = %s AND role = 'patient';
        """
        try:
            with db_pool.get_cursor(commit=False) as cur:
                cur.execute(sql, (patient_id,))
                row = cur.fetchone()

            if row is None:
                raise RecordNotFoundError("Hasta", patient_id)
            return dict(row)

        except RecordNotFoundError:
            raise
        except psycopg2.Error as exc:
            logger.error("get_by_id hatası (id=%s): %s", patient_id, exc)
            raise DatabaseQueryError(str(exc)) from exc

    def get_by_tc(self, tc_identity_no: str) -> Optional[dict]:
        """TC Kimlik No ile hasta getirir; bulunamazsa None döner."""
        sql = """
            SELECT id, tc_identity_no, first_name, last_name, email,
                   phone, date_of_birth, gender, address,
                   is_active, created_at, updated_at
            FROM   users
            WHERE  tc_identity_no = %s AND role = 'patient';
        """
        try:
            with db_pool.get_cursor(commit=False) as cur:
                cur.execute(sql, (tc_identity_no,))
                row = cur.fetchone()
            return dict(row) if row else None

        except psycopg2.Error as exc:
            logger.error("get_by_tc hatası: %s", exc)
            raise DatabaseQueryError(str(exc)) from exc

    def get_by_email(self, email: str) -> Optional[dict]:
        """E-posta adresiyle hasta getirir; bulunamazsa None döner."""
        sql = """
            SELECT id, tc_identity_no, first_name, last_name, email,
                   phone, date_of_birth, gender, address,
                   is_active, created_at, updated_at
            FROM   users
            WHERE  email = %s AND role = 'patient';
        """
        try:
            with db_pool.get_cursor(commit=False) as cur:
                cur.execute(sql, (email,))
                row = cur.fetchone()
            return dict(row) if row else None

        except psycopg2.Error as exc:
            logger.error("get_by_email hatası: %s", exc)
            raise DatabaseQueryError(str(exc)) from exc

    # ──────────────────────────────────────────
    # READ — Liste
    # ──────────────────────────────────────────

    def list_all(
        self,
        *,
        is_active: Optional[bool] = None,
        search: Optional[str] = None,
        limit: int = 20,
        offset: int = 0,
    ) -> list[dict]:
        """
        Hasta listesini sayfalama (pagination) ile döndürür.

        Parametreler
        ------------
        is_active : bool | None
            True → sadece aktif, False → sadece pasif, None → hepsi.
        search : str | None
            Ad, soyad veya TC'de arama (ILIKE).
        limit / offset : Sayfalama.
        """
        conditions = ["role = 'patient'"]
        params: list[Any] = []

        if is_active is not None:
            conditions.append("is_active = %s")
            params.append(is_active)

        if search:
            conditions.append(
                "(first_name ILIKE %s OR last_name ILIKE %s OR tc_identity_no LIKE %s)"
            )
            pattern = f"%{search}%"
            params.extend([pattern, pattern, pattern])

        where_clause = " AND ".join(conditions)

        sql = f"""
            SELECT id, tc_identity_no, first_name, last_name, email,
                   phone, date_of_birth, gender, address,
                   is_active, created_at, updated_at
            FROM   users
            WHERE  {where_clause}
            ORDER BY created_at DESC
            LIMIT  %s OFFSET %s;
        """
        params.extend([limit, offset])

        try:
            with db_pool.get_cursor(commit=False) as cur:
                cur.execute(sql, params)
                rows = cur.fetchall()
            return [dict(r) for r in rows]

        except psycopg2.Error as exc:
            logger.error("list_all hatası: %s", exc)
            raise DatabaseQueryError(str(exc)) from exc

    # ──────────────────────────────────────────
    # UPDATE
    # ──────────────────────────────────────────

    def update(self, patient_id: int, fields: dict[str, Any]) -> dict:
        """
        Sadece gönderilen alanları günceller (dinamik SET).

        Parametreler
        ------------
        patient_id : int
        fields     : dict — güncellenecek alan:değer çiftleri.

        Fırlatır
        --------
        ValueError          : Güncellenecek alan gönderilmemişse.
        RecordNotFoundError : Kayıt bulunamazsa.
        DuplicateRecordError: E-posta çakışırsa.
        """
        if not fields:
            raise ValueError("Güncellenecek en az bir alan gereklidir.")

        set_parts = [f"{key} = %({key})s" for key in fields]
        set_clause = ", ".join(set_parts)

        sql = f"""
            UPDATE users
            SET    {set_clause}
            WHERE  id = %(id)s AND role = 'patient'
            RETURNING
                id, tc_identity_no, first_name, last_name, email,
                phone, date_of_birth, gender, address,
                is_active, created_at, updated_at;
        """
        fields["id"] = patient_id

        try:
            with db_pool.get_cursor() as cur:
                cur.execute(sql, fields)
                row = cur.fetchone()

            if row is None:
                raise RecordNotFoundError("Hasta", patient_id)

            logger.info("Hasta güncellendi: id=%s", patient_id)
            return dict(row)

        except RecordNotFoundError:
            raise
        except psycopg2.errors.UniqueViolation as exc:
            raise DuplicateRecordError("email", fields.get("email")) from exc
        except psycopg2.Error as exc:
            logger.error("update hatası (id=%s): %s", patient_id, exc)
            raise DatabaseQueryError(str(exc)) from exc

    # ──────────────────────────────────────────
    # DELETE — Soft Delete (Pasife Al)
    # ──────────────────────────────────────────

    def soft_delete(self, patient_id: int) -> bool:
        """
        Hastayı fiziksel silmek yerine pasife alır (is_active = FALSE).
        Bu yaklaşım MHRS gibi sistemlerde veri bütünlüğü için tercih edilir.

        Döndürür
        --------
        bool : İşlem başarılıysa True.

        Fırlatır
        --------
        RecordNotFoundError : Kayıt bulunamazsa.
        """
        sql = """
            UPDATE users
            SET    is_active = FALSE
            WHERE  id = %s AND role = 'patient' AND is_active = TRUE
            RETURNING id;
        """
        try:
            with db_pool.get_cursor() as cur:
                cur.execute(sql, (patient_id,))
                row = cur.fetchone()

            if row is None:
                raise RecordNotFoundError("Hasta", patient_id)

            logger.info("Hasta pasife alındı: id=%s", patient_id)
            return True

        except RecordNotFoundError:
            raise
        except psycopg2.Error as exc:
            logger.error("soft_delete hatası (id=%s): %s", patient_id, exc)
            raise DatabaseQueryError(str(exc)) from exc

    def hard_delete(self, patient_id: int) -> bool:
        """
        Fiziksel silme. Yalnızca test/admin ortamında kullanılmalıdır.
        Randevusu olan hasta silinemez (FK RESTRICT kısıtı devreye girer).
        """
        sql = "DELETE FROM users WHERE id = %s AND role = 'patient' RETURNING id;"
        try:
            with db_pool.get_cursor() as cur:
                cur.execute(sql, (patient_id,))
                row = cur.fetchone()

            if row is None:
                raise RecordNotFoundError("Hasta", patient_id)

            logger.warning("Hasta kalıcı olarak silindi: id=%s", patient_id)
            return True

        except RecordNotFoundError:
            raise
        except psycopg2.errors.ForeignKeyViolation as exc:
            raise DatabaseQueryError(
                "Bu hastanın randevuları bulunduğundan silinemez."
            ) from exc
        except psycopg2.Error as exc:
            raise DatabaseQueryError(str(exc)) from exc
