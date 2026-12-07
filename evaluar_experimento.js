// Evaluacion comparativa: Umbrales Fijos vs Detector Estadistico (Z-Score)
const mongoose = require('mongoose');
const Measurement = require('./models/Measurement');

function metricas(nombre, pares) {
  let vp = 0, fp = 0, vn = 0, fn = 0;
  for (const { real, pred } of pares) {
    if (real && pred) vp++;
    else if (!real && pred) fp++;
    else if (!real && !pred) vn++;
    else fn++;
  }
  const prec = (vp + fp) ? (vp / (vp + fp)) : 0;
  const rec  = (vp + fn) ? (vp / (vp + fn)) : 0;
  const f1   = (prec + rec) ? (2 * prec * rec) / (prec + rec) : 0;
  console.log(`\n=== ${nombre} ===`);
  console.log(`Matriz de Confusion -> VP: ${vp} | FP: ${fp} | VN: ${vn} | FN: ${fn}`);
  console.log(`Precision: ${(prec * 100).toFixed(1)}% | Recall: ${(rec * 100).toFixed(1)}% | F1-Score: ${(f1 * 100).toFixed(1)}%`);
  console.log(`Falsas Alarmas (FP): ${fp}`);
}

async function run() {
  await mongoose.connect('mongodb://127.0.0.1:27017/motor_monitor_futtturna');
  // Tomar las ultimas 60 mediciones reales (no simuladas) ordenadas cronologicamente
  const docs = await Measurement.find({ isSimulated: false, temperature: { $gt: -55 } })
    .sort({ timestamp: -1 })
    .limit(60);
  const data = docs.reverse();

  if (data.length < 10) {
    console.log('Aun hay pocas muestras reales (' + data.length + '). Espera 30s mas y vuelve a correr.');
    process.exit(0);
  }

  // Linea base de las primeras 10 muestras en reposo
  const baseTemps = data.slice(0, 10).map(d => d.temperature);
  const baseMean = baseTemps.reduce((a, b) => a + b, 0) / baseTemps.length;

  // Etiqueta real: anomalia inducida si sube >= 3.0 C sobre linea base o vibracion >= 15%
  const paresUmbral = [];
  const paresEstadistico = [];
  let latUmbral = null, latStat = null, inicioAnomalia = null;

  data.forEach((d, idx) => {
    const esAnomaliaReal = (d.temperature >= baseMean + 3.0) || ((d.vibration || 0) >= 15);
    if (esAnomaliaReal && inicioAnomalia === null) inicioAnomalia = idx;

    const predUmbral = Boolean(d.thresholdAnomaly);
    const predStat   = Boolean(d.statisticalAnomaly) || ((d.vibration || 0) >= 40);

    if (inicioAnomalia !== null) {
      if (predUmbral && latUmbral === null) latUmbral = (idx - inicioAnomalia) * 2;
      if (predStat && latStat === null) latStat = (idx - inicioAnomalia) * 2;
    }

    paresUmbral.push({ real: esAnomaliaReal, pred: predUmbral });
    paresEstadistico.push({ real: esAnomaliaReal, pred: predStat });
  });

  console.log(`\nMuestras reales analizadas: ${data.length} | Linea base Temp: ${baseMean.toFixed(2)} C`);
  metricas('METODO 1: UMBRALES FIJOS (Referencia)', paresUmbral);
  console.log(`Latencia de deteccion: ${latUmbral !== null ? latUmbral + ' segundos' : 'No detecto'}`);
  metricas('METODO 2: DETECTOR ESTADISTICO (Z-Score + EWMA)', paresEstadistico);
  console.log(`Latencia de deteccion: ${latStat !== null ? latStat + ' segundos' : 'No detecto'}`);
  process.exit(0);
}

run();