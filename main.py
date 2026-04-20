from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from threading import Thread
from mqtt_client import start_mqtt
from database import SessionLocal, HealthRecord
from ai_engine import chat_with_ai
import json
import os
import asyncio
from typing import Set

# ── WebSocket Connection Manager ─────────────────────────────────
class ConnectionManager:
    def __init__(self):
        self.active_connections: Set[WebSocket] = set()

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.add(websocket)

    def disconnect(self, websocket: WebSocket):
        self.active_connections.discard(websocket)

    async def broadcast(self, data: dict):
        """Broadcast JSON data to all connected WebSocket clients."""
        message = json.dumps(data)
        dead = set()
        for ws in self.active_connections:
            try:
                await ws.send_text(message)
            except Exception:
                dead.add(ws)
        for ws in dead:
            self.active_connections.discard(ws)

manager = ConnectionManager()

app = FastAPI(
    title="AI Health Monitoring Agent",
    version="1.0"
)

app.mount("/static", StaticFiles(directory="static", html=True), name="static")

PROFILE_FILE = "patient_profile.json"

@app.on_event("startup")
def startup_event():
    # Pass the manager so mqtt_client can broadcast real-time data
    import mqtt_client
    mqtt_client.ws_manager = manager
    mqtt_client.loop = asyncio.get_event_loop()
    Thread(target=start_mqtt, daemon=True).start()

@app.get("/")
def root():
    return RedirectResponse(url="/static/index.html")

@app.get("/health")
def health():
    return {"service": "OK", "status": "AI Agent running"}

@app.get("/history")
def get_history(limit: int = 20):
    db = SessionLocal()
    records = (
        db.query(HealthRecord)
        .order_by(HealthRecord.timestamp.desc())
        .limit(limit)
        .all()
    )
    db.close()

    return [
        {
            "bpm": r.bpm,
            "spo2": r.spo2,
            "status": r.status,
            "advice": r.advice,
            "time": r.timestamp
        }
        for r in records
    ]

class ChatMessage(BaseModel):
    message: str

@app.post("/chat")
def chat(payload: ChatMessage):
    response = chat_with_ai(payload.message)
    return {"response": response}

# ── WebSocket endpoint for real-time vitals ───────────────────────
@app.websocket("/ws/vitals")
async def vitals_ws(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        # Send last known reading immediately on connect
        db = SessionLocal()
        last = db.query(HealthRecord).order_by(HealthRecord.timestamp.desc()).first()
        db.close()
        if last:
            await websocket.send_text(json.dumps({
                "bpm": last.bpm,
                "spo2": last.spo2,
                "status": last.status,
                "advice": last.advice,
                "time": str(last.timestamp)
            }))
        # Keep alive until client disconnects
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket)

# ── Patient Profile API ──────────────────────────────────────────

@app.get("/patient-profile")
def get_patient_profile():
    """Return patient profile from JSON file."""
    if not os.path.exists(PROFILE_FILE):
        raise HTTPException(status_code=404, detail="Profile not found")
    with open(PROFILE_FILE, "r", encoding="utf-8") as f:
        return json.load(f)

@app.post("/patient-profile")
def save_patient_profile(profile: dict):
    """Save patient profile to JSON file."""
    with open(PROFILE_FILE, "w", encoding="utf-8") as f:
        json.dump(profile, f, ensure_ascii=False, indent=2)
    return {"success": True, "message": "Đã lưu hồ sơ bệnh lý"}