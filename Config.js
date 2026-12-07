// Modelo de Mongoose para guardar umbrales sin editar el codigo fuente
const mongoose = require('mongoose');

const configSchema = new mongoose.Schema({
  key: { type: String, unique: true, default: 'default' },
  tempWarning: { type: Number, default: 32.0 },
  tempCritical: { type: Number, default: 38.0 },
  currWarning: { type: Number, default: 0.30 },
  currCritical: { type: Number, default: 0.50 },
  refreshIntervalMs: { type: Number, default: 2000 },
  visualAlerts: { type: Boolean, default: true },
  zScoreLimit: { type: Number, default: 2.5 }
});

module.exports = mongoose.model('Config', configSchema);