// Replacement for the weak "canvas edit · before & after" beat (208.0–222.6 s of the 8:08 edit).
// Before = the original source-footage end frame; after = the client's final end card (media/end, from 22.9 s).
// Highlights follow the edit's existing card times so the voice-over stays in sync.
const FIX_LEN = 14.6, CARD_T = [3.07, 4.10, 5.17], CAPTION_T = 10.9;
const PL = [98, 204, 836, 470.25], PR = [979, 204, 836, 470.25];

const ENDC = { cache: new Map() };
const endIdx = lt => Math.max(1, Math.min(213, Math.round(lt * 30) + 1));
function endLoad(lt) {
  const i = endIdx(lt);
  if (ENDC.cache.has(i)) return ENDC.cache.get(i).p;
  const img = new Image(), p = new Promise(r => { img.onload = r; img.onerror = r; });
  img.src = `media/end/${String(i).padStart(4, '0')}.jpg`;
  ENDC.cache.set(i, { img, p });
  if (ENDC.cache.size > 60) ENDC.cache.delete(ENDC.cache.keys().next().value);
  return p;
}
window.prepareFrame = t => endLoad(t);

function panel(ctx, r, draw, stroke) {
  ctx.save(); ctx.shadowColor = 'rgba(40,30,70,0.16)'; ctx.shadowBlur = 50; ctx.shadowOffsetY = 20;
  rrect(ctx, r[0], r[1], r[2], r[3], 18); ctx.fillStyle = '#fff'; ctx.fill(); ctx.shadowColor = 'transparent'; ctx.clip();
  draw(); ctx.restore();
  rrect(ctx, r[0], r[1], r[2], r[3], 18); ctx.strokeStyle = stroke; ctx.lineWidth = 3; ctx.stroke();
}
const px = (r, x) => mapX(r, x), py = (r, y) => mapY(r, y);
function hiBox(ctx, r, x0, y0, x1, y1, col, k, dashed) {
  if (k <= 0) return;
  withA(ctx, k, () => {
    ctx.strokeStyle = col; ctx.lineWidth = 3.5; if (dashed) ctx.setLineDash([10, 7]);
    rrect(ctx, px(r, x0), py(r, y0), px(r, x1) - px(r, x0), py(r, y1) - py(r, y0), 10); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = rgba(col, 0.08); ctx.fill();
  });
}
function gap(ctx, r, x, y0, y1, col, k) {
  if (k <= 0) return;
  withA(ctx, k, () => { const X = px(r, x); arrowLine(ctx, X, py(r, y0), X, py(r, y1), 1, col, 3); arrowLine(ctx, X, py(r, y1), X, py(r, y0), 1, col, 3); });
}
function tag(ctx, r, s, col, k) {
  if (k <= 0) return;
  withA(ctx, k, () => pill(ctx, r[0] + r[2] / 2, r[1] + r[3] + 44 + (1 - k) * 10, s, { size: 24, align: 'center', fill: '#ffffff', stroke: rgba(col, 0.6), dot: col, color: C.ink }));
}

// layer: 'all' (composite), or 'bg' / 'panels' / 'notes' for the editable hand-off (transparent layers)
function drawFix(ctx, t, layer = 'all') {
  const L = n => layer === 'all' || layer === n;
  if (L('bg')) bg(ctx, 208 + t);
  if (layer === 'bg') { vignette(ctx); return; }
  if (L('notes')) kicker(ctx, 'Before & after', t, 0.05, { y: 108 });
  const lk = A(t, 0, 0.7, E.expo), rk = A(t, 0.12, 0.7, E.expo);
  // panels
  withA(ctx, lk, () => {
    const r = [PL[0] - (1 - lk) * 120, PL[1], PL[2], PL[3]];
    if (L('panels')) frameInto(ctx, 1, r[0], r[1], r[2], r[3], c => drawPromoBasic(c), { stroke: rgba(C.amber, 0.9) });
    if (L('notes')) pill(ctx, r[0], r[1] - 40, 'ORIGINAL', { size: 22, fill: '#ffffff', dot: C.amber });
  });
  withA(ctx, rk, () => {
    const r = [PR[0] + (1 - rk) * 120, PR[1], PR[2], PR[3]];
    const e = ENDC.cache.get(endIdx(t));
    if (L('panels')) panel(ctx, r, () => { if (e && e.img.complete && e.img.naturalWidth) ctx.drawImage(e.img, r[0], r[1], r[2], r[3]); }, rgba(C.lime, 0.95));
    if (L('notes')) pill(ctx, r[0], r[1] - 40, 'FINAL', { size: 22, fill: '#ffffff', dot: C.lime });
  });
  if (!L('notes')) return;
  const off = 1 - A(t, CAPTION_T - 0.4, 0.4);
  const k1 = win(t, CARD_T[0], CARD_T[1], 0.35, 0.25) * off, k2 = win(t, CARD_T[1], CARD_T[2], 0.35, 0.25) * off, k3 = A(t, CARD_T[2], 0.35) * off;
  // 1 hierarchy
  hiBox(ctx, PL, 95, 300, 790, 525, C.amber, k1, true); tag(ctx, PL, 'Headline barely stands out', C.amber, k1);
  hiBox(ctx, PR, 650, 145, 1330, 330, C.lime, k1); hiBox(ctx, PR, 520, 425, 1065, 660, C.lime, k1 * A(t, CARD_T[0] + 0.25, 0.3));
  tag(ctx, PR, 'Big headline → big number → button', C.lime, k1);
  // 2 breathing room
  gap(ctx, PL, 380, 522, 588, C.red, k2); gap(ctx, PL, 225, 742, 798, C.red, k2); tag(ctx, PL, 'Cramped, crowded layout', C.red, k2);
  gap(ctx, PR, 1180, 330, 430, C.lime, k2); gap(ctx, PR, 1180, 660, 795, C.lime, k2); tag(ctx, PR, 'Room to breathe', C.lime, k2);
  // 3 focus
  [[72, 112], [72, 372], [72, 665], [72, 835], [915, 300]].forEach(([x, y], i) => {
    const k = A(t, CARD_T[2] + i * 0.12, 0.35, E.back) * off; if (k <= 0) return;
    at(ctx, px(PL, x), py(PL, y), k, () => { ctx.beginPath(); ctx.arc(0, 0, 17, 0, 7); ctx.fillStyle = C.pink; ctx.fill(); txt(ctx, String(i + 1), 0, 7, { size: 18, weight: 800, fam: BODY, color: '#fff', align: 'center' }); });
  });
  tag(ctx, PL, '5 things compete for attention', C.pink, k3);
  if (k3 > 0) withA(ctx, k3, () => {
    const pk = A(t, CARD_T[2] + 0.2, 0.9, E.inOut), X = px(PR, 1127), y0 = py(PR, 335), y1 = py(PR, 790);
    arrowLine(ctx, X, y0, X, lerp(y0, y1, pk), 1, C.lime, 4);
    [335, 545, 790].forEach((y, i) => { if (pk >= i / 2) { ctx.beginPath(); ctx.arc(X, py(PR, y), 7, 0, 7); ctx.fillStyle = C.lime; ctx.fill(); } });
  });
  tag(ctx, PR, 'One clear path to the button', C.lime, k3);
  // cards
  [['Clearer hierarchy', 98], ['More breathing room', 688], ['Stronger focus on product', 1278]].forEach(([s, x], i) => {
    const k = A(t, CARD_T[i], 0.6, E.expo); if (k <= 0) return;
    const active = i === 2 ? k3 : [k1, k2][i];
    withA(ctx, k, () => {
      const y = 790 + (1 - k) * 20;
      card(ctx, x, y, 537, 101, { fill: rgba(C.lime, 0.06 + 0.08 * active), stroke: rgba(C.lime, 0.3 + 0.5 * active), r: 18, shadow: false, lw: 1.5 + 1.5 * active });
      txt(ctx, String(i + 1), x + 30, y + 64, { size: 36, weight: 800, fam: MONO, color: C.lime });
      txt(ctx, s, x + 78, y + 62, { size: 30, weight: 650, fam: BODY });
    });
  });
  // closing line, as in the edit
  const ck = A(t, CAPTION_T, 0.5);
  withA(ctx, ck, () => pill(ctx, W / 2, 955, 'AI gives the first draft — you control the details', { size: 26, align: 'center', fill: rgba(C.lime, 0.1), stroke: rgba(C.lime, 0.5) }));
  if (layer === 'all') vignette(ctx);
}
