{
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => n.toLocaleString('en-IN');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = matchMedia('(max-width: 820px)');

/* ---------- what counts as need */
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
const STATUS = { tree: ['To visit', 'Good to plant', 'Not suitable'], air: ['To check', 'Reported', 'Fixed', 'Not a problem'] };
const FOLLOW_UP_DAYS = 7;

/* ---------- pollution sources: what to look for, and who handles it */
const AMC = { name: 'Amdavad Municipal Corporation', how: '<li>Call <b>155303</b></li><li>WhatsApp <b>75678 55303</b></li><li>Email <a href="mailto:ccrs@ahmedabadcity.gov.in">ccrs@ahmedabadcity.gov.in</a></li>' };
const GPCB = { name: 'Gujarat Pollution Control Board', how: '<li>Find your office on <a href="https://gpcb.gujarat.gov.in/webcontroller/page/regional-offices" target="_blank" rel="noopener">the board\'s regional office page</a></li><li>Or file it with a photo in the national Sameer app</li>' };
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
let tab = 'sources', open = null, src = null, openWard = null, shown = 30, layer = 'photo', ranked = [], picking = null;

// A data refresh can nudge an id. Match a followed place to the nearest one within 60 m.
{
  const next = {};
  for (const [key, c] of Object.entries(cases)) {
    const pool = c.type === 'plot' ? site : c.type === 'source' ? source : null;
    let k = key;
    if (pool && !pool.has(c.id)) {
      let best = null, far = 60;
      for (const s of pool.values()) {
        const d = metres(s, c);
        if (d < far && (c.type === 'plot' || s.kind === c.kind)) { far = d; best = s; }
      }
      if (best && !cases[`${c.type}-${best.id}`]) { c.id = best.id; k = `${c.type}-${best.id}`; }
    }
    next[k] = c;
  }
  cases = next;
}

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
const srcTitle = (s) => (s.kind === 'dust' ? `Near ${s.near}` : s.kind === 'dump' ? 'Pirana dump' : `Industry in ${ward.get(s.ward).name}`);
const day = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const lastTouch = (c) => c.chased || c.reported;
const overdue = (c) => c.status === 'Reported' && c.reported && Date.now() - Date.parse(lastTouch(c)) > FOLLOW_UP_DAYS * 864e5;
const many = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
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
    for (const { s, v } of [...list].reverse()) if (s.kind === 'dust') add(s, v, `source-${s.id}`, `${esc(srcTitle(s))}, ${s.ha} ha cleared`);
  } else if (tab === 'trees') {
    for (const { s, v } of [...ranked].sort((a, b) => a.v - b.v)) add(s, v, `plot-${s.id}`, `${esc(title(s))}: need ${Math.round(v)}, ${s.ha} ha`);
  }
  if (tab !== 'wards') for (const [key, c] of Object.entries(cases)) if (tab === 'cases' || c.type === 'own') pin(c).on('click', () => { if (!picking) go(key); }).bindTooltip(`${esc(c.title)}: ${c.status.toLowerCase()}`, { className: 'tip' }).addTo(plots);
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
map.on('click', (e) => {
  if (!picking) return;
  const lat = +e.latlng.lat.toFixed(5), lon = +e.latlng.lng.toFixed(5), id = String(Date.now()), key = `own-${id}`;
  const w = GP.wards.find((x) => inside(lat, lon, x.g));
  const place = { lat, lon, ward: w ? w.name : '', title: `${SOURCE[picking].one}${w ? `, ${w.name}` : ''}` };
  if (moving) { const c = cases[moving], k = moving; Object.assign(c, place); delete c.close; persist(); pick(null); return go(k); }
  cases[key] = { type: 'own', id, kind: picking, status: STATUS.air[0], note: '', seen: [], ...place, added: new Date().toISOString() };
  persist(); pick(null); go(key);
});
let moving = null; // the case whose pin is being moved, if any
function pick(kind, key = null) {
  picking = kind;
  moving = key;
  $('#map').classList.toggle('pick', !!kind);
  $('#hint').hidden = !kind;
  $('#mapwrap').classList.toggle('picking', !!kind);
  if (kind) { $('#hint span').textContent = key ? 'Zoom in, then tap the right spot.' : `Tap where you saw the ${SOURCE[kind].label.toLowerCase()}. You can move the pin later.`; if (narrow.matches) scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' }); }
}
new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('#map'));

function setLayer(k) {
  layer = k;
  for (const n of LAYERS) k === n ? overlays[n].addTo(map) : overlays[n].remove();
  $('#layers').innerHTML = [['photo', 'Photo'], ['heat', 'Heat'], ['shade', 'Shade'], ['people', 'People'], ['air', 'Air']]
    .map(([id, t]) => `<button id="layer-${id}" data-layer="${id}" aria-pressed="${id === k}">${t}</button>`).join('');
  drawLegend();
}
function drawLegend() {
  const f = FACTORS[layer];
  const bar = (stops, ends) => `<i style="background:linear-gradient(90deg,${stops.join()})"></i><div><span>${ends[0]}</span><span>${ends[1]}</span></div>`;
  $('#legend').innerHTML = f ? f.title + bar(f.ramp, f.ends)
    : tab === 'sources' ? 'Newly cleared ground' + bar([shadeOf(35), shadeOf(85)], ['Few people close', 'Many']) + '<span class="key"></span> Industrial area or dump'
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
  return SRC.sources.filter((s) => (S.kind === 'all' || s.kind === S.kind) && (!S.near || s.ward === S.near)).map((s) => ({ s, v: s.v })).sort((a, b) => b.v - a.v || b.s.ha - a.s.ha);
}
const closeText = (s) => { const c = close(s); return [c.schools.length && many(c.schools.length, 'school'), c.hospitals.length && many(c.hospitals.length, 'hospital')].filter(Boolean).join(', ') || 'No mapped school or hospital'; };
const srcItem = ({ s, v }) => `<li><button class="item" data-go="source-${s.id}">${badge(v)}<span><b>${esc(srcTitle(s))}</b><small>${SOURCE[s.kind].one}. ${closeText(s)} within ${NEAR} m</small></span><span class="ha">${num(s.ha)} ha</span></button></li>`;
const wardPick = (id, on) => `<label class="f">Ward<select id="${id}"><option value="0">All wards</option>${[...GP.wards].sort((a, b) => a.name.localeCompare(b.name)).map((w) => `<option value="${w.n}"${w.n === on ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>`;

/** The complaint, written from what the visitor ticked. */
function letter(s, c) {
  const k = SOURCE[s.kind], n = close(s), seen = c?.seen || [], where = s.g ? `${srcTitle(s).replace(/^Near/, 'near')}, ${ward.get(s.ward).name} ward` : c.ward ? `${c.ward} ward` : 'Ahmedabad';
  return [`To: ${k.to.name}`, `Subject: ${k.subject}, ${where}`, '',
    `I am writing about ${k.one === 'Cleared in the past year' ? 'a cleared or construction site' : k.one.toLowerCase()} at this location:`, `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lon}`, '',
    'What we saw on our visit:', ...seen.map((i) => `- ${k.signs[i]}`), ...(c?.note?.trim() ? [`- ${c.note.trim()}`] : []), '',
    ...(n.schools.length || n.hospitals.length ? [`Within ${NEAR} metres there ${n.list.length === 1 ? 'is' : 'are'} ${closeText(s).replace(', ', ' and ')}${n.schools.length ? `, including ${n.schools.slice(0, 2).map((x) => x.n).join(' and ')}` : ''}.`, ''] : []),
    k.rule, '', `${k.ask} Please send us the complaint number and the date of the inspection.`].join('\n');
}
const facts = (o, extra) => KEYS.map((k, i) => `<div class="fact"><p><b>${FACTORS[k].label}</b><span>${extra[k]}</span></p><div class="bar" role="img" aria-label="Higher than ${o.f[i]}% of the city"><i style="width:${o.f[i]}%"></i></div></div>`).join('');
const degrees = (d) => (Math.abs(d) < 0.25 ? 'About the city middle' : `${Math.abs(d).toFixed(1)}°C ${d > 0 ? 'hotter' : 'cooler'} ground than the city middle`);

const sliders = () => `<div class="box"><h3>What matters most?</h3>
  <div class="row" style="margin:10px 0 6px">${Object.keys(PRESETS).map((p) => `<button class="btn${PRESETS[p].join() === S.w.join() ? ' on' : ''}" data-preset="${p}">${p}</button>`).join('')}</div>
  ${KEYS.map((k, i) => `<div class="slide"><label for="w-${k}">${FACTORS[k].label}</label><input type="range" id="w-${k}" data-w="${i}" min="0" max="10" value="${S.w[i]}"><output id="o-${k}">${share(i)}</output></div>`).join('')}</div>`;
const share = (i) => { const t = S.w.reduce((a, b) => a + b, 0); return `${t ? Math.round((S.w[i] / t) * 100) : 0}%`; };

const views = {
  sources() {
    const n = SRC.sources.filter((s) => s.kind === 'dust').length, m = GP.stations.find((x) => x.name === 'Maninagar') || GP.stations[0];
    return `<h2>Find it, visit it, get it fixed</h2>
      <p>Satellite photos show <b>${n} places</b> where ground was cleared in the past year, often for building. Those closest to people and schools come first.</p>
      <div class="box"><h3>Saw burning or smoke yourself?</h3><p class="sm soft">Satellites miss small fires. Put it on the map and write the complaint.</p>
      <div class="row" style="margin-top:10px">${OWN.map((k) => `<button class="btn" data-pick="${k}">${SOURCE[k].label}</button>`).join('')}</div></div>
      <p class="sm soft">Best time to look: after dark. On winter nights fine dust at ${esc(m.name)} is around ${Math.round(Math.max(...m.hour))}, against ${Math.round(Math.min(...m.hour))} in the late afternoon. <button class="link in" data-go="guide">See the hours</button></p>
      <div class="two"><label class="f">Show<select id="kind"><option value="all">Everything</option>${['dust', 'industry', 'dump'].map((k) => `<option value="${k}"${S.kind === k ? ' selected' : ''}>${SOURCE[k].label}</option>`).join('')}</select></label>${wardPick('near', S.near)}</div>
      <h3 id="count"></h3><div id="list"></div>`;
  },
  source() {
    const s = src, k = SOURCE[s.kind], key = s.g ? `source-${s.id}` : `own-${s.id}`, c = cases[key], n = close(s), seen = c?.seen || [];
    const ready = seen.length || c?.note?.trim();
    return `<button class="link" data-go="${s.g ? 'sources' : 'cases'}">Back to ${s.g ? 'all sources' : 'my cases'}</button>
      <div class="row" style="flex-wrap:nowrap">${s.g ? badge(s.v) : ''}<div><h2>${esc(s.g ? srcTitle(s) : c.title)}</h2><p class="soft">${s.g ? `${k.one}. ${num(s.ha)} hectares, ${esc(ward.get(s.ward).name)} ward.` : `Added by you on ${day(c.added)}.`}</p></div></div>
      ${s.kind === 'dust' && s.g ? `<div class="shots"><figure><canvas id="shot-old" width="380" height="300" role="img" aria-label="Satellite photo from last December"></canvas><figcaption>December 2025</figcaption></figure><figure><canvas id="shot-new" width="380" height="300" role="img" aria-label="Satellite photo from this December"></canvas><figcaption>December 2026</figcaption></figure></div>` : ''}
      <div class="row"><a class="btn" href="https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lon}" target="_blank" rel="noopener">Open in Google Maps</a>
      <button class="btn${c ? '' : ' go'}" id="follow">${c ? 'Remove from my cases' : 'Add to my cases'}</button>${s.g ? '' : '<button class="btn" id="movepin">Move the pin</button>'}</div>
      <div class="fact"><h3>Who is close, within ${NEAR} m</h3><p style="display:block">${s.g ? `About ${num(s.ppl)} people. ` : ''}${closeText(s)}.</p>${n.list.length ? `<ul class="plain sm">${n.list.slice(0, 5).map((x) => `<li>${esc(x.n)}, ${x.d < 10 ? 'at the edge' : `${Math.round(x.d / 10) * 10} m`}</li>`).join('')}</ul>` : ''}</div>
      <div class="fact"><h3>What did you see there?</h3><p class="sm soft" style="display:block">${s.g ? 'A photo from space is not proof of pollution. Visit first, then tick what you find.' : 'Tick all that apply.'}</p>
      ${k.signs.map((t, i) => `<label class="check"><input type="checkbox" id="sign-${i}" data-sign="${i}"${seen.includes(i) ? ' checked' : ''}> ${t}</label>`).join('')}
      <label class="f">Anything else, such as the date and time<textarea id="note" rows="2">${esc(c?.note || '')}</textarea></label></div>
      <div class="fact" id="complaint">${complaint(s, c, ready)}</div>
      <div id="tracker">${c ? tracker(c) : ''}</div>
      <p class="sm soft">Location ${s.lat}, ${s.lon}</p>`;
  },
  trees() {
    const mins = [[0.2, 'Any size'], [0.25, '0.25 ha and up'], [0.5, '0.5 ha and up'], [1, '1 ha and up'], [2, '2 ha and up']];
    return `<h2>Where would shade help most?</h2>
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
    const all = Object.entries(cases), due = all.filter(([, c]) => overdue(c)).length;
    if (!all.length) return `<h2>No cases yet</h2><p>A case is a place you are following. Add one from Pollution or Trees, then keep your notes, complaint number and follow-ups here.</p><button class="btn go" data-go="sources">Find a pollution source</button>`;
    const fixed = all.filter(([, c]) => c.status === 'Fixed').length, sent = all.filter(([, c]) => c.reported).length;
    const row = ([key, c]) => `<li><button class="item case" data-go="${key}"><span><b>${esc(c.title)}</b><small>${c.type === 'plot' ? 'Tree plot' : SOURCE[c.kind].one}</small></span><span class="ha${overdue(c) ? ' due' : ''}">${c.status}${overdue(c) ? '<br>Follow up now' : c.status === 'Reported' ? `<br><small>${day(c.reported)}</small>` : ''}</span></button></li>`;
    return `<h2>${due ? `${many(due, 'complaint')} to follow up` : many(all.length, 'case')}</h2>
      <p class="soft">${sent ? `${sent} reported, ${fixed} fixed. ` : ''}Saved in this browser only, so copy the list to share it.</p>
      <div class="row"><button class="btn go" id="copy">Copy list</button>${window.claude ? '' : '<button class="btn" id="csv">Download as CSV</button>'}</div>
      <p class="sm" id="said" role="status"></p>
      <ol class="list">${all.sort((a, b) => overdue(b[1]) - overdue(a[1])).map(row).join('')}</ol>`;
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
    return `<div class="about"><h2>What cuts pollution here</h2>
      <p>Fine dust (PM2.5) released in and around Ahmedabad, by source, and what a small team can do about each.</p>
      ${parts.map(([n, v, t]) => `<div class="fact"><p><b>${n}</b><span>${Math.round((v / all) * 100)}%</span></p><div class="bar"><i style="width:${(v / parts[0][1]) * 100}%"></i></div><p class="sm" style="display:block;margin-top:6px">${t}</p></div>`).join('')}
      <p class="sm soft">2018 estimate for a 50 by 50 km area by <a href="https://urbanemissions.info/india-apna/ahmedabad-india/" target="_blank" rel="noopener">UrbanEmissions</a>. It is the newest one we found.</p>
      <h3>When the air is worst</h3>
      <p>In winter it peaks around ${hour(hi)} and is cleanest around ${hour(lo)}. Look for sources in the evening, and plan children's outdoor time for the afternoon.</p>
      <div class="hours" role="img" aria-label="Average fine dust by hour at ${esc(m.name)}, highest ${Math.round(top)} at ${hour(hi)}, lowest ${Math.round(m.hour[lo])} at ${hour(lo)}">${m.hour.map((v, h) => `<i style="height:${(v / top) * 100}%"${h === hi || h === lo ? ` class="mark" data-v="${Math.round(v)}"` : ''}></i>`).join('')}</div>
      <div class="ticks" aria-hidden="true"><span>Midnight</span><span>6 am</span><span>Noon</span><span>6 pm</span><span>11 pm</span></div>
      <p class="sm soft">Average PM2.5 in µg/m³ by hour, November to February, at the government monitor in ${esc(m.name)}.</p>
      <p>Over the past year ${GP.stations.map((t) => `<b>${esc(t.name)}</b> averaged ${Math.round(t.pm25)} and went over the daily limit of 60 on ${t.over60} of ${t.days} days`).join('. ')}. The yearly limit is 40.</p>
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
function complaint(s, c, ready) {
  const k = SOURCE[s.kind];
  return ready ? `<h3>Your complaint</h3><textarea id="letter" rows="12" readonly aria-label="Complaint text">${esc(letter(s, c))}</textarea>
    <div class="row"><button class="btn go" id="copyletter">Copy complaint</button><span class="sm" id="said" role="status"></span></div>
    <p class="sm" style="display:block;margin-top:10px">Send it to the ${k.to.name}:</p><ul class="plain sm">${k.to.how}</ul>`
    : `<h3>Your complaint</h3><p class="soft" style="display:block">Tick something above and the complaint writes itself here, addressed to the ${k.to.name}.</p>`;
}
const tracker = (c) => `<div class="box"><h3>Follow-up</h3>
  <div class="two" style="margin-top:8px"><label class="f">Status<select id="status">${STATUS.air.map((t) => `<option${t === c.status ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
  <label class="f">Complaint number<input id="ref" value="${esc(c.ref || '')}" autocomplete="off"></label></div>
  <p class="sm" style="margin-top:8px">${overdue(c) ? `<b class="due">Reported ${day(c.reported)}${c.chased ? `, last followed up ${day(c.chased)}` : ''}. Time to call and quote the number.</b><button class="btn" id="chased" style="display:block;margin-top:10px">I followed up today</button>` : c.reported ? `Reported ${day(c.reported)}${c.chased ? `, last followed up ${day(c.chased)}` : ''}. If nothing has changed after ${FOLLOW_UP_DAYS} days, follow up.` : `Set the status to Reported once you send it, and it will show here when a follow-up is due.`}</p></div>`;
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
  $('#count').textContent = n ? many(n, src ? 'place' : 'plot') : 'Nothing matches';
  $('#list').innerHTML = n ? `<ol class="list">${rows.slice(0, shown).map((x) => (src ? srcItem(x) : item(x))).join('')}</ol>${n > shown ? '<button class="btn" id="more" style="margin-top:14px">Show more</button>' : ''}`
    : src ? '<p>Try all wards, or show everything.</p>' : `<p>Try a smaller plot size${S.ward ? ', or all wards' : ''}.${S.farm ? '' : ' Turning on likely farmland adds more ground.'}</p>`;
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
  const kind = src ? 'source' : open ? 'plot' : tab === 'wards' && openWard ? 'ward' : tab, n = Object.keys(cases).length;
  const on = tab === 'wards' ? 'trees' : tab;
  $('#tabs').innerHTML = [['sources', 'Pollution'], ['trees', 'Trees'], ['cases', `My cases${n ? ` (${n})` : ''}`], ['guide', 'Guide']]
    .map(([id, t]) => `<button id="tab-${id}" data-go="${id}" aria-current="${id === on}">${t}</button>`).join('');
  $('#view').innerHTML = views[kind]();
  fillList();
  drawLegend();
  if (kind === 'source' && src.kind === 'dust' && src.g) shots(src);
}

/* ---------- moving around: the address keeps the open plot or ward, so it can be shared */
const go = (h) => { if (location.hash === `#${h}`) route(); else location.hash = h; };
let listTop = 0;
function route() {
  const h = location.hash.slice(1), [, type, id] = h.match(/^(plot|ward|source|own)-(\d+)$/) || [];
  const scroller = narrow.matches ? document.scrollingElement : $('#view');
  const wasList = !open && !src && !openWard ? tab : null, wasTop = scroller.scrollTop, from = tab;
  open = type === 'plot' ? site.get(id) || null : null;
  src = type === 'source' ? source.get(id) || null : type === 'own' ? cases[h] || null : null;
  openWard = type === 'ward' && ward.has(+id) ? +id : null;
  tab = open ? 'trees' : src ? (src.g ? 'sources' : 'cases') : openWard ? 'wards' : views[h] && !['source', 'plot', 'ward'].includes(h) ? h : 'sources';
  if (wasList && (open || src || openWard)) listTop = wasTop;
  if (from !== tab) shown = 30;
  if (picking) pick(null);
  render();
  drawPlots(); drawWards(); drawFocus();
  const at = open || src;
  if (at) move(() => (at.ha > 20 ? map.fitBounds(L.latLngBounds(at.g.flat()), { padding: [30, 30], animate: !calm }) : map.setView([at.lat, at.lon], Math.max(map.getZoom(), 15.5), { animate: !calm })));
  else if (openWard) move(() => map.fitBounds(L.latLngBounds(ward.get(openWard).g.flat()), { padding: [30, 30], animate: !calm }));
  else if (from !== tab) move(() => map.fitBounds(cityBox, { padding: [6, 6], animate: !calm }));
  scroller.scrollTop = !at && !openWard && !wasList && from === tab ? listTop : 0;
  if (h) $('#view').focus({ preventScroll: true });
}
addEventListener('hashchange', route);

/* ---------- shortlist */
const persist = () => store.set('greenpulse.cases', cases);
function table(sep) {
  const cell = (x) => { let t = String(x).replace(/[\t\r\n]+/g, ' '); if (/^[=+@-]/.test(t) && Number.isNaN(Number(t))) t = `'${t}`; return sep === ',' ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ['Place', 'Type', 'Ward', 'Hectares', 'Status', 'Reported on', 'Complaint number', 'What was seen', 'Notes', 'Latitude', 'Longitude', 'Map link'];
  const rows = Object.values(cases).map((c) => {
    const s = c.type === 'plot' ? site.get(c.id) : source.get(c.id);
    return [c.title, c.type === 'plot' ? 'Tree plot' : SOURCE[c.kind].one, s ? ward.get(s.ward).name : c.ward || '', s ? s.ha : '', c.status, c.reported ? day(c.reported) : '', c.ref || '',
      (c.seen || []).map((i) => SOURCE[c.kind].signs[i]).join('; '), c.note || '', c.lat, c.lon, `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lon}`];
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
    if (cases[key]) { delete cases[key]; persist(); if (src && !src.g) return go('cases'); } else follow();
    render(); drawPlots(); $('#follow').focus({ preventScroll: true });
  } else if (b.id === 'copyletter') {
    const say = (t) => { $('#said').textContent = t; };
    try { await navigator.clipboard.writeText($('#letter').value); say('Copied'); } catch { $('#letter').select(); say('Press copy on the selected text.'); }
  } else if (b.id === 'copy') {
    try { await navigator.clipboard.writeText(table('\t')); $('#said').textContent = 'Copied. Paste it into a sheet or a message.'; }
    catch { $('#said').textContent = 'This browser blocked copying.'; }
  } else if (b.id === 'csv') {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(['\ufeff' + table(',')], { type: 'text/csv' })), download: 'greenpulse-cases.csv' });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
});
const keyNow = () => (open ? `plot-${open.id}` : src.g ? `source-${src.id}` : `own-${src.id}`);
/** Start following the open place, unless it is followed already. */
function follow() {
  const key = keyNow(), o = open || src;
  return (cases[key] ??= { type: open ? 'plot' : 'source', id: o.id, kind: o.kind, status: (open ? STATUS.tree : STATUS.air)[0], note: '', seen: [], lat: o.lat, lon: o.lon, title: open ? title(open) : srcTitle(src), added: new Date().toISOString() });
}
function showComplaint() { const c = cases[keyNow()]; $('#complaint').innerHTML = complaint(src, c, c && (c.seen.length || c.note.trim())); if (!$('#status')) { $('#tracker').innerHTML = tracker(c); $('#follow').textContent = 'Remove from my cases'; } }
addEventListener('keydown', (e) => { if (e.key === 'Escape' && picking) pick(null); });
let tick = 0;
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.w) {
    S.w[+t.dataset.w] = +t.value;
    if (!S.w.some((x) => x > 0)) { S.w[+t.dataset.w] = 1; t.value = 1; } // something has to count
    cancelAnimationFrame(tick); tick = requestAnimationFrame(refresh);
  } else if (t.id === 'note') { // writing a note starts a case; the rest of the page catches up on change
    follow().note = t.value; persist(); if (src) showComplaint();
  } else if (t.id === 'ref') { follow().ref = t.value; persist(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  const again = (id) => { render(); drawPlots(); $(id)?.focus({ preventScroll: true }); };
  if (t.id === 'status') {
    const c = follow();
    c.status = t.value;
    if (t.value === 'Reported') { c.reported = new Date().toISOString(); delete c.chased; }
    else if (t.value === 'To check') { delete c.reported; delete c.chased; }
    persist(); again('#status');
  } else if (t.dataset.sign) {
    const c = follow(), i = +t.dataset.sign;
    c.seen = t.checked ? [...new Set([...c.seen, i])].sort() : c.seen.filter((x) => x !== i);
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
async function air() {
  const usual = GP.stations.find((s) => s.name === 'Maninagar') || GP.stations[0];
  try {
    const r = await fetch('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=23.03&longitude=72.58&current=pm2_5&hourly=pm2_5,pm10&past_hours=24&forecast_hours=0&timezone=Asia%2FKolkata', { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    const mean = (k) => { const v = d.hourly[k].filter(Number.isFinite); if (v.length < 16) throw new Error('too few hours'); return v.reduce((a, b) => a + b, 0) / v.length; };
    const q = Math.round(Math.max(subIndex('pm2_5', mean('pm2_5')), subIndex('pm10', mean('pm10'))));
    $('#air').innerHTML = `Air today, by forecast model: <b>${WORDS[Math.max(0, INDEX.findIndex((x, i) => i && q <= x) - 1)]}</b>, about ${q} on India's index`;
  } catch {
    $('#air').innerHTML = `Fine dust averaged <b>${Math.round(usual.pm25)}</b> µg/m³ at ${esc(usual.name)} this past year. The limit is 40.`;
  }
}

rank();
setLayer('photo');
wasClose = map.getZoom() >= CLOSE;
route();
drawNames();
air();
}
