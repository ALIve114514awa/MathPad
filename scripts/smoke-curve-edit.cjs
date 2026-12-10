const { pause, until, createLogger, prepareOfflineWindow, clickFloatingBall, loadApp, analysisText, integrationTimeout } = require('./lib/smoke.cjs');
const { app } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const report = path.join(os.tmpdir(), 'MathPad-curve-edit-smoke.log');
fs.writeFileSync(report, 'Math Pad formula editing checks\n');
const log = createLogger(report);
app.setName('MathPad curve editing verification');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'MathPad-edit-profile-')));
const guard = setTimeout(() => { log('FAIL timeout'); app.exit(1); }, integrationTimeout(120000));
app.on('browser-window-created', (_, win) => {
  if (win.getTitle() === 'Math Pad · 悬浮球') return;
  prepareOfflineWindow(win);
  win.webContents.once('did-finish-load', () => verify(win).then(() => { clearTimeout(guard); log('ALL CHECKS PASSED'); app.exit(0); }).catch(async error => {
    clearTimeout(guard); log('FAIL', error.message, error.stack);
    try { fs.writeFileSync(path.join(os.tmpdir(), 'MathPad-edit-failure.png'), (await win.webContents.capturePage()).toPNG()); } catch {}
    app.exit(1);
  }));
});

async function verify(win) {
  await clickFloatingBall();
  const js = code => win.webContents.executeJavaScript(code);
  const click = id => js(`document.getElementById(${JSON.stringify(id)}).click()`);
  async function wait(code, label, timeout = 15000) {
    const end = Date.now() + timeout;
    do { if (await js(code)) return; await pause(60); } while (Date.now() < end);
    throw new Error(label + ': ' + await js("document.querySelector('#formula-error').textContent"));
  }
  async function fill(formula) {
    await js(`(() => { const field=document.querySelector('#formula-text'); field.value=${JSON.stringify(formula)}; field.dispatchEvent(new Event('input')); })()`);
  }
  async function add(formula) {
    await click('open-formula'); await fill(formula); await click('submit-formula');
    await wait("!document.querySelector('#formula-dialog').open", 'Could not add ' + formula);
  }
  const select = positions => js(`Array.from(document.querySelectorAll('.curve-row input')).forEach((input,index)=>{if(input.checked!==${JSON.stringify(positions)}.includes(index)) input.click();})`);
  const results = () => analysisText(win);
  const rowName = index => js(`document.querySelectorAll('.curve-row')[${index}].dataset.name`);
  const objectType = name => js(`window.ggbApplet.getObjectType(${JSON.stringify(name)})`);
  const recognize = math => js(`import('/mathml.mjs').then(({readMathML})=>readMathML(${JSON.stringify(math)}))`);
  async function redCrossingsAt(ordinate) {
    const { view, rect } = await js(`(() => {
      const bounds = document.querySelector('#graph').getBoundingClientRect();
      const raw = window.ggbApplet.getViewProperties(1);
      return {
        view: typeof raw === 'string' ? JSON.parse(raw) : raw,
        rect: { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width), height: Math.round(bounds.height) }
      };
    })()`);
    const image = await win.webContents.capturePage(rect);
    const { width, height } = image.getSize();
    const pixels = image.toBitmap();
    const row = Math.round((view.height - (ordinate - view.yMin) / view.invYscale) * height / view.height);
    if (!width || row < 0 || row >= height) throw new Error('Could not sample the graph at the requested ordinate');
    const crossings = [];
    let start = -1;
    for (let i = 0; i <= width; i++) {
      const offset = 4 * (row * width + i);
      const a = pixels[offset], b = pixels[offset + 2];
      const red = i < width && Math.max(a, b) > 180 && Math.min(a, b) < 110 && pixels[offset + 1] < 120;
      if (red && start < 0) start = i;
      if (!red && start >= 0) {
        crossings.push(view.xMin + (i + start - 1) / 2 * view.width * view.invXscale / width);
        start = -1;
      }
    }
    return crossings;
  }
  async function edit(index, formula) {
    await js(`document.querySelectorAll('.curve-row')[${index}].querySelector('[data-edit]').click()`);
    await fill(formula); await click('submit-formula');
    await wait("!document.querySelector('#formula-dialog').open", 'Could not save edit ' + formula);
  }
  await wait("document.querySelector('#graph-state').dataset.state==='ready'", 'Graph did not start', 60000);
  const recognized = await recognize('<math><mfrac><mn>2</mn><msup><mi>x</mi><mn>2</mn></msup></mfrac><mo>+</mo><mfrac><mn>4</mn><msup><mi>y</mi><mn>2</mn></msup></mfrac><mo>=</mo><mn>3</mn></math>');
  assert.equal(recognized, '((2)/((x)^(2)))+((4)/((y)^(2)))=3');
  for (const [index, formula] of [recognized, 'x^4+y^4=1', 'sqrt(x+y)=x-y', 'ln(x-y)=0'].entries()) {
    await add(formula);
    assert.equal(await objectType(await rowName(index)), 'implicitpoly', formula);
  }
  await select([0, 1]);
  assert.equal(await js("document.querySelector('#intersect').disabled"), true);
  const quartic = await rowName(1);
  await js("document.querySelectorAll('.curve-row')[1].querySelector('[data-visibility]').click()");
  await edit(1, 'x^4+y^4=2');
  const editedQuartic = await rowName(1);
  assert.equal(await objectType(editedQuartic), 'implicitpoly');
  assert.equal(await js(`window.ggbApplet.exists(${JSON.stringify(quartic)})`), false);
  assert.equal(await js(`window.ggbApplet.getVisible(${JSON.stringify(editedQuartic)})`), false);
  await click('clear-all');
  log('GENERAL IMPLICIT EQUATIONS PLOT ONCE AND RETAIN EDITING, VISIBILITY AND ANALYSIS AVAILABILITY');

  const handwrittenTangent = await recognize('<math><mi>tan</mi><mo>(</mo><msup><mi>x</mi><mn>2</mn></msup><mo>+</mo><msup><mi>y</mi><mn>2</mn></msup><mo>)</mo><mo>=</mo><mn>1</mn></math>');
  assert.equal(handwrittenTangent, 'tan((x)^(2)+(y)^(2))=1');
  await add(handwrittenTangent);
  const tangent = await rowName(0);
  assert.equal(await objectType(tangent), 'implicitpoly');
  await js(`window.ggbApplet.setColor(${JSON.stringify(tangent)}, 255, 0, 0)`);
  for (const [radius, count] of [[3, 3], [4, 5]]) {
    await js(`window.ggbApplet.setCoordSystem(-${radius}, ${radius}, -${radius}, ${radius})`);
    const positive = Array.from({ length: count }, (_, k) => Math.sqrt(Math.PI / 4 + k * Math.PI - 1 / 4));
    const expected = [...positive.map(x => -x).reverse(), ...positive];
    await until(async () => {
      const actual = await redCrossingsAt(0.5);
      return actual.length === expected.length && actual.every((x, i) => Math.abs(x - expected[i]) < 0.12);
    }, 'The same implicit tangent plot should show the visible rings without pole curves');
    assert.equal(await js("document.querySelectorAll('.curve-row').length"), 1);
    assert.equal(await rowName(0), tangent);
  }
  await click('clear-all');
  await add('1/(x-y)=0');
  const poleOnly = await rowName(0);
  await js(`window.ggbApplet.setColor(${JSON.stringify(poleOnly)}, 255, 0, 0)`);
  await js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
  assert.deepEqual(await redCrossingsAt(0.5), []);
  await add('x^2+y^2=0');
  assert.equal(await objectType(await rowName(1)), 'point');
  await click('open-formula'); await fill('sgn(x-y)=1/2'); await click('submit-formula');
  assert.match(await js("document.querySelector('#formula-error').textContent"), /符号函数的跳变/);
  assert.equal(await js("document.querySelectorAll('.curve-row').length"), 2);
  await click('cancel-formula');
  await click('clear-all');
  log('HANDWRITTEN TANGENT PLOTS MULTIPLE RINGS AND REFRESHES ON ZOOM; POLES AND SIGN JUMPS DO NOT CREATE FALSE CURVES');

  await add('y=x^2'); await add('y=x+2');
  await select([0, 1]); await click('intersect');
  assert.match(await results(), /-1,\s*1/); assert.match(await results(), /2,\s*4/);
  const original = await rowName(0);
  const color = await js("document.querySelector('.curve-row .curve-color').style.backgroundColor");
  const oldResult = await results();
  await js("document.querySelector('.curve-row [data-visibility]').click(); document.querySelector('.curve-row [data-edit]').click()");
  assert.equal(await js("document.querySelector('#formula-text').value"), 'y=x^2');
  assert.equal(await js("document.querySelector('#mode-hand').getAttribute('aria-pressed')"), 'true');
  await fill('y=x^'); await click('submit-formula');
  assert.equal(await js("document.querySelector('#formula-dialog').open"), true);
  assert.equal(await rowName(0), original);
  assert.equal(await results(), oldResult);
  await fill('x^2+y^2=-1'); await click('submit-formula');
  assert.equal(await js("document.querySelector('#formula-dialog').open"), true);
  assert.equal(await rowName(0), original);
  assert.equal(await results(), oldResult);
  await click('cancel-formula');
  assert.equal(await rowName(0), original);
  log('INVALID EDIT AND CANCEL PRESERVE ORIGINAL CURVE AND RESULTS');
  await edit(0, 'y=x^2+1');
  const replacement = await rowName(0);
  assert.notEqual(replacement, original);
  assert.equal(await js(`window.ggbApplet.exists(${JSON.stringify(original)})`), false);
  assert.equal(await js("document.querySelectorAll('.curve-row').length"), 2);
  assert.equal(await js("document.querySelector('.curve-row .curve-color').style.backgroundColor"), color);
  assert.equal(await js("document.querySelector('.curve-row').dataset.visible"), 'false');
  assert.equal(await js(`window.ggbApplet.getVisible(${JSON.stringify(replacement)})`), false);
  assert.equal(await js("document.querySelector('.curve-row input').checked"), true);
  const updated = await results();
  assert.match(updated, /y=x\^2\+1/); assert.match(updated, /5\^\(1\/2\)/);
  assert.doesNotMatch(updated, /\(-1, 1\)/);
  assert.equal(await js("window.ggbApplet.getAllObjectNames('point').every(name=>!window.ggbApplet.getVisible(name))"), true);
  log('SUCCESSFUL EDIT PRESERVES ROW, COLOR, VISIBILITY AND SELECTION; INTERSECTIONS RECALCULATED');
  await edit(0, 'x^2/25+y^2/9=1'); await select([0]);
  await js("document.querySelector('#property').value='Focus'; document.querySelector('#property').dispatchEvent(new Event('change'))");
  await click('analyze'); assert.match(await results(), /-4,\s*0/);
  await edit(0, 'x^2/9+y^2/4=1');
  assert.match(await results(), /\(-5\^\(1\/2\),\s*0\)/);
  assert.equal(await js("document.querySelector('#differentiate-selected').disabled"), true);
  log('CURVE TYPE AND FOCUS RESULTS UPDATE AFTER EDIT');

  await click('clear-all');
  await add('y=2*abs(x)/sqrt(3*x^2-2)'); await add('y=-2*abs(x)/sqrt(3*x^2-2)');
  const upper = await rowName(0), lower = await rowName(1);
  const domain = await js(`(() => { const api=window.ggbApplet;api.evalCommand('CheckOne=(1,${upper}(1))');api.evalCommand('CheckZero=(0,${upper}(0))');api.evalCommand('CheckGap=(0.5,${upper}(0.5))');api.evalCommand('CheckLower=(-1,${lower}(-1))');const result={upper:api.getYcoord('CheckOne'),lower:api.getYcoord('CheckLower'),zero:api.isDefined('CheckZero'),gap:api.isDefined('CheckGap')};for(const n of ['CheckOne','CheckZero','CheckGap','CheckLower'])api.deleteObject(n);return result;})()`);
  assert.deepEqual(domain, { upper: 2, lower: -2, zero: false, gap: false });
  log('RATIONAL EQUATION WORKAROUND: BOTH EXPLICIT BRANCHES PLOT WITH ORIGINAL DOMAIN', domain);
  await pause(180);
  fs.writeFileSync(path.join(os.tmpdir(), 'MathPad-rational-branches.png'), (await win.webContents.capturePage()).toPNG());

  await js("document.querySelector('[data-panel=derivative-workspace]').click(); document.querySelector('[data-lesson-example=quadratic]').click()");
  await wait("document.querySelector('#derivative-teaching').dataset.slope==='2'", 'Teaching did not start');
  await js("document.querySelector('[data-panel=curves-panel]').click(); document.querySelectorAll('.curve-row')[2].querySelector('[data-edit]').click()");
  await click('cancel-formula');
  assert.equal(await js("document.querySelector('#derivative-teaching').hidden"), false);
  assert.equal(await js("document.querySelectorAll('#curves .derivative-group').length"), 1);
  await edit(2, 'y=x^3');
  assert.equal(await js("document.querySelector('#derivative-teaching').hidden"), true);
  assert.equal(await js("document.querySelectorAll('#curves .derivative-group').length"), 0);
  assert.equal(await js("document.querySelector('#derivative-form').elements.namedItem('formula').value"), 'y=x^3');
  assert.equal(await js("document.querySelector('#derivative-output').dataset.stale"), 'true');
  await js("document.querySelector('[data-panel=derivative-workspace]').click();document.querySelector('#derivative-form').requestSubmit()");
  await wait("document.querySelector('#derivative-teaching').dataset.slope==='3'", 'Edited teaching source did not recalculate');
  assert.equal(await js("document.querySelectorAll('.curve-row').length"), 4);
  await js("document.querySelector('#curves .derivative-branch .curve-row button:last-child').click()");
  assert.equal(await js("document.querySelector('#derivative-teaching').hidden"), true);
  assert.equal(await js("document.querySelectorAll('#curves .derivative-group').length"), 0);
  assert.equal(await js("document.querySelectorAll('.curve-row').length"), 3);
  log('TEACHING CANCEL PRESERVES SCENE; SAVED SOURCE INVALIDATES AND RECALCULATES DERIVATIVE');
}

loadApp();
