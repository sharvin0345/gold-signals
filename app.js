const $ = id => document.getElementById(id);
const MYT = 8 * 3600;
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }
};
const chart = LightweightCharts.createChart($('chart'), {
  autoSize: true,
  layout: { background: { color: '#0e1117' }, textColor: '#ccc' },
  grid: { vertLines: { color: '#1b2029' }, horzLines: { color: '#1b2029' } },
  timeScale: { timeVisible: true }
});
const series = chart.addCandlestickSeries();
let lines = [], zones = [], lastSignal = null, timer, run = 0, audio, tf = store.get('tf') || '5';

async function fetchCandles(src, frame) {
  if (src === 'binance') {
    const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=${tf === '60' ? '1h' : tf + 'm'}&limit=1000`);
    if (!r.ok) throw new Error('Binance ' + r.status);
    return (await r.json()).map(k => ({ time: k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4] }));
  }
  const key = $('key').value.trim();
  if (!key) throw new Error('Paste your Twelve Data API key');
  const r = await fetch(`https://api.twelvedata.com/time_series?symbol=XAU/USD&interval=${tf === '60' ? '1h' : tf + 'min'}&outputsize=1000&timezone=UTC&apikey=${encodeURIComponent(key)}`);
  const j = await r.json();
  if (!j.values) throw new Error(j.message || 'Twelve Data error');
  return j.values.reverse().map(v => ({
    time: Date.parse(v.datetime.replace(' ', 'T') + 'Z') / 1000,
    open: +v.open, high: +v.high, low: +v.low, close: +v.close
  }));
}

async function update() {
  clearTimeout(timer);
  const id = ++run, src = $('src').value, frame = tf;
  try {
    const all = await fetchCandles(src, frame);
    if (id !== run) return;
    const closed = all.filter(c => c.time + frame * 60 <= Date.now() / 1000);
    const res = analyze(closed, $('mode').value);
    series.setData(all.map(c => ({ ...c, time: c.time + MYT })));
    series.setMarkers(res.signals.map(s => ({
      time: s.time + MYT,
      position: s.side === 'BUY' ? 'belowBar' : 'aboveBar',
      shape: s.side === 'BUY' ? 'arrowUp' : 'arrowDown',
      color: s.side === 'BUY' ? '#26a69a' : '#ef5350',
      text: s.kind + ' ' + s.side
    })));
    lines.forEach(l => series.removePriceLine(l));
    lines = res.sr.map(l => series.createPriceLine({ price: l.price, color: '#f0b90b', lineStyle: 2, title: 'S/R x' + l.n }));
    zones = res.zones;
    render(res.signals, src + frame);
    header(all);
    $('status').textContent = `Updated ${new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuala_Lumpur' })} MYT`;
  } catch (e) {
    if (id !== run) return;
    $('status').textContent = e.message;
  }
  // Twelve Data free tier has a daily cap, so poll slower
  timer = setTimeout(update, src === 'binance' ? 10000 : 120000);
}

function header(all) {
  const last = all[all.length - 1].close;
  // change over the last 24h of candle time
  const ref = all.find(c => c.time >= all[all.length - 1].time - 86400) || all[0];
  const pct = (last / ref.open - 1) * 100;
  $('price').textContent = last.toFixed(2);
  $('change').textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}% 24h`;
  $('change').className = pct >= 0 ? 'BUY' : 'SELL';
}

function beep() {
  if (!audio) return;
  const o = audio.createOscillator();
  o.frequency.value = 880;
  o.connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + 0.6);
}

function render(signals, feed) {
  const fmt = t => new Date(t * 1000).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const levels = s => `<div class="levels"><div><span>Entry</span>${s.entry.toFixed(2)}</div><div><span>Stop loss</span>${s.sl.toFixed(2)}</div><div><span>Take profit</span>${s.tp.toFixed(2)}</div></div>`;
  const s = signals[signals.length - 1];
  $('latest').innerHTML = s && s.result === 'Open'
    ? `<div class="big ${s.side}">${s.kind} ${s.side}${s.zone ? ' ★' : ''}</div><small>${fmt(s.time)}</small>${levels(s)}`
    : '<div class="big">No active signal</div><small>Waiting for a setup.</small>';
  $('rows').innerHTML = signals.slice(-10).reverse().map(x =>
    `<div class="card sig"><div class="top"><b class="${x.side}">${x.kind} ${x.side}${x.zone ? ' ★' : ''}</b><span class="tag">${x.result}</span></div><small>${fmt(x.time)}</small>${levels(x)}</div>`).join('') || '<p>No signals yet.</p>';
  const done = signals.filter(x => x.result !== 'Open');
  const wins = done.filter(x => x.result === 'TP').length;
  $('wins').textContent = wins;
  $('losses').textContent = done.length - wins;
  $('rate').textContent = done.length ? Math.round(wins / done.length * 100) + '%' : '—';
  const id = s ? feed + s.time : feed;
  if (lastSignal && lastSignal.startsWith(feed) && id !== lastSignal && s && s.result === 'Open') beep();
  lastSignal = id;
}

function drawZones() {
  document.querySelectorAll('.zone').forEach(e => e.remove());
  const width = chart.timeScale().width();
  for (const z of zones) {
    const top = series.priceToCoordinate(z.hi), bottom = series.priceToCoordinate(z.lo);
    if (top === null || bottom === null) continue;
    const d = document.createElement('div');
    d.className = 'zone ' + z.type;
    d.textContent = z.type === 'S' ? 'Supply' : 'Demand';
    Object.assign(d.style, { top: top + 'px', height: Math.max(2, bottom - top) + 'px', width: width + 'px' });
    $('wrap').appendChild(d);
  }
}
setInterval(drawZones, 200);

function setSymbol() {
  $('symbol').textContent = $('src').value === 'twelve' ? 'XAU/USD' : 'PAXG/USDT';
}
function markTf() {
  for (const b of $('tf').children) b.classList.toggle('on', b.dataset.v === tf);
}
function loadTradingView() {
  if ($('tv').childElementCount) return;
  const s = document.createElement('script');
  s.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
  s.async = true;
  s.textContent = JSON.stringify({ symbol: 'OANDA:XAUUSD', interval: tf, timezone: 'Asia/Kuala_Lumpur', theme: 'dark', autosize: true, allow_symbol_change: true });
  $('tv').appendChild(s);
}

document.querySelector('nav').onclick = e => {
  const view = e.target.dataset.view;
  if (!view) return;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b === e.target));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === view));
  if (view === 'tvview') loadTradingView();
};
$('tf').onclick = e => {
  if (!e.target.dataset.v) return;
  tf = e.target.dataset.v;
  store.set('tf', tf);
  lastSignal = null;
  markTf();
  update();
};
$('key').value = store.get('tdkey') || '';
$('key').onchange = () => { store.set('tdkey', $('key').value.trim()); update(); };
$('src').value = store.get('src') || 'binance';
$('src').onchange = () => { store.set('src', $('src').value); lastSignal = null; setSymbol(); update(); };
$('mode').value = store.get('mode') || 'all';
$('mode').onchange = () => { store.set('mode', $('mode').value); lastSignal = null; update(); };
$('sound').onclick = () => {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  beep();
  $('sound').textContent = 'Sound alerts on';
};
// iOS pauses timers in the background: refresh on return
document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
setSymbol();
markTf();
update();
