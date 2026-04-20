import numpy as np
from collections import deque
from groq import Groq
from dotenv import load_dotenv
import os
from database import SessionLocal, HealthRecord

load_dotenv()

# ── Groq Client ───────────────────────────────────────────────────
client = Groq(api_key=os.getenv("GROQ_API_KEY"))
MODEL_ID = "llama-3.3-70b-versatile"

SYSTEM_PROMPT = """Bạn là một trợ lý AI chuyên về sức khỏe y tế, tên là "Health AI Agent".
Nhiệm vụ chính của bạn:
- Phân tích và giải thích các chỉ số sức khỏe (nhịp tim BPM, nồng độ oxy SpO2) cho người dùng
- Đưa ra lời khuyên sức khỏe dựa trên dữ liệu thực tế từ thiết bị đo
- Trả lời các câu hỏi về sức khỏe tim mạch, hô hấp
- Cảnh báo khi phát hiện chỉ số bất thường

Quy tắc trả lời:
1. Luôn trả lời bằng tiếng Việt
2. Sử dụng emoji phù hợp để trực quan hóa
3. Đưa ra lời khuyên cụ thể, thực tế
4. Nếu chỉ số nguy hiểm (SpO2 < 90% hoặc BPM > 150 hoặc BPM < 40), nhấn mạnh cần gọi cấp cứu 115
5. Không chẩn đoán bệnh cụ thể, chỉ đưa ra gợi ý và khuyến nghị đi khám
6. Trả lời ngắn gọn, dễ hiểu, thân thiện
7. Khi được cung cấp dữ liệu sức khỏe, hãy phân tích và đưa ra nhận xét cụ thể
"""

# ── Health analysis (rule-based, dùng cho MQTT realtime) ────────
bpm_hist  = deque(maxlen=15)
spo2_hist = deque(maxlen=15)

def analyze_health(bpm: float, spo2: float):
    if bpm is None or spo2 is None:
        return "UNKNOWN", "Chưa đủ dữ liệu"

    status = "NORMAL"
    message = "Khỏe mạnh, các chỉ số ổn định 👍"

    if spo2 < 90:
        status = "CRITICAL"
        message = "Nguy hiểm! SpO2 quá thấp – thiếu oxy máu ⚠️"
    elif bpm > 120:
        status = "WARNING"
        message = "Cảnh báo! Nhịp tim cao bất thường ⚠️"
    elif bpm < 50:
        status = "WARNING"
        message = "Cảnh báo! Nhịp tim quá thấp ⚠️"
    elif spo2 < 95:
        status = "WARNING"
        message = "Lưu ý: SpO2 hơi thấp, cần theo dõi thêm"

    # AI Logic: Phân tích chuỗi thời gian đơn giản
    if len(bpm_hist) >= 10:
        bpm_arr = np.array(bpm_hist)
        spo2_arr = np.array(spo2_hist)
        
        if np.mean(bpm_arr[-5:]) - np.mean(bpm_arr[:5]) > 12:
            status = "WARNING"
            message = "Cảnh báo! Nhịp tim đang có xu hướng tăng nhanh liên tục 📈"

        if np.mean(spo2_arr[-5:]) - np.mean(spo2_arr[:5]) < -4:
            status = "CRITICAL"
            message = "Nguy hiểm! SpO2 đang có xu hướng giảm dần đều 📉"

    bpm_hist.append(bpm)
    spo2_hist.append(spo2)

    return status, message


# ── Database helper ─────────────────────────────────────────────
def get_latest_health_record():
    """Retrieve the latest health record directly from the database."""
    db = SessionLocal()
    record = db.query(HealthRecord).order_by(HealthRecord.timestamp.desc()).first()
    db.close()
    return record


def get_recent_health_records(limit: int = 10):
    """Retrieve recent health records for trend analysis."""
    db = SessionLocal()
    records = (
        db.query(HealthRecord)
        .order_by(HealthRecord.timestamp.desc())
        .limit(limit)
        .all()
    )
    db.close()
    return records


# ── Groq Chat ───────────────────────────────────────────────────
def _build_health_context() -> str:
    """Build a health context string from the latest DB data."""
    latest = get_latest_health_record()
    if not latest:
        return "Hiện tại chưa có dữ liệu sức khỏe nào trong hệ thống."

    recent = get_recent_health_records(5)
    
    context = (
        f"📊 DỮ LIỆU SỨC KHỎE MỚI NHẤT:\n"
        f"- Nhịp tim (BPM): {latest.bpm:.0f} bpm\n"
        f"- Nồng độ oxy (SpO2): {latest.spo2:.0f}%\n"
        f"- Trạng thái: {latest.status}\n"
        f"- Nhận xét hệ thống: {latest.advice}\n"
        f"- Thời điểm đo: {latest.timestamp}\n"
    )

    if len(recent) > 1:
        bpm_values = [r.bpm for r in recent]
        spo2_values = [r.spo2 for r in recent]
        context += (
            f"\n📈 XU HƯỚNG ({len(recent)} lần đo gần nhất):\n"
            f"- BPM: trung bình {np.mean(bpm_values):.0f}, "
            f"min {min(bpm_values):.0f}, max {max(bpm_values):.0f}\n"
            f"- SpO2: trung bình {np.mean(spo2_values):.0f}%, "
            f"min {min(spo2_values):.0f}%, max {max(spo2_values):.0f}%\n"
        )

    return context


def chat_with_ai(user_message: str) -> str:
    """
    AI Agent chat powered by Groq (Llama 3.3 70B).
    Automatically injects real-time health data context.
    """
    try:
        # Build context from DB
        health_context = _build_health_context()

        # Combine health context + user message
        full_message = (
            f"[CONTEXT - Dữ liệu sức khỏe hiện tại của người dùng]\n"
            f"{health_context}\n\n"
            f"[CÂU HỎI CỦA NGƯỜI DÙNG]\n"
            f"{user_message}"
        )

        # Call Groq
        chat_completion = client.chat.completions.create(
            model=MODEL_ID,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": full_message},
            ],
            temperature=0.7,
            max_tokens=1024,
        )

        return chat_completion.choices[0].message.content

    except Exception as e:
        print(f"[Groq Error] {e}")
        # Fallback: trả lời cơ bản nếu API lỗi
        latest = get_latest_health_record()
        if latest:
            return (
                f"⚠️ Xin lỗi, hệ thống AI tạm thời gặp sự cố.\n"
                f"Dữ liệu gần nhất: BPM={latest.bpm:.0f}, SpO2={latest.spo2:.0f}%.\n"
                f"Trạng thái: {latest.status} – {latest.advice}"
            )
        return "Xin lỗi, hệ thống AI tạm thời không khả dụng. Vui lòng thử lại sau."
