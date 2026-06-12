/**
 * Atmos — Live Weather App
 * script.js
 *
 * Features:
 *  • Geolocation auto-detect
 *  • Current weather (OpenWeather API)
 *  • 5-day / 3-hour forecast
 *  • Air Quality Index (AQI)
 *  • Hourly forecast cards
 *  • Dark / Light mode toggle
 *  • Last city persisted in localStorage
 *  • Dynamic weather-condition backgrounds
 *  • Live clock
 *  • Autocomplete (debounced)
 */

/* ═══════════════════════════════════════
   ⚙️  CONFIGURATION
   ─────────────────────────────────────
   Replace the value below with your
   OpenWeather API key.
   Get one free at https://openweathermap.org/api
   ═══════════════════════════════════════ */
const API_KEY = '1705a399d75a6869826ed94e3875e3a8';  // ← INSERT YOUR KEY HERE

const BASE    = 'https://api.openweathermap.org/data/2.5';
const GEO     = 'https://api.openweathermap.org/geo/1.0';
const UNITS   = 'metric';

/* ═══════════════════════════════════════
   DOM REFERENCES
   ═══════════════════════════════════════ */
const $ = id => document.getElementById(id);

const loadingOverlay  = $('loadingOverlay');
const errorBanner     = $('errorBanner');
const errorText       = $('errorText');
const dismissError    = $('dismissError');

const searchInput     = $('searchInput');
const searchBtn       = $('searchBtn');
const locationBtn     = $('locationBtn');
const themeToggle     = $('themeToggle');
const autocompleteList= $('autocompleteList');

const currentWeather  = $('currentWeather');
const cityName        = $('cityName');
const countryName     = $('countryName');
const currentDateTime = $('currentDateTime');
const temperature     = $('temperature');
const weatherIcon     = $('weatherIcon');
const weatherDesc     = $('weatherDesc');
const feelsLike       = $('feelsLike');
const humidity        = $('humidity');
const windSpeed       = $('windSpeed');
const pressure        = $('pressure');
const visibility      = $('visibility');
const sunrise         = $('sunrise');
const sunset          = $('sunset');
const aqiCard         = $('aqiCard');
const aqiValue        = $('aqiValue');
const aqiLabel        = $('aqiLabel');

const hourlySection   = $('hourlySection');
const hourlyList      = $('hourlyList');
const dailySection    = $('dailySection');
const dailyList       = $('dailyList');

/* ═══════════════════════════════════════
   STATE
   ═══════════════════════════════════════ */
let clockInterval = null;   // live clock timer
let currentTZ     = 0;      // timezone offset in seconds (from API)

/* ═══════════════════════════════════════
   INIT
   ═══════════════════════════════════════ */
(function init() {
  // Restore theme
  const saved = localStorage.getItem('atmos_theme') || 'dark';
  document.body.className = saved;

  // Restore last city or try geolocation
  const lastCity = localStorage.getItem('atmos_last_city');
  if (lastCity) {
    fetchWeatherByCity(lastCity);
  } else {
    detectLocation();
  }

  bindEvents();
  registerSW();
})();

/* ═══════════════════════════════════════
   EVENT BINDINGS
   ═══════════════════════════════════════ */
function bindEvents() {
  // Search on Enter or button click
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      closeAutocomplete();
      const val = searchInput.value.trim();
      if (val) fetchWeatherByCity(val);
    }
    if (e.key === 'Escape') closeAutocomplete();
  });
  searchBtn.addEventListener('click', () => {
    const val = searchInput.value.trim();
    if (val) { closeAutocomplete(); fetchWeatherByCity(val); }
  });

  // Geolocation
  locationBtn.addEventListener('click', detectLocation);

  // Theme toggle
  themeToggle.addEventListener('click', toggleTheme);

  // Dismiss error
  dismissError.addEventListener('click', () => errorBanner.classList.add('hidden'));

  // Autocomplete (debounced)
  searchInput.addEventListener('input', debounce(handleAutocomplete, 320));

  // Close autocomplete on outside click
  document.addEventListener('click', e => {
    if (!e.target.closest('.search-wrapper')) closeAutocomplete();
  });
}

/* ═══════════════════════════════════════
   GEOLOCATION
   ═══════════════════════════════════════ */
function detectLocation() {
  if (!navigator.geolocation) {
    showError('Geolocation is not supported by your browser. Please search for a city manually.');
    return;
  }

  showLoading();
  navigator.geolocation.getCurrentPosition(
    pos => fetchWeatherByCoords(pos.coords.latitude, pos.coords.longitude),
    err => {
      hideLoading();
      const msgs = {
        1: 'Location access denied. Please allow location permissions or search for a city.',
        2: 'Unable to determine your location. Please try again or search manually.',
        3: 'Location request timed out. Please search for a city instead.',
      };
      showError(msgs[err.code] || 'Location error. Please search for a city.');
    },
    { timeout: 10000, maximumAge: 60000 }
  );
}

/* ═══════════════════════════════════════
   FETCH HELPERS
   ═══════════════════════════════════════ */

/** Fetch by geographic coordinates */
async function fetchWeatherByCoords(lat, lon) {
  showLoading();
  try {
    const [curr, forecast, aqi] = await Promise.all([
      apiFetch(`${BASE}/weather?lat=${lat}&lon=${lon}&units=${UNITS}&appid=${API_KEY}`),
      apiFetch(`${BASE}/forecast?lat=${lat}&lon=${lon}&units=${UNITS}&appid=${API_KEY}`),
      apiFetch(`${BASE}/air_pollution?lat=${lat}&lon=${lon}&appid=${API_KEY}`),
    ]);
    renderAll(curr, forecast, aqi);
  } catch (err) {
    showError(err.message);
  } finally {
    hideLoading();
  }
}

/** Fetch by city name string */
async function fetchWeatherByCity(city) {
  showLoading();
  try {
    // First geocode city name → lat/lon for better accuracy
    const geo = await apiFetch(`${GEO}/direct?q=${encodeURIComponent(city)}&limit=1&appid=${API_KEY}`);
    if (!geo.length) throw new Error(`No results found for "${city}". Please check the spelling.`);
    const { lat, lon } = geo[0];
    await fetchWeatherByCoords(lat, lon);
    localStorage.setItem('atmos_last_city', city);
    searchInput.value = '';
  } catch (err) {
    hideLoading();
    showError(err.message);
  }
}

/** Low-level fetch wrapper with error handling */
async function apiFetch(url) {
  const res = await fetch(url);
  if (!res.ok) {
    if (res.status === 401) throw new Error('Invalid API key. Please update it in script.js.');
    if (res.status === 404) throw new Error('City not found. Please try a different search.');
    if (res.status === 429) throw new Error('Too many requests. Please wait a moment and try again.');
    throw new Error(`Weather service error (${res.status}). Please try again.`);
  }
  return res.json();
}

/* ═══════════════════════════════════════
   AUTOCOMPLETE
   ═══════════════════════════════════════ */
async function handleAutocomplete() {
  const q = searchInput.value.trim();
  if (q.length < 2) { closeAutocomplete(); return; }

  try {
    const results = await apiFetch(`${GEO}/direct?q=${encodeURIComponent(q)}&limit=5&appid=${API_KEY}`);
    if (!results.length) { closeAutocomplete(); return; }

    autocompleteList.innerHTML = '';
    results.forEach(place => {
      const li = document.createElement('li');
      li.textContent = [place.name, place.state, place.country].filter(Boolean).join(', ');
      li.setAttribute('role', 'option');
      li.addEventListener('click', () => {
        searchInput.value = place.name;
        closeAutocomplete();
        fetchWeatherByCoords(place.lat, place.lon);
        localStorage.setItem('atmos_last_city', place.name);
      });
      autocompleteList.appendChild(li);
    });
    autocompleteList.classList.add('open');
  } catch {
    closeAutocomplete();
  }
}

function closeAutocomplete() {
  autocompleteList.classList.remove('open');
  autocompleteList.innerHTML = '';
}

/* ═══════════════════════════════════════
   RENDER
   ═══════════════════════════════════════ */
function renderAll(curr, forecast, aqi) {
  renderCurrent(curr);
  renderHourly(forecast);
  renderDaily(forecast);
  if (aqi) renderAQI(aqi);

  // Reveal sections
  currentWeather.classList.remove('hidden');
  hourlySection.classList.remove('hidden');
  dailySection.classList.remove('hidden');

  // Update background based on condition
  setWeatherBackground(curr.weather[0].main);
}

/** ─── Current weather panel ─── */
function renderCurrent(data) {
  const { name, sys, main, weather, wind, visibility: vis, timezone } = data;
  currentTZ = timezone;

  cityName.textContent    = name;
  countryName.textContent = sys.country;
  temperature.textContent = `${Math.round(main.temp)}°C`;
  weatherDesc.textContent = weather[0].description;
  feelsLike.innerHTML     = `Feels like <strong>${Math.round(main.feels_like)}°C</strong>`;
  humidity.textContent    = `${main.humidity}%`;
  windSpeed.textContent   = `${(wind.speed * 3.6).toFixed(1)} km/h`;
  pressure.textContent    = `${main.pressure} hPa`;
  visibility.textContent  = vis ? `${(vis / 1000).toFixed(1)} km` : '—';
  sunrise.textContent     = formatUnixTime(sys.sunrise, timezone);
  sunset.textContent      = formatUnixTime(sys.sunset, timezone);

  // Icon
  weatherIcon.src = `https://openweathermap.org/img/wn/${weather[0].icon}@2x.png`;
  weatherIcon.alt = weather[0].description;

  // Start live clock
  clearInterval(clockInterval);
  updateClock();
  clockInterval = setInterval(updateClock, 1000);
}

function updateClock() {
  currentDateTime.textContent = formatLocalDateTime(currentTZ);
}

/** ─── Hourly forecast (next 24 h) ─── */
function renderHourly(forecast) {
  hourlyList.innerHTML = '';
  const next24 = forecast.list.slice(0, 8); // 8 × 3 h = 24 h

  next24.forEach((slot, i) => {
    const card    = document.createElement('div');
    card.className = 'hourly-card' + (i === 0 ? ' current-hour' : '');

    const time    = i === 0 ? 'Now' : formatHour(slot.dt, currentTZ);
    const icon    = slot.weather[0].icon;
    const temp    = Math.round(slot.main.temp);
    const rain    = slot.pop ? `${Math.round(slot.pop * 100)}%` : '';

    card.innerHTML = `
      <span class="hourly-time">${time}</span>
      <img class="hourly-icon" src="https://openweathermap.org/img/wn/${icon}.png" alt="${slot.weather[0].description}" />
      <span class="hourly-temp">${temp}°</span>
      ${rain ? `<span class="hourly-rain">💧${rain}</span>` : '<span></span>'}
    `;
    hourlyList.appendChild(card);
  });
}

/** ─── 5-day forecast (one card per day, midday slot) ─── */
function renderDaily(forecast) {
  dailyList.innerHTML = '';

  // Group slots by day (local date)
  const days = {};
  forecast.list.forEach(slot => {
    const d = localDate(slot.dt, currentTZ);
    if (!days[d]) days[d] = [];
    days[d].push(slot);
  });

  // Take up to 5 days
  Object.entries(days).slice(0, 5).forEach(([dateStr, slots]) => {
    // Pick the slot nearest midday
    const midday = slots.reduce((best, s) => {
      const h = new Date((s.dt + currentTZ) * 1000).getUTCHours();
      return Math.abs(h - 12) < Math.abs(new Date((best.dt + currentTZ) * 1000).getUTCHours() - 12) ? s : best;
    });

    const high = Math.round(Math.max(...slots.map(s => s.main.temp_max)));
    const low  = Math.round(Math.min(...slots.map(s => s.main.temp_min)));
    const pop  = Math.round(Math.max(...slots.map(s => s.pop || 0)) * 100);
    const icon = midday.weather[0].icon;
    const desc = midday.weather[0].description;
    const day  = new Date((midday.dt + currentTZ) * 1000).toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' });

    const card = document.createElement('div');
    card.className = 'daily-card';
    card.innerHTML = `
      <span class="daily-day">${day}</span>
      <img class="daily-icon" src="https://openweathermap.org/img/wn/${icon}.png" alt="${desc}" />
      <span class="daily-desc">${desc}</span>
      <span class="daily-rain-chance">${pop ? '💧' + pop + '%' : ''}</span>
      <div class="daily-temps">
        <span class="daily-high">${high}°</span>
        <span class="daily-low">${low}°</span>
      </div>
    `;
    dailyList.appendChild(card);
  });
}

/** ─── Air Quality Index ─── */
function renderAQI(data) {
  const index = data.list?.[0]?.main?.aqi;
  if (!index) return;

  const labels = { 1: 'Good', 2: 'Fair', 3: 'Moderate', 4: 'Poor', 5: 'Very Poor' };
  aqiValue.textContent = index;
  aqiValue.className   = `aqi-badge aqi-${index}`;
  aqiLabel.textContent = labels[index] || '—';
  aqiCard.classList.remove('hidden');
}

/* ═══════════════════════════════════════
   BACKGROUND THEMING
   ═══════════════════════════════════════ */
const CONDITION_MAP = {
  Clear:        'weather-clear',
  Clouds:       'weather-clouds',
  Rain:         'weather-rain',
  Drizzle:      'weather-rain',
  Thunderstorm: 'weather-storm',
  Snow:         'weather-snow',
  Mist:         'weather-clouds',
  Fog:          'weather-clouds',
  Haze:         'weather-clouds',
};

function setWeatherBackground(condition) {
  // Remove all weather classes first
  document.body.classList.remove(...Object.values(CONDITION_MAP));
  const cls = CONDITION_MAP[condition];
  if (cls) document.body.classList.add(cls);
}

/* ═══════════════════════════════════════
   THEME
   ═══════════════════════════════════════ */
function toggleTheme() {
  const isDark = document.body.classList.contains('dark');
  document.body.classList.replace(isDark ? 'dark' : 'light', isDark ? 'light' : 'dark');
  localStorage.setItem('atmos_theme', isDark ? 'light' : 'dark');
}

/* ═══════════════════════════════════════
   UI HELPERS
   ═══════════════════════════════════════ */
function showLoading() { loadingOverlay.classList.remove('hidden'); }
function hideLoading() { loadingOverlay.classList.add('hidden'); }

function showError(msg) {
  errorText.textContent = msg;
  errorBanner.classList.remove('hidden');
  // Auto-dismiss after 6 s
  setTimeout(() => errorBanner.classList.add('hidden'), 6000);
}

/* ═══════════════════════════════════════
   DATE / TIME UTILITIES
   ═══════════════════════════════════════ */

/** Format unix timestamp → local time string using timezone offset (seconds) */
function formatUnixTime(unix, tzOffset) {
  const d = new Date((unix + tzOffset) * 1000);
  const h = d.getUTCHours().toString().padStart(2, '0');
  const m = d.getUTCMinutes().toString().padStart(2, '0');
  return `${h}:${m}`;
}

/** Format unix timestamp → "HH:MM" label for hourly card */
function formatHour(unix, tzOffset) {
  const d = new Date((unix + tzOffset) * 1000);
  const h = d.getUTCHours();
  return h < 12 ? `${h || 12} AM` : `${h === 12 ? 12 : h - 12} PM`;
}

/** Get local date string (YYYY-MM-DD) for grouping forecast days */
function localDate(unix, tzOffset) {
  const d = new Date((unix + tzOffset) * 1000);
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
}

/** Format current local date + time for the live clock */
function formatLocalDateTime(tzOffset) {
  const now   = Math.floor(Date.now() / 1000) + tzOffset;
  const d     = new Date(now * 1000);
  const days  = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const months= ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  const day   = days[d.getUTCDay()];
  const month = months[d.getUTCMonth()];
  const date  = d.getUTCDate();
  const year  = d.getUTCFullYear();
  const hh    = d.getUTCHours().toString().padStart(2,'0');
  const mm    = d.getUTCMinutes().toString().padStart(2,'0');
  const ss    = d.getUTCSeconds().toString().padStart(2,'0');

  return `${day}, ${date} ${month} ${year}  ·  ${hh}:${mm}:${ss}`;
}

/* ═══════════════════════════════════════
   UTILITIES
   ═══════════════════════════════════════ */

/** Generic debounce */
function debounce(fn, delay) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), delay); };
}

/* ═══════════════════════════════════════
   PWA SERVICE WORKER REGISTRATION
   ═══════════════════════════════════════ */
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // SW optional — fail silently
    });
  }
}