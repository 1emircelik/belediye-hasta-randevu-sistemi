import os
import sys
import psycopg2

# Proje kökünü path'e ekle
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, PROJECT_ROOT)
from config.settings import db_settings

DSN = db_settings.dsn

VIEW_SQL = """
CREATE OR REPLACE VIEW v_appointment_details AS
SELECT 
    a.id AS appointment_id,
    a.appointment_date,
    a.start_time,
    a.end_time,
    a.status,
    p.first_name || ' ' || p.last_name AS patient_name,
    p.tc_identity_no AS patient_tc,
    d.title || ' ' || d_user.first_name || ' ' || d_user.last_name AS doctor_name,
    c.name AS clinic_name,
    a.complaint,
    a.created_at
FROM appointments a
JOIN users p ON a.patient_id = p.id
JOIN doctors d ON a.doctor_id = d.id
JOIN users d_user ON d.user_id = d_user.id
JOIN clinics c ON a.clinic_id = c.id
ORDER BY a.appointment_date DESC, a.start_time DESC;
"""

def main():
    try:
        conn = psycopg2.connect(DSN)
        with conn.cursor() as cur:
            cur.execute(VIEW_SQL)
        conn.commit()
        print("View 'v_appointment_details' başarıyla oluşturuldu!")
    except Exception as e:
        print(f"Hata: {e}")
    finally:
        if 'conn' in locals():
            conn.close()

if __name__ == "__main__":
    main()
