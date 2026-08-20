"""
database/connection.py
──────────────────────
PostgreSQL bağlantı havuzu (Connection Pool) yöneticisi.

Katman rolü: Altyapı (Infrastructure)
  - Uygulama genelinde tek bir havuz örneği (Singleton) tutar.
  - context manager ile bağlantı kiralama / iade işlemi güvenli yapılır.
  - Tüm veritabanı hataları bu katmanda yakalanıp özel exception'lara çevrilir.
"""
import logging
from contextlib import contextmanager
from typing import Generator

import psycopg2
from psycopg2 import pool, sql, OperationalError, DatabaseError
from psycopg2.extras import RealDictCursor  # Satırları dict olarak döndürür

from config.settings import db_settings
from exceptions import DatabaseConnectionError, DatabaseQueryError

logger = logging.getLogger(__name__)


class DatabasePool:
    """
    psycopg2 ThreadedConnectionPool üzerinde güvenli bir sarmalayıcı.

    Kullanım:
        db_pool = DatabasePool()
        db_pool.initialize()

        with db_pool.get_cursor() as cursor:
            cursor.execute("SELECT 1")
    """

    _instance: "DatabasePool | None" = None   # Singleton desteği

    def __new__(cls) -> "DatabasePool":
        if cls._instance is None:
            cls._instance = super().__new__(cls)
            cls._instance._pool: pool.ThreadedConnectionPool | None = None
        return cls._instance

    # ──────────────────────────────────────────────
    # Havuz Yönetimi
    # ──────────────────────────────────────────────

    def initialize(self) -> None:
        """Bağlantı havuzunu oluşturur. Uygulama başlangıcında bir kez çağrılır."""
        if self._pool is not None:
            logger.warning("Bağlantı havuzu zaten başlatılmış, tekrar başlatılmıyor.")
            return

        try:
            self._pool = psycopg2.pool.ThreadedConnectionPool(
                minconn=db_settings.pool_min,
                maxconn=db_settings.pool_max,
                dsn=db_settings.dsn,
                cursor_factory=RealDictCursor,   # Sonuçlar dict olarak gelir
            )
            logger.info(
                "PostgreSQL bağlantı havuzu başlatıldı. "
                "(%d–%d bağlantı) Host: %s/%s",
                db_settings.pool_min,
                db_settings.pool_max,
                db_settings.host,
                db_settings.name,
            )
        except OperationalError as exc:
            logger.critical("Veritabanına bağlanılamadı: %s", exc)
            raise DatabaseConnectionError(
                f"PostgreSQL bağlantısı başarısız: {exc}"
            ) from exc

    def close(self) -> None:
        """Tüm bağlantıları kapatır. Uygulama kapanırken çağrılır."""
        if self._pool:
            self._pool.closeall()
            self._pool = None
            logger.info("PostgreSQL bağlantı havuzu kapatıldı.")

    def _get_pool(self) -> pool.ThreadedConnectionPool:
        if self._pool is None:
            raise DatabaseConnectionError(
                "Bağlantı havuzu başlatılmamış. Önce initialize() çağırın."
            )
        return self._pool

    # ──────────────────────────────────────────────
    # Context Manager: Bağlantı Kiralama
    # ──────────────────────────────────────────────

    @contextmanager
    def get_connection(self) -> Generator:
        """
        Havuzdan bir bağlantı kiralar, işlem bitince iade eder.

        with db_pool.get_connection() as conn:
            ...
        """
        conn = None
        try:
            conn = self._get_pool().getconn()
            yield conn
        except DatabaseError as exc:
            if conn:
                conn.rollback()
            logger.error("Veritabanı hatası: %s", exc)
            raise DatabaseQueryError(str(exc)) from exc
        finally:
            if conn:
                self._get_pool().putconn(conn)

    @contextmanager
    def get_cursor(self, commit: bool = True) -> Generator:
        """
        Havuzdan bağlantı alır ve bir cursor açar.
        İşlem başarıyla tamamlanırsa commit, hata olursa rollback yapar.

        Parametreler
        ------------
        commit : bool
            False geçilirse SELECT gibi salt-okunur işlemlerde commit atlanır.

        Kullanım
        --------
        with db_pool.get_cursor() as cur:
            cur.execute("INSERT INTO users ...")
        """
        with self.get_connection() as conn:
            cursor = conn.cursor()
            try:
                yield cursor
                if commit:
                    conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                cursor.close()

    # ──────────────────────────────────────────────
    # Yardımcılar
    # ──────────────────────────────────────────────

    def health_check(self) -> bool:
        """Veritabanı bağlantısının sağlıklı olup olmadığını test eder."""
        try:
            with self.get_cursor(commit=False) as cur:
                cur.execute("SELECT 1")
            return True
        except Exception as exc:
            logger.error("Health check başarısız: %s", exc)
            return False


# ──────────────────────────────────────────────
# Uygulama genelinde tek havuz örneği
# ──────────────────────────────────────────────
db_pool = DatabasePool()
