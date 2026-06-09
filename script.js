// ===== Constants and Configuration =====
const BEAM_CONFIG = {
    length: 4, // meters
    E: {
        steel: 200e9,
        aluminium: 69e9,
        wood: 11e9
    },
    I: 8.33e-6,
    allowableDeflection: 16,
    cautionThreshold: 10
};

const SECTION = {
    width: 0.05,
    depth: 0.126,
    y: 0.063
};

const YIELD_STRENGTH = {
    steel: 250,
    aluminium: 200,
    wood: 30
};

const CANVAS_CONFIG = {
    width: 400,
    height: 300,
    beamY: 150,
    beamLength: 320,
    leftMargin: 40,
    visualScale: 5000,
    numPoints: 50
};

let state = {
    loadType: 'point',
    loadMagnitude: 25,
    loadPosition: 2,
    material: 'steel',
    liveSensorActive: false,
    deflectionHistory: [],
    dataLog: [],
    readingCount: 0,
    sensorInterval: null,
    animationFrame: null,
    currentDeflection: 0,
    targetDeflection: 0
};

let canvas, ctx, chart;
let elements = {};

document.addEventListener('DOMContentLoaded', () => {
    canvas = document.getElementById('beamCanvas');
    if (!canvas) return;
    ctx = canvas.getContext('2d');

    elements = {
        loadSlider: document.getElementById('loadSlider'),
        loadValue: document.getElementById('loadValue'),
        positionSlider: document.getElementById('positionSlider'),
        positionValue: document.getElementById('positionValue'),
        positionControl: document.getElementById('positionControl'),
        materialSelect: document.getElementById('materialSelect'),
        liveSensorToggle: document.getElementById('liveSensorToggle'),
        maxDeflection: document.getElementById('maxDeflection'),
        safetyStatus: document.getElementById('safetyStatus'),
        resetBtn: document.getElementById('resetBtn'),
        exportBtn: document.getElementById('exportBtn'),
        toast: document.getElementById('toast'),
        dataTableBody: document.getElementById('dataTableBody')
    };

    setupEventListeners();
    initializeChart();
    updateVisualization();
    initBendingStressSimulator();  // initialise the new stress simulator
});

function setupEventListeners() {
    document.querySelectorAll('input[name="loadType"]').forEach(radio => {
        radio.addEventListener('change', (e) => {
            state.loadType = e.target.value;
            elements.positionControl.style.display = state.loadType === 'point' ? 'block' : 'none';
            updateVisualization();
        });
    });
    elements.loadSlider.addEventListener('input', (e) => {
        state.loadMagnitude = parseFloat(e.target.value);
        elements.loadValue.textContent = state.loadMagnitude;
        updateVisualization();
    });
    elements.positionSlider.addEventListener('input', (e) => {
        state.loadPosition = parseFloat(e.target.value);
        elements.positionValue.textContent = state.loadPosition.toFixed(1);
        updateVisualization();
    });
    elements.materialSelect.addEventListener('change', (e) => {
        state.material = e.target.value;
        updateVisualization();
    });
    elements.liveSensorToggle.addEventListener('change', (e) => {
        state.liveSensorActive = e.target.checked;
        if (state.liveSensorActive) startLiveSensor();
        else stopLiveSensor();
    });
    elements.resetBtn.addEventListener('click', resetSimulation);
    elements.exportBtn.addEventListener('click', exportData);
    canvas.addEventListener('click', handleCanvasClick);
}

function computeDeflectionPointLoad(P, a, x) {
    const L = BEAM_CONFIG.length;
    const E = BEAM_CONFIG.E[state.material];
    const I = BEAM_CONFIG.I;
    const b = L - a;
    if (x <= a) {
        return (P * b * x * (L * L - b * b - x * x)) / (6 * E * I * L);
    } else {
        return (P * a * (L - x) * (2 * L * x - x * x - a * a)) / (6 * E * I * L);
    }
}

function computeDeflectionUDL(w, x) {
    const L = BEAM_CONFIG.length;
    const E = BEAM_CONFIG.E[state.material];
    const I = BEAM_CONFIG.I;
    return (w * x * (L * L * L - 2 * L * x * x + x * x * x)) / (24 * E * I);
}

function computeMaxDeflection() {
    const P = state.loadMagnitude * 1000;
    if (state.loadType === 'point') {
        const a = state.loadPosition;
        let maxDeflection = 0;
        for (let i = 0; i <= CANVAS_CONFIG.numPoints; i++) {
            const x = (i / CANVAS_CONFIG.numPoints) * BEAM_CONFIG.length;
            const deflection = computeDeflectionPointLoad(P, a, x);
            if (deflection > maxDeflection) maxDeflection = deflection;
        }
        return { value: maxDeflection * 1000, position: 0 };
    } else {
        const w = P / BEAM_CONFIG.length;
        const L = BEAM_CONFIG.length;
        const E = BEAM_CONFIG.E[state.material];
        const I = BEAM_CONFIG.I;
        const maxDeflection = (5 * w * Math.pow(L, 4)) / (384 * E * I);
        return { value: maxDeflection * 1000, position: L / 2 };
    }
}

function updateVisualization() {
    const maxDeflResult = computeMaxDeflection();
    state.targetDeflection = maxDeflResult.value;
    animateDeflection();
    updateResultsDisplay(maxDeflResult.value);
    checkSafetyAlert(maxDeflResult.value);
    addToHistory(maxDeflResult.value);
    addToDataLog(maxDeflResult.value);
}

function animateDeflection() {
    if (state.animationFrame) cancelAnimationFrame(state.animationFrame);
    const animate = () => {
        const diff = state.targetDeflection - state.currentDeflection;
        if (Math.abs(diff) < 0.01) {
            state.currentDeflection = state.targetDeflection;
            drawBeam();
            return;
        }
        state.currentDeflection += diff * 0.15;
        drawBeam();
        state.animationFrame = requestAnimationFrame(animate);
    };
    animate();
}

function drawBeam() {
    const { width, height, beamY, beamLength, leftMargin, visualScale, numPoints } = CANVAS_CONFIG;
    ctx.clearRect(0, 0, width, height);
    drawGrid();
    drawSupports();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(leftMargin, beamY);
    ctx.lineTo(leftMargin + beamLength, beamY);
    ctx.stroke();
    ctx.setLineDash([]);
    const P = state.loadMagnitude * 1000;
    const deflections = [];
    for (let i = 0; i <= numPoints; i++) {
        const x = (i / numPoints) * BEAM_CONFIG.length;
        let deflection;
        if (state.loadType === 'point') {
            deflection = computeDeflectionPointLoad(P, state.loadPosition, x);
        } else {
            const w = P / BEAM_CONFIG.length;
            deflection = computeDeflectionUDL(w, x);
        }
        deflections.push({
            x: leftMargin + (i / numPoints) * beamLength,
            y: beamY + deflection * visualScale
        });
    }
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(deflections[0].x, deflections[0].y);
    for (let i = 1; i < deflections.length; i++) ctx.lineTo(deflections[i].x, deflections[i].y);
    ctx.stroke();
    drawLoadArrow();
    drawScaleIndicator();
}

function drawGrid() {
    const { width, height } = CANVAS_CONFIG;
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 1;
    for (let x = 0; x <= width; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
    for (let y = 0; y <= height; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
}

function drawSupports() {
    const { beamY, beamLength, leftMargin } = CANVAS_CONFIG;
    const supportHeight = 20, supportWidth = 30;
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(leftMargin, beamY);
    ctx.lineTo(leftMargin - supportWidth / 2, beamY + supportHeight);
    ctx.lineTo(leftMargin + supportWidth / 2, beamY + supportHeight);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(leftMargin + beamLength, beamY);
    ctx.lineTo(leftMargin + beamLength - supportWidth / 2, beamY + supportHeight);
    ctx.lineTo(leftMargin + beamLength + supportWidth / 2, beamY + supportHeight);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(leftMargin - supportWidth, beamY + supportHeight);
    ctx.lineTo(leftMargin + beamLength + supportWidth, beamY + supportHeight);
    ctx.stroke();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1;
    for (let x = leftMargin - supportWidth; x < leftMargin + beamLength + supportWidth; x += 10) {
        ctx.beginPath();
        ctx.moveTo(x, beamY + supportHeight);
        ctx.lineTo(x - 8, beamY + supportHeight + 10);
        ctx.stroke();
    }
}

function drawLoadArrow() {
    const { beamY, beamLength, leftMargin } = CANVAS_CONFIG;
    const arrowLength = Math.min(60, 20 + state.loadMagnitude);
    if (state.loadType === 'point') {
        const loadX = leftMargin + (state.loadPosition / BEAM_CONFIG.length) * beamLength;
        ctx.strokeStyle = '#ef4444';
        ctx.fillStyle = '#ef4444';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(loadX, beamY - arrowLength - 10);
        ctx.lineTo(loadX, beamY - 10);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(loadX, beamY - 5);
        ctx.lineTo(loadX - 8, beamY - 15);
        ctx.lineTo(loadX + 8, beamY - 15);
        ctx.closePath();
        ctx.fill();
        ctx.font = 'bold 12px Inter, sans-serif';
        ctx.fillStyle = '#ef4444';
        ctx.textAlign = 'center';
        ctx.fillText(`${state.loadMagnitude} kN`, loadX, beamY - arrowLength - 15);
    } else {
        const numArrows = 8;
        const spacing = beamLength / (numArrows - 1);
        const smallArrowLength = arrowLength * 0.7;
        ctx.strokeStyle = '#ef4444';
        ctx.fillStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(leftMargin, beamY - smallArrowLength - 10);
        ctx.lineTo(leftMargin + beamLength, beamY - smallArrowLength - 10);
        ctx.stroke();
        for (let i = 0; i < numArrows; i++) {
            const x = leftMargin + i * spacing;
            ctx.beginPath();
            ctx.moveTo(x, beamY - smallArrowLength - 10);
            ctx.lineTo(x, beamY - 10);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(x, beamY - 5);
            ctx.lineTo(x - 5, beamY - 12);
            ctx.lineTo(x + 5, beamY - 12);
            ctx.closePath();
            ctx.fill();
        }
        ctx.font = 'bold 12px Inter, sans-serif';
        ctx.textAlign = 'center';
        const w = (state.loadMagnitude / BEAM_CONFIG.length).toFixed(2);
        ctx.fillText(`${w} kN/m`, leftMargin + beamLength / 2, beamY - smallArrowLength - 20);
    }
}

function drawScaleIndicator() {
    const { width, height } = CANVAS_CONFIG;
    ctx.font = '10px Inter, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.fillText('Scale: Deflection × 5000', 10, height - 10);
}

function updateResultsDisplay(deflection) {
    elements.maxDeflection.textContent = `${deflection.toFixed(2)} mm`;
    elements.maxDeflection.classList.remove('safe', 'caution', 'critical');
    elements.safetyStatus.classList.remove('safe', 'caution', 'critical');
    let status, statusClass;
    if (deflection <= BEAM_CONFIG.cautionThreshold) {
        status = 'Safe';
        statusClass = 'safe';
    } else if (deflection <= BEAM_CONFIG.allowableDeflection) {
        status = 'Caution';
        statusClass = 'caution';
    } else {
        status = 'Critical';
        statusClass = 'critical';
    }
    elements.maxDeflection.classList.add(statusClass);
    elements.safetyStatus.textContent = status;
    elements.safetyStatus.classList.add(statusClass);
}

let alertCooldown = false;
function checkSafetyAlert(deflection) {
    if (deflection > BEAM_CONFIG.allowableDeflection && !alertCooldown) {
        showToast();
        playAlertSound();
        alertCooldown = true;
        setTimeout(() => alertCooldown = false, 3000);
    } else if (deflection <= BEAM_CONFIG.allowableDeflection) {
        hideToast();
    }
}
function showToast() { elements.toast.classList.remove('hidden'); }
function hideToast() { elements.toast.classList.add('hidden'); }
function playAlertSound() {
    try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const oscillator = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        oscillator.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        oscillator.frequency.value = 800;
        oscillator.type = 'sine';
        gainNode.gain.setValueAtTime(0.3, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
        oscillator.start(audioCtx.currentTime);
        oscillator.stop(audioCtx.currentTime + 0.3);
    } catch (e) { console.log('Audio alert not available'); }
}

function initializeChart() {
    const chartCanvas = document.getElementById('deflectionChart');
    if (!chartCanvas) return;
    const chartCtx = chartCanvas.getContext('2d');
    chart = new Chart(chartCtx, {
        type: 'line',
        data: { labels: [], datasets: [
            { label: 'Deflection (mm)', data: [], borderColor: '#2563eb', backgroundColor: 'rgba(37,99,235,0.1)', borderWidth: 2, fill: true, tension: 0.3, pointRadius: 4, pointBackgroundColor: '#2563eb' },
            { label: 'Safe Limit (16 mm)', data: [], borderColor: '#ef4444', borderWidth: 2, borderDash: [5,5], fill: false, pointRadius: 0 }
        ] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: true, position: 'top' } }, scales: { x: { title: { display: true, text: 'Reading #' } }, y: { title: { display: true, text: 'Deflection (mm)' }, beginAtZero: true, suggestedMax: 25 } } }
    });
}

function addToHistory(deflection) {
    state.readingCount++;
    state.deflectionHistory.push(deflection);
    if (state.deflectionHistory.length > 20) state.deflectionHistory.shift();
    if (chart) {
        chart.data.labels = state.deflectionHistory.map((_, i) => state.readingCount - state.deflectionHistory.length + i + 1);
        chart.data.datasets[0].data = state.deflectionHistory;
        chart.data.datasets[1].data = state.deflectionHistory.map(() => BEAM_CONFIG.allowableDeflection);
        chart.update('none');
    }
}

function addToDataLog(deflection) {
    const status = deflection <= BEAM_CONFIG.cautionThreshold ? 'Safe' : (deflection <= BEAM_CONFIG.allowableDeflection ? 'Caution' : 'Critical');
    const entry = { reading: state.readingCount, load: state.loadMagnitude, position: state.loadType === 'point' ? state.loadPosition : '-', deflection: deflection.toFixed(2), status: status };
    state.dataLog.push(entry);
    if (state.dataLog.length > 10) state.dataLog.shift();
    updateDataTable();
}
function updateDataTable() {
    if (!elements.dataTableBody) return;
    elements.dataTableBody.innerHTML = state.dataLog.slice().reverse().map(entry => {
        const statusClass = entry.status.toLowerCase();
        return `<tr><td>${entry.reading}</td><td>${entry.load} kN</td><td>${entry.position === '-' ? 'UDL' : entry.position + ' m'}</td><td>${entry.deflection} mm</td><td><span class="status-badge ${statusClass}">${entry.status}</span></td></tr>`;
    }).join('');
}

function startLiveSensor() {
    let time = 0;
    state.sensorInterval = setInterval(() => {
        const baseLoad = 20 + 15 * Math.sin(time * 0.5);
        const noise = (Math.random() - 0.5) * 5;
        const newLoad = Math.max(0, Math.min(50, baseLoad + noise));
        state.loadMagnitude = Math.round(newLoad);
        elements.loadSlider.value = state.loadMagnitude;
        elements.loadValue.textContent = state.loadMagnitude;
        updateVisualization();
        time += 0.2;
    }, 2000);
}
function stopLiveSensor() { if (state.sensorInterval) { clearInterval(state.sensorInterval); state.sensorInterval = null; } }

function handleCanvasClick(e) {
    if (state.loadType !== 'point') return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const { beamLength, leftMargin } = CANVAS_CONFIG;
    const beamX = x - leftMargin;
    if (beamX >= 0 && beamX <= beamLength) {
        const position = (beamX / beamLength) * BEAM_CONFIG.length;
        state.loadPosition = Math.round(position * 10) / 10;
        elements.positionSlider.value = state.loadPosition;
        elements.positionValue.textContent = state.loadPosition.toFixed(1);
        updateVisualization();
    }
}

function resetSimulation() {
    stopLiveSensor();
    state.loadMagnitude = 0;
    state.loadPosition = 2;
    state.currentDeflection = 0;
    state.targetDeflection = 0;
    elements.loadSlider.value = 0;
    elements.loadValue.textContent = '0';
    elements.positionSlider.value = 2;
    elements.positionValue.textContent = '2.0';
    elements.liveSensorToggle.checked = false;
    hideToast();
    updateVisualization();
}

function exportData() {
    if (state.dataLog.length === 0) { alert('No data to export. Run some simulations first!'); return; }
    let csv = 'Reading,Load (kN),Position,Deflection (mm),Status\n';
    state.dataLog.forEach(entry => { csv += `${entry.reading},${entry.load},${entry.position},${entry.deflection},${entry.status}\n`; });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'beam_deflection_data.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
}

// ===== Bending Stress Simulator (independent) =====
let stressCanvas, stressCtx;
let stressElements = {};

function initBendingStressSimulator() {
    stressCanvas = document.getElementById('stressCanvas');
    if (!stressCanvas) return;
    stressCtx = stressCanvas.getContext('2d');

    stressElements = {
        materialSelect: document.getElementById('stressMaterialSelect'),
        momentSlider: document.getElementById('momentSlider'),
        momentValue: document.getElementById('momentValue'),
        stressValue: document.getElementById('bendingStressValue'),
        statusSpan: document.getElementById('bendingStressStatus'),
        resetBtn: document.getElementById('resetStressBtn')
    };

    stressElements.materialSelect.addEventListener('change', updateBendingStress);
    stressElements.momentSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        stressElements.momentValue.textContent = val;
        updateBendingStress();
    });
    stressElements.resetBtn.addEventListener('click', () => {
        stressElements.momentSlider.value = '0';
        stressElements.momentValue.textContent = '0';
        updateBendingStress();
    });

    updateBendingStress();
}

function updateBendingStress() {
    const material = stressElements.materialSelect.value;
    const moment_kNm = parseFloat(stressElements.momentSlider.value);
    const moment_Nm = moment_kNm * 1000;

    const I = BEAM_CONFIG.I;
    const y = SECTION.y;
    const stress_Pa = (moment_Nm * y) / I;
    const stress_MPa = stress_Pa / 1e6;
    const yieldStrength = YIELD_STRENGTH[material];

    stressElements.stressValue.textContent = `${stress_MPa.toFixed(2)} MPa`;
    stressElements.stressValue.classList.remove('safe', 'caution', 'critical');

    let status = 'Safe';
    let statusClass = 'safe';
    if (stress_MPa >= yieldStrength) {
        status = 'Exceeded';
        statusClass = 'critical';
    } else if (stress_MPa >= yieldStrength * 0.8) {
        status = 'Near Limit';
        statusClass = 'caution';
    }
    stressElements.statusSpan.textContent = status;
    stressElements.statusSpan.className = `status-badge ${statusClass}`;
    stressElements.stressValue.classList.add(statusClass);

    drawStressDistribution(stress_MPa, yieldStrength);
}

function drawStressDistribution(stress_MPa, yieldStrength) {
    if (!stressCtx) return;
    const w = stressCanvas.width;
    const h = stressCanvas.height;
    stressCtx.clearRect(0, 0, w, h);

    const rectWidth = 80;
    const rectHeight = 160;
    const rectX = (w - rectWidth) / 2;
    const rectY = (h - rectHeight) / 2;
    const neutralY = rectY + rectHeight / 2;

    const gradient = stressCtx.createLinearGradient(rectX, rectY, rectX, rectY + rectHeight);
    const maxStressRatio = Math.min(1, Math.abs(stress_MPa) / yieldStrength);
    const topColor = `rgba(59, 130, 246, ${0.3 + maxStressRatio * 0.7})`;
    const neutralColor = 'rgba(200, 200, 200, 0.5)';
    const bottomColor = `rgba(239, 68, 68, ${0.3 + maxStressRatio * 0.7})`;
    gradient.addColorStop(0, topColor);
    gradient.addColorStop(0.5, neutralColor);
    gradient.addColorStop(1, bottomColor);

    stressCtx.fillStyle = gradient;
    stressCtx.fillRect(rectX, rectY, rectWidth, rectHeight);
    stressCtx.strokeStyle = '#2c3e50';
    stressCtx.lineWidth = 2;
    stressCtx.strokeRect(rectX, rectY, rectWidth, rectHeight);

    stressCtx.beginPath();
    stressCtx.moveTo(rectX - 10, neutralY);
    stressCtx.lineTo(rectX + rectWidth + 10, neutralY);
    stressCtx.strokeStyle = '#94a3b8';
    stressCtx.setLineDash([5, 5]);
    stressCtx.stroke();
    stressCtx.setLineDash([]);

    stressCtx.font = '12px Inter, sans-serif';
    stressCtx.fillStyle = '#1e293b';
    stressCtx.textAlign = 'center';
    stressCtx.fillText('Compression (-)', rectX + rectWidth/2, rectY - 8);
    stressCtx.fillText('Tension (+)', rectX + rectWidth/2, rectY + rectHeight + 18);
    stressCtx.fillText('Neutral axis', rectX + rectWidth + 15, neutralY + 4);

    stressCtx.font = 'bold 14px Inter';
    stressCtx.fillStyle = stress_MPa >= yieldStrength ? '#ef4444' : '#2563eb';
    stressCtx.fillText(`${stress_MPa.toFixed(1)} MPa`, rectX + rectWidth + 20, neutralY - 10);
}