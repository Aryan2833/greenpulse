{
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => n.toLocaleString('en-IN');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = matchMedia('(max-width: 820px)');

/* ---------- what counts as need */
let lang = 'en'; // 'gu' shows the pollution pages and complaints in Gujarati, from data/gu.js
const T = (text, ...a) => ((lang === 'gu' && GU[text]) || text).replace(/\{(\d)\}/g, (_, i) => a[i]);
const KEYS = ['people', 'heat', 'shade']; // what the tree score uses
const LAYERS = [...KEYS, 'air'];
const FACTORS = {
  people: { label: 'People nearby', ramp: ['#f4efe6', '#d9c2d6', '#b088bd', '#7d4a9e', '#46176b'], ends: ['Fewer', 'More'], title: 'People living within 500 m (estimate)' },
  heat: { label: 'Heat', ramp: ['#2b5c8a', '#8fb8c9', '#f3e3b3', '#ee8a3c', '#b3201f'], ends: ['Cooler', 'Hotter'], title: 'Ground heat on May mornings' },
  shade: { label: 'Missing shade', ramp: ['#0f5a34', '#5fa35a', '#d9d9a3', '#c98f4e', '#7a4321'], ends: ['Leafy', 'Bare'], title: 'Tree cover within 300 m' },
  air: { label: 'Dirty air', ramp: ['#eef0e4', '#d8cda2', '#b89c5e', '#86663a', '#4b3423'], ends: ['Cleaner', 'Dirtier'], title: 'Traffic and industry gas (NO₂), winter' },
};
const PRESETS = { Balanced: [6, 6, 5], 'Most people': [10, 3, 3], 'Hottest ground': [3, 10, 4], 'Least shade': [3, 4, 10] };
const KIND = {
  open: 'Open plot', farm: 'Likely farmland', park: 'Mapped as a park or playground', campus: 'Mapped as a school or hospital campus',
  industry: 'In an industrial area', business: 'In a business area', greenfield: 'Mapped as vacant land',
};
const PLANTING = {
  mixed: { label: 'Mixed trees, 5 m apart', perHa: 400 },
  shade: { label: 'Big shade trees, 10 m apart', perHa: 100 },
  dense: { label: 'Dense mini forest (Miyawaki)', perHa: 30000 },
};
const USABLE = 0.7; // paths, edges and gaps take the rest
const STATUS = { tree: ['To visit', 'Good to plant', 'Not suitable'], air: ['To check', 'Reported', 'Check the fix', 'Fixed', 'Not a problem'] };
const FOLLOW_UP_DAYS = 7, RECORDS_DAYS = 30;

/* ---------- pollution sources: what to look for, and who handles it */
const LINE = '155303', CITY = 'ccrs@ahmedabadcity.gov.in', CHAT = '917567855303';
const call = (n, tel) => `<a href="tel:${tel}"><b>${n}</b></a>`;
const AMC = { name: 'Amdavad Municipal Corporation', mail: CITY, ways: (s) => [
  T('Call {0} at any hour. Say it is in {1}.', call(LINE, LINE), `<b>${esc(wardText(s))}</b>`),
  T('WhatsApp {0}. Send "Hi" first and answer its questions, then paste the short version.', `<a href="https://wa.me/${CHAT}?text=Hi" target="_blank" rel="noopener"><b>75678 55303</b></a>`),
  T('Use {0} to add photos and track it.', `<a href="https://www.amccrs.com" target="_blank" rel="noopener">${T('the city\'s complaint site')}</a>`)] };
const GPCB = { name: 'Gujarat Pollution Control Board', mail: 'chairman-gpcb@gujarat.gov.in', ways: () => [
  T('Call the head office on {0}, or the Ahmedabad East office in Vatva on {1}.', call('079 2323 2152', '07923232152'), call('079 2929 5880', '07929295880')),
  T('File it with a photo in the government\'s Sameer app.')] };
const SOURCE = {
  dust: { label: 'Newly cleared ground', one: 'Cleared in the past year', to: AMC, subject: 'Dust from a construction or cleared site',
    signs: ['No net or barrier around the site', 'Sand, soil or rubble left uncovered', 'No water being sprinkled', 'Trucks leaving mud on the road', 'Waste being burned on site'],
    rule: 'The Environment (Protection) Amendment Rules, 2018 require dust control at construction and demolition sites in cities over the national limit, including covered materials and vehicles.',
    ask: 'Please inspect the site and make sure dust controls are in place.' },
  industry: { label: 'Industrial areas', one: 'Industrial area', to: GPCB, subject: 'Smoke or dust from an industrial area',
    signs: ['Dark smoke from a chimney', 'Strong chemical smell', 'Dust or ash settling on homes', 'More smoke at night than in the day', 'Waste being burned in the open'],
    rule: 'Under the Air (Prevention and Control of Pollution) Act, 1981, units must keep emissions within the limits set by the board.',
    ask: 'Please inspect the units here and share the result.' },
  dump: { label: 'Dump site', one: 'Waste dump', to: AMC, subject: 'Smoke or dust from the waste dump',
    signs: ['Smoke or open fire', 'Burning smell at homes nearby', 'Dust blowing off the heap'],
    rule: 'The Solid Waste Management Rules, 2026 set fire prevention duties for old dump sites.',
    ask: 'Please put out any fire and tell us what is being done to prevent the next one.' },
  burning: { label: 'Waste burning', one: 'Waste burning', to: AMC, subject: 'Open burning of waste',
    signs: ['Plastic or mixed garbage being burned', 'Leaves being burned', 'It happens here often', 'Garbage has not been collected here'],
    rule: 'The Solid Waste Management Rules, 2026 bar people from burning waste on streets and open ground.',
    ask: 'Please stop the burning, clear the waste and check that collection is regular here.' },
  smoke: { label: 'Factory smoke', one: 'Factory smoke', to: GPCB, subject: 'Smoke from a factory' },
  site: { label: 'Building dust', one: 'Building dust', to: AMC, subject: 'Dust from a building site' },
};
SOURCE.smoke = { ...SOURCE.industry, ...SOURCE.smoke };
SOURCE.site = { ...SOURCE.dust, ...SOURCE.site };
const OWN = ['burning', 'smoke', 'site'];

/* ---------- state, remembered in this browser only */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
};
const S = Object.assign({ w: [...PRESETS.Balanced], ward: 0, min: 0.25, farm: false, sort: 'need', plant: 'mixed', kind: 'all', near: 0 }, store.get('greenpulse.prefs', {}));
if (!Array.isArray(S.w) || S.w.length !== 3 || !S.w.some((x) => x > 0)) S.w = [...PRESETS.Balanced];
if (!PLANTING[S.plant]) S.plant = 'mixed';
const ward = new Map(GP.wards.map((w) => [w.n, w]));
if (!ward.has(S.ward)) S.ward = 0;
const site = new Map(GP.sites.map((s) => [s.id, s]));
const source = new Map(SRC.sources.map((s) => [s.id, s]));
if (!ward.has(S.near)) S.near = 0;
if (S.kind !== 'all' && !SOURCE[S.kind]) S.kind = 'all';
/* A case is anything being followed: {type: 'plot' | 'source' | 'own', id, status, note, lat, lon, title, ...} */
let cases = store.get('greenpulse.cases', {});
const sender = Object.assign({ name: '', group: '', mobile: '' }, store.get('greenpulse.sender', {}));
lang = store.get('greenpulse.lang', 'en') === 'gu' ? 'gu' : 'en';
let me = null; // where the visitor is, once they ask; never stored
let tab = 'sources', open = null, src = null, openWard = null, shown = 30, layer = 'photo', ranked = [], picking = null;

/** The key to keep a case under. A data refresh can nudge an id, so match a followed place to the nearest one within 60 m. */
function settle(c, key) {
  const pool = c.type === 'plot' ? site : c.type === 'source' ? source : null;
  if (!pool || pool.has(c.id)) return key;
  let best = null, far = 60;
  for (const s of pool.values()) {
    const d = metres(s, c);
    if (d < far && (c.type === 'plot' || s.kind === c.kind)) { far = d; best = s; }
  }
  if (!best || cases[`${c.type}-${best.id}`]) return key;
  c.id = best.id;
  return `${c.type}-${best.id}`;
}
const rekeyed = []; // places whose photos have to move with them
cases = Object.fromEntries(Object.entries(cases).map(([key, c]) => { const k = settle(c, key); if (k !== key) rekeyed.push([key, k]); return [k, c]; }));

/* ---------- who is close to a source */
function metres(a, b) { return Math.hypot((a.lat - b.lat) * 110750, (a.lon - b.lon) * 102450); }
function inside(lat, lon, rings) {
  return rings.some((r) => r.reduce((hit, p, i) => { const q = r[(i || r.length) - 1]; return (p[0] > lat) !== (q[0] > lat) && lon < ((q[1] - p[1]) * (lat - p[0])) / (q[0] - p[0]) + p[1] ? !hit : hit; }, false));
}
function away(lat, lon, rings) { // metres from a point to the nearest edge
  if (inside(lat, lon, rings)) return 0;
  let best = Infinity;
  for (const r of rings) for (let i = 1; i < r.length; i++) {
    const ax = (r[i - 1][1] - lon) * 102450, ay = (r[i - 1][0] - lat) * 110750, bx = (r[i][1] - lon) * 102450 - ax, by = (r[i][0] - lat) * 110750 - ay;
    const t = Math.max(0, Math.min(1, -(ax * bx + ay * by) / (bx * bx + by * by || 1)));
    best = Math.min(best, Math.hypot(ax + t * bx, ay + t * by));
  }
  return best;
}
const NEAR = 500;
function close(s) {
  if (s.close) return s.close;
  const list = [];
  for (const [lat, lon, k, n] of SRC.care) {
    if (Math.abs(lat - s.lat) > 0.06 || Math.abs(lon - s.lon) > 0.06) continue;
    const d = s.g ? away(lat, lon, s.g) : metres(s, { lat, lon });
    if (d <= NEAR) list.push({ k, n, d });
  }
  list.sort((a, b) => a.d - b.d);
  return (s.close = { list, schools: list.filter((x) => x.k === 1), hospitals: list.filter((x) => x.k === 2) });
}
{ // rank each source against others of its kind: half on people within 500 m, half on schools and hospitals
  for (const kinds of [['dust'], ['industry', 'dump']]) {
    const all = SRC.sources.filter((s) => kinds.includes(s.kind));
    const place = (f) => { const v = all.map(f).sort((a, b) => a - b); return (s) => (v.length < 2 ? 1 : (v.filter((x) => x < f(s)).length + (v.filter((x) => x === f(s)).length - 1) / 2) / (v.length - 1)); };
    const p = place((s) => s.ppl), c = place((s) => close(s).list.length);
    for (const s of all) s.v = 100 * (0.5 * p(s) + 0.5 * c(s));
  }
}

const score = (f) => { const t = S.w.reduce((a, b) => a + b, 0); return t ? f.reduce((a, v, i) => a + v * S.w[i], 0) / t : 0; };
const trees = (s) => { const n = s.ha * USABLE * PLANTING[S.plant].perHa; return n >= 1000 ? Math.round(n / 100) * 100 : Math.round(n / 10) * 10; };
const title = (s) => s.name || `Near ${s.near}`;
const srcTitle = (s) => (s.kind === 'dust' ? T('Near {0}', s.near) : s.kind === 'dump' ? T('Pirana dump') : T('Industry in {0}', ward.get(s.ward).name));
const caseTitle = (c) => (c.type === 'source' && source.has(c.id) ? srcTitle(source.get(c.id)) : c.type === 'own' ? T(SOURCE[c.kind].one) + (c.ward ? `, ${c.ward}` : '') : c.title);
/** The city asks callers for the ward number, so it goes everywhere the ward does. */
const wardText = (s) => { const w = s.g ? ward.get(s.ward) : GP.wards.find((x) => x.name === s.ward); return w ? T('ward {0}, {1}', w.no, w.name) : T('Ahmedabad'); };
const day = (iso) => new Date(iso).toLocaleDateString(lang === 'gu' ? 'gu-IN' : 'en-IN', { day: 'numeric', month: lang === 'gu' ? 'long' : 'short', year: 'numeric' });
const lastTouch = (c) => c.chased || c.reported;
const overdue = (c) => c.status === 'Reported' && c.reported && (Date.now() - Date.parse(lastTouch(c)) > FOLLOW_UP_DAYS * 864e5 || (c.refused && !(Date.parse(c.chased) > Date.parse(c.closed))));
const daysSince = (iso) => Math.floor((Date.now() - Date.parse(iso)) / 864e5);
const toCheck = (c) => c.status === 'Check the fix';
const many = (n, w, more = '') => T(`{0} ${w}${n === 1 ? '' : 's'}${more}`, num(n));
const shadeOf = (v) => { // pale pink to magenta
  const t = Math.max(0, Math.min(1, (v - 35) / 50)), a = [255, 226, 240], b = [214, 18, 126];
  return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join()})`;
};
const badge = (v) => `<span class="score" style="background:${shadeOf(v)};color:${v > 63 ? '#fff' : '#13241c'}">${Math.round(v)}</span>`;

/* ---------- map */
const map = L.map('map', { zoomControl: false, minZoom: 10, maxZoom: 18, zoomSnap: 0.25, preferCanvas: true, zoomAnimation: !calm, fadeAnimation: !calm, maxBounds: L.latLngBounds(GP.bounds).pad(0.3) });
L.control.zoom({ position: 'topleft' }).addTo(map);
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>').addAttribution('Copernicus Sentinel data 2026 | © OpenStreetMap contributors, Overture Maps | Wards: DataMeet');
const cityBox = L.latLngBounds(GP.wards.flatMap((w) => w.g.flat()));
map.fitBounds(cityBox, { padding: [6, 6] });
// Leaflet drops a move asked for while a zoom is still running, so hold the newest one until it ends.
let zooming = false, waiting = null;
map.on('zoomanim', () => { zooming = true; });
map.on('zoomend', () => { zooming = false; if (waiting) { const f = waiting; waiting = null; setTimeout(f); } });
const move = (f) => { if (zooming) waiting = f; else f(); };
map.createPane('photo').style.zIndex = 200;
map.createPane('need').style.zIndex = 250;
L.imageOverlay('data/satellite.webp', GP.bounds, { pane: 'photo', alt: 'Satellite photo of Ahmedabad' }).addTo(map);
const overlays = Object.fromEntries(LAYERS.map((k) => [k, L.imageOverlay(`data/${k}.webp`, GP.bounds, { pane: 'need', opacity: 0.8, alt: FACTORS[k].title })]));
const here = L.layerGroup().addTo(map);
const roads = L.polyline(GP.roads, { color: '#fff', weight: 1.2, opacity: 0.45, interactive: false }).addTo(map);
const wardLines = L.layerGroup(GP.wards.map((w) => L.polygon(w.g, { color: '#fff', weight: 1, opacity: 0.55, fill: false, interactive: false }))).addTo(map);
const plots = L.layerGroup().addTo(map);
const wardFill = L.layerGroup();
const focus = L.layerGroup().addTo(map);
const names = L.layerGroup().addTo(map);
const CLOSE = 14.5;

const pin = (c) => L.circleMarker([c.lat, c.lon], { radius: 8, color: '#fff', weight: 2.5, fillColor: c.type === 'plot' ? '#1f8a55' : '#d6127e', fillOpacity: 1 });
function drawPlots() {
  plots.clearLayers();
  const near = map.getZoom() >= CLOSE;
  const add = (s, v, hash, text) => {
    const style = { color: near ? shadeOf(v) : '#13241c', weight: near ? 2.5 : 0.8, fillColor: shadeOf(v), fillOpacity: near ? 0.3 : 0.95 };
    const m = near ? L.polygon(s.g, style) : L.circleMarker([s.lat, s.lon], { ...style, radius: 3.5 + Math.min(6, Math.sqrt(s.ha) * 2.4) });
    m.on('click', () => { if (!picking) go(hash); }).bindTooltip(text, { className: 'tip', sticky: true }).addTo(plots);
  };
  if (tab === 'sources') {
    const list = pollution();
    for (const { s } of list.filter((x) => x.s.kind !== 'dust')) L.polygon(s.g, { color: '#ffb02e', weight: 2, fillColor: '#ffb02e', fillOpacity: 0.22 })
      .on('click', () => { if (!picking) go(`source-${s.id}`); }).bindTooltip(esc(srcTitle(s)), { className: 'tip', sticky: true }).addTo(plots);
    if (near) for (const [lat, lon, k, n] of SRC.care) if (map.getBounds().pad(0.2).contains([lat, lon])) L.circleMarker([lat, lon], { radius: 4, color: '#13241c', weight: 1, fillColor: k === 1 ? '#fff' : '#7fd3ff', fillOpacity: 1 }).bindTooltip(esc(n), { className: 'tip' }).addTo(plots);
    for (const { s, v } of [...list].reverse()) if (s.kind === 'dust') add(s, v, `source-${s.id}`, `${esc(srcTitle(s))}, ${T('{0} ha', s.ha)}`);
  } else if (tab === 'trees') {
    for (const { s, v } of [...ranked].sort((a, b) => a.v - b.v)) add(s, v, `plot-${s.id}`, `${esc(title(s))}: need ${Math.round(v)}, ${s.ha} ha`);
  }
  if (tab === 'gift' && gift) pin(gift[1]).addTo(plots);
  if (tab !== 'wards') for (const [key, c] of Object.entries(cases)) if (tab === 'cases' || c.type === 'own') pin(c).on('click', () => { if (!picking) go(key); }).bindTooltip(`${esc(caseTitle(c))}: ${T(c.status).toLowerCase()}`, { className: 'tip' }).addTo(plots);
}
function drawWards() {
  wardFill.clearLayers();
  if (tab !== 'wards') { wardFill.remove(); return; }
  wardFill.addTo(map);
  for (const w of GP.wards) {
    const v = score(w.f);
    L.polygon(w.g, { color: '#fff', weight: w.n === openWard ? 4 : 1, fillColor: shadeOf(v), fillOpacity: 0.72 })
      .on('click', () => go(`ward-${w.n}`)).bindTooltip(`${esc(w.name)}: need ${Math.round(v)}`, { className: 'tip', sticky: true }).addTo(wardFill);
  }
}
function drawNames() {
  names.clearLayers();
  const taken = [], size = map.getSize();
  for (const p of GP.places) { // skip any name that would sit on another
    const q = map.latLngToContainerPoint([p.lat, p.lon]), wide = p.n.length * 7.5 + 14;
    if (q.x < 0 || q.y < 0 || q.x > size.x || q.y > size.y) continue;
    if (taken.some((t) => Math.abs(t.x - q.x) < (t.wide + wide) / 2 && Math.abs(t.y - q.y) < 24)) continue;
    taken.push({ x: q.x, y: q.y, wide });
    L.tooltip({ permanent: true, direction: 'center', className: 'place', interactive: false }).setLatLng([p.lat, p.lon]).setContent(esc(p.n)).addTo(names);
  }
}
function drawFocus() {
  focus.clearLayers();
  const at = open || (src && src.g ? src : null);
  if (at) L.polygon(at.g, { color: '#fff', weight: 5, fill: false, interactive: false }).addTo(focus), L.polygon(at.g, { color: '#d6127e', weight: 2.5, fillOpacity: 0.12, interactive: false }).addTo(focus);
  else if (src) L.circleMarker([src.lat, src.lon], { radius: 15, color: '#fff', weight: 3, fill: false, interactive: false }).addTo(focus);
  if (src) L.circle([src.lat, src.lon], { radius: NEAR, color: '#fff', weight: 1.5, dashArray: '5 6', fill: false, interactive: false }).addTo(focus);
}
let wasClose = null;
map.on('zoomend', () => { const c = map.getZoom() >= CLOSE; if (c !== wasClose) { wasClose = c; drawPlots(); } roads.setStyle({ weight: c ? 2.5 : 1.2 }); });
map.on('moveend resize', drawNames);
map.on('moveend', () => { if (tab === 'sources' && map.getZoom() >= CLOSE) drawPlots(); });
map.on('click', (e) => { if (picking) placePin(e.latlng.lat, e.latlng.lng); });
function placePin(at, on) {
  const lat = +at.toFixed(5), lon = +on.toFixed(5), id = String(Date.now()), key = `own-${id}`;
  const w = GP.wards.find((x) => inside(lat, lon, x.g));
  const place = { lat, lon, ward: w ? w.name : '', title: `${SOURCE[picking].one}${w ? `, ${w.name}` : ''}` };
  if (moving) { const c = cases[moving], k = moving; Object.assign(c, place); delete c.close; persist(); pick(null); return go(k); }
  cases[key] = { type: 'own', id, kind: picking, status: STATUS.air[0], note: '', seen: [], ...place, added: new Date().toISOString() };
  persist(); pick(null); go(key);
}
/** Ask the phone where it is. Gives null, and says why in `box`, when it can't. */
async function locate(box) {
  const say = (text) => { if (box) box.textContent = text; };
  say(T('Finding you…'));
  try {
    const { coords } = await new Promise((ok, no) => (navigator.geolocation ? navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }) : no({ code: 1 })));
    const at = { lat: coords.latitude, lon: coords.longitude };
    if (!L.latLngBounds(GP.bounds).contains([at.lat, at.lon])) { say(T('You are outside the area this map covers.')); return null; }
    say('');
    me = at;
    here.clearLayers();
    if (coords.accuracy < 2000) L.circle([at.lat, at.lon], { radius: coords.accuracy, color: '#1a73e8', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(here);
    L.circleMarker([at.lat, at.lon], { radius: 7, color: '#fff', weight: 2.5, fillColor: '#1a73e8', fillOpacity: 1, interactive: false }).addTo(here);
    return at;
  } catch (e) {
    say(T(e.code === 1 ? 'Location is off. Allow it for this site in your browser, or pick a ward.' : 'Could not find your location. Try again outdoors, or pick a ward.'));
    return null;
  }
}
const metresTo = (s) => (s.g ? away(me.lat, me.lon, s.g) : metres(s, me));
const farText = (d) => (d < 25 ? T('You are here') : d < 950 ? T('{0} m away', Math.round(d / 50) * 50) : T('{0} km away', (d / 1000).toFixed(1)));
let moving = null; // the case whose pin is being moved, if any
function pick(kind, key = null) {
  picking = kind;
  moving = key;
  $('#map').classList.toggle('pick', !!kind);
  $('#hint').hidden = !kind;
  $('#mapwrap').classList.toggle('picking', !!kind);
  if (kind) { $('#hint span').textContent = T(key ? 'Zoom in, then tap the right spot.' : 'Stand near the spot and use your location, or tap the map.'); $('#herenow').textContent = T('Use my location'); $('#cancel').textContent = T('Cancel'); if (narrow.matches) scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' }); }
}
new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('#map'));

function setLayer(k) {
  layer = k;
  for (const n of LAYERS) k === n ? overlays[n].addTo(map) : overlays[n].remove();
  $('#layers').innerHTML = [['photo', 'Photo'], ['heat', 'Heat'], ['shade', 'Shade'], ['people', 'People'], ['air', 'Air']]
    .map(([id, t]) => `<button id="layer-${id}" data-layer="${id}" aria-pressed="${id === k}">${T(t)}</button>`).join('');
  drawLegend();
}
function drawLegend() {
  const f = FACTORS[layer];
  const bar = (stops, ends) => `<i style="background:linear-gradient(90deg,${stops.join()})"></i><div><span>${T(ends[0])}</span><span>${T(ends[1])}</span></div>`;
  $('#legend').innerHTML = f ? T(f.title) + bar(f.ramp, f.ends)
    : tab === 'sources' ? T('Newly cleared ground') + bar([shadeOf(35), shadeOf(85)], ['Few people close', 'Many']) + '<span class="key"></span> ' + T('Industrial area or dump')
    : tab === 'wards' || tab === 'trees' ? (tab === 'wards' ? 'Need for shade, by ward' : 'Open plots, by need for shade') + bar([shadeOf(35), shadeOf(85)], ['Lower', 'Higher']) : '';
  $('#legend').hidden = !$('#legend').innerHTML;
}

/* ---------- lists */
function rank() {
  ranked = GP.sites.filter((s) => (S.farm || s.kind !== 'farm') && s.ha >= S.min && (!S.ward || s.ward === S.ward))
    .map((s) => ({ s, v: score(s.f) }))
    .sort((a, b) => (S.sort === 'size' ? b.s.ha - a.s.ha || b.v - a.v : b.v - a.v || b.s.ha - a.s.ha));
}
const item = ({ s, v }, extra) => `<li><button class="item" data-go="plot-${s.id}">${badge(v)}<span><b>${esc(title(s))}</b><small>${esc(ward.get(s.ward).name)} ward${extra ? `, ${esc(extra)}` : s.kind === 'open' ? '' : `, ${KIND[s.kind].toLowerCase()}`}</small></span><span class="ha">${s.ha} ha</span></button></li>`;
function pollution() {
  return SRC.sources.filter((s) => (S.kind === 'all' || s.kind === S.kind) && (!S.near || s.ward === S.near)).map((s) => ({ s, v: s.v, d: me && metresTo(s) })).sort((a, b) => (me ? a.d - b.d : 0) || b.v - a.v || b.s.ha - a.s.ha);
}
const closeText = (s) => { const c = close(s); return [c.schools.length && many(c.schools.length, 'school'), c.hospitals.length && many(c.hospitals.length, 'hospital')].filter(Boolean).join(', ') || T('No mapped school or hospital'); };
const srcItem = ({ s, v, d }) => `<li><button class="item" data-go="source-${s.id}">${badge(v)}<span><b>${esc(srcTitle(s))}</b><small>${T(SOURCE[s.kind].one)}. ${T('{0} within {1} m', closeText(s), NEAR)}</small></span><span class="ha">${me ? farText(d) : T('{0} ha', num(s.ha))}</span></button></li>`;
const wardPick = (id, on) => `<label class="f">${T('Ward')}<select id="${id}"><option value="0">${T('All wards')}</option>${[...GP.wards].sort((a, b) => a.name.localeCompare(b.name)).map((w) => `<option value="${w.n}"${w.n === on ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>`;

/** The complaint, written from what the visitor ticked. */
const mapLink = (s) => `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lon}`;
const placeText = (s) => (s.g ? `${srcTitle(s).replace(/^Near /, 'near ')}, ${wardText(s)}` : wardText(s));
const sawText = (s, c) => [...(c?.seen || []).map((i) => T(SOURCE[s.kind].signs[i])), ...(c?.note?.trim() ? [c.note.trim()] : [])];
const signed = () => [sender.name.trim(), sender.group.trim(), sender.mobile.trim() && T('Mobile: {0}', sender.mobile.trim())].filter(Boolean);
function letter(s, c) {
  const k = SOURCE[s.kind], n = close(s), schools = n.schools.slice(0, 2).map((x) => x.n).join(T(' and '));
  return [T('To: {0}', T(k.to.name)), T('Subject: {0}, {1}', T(k.subject), placeText(s)), '',
    T('I am writing about this location in {0}:', wardText(s)), mapLink(s), '',
    T('What we saw on {0}:', day(c?.visited || Date.now())), ...sawText(s, c).map((x) => `- ${x}`), ...(c?.again?.length ? [T('Seen again on {0}.', c.again.map(day).join('; '))] : []), '',
    ...(n.list.length ? [T('Within {0} metres: {1}.', NEAR, closeText(s) + (schools ? `, ${T('including {0}', schools)}` : '')), ''] : []),
    T(k.rule), '', `${T(k.ask)} ${T('Please send us the complaint number and the date of the inspection.')}`, ...(signed().length ? ['', ...signed()] : [])].join('\n');
}
/** For a chat or a phone form, where a long letter gets in the way. */
function brief(s, c) {
  const k = SOURCE[s.kind];
  return `${T(k.subject)}, ${placeText(s)}. ${T('Seen on {0}: {1}.', day(c?.visited || Date.now()), sawText(s, c).join('; ').replace(/\.$/, ''))} ${T(k.ask)} ${mapLink(s)}`;
}
function chaser(s, c) {
  const k = SOURCE[s.kind];
  return [T('To: {0}', T(k.to.name)), T('Subject: Still not fixed: {0}', `${T(k.subject)}, ${placeText(s)}`), '',
    [T('I reported this on {0}.', day(c.reported)), c.ref?.trim() && T('Complaint number: {0}.', c.ref.trim()), c.refused && T('It was closed on {0}, but nothing has been fixed.', day(c.closed)), T('The problem is still there.')].filter(Boolean).join(' '), mapLink(s), '',
    ...sawText(s, c).map((x) => `- ${x}`), ...(c.again?.length ? [T('Seen again on {0}.', c.again.map(day).join('; '))] : []), '',
    T('Please reopen it if it was closed, pass it to a senior officer, and tell us the date by which it will be fixed.'), ...(signed().length ? ['', ...signed()] : [])].join('\n');
}
/** A request for the records, for when a complaint has gone nowhere. */
function rti(s, c) {
  const k = SOURCE[s.kind];
  return [T('To: The Public Information Officer, {0}', T(k.to.name)), T('Subject: Request under section 6(1) of the Right to Information Act, 2005'), '',
    `${T('I reported this on {0}.', day(c.reported))} ${c.ref?.trim() ? T('Complaint number: {0}.', c.ref.trim()) : ''}`.trim(), `${T(k.subject)}, ${placeText(s)}`, mapLink(s), '', T('Please give me:'),
    `1. ${T('The date the complaint was received, and the name and post of the officer it was given to.')}`, `2. ${T('The date of each inspection, and a copy of the inspection report.')}`,
    `3. ${T('Copies of any notice, fine or other action taken.')}`, `4. ${T('If it was closed, the date, the reason, and the photos taken before and after the work.')}`, '',
    T('The application fee of Rs 20 is paid with this request.'), '', ...signed(), T('Postal address:')].join('\n');
}
/** What a group can show its ward office or the press. Counts only what was seen on site as fixed. */
function results() {
  const sent = Object.values(cases).filter((c) => c.type !== 'plot' && c.reported), open = sent.filter((c) => c.status === 'Reported' || toCheck(c));
  return { sent, open, fixed: sent.filter((c) => c.status === 'Fixed'), refused: sent.filter((c) => c.refused), longest: Math.max(0, ...open.map((c) => daysSince(c.reported))) };
}
const resultText = (x) => [many(x.sent.length, 'complaint', ' sent'), T('{0} fixed, checked on site', x.fixed.length), x.refused.length && T('{0} closed while the problem was still there', x.refused.length), x.open.length && T('{0} still open, the oldest for {1} days', x.open.length, x.longest)].filter(Boolean);
function summary() {
  const x = results();
  return [T('Air pollution complaints in Ahmedabad, {0}', day(Date.now())), ...resultText(x).map((t) => `- ${t}`), ...(x.open.length ? ['', T('Still open:'), ...x.open.sort((a, b) => Date.parse(a.reported) - Date.parse(b.reported)).map((c) => {
    const s = c.type === 'source' ? source.get(c.id) || c : c;
    return `- ${T(SOURCE[c.kind].subject)}, ${placeText(s)}. ${T('Reported {0}.', day(c.reported))} ${c.ref ? T('Complaint number: {0}.', c.ref) : ''} ${mapLink(c)}`.replace(/  +/g, ' ');
  })] : [])].join('\n');
}
/** The first two lines of a letter are its address and subject, which an email keeps apart. */
function mailto(to, text) {
  const [, subject, , ...body] = text.split('\n');
  return `mailto:${to}?subject=${encodeURIComponent(subject.replace(/^[^:]*: /, ''))}&body=${encodeURIComponent(body.join('\r\n'))}`;
}
const facts = (o, extra) => KEYS.map((k, i) => `<div class="fact"><p><b>${FACTORS[k].label}</b><span>${extra[k]}</span></p><div class="bar" role="img" aria-label="Higher than ${o.f[i]}% of the city"><i style="width:${o.f[i]}%"></i></div></div>`).join('');
const degrees = (d) => (Math.abs(d) < 0.25 ? 'About the city middle' : `${Math.abs(d).toFixed(1)}°C ${d > 0 ? 'hotter' : 'cooler'} ground than the city middle`);

const sliders = () => `<div class="box"><h3>What matters most?</h3>
  <div class="row" style="margin:10px 0 6px">${Object.keys(PRESETS).map((p) => `<button class="btn${PRESETS[p].join() === S.w.join() ? ' on' : ''}" data-preset="${p}">${p}</button>`).join('')}</div>
  ${KEYS.map((k, i) => `<div class="slide"><label for="w-${k}">${FACTORS[k].label}</label><input type="range" id="w-${k}" data-w="${i}" min="0" max="10" value="${S.w[i]}"><output id="o-${k}">${share(i)}</output></div>`).join('')}</div>`;
const share = (i) => { const t = S.w.reduce((a, b) => a + b, 0); return `${t ? Math.round((S.w[i] / t) * 100) : 0}%`; };

const englishOnly = () => (lang === 'gu' ? `<p class="sm soft">${T('This section is in English for now.')}</p>` : '');
const views = {
  sources() {
    const m = GP.stations.find((x) => x.name === 'Maninagar') || GP.stations[0];
    return `<h2>${T('Find it, visit it, get it fixed')}</h2>
      <ol class="steps"><li>${T('Pick one of {0} places found in satellite photos.', SRC.sources.length)}</li><li>${T('Visit it and tick what you see.')}</li><li>${T('Send the complaint it writes for you, then follow up here.')}</li></ol>
      <p class="sm soft">${T('New to this? Start with one dust site near you. The city says it inspected {0} building sites and sealed about {1} from April to November 2026.', '1,186', 30)}</p>
      <div class="box"><h3>${T('Saw burning, smoke or dust yourself?')}</h3><p class="sm soft">${T('Satellites miss small fires. Report it from where you are standing.')}</p>
      <div class="row" style="margin-top:10px">${OWN.map((k) => `<button class="btn" data-pick="${k}">${T(SOURCE[k].label)}</button>`).join('')}</div></div>
      <div class="two"><label class="f">${T('Show')}<select id="kind"><option value="all">${T('Everything')}</option>${['dust', 'industry', 'dump'].map((k) => `<option value="${k}"${S.kind === k ? ' selected' : ''}>${T(SOURCE[k].label)}</option>`).join('')}</select></label>${wardPick('near', S.near)}</div>
      <div class="row"><button class="btn${me ? '' : ' go'}" id="nearme">${T(me ? 'Show the most people first' : 'Closest to me')}</button><span class="sm" id="where" role="status">${me ? T('Sorted by distance from you') : ''}</span></div>
      <h3 id="count"></h3><p class="sm soft">${T('The number shows how many people, schools and hospitals are close, compared with the other places. 100 is the most.')}</p><div id="list"></div>
      <p class="sm soft">${T('Best time to look: after dark. On winter nights fine dust at {0} is around {1}, against {2} in the late afternoon.', esc(m.name), Math.round(Math.max(...m.hour)), Math.round(Math.min(...m.hour)))} <button class="link in" data-go="guide">${T('See the hours')}</button></p>`;
  },
  source() {
    const s = src, k = SOURCE[s.kind], c = cases[keyNow()], n = close(s), seen = c?.seen || [];
    return `<button class="link" data-go="${s.g ? 'sources' : 'cases'}">${T(s.g ? 'Back to all sources' : 'Back to my cases')}</button>
      <div class="row" style="flex-wrap:nowrap">${s.g ? badge(s.v) : ''}<div><h2>${esc(s.g ? srcTitle(s) : caseTitle(c))}</h2><p class="soft">${s.g ? `${T(k.one)}. ${T('{0} hectares', num(s.ha))}, ` : `${T('Added by you on {0}.', day(c.added))} `}${esc(wardText(s))}.${me ? ` ${farText(metresTo(s))}.` : ''}</p></div></div>
      ${s.kind === 'dust' && s.g ? `<div class="shots"><figure><canvas id="shot-old" width="380" height="300" role="img" aria-label="Satellite photo from last December"></canvas><figcaption>${T('December 2025')}</figcaption></figure><figure><canvas id="shot-new" width="380" height="300" role="img" aria-label="Satellite photo from this December"></canvas><figcaption>${T('December 2026')}</figcaption></figure></div>` : ''}
      <div class="row"><a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}" target="_blank" rel="noopener">${T('Directions')}</a>
      <button class="btn${c ? '' : ' go'}" id="follow">${T(c ? 'Remove from my cases' : 'Add to my cases')}</button>${s.g ? '' : `<button class="btn" id="movepin">${T('Move the pin')}</button>`}
      <button class="btn" id="send">${T('Send to a teammate')}</button><span class="sm" id="sent" role="status"></span></div>
      <div class="fact"><h3>${T('Who is close, within {0} m', NEAR)}</h3><p style="display:block">${s.g ? `${T('About {0} people.', num(s.ppl))} ` : ''}${closeText(s)}.</p>${n.list.length ? `<ul class="plain sm">${n.list.slice(0, 5).map((x) => `<li>${x.d < 10 ? T('{0}, at the edge', esc(x.n)) : T('{0}, {1} m', esc(x.n), Math.round(x.d / 10) * 10)}</li>`).join('')}</ul>` : ''}</div>
      ${s.kind === 'industry' && s.ha > 20 && !ready(c) ? `<div class="box"><h3>${T('Report one factory, not the whole area')}</h3><p class="sm" style="margin:6px 0 10px">${T('This area is {0} hectares. An inspector needs the exact spot, so stand near the smoke and mark it.', num(s.ha))} ${T('Go in pairs and stay outside the gate.')}</p><button class="btn go" data-pick="smoke">${T('Mark the smoke')}</button></div>` : `<div class="fact"><h3>${T('What did you see there?')}</h3><p class="sm soft" style="display:block">${T(s.g ? 'A photo from space is not proof of pollution. Visit first, then tick what you find.' : 'Tick all that apply.')} ${T('Go in pairs and stay outside the gate.')}</p>
      ${k.signs.map((t, i) => `<label class="check"><input type="checkbox" id="sign-${i}" data-sign="${i}"${seen.includes(i) ? ' checked' : ''}> ${T(t)}</label>`).join('')}
      <label class="f">${T('Anything else, such as the time or a landmark')}<textarea id="note" rows="2">${esc(c?.note || '')}</textarea></label>
      <div id="again">${again(c)}</div></div>
      <div class="fact"><h3>${T('Photos')}</h3><p class="sm soft" style="display:block">${T('In a UK study, reports with a photo were about 15% more likely to be marked fixed. Show the whole spot and something people can recognise. Leave out faces.')}</p>
      <div class="row" style="margin-top:8px"><button class="btn" id="takephoto">${T('Take a photo')}</button><button class="btn" id="addphoto">${T('Choose photos')}</button></div>
      <input type="file" id="camera" accept="image/*" capture="environment" aria-label="${T('Take a photo')}" hidden><input type="file" id="gallery" accept="image/*" multiple aria-label="${T('Choose photos')}" hidden>
      <div id="photos" class="thumbs"></div><p class="sm" id="photosaid" role="status"></p></div>
      <div class="fact" id="complaint">${complaint(s, c)}</div>`}
      <div id="tracker">${c ? tracker(s, c) : ''}</div>
      <p class="sm soft">${T('Location {0}, {1}', s.lat, s.lon)}</p>`;
  },
  gift() {
    if (!gift) return `<h2>${T('This link is damaged or from an older version.')}</h2><button class="btn go" data-go="sources">${T('Find a pollution source')}</button>`;
    const [key, c] = gift, saw = c.type === 'plot' ? [] : sawText(c, c);
    return `<p class="soft">${T('Shared with you')}</p><h2>${esc(caseTitle(c))}</h2>
      <p>${T('A teammate sent you this place.')} ${cases[key] ? T('You already follow this place. Adding it replaces your notes with theirs.') : ''}</p>
      <p>${T('Status')}: <b>${T(c.status)}</b>${c.reported ? `. ${T('Reported {0}.', day(c.reported))}` : ''}${c.ref ? ` ${T('Complaint number: {0}.', esc(c.ref))}` : ''}</p>
      ${saw.length ? `<div class="fact"><h3>${T('What they saw')}</h3><ul class="plain">${saw.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      <div class="row"><button class="btn go" id="accept">${T(cases[key] ? 'Replace mine with this' : 'Add it to my cases')}</button><button class="btn" data-go="sources">${T('Not now')}</button></div>`;
  },
  trees() {
    const mins = [[0.2, 'Any size'], [0.25, '0.25 ha and up'], [0.5, '0.5 ha and up'], [1, '1 ha and up'], [2, '2 ha and up']];
    return `${englishOnly()}<h2>Where would shade help most?</h2>
      <p class="soft">Trees cool a street. They do little for dirty air, so use this for heat. The number is how much a spot needs shade, out of 100. <button class="link in" data-go="wards">Compare wards</button></p>
      ${sliders()}
      <div class="two">${wardPick('ward', S.ward)}
      <label class="f">Plot size<select id="min">${mins.map(([v, t]) => `<option value="${v}"${v === S.min ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
      <label class="check"><input type="checkbox" id="farm"${S.farm ? ' checked' : ''}> Include likely farmland</label>
      <div class="row" style="justify-content:space-between"><h3 id="count"></h3><label class="f row" style="flex-wrap:nowrap">Sort <select id="sort" style="width:auto;margin:0"><option value="need">Need</option><option value="size"${S.sort === 'size' ? ' selected' : ''}>Size</option></select></label></div>
      <div id="list"></div>`;
  },
  plot() {
    const s = open, v = score(s.f), mine = cases[`plot-${s.id}`], w = ward.get(s.ward);
    const species = s.river ? 'Arjun and jamun, which like ground near water, with neem and karanj on the drier side'
      : s.ha >= 1 ? 'Neem, karanj and amla across the plot, with a few banyan or peepal where they have room to spread'
      : 'Neem, karanj and amla. Banyan and peepal need more room than this';
    return `<button class="link" data-go="trees">Back to all plots</button>
      <div class="row" style="flex-wrap:nowrap">${badge(v)}<div><h2>${esc(title(s))}</h2><p class="soft">${esc(w.name)} ward. ${KIND[s.kind]}.</p></div></div>
      <div class="row"><button class="btn go" id="follow">${mine ? 'Remove from my cases' : 'Add to my cases'}</button>
      <a class="btn" href="https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lon}" target="_blank" rel="noopener">Open in Google Maps</a></div>
      ${mine ? `<div class="box"><label class="f">Status<select id="status">${STATUS.tree.map((t) => `<option${t === mine.status ? ' selected' : ''}>${t}</option>`).join('')}</select></label><label class="f" style="margin-top:10px">Notes from the visit<textarea id="note" rows="3">${esc(mine.note || '')}</textarea></label></div>` : ''}
      <div class="box"><h3>Room for about ${num(trees(s))} trees</h3><p class="sm soft">${s.ha} hectares, counting 70% of it as usable.</p>
      <label class="f" style="margin-top:10px">Planting style<select id="plant">${Object.entries(PLANTING).map(([k, p]) => `<option value="${k}"${k === S.plant ? ' selected' : ''}>${p.label}</option>`).join('')}</select></label></div>
      <div>${facts(s, { people: `About ${num(s.ppl)} within 500 m`, heat: degrees(s.dt), shade: `${s.can}% tree cover within 300 m` })}
      <p class="sm soft" style="border-top:1px solid var(--line);padding-top:10px">A full bar means worse than everywhere else in the city.</p></div>
      <div><h3>Trees to start with</h3><p>${species}. Confirm with a local nursery or the city's garden department.</p></div>
      <div><h3>Check before you plant</h3><ul class="plain">${[
        s.kind === 'farm' ? 'This looks like a field, so it is probably private and in use.' : 'Who owns it, and whether they agree in writing. The satellite cannot see ownership.',
        'Whether building work is planned. Open city plots get built on.',
        'Water for the first two or three summers, and who will carry it.',
        s.river ? 'Flooding in the monsoon, since water is close by.' : 'Cables and pipes under the ground.',
        s.kind === 'industry' ? 'Soil quality. Ground near factories can be contaminated.' : 'Whether people already use it, for cricket, parking or events.',
      ].map((t) => `<li>${t}</li>`).join('')}</ul></div>
      <p class="sm soft">Location ${s.lat}, ${s.lon}</p>`;
  },
  wards() {
    const list = GP.wards.map((w) => ({ w, v: score(w.f) })).sort((a, b) => b.v - a.v);
    const tight = list.slice(0, 10).filter((x) => x.w.open < 1).length;
    return `<button class="link" data-go="trees">Back to all plots</button><h2>${tight >= 5 ? 'The neediest wards have the least open ground' : 'Which wards need shade most?'}</h2>
      <p class="soft">${tight} of the top 10 have under 1 hectare to plant. There, trees have to go along streets and inside schools and societies.</p>
      ${sliders()}
      <ol class="list" id="wardlist">${wardItems()}</ol>`;
  },
  ward() {
    const w = ward.get(openWard), v = score(w.f), pos = GP.wards.filter((x) => score(x.f) > v).length + 1;
    const n = GP.sites.filter((s) => s.ward === w.n && s.kind !== 'farm').length;
    return `<button class="link" data-go="wards">Back to all wards</button>
      <div class="row" style="flex-wrap:nowrap">${badge(v)}<div><h2>${esc(w.name)}</h2><p class="soft">Number ${pos} of 48 for need. ${w.km2} sq km.</p></div></div>
      <div class="box"><h3>${n ? `${w.open} hectares of open ground in ${n} plot${n > 1 ? 's' : ''}` : 'No open plots found'}</h3>
      <p>${w.open < 1 ? 'Too little to rely on. Look at road edges, school yards, society compounds and temple or mosque grounds.' : w.open < 8 ? 'Enough for a few projects. Pair them with street trees.' : 'Enough for larger planting projects.'}</p>
      ${n ? `<button class="btn go" data-wardplots="${w.n}" style="margin-top:10px">See the plots</button>` : ''}</div>
      <div>${facts(w, { people: 'Around the average home', heat: degrees(w.dt), shade: `${w.can}% of the ward is trees` })}
      <p class="sm soft" style="border-top:1px solid var(--line);padding-top:10px">Bars show conditions where people live, not in empty corners of the ward.</p></div>`;
  },
  cases() {
    const all = Object.entries(cases), due = all.filter(([, c]) => overdue(c)).length, x = results();
    const files = `<button class="btn" id="openbackup">${T('Open a backup')}</button><input type="file" id="restore" accept=".json,application/json" aria-label="${T('Open a backup')}" hidden>`;
    if (!all.length) return `<h2>${T('No cases yet')}</h2><p>${T('A case is a place you are following. Add one from Pollution or Trees, then keep your notes, complaint number and follow-ups here.')}</p><div class="row"><button class="btn go" data-go="sources">${T('Find a pollution source')}</button>${files}</div><p class="sm" id="said" role="status"></p>`;
    const stops = stopsToCheck();
    const row = ([key, c]) => `<li><button class="item case" data-go="${key}"><span><b>${esc(caseTitle(c))}</b><small>${c.type === 'plot' ? T('Tree plot') : T(SOURCE[c.kind].one)}</small></span><span class="ha${overdue(c) ? ' due' : ''}">${T(c.status)}${toCheck(c) ? `<br><b class="due">${T('Go and check')}</b>` : overdue(c) ? `<br>${T('Follow up now')}` : c.status === 'Reported' ? `<br><small>${day(c.reported)}</small>` : ''}</span></button></li>`;
    return `<h2>${due ? many(due, 'complaint', ' to follow up') : many(all.length, 'case')}</h2>
      <p class="soft">${T('Kept on this phone or computer only.')}</p>
      ${stops.length > 1 ? `<div><a class="btn go" id="route" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${stops.at(-1)}&waypoints=${stops.slice(0, -1).join('%7C')}">${T('Route for the places to check')}</a><p class="sm soft" style="margin-top:6px">${T('Opens Google Maps with the first {0} stops.', stops.length)}</p></div>` : ''}
      <ol class="list">${all.sort((a, b) => toCheck(b[1]) - toCheck(a[1]) || overdue(b[1]) - overdue(a[1])).map(row).join('')}</ol>
      ${x.sent.length ? `<div class="box"><h3>${T('Results so far')}</h3><ul class="plain">${resultText(x).map((t) => `<li>${t}</li>`).join('')}</ul><button class="btn" id="copysummary" style="margin-top:12px">${T('Copy a summary')}</button><p class="sm soft" style="margin-top:6px">${T('For your ward office, a councillor or the press.')}</p><p class="sm" id="sumsaid" role="status"></p></div>` : ''}
      <h3>${T('Share and back up')}</h3><p class="sm soft">${T('A backup file moves your cases to another phone or to a teammate.')} ${T('Photos stay on this device.')}</p>
      <div class="row"><button class="btn" id="copy">${T('Copy list')}</button>${window.claude ? '' : `<button class="btn" id="csv">${T('Download for Excel')}</button><button class="btn" id="backup">${T('Save a backup')}</button>`}${files}</div>
      <p class="sm" id="said" role="status"></p>`;
  },
  guide() {
    const parts = [
      ['Factories and power plants', 38400, 'Record smoke, note the time, report it to the pollution board and ask for the inspection result.'],
      ['Road and building dust', 7350, 'Visit cleared sites and report missing nets, covers and sprinkling. This is also 45% of the coarser dust, PM10.'],
      ['Vehicles, trains and planes', 6450, 'Start with school gates: no idling, safer walking, shared buses.'],
      ['Diesel generators', 2500, 'Ask housing societies and markets to use grid or battery backup.'],
      ['Brick kilns', 2200, 'Mostly outside the city. Work with the pollution board on cleaner kilns.'],
      ['Burning waste', 2150, 'Small in total but breathed at close range. Report it, and get collection fixed at that spot.'],
      ['Home cooking and heating', 1850, 'Help families who still cook on wood or coal move to gas.'],
    ], all = parts.reduce((a, p) => a + p[1], 0), m = GP.stations.find((x) => x.name === 'Maninagar') || GP.stations[0], top = Math.max(...m.hour);
    const hour = (h) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`, hi = m.hour.indexOf(top), lo = m.hour.indexOf(Math.min(...m.hour));
    return `<div class="about">${englishOnly()}<h2>What cuts pollution here</h2>
      <p>Fine dust (PM2.5) released in and around Ahmedabad, by source, and what a small team can do about each.</p>
      ${parts.map(([n, v, t]) => `<div class="fact"><p><b>${n}</b><span>${Math.round((v / all) * 100)}%</span></p><div class="bar"><i style="width:${(v / parts[0][1]) * 100}%"></i></div><p class="sm" style="display:block;margin-top:6px">${t}</p></div>`).join('')}
      <p class="sm soft">2018 estimate for a 50 by 50 km area by <a href="https://urbanemissions.info/india-apna/ahmedabad-india/" target="_blank" rel="noopener">UrbanEmissions</a>. It is the newest one we found.</p>
      <h3>When the air is worst</h3>
      <p>In winter it peaks around ${hour(hi)} and is cleanest around ${hour(lo)}. Look for sources in the evening, and plan children's outdoor time for the afternoon.</p>
      <div class="hours" role="img" aria-label="Average fine dust by hour at ${esc(m.name)}, highest ${Math.round(top)} at ${hour(hi)}, lowest ${Math.round(m.hour[lo])} at ${hour(lo)}">${m.hour.map((v, h) => `<i style="height:${(v / top) * 100}%"${h === hi || h === lo ? ` class="mark" data-v="${Math.round(v)}"` : ''}></i>`).join('')}</div>
      <div class="ticks" aria-hidden="true"><span>Midnight</span><span>6 am</span><span>Noon</span><span>6 pm</span><span>11 pm</span></div>
      <p class="sm soft">Average PM2.5 in µg/m³ by hour, November to February, at the government monitor in ${esc(m.name)}.</p>
      <p>Over the past year ${GP.stations.map((t) => `<b>${esc(t.name)}</b> averaged ${Math.round(t.pm25)} and went over the daily limit of 60 on ${t.over60} of ${t.days} days`).join('. ')}. The yearly limit is 40.</p>
      <h3>What gets a complaint fixed</h3>
      <p>Other reporting tools have been running for years. This is what they show.</p>
      <ul class="plain"><li><b>Add a photo.</b> On FixMyStreet in the UK, reports with one were <a href="https://www.mysociety.org/2020/11/16/do-photos-help-resolution-of-fixmystreet-reports/" target="_blank" rel="noopener">about 15% more likely</a> to be marked fixed, and 28% for rubbish.</li>
      <li><b>Get one win first.</b> People whose first report was fixed were <a href="https://ora.ox.ac.uk/objects/uuid:2bd169fd-0b27-46e4-8b81-1ccfccf7c55a" target="_blank" rel="noopener">57% more likely</a> to send a second. Start with one clear dust site, not the hardest factory.</li>
      <li><b>Note every time it happens.</b> Residents of Pittsburgh logged <a href="https://arxiv.org/abs/1912.11936v3" target="_blank" rel="noopener">over 26,000 bad smells</a> with dates and places, which turned scattered complaints into a pattern.</li>
      <li><b>Keep chasing.</b> Of 7,512 complaints made around Delhi in the government's Sameer app since January 2025, <a href="https://theprint.in/india/54-pc-of-sameer-app-complaints-35-pc-of-social-media-pollution-grievances-unresolved-activist/3095191/" target="_blank" rel="noopener">54% were unresolved</a> in October 2026.</li>
      <li><b>Check before you call it fixed.</b> In Hyderabad, people say <a href="https://www.deccanchronicle.com/southern-states/telangana/civic-officials-close-complaints-without-resolution-1946755" target="_blank" rel="noopener">complaints were closed</a> with nothing done.</li></ul>
      <p class="sm soft">The city's inspection figures come from <a href="https://deshgujarat.com/2026/11/27/30-construction-sites-sealed-%E2%82%B93-25-crore-in-fines-collected-amc-on-air-pollution-crackdown/" target="_blank" rel="noopener">DeshGujarat, November 2026</a>.</p>
      <h3>Why trees are a separate section</h3>
      <p>A UK government <a href="https://uk-air.defra.gov.uk/assets/documents/reports/cat09/1807251306_180509_Effects_of_vegetation_on_urban_air_pollution_v12_final.pdf" target="_blank" rel="noopener">expert review</a> found that planting is unlikely to cut fine dust by more than a few percent. Trees are still worth planting for shade. Of those the city planted from 2019 to 2023, about <a href="https://urbanacres.in/volunteers-to-sustain-ahmedabads-3-million-new-trees/" target="_blank" rel="noopener">four in ten died</a>, so plan the watering first.</p>
      <h3>How places are found</h3>
      <p><b>Newly cleared ground.</b> Rain turns open soil green here. Ground that went green after the 2025 monsoon but stayed bare after 2026, and looks clearly lighter in this December's photo, has very likely been dug up or built on. Places under 0.3 hectares are left out.</p>
      <p><b>Closeness score.</b> Half is people within 500 m and half is schools and hospitals, compared with other places of the same kind. School and hospital names come from open map listings and can be out of date. It says who is near, not how much pollution there is.</p>
      <p><b>Tree plots.</b> Open ground with no building, road, water, sports ground or existing trees. Scored on people, May ground heat and tree cover.</p>
      <h3>What it cannot tell you</h3>
      <ul class="plain"><li>Whether a site is breaking a rule. Only a visit can.</li><li>Small fires and individual chimneys. The satellite sees 10 metre squares, at about 11 am.</li><li>Who owns a piece of land.</li><li>Exact numbers of people. They are 2011 census totals spread over homes.</li><li>Areas added since the ward map was drawn, such as Bopal and Ghuma.</li></ul>
      <h3>Data</h3>
      <p class="sm">Built ${day(GP.built + 'T00:00')} from open data: Copernicus Sentinel-2 and Sentinel-5P, USGS Landsat 8 (May 2019 to 2021), ESA WorldCover 2021, Overture Maps and OpenStreetMap (ODbL), <a href="https://github.com/datameet/Municipal_Spatial_Data" target="_blank" rel="noopener">DataMeet</a> ward map (CC BY 4.0), <a href="https://openaq.org" target="_blank" rel="noopener">OpenAQ</a> and CPCB monitors, and live air from <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0), which uses the Copernicus CAMS forecast.</p></div>`;
  },
};
const ready = (c) => !!c && (c.seen.length > 0 || !!c.note.trim());
const field = (id, label, more) => `<label class="f">${T(label)}<input id="${id}" value="${esc(sender[id.slice(3)])}" ${more}></label>`;
function complaint(s, c) {
  const k = SOURCE[s.kind];
  if (!ready(c)) return `<h3>${T('Your complaint')}</h3><p class="soft" style="display:block">${T('Tick something above and the complaint writes itself here, addressed to the {0}.', T(k.to.name))}</p>`;
  return `<h3>${T('Your complaint')}</h3>
    <div class="two" style="margin-top:8px">${field('by-name', 'Your name', 'autocomplete="name"')}${field('by-mobile', 'Mobile number', 'inputmode="tel" autocomplete="tel"')}</div>${field('by-group', 'Group or NGO (optional)', 'autocomplete="organization"')}
    <p class="sm soft" style="display:block;margin:6px 0 12px">${T('The city needs a name and mobile number to register it. They stay on this device and go only into the complaint you send.')}</p>
    <textarea id="letter" rows="12" readonly aria-label="${T('Complaint text')}">${esc(letter(s, c))}</textarea>
    <div class="row" style="margin-top:10px"><a class="btn go" id="mail" href="${esc(mailto(k.to.mail, letter(s, c)))}">${T('Email it')}</a><button class="btn" id="copyletter">${T('Copy it')}</button><button class="btn" id="copybrief">${T('Copy a short version')}</button></div>
    <div id="withphotos" class="row" style="margin-top:10px" hidden></div>
    <p class="sm" id="said" role="status" style="display:block;margin-top:8px">${signedOff() ? '' : `<b class="due">${T('Add your name and mobile number first, or it may not be registered.')}</b>`}</p>
    <p class="sm soft" style="display:block">${T('Attach your photos before you send. If the email opens empty, copy the text and paste it.')}</p>
    <h3 style="margin-top:14px">${T('Other ways to send it')}</h3><ul class="plain sm">${k.to.ways(s).map((x) => `<li>${x}</li>`).join('')}</ul>`;
}
/** Dates it was seen again. One bad evening is easy to dismiss, a pattern is not. */
function again(c) {
  if (!ready(c) || !c.visited || c.status === 'Fixed' || c.status === 'Not a problem') return '';
  return `<p class="sm" style="display:block;margin-top:12px">${T('First seen {0}.', day(c.visited))} ${c.again?.length ? T('Seen again on {0}.', c.again.map(day).join('; ')) : T('If it happens again, add the date. Repeated sightings make a stronger case.')}</p>
    <div class="row" style="margin-top:8px"><button class="btn" id="seenagain">${T('Seen again today')}</button>${c.again?.length ? `<button class="link" id="undoagain">${T('Remove the last date')}</button>` : ''}</div>`;
}
/* ---------- photos: kept in this browser, never in a link or a backup */
const shelf = new Map(); // case key to its photos, [{ id, at, blob, url }]
let db = null;
const openShelf = () => (db ??= new Promise((ok, no) => {
  const q = indexedDB.open('greenpulse', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('photos');
  q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); q.onblocked = () => no(new Error('blocked'));
}));
async function onShelf(mode, f) {
  const d = await openShelf();
  return new Promise((ok, no) => { const t = d.transaction('photos', mode), q = f(t.objectStore('photos')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); });
}
async function photosOf(key) {
  if (!shelf.has(key)) {
    const list = (await onShelf('readonly', (o) => o.get(key)).catch(() => null)) || [];
    if (!shelf.has(key)) shelf.set(key, list);
  }
  return shelf.get(key);
}
const keepPhotos = (key) => { const list = shelf.get(key) || []; return onShelf('readwrite', (o) => (list.length ? o.put(list.map(({ id, at, blob }) => ({ id, at, blob })), key) : o.delete(key))); };
function dropPhotos(key) { for (const p of shelf.get(key) || []) URL.revokeObjectURL(p.url); shelf.delete(key); onShelf('readwrite', (o) => o.delete(key)).catch(() => {}); }
/** Redraw a photo no larger than `most` pixels, with a strip of words at the foot if given. Redrawing also drops hidden data such as the phone's model. */
async function redraw(file, most, words) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, most / Math.max(img.width, img.height));
  const cv = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) }), g = cv.getContext('2d');
  g.drawImage(img, 0, 0, cv.width, cv.height);
  img.close();
  if (words) {
    let size = Math.max(13, Math.round(cv.width / 42));
    const font = () => { g.font = `600 ${size}px "Anek Latin", "Anek Gujarati", sans-serif`; };
    font();
    while (size > 8 && g.measureText(words).width > cv.width - size * 2) { size -= 1; font(); }
    g.fillStyle = '#000b'; g.fillRect(0, cv.height - size * 2.2, cv.width, size * 2.2);
    g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(words, size, cv.height - size * 1.05);
  }
  return new Promise((ok, no) => cv.toBlob((x) => (x ? ok(x) : no(new Error('empty'))), 'image/jpeg', 0.85));
}
/** The place is written on at the last moment, so moving the pin or changing language never leaves an old one on the photo. */
async function marked(p, s) {
  const words = `${wardText(s)} · ${s.lat}, ${s.lon} · ${T('added {0}', `${day(p.at)}, ${new Date(p.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`)}`;
  if (p.words !== words) { const out = await redraw(p.blob, 1600, words); if (p.url) URL.revokeObjectURL(p.url); Object.assign(p, { words, out, url: URL.createObjectURL(out) }); }
}
const MOST = 6;
async function addPhotos(files) {
  const key = keyNow(), s = src, say = (t) => { if (src === s && $('#photosaid')) $('#photosaid').textContent = t; };
  const list = await photosOf(key), room = MOST - list.length;
  say(room > 0 ? T('Adding…') : T('That is the most one case can hold: {0}.', MOST));
  let bad = 0;
  for (const f of files.slice(0, Math.max(0, room))) {
    const at = new Date().toISOString();
    try {
      list.push({ id: `${at}-${list.length}`, at, blob: await redraw(f, 1600) });
    } catch { bad++; }
  }
  if (list.length && src === s) { follow(); persist(); }
  try { await keepPhotos(key); say(bad ? T('{0} could not be opened. Try a JPG photo.', bad) : files.length > room && room >= 0 ? T('That is the most one case can hold: {0}.', MOST) : ''); } catch { say(T('This browser cannot store photos. Send them before you close the page.')); }
  if (src === s) { showComplaint(); showPhotos(); }
}
async function showPhotos() {
  if (!src || !$('#photos')) return;
  const s = src, c = cases[keyNow()], list = await photosOf(keyNow());
  for (const p of list) await marked(p, s);
  if (src !== s || !$('#photos')) return;
  $('#photos').innerHTML = list.map((p, i) => `<figure><img src="${p.url}" alt="${T('Photo {0}', i + 1)}"><figcaption>${day(p.at)}${c?.reported && p.at > c.reported ? `, ${T('after reporting')}` : ''}</figcaption><button class="link" data-drop="${esc(p.id)}">${T('Remove')}</button></figure>`).join('');
  const box = $('#withphotos');
  if (!box) return;
  box.hidden = !list.length;
  $('#mail')?.classList.toggle('go', !list.length);
  const files = photoFiles(list), canSend = navigator.canShare?.({ files });
  box.innerHTML = list.length ? `${canSend ? `<button class="btn go" id="sendphotos">${T('Send with photos')}</button>` : ''}<button class="btn" id="savephotos">${T('Save the photos')}</button><span class="sm soft">${canSend ? T('Pick your email app. The text is copied too, in case the app leaves it out.') : T('Then add them to the email.')} ${SOURCE[s.kind].to === AMC ? T('The city only promises to take photos on {0}, so add them there too.', `<a href="https://www.amccrs.com" target="_blank" rel="noopener">${T('its complaint site')}</a>`) : ''}</span>` : '';
}
const photoFiles = (list) => list.map((p, i) => new File([p.out], `greenpulse-${p.at.slice(0, 10)}-${i + 1}.jpg`, { type: 'image/jpeg' }));
const signedOff = () => !!sender.name.trim() && sender.mobile.replace(/\D/g, '').length >= 10;
/** Keep the letter and the email link up to date while the name is being typed. */
function rewrite() {
  if (!$('#letter')) return;
  const c = cases[keyNow()], text = letter(src, c);
  $('#letter').value = text;
  $('#mail').href = mailto(SOURCE[src.kind].to.mail, text);
  if (signedOff()) $('#said').textContent = '';
  if ($('#chasemail')) $('#chasemail').href = mailto(SOURCE[src.kind].to.mail, chaser(src, c));
}
function tracker(s, c) {
  const city = SOURCE[s.kind].to === AMC, wait = c.reported ? daysSince(c.reported) : 0, live = c.status === 'Reported' && c.reported;
  return `<div class="box"><h3>${T('Follow-up')}</h3>
  ${c.status === 'To check' && ready(c) ? `<button class="btn go" id="reported" style="margin-top:8px">${T('I have sent it')}</button>` : ''}
  <div class="two" style="margin-top:8px"><label class="f">${T('Status')}<select id="status">${STATUS.air.map((t) => `<option value="${t}"${t === c.status ? ' selected' : ''}>${T(t)}</option>`).join('')}</select></label>
  <label class="f">${T('Complaint number')}<input id="ref" value="${esc(c.ref || '')}" autocomplete="off"></label></div>
  ${c.reported ? `<p class="sm" style="margin-top:8px">${T('Reported {0}.', day(c.reported))} ${c.chased ? T('Last followed up {0}.', day(c.chased)) : ''} ${overdue(c) ? `<b class="due">${T('Time to follow up and quote the number.')}</b>` : live ? T('If nothing has changed after {0} days, follow up.', FOLLOW_UP_DAYS) : ''} ${live && !c.ref ? T('Save the complaint number when it arrives by SMS.') : ''}</p>` : `<p class="sm" style="margin-top:8px">${T('Set the status to Reported once you send it, and it will show here when a follow-up is due.')}</p>`}
  ${toCheck(c) ? `<div class="ask"><h3>${T('Go and look. Is it really fixed?')}</h3><p class="sm">${T('Complaints are sometimes closed with nothing done. Take a photo while you are there.')}</p><div class="row" style="margin-top:10px"><button class="btn go" id="isfixed">${T('Yes, it is fixed')}</button><button class="btn" id="notfixed">${T('No, it is still there')}</button></div></div>` : ''}
  ${live && c.refused ? `<p class="sm" style="margin-top:8px"><b class="due">${T('Closed on {0} without being fixed. Send the follow-up below.', day(c.closed))}</b></p>` : ''}
  ${c.status === 'Fixed' && c.checked ? `<p class="sm" style="margin-top:8px">${T('Seen fixed on {0}.', day(c.checked))}</p>` : ''}
  ${live && city ? `<p class="sm" style="margin-top:8px">${T('If the city closes it but the problem is still there, reopen it within 24 hours: call {0} and give the number.', call(LINE, LINE))}</p>` : ''}
  ${live ? `<div class="row" style="margin-top:10px"><a class="btn" id="chasemail" href="${esc(mailto(SOURCE[s.kind].to.mail, chaser(s, c)))}">${T('Email a follow-up')}</a><button class="btn" id="copychaser">${T('Copy a follow-up')}</button>${overdue(c) ? `<button class="btn" id="chased">${T('I followed up today')}</button>` : ''}<button class="btn" id="cityclosed">${T('They say it is done')}</button></div><p class="sm" id="chasesaid" role="status"></p>` : ''}
  ${live && wait >= RECORDS_DAYS ? `<div class="ask"><h3>${T('{0} days and still not fixed', wait)}</h3><ul class="plain sm"><li>${T('Ask for the records under the Right to Information Act. Apply in your own name, and give the letter to the Public Information Officer with Rs 20. A reply is due in 30 days.')}</li><li>${T('Take it to {0}, the Chief Minister\'s grievance day on the fourth Thursday of each month. It hears problems already raised with an officer and not solved.', '<a href="https://swagat.gujarat.gov.in/Home/aboutus.html" target="_blank" rel="noopener">SWAGAT</a>')}</li></ul><button class="btn" id="copyrti" style="margin-top:10px">${T('Copy the records request')}</button><p class="sm" id="rtisaid" role="status"></p></div>` : ''}</div>`;
}
/** Two satellite photos of the same spot, a year apart. */
const photos = {};
const photo = (n) => (photos[n] ??= new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `data/${n}.webp`; }));
async function shots(s) {
  const y = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)), [[S0, W0], [N1, E1]] = GP.bounds;
  for (const [id, n] of [['old', 'satellite_2025'], ['new', 'satellite']]) {
    let img; try { img = await photo(n); } catch { continue; }
    const cv = $(`#shot-${id}`);
    if (!cv || src !== s) return;
    const px = ([lat, lon]) => [((lon - W0) / (E1 - W0)) * img.width, ((y(N1) - y(lat)) / (y(N1) - y(S0))) * img.height];
    const pts = s.g.flat().map(px), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const w = Math.max(60, (Math.max(...xs) - Math.min(...xs)) * 1.6, (Math.max(...ys) - Math.min(...ys)) * 2), k = cv.width / w, h = cv.height / k, g = cv.getContext('2d');
    g.drawImage(img, cx - w / 2, cy - h / 2, w, h, 0, 0, cv.width, cv.height);
    g.strokeStyle = '#ff2fa0'; g.lineWidth = 3;
    for (const r of s.g) { g.beginPath(); r.map(px).forEach(([a, b], i) => g[i ? 'lineTo' : 'moveTo']((a - cx + w / 2) * k, (b - cy + h / 2) * k)); g.closePath(); g.stroke(); }
  }
}
const wardItems = () => GP.wards.map((w) => ({ w, v: score(w.f) })).sort((a, b) => b.v - a.v)
  .map(({ w, v }) => `<li><button class="item" data-go="ward-${w.n}">${badge(v)}<span><b>${esc(w.name)}</b><small>${w.can}% tree cover</small></span><span class="ha">${w.open} ha<br><small>open</small></span></button></li>`).join('');

function fillList() {
  if (!$('#list')) return;
  const src = tab === 'sources', rows = src ? pollution() : ranked, n = rows.length;
  $('#count').textContent = n ? many(n, src ? 'place' : 'plot') : T('Nothing matches');
  $('#list').innerHTML = n ? `<ol class="list">${rows.slice(0, shown).map((x) => (src ? srcItem(x) : item(x))).join('')}</ol>${n > shown ? `<button class="btn" id="more" style="margin-top:14px">${T('Show more')}</button>` : ''}`
    : src ? `<p>${T('Try all wards, or show everything.')}</p>` : `<p>Try a smaller plot size${S.ward ? ', or all wards' : ''}.${S.farm ? '' : ' Turning on likely farmland adds more ground.'}</p>`;
}
/** Redraw everything that depends on the sliders or filters, without touching the control in use. */
function refresh() {
  store.set('greenpulse.prefs', S);
  rank();
  fillList();
  if ($('#wardlist')) $('#wardlist').innerHTML = wardItems();
  KEYS.forEach((k, i) => { const o = $(`#o-${k}`); if (o) o.value = share(i); });
  document.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('on', PRESETS[b.dataset.preset].join() === S.w.join()));
  drawPlots();
  drawWards();
}
function render() {
  const kind = tab === 'gift' ? 'gift' : src ? 'source' : open ? 'plot' : tab === 'wards' && openWard ? 'ward' : tab, n = Object.keys(cases).length;
  const on = tab === 'wards' ? 'trees' : tab;
  $('#tabs').innerHTML = [['sources', T('Pollution')], ['trees', T('Trees')], ['cases', `${T('My cases')}${n ? ` (${n})` : ''}`], ['guide', T('Guide')]]
    .map(([id, t]) => `<button id="tab-${id}" data-go="${id}" aria-current="${id === on}">${t}</button>`).join('');
  $('#view').innerHTML = views[kind]();
  fillList();
  drawLegend();
  if (kind === 'source' && src.kind === 'dust' && src.g) shots(src);
  if (kind === 'source') showPhotos();
}

/* ---------- moving around: the address keeps the open plot or ward, so it can be shared */
let gift = null; // a case someone sent, waiting to be added
const go = (h) => { if (location.hash === `#${h}`) route(); else location.hash = h; };
let listTop = 0;
function route() {
  gift = null;
  const h = location.hash.slice(1), [, type, id] = h.match(/^(plot|ward|source|own)-(\d+)$/) || [];
  const scroller = narrow.matches ? document.scrollingElement : $('#view');
  const wasList = !open && !src && !openWard ? tab : null, wasTop = scroller.scrollTop, from = tab;
  open = type === 'plot' ? site.get(id) || null : null;
  src = type === 'source' ? source.get(id) || null : type === 'own' ? cases[h] || null : null;
  openWard = type === 'ward' && ward.has(+id) ? +id : null;
  tab = open ? 'trees' : src ? (src.g ? 'sources' : 'cases') : openWard ? 'wards' : views[h] && !['source', 'plot', 'ward', 'gift'].includes(h) ? h : 'sources';
  if (h.startsWith('add-')) { tab = 'gift'; gift = unpack(h.slice(4)); }
  if (wasList && (open || src || openWard)) listTop = wasTop;
  if (from !== tab) shown = 30;
  if (picking) pick(null);
  render();
  drawPlots(); drawWards(); drawFocus();
  const at = open || src;
  if (gift) move(() => map.setView([gift[1].lat, gift[1].lon], 15.5, { animate: false }));
  else if (at) move(() => (at.ha > 20 ? map.fitBounds(L.latLngBounds(at.g.flat()), { padding: [30, 30], animate: !calm }) : map.setView([at.lat, at.lon], Math.max(map.getZoom(), 15.5), { animate: !calm })));
  else if (openWard) move(() => map.fitBounds(L.latLngBounds(ward.get(openWard).g.flat()), { padding: [30, 30], animate: !calm }));
  else if (from !== tab) move(() => map.fitBounds(cityBox, { padding: [6, 6], animate: !calm }));
  scroller.scrollTop = !at && !openWard && !wasList && from === tab ? listTop : 0;
  if (h) $('#view').focus({ preventScroll: true });
}
addEventListener('hashchange', route);

/* ---------- shortlist */
const persist = () => store.set('greenpulse.cases', Object.fromEntries(Object.entries(cases).map(([k, { close: _, ...c }]) => [k, c])));
/** The next places to check, up to four, each the nearest to the one before. */
function stopsToCheck() {
  const left = Object.values(cases).filter((c) => c.status === 'To check' || c.status === 'To visit'), stops = [];
  let from = me || left[0];
  while (left.length && stops.length < 4) {
    left.sort((a, b) => metres(a, from) - metres(b, from));
    from = left.shift();
    stops.push(`${from.lat},${from.lon}`);
  }
  return stops;
}
/** Take a case from a link or a file and keep only what a case can hold. Gives [key, case], or null. */
function clean(raw) {
  if (!raw || typeof raw !== 'object' || !['plot', 'source', 'own'].includes(raw.type) || !/^\d{1,20}$/.test(raw.id)) return null;
  const own = raw.type === 'own', plot = raw.type === 'plot', text = (x, n) => (typeof x === 'string' ? x.slice(0, n) : ''), date = (x) => (typeof x === 'string' && Number.isFinite(Date.parse(x)) ? new Date(x).toISOString() : undefined);
  if (!(own ? OWN : Object.keys(plot ? KIND : SOURCE)).includes(raw.kind)) return null;
  if (!Number.isFinite(raw.lat) || !Number.isFinite(raw.lon) || !L.latLngBounds(GP.bounds).contains([raw.lat, raw.lon])) return null;
  const states = plot ? STATUS.tree : STATUS.air, w = GP.wards.find((x) => inside(raw.lat, raw.lon, x.g));
  const c = { type: raw.type, id: String(raw.id), kind: raw.kind, status: states.includes(raw.status) ? raw.status : states[0], note: text(raw.note, 2000), seen: plot || !Array.isArray(raw.seen) ? [] : [...new Set(raw.seen)].filter((i) => SOURCE[raw.kind].signs[i] && Number.isInteger(i)).sort(),
    lat: raw.lat, lon: raw.lon, title: text(raw.title, 200) || 'Place', added: date(raw.added) || new Date().toISOString() };
  if (own) c.ward = w ? w.name : '';
  for (const k of ['reported', 'chased', 'visited', 'closed', 'checked']) if (date(raw[k])) c[k] = date(raw[k]);
  if (text(raw.ref, 80)) c.ref = text(raw.ref, 80);
  const seenAgain = Array.isArray(raw.again) ? raw.again.slice(0, 60).map(date).filter(Boolean) : [];
  if (seenAgain.length) c.again = seenAgain;
  if (raw.refused && c.closed) c.refused = 1;
  if (c.status === 'Check the fix' && !c.closed) c.closed = c.added;
  if (['Reported', 'Check the fix'].includes(c.status) && !c.reported) c.reported = c.added;
  const key = settle(c, `${c.type}-${c.id}`), pool = plot ? site : source;
  return own || pool.has(c.id) ? [key, c] : null;
}
const pack = (c) => { const { close: _, ...rest } = c; return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(rest)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
function unpack(text) {
  try { return clean(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0))))); } catch { return null; }
}
function save(name, type, text) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
/** Copy text, or select it for the visitor to copy by hand. */
async function copy(text, box, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); box.textContent = T(done); return; } catch { /* fall through */ }
  if ($('#letter') && $('#letter').value === text) { $('#letter').select(); box.textContent = T('Press copy on the selected text.'); } else box.textContent = T('This browser blocked copying.');
}
function table(sep) {
  const cell = (x) => { let t = String(x).replace(/[\t\r\n]+/g, ' '); if (/^[=+@-]/.test(t) && Number.isNaN(Number(t))) t = `'${t}`; return sep === ',' ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ['Place', 'Type', 'Ward', 'Hectares', 'Status', 'Reported on', 'Complaint number', 'What was seen', 'Seen again on', 'Closed by the office', 'Seen fixed on', 'Notes', 'Latitude', 'Longitude', 'Map link'];
  const rows = Object.values(cases).map((c) => {
    const s = c.type === 'plot' ? site.get(c.id) : source.get(c.id);
    return [c.title, c.type === 'plot' ? 'Tree plot' : SOURCE[c.kind].one, s ? ward.get(s.ward).name : c.ward || '', s ? s.ha : '', c.status, c.reported ? day(c.reported) : '', c.ref || '',
      (c.seen || []).map((i) => SOURCE[c.kind].signs[i]).join('; '), (c.again || []).map(day).join('; '), c.closed ? `${day(c.closed)}${c.refused ? ', not fixed' : ''}` : '', c.checked ? day(c.checked) : '', c.note || '', c.lat, c.lon, `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lon}`];
  });
  return [head, ...rows].map((r) => r.map(cell).join(sep)).join('\r\n');
}

/* ---------- events */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.go) go(d.go);
  else if (d.layer) { setLayer(d.layer); $(`#layer-${d.layer}`).focus(); }
  else if (d.preset) { S.w = [...PRESETS[d.preset]]; KEYS.forEach((k, i) => { $(`#w-${k}`).value = S.w[i]; }); refresh(); }
  else if (d.wardplots) { S.ward = +d.wardplots; S.min = 0.2; shown = 30; refresh(); go('trees'); }
  else if (b.id === 'more') { const at = shown; shown += 30; fillList(); $(`#list li:nth-child(${at + 1}) button`)?.focus({ preventScroll: true }); }
  else if (d.pick) pick(d.pick);
  else if (b.id === 'cancel') pick(null);
  else if (b.id === 'chased') { follow().chased = new Date().toISOString(); persist(); render(); $('#status').focus({ preventScroll: true }); }
  else if (b.id === 'movepin') pick(src.kind, `own-${src.id}`);
  else if (b.id === 'follow') {
    const key = keyNow();
    if (cases[key]) { delete cases[key]; dropPhotos(key); persist(); if (src && !src.g) return go('cases'); } else follow();
    render(); drawPlots(); $('#follow').focus({ preventScroll: true });
  } else if (b.id === 'nearme') {
    if (me) { me = null; here.clearLayers(); render(); drawPlots(); return; }
    const at = await locate($('#where'));
    if (!at || tab !== 'sources' || src) return;
    shown = 30; render(); drawPlots();
    move(() => map.setView([at.lat, at.lon], 13, { animate: !calm }));
    $('#nearme').focus({ preventScroll: true });
  } else if (b.id === 'herenow') {
    const at = await locate($('#hint span'));
    if (at && picking) placePin(at.lat, at.lon);
  } else if (b.id === 'lang') {
    lang = lang === 'gu' ? 'en' : 'gu'; store.set('greenpulse.lang', lang);
    speak(); setLayer(layer); render(); drawPlots(); showAir();
  } else if (b.id === 'send') {
    const c = cases[keyNow()], url = `${location.href.split('#')[0]}#${c ? `add-${pack(c)}` : keyNow()}`, name = src.g ? srcTitle(src) : caseTitle(c);
    if (navigator.share) { try { await navigator.share({ title: `GreenPulse: ${name}`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    await copy(url, $('#sent'), 'Link copied. Paste it in a message.');
  } else if (b.id === 'accept') {
    const [key, c] = gift;
    cases[key] = c; persist(); go(key);
  } else if (b.id === 'seenagain') {
    const c = cases[keyNow()], today = new Date().toISOString();
    c.again ||= [];
    if (![c.visited, ...c.again].some((x) => day(x) === day(today))) c.again.push(today);
    else { $('#again p').textContent = T('Today is already noted.'); return; }
    persist(); showComplaint();
  } else if (b.id === 'undoagain') { const c = cases[keyNow()]; c.again.pop(); if (!c.again.length) delete c.again; persist(); showComplaint(); }
  else if (b.id === 'takephoto') $('#camera').click();
  else if (b.id === 'addphoto') $('#gallery').click();
  else if (d.drop) { const key = keyNow(), list = await photosOf(key), i = list.findIndex((p) => p.id === d.drop); if (i >= 0) { URL.revokeObjectURL(list[i].url); list.splice(i, 1); } await keepPhotos(key).catch(() => {}); showPhotos(); }
  else if (b.id === 'sendphotos') {
    const text = $('#letter').value, files = photoFiles(shelf.get(keyNow()));
    navigator.clipboard?.writeText(text).catch(() => {});
    try { await navigator.share({ title: text.split('\n')[1].replace(/^[^:]*: /, ''), text, files }); } catch (e) { if (e.name !== 'AbortError') $('#said').textContent = T('Sharing did not work here. Email the text and attach the photos.'); }
  } else if (b.id === 'savephotos') for (const f of photoFiles(shelf.get(keyNow()))) save(f.name, f.type, f);
  else if (b.id === 'cityclosed') report('Check the fix');
  else if (b.id === 'isfixed') report('Fixed');
  else if (b.id === 'notfixed') { const c = cases[keyNow()]; c.status = 'Reported'; c.refused = 1; persist(); render(); drawPlots(); $('#chasemail').focus({ preventScroll: true }); }
  else if (b.id === 'copyrti') copy(rti(src, cases[keyNow()]), $('#rtisaid'));
  else if (b.id === 'copysummary') copy(summary(), $('#sumsaid'));
  else if (b.id === 'reported') report('Reported');
  else if (b.id === 'copyletter') copy($('#letter').value, $('#said'));
  else if (b.id === 'copybrief') copy(brief(src, cases[keyNow()]), $('#said'));
  else if (b.id === 'copychaser') copy(chaser(src, cases[keyNow()]), $('#chasesaid'));
  else if (b.id === 'copy') copy(table('\t'), $('#said'), 'Copied. Paste it into a sheet or a message.');
  else if (b.id === 'csv') save('greenpulse-cases.csv', 'text/csv', '\ufeff' + table(','));
  else if (b.id === 'openbackup') $('#restore').click();
  else if (b.id === 'backup') save(`greenpulse-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify({ greenpulse: 1, cases: Object.values(cases).map(({ close: _, ...c }) => c) }, null, 1));
});
/** Set a status and the dates that go with it. */
function report(status) {
  const c = follow();
  c.status = status;
  const now = new Date().toISOString();
  if (status === 'To check') for (const k of ['reported', 'chased', 'closed', 'checked', 'refused']) delete c[k];
  if (status === 'Reported') { c.reported ||= now; if (!c.refused) delete c.closed; }
  if (status === 'Check the fix') { c.reported ||= now; c.closed = now; }
  if (status === 'Fixed') c.checked = now; else delete c.checked;
  persist(); render(); drawPlots();
  $(status === 'Reported' && $('#ref') ? '#ref' : '#status').focus({ preventScroll: true });
}
async function restore(file) {
  let list; try { const d = JSON.parse(await file.text()); list = d.greenpulse && Array.isArray(d.cases) ? d.cases.map(clean).filter(Boolean) : null; } catch { list = null; }
  if (!list) { $('#said').textContent = T('That file is not a GreenPulse backup.'); return; }
  const before = list.filter(([k]) => cases[k]).length;
  for (const [k, c] of list) cases[k] = c;
  persist(); render(); drawPlots();
  $('#said').textContent = T('{0} new, {1} updated.', list.length - before, before);
}
const keyNow = () => (open ? `plot-${open.id}` : src.g ? `source-${src.id}` : `own-${src.id}`);
/** Start following the open place, unless it is followed already. */
function follow() {
  const key = keyNow(), o = open || src;
  return (cases[key] ??= { type: open ? 'plot' : 'source', id: o.id, kind: o.kind, status: (open ? STATUS.tree : STATUS.air)[0], note: '', seen: [], lat: o.lat, lon: o.lon, title: open ? title(open) : srcTitle(src), added: new Date().toISOString() });
}
function showComplaint() { const c = cases[keyNow()]; $('#complaint').innerHTML = complaint(src, c); $('#again').innerHTML = again(c); showPhotos(); if (!$('#status') || ready(c) !== !!$('#reported')) { $('#tracker').innerHTML = tracker(src, c); $('#follow').textContent = T('Remove from my cases'); $('#follow').classList.remove('go'); } }
addEventListener('keydown', (e) => { if (e.key === 'Escape' && picking) pick(null); });
let tick = 0;
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.w) {
    S.w[+t.dataset.w] = +t.value;
    if (!S.w.some((x) => x > 0)) { S.w[+t.dataset.w] = 1; t.value = 1; } // something has to count
    cancelAnimationFrame(tick); tick = requestAnimationFrame(refresh);
  } else if (t.id === 'note') { // writing a note starts a case; the rest of the page catches up on change
    const c = follow(); c.note = t.value; if (t.value.trim()) c.visited ||= new Date().toISOString(); persist(); if (src) showComplaint();
  } else if (t.id === 'ref') { follow().ref = t.value; persist(); rewrite(); }
  else if (t.id.startsWith('by-')) { sender[t.id.slice(3)] = t.value; store.set('greenpulse.sender', sender); rewrite(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  const again = (id) => { render(); drawPlots(); $(id)?.focus({ preventScroll: true }); };
  if (t.id === 'camera' || t.id === 'gallery') { if (t.files.length) addPhotos([...t.files]); t.value = ''; }
  else if (t.id === 'restore') { if (t.files[0]) restore(t.files[0]); }
  else if (t.id === 'status') report(t.value);
  else if (t.dataset.sign) {
    const c = follow(), i = +t.dataset.sign;
    c.seen = t.checked ? [...new Set([...c.seen, i])].sort() : c.seen.filter((x) => x !== i);
    if (t.checked) c.visited = new Date().toISOString();
    persist(); again(`#sign-${i}`);
  }
  else if (t.id === 'kind' || t.id === 'near') {
    S[t.id] = t.id === 'near' ? +t.value : t.value; shown = 30; refresh();
    if (t.id === 'near') move(() => map.fitBounds(S.near ? L.latLngBounds(ward.get(S.near).g.flat()) : cityBox, { padding: [20, 20], animate: !calm }));
  }
  else if (t.id === 'plant') { S.plant = t.value; store.set('greenpulse.prefs', S); render(); $('#plant').focus({ preventScroll: true }); }
  else if (['ward', 'min', 'farm', 'sort'].includes(t.id)) {
    S[t.id] = t.id === 'farm' ? t.checked : t.id === 'sort' ? t.value : +t.value;
    shown = 30; refresh();
    if (t.id === 'ward') move(() => map.fitBounds(S.ward ? L.latLngBounds(ward.get(S.ward).g.flat()) : cityBox, { padding: [20, 20], animate: !calm }));
  }
});

/* ---------- live air: India's index from the last 24 hours of PM2.5 and PM10 */
const STEPS = { pm2_5: [0, 30, 60, 90, 120, 250, 380], pm10: [0, 50, 100, 250, 350, 430, 510] };
const INDEX = [0, 50, 100, 200, 300, 400, 500], WORDS = ['Good', 'Satisfactory', 'Moderate', 'Poor', 'Very poor', 'Severe'];
function subIndex(k, v) {
  const s = STEPS[k], i = Math.max(1, s.findIndex((x, j) => j && v <= x));
  return v > s[6] ? 500 : INDEX[i - 1] + ((v - s[i - 1]) / (s[i] - s[i - 1])) * (INDEX[i] - INDEX[i - 1]);
}
let airNow = null; // [word, index], or null for the yearly average
async function air() {
  try {
    const r = await fetch('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=23.03&longitude=72.58&current=pm2_5&hourly=pm2_5,pm10&past_hours=24&forecast_hours=0&timezone=Asia%2FKolkata', { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    const mean = (k) => { const v = d.hourly[k].filter(Number.isFinite); if (v.length < 16) throw new Error('too few hours'); return v.reduce((a, b) => a + b, 0) / v.length; };
    const q = Math.round(Math.max(subIndex('pm2_5', mean('pm2_5')), subIndex('pm10', mean('pm10'))));
    airNow = [WORDS[Math.max(0, INDEX.findIndex((x, i) => i && q <= x) - 1)], q];
  } catch { airNow = null; }
  showAir();
}
function showAir() {
  const usual = GP.stations.find((s) => s.name === 'Maninagar') || GP.stations[0];
  if (airNow) $('#air').innerHTML = T('Air today, by forecast model: {0}, about {1} on India\'s index', `<b>${T(airNow[0])}</b>`, airNow[1]);
  else {
    $('#air').innerHTML = `Fine dust averaged <b>${Math.round(usual.pm25)}</b> µg/m³ at ${esc(usual.name)} this past year. The limit is 40.`;
  }
}

function speak() {
  document.documentElement.lang = lang;
  $('#lang').textContent = lang === 'gu' ? 'English' : 'ગુજરાતી';
  $('#lang').lang = lang === 'gu' ? 'en' : 'gu';
}
for (const [from, to] of rekeyed) photosOf(from).then((list) => { if (list.length) { shelf.set(to, list); shelf.delete(from); return keepPhotos(to).then(() => onShelf('readwrite', (o) => o.delete(from))); } }).catch(() => {});
speak();
rank();
setLayer('photo');
wasClose = map.getZoom() >= CLOSE;
route();
drawNames();
air();
// Keep a copy for places with no signal.
if ('serviceWorker' in navigator && !window.claude && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
}
