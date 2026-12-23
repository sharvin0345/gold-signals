// Pure logic. Candles: {time, open, high, low, close}, closed candles only.
const PIVOT = 3, RR = 2, MAX_WAIT = 60;

function analyze(c) {
  const atr = [], zones = [], pivots = [], signals = [], setups = [];
  let a = 0;
  for (let i = 0; i < c.length; i++) {
    const x = c[i], pc = i ? c[i - 1].close : x.open;
    const tr = Math.max(x.high - x.low, Math.abs(x.high - pc), Math.abs(x.low - pc));
    a = i < 14 ? (a * i + tr) / (i + 1) : (a * 13 + tr) / 14;
    atr.push(a);

    // open trades: SL checked first (conservative)
    for (const s of signals) {
      if (s.result !== 'Open') continue;
      const buy = s.side === 'BUY';
      if (buy ? x.low <= s.sl : x.high >= s.sl) s.result = 'SL';
      else if (buy ? x.high >= s.tp : x.low <= s.tp) s.result = 'TP';
    }

    // supply / demand: base candle before an impulse
    for (let z = zones.length - 1; z >= 0; z--) {
      if (zones[z].type === 'D' ? x.close < zones[z].lo : x.close > zones[z].hi) zones.splice(z, 1);
    }
    if (i > 14 && Math.abs(x.close - x.open) > 1.5 * a) {
      const up = x.close > x.open, b = c[i - 1];
      if (Math.abs(b.close - b.open) < a && !zones.some(z => b.low <= z.hi && b.high >= z.lo))
        zones.push({ type: up ? 'D' : 'S', lo: b.low, hi: b.high, time: b.time });
    }

    // QM entry: retest of left shoulder with rejection
    for (let k = setups.length - 1; k >= 0; k--) {
      const q = setups[k], sell = q.side === 'SELL';
      if (i - q.start > MAX_WAIT || (sell ? x.high > q.head : x.low < q.head)) { setups.splice(k, 1); continue; }
      const touched = sell ? x.high >= q.level : x.low <= q.level;
      if (!touched) continue;
      const rejected = sell ? x.close < q.level && x.close < x.open : x.close > q.level && x.close > x.open;
      if (rejected) {
        const sl = sell ? q.head + 0.2 * a : q.head - 0.2 * a;
        const tp = x.close + (x.close - sl) * RR;
        const zone = zones.some(z => z.type === (sell ? 'S' : 'D') && x.high >= z.lo && x.low <= z.hi);
        signals.push({ time: x.time, side: q.side, entry: x.close, sl, tp, zone, result: 'Open' });
      }
      setups.splice(k, 1); // first touch only
    }

    // pivot confirmed PIVOT bars later (no repaint)
    const p = i - PIVOT;
    if (p < PIVOT) continue;
    const win = c.slice(p - PIVOT, i + 1);
    for (const type of ['H', 'L']) {
      const price = type === 'H' ? c[p].high : c[p].low;
      if (!win.every(w => type === 'H' ? w.high <= price : w.low >= price)) continue;
      const last = pivots[pivots.length - 1];
      if (last && last.type === type) {
        if (type === 'H' ? price > last.price : price < last.price) Object.assign(last, { price, i: p, used: false });
      } else pivots.push({ type, price, i: p });
    }

    // QM structure: break of structure by close after a higher high / lower low
    if (pivots.length >= 3) {
      const [ls, neck, head] = pivots.slice(-3);
      const sell = head.type === 'H' && head.price > ls.price && x.close < neck.price;
      const buy = head.type === 'L' && head.price < ls.price && x.close > neck.price;
      if ((sell || buy) && !head.used) {
        head.used = true;
        setups.push({ side: sell ? 'SELL' : 'BUY', level: ls.price, head: head.price, start: i });
      }
    }
  }

  // support / resistance: clustered pivots with 2+ touches
  const groups = [];
  for (const p of pivots.slice(-40)) {
    const g = groups.find(g => Math.abs(g.price - p.price) < 0.5 * a);
    if (g) { g.price = (g.price * g.n + p.price) / (g.n + 1); g.n++; }
    else groups.push({ price: p.price, n: 1 });
  }
  const price = c.length ? c[c.length - 1].close : 0;
  const sr = groups.filter(g => g.n >= 2).sort((m, n) => Math.abs(m.price - price) - Math.abs(n.price - price)).slice(0, 6);
  return { zones: zones.slice(-6), sr, signals, setups };
}

if (typeof module !== 'undefined') module.exports = { analyze };
