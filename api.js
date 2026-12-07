// Cliente HTTP y SSE para comunicar la estacion FUTTTURA con el Backend Express
export const API_BASE = 'http://localhost:3001/api';

export async function fetchStatus() {
  const res = await fetch(API_BASE + '/status');
  return res.json();
}

export async function fetchMeasurements(limit = 80) {
  const res = await fetch(API_BASE + '/measurements?limit=' + limit);
  return res.json();
}

export async function fetchAlerts() {
  const res = await fetch(API_BASE + '/alerts');
  return res.json();
}

export async function resolveAlert(id) {
  const res = await fetch(API_BASE + '/alerts/' + id + '/resolve', { method: 'PATCH' });
  return res.json();
}

export async function saveConfig(cfg) {
  const res = await fetch(API_BASE + '/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cfg)
  });
  return res.json();
}

export async function runSimulation(scenario) {
  const res = await fetch(API_BASE + '/experiments/simulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario })
  });
  return res.json();
}
export async function togglePump(active) {
  const res = await fetch(API_BASE + '/pump', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active })
  });
  return res.json();
}