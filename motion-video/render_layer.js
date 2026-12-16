// Renders one layer of fix.html as a transparent ProRes 4444 .mov (or opaque for 'bg').
// usage: node render_layer.js <layer> <out.mov> <seconds> [workers]
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const { spawn } = require('child_process');
const path = require('path'), fs = require('fs');
const [layer, out, secS, wS] = process.argv.slice(2);
const fps = 30, total = Math.round(+secS * fps), workers = +(wS || 4);
async function chunk(i, f0, f1, file) {
  const b = await chromium.launch({ args: ['--allow-file-access-from-files'] });
  const pg = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  pg.on('pageerror', e => console.log('ERR', e.message));
  await pg.goto('file://' + path.resolve('fix.html')); await pg.evaluate(() => window.ready);
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
    '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', layer === 'bg' ? 'yuv444p10le' : 'yuva444p10le', '-vendor', 'apl0', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let f = f0; f < f1; f++) {
    const b64 = await pg.evaluate(async ([t, L]) => { await window.prepareFrame(t); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.clearRect(0, 0, 1920, 1080); drawFix(ctx, t, L); return cv.toDataURL('image/png').split(',')[1]; }, [f / fps, layer]);
    const buf = Buffer.from(b64, 'base64'); if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r)); await b.close();
}
(async () => {
  const per = Math.ceil(total / workers), files = [], jobs = [];
  for (let i = 0; i < workers; i++) { const f0 = i * per, f1 = Math.min(total, f0 + per); if (f0 >= f1) break; const f = `${out}.part${i}.mov`; files.push(f); jobs.push(chunk(i, f0, f1, f)); }
  await Promise.all(jobs);
  fs.writeFileSync(`${out}.txt`, files.map(f => `file '${path.resolve(f)}'`).join('\n'));
  await new Promise(r => spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', `${out}.txt`, '-c', 'copy', out], { stdio: 'inherit' }).on('close', r));
  files.forEach(f => fs.unlinkSync(f)); fs.unlinkSync(`${out}.txt`); console.log('done', out);
})();
