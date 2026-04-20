import smtplib
from email.message import EmailMessage
import os
from dotenv import load_dotenv

# Load biến môi trường từ file .env
load_dotenv()

SENDER_EMAIL = os.getenv("SENDER_EMAIL")
SENDER_PASSWORD = os.getenv("SENDER_PASSWORD")
RECEIVER_EMAIL = os.getenv("RECEIVER_EMAIL")

def send_health_email(bpm: float, spo2: float, status: str, advice: str):
    """
    Gửi email cảnh báo khẩn cấp khi phát hiện chỉ số sức khỏe bất thường.
    """
    # Nếu chưa cấu hình thông tin mạng, bỏ qua
    if not SENDER_EMAIL or not SENDER_PASSWORD or not RECEIVER_EMAIL or SENDER_EMAIL == "your_email@gmail.com":
        print("⚠️ Chưa cấu hình Email trong file .env. Bỏ qua gửi email.")
        return

    # Chọn màu cảnh báo
    color = "#ef4444" if status == "CRITICAL" else "#f59e0b"
    title = "🚨 KHẨN CẤP: DẤU HIỆU SỨC KHỎE NGUY HIỂM" if status == "CRITICAL" else "⚠️ Cảnh báo: Chỉ số bất thường"

    msg = EmailMessage()
    msg["Subject"] = f"{title} - Hệ thống Health AI"
    msg["From"] = SENDER_EMAIL
    msg["To"] = RECEIVER_EMAIL

    # Soạn nội dung HTML
    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            body {{ font-family: Arial, sans-serif; color: #333; }}
            .container {{ border: 2px solid {color}; border-radius: 8px; padding: 20px; max-width: 600px; }}
            .header {{ background-color: {color}; color: white; padding: 10px; text-align: center; border-radius: 4px; }}
            .metrics {{ font-size: 1.2em; font-weight: bold; margin: 20px 0; }}
            .bpm {{ color: #ef4444; }}
            .spo2 {{ color: #06b6d4; }}
            .advice {{ background-color: #f8fafc; padding: 15px; border-left: 4px solid {color}; font-size: 1.1em; }}
            .footer {{ margin-top: 30px; font-size: 0.8em; color: #666; text-align: center; }}
        </style>
    </head>
    <body>
        <div class="container">
            <h2 class="header">{title}</h2>
            <p>Hệ thống vừa phát hiện sự thay đổi bất thường trong chỉ số sức khỏe của bạn:</p>
            
            <div class="metrics">
                ❤️ Nhịp tim (BPM): <span class="bpm">{bpm:.0f} bpm</span><br>
                🫁 Nồng độ Oxy (SpO2): <span class="spo2">{spo2:.0f}%</span>
            </div>

            <p><strong>Trạng thái AI chẩn đoán:</strong> {status}</p>

            <div class="advice">
                <strong>💡 Khuyến nghị y tế:</strong><br>
                {advice}
            </div>

            <p><em>Xin vui lòng kiểm tra lại thiết bị hoặc chú ý theo dõi sức khỏe ngay lập tức!</em></p>
            
            <div class="footer">
                Đây là email tự động từ DTM E-SMART Health AI Agent.<br>
                Vui lòng không phản hồi email này.
            </div>
        </div>
    </body>
    </html>
    """
    
    msg.set_content("Vui lòng sử dụng một email client hỗ trợ HTML để xem nội dung.")
    msg.add_alternative(html_content, subtype='html')

    try:
        # Kết nối tới server SMTP của Gmail
        with smtplib.SMTP_SSL("smtp.gmail.com", 465) as smtp:
            smtp.login(SENDER_EMAIL, SENDER_PASSWORD)
            smtp.send_message(msg)
        print("📨 Đã gửi Email cảnh báo thành công!")
    except Exception as e:
        print(f"❌ Lỗi khi gửi Email: {e}")
