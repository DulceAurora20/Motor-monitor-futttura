// ============================================================================
// MOTOR MONITOR - Detector de Anomalias en JavaScript
// Compara dos metodos:
//   1) Referencia base: Umbrales fijos configurables
//   2) Detector estadistico en ventana movil: Z-Score + EWMA
// ============================================================================

const WINDOW_SIZE = 20;
const tempWindow = [];
let ewmaTemp = null;
const ALPHA_EWMA = 0.3;

function evaluarMedicion(data, config) {
  const temp = typeof data.temperature === 'number' ? data.temperature : null;
  const curr = typeof data.current === 'number' ? data.current : null;
  const vib = typeof data.vibration === 'number' ? data.vibration : 0;
  const currAvailable = Boolean(data.currentAvailable) && curr !== null;

  let temperatureStatus = 'NORMAL';
  let currentStatus = currAvailable ? 'NORMAL' : 'SIN_SENSOR';
  let motorStatus = 'NORMAL';
  let thresholdAnomaly = false;
  let statisticalAnomaly = false;
  let zScoreTemp = 0;

  const alertas = [];

  // 1. Validacion de sensor de temperatura desconectado (-127 C o null)
  if (temp === null || temp <= -55 || temp >= 125) {
    temperatureStatus = 'ERROR_SENSOR';
    motorStatus = 'ERROR_SENSOR';
    thresholdAnomaly = true;
    alertas.push({
      type: 'SENSOR_DESCONECTADO',
      severity: 'ERROR',
      value: '--',
      message: 'Sensor DS18B20 desconectado o fuera de rango.',
      method: 'SISTEMA'
    });
  } else {
    // --- METODO 1: Umbrales fijos (Referencia base) ---
    if (temp >= config.tempCritical) {
      temperatureStatus = 'CRITICA';
      motorStatus = 'CRITICO';
      thresholdAnomaly = true;
      alertas.push({
        type: 'TEMPERATURA_CRITICA',
        severity: 'CRITICA',
        value: temp.toFixed(2) + ' C',
        message: 'Temperatura critica supero limite de ' + config.tempCritical + ' C.',
        method: 'UMBRAL'
      });
    } else if (temp >= config.tempWarning) {
      temperatureStatus = 'ELEVADA';
      motorStatus = 'ADVERTENCIA';
      thresholdAnomaly = true;
      alertas.push({
        type: 'TEMPERATURA_ELEVADA',
        severity: 'ADVERTENCIA',
        value: temp.toFixed(2) + ' C',
        message: 'Temperatura elevada supero advertencia de ' + config.tempWarning + ' C.',
        method: 'UMBRAL'
      });
    }

    // --- METODO 2: Detector estadistico en ventana movil (Z-Score + EWMA) ---
    if (ewmaTemp === null) {
      ewmaTemp = temp;
    } else {
      ewmaTemp = ALPHA_EWMA * temp + (1 - ALPHA_EWMA) * ewmaTemp;
    }

    if (tempWindow.length >= 5) {
      const mean = tempWindow.reduce((a, b) => a + b, 0) / tempWindow.length;
      const variance = tempWindow.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / tempWindow.length;
      const std = Math.sqrt(variance);
      const safeStd = std < 0.25 ? 0.25 : std; // Evita falsas alarmas cuando la señal es plana
      zScoreTemp = Number(((temp - mean) / safeStd).toFixed(2));

      if (Math.abs(zScoreTemp) >= config.zScoreLimit) {
        statisticalAnomaly = true;
        alertas.push({
          type: 'ANOMALIA_ESTADISTICA_TEMP',
          severity: Math.abs(zScoreTemp) >= config.zScoreLimit + 1.0 ? 'CRITICA' : 'ADVERTENCIA',
          value: 'Z=' + zScoreTemp + ' (' + temp.toFixed(2) + ' C)',
          message: 'Cambio brusco detectado por Z-Score en ventana movil.',
          method: 'ESTADISTICO_ZSCORE'
        });
      }
    }

    // Solo alimentamos la ventana si no es una simulacion de falla extrema
    if (!data.isSimulated) {
      tempWindow.push(temp);
      if (tempWindow.length > WINDOW_SIZE) tempWindow.shift();
    }
  }

  // 2. Evaluacion de vibracion (SW-420)
  if (vib >= 75) { motorStatus = 'CRITICO'; thresholdAnomaly = true; alertas.push({ type: 'VIBRACION_CRITICA', severity: 'CRITICA', value: vib + '%', message: 'Vibracion excesiva en SW-420.', method: 'UMBRAL' }); } else if (vib >= 40) { if (motorStatus === 'NORMAL') motorStatus = 'ADVERTENCIA'; thresholdAnomaly = true; alertas.push({ type: 'VIBRACION_ELEVADA', severity: 'ADVERTENCIA', value: vib + '%', message: 'Vibracion elevada en SW-420.', method: 'UMBRAL' }); }
  // 3. Evaluacion de corriente (cuando haya sensor fisico o en experimentos simulados)
  if (currAvailable) {
    if (curr >= config.currCritical) {
      currentStatus = 'CRITICA';
      motorStatus = 'CRITICO';
      thresholdAnomaly = true;
      alertas.push({
        type: 'CORRIENTE_CRITICA',
        severity: 'CRITICA',
        value: curr.toFixed(2) + ' A',
        message: 'Corriente critica supero limite de ' + config.currCritical + ' A.',
        method: 'UMBRAL'
      });
    } else if (curr >= config.currWarning) {
      currentStatus = 'ELEVADA';
      if (motorStatus === 'NORMAL') motorStatus = 'ADVERTENCIA';
      thresholdAnomaly = true;
      alertas.push({
        type: 'CORRIENTE_ELEVADA',
        severity: 'ADVERTENCIA',
        value: curr.toFixed(2) + ' A',
        message: 'Corriente elevada supero advertencia de ' + config.currWarning + ' A.',
        method: 'UMBRAL'
      });
    }
  }

  return {
    temperature: temp,
    vibration: vib,
    current: curr,
    currentAvailable: currAvailable,
    motorStatus,
    temperatureStatus,
    currentStatus,
    thresholdAnomaly,
    statisticalAnomaly,
    zScoreTemp,
    ewmaTemp: ewmaTemp !== null ? Number(ewmaTemp.toFixed(2)) : 0,
    alertas
  };
}

module.exports = { evaluarMedicion };