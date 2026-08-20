# 🏥 Belediye Sağlık İşleri Müdürlüğü - Dijital Randevu Portalı

Belediye sağlık merkezleri için geliştirilmiş; vatandaşların poliklinik ve hekim seçerek randevu alabildiği, hekimlerin günlük hasta ve muayene süreçlerini yönetebildiği, yöneticilerin ise poliklinik, hekim ve randevu istatistiklerini denetleyebildiği tam kapsamlı bir **Sağlık Otomasyon ve Randevu Yönetim Sistemi**dir.

---

## 🚀 Temel Özellikler

### 👤 Hasta Portalı
- **4 Adımlı Randevu Sihirbazı:** Poliklinik seçimi, hekim seçimi, tarih/saat slot belirleme ve randevu onay akışı.
- **TC Kimlik / KVKK Doğrulaması:** Güvenli hasta kaydı ve randevu takibi.
- **Randevu Yönetimi:** Aktif randevuları görüntüleme ve iptal edebilme.

### 🩺 Doktor Portalı
- **Sıradaki Hasta Paneli:** Anlık muayene sırası ve bekleme listesi gösterimi.
- **Hasta Listesi & Randevular:** Günlük, gelecek ve geçmiş hasta kayıtlarının listelenmesi.
- **Muayene Notları:** Muayene tamamlama ve tanı/tedavi notu ekleme.

### 🛡️ Yönetici (Admin) Paneli
- **KPI & Dashboard:** Kayıtlı hasta, aktif hekim, poliklinik sayıları ve iptal oranları istatistiği.
- **Hekim Yönetimi:** Yeni hekim tanımlama, birim atama ve aktiflik durumu değiştirme.
- **Birim (Poliklinik) Yönetimi:** Klinik kapasitesi ve kat/iletişim bilgileri yönetimi.
- **Randevu Denetimi:** Sistem genelindeki tüm randevuların geçmişini inceleme ve loglama.

---

## 🛠️ Kullanılan Teknolojiler & Mimari

- **Backend:** Python, Flask, Flask-JWT-Extended, bcrypt
- **Veritabanı:** PostgreSQL (Psycopg2 / Connection Pooling)
- **Frontend:** Vanilla JavaScript (ES6+), HTML5, Modern Responsive CSS
- **İkon Seti & UI:** Lucide SVG İkonları, Enterprise Slate Tasarım Sistemi
- **Güvenlik:** JWT Tabanlı Rol Yetkilendirme (Hasta, Doktor, Admin), Parola Hashleme (bcrypt), Rota Korumaları (Role-Guard)

---

## 📂 Proje Dizin Yapısı

```text
├── config/              # Çevre değişkenleri ve DB bağlantı havuzu
├── database/            # Veritabanı bağlantı yöneticisi
├── models/              # Veri modelleri (User, Doctor, Appointment vb.)
├── repositories/        # SQL sorguları ve veri erişim katmanı (DAO)
├── services/            # İş mantığı (Business Logic) katmanı
├── scripts/             # DB migration ve seed (örnek veri) scriptleri
├── frontend/            # HTML sayfaları, CSS stilleri ve JS modülleri
├── server.py            # Flask API sunucusu ve endpoint tanımları
└── requirements.txt     # Python bağımlılıkları
