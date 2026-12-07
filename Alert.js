// Modelo de Mongoose para registrar alertas y eventos anomalos
const mongoose = require('mongoose');

const alertSchema = new mongoose.Schema({
  type: { type: String, required: true },      // Ej: TEMPERATURA_ELEVADA, SENSOR_DESCONECTADO
  severity: { type: String, required: true },  // ADVERTENCIA | CRITICA | ERROR
  value: { type: String, default: '--' },
  message: { type: String, required: true },
  method: { type: String, default: 'UMBRAL' }, // UMBRAL | ESTADISTICO_ZSCORE | SISTEMA
  status: { type: String, default: 'ACTIVA' }, // ACTIVA | RESUELTA
  isSimulated: { type: Boolean, default: false },
  timestamp: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Alert', alertSchema);