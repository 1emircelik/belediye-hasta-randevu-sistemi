"""
config/settings.py
──────────────────
Uygulama genelinde kullanılan yapılandırma ayarları.
.env dosyasından okunur; doğrudan kod içinde sabit değer kullanılmaz.
"""
import os
from dataclasses import dataclass, field
from dotenv import load_dotenv

load_dotenv()  # .env dosyasını yükle


@dataclass(frozen=True)   # Değiştirilemez (immutable) ayar nesnesi
class DatabaseSettings:
    host: str     = field(default_factory=lambda: os.getenv("DB_HOST", "localhost"))
    port: int     = field(default_factory=lambda: int(os.getenv("DB_PORT", "5432")))
    name: str     = field(default_factory=lambda: os.getenv("DB_NAME", "hasta_randevu"))
    user: str     = field(default_factory=lambda: os.getenv("DB_USER", "postgres"))
    password: str = field(default_factory=lambda: os.getenv("DB_PASSWORD", ""))
    pool_min: int = field(default_factory=lambda: int(os.getenv("DB_POOL_MIN", "2")))
    pool_max: int = field(default_factory=lambda: int(os.getenv("DB_POOL_MAX", "10")))

    @property
    def dsn(self) -> str:
        """PostgreSQL DSN (Data Source Name) / connection string."""
        return (
            f"host={self.host} "
            f"port={self.port} "
            f"dbname={self.name} "
            f"user={self.user} "
            f"password={self.password}"
        )

    @property
    def url(self) -> str:
        """SQLAlchemy tarzı URL formatı (ileride ihtiyaç duyulursa)."""
        return (
            f"postgresql://{self.user}:{self.password}"
            f"@{self.host}:{self.port}/{self.name}"
        )


# Uygulama genelinde tek örnek (Singleton benzeri)
db_settings = DatabaseSettings()
