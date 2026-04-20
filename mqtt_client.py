import paho.mqtt.client as mqtt
import json
from database import SessionLocal, HealthRecord
from ai_engine import analyze_health
from telegram_bot import send_telegram
from email_alert import send_health_email

BROKER = "10.143.16.72"
PORT = 1883
TOPIC = "pulseox/data"

# These will be injected by main.py at startup
ws_manager = None
loop = None

def on_connect(client, userdata, flags, reason_code, properties):
    print("✅ MQTT Connected:", reason_code)
    client.subscribe(TOPIC)


def on_message(client, userdata, msg):
    payload = msg.payload.decode()
    print("📩 MQTT:", payload)

    try:
        data = json.loads(payload)
        bpm = data.get("bpm")
        spo2 = data.get("spo2")

        status, advice = analyze_health(bpm, spo2)

        # ===== SAVE DATABASE =====
        db = SessionLocal()
        record = HealthRecord(
            bpm=bpm,
            spo2=spo2,
            status=status,
            advice=advice
        )
        db.add(record)
        db.commit()
        db.close()
        print("💾 Saved to database")

        # ===== BROADCAST REALTIME VIA WEBSOCKET =====
        if ws_manager and loop:
            realtime_payload = {
                "bpm": bpm,
                "spo2": spo2,
                "status": status,
                "advice": advice,
                "time": record.timestamp.isoformat() if record.timestamp else None
            }
            import asyncio
            asyncio.run_coroutine_threadsafe(
                ws_manager.broadcast(realtime_payload),
                loop
            )
            print("📡 Broadcasted to WebSocket clients")

        # ===== TELEGRAM & EMAIL ALERT =====
        if status.upper() != "NORMAL":
            message = f"""
🚨 <b>CẢNH BÁO SỨC KHỎE</b>

❤️ BPM: <b>{bpm}</b>
🫁 SpO₂: <b>{spo2}%</b>

⚠️ Trạng thái: <b>{status}</b>
💡 Khuyến nghị:
{advice}
"""
            send_telegram(message)
            print("📨 Telegram alert sent")
            
            # Gửi Email cho bác sĩ / người thân
            send_health_email(bpm, spo2, status, advice)

    except Exception as e:
        print("❌ Error:", e)


def start_mqtt():
    client = mqtt.Client(
        client_id="FastAPI-AI-Agent",
        callback_api_version=mqtt.CallbackAPIVersion.VERSION2
    )

    client.on_connect = on_connect
    client.on_message = on_message

    client.connect(BROKER, PORT, PORT)
    client.loop_forever()
