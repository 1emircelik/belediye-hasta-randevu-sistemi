"""
exceptions.py
─────────────
Uygulama genelinde kullanılan özel hata (exception) hiyerarşisi.

Avantaj: Üst katmanlar (service, API) veritabanı kütüphanesine
(psycopg2) bağımlı kalmadan hataları yönetebilir.
"""


class AppBaseException(Exception):
    """Tüm uygulama hatalarının temel sınıfı."""


# ── Veritabanı Hataları ───────────────────────
class DatabaseException(AppBaseException):
    """Veritabanı ile ilgili genel hata."""


class DatabaseConnectionError(DatabaseException):
    """Bağlantı kurulamadığında fırlatılır."""


class DatabaseQueryError(DatabaseException):
    """SQL sorgusu başarısız olduğunda fırlatılır."""


class RecordNotFoundError(DatabaseException):
    """Sorgu sonucu bulunamadığında fırlatılır."""

    def __init__(self, entity: str, identifier: object) -> None:
        super().__init__(f"{entity} bulunamadı: {identifier!r}")
        self.entity = entity
        self.identifier = identifier


class DuplicateRecordError(DatabaseException):
    """Benzersizlik kısıtı ihlal edildiğinde fırlatılır (UNIQUE constraint)."""

    def __init__(self, field: str, value: object) -> None:
        super().__init__(f"'{field}' alanında zaten kayıtlı bir değer var: {value!r}")
        self.field = field
        self.value = value


# ── İş Mantığı Hataları ───────────────────────
class ValidationError(AppBaseException):
    """Girdi doğrulaması başarısız olduğunda fırlatılır."""


class BusinessRuleError(AppBaseException):
    """İş kuralı ihlal edildiğinde fırlatılır."""
