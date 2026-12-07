// Modelo de Mongoose para almacenar cada medicion de telemetria
const mongoose = require('mongoose');

const measurementSchema = new mongoose.Schema({
  deviceId: { type: String, default: 'esp32-motor-01' },
  runId: { type: String, default: 'corrida-vivo' },
  temperature: { type: Number, default: null },
  vibration: { type: Number, default: 0 }, // Grados Celsius (DS18B20)
  current: { type: Number, default: null },     // Amperios (ACS712, null si no esta conectado)
  currentAvailable: { type: Boolean, default: false },
  motorStatus: { type: String, default: 'NORMAL' },
  temperatureStatus: { type: String, default: 'NORMAL' },
  currentStatus: { type: String, default: 'SIN_SENSOR' },
  // Resultados comparativos de deteccion de anomalias (JavaScript)
  thresholdAnomaly: { type: Boolean, default: false },
  statisticalAnomaly: { type: Boolean, default: false },
  zScoreTemp: { type: Number, default: 0 },
  ewmaTemp: { type: Number, default: 0 },
  isSimulated: { type: Boolean, default: false }, // Distingue datos reales vs experimentos
  scenario: { type: String, default: 'REAL' },
  timestamp: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Measurement', measurementSchema);