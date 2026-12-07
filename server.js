// ============================================================================
// MOTOR MONITOR - FUTTTURA CONTROL STATION
// Servidor Backend: Express + MQTT + MongoDB + Server-Sent Events (SSE)
// ============================================================================

const express = require('express');
const cors = require('cors');
const mqtt = require('mqtt');
const mongoose = require('mongoose');

const Measurement = require('./models/Measurement');
const Alert = require('./models/Alert');
const Config = require('./models/Config');
const { evaluarMedicion } = require('./detector');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = 3001;
const MONGO_URI = 'mongodb://127.0.0.1:27017/motor_monitor_futtturna';
const os = require('os');
const wifiIp = ((os.networkInterfaces()['Wi-Fi'] || []).find((i) => i.family === 'IPv4') || {}).address || '10.47.57.74';
const MQTT_URL = 'mqtt://' + wifiIp + ':1883';

// Estado en vivo del sistema
let systemState = {
  esp32Status: 'OFFLINE', // OFFLINE | ONLINE | ERROR
  mqttConnected: false,
  dbConnected: false,
  pumpActive: false,
  lastSeen: null,
  latestMeasurement: null
};

// Clientes conectados por Server-Sent Events (tiempo real al navegador)
let sseClients = [];
let mqttClient = null;

function broadcastSSE(event, payload) {
  const data = 'event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n';
  sseClients.forEach((res) => res.write(data));
}

async function getConfig() {
  let cfg = await Config.findOne({ key: 'default' });
  if (!cfg) {
    cfg = await Config.create({ key: 'default' });
  }
  return cfg;
}

// Procesar una medicion (real por MQTT o simulada desde Experimentos)
async function procesarTelemetria(rawPayload) {
  const cfg = await getConfig();
  const evalRes = evaluarMedicion(rawPayload, cfg);

  const saved = await Measurement.create({
    deviceId: rawPayload.deviceId || 'esp32-motor-01',
    runId: rawPayload.runId || (rawPayload.isSimulated ? 'experimento-simulado' : 'corrida-vivo'),
    temperature: evalRes.temperature,
    vibration: evalRes.vibration,
    current: evalRes.current,
    currentAvailable: evalRes.currentAvailable,
    motorStatus: evalRes.motorStatus,
    temperatureStatus: evalRes.temperatureStatus,
    currentStatus: evalRes.currentStatus,
    thresholdAnomaly: evalRes.thresholdAnomaly,
    statisticalAnomaly: evalRes.statisticalAnomaly,
    zScoreTemp: evalRes.zScoreTemp,
    ewmaTemp: evalRes.ewmaTemp,
    isSimulated: Boolean(rawPayload.isSimulated),
    scenario: rawPayload.scenario || 'REAL'
  });

  // Guardar alertas generadas
  for (const a of evalRes.alertas) {
    await Alert.create({
      ...a,
      isSimulated: Boolean(rawPayload.isSimulated)
    });
  }

  systemState.latestMeasurement = saved;
  if (!rawPayload.isSimulated) {
    systemState.lastSeen = new Date();
    systemState.esp32Status = evalRes.temperatureStatus === 'ERROR_SENSOR' ? 'ERROR' : 'ONLINE';
    if (typeof rawPayload.pumpActive === 'boolean') systemState.pumpActive = rawPayload.pumpActive;
  }

  broadcastSSE('telemetry', {
    measurement: saved,
    systemState
  });

  return saved;
}

// Vigilante de desconexion de ESP32 (si pasa > 8s sin datos reales)
setInterval(async () => {
  if (systemState.lastSeen && systemState.esp32Status !== 'OFFLINE') {
    const diffMs = Date.now() - new Date(systemState.lastSeen).getTime();
    if (diffMs > 8000) {
      systemState.esp32Status = 'OFFLINE';
      await Alert.create({
        type: 'PERDIDA_COMUNICACION',
        severity: 'ERROR',
        value: Math.round(diffMs / 1000) + 's',
        message: 'ESP32 dejo de enviar telemetria por MQTT.',
        method: 'SISTEMA',
        isSimulated: false
      });
      broadcastSSE('status', systemState);
    }
  }
}, 3000);

// ---- ENDPOINTS REST ----

// Stream en tiempo real (SSE)
app.get('/api/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  sseClients.push(res);
  res.write('event: status\ndata: ' + JSON.stringify(systemState) + '\n\n');
  req.on('close', () => {
    sseClients = sseClients.filter((c) => c !== res);
  });
});

app.get('/api/status', async (req, res) => {
  const cfg = await getConfig();
  const activeAlerts = await Alert.countDocuments({ status: 'ACTIVA' });
  res.json({ systemState, config: cfg, activeAlerts });
});

app.get('/api/measurements', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const items = await Measurement.find().sort({ timestamp: -1 }).limit(limit);
  res.json(items);
});

app.get('/api/alerts', async (req, res) => {
  const items = await Alert.find().sort({ timestamp: -1 }).limit(100);
  res.json(items);
});

app.patch('/api/alerts/:id/resolve', async (req, res) => {
  const updated = await Alert.findByIdAndUpdate(req.params.id, { status: 'RESUELTA' }, { new: true });
  res.json(updated);
});

app.get('/api/config', async (req, res) => {
  res.json(await getConfig());
});

app.put('/api/config', async (req, res) => {
  const cfg = await Config.findOneAndUpdate({ key: 'default' }, req.body, { new: true, upsert: true });
  broadcastSSE('config', cfg);
  res.json(cfg);
});

// Control remoto de bomba por MQTT
app.post('/api/pump', (req, res) => {
  if (!mqttClient || !systemState.mqttConnected) return res.status(503).json({ ok: false, error: 'MQTT desconectado' });
  const active = Boolean(req.body.active);
  mqttClient.publish('motor-monitor/control', active ? 'ON' : 'OFF');
  systemState.pumpActive = active;
  broadcastSSE('status', systemState);
  res.json({ ok: true, pumpActive: active });
});

// Endpoint para pruebas controladas (Experimentos claramente marcados como simulados)
app.post('/api/experiments/simulate', async (req, res) => {
  const { scenario } = req.body;
  const scenarios = {
    NORMAL: { temperature: 26.5, current: 0.18, currentAvailable: true },
    TEMP_ELEVADA: { temperature: 34.8, current: 0.21, currentAvailable: true },
    CORRIENTE_ELEVADA: { temperature: 29.0, current: 0.38, currentAvailable: true },
    CRITICO: { temperature: 43.5, current: 0.62, currentAvailable: true },
    ERROR_SENSOR: { temperature: -127, current: null, currentAvailable: false }
  };
  const base = scenarios[scenario] || scenarios.NORMAL;
  const saved = await procesarTelemetria({
    ...base,
    deviceId: 'simulador-experimentos',
    runId: 'exp-' + (scenario || 'NORMAL'),
    isSimulated: true,
    scenario: scenario || 'NORMAL'
  });
  res.json(saved);
});

// ---- CONEXION MONGODB Y MQTT ----
async function start() {
  await mongoose.connect(MONGO_URI);
  systemState.dbConnected = true;
  console.log('[OK] Conectado a MongoDB local:', MONGO_URI);

  mqttClient = mqtt.connect(MQTT_URL);
  mqttClient.on('connect', () => {
    systemState.mqttConnected = true;
    console.log('[OK] Conectado a Broker Mosquitto:', MQTT_URL);
    mqttClient.subscribe('motor-monitor/#');
    broadcastSSE('status', systemState);
  });

  mqttClient.on('error', (err) => {
    systemState.mqttConnected = false;
    console.error('[ERROR MQTT]', err.message);
  });

  mqttClient.on('message', async (topic, message) => {
    if (topic === 'motor-monitor/measurements') {
      try {
        const data = JSON.parse(message.toString());
        if (typeof data.temperature !== 'number' && data.temperature !== null) return;
        await procesarTelemetria({ ...data, isSimulated: false, scenario: 'REAL' });
      } catch (e) {
        console.error('[MQTT JSON INVALIDO]', e.message);
      }
    }
  });

  app.listen(PORT, () => {
    console.log('[OK] Backend FUTTTURA escuchando en http://localhost:' + PORT);
  });
}

start().catch((err) => {
  console.error('[ERROR FATAL]', err);
  process.exit(1);
});