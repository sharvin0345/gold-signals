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
let lines = [], zones = [], lastSignal = null, timer, run = 0;

async function fetchCandles(src, tf) {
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
  const id = ++run, src = $('src').value, tf = $('tf').value;
  try {
    const all = await fetchCandles(src, tf);
    if (id !== run) return;
    const closed = all.filter(c => c.time + tf * 60 <= Date.now() / 1000);
    const res = analyze(closed);
    series.setData(all.map(c => ({ ...c, time: c.time + MYT })));
    series.setMarkers(res.signals.map(s => ({
      time: s.time + MYT,
      position: s.side === 'BUY' ? 'belowBar' : 'aboveBar',
      shape: s.side === 'BUY' ? 'arrowUp' : 'arrowDown',
      color: s.side === 'BUY' ? '#26a69a' : '#ef5350',
      text: 'QM ' + s.side
    })));
    lines.forEach(l => series.removePriceLine(l));
    lines = res.sr.map(l => series.createPriceLine({ price: l.price, color: '#f0b90b', lineStyle: 2, title: 'S/R x' + l.n }));
    zones = res.zones;
    render(res.signals, all[all.length - 1].close, src + tf);
    $('status').textContent = `Price ${all[all.length - 1].close.toFixed(2)} · updated ${new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuala_Lumpur' })}`;
  } catch (e) {
    if (id !== run) return;
    $('status').textContent = e.message;
  }
  // Twelve Data free tier has a daily cap, so poll slower
  timer = setTimeout(update, src === 'binance' ? 10000 : 120000);
}

function render(signals, price, feed) {
  const fmt = t => new Date(t * 1000).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  $('rows').innerHTML = signals.slice(-15).reverse().map(s =>
    `<tr><td>${fmt(s.time)}</td><td class="${s.side.toLowerCase()}">QM ${s.side}${s.zone ? ' ★' : ''}</td><td>${s.entry.toFixed(2)}</td><td>${s.sl.toFixed(2)}</td><td>${s.tp.toFixed(2)}</td><td>${s.result}</td></tr>`).join('');
  const s = signals[signals.length - 1];
  const done = signals.filter(x => x.result !== 'Open');
  const wins = done.filter(x => x.result === 'TP').length;
  $('latest').textContent = (s && s.result === 'Open' ? `QM ${s.side} @ ${s.entry.toFixed(2)}` : 'No active signal') +
    (done.length ? ` · history ${wins}W/${done.length - wins}L` : '');
  const id = s ? feed + s.time : feed;
  if (lastSignal && lastSignal.startsWith(feed) && id !== lastSignal && s && s.result === 'Open') {
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification(`QM ${s.side} @ ${s.entry.toFixed(2)}`, { body: `SL ${s.sl.toFixed(2)} TP ${s.tp.toFixed(2)}` }); } catch {}
    }
    navigator.vibrate?.(500);
  }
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

$('key').value = store.get('tdkey') || '';
$('key').onchange = () => { store.set('tdkey', $('key').value.trim()); update(); };
$('src').onchange = $('tf').onchange = () => { lastSignal = null; update(); };
$('alerts').onclick = () => 'Notification' in window ? Notification.requestPermission() : alert('Alerts not supported here');
update();
