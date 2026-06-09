/* =====================================================
   Anti-Gravity Simulation — Client-Side Controller
   Handles:
     - Canvas rendering (objects, force vectors, grid)
     - API communication with Flask backend
     - Simulation loop (play/pause/step)
     - User interaction (click-to-place, selection)
   ===================================================== */

// ── Configuration ────────────────────────────────────
const API_BASE = '';  // Same origin
const CANVAS_W = 800;
const CANVAS_H = 600;
const SIM_DT = 0.016;          // ~60 FPS physics
const RENDER_INTERVAL = 33;    // ~30 FPS rendering
const FORCE_SCALE = 0.08;      // Scale factor for force vector arrows
const VELOCITY_SCALE = 0.3;    // Scale factor for velocity arrows

// ── State ────────────────────────────────────────────
let simState = null;
let isRunning = false;
let simLoop = null;
let selectedObjectId = null;
let placementMode = false;

// ── Canvas Setup ─────────────────────────────────────
const canvas = document.getElementById('sim-canvas');
const ctx = canvas.getContext('2d');

// ── API Helpers ──────────────────────────────────────
async function apiGet(path) {
    const res = await fetch(API_BASE + path);
    return res.json();
}

async function apiPost(path, body = {}) {
    const res = await fetch(API_BASE + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return res.json();
}

async function apiPut(path, body = {}) {
    const res = await fetch(API_BASE + path, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return res.json();
}

async function apiDelete(path) {
    const res = await fetch(API_BASE + path, {
        method: 'DELETE'
    });
    return res.json();
}

// ── Simulation Controls ──────────────────────────────

function toggleSimulation() {
    if (isRunning) {
        pauseSimulation();
    } else {
        startSimulation();
    }
}

function startSimulation() {
    isRunning = true;
    document.getElementById('play-icon').textContent = '⏸';
    document.getElementById('play-text').textContent = 'Pause';
    document.getElementById('sim-status').classList.add('running');
    document.getElementById('status-text').textContent = 'Running';
    document.getElementById('canvas-overlay').classList.add('hidden');

    simLoop = setInterval(async () => {
        try {
            simState = await apiPost('/api/step', { dt: SIM_DT });
            render();
            updateUI();
        } catch (e) {
            console.error('Sim step error:', e);
        }
    }, RENDER_INTERVAL);
}

function pauseSimulation() {
    isRunning = false;
    clearInterval(simLoop);
    document.getElementById('play-icon').textContent = '▶';
    document.getElementById('play-text').textContent = 'Start';
    document.getElementById('sim-status').classList.remove('running');
    document.getElementById('status-text').textContent = 'Paused';
}

async function singleStep() {
    try {
        simState = await apiPost('/api/step', { dt: SIM_DT });
        render();
        updateUI();
        document.getElementById('canvas-overlay').classList.add('hidden');
    } catch (e) {
        console.error('Step error:', e);
    }
}

async function resetSimulation() {
    pauseSimulation();
    try {
        await apiPost('/api/reset');
        simState = await apiGet('/api/state');
        selectedObjectId = null;
        render();
        updateUI();
        document.getElementById('canvas-overlay').classList.remove('hidden');
        document.getElementById('ai-toggle').checked = false;
        document.getElementById('gravity-slider').value = 9.81;
        document.getElementById('gravity-value').textContent = '9.81';
    } catch (e) {
        console.error('Reset error:', e);
    }
}

// ── Gravity ──────────────────────────────────────────

async function updateGravity(value) {
    const v = parseFloat(value);
    document.getElementById('gravity-value').textContent = v.toFixed(2);
    updateGravityIndicator(v);
    try {
        await apiPut('/api/gravity', { level: v });
    } catch (e) {
        console.error('Gravity error:', e);
    }
}

function setGravityPreset(value) {
    document.getElementById('gravity-slider').value = value;
    updateGravity(value);
}

function updateGravityIndicator(g) {
    const arrow = document.getElementById('gravity-arrow');
    const label = document.getElementById('gravity-label');
    label.textContent = `g = ${Math.abs(g).toFixed(2)}`;

    if (g > 0.1) {
        arrow.textContent = '↓';
        arrow.style.transform = 'rotate(0deg)';
    } else if (g < -0.1) {
        arrow.textContent = '↑';
        arrow.style.transform = 'rotate(0deg)';
    } else {
        arrow.textContent = '⊘';
        arrow.style.transform = 'rotate(0deg)';
    }
}

// ── Objects ──────────────────────────────────────────

async function addObject() {
    const mass = parseFloat(document.getElementById('obj-mass').value) || 1.0;
    const radius = parseFloat(document.getElementById('obj-radius').value) || 20;

    // Place at random position within canvas
    const x = 100 + Math.random() * (CANVAS_W - 200);
    const y = 100 + Math.random() * (CANVAS_H - 200);

    try {
        const obj = await apiPost('/api/objects', { mass, x, y, radius });
        simState = await apiGet('/api/state');
        selectedObjectId = obj.id;
        render();
        updateUI();
        document.getElementById('canvas-overlay').classList.add('hidden');
    } catch (e) {
        console.error('Add object error:', e);
    }
}

async function removeObject(id) {
    try {
        await apiDelete(`/api/objects/${id}`);
        if (selectedObjectId === id) selectedObjectId = null;
        simState = await apiGet('/api/state');
        render();
        updateUI();
    } catch (e) {
        console.error('Remove error:', e);
    }
}

// ── AI ───────────────────────────────────────────────

async function toggleAI(enabled) {
    try {
        // Enable/disable AI for ALL objects
        await apiPut('/api/ai', { enabled });

        // If enabling, also stabilize each existing object at current position
        if (enabled && simState && simState.objects) {
            for (const obj of simState.objects) {
                await apiPut('/api/ai', {
                    enabled: true,
                    object_id: obj.id,
                    target_x: obj.position.x,
                    target_y: obj.position.y
                });
            }
        }

        document.getElementById('ai-hint').textContent = enabled
            ? 'AI active — objects will stabilize at current positions'
            : 'Enable to auto-stabilize objects at their current positions';

        simState = await apiGet('/api/state');
        render();
        updateUI();
    } catch (e) {
        console.error('AI toggle error:', e);
    }
}

// ── Canvas Interaction ───────────────────────────────

canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (!simState || !simState.objects) return;

    // Check if clicked on an object
    let clicked = null;
    for (const obj of simState.objects) {
        const dx = mx - obj.position.x;
        const dy = my - obj.position.y;
        if (Math.sqrt(dx * dx + dy * dy) <= obj.radius + 5) {
            clicked = obj;
            break;
        }
    }

    if (clicked) {
        selectedObjectId = clicked.id;
        updateUI();
        render();
    } else {
        selectedObjectId = null;
        updateUI();
        render();
    }
});

// ── Rendering ────────────────────────────────────────

function render() {
    if (!simState) return;

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Draw background grid
    drawGrid();

    // Draw gravity field lines
    drawGravityField();

    // Draw objects
    for (const obj of simState.objects) {
        drawObject(obj);
    }
}

function drawGrid() {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 1;

    for (let x = 0; x <= CANVAS_W; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, CANVAS_H);
        ctx.stroke();
    }
    for (let y = 0; y <= CANVAS_H; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(CANVAS_W, y);
        ctx.stroke();
    }
}

function drawGravityField() {
    if (!simState) return;
    const g = simState.gravity_level;
    if (Math.abs(g) < 0.1) return;

    const arrowDir = g > 0 ? 1 : -1;
    ctx.strokeStyle = 'rgba(255, 107, 107, 0.06)';
    ctx.lineWidth = 1;

    for (let x = 40; x < CANVAS_W; x += 80) {
        for (let y = 60; y < CANVAS_H - 20; y += 80) {
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, y + 20 * arrowDir);
            ctx.stroke();

            // Arrowhead
            ctx.beginPath();
            ctx.moveTo(x - 3, y + 15 * arrowDir);
            ctx.lineTo(x, y + 20 * arrowDir);
            ctx.lineTo(x + 3, y + 15 * arrowDir);
            ctx.stroke();
        }
    }
}

function drawObject(obj) {
    const x = obj.position.x;
    const y = obj.position.y;
    const r = obj.radius;
    const isSelected = obj.id === selectedObjectId;

    // If stabilized, draw target position marker
    if (obj.is_stabilized && obj.target_position) {
        const tx = obj.target_position.x;
        const ty = obj.target_position.y;

        // Target crosshair
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.4)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(tx - 15, ty);
        ctx.lineTo(tx + 15, ty);
        ctx.moveTo(tx, ty - 15);
        ctx.lineTo(tx, ty + 15);
        ctx.stroke();

        // Target circle
        ctx.beginPath();
        ctx.arc(tx, ty, r + 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Connection line
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.2)';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
    }

    // Draw gravity force vector (red)
    if (simState) {
        const gForceY = obj.mass * simState.gravity_level;
        if (Math.abs(gForceY) > 0.5) {
            drawArrow(x, y, x, y + gForceY * FORCE_SCALE, '#ff6b6b', 2);
        }
    }

    // Draw AI correction force (green) if stabilized
    if (obj.is_stabilized && obj.net_force) {
        const nf = obj.net_force;
        const gForceY = obj.mass * simState.gravity_level;
        // AI correction = net force - gravity
        const aiFx = nf.x;
        const aiFy = nf.y - gForceY;
        if (Math.abs(aiFx) > 0.5 || Math.abs(aiFy) > 0.5) {
            drawArrow(x, y, x + aiFx * FORCE_SCALE, y + aiFy * FORCE_SCALE, '#6bcb77', 2);
        }
    }

    // Draw velocity vector (yellow)
    const vx = obj.velocity.x;
    const vy = obj.velocity.y;
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (speed > 2) {
        drawArrow(x, y, x + vx * VELOCITY_SCALE, y + vy * VELOCITY_SCALE, '#ffd93d', 1.5);
    }

    // Draw object body — glowing circle
    // Outer glow
    const gradient = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 2);
    gradient.addColorStop(0, obj.color + '30');
    gradient.addColorStop(1, 'transparent');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, r * 2, 0, Math.PI * 2);
    ctx.fill();

    // Selection ring
    if (isSelected) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
    }

    // Main body
    ctx.fillStyle = obj.color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Inner highlight
    const innerGrad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    innerGrad.addColorStop(0, 'rgba(255,255,255,0.25)');
    innerGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = innerGrad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Mass label
    ctx.fillStyle = '#ffffff';
    ctx.font = '10px "JetBrains Mono"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${obj.mass}kg`, x, y);

    // AI indicator
    if (obj.is_stabilized) {
        ctx.fillStyle = '#6bcb77';
        ctx.font = 'bold 8px Inter';
        ctx.fillText('AI', x, y - r - 8);
    }
}

function drawArrow(x1, y1, x2, y2, color, width) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 3) return;

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;

    // Shaft
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Arrowhead
    const angle = Math.atan2(dy, dx);
    const headLen = Math.min(8, len * 0.3);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
        x2 - headLen * Math.cos(angle - Math.PI / 6),
        y2 - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
        x2 - headLen * Math.cos(angle + Math.PI / 6),
        y2 - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();
}

// ── UI Updates ───────────────────────────────────────

function updateUI() {
    if (!simState) return;

    // Header stats
    document.getElementById('sim-time').textContent = simState.simulation_time.toFixed(3) + 's';
    document.getElementById('sim-steps').textContent = simState.step_count;

    // Object list
    updateObjectList();

    // Dashboard
    updateDashboard();

    // Selected object info
    updateSelectedInfo();

    // AI log
    if (selectedObjectId) {
        updateAILog(selectedObjectId);
    }

    // Camera link dropdown
    updateCameraLinkDropdown();
}

function updateObjectList() {
    const container = document.getElementById('object-list');
    if (!simState.objects || simState.objects.length === 0) {
        container.innerHTML = '<p class="empty-msg">No objects yet. Add one above!</p>';
        return;
    }

    container.innerHTML = simState.objects.map(obj => `
        <div class="obj-item ${obj.id === selectedObjectId ? 'selected' : ''}"
             onclick="selectedObjectId='${obj.id}'; updateUI(); render();">
            <div class="obj-item-left">
                <span class="obj-color" style="background:${obj.color}"></span>
                <span class="obj-label">${obj.id} · ${obj.mass}kg</span>
            </div>
            <button class="obj-btn-remove" onclick="event.stopPropagation(); removeObject('${obj.id}')">✕</button>
        </div>
    `).join('');
}

function updateDashboard() {
    document.getElementById('total-objects').textContent = simState.object_count;
    document.getElementById('dash-gravity').textContent = simState.gravity_level.toFixed(2) + ' m/s²';

    if (simState.objects && simState.objects.length > 0) {
        const totalKE = simState.objects.reduce((sum, o) => sum + (o.kinetic_energy || 0), 0);
        document.getElementById('total-ke').textContent = totalKE.toFixed(1) + ' J';

        const avgV = simState.objects.reduce((sum, o) => {
            return sum + Math.sqrt(o.velocity.x ** 2 + o.velocity.y ** 2);
        }, 0) / simState.objects.length;
        document.getElementById('avg-velocity').textContent = avgV.toFixed(1) + ' px/s';
    } else {
        document.getElementById('total-ke').textContent = '0.0 J';
        document.getElementById('avg-velocity').textContent = '0.0 px/s';
    }
}

function updateSelectedInfo() {
    const container = document.getElementById('selected-info');
    if (!selectedObjectId || !simState.objects) {
        container.innerHTML = '<p class="empty-msg">Click an object to inspect</p>';
        return;
    }

    const obj = simState.objects.find(o => o.id === selectedObjectId);
    if (!obj) {
        container.innerHTML = '<p class="empty-msg">Object not found</p>';
        selectedObjectId = null;
        return;
    }

    const speed = Math.sqrt(obj.velocity.x ** 2 + obj.velocity.y ** 2);

    container.innerHTML = `
        <div class="telemetry-item">
            <span class="t-label">ID</span>
            <span class="t-value">${obj.id}</span>
        </div>
        <div class="telemetry-item">
            <span class="t-label">Mass</span>
            <span class="t-value">${obj.mass} kg</span>
        </div>
        <div class="telemetry-item">
            <span class="t-label">Position</span>
            <span class="t-value">(${obj.position.x.toFixed(1)}, ${obj.position.y.toFixed(1)})</span>
        </div>
        <div class="telemetry-item">
            <span class="t-label">Velocity</span>
            <span class="t-value">(${obj.velocity.x.toFixed(1)}, ${obj.velocity.y.toFixed(1)})</span>
        </div>
        <div class="telemetry-item">
            <span class="t-label">Speed</span>
            <span class="t-value">${speed.toFixed(1)} px/s</span>
        </div>
        <div class="telemetry-item">
            <span class="t-label">Acceleration</span>
            <span class="t-value">(${obj.acceleration.x.toFixed(1)}, ${obj.acceleration.y.toFixed(1)})</span>
        </div>
        <div class="telemetry-item">
            <span class="t-label">KE</span>
            <span class="t-value">${(obj.kinetic_energy || 0).toFixed(2)} J</span>
        </div>
        <div class="telemetry-item">
            <span class="t-label">AI Active</span>
            <span class="t-value" style="color:${obj.is_stabilized ? '#6bcb77' : '#ff6b6b'}">${obj.is_stabilized ? 'YES' : 'NO'}</span>
        </div>
        ${obj.target_position ? `
        <div class="telemetry-item">
            <span class="t-label">Target</span>
            <span class="t-value">(${obj.target_position.x.toFixed(1)}, ${obj.target_position.y.toFixed(1)})</span>
        </div>
        ` : ''}
    `;
}

async function updateAILog(objId) {
    const container = document.getElementById('ai-log');

    try {
        const telemetry = await apiGet(`/api/telemetry/${objId}`);
        if (!telemetry.ai_decisions || telemetry.ai_decisions.length === 0) {
            container.innerHTML = '<p class="empty-msg">No AI decisions yet</p>';
            return;
        }

        const entries = telemetry.ai_decisions.slice(-5).reverse();
        container.innerHTML = entries.map(entry => {
            const decisions = entry.decisions.map(d => {
                let tagClass = 'tag-pid';
                if (d.includes('EMERGENCY')) tagClass = 'tag-emergency';
                else if (d.includes('BOUNDARY')) tagClass = 'tag-boundary';
                else if (d.includes('PRECISION')) tagClass = 'tag-precision';
                else if (d.includes('CLAMP')) tagClass = 'tag-clamp';

                const tagName = d.split(':')[0];
                return `<span class="decision-tag ${tagClass}">${tagName}</span>`;
            }).join(' ');

            return `
                <div class="ai-log-entry">
                    ${decisions}<br>
                    err: (${entry.error.x}, ${entry.error.y})<br>
                    force: (${entry.correction_force.x}, ${entry.correction_force.y})
                </div>
            `;
        }).join('');
    } catch (e) {
        container.innerHTML = '<p class="empty-msg">Enable AI to see decisions</p>';
    }
}

// ── Camera Sensing Integration ───────────────────────
let cameraSensor = null;
let cameraActive = false;
let cameraControlEnabled = false;

const COLOR_PRESETS = {
    red:    { h: 0,   s: 70, l: 50 },
    green:  { h: 120, s: 70, l: 50 },
    blue:   { h: 220, s: 70, l: 50 },
    yellow: { h: 55,  s: 70, l: 50 },
    orange: { h: 25,  s: 80, l: 50 },
};

async function toggleCamera() {
    const btn = document.getElementById('btn-camera');
    const dot = document.querySelector('.cam-dot');
    const statusText = document.getElementById('cam-status-text');

    if (cameraActive) {
        // Stop camera
        if (cameraSensor) {
            cameraSensor.destroy();
            cameraSensor = null;
        }
        cameraActive = false;
        btn.textContent = '📷 Start Camera';
        dot.className = 'cam-dot cam-off';
        statusText.textContent = 'Camera Off';
        return;
    }

    // Start camera
    btn.textContent = '⏳ Opening...';
    cameraSensor = new CameraSensor({
        width: 320,
        height: 240,
        simWidth: CANVAS_W,
        simHeight: CANVAS_H,
        targetColor: COLOR_PRESETS.red,
        onDetection: onCameraDetection,
        onMotion: onCameraMotion,
    });

    const ok = await cameraSensor.init('camera-preview');
    if (ok) {
        cameraSensor.start(15);
        cameraActive = true;
        btn.textContent = '⏹ Stop Camera';
        dot.className = 'cam-dot cam-on';
        statusText.textContent = 'Tracking...';
    } else {
        btn.textContent = '📷 Start Camera';
        statusText.textContent = 'Access denied';
        cameraSensor = null;
    }
}

function changeTrackColor(colorName) {
    if (cameraSensor && COLOR_PRESETS[colorName]) {
        const c = COLOR_PRESETS[colorName];
        cameraSensor.setTargetColor(c.h, c.s, c.l);
    }
}

function changeCameraMode(mode) {
    if (cameraSensor) {
        cameraSensor.mode = mode;
    }
}

function toggleCameraControl(enabled) {
    cameraControlEnabled = enabled;
}

/**
 * Called when camera detects a color blob.
 * If camera→sim control is enabled, moves linked object's
 * stabilization target to the detected position.
 */
async function onCameraDetection(position, confidence) {
    if (!cameraControlEnabled || !position) return;

    const linkSelect = document.getElementById('cam-link-object');
    const linkedId = linkSelect.value;
    if (!linkedId) return;

    // Update the linked object's stabilization target
    try {
        await apiPut('/api/ai', {
            enabled: true,
            object_id: linkedId,
            target_x: position.x,
            target_y: position.y
        });
    } catch (e) {
        // Ignore network errors during rapid updates
    }
}

/**
 * Called when camera detects motion.
 * Same behavior as color detection for object control.
 */
function onCameraMotion(position, motionLevel) {
    if (!cameraControlEnabled || !position) return;
    onCameraDetection(position, motionLevel);
}

/**
 * Update the camera link dropdown with current objects
 */
function updateCameraLinkDropdown() {
    const select = document.getElementById('cam-link-object');
    if (!select) return;

    const currentValue = select.value;
    let html = '<option value="">None</option>';

    if (simState && simState.objects) {
        for (const obj of simState.objects) {
            const sel = obj.id === currentValue ? ' selected' : '';
            html += `<option value="${obj.id}"${sel}>${obj.id} (${obj.mass}kg)</option>`;
        }
    }

    select.innerHTML = html;
}

// ── Initial Load ─────────────────────────────────────
async function init() {
    try {
        simState = await apiGet('/api/state');
        render();
        updateUI();
    } catch (e) {
        console.log('Backend not connected. Start the Flask server.');
    }
}

init();
