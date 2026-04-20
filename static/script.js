// ══════════════════════════════════════════════════
//  CHART INITIALIZATION
// ══════════════════════════════════════════════════
let myChart = null;

function initChart() {
    const ctx = document.getElementById('historyChart').getContext('2d');
    
    let gradientRed = ctx.createLinearGradient(0, 0, 0, 300);
    gradientRed.addColorStop(0, 'rgba(239, 68, 68, 0.5)');
    gradientRed.addColorStop(1, 'rgba(239, 68, 68, 0.0)');
    
    let gradientCyan = ctx.createLinearGradient(0, 0, 0, 300);
    gradientCyan.addColorStop(0, 'rgba(6, 182, 212, 0.5)');
    gradientCyan.addColorStop(1, 'rgba(6, 182, 212, 0.0)');

    myChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: [],
            datasets: [
                {
                    label: 'Heart Rate (bpm)',
                    data: [],
                    borderColor: '#ef4444',
                    backgroundColor: gradientRed,
                    borderWidth: 2,
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    fill: true,
                    tension: 0.4
                },
                {
                    label: 'SpO₂ (%)',
                    data: [],
                    borderColor: '#06b6d4',
                    backgroundColor: gradientCyan,
                    borderWidth: 2,
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    fill: true,
                    tension: 0.4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { labels: { color: '#94a3b8' } }
            },
            scales: {
                x: {
                    grid: { display: false, color: '#334155' },
                    ticks: { color: '#94a3b8', maxTicksLimit: 10 }
                },
                y: {
                    grid: { color: 'rgba(255,255,255,0.05)' },
                    ticks: { color: '#94a3b8' },
                    min: 50,
                    max: 150
                }
            }
        }
    });
}

// ══════════════════════════════════════════════════
//  HEALTH DATA + EMERGENCY ALERT LOGIC
// ══════════════════════════════════════════════════
let lastEmergencyTime = 0;
const EMERGENCY_COOLDOWN_MS = 60000; // 60 seconds cooldown

function updateUI(latest) {
    if (!latest) return;
    
    document.getElementById('bpm-val').innerText = latest.bpm ? latest.bpm.toFixed(0) : '--';
    document.getElementById('spo2-val').innerText = latest.spo2 ? latest.spo2.toFixed(0) : '--';
    
    const badge = document.getElementById('status-badge');
    badge.innerText = latest.status || 'UNKNOWN';
    badge.className = 'status-badge ' + (latest.status || 'UNKNOWN').toUpperCase();
    
    if (typeof marked !== 'undefined' && latest.advice) {
        document.getElementById('advice-text').innerHTML = marked.parse(latest.advice);
    } else {
        document.getElementById('advice-text').innerText = latest.advice || 'Waiting for data...';
    }

    const statBox = document.getElementById('status-container');
    if (latest.status === 'CRITICAL') {
        statBox.style.borderColor = 'rgba(239, 68, 68, 0.5)';
        statBox.style.boxShadow = '0 0 30px rgba(239, 68, 68, 0.2)';
    } else if (latest.status === 'WARNING') {
        statBox.style.borderColor = 'rgba(245, 158, 11, 0.5)';
        statBox.style.boxShadow = '0 0 30px rgba(245, 158, 11, 0.2)';
    } else if (latest.status === 'NORMAL') {
        statBox.style.borderColor = 'rgba(16, 185, 129, 0.5)';
        statBox.style.boxShadow = '0 0 30px rgba(16, 185, 129, 0.2)';
    } else {
        statBox.style.borderColor = 'rgba(255, 255, 255, 0.1)';
        statBox.style.boxShadow = '0 8px 32px rgba(0, 0, 0, 0.3)';
    }

    // Trigger emergency alert for WARNING or CRITICAL
    if (latest.status === 'WARNING' || latest.status === 'CRITICAL') {
        const now = Date.now();
        if (now - lastEmergencyTime > EMERGENCY_COOLDOWN_MS) {
            showEmergencyAlert(latest);
        }
    }
}

async function fetchHistoryAndUpdate() {
    try {
        const response = await fetch('/history?limit=30');
        const data = await response.json();
        
        if (data && data.length > 0) {
            const chartData = [...data].reverse();
            // Only update UI from history if WebSocket is not connected
            if (!wsConnected) {
                updateUI(data[0]);
            }

            myChart.data.labels = chartData.map(d => {
                const timeStr = d.time;
                const timeObj = new Date(timeStr.endsWith('Z') ? timeStr : timeStr + 'Z'); 
                if (isNaN(timeObj)) {
                    return new Date(timeStr).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit', second:'2-digit'});
                }
                return timeObj.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit', second:'2-digit'});
            });
            myChart.data.datasets[0].data = chartData.map(d => d.bpm);
            myChart.data.datasets[1].data = chartData.map(d => d.spo2);
            myChart.update();
        }
    } catch (e) {
        console.error("Error fetching data: ", e);
    }
}

// ══════════════════════════════════════════════════
//  WEBSOCKET – REAL-TIME VITALS FROM ESP32
// ══════════════════════════════════════════════════
let wsConnected = false;
let wsReconnectDelay = 2000;

function connectWebSocket() {
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${protocol}://${location.host}/ws/vitals`);

    ws.onopen = () => {
        wsConnected = true;
        wsReconnectDelay = 2000;
        console.log('🟢 WebSocket connected – real-time mode active');
        setConnectionStatus(true);
    };

    ws.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);
            updateUI(data);
            animatePulse();
        } catch (e) {
            console.error('WS parse error:', e);
        }
    };

    ws.onerror = (err) => {
        console.warn('⚠️ WebSocket error:', err);
    };

    ws.onclose = () => {
        wsConnected = false;
        setConnectionStatus(false);
        console.log(`🔴 WebSocket closed – reconnecting in ${wsReconnectDelay/1000}s...`);
        setTimeout(connectWebSocket, wsReconnectDelay);
        wsReconnectDelay = Math.min(wsReconnectDelay * 1.5, 30000);
    };
}

function setConnectionStatus(online) {
    // Update the live dot in header
    const dot = document.querySelector('.pulse-dot');
    if (dot) {
        dot.style.background = online ? '#22c55e' : '#ef4444';
    }
}

function animatePulse() {
    const bpmEl = document.getElementById('bpm-val');
    const spo2El = document.getElementById('spo2-val');
    [bpmEl, spo2El].forEach(el => {
        if (!el) return;
        el.classList.remove('value-flash');
        // Trigger reflow to restart animation
        void el.offsetWidth;
        el.classList.add('value-flash');
    });
}

// ══════════════════════════════════════════════════
//  EMERGENCY ALERT MODAL
// ══════════════════════════════════════════════════
let dismissTimer = null;

function showEmergencyAlert(latest) {
    lastEmergencyTime = Date.now();

    // Update vitals in modal
    document.getElementById('em-bpm').innerText = latest.bpm ? latest.bpm.toFixed(0) : '--';
    document.getElementById('em-spo2').innerText = (latest.spo2 ? latest.spo2.toFixed(0) : '--') + '%';

    // Subtitle based on severity
    const subtitle = document.getElementById('emergency-subtitle');
    if (latest.status === 'CRITICAL') {
        subtitle.textContent = '⚠️ Tình trạng NGUY HIỂM – Cần hỗ trợ ngay!';
        subtitle.style.color = '#fca5a5';
    } else {
        subtitle.textContent = '⚠️ Phát hiện chỉ số bất thường – Cần chú ý!';
        subtitle.style.color = '#fde68a';
    }

    // Advice text
    document.getElementById('emergency-advice').textContent =
        latest.advice || 'Hệ thống AI phát hiện chỉ số sức khỏe cần chú ý. Vui lòng liên hệ người thân hoặc gọi cấp cứu nếu cần.';

    // Populate call buttons from profile emergency contacts
    const actionsContainer = document.getElementById('emergency-actions');
    actionsContainer.innerHTML = '';

    const contacts = window.patientProfile?.emergencyContacts || [];
    if (contacts.length === 0) {
        // Fallback: hardcoded contacts
        const fallbacks = [
            { name: 'Nguyễn Thị Mẹ', role: 'Mẹ', phone: '0901234567' },
            { name: 'Nguyễn Văn Cha', role: 'Cha', phone: '0907654321' }
        ];
        fallbacks.forEach(c => createCallButton(actionsContainer, c));
    } else {
        contacts.forEach(c => createCallButton(actionsContainer, c));
    }

    // Show modal
    document.getElementById('emergency-overlay').classList.remove('hidden');

    // Dismiss countdown: can dismiss after 5s
    const dismissBtn = document.getElementById('emergency-dismiss');
    const countdownEl = document.getElementById('dismiss-countdown');
    dismissBtn.disabled = true;
    dismissBtn.style.opacity = '0.4';
    let secs = 5;
    countdownEl.textContent = `Có thể bỏ qua sau ${secs}s...`;

    if (dismissTimer) clearInterval(dismissTimer);
    dismissTimer = setInterval(() => {
        secs--;
        if (secs <= 0) {
            clearInterval(dismissTimer);
            dismissTimer = null;
            dismissBtn.disabled = false;
            dismissBtn.style.opacity = '1';
            countdownEl.textContent = '';
        } else {
            countdownEl.textContent = `Có thể bỏ qua sau ${secs}s...`;
        }
    }, 1000);
}

function createCallButton(container, contact) {
    const a = document.createElement('a');
    a.href = `tel:${contact.phone}`;
    a.className = 'btn-emergency-call btn-call-family';
    a.innerHTML = `📞 Gọi ${contact.role} – ${contact.name} (${contact.phone})`;
    container.appendChild(a);
}

function hideEmergencyAlert() {
    document.getElementById('emergency-overlay').classList.add('hidden');
    if (dismissTimer) {
        clearInterval(dismissTimer);
        dismissTimer = null;
    }
}

// ══════════════════════════════════════════════════
//  PATIENT PROFILE MODAL
// ══════════════════════════════════════════════════
window.patientProfile = null;

async function loadPatientProfile() {
    try {
        const res = await fetch('/patient-profile');
        if (!res.ok) return;
        const data = await res.json();
        window.patientProfile = data;
        populateProfileForm(data);
        updateFamilyPanel(data.emergencyContacts || []);
    } catch (e) {
        console.warn('Could not load patient profile:', e);
    }
}

function populateProfileForm(data) {
    const fields = [
        'fullName', 'dateOfBirth', 'gender', 'bloodType',
        'weight', 'height', 'address', 'idCard', 'insuranceId',
        'medicalHistory', 'allergies', 'chronicDiseases',
        'currentMedications', 'doctorName', 'doctorPhone', 'hospitalName', 'notes'
    ];
    fields.forEach(f => {
        const el = document.getElementById('p-' + f);
        if (el && data[f] !== undefined) el.value = data[f];
    });
    computeBMI();
    renderContactsList(data.emergencyContacts || []);
}

function collectProfileForm() {
    const fields = [
        'fullName', 'dateOfBirth', 'gender', 'bloodType',
        'weight', 'height', 'address', 'idCard', 'insuranceId',
        'medicalHistory', 'allergies', 'chronicDiseases',
        'currentMedications', 'doctorName', 'doctorPhone', 'hospitalName', 'notes'
    ];
    const profile = {};
    fields.forEach(f => {
        const el = document.getElementById('p-' + f);
        if (el) {
            const val = el.value.trim();
            profile[f] = (f === 'weight' || f === 'height') ? (parseFloat(val) || null) : val;
        }
    });
    // Collect contacts
    profile.emergencyContacts = collectContacts();
    return profile;
}

function computeBMI() {
    const w = parseFloat(document.getElementById('p-weight')?.value);
    const h = parseFloat(document.getElementById('p-height')?.value);
    const bmiValEl = document.getElementById('bmi-val-display');
    const bmiCatEl = document.getElementById('bmi-category');
    if (!bmiValEl || !bmiCatEl) return;
    if (!w || !h || h === 0) {
        bmiValEl.textContent = '--';
        bmiCatEl.textContent = 'Nhập chiều cao & cân nặng';
        return;
    }
    const bmi = w / ((h / 100) ** 2);
    bmiValEl.textContent = bmi.toFixed(1);
    let cat = '', catColor = '';
    if (bmi < 18.5) { cat = 'Thiếu cân'; catColor = '#f59e0b'; }
    else if (bmi < 25) { cat = '✅ Bình thường'; catColor = '#10b981'; }
    else if (bmi < 30) { cat = 'Thừa cân'; catColor = '#f59e0b'; }
    else { cat = '⚠️ Béo phì'; catColor = '#ef4444'; }
    bmiCatEl.textContent = cat;
    bmiValEl.style.color = catColor;
}

// ─── Contacts List ────
let contacts = [];

function renderContactsList(contactsData) {
    contacts = [...contactsData];
    const list = document.getElementById('emergency-contacts-list');
    list.innerHTML = '';

    if (contacts.length > 0) {
        const labels = document.createElement('div');
        labels.className = 'contact-labels';
        labels.innerHTML = '<span class="contact-label">Họ tên</span><span class="contact-label">SĐT</span><span></span>';
        list.appendChild(labels);
    }

    contacts.forEach((c, i) => {
        const item = document.createElement('div');
        item.className = 'contact-item';
        item.innerHTML = `
            <input type="text" class="form-input contact-name" data-idx="${i}" placeholder="Tên người thân" value="${escapeHtml(c.name || '')}">
            <input type="tel" class="form-input contact-phone" data-idx="${i}" placeholder="Số điện thoại" value="${escapeHtml(c.phone || '')}">
            <button class="contact-remove-btn" data-idx="${i}" title="Xóa">✕</button>
        `;
        list.appendChild(item);
    });

    // Remove handlers
    list.querySelectorAll('.contact-remove-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const idx = parseInt(btn.dataset.idx);
            contacts.splice(idx, 1);
            renderContactsList(contacts);
        });
    });
}

function collectContacts() {
    const names = document.querySelectorAll('.contact-name');
    const phones = document.querySelectorAll('.contact-phone');
    const result = [];
    names.forEach((nameEl, i) => {
        const name = nameEl.value.trim();
        const phone = phones[i]?.value.trim() || '';
        if (name || phone) {
            result.push({ name, role: getRoleFromName(name), phone });
        }
    });
    return result;
}

function getRoleFromName(name) {
    const lower = name.toLowerCase();
    if (lower.includes('mẹ') || lower.includes('me') || lower.includes('mam')) return 'Mẹ';
    if (lower.includes('cha') || lower.includes('bố') || lower.includes('ba') || lower.includes('bo')) return 'Cha';
    if (lower.includes('anh')) return 'Anh';
    if (lower.includes('chị') || lower.includes('chi')) return 'Chị';
    if (lower.includes('em')) return 'Em';
    if (lower.includes('vợ') || lower.includes('vo')) return 'Vợ';
    if (lower.includes('chồng') || lower.includes('chong')) return 'Chồng';
    return 'Người thân';
}

function escapeHtml(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function updateFamilyPanel(emergencyContacts) {
    if (!emergencyContacts || emergencyContacts.length === 0) return;

    // Update first contact (Mẹ)
    if (emergencyContacts[0]) {
        const c = emergencyContacts[0];
        const nameEl = document.getElementById('fp-mom-name');
        const linkEl = document.getElementById('fp-mom-link');
        const phoneEl = document.getElementById('fp-mom-phone');
        if (nameEl) nameEl.textContent = c.name || 'Người thân 1';
        if (linkEl) linkEl.href = `tel:${c.phone}`;
        if (phoneEl) phoneEl.textContent = formatPhone(c.phone);
    }
    // Update second contact (Cha)
    if (emergencyContacts[1]) {
        const c = emergencyContacts[1];
        const nameEl = document.getElementById('fp-dad-name');
        const linkEl = document.getElementById('fp-dad-link');
        const phoneEl = document.getElementById('fp-dad-phone');
        if (nameEl) nameEl.textContent = c.name || 'Người thân 2';
        if (linkEl) linkEl.href = `tel:${c.phone}`;
        if (phoneEl) phoneEl.textContent = formatPhone(c.phone);
    }
}

function formatPhone(phone) {
    if (!phone) return '---';
    const p = String(phone).replace(/\D/g, '');
    if (p.length === 10) return `${p.slice(0,3)} ${p.slice(3,6)} ${p.slice(6)}`;
    return phone;
}

async function saveProfile() {
    const profile = collectProfileForm();
    try {
        const res = await fetch('/patient-profile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(profile)
        });
        const data = await res.json();
        if (data.success) {
            window.patientProfile = profile;
            updateFamilyPanel(profile.emergencyContacts || []);
            showToast('✅ Đã lưu hồ sơ bệnh lý thành công!');
            document.getElementById('profile-modal-overlay').classList.add('hidden');
        }
    } catch (e) {
        console.error('Save profile error:', e);
        showToast('❌ Lỗi khi lưu hồ sơ. Thử lại sau!');
    }
}

function showToast(msg) {
    let toast = document.getElementById('save-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'save-toast';
        toast.className = 'save-toast';
        document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
}

// ══════════════════════════════════════════════════
//  CHATBOT
// ══════════════════════════════════════════════════
function addMessage(text, isUser = false) {
    const chatMessages = document.getElementById('chat-messages');
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${isUser ? 'user-message' : 'ai-message'}`;
    
    if (isUser) {
        msgDiv.textContent = text;
    } else {
        if (typeof marked !== 'undefined') {
            msgDiv.innerHTML = marked.parse(text);
        } else {
            msgDiv.innerHTML = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
        }
    }
    
    chatMessages.appendChild(msgDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function addTypingIndicator() {
    const chatMessages = document.getElementById('chat-messages');
    const indicatorDiv = document.createElement('div');
    indicatorDiv.className = 'message ai-message typing-indicator';
    indicatorDiv.id = 'typing-indicator';
    indicatorDiv.innerHTML = `
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
    `;
    chatMessages.appendChild(indicatorDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return indicatorDiv;
}

async function handleChatSubmit() {
    const chatInput = document.getElementById('chat-input');
    const text = chatInput.value.trim();
    if (!text) return;

    addMessage(text, true);
    chatInput.value = '';

    const indicator = addTypingIndicator();

    try {
        const response = await fetch('/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: text })
        });
        const data = await response.json();
        indicator.remove();
        if (data && data.response) {
            addMessage(data.response, false);
        } else {
            addMessage("Xin lỗi, tôi đang gặp sự cố kết nối.", false);
        }
    } catch (error) {
        console.error('Chat error:', error);
        indicator.remove();
        addMessage("Đã xảy ra lỗi khi kết nối với máy chủ AI.", false);
    }
}

// ══════════════════════════════════════════════════
//  MAIN INIT
// ══════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
    initChart();
    
    // Fetch chart history immediately and then every 10 seconds
    fetchHistoryAndUpdate();
    setInterval(fetchHistoryAndUpdate, 10000);

    // Connect WebSocket for real-time BPM/SpO2
    connectWebSocket();

    // Load patient profile on start
    loadPatientProfile();

    // ── Profile Modal ─────────────────
    const profileBtn = document.getElementById('profile-btn');
    const profileOverlay = document.getElementById('profile-modal-overlay');
    const profileClose = document.getElementById('profile-modal-close');
    const profileCancel = document.getElementById('profile-cancel-btn');
    const profileSave = document.getElementById('profile-save-btn');
    const addContactBtn = document.getElementById('add-contact-btn');

    profileBtn.addEventListener('click', () => {
        profileOverlay.classList.remove('hidden');
    });

    const closeProfileModal = () => profileOverlay.classList.add('hidden');
    profileClose.addEventListener('click', closeProfileModal);
    profileCancel.addEventListener('click', closeProfileModal);
    profileOverlay.addEventListener('click', (e) => {
        if (e.target === profileOverlay) closeProfileModal();
    });

    profileSave.addEventListener('click', saveProfile);

    // BMI auto-compute
    document.getElementById('p-weight')?.addEventListener('input', computeBMI);
    document.getElementById('p-height')?.addEventListener('input', computeBMI);

    // Tab switching
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            const tabEl = document.getElementById('tab-' + btn.dataset.tab);
            if (tabEl) tabEl.classList.add('active');
        });
    });

    // Add contact
    addContactBtn.addEventListener('click', () => {
        contacts.push({ name: '', role: 'Người thân', phone: '' });
        renderContactsList(contacts);
    });

    // ── Emergency Modal ───────────────
    document.getElementById('emergency-dismiss').addEventListener('click', () => {
        hideEmergencyAlert();
    });

    // ── Chat ──────────────────────────
    const chatToggle = document.getElementById('chat-toggle');
    const chatWindow = document.getElementById('chat-window');
    const chatClose = document.getElementById('chat-close');
    const chatInput = document.getElementById('chat-input');
    const chatSend = document.getElementById('chat-send');

    chatToggle.addEventListener('click', () => {
        chatWindow.classList.toggle('hidden');
        if (!chatWindow.classList.contains('hidden')) {
            chatInput.focus();
        }
    });

    chatClose.addEventListener('click', () => {
        chatWindow.classList.add('hidden');
    });

    chatSend.addEventListener('click', handleChatSubmit);
    chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleChatSubmit();
    });
});
