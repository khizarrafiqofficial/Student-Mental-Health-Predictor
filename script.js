/* ==========================================================
   MindMetrics – Student Mental Health Predictor (frontend)
   Talks to the FastAPI backend: POST /predict
   ========================================================== */

// ---------- Config ----------
const API_BASE_URL = 'http://127.0.0.1:2200';
// Assumed range of the model's output (adjust if your target uses a different scale).
const SCORE_MIN = 0;
const SCORE_MAX = 10;

const COUNTRIES = [
  'USA', 'India', 'UK', 'Canada', 'Australia', 'Germany', 'France', 'Mexico', 'Turkey',
  'Pakistan', 'Bangladesh', 'Brazil', 'China', 'Japan', 'South Korea', 'Italy', 'Spain',
  'Netherlands', 'Sweden', 'Norway', 'Denmark', 'Switzerland', 'Ireland', 'Russia', 'Ukraine',
  'Poland', 'Egypt', 'Nigeria', 'South Africa', 'Kenya', 'Saudi Arabia', 'UAE', 'Indonesia',
  'Philippines', 'Vietnam', 'Thailand', 'Malaysia', 'Singapore', 'Argentina', 'Chile', 'Colombia', 'Other'
];

// Field metadata for client-side validation (mirrors the Pydantic model)
const FIELDS = {
  Age:                     { type: 'int',    min: 10, max: 100, label: 'Age' },
  Gender:                  { type: 'select', label: 'Gender' },
  Country:                 { type: 'text',   label: 'Country' },
  Academic_Level:          { type: 'select', label: 'Academic level' },
  Most_Used_Platform:      { type: 'select', label: 'Most used platform' },
  Purpose_Of_Use:          { type: 'select', label: 'Purpose of use' },
  Avg_Daily_Usage_Hours:   { type: 'float',  min: 0, max: 24, label: 'Average daily usage' },
  Daily_Unlocks:           { type: 'int',    min: 0, label: 'Daily unlocks' },
  Study_Hours:             { type: 'float',  min: 0, max: 24, label: 'Study hours' },
  Physical_Activity_Hours: { type: 'float',  min: 0, max: 24, label: 'Physical activity hours' },
  Sleep_Hours_Per_Night:   { type: 'float',  min: 0, max: 24, label: 'Sleep hours' },
  Stress_Level:            { type: 'select', label: 'Stress level' },
};

const SAMPLE = {
  Age: 21, Gender: 'Female', Country: 'India', Academic_Level: 'Undergraduate',
  Most_Used_Platform: 'Instagram', Purpose_Of_Use: 'Entertainment',
  Avg_Daily_Usage_Hours: 5.5, Daily_Unlocks: 90, Study_Hours: 4,
  Physical_Activity_Hours: 1, Sleep_Hours_Per_Night: 6.5, Stress_Level: 'Medium',
};

// ---------- DOM ----------
const $ = (sel, root = document) => root.querySelector(sel);
const form = $('#predictForm');
const submitBtn = $('#submitBtn');
const resultCard = $('#resultCard');
const formAlert = $('#formAlert');

// ---------- Init ----------
$('#apiUrlLabel').textContent = API_BASE_URL;
$('#countryList').innerHTML = COUNTRIES.map(c => `<option value="${c}">`).join('');
checkApi();

// Sliders <-> number inputs
document.querySelectorAll('input[type=range][data-sync]').forEach(range => {
  const num = document.getElementById(range.dataset.sync);
  const paint = () => range.style.setProperty('--fill', `${(range.value / range.max) * 100}%`);
  range.addEventListener('input', () => { num.value = range.value; clearError(num.name); paint(); });
  num.addEventListener('input', () => {
    const v = parseFloat(num.value);
    range.value = Number.isNaN(v) ? 0 : Math.min(Math.max(v, 0), 24);
    paint();
  });
  num._paint = paint;
  paint();
});

// Clear field error on edit
form.addEventListener('input', e => e.target.name && clearError(e.target.name));
form.addEventListener('change', e => e.target.name && clearError(e.target.name));

$('#fillSample').addEventListener('click', () => {
  Object.entries(SAMPLE).forEach(([k, v]) => { form.elements[k].value = v; form.elements[k].dispatchEvent(new Event('input', { bubbles: true })); });
  clearAllErrors();
});
$('#resetBtn').addEventListener('click', resetAll);
$('#retryBtn').addEventListener('click', () => setState('idle'));
form.addEventListener('submit', onSubmit);

// ---------- Submit ----------
async function onSubmit(e) {
  e.preventDefault();
  clearAllErrors();

  const { payload, errors } = collectAndValidate();
  if (Object.keys(errors).length) {
    Object.entries(errors).forEach(([k, msg]) => showError(k, msg));
    showAlert('Please fix the highlighted fields and try again.');
    form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
    const first = form.querySelector('.field.invalid input, .field.invalid select');
    first && first.focus();
    return;
  }

  setLoading(true);
  setState('loading');
  scrollToResultOnMobile();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    // small minimum delay so the loading animation doesn't just flash
    const [res] = await Promise.all([
      fetch(`${API_BASE_URL}/predict`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }),
      sleep(600),
    ]);

    const data = await res.json().catch(() => null);

    if (!res.ok) throw buildApiError(res.status, data);

    const score = data && data.predicted_mental_health_score;
    if (typeof score !== 'number' || Number.isNaN(score)) {
      throw { title: 'Unexpected response', message: 'The server replied, but the prediction was missing from the response.' };
    }
    showResult(score);
    setApiStatus(true);
  } catch (err) {
    handleError(err);
  } finally {
    clearTimeout(timeout);
    setLoading(false);
  }
}

// ---------- Validation ----------
function collectAndValidate() {
  const payload = {};
  const errors = {};

  for (const [name, rule] of Object.entries(FIELDS)) {
    const el = form.elements[name];
    const raw = (el.value || '').trim();

    if (raw === '') { errors[name] = `${rule.label} is required.`; continue; }

    if (rule.type === 'int' || rule.type === 'float') {
      const n = Number(raw);
      if (Number.isNaN(n)) { errors[name] = `${rule.label} must be a number.`; continue; }
      if (rule.type === 'int' && !Number.isInteger(n)) { errors[name] = `${rule.label} must be a whole number.`; continue; }
      if (rule.min !== undefined && n < rule.min) { errors[name] = `${rule.label} must be at least ${rule.min}.`; continue; }
      if (rule.max !== undefined && n > rule.max) { errors[name] = `${rule.label} must be at most ${rule.max}.`; continue; }
      payload[name] = n;
    } else {
      payload[name] = raw;
    }
  }
  return { payload, errors };
}

// ---------- Error handling ----------
function buildApiError(status, data) {
  // FastAPI validation error: { detail: [ { loc: ['body','Age'], msg, type } ] }
  if (status === 422 && data && Array.isArray(data.detail)) {
    return { title: 'Invalid input', validation: data.detail };
  }
  if (status >= 500) {
    return { title: 'Server error', message: 'The prediction server hit an internal error. Check the backend terminal for details, then try again.' };
  }
  const detail = data && (typeof data.detail === 'string' ? data.detail : null);
  return { title: `Request failed (${status})`, message: detail || 'The server rejected the request.' };
}

function handleError(err) {
  // Server-side validation → map to fields
  if (err && err.validation) {
    const unmapped = [];
    err.validation.forEach(item => {
      const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : null;
      const msg = prettifyMsg(item.msg);
      if (field && FIELDS[field]) showError(field, `${msg}`);
      else unmapped.push(`${field ?? 'Request'}: ${msg}`);
    });
    showAlert('The server rejected some values. Please review the highlighted fields.', unmapped);
    setState('error', { title: 'Validation failed', message: 'Some inputs were not accepted by the API. Fix the highlighted fields and submit again.' });
    return;
  }

  // Timeout
  if (err && err.name === 'AbortError') {
    return setState('error', { title: 'Request timed out', message: 'The server took too long to respond. Please try again.' });
  }

  // Network / CORS / server down (fetch throws TypeError)
  if (err instanceof TypeError) {
    setApiStatus(false);
    return setState('error', {
      title: 'Cannot reach the API',
      message: `Make sure the backend is running at ${API_BASE_URL} (uvicorn main:app --port 2200 --reload) and try again.`,
    });
  }

  setState('error', { title: err.title || 'Something went wrong', message: err.message || 'An unexpected error occurred.' });
}

function prettifyMsg(msg = '') {
  return String(msg).replace(/^Input should be /, 'Must be ').replace(/^Value error, /, '');
}

function showError(name, msg) {
  const field = form.elements[name].closest('.field');
  field.classList.add('invalid');
  const out = field.querySelector(`[data-error-for="${name}"]`);
  if (out) out.textContent = msg;
}
function clearError(name) {
  const el = form.elements[name]; if (!el) return;
  const field = el.closest('.field'); if (!field) return;
  field.classList.remove('invalid');
}
function clearAllErrors() {
  form.querySelectorAll('.field.invalid').forEach(f => f.classList.remove('invalid'));
  formAlert.hidden = true; formAlert.innerHTML = '';
}
function showAlert(text, list = []) {
  formAlert.innerHTML = `<strong>${escapeHtml(text)}</strong>` +
    (list.length ? `<ul>${list.map(l => `<li>${escapeHtml(l)}</li>`).join('')}</ul>` : '');
  formAlert.hidden = false;
}

// ---------- Result UI ----------
function setState(state, info) {
  resultCard.dataset.state = state;
  if (state === 'error' && info) {
    $('#errorTitle').textContent = info.title;
    $('#errorMsg').textContent = info.message;
  }
}

function setLoading(on) {
  submitBtn.disabled = on;
  submitBtn.classList.toggle('loading', on);
  $('.btn-label', submitBtn).textContent = on ? 'Predicting…' : 'Predict score';
}

function showResult(score) {
  const band = getBand(score);
  const pct = Math.min(Math.max((score - SCORE_MIN) / (SCORE_MAX - SCORE_MIN), 0), 1);

  resultCard.style.setProperty('--gauge-a', band.a);
  resultCard.style.setProperty('--gauge-b', band.b);
  const badge = $('#resultBadge');
  badge.textContent = band.label;
  badge.style.background = band.a;
  $('#resultMsg').textContent = band.msg;
  $('#scoreMax').textContent = `/ ${SCORE_MAX}`;

  const bar = $('#gaugeBar');
  const CIRC = 2 * Math.PI * 84;
  bar.style.transition = 'none';
  bar.style.strokeDashoffset = CIRC;
  $('#scaleMarker').style.left = '0%';

  setState('success');
  void bar.getBoundingClientRect(); // reflow so the animation restarts
  bar.style.transition = '';
  requestAnimationFrame(() => {
    bar.style.strokeDashoffset = CIRC * (1 - pct);
    $('#scaleMarker').style.left = `${pct * 100}%`;
  });
  countUp($('#scoreValue'), score, 1200);
}

function getBand(score) {
  const p = (score - SCORE_MIN) / (SCORE_MAX - SCORE_MIN);
  if (p >= 0.8) return { label: 'Excellent', a: '#19c3a6', b: '#22c55e', msg: 'Habits and lifestyle point to a strong mental wellbeing profile.' };
  if (p >= 0.6) return { label: 'Good',      a: '#5b6cff', b: '#19c3a6', msg: 'Generally healthy outlook, with some room to improve habits.' };
  if (p >= 0.4) return { label: 'Moderate',  a: '#f5a623', b: '#f7c948', msg: 'Mixed signals. Better sleep, activity and less screen time may help.' };
  return            { label: 'Needs attention', a: '#e5484d', b: '#f5a623', msg: 'Several factors suggest elevated risk. Consider reaching out for support.' };
}

function countUp(el, target, duration) {
  const start = performance.now();
  const tick = now => {
    const t = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = (target * eased).toFixed(2);
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function resetAll() {
  form.reset();
  document.querySelectorAll('input[type=range][data-sync]').forEach(r => { r.value = 0; r.style.setProperty('--fill', '0%'); });
  clearAllErrors();
  setState('idle');
}

// ---------- API health ----------
async function checkApi() {
  try {
    const r = await fetch(`${API_BASE_URL}/`, { method: 'GET' });
    setApiStatus(r.ok);
  } catch { setApiStatus(false); }
}
function setApiStatus(online) {
  const el = $('#apiStatus');
  el.classList.toggle('online', online);
  el.classList.toggle('offline', !online);
  $('#apiStatusText').textContent = online ? 'API online' : 'API offline';
}

// ---------- Helpers ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function scrollToResultOnMobile() {
  if (window.matchMedia('(max-width: 960px)').matches) resultCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
