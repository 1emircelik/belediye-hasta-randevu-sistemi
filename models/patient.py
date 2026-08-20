"""
models/patient.py
─────────────────
Hasta ile ilgili Pydantic veri modelleri.

Katman rolü: Domain / Model
  - Pydantic v2 ile tip doğrulama ve serializasyon.
  - Her use-case için ayrı model (Input / Output ayrımı).
"""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Optional

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator


# ─────────────────────────────────────────────
# Yardımcı Doğrulayıcılar
# ─────────────────────────────────────────────

def _validate_tc(value: str) -> str:
    """TC Kimlik Numarası doğrulama (uzunluk + algoritma kontrolü)."""
    if not re.fullmatch(r"\d{11}", value):
        raise ValueError("TC Kimlik Numarası 11 rakamdan oluşmalıdır.")
    digits = [int(d) for d in value]
    if digits[0] == 0:
        raise ValueError("TC Kimlik Numarası 0 ile başlayamaz.")
    # Resmi algoritma kontrolü
    odd_sum  = sum(digits[i] for i in range(0, 9, 2))
    even_sum = sum(digits[i] for i in range(1, 8, 2))
    if (odd_sum * 7 - even_sum) % 10 != digits[9]:
        raise ValueError("Geçersiz TC Kimlik Numarası.")
    if sum(digits[:10]) % 10 != digits[10]:
        raise ValueError("Geçersiz TC Kimlik Numarası.")
    return value


def _validate_phone(value: Optional[str]) -> Optional[str]:
    """Türkiye formatında telefon numarası: 05xx xxx xx xx."""
    if value is None:
        return value
    cleaned = re.sub(r"[\s\-\(\)]", "", value)
    if not re.fullmatch(r"0[5]\d{9}", cleaned):
        raise ValueError("Telefon numarası 05xx ile başlayan 11 haneli formatta olmalıdır.")
    return cleaned


# ─────────────────────────────────────────────
# Modeller
# ─────────────────────────────────────────────

class PatientCreateRequest(BaseModel):
    """
    Hasta kaydı oluşturma için giriş modeli.
    Servis katmanı ve API bu modeli kullanır.
    """
    tc_identity_no: str         = Field(..., description="11 haneli TC Kimlik No")
    first_name:     str         = Field(..., min_length=2, max_length=100)
    last_name:      str         = Field(..., min_length=2, max_length=100)
    email:          EmailStr    = Field(..., description="Geçerli e-posta adresi")
    phone:          Optional[str] = Field(None, description="05xx xxx xx xx formatı")
    password:       str         = Field(..., min_length=8, description="En az 8 karakter")
    date_of_birth:  Optional[date] = Field(None, description="YYYY-MM-DD")
    gender:         Optional[str]  = Field(None, pattern="^(male|female|other)$")
    address:        Optional[str]  = Field(None, max_length=500)

    @field_validator("tc_identity_no")
    @classmethod
    def validate_tc(cls, v: str) -> str:
        return _validate_tc(v)

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v: Optional[str]) -> Optional[str]:
        return _validate_phone(v)

    @field_validator("first_name", "last_name")
    @classmethod
    def capitalize_name(cls, v: str) -> str:
        return v.strip().title()

    @model_validator(mode="after")
    def validate_age(self) -> "PatientCreateRequest":
        if self.date_of_birth:
            age = (date.today() - self.date_of_birth).days // 365
            if age < 0 or age > 150:
                raise ValueError("Geçersiz doğum tarihi.")
        return self


class PatientUpdateRequest(BaseModel):
    """
    Hasta güncelleme modeli — tüm alanlar isteğe bağlı (PATCH semantiği).
    Sadece gönderilen alanlar güncellenir.
    """
    first_name:    Optional[str]  = Field(None, min_length=2, max_length=100)
    last_name:     Optional[str]  = Field(None, min_length=2, max_length=100)
    email:         Optional[EmailStr] = None
    phone:         Optional[str]  = None
    date_of_birth: Optional[date] = None
    gender:        Optional[str]  = Field(None, pattern="^(male|female|other)$")
    address:       Optional[str]  = Field(None, max_length=500)

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v: Optional[str]) -> Optional[str]:
        return _validate_phone(v)


class PatientResponse(BaseModel):
    """
    Hasta verisi döndürme modeli.
    Hassas alanlar (password_hash) bu modelde YOK.
    """
    id:             int
    tc_identity_no: str
    first_name:     str
    last_name:      str
    email:          str
    phone:          Optional[str]
    date_of_birth:  Optional[date]
    gender:         Optional[str]
    address:        Optional[str]
    is_active:      bool
    created_at:     datetime
    updated_at:     datetime

    model_config = {"from_attributes": True}

    @property
    def full_name(self) -> str:
        return f"{self.first_name} {self.last_name}"
