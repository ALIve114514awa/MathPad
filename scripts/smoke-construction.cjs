const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');
const { pause, until, createLogger, prepareOfflineWindow, clickFloatingBall, loadApp, analysisText, integrationTimeout } = require('./lib/smoke.cjs');

const report = path.join(os.tmpdir(), 'MathPad-construction-smoke.log');
fs.writeFileSync(report, 'Math Pad offline construction checks\n');
const log = createLogger(report);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'MathPad-construction-profile-'));
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ version: 1, inputMode: 'keyboard' }));
app.setName('MathPad construction verification');
app.setPath('userData', profile);
const guard = setTimeout(() => { log('FAIL overall timeout'); app.exit(1); }, integrationTimeout(150000));
app.on('browser-window-created', (_, win) => {
  if (win.getTitle() !== 'Math Pad · 函数面板') return;
  prepareOfflineWindow(win);
  win.webContents.on('console-message', details => {
    if (details.level === 'error' || details.level === 'warning') log('BROWSER', details.message);
  });
  win.webContents.once('did-finish-load', () => verify(win).then(() => {
    clearTimeout(guard); log('ALL CHECKS PASSED'); app.exit(0);
  }).catch(async error => {
    clearTimeout(guard); log('FAIL', error.stack);
    try { fs.writeFileSync(path.join(os.tmpdir(), 'MathPad-construction-failure.png'), (await win.webContents.capturePage()).toPNG()); } catch {}
    app.exit(1);
  }));
});

async function verify(win) {
  const js = code => win.webContents.executeJavaScript(code);
  const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const wait = (code, label, timeout) => until(() => js(code), label, timeout);
  const value = selector => js(`document.querySelector(${JSON.stringify(selector)}).value`);
  const text = selector => js(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  const names = () => js('window.ggbApplet.getAllObjectNames()');
  const point = label => `.point-row[data-label="${label}"]`;
  const shape = kind => `#connections [data-kind="${kind}"]`;
  const setting = '[data-setting="inputMode"]';
  const dataset = (selector, key) => js(`document.querySelector(${JSON.stringify(selector)}).dataset[${JSON.stringify(key)}]`);
  const coords = name => js(`(()=>{const a=window.ggbApplet;return [a.getXcoord(${JSON.stringify(name)}),a.getYcoord(${JSON.stringify(name)})]})()`);
  const closeFormula = () => wait("!document.querySelector('#formula-dialog').open", 'Board input did not finish');
  const fill = (selector, next, event = 'input') => js(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    field.value = ${JSON.stringify(next)};
    field.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
  })()`);
  const draft = expression => fill('#formula-text', expression);
  const choosePoints = labels => js(`(() => {
    document.querySelectorAll('#points input:checked').forEach(input => input.click());
    for (const label of ${JSON.stringify(labels)}) document.querySelector('.point-row[data-label="'+label+'"] input').click();
  })()`);
  const client = (x, y) => js(`(() => {
    const v=JSON.parse(window.ggbApplet.getViewProperties(1)), r=document.querySelector('#graph').getBoundingClientRect();
    return { x:Math.round(r.left+(${x}-v.xMin)/v.invXscale), y:Math.round(r.top+v.height-(${y}-v.yMin)/v.invYscale) };
  })()`);

  await clickFloatingBall();
  await wait("!document.querySelector('#place-point').disabled", 'Offline graph did not load', 90000);
  await click('#open-settings');
  assert.equal(await value(setting), 'hand');
  assert.deepEqual(await js(`Array.from(document.querySelector(${JSON.stringify(setting)}).options, option=>option.value)`), ['hand', 'python']);
  await click('#back-to-workspace');
  await click('#open-formula');
  assert.equal(await js("document.querySelector('#mode-hand').getAttribute('aria-pressed')"), 'true');
  assert.equal(await js("document.querySelector('#mode-keyboard')"), null);
  await wait("!document.querySelector('#retry-hand').hidden", 'Offline recognition error was not reported');
  await draft('(1/2, sqrt(2))'); await click('#submit-formula'); await closeFormula();
  assert.match(await text(point('A')), /1\/2, sqrt\(2\)/);
  const a = await dataset(point('A'), 'name');
  assert.equal((await coords(a))[0], 0.5);

  // Deliver the recognition callback with real MathML through the existing WIRIS integration.
  await js(`(() => {
    window.com={wiris:{js:{JsHand:{newInstance:()=>({
      insertInto(){}, addHandListener(listener){window.handTest=listener;}, getMathML(){return window.handTestResult;},
    })}}}};
    const append=document.head.append.bind(document.head);
    document.head.append=(...nodes)=>{
      const [node]=nodes;
      if(node?.src==='https://www.wiris.net/demo/hand/hand.js') queueMicrotask(()=>node.onload());
      else append(...nodes);
    };
  })()`);
  await click('#open-formula');
  await wait('Boolean(window.handTest)', 'Hand listener was not attached');
  await js("window.handTest.strokesChanged();window.handTestResult='<math><mfenced><mn>-1</mn><mn>0</mn></mfenced></math>';window.handTest.contentChanged()");
  assert.equal(await value('#formula-text'), '(-1,0)');
  await click('#submit-formula'); await closeFormula();
  const b = await dataset(point('B'), 'name');
  assert.deepEqual(await coords(b), [-1, 0]);
  await click('#open-formula');
  await js('window.handTest.strokesChanged()');
  await draft('(1,0)');
  assert.equal(await js("document.querySelector('#submit-formula').disabled"), false);
  await js("window.handTest.strokesChanged();window.handTestResult='<math><mfenced><mn>9</mn><mn>9</mn></mfenced></math>';window.handTest.contentChanged()");
  assert.equal(await value('#formula-text'), '(1,0)');
  await click('#submit-formula'); await closeFormula();
  const c = await dataset(point('C'), 'name');
  assert.deepEqual(await coords(c), [1, 0]);
  log('MIGRATED KEYBOARD SETTING; OFFLINE TYPED POINT, RECOGNIZED POINT AND LATE RECOGNITION');

  await click('#place-point');
  const location = await client(-1, 2);
  win.focus(); win.webContents.focus();
  win.webContents.sendInputEvent({ type: 'mouseDown', ...location, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', ...location, button: 'left', clickCount: 1 });
  await wait(`Boolean(document.querySelector(${JSON.stringify(point('D'))}))`, 'Clicking the graph did not place a point');
  assert.match(await text(point('D')), /D = \(x_D, y_D\)/);
  const d = await dataset(point('D'), 'name');
  const placed = await coords(d);
  assert.ok(Math.abs(placed[0] + 1) < 0.05 && Math.abs(placed[1] - 2) < 0.05, `${placed}`);
  await click(`${point('D')} [data-edit]`);
  await fill('#point-edit-form [name=x]', '-1'); await fill('#point-edit-form [name=y]', '2');
  await click('#save-point');
  await wait("!document.querySelector('#point-edit-dialog').open", 'Edited coordinates were not saved');
  assert.deepEqual(await coords(d), [-1, 2]);

  await choosePoints(['C', 'B']);
  await click('[data-connection=line]');
  const line = await dataset(shape('line'), 'name');
  assert.equal(await js(`window.ggbApplet.getObjectType(${JSON.stringify(line)})`), 'line');
  const lineDetail = `${shape('line')} small`;
  assert.ok(await text(lineDetail));
  await until(async () => await text(lineDetail) === 'y = 0', 'Initial line was not simplified');
  await click('[data-connection=segment]');
  const segmentDetail = `${shape('segment')} small`;
  assert.ok(await text(segmentDetail));
  await until(async () => await text(segmentDetail) === 'y = 0，-1 ≤ x ≤ 1', 'Initial segment was not simplified');
  await js(`window.ggbApplet.setCoords(${JSON.stringify(c)},-1,4)`);
  await until(async () => /\(x_C, y_C\)/.test(await text(segmentDetail)), 'Moving an endpoint did not restore the symbolic equation');
  assert.match(await text(lineDetail), /x_C.*y_C/);
  await click(`${point('C')} [data-edit]`);
  assert.equal(await value('#point-edit-form [name=x]'), '');
  await fill('#point-edit-form [name=x]', '-1'); await fill('#point-edit-form [name=y]', '4');
  await click('#save-point');
  await until(async () => await text(segmentDetail) === 'x = -1，0 ≤ y ≤ 4', 'Exact edits did not restore the vertical segment bounds');
  await until(async () => await text(lineDetail) === 'x = -1', 'The line did not pick up the same exact edit');
  await js(`window.ggbApplet.setCoords(${JSON.stringify(c)},-1,0)`);
  await until(async () => await dataset(shape('segment'), 'state') === 'coincident', 'Coincident endpoints did not invalidate the segment');
  assert.match(await text(lineDetail), /所选点重合/);
  assert.match(await text(segmentDetail), /所选点重合/);
  await js(`window.ggbApplet.setCoords(${JSON.stringify(c)},1,0)`);
  await choosePoints(['B', 'C']);
  await click('[data-connection=adjustable]');
  const adjustable = shape('adjustable');
  assert.equal(await dataset(adjustable, 'state'), 'segment');
  const control = await dataset(adjustable, 'control');
  assert.deepEqual(await coords(control), [0, 0]);
  const from = await client(0, 0), to = await client(0, 1);
  win.webContents.sendInputEvent({ type: 'mouseMove', ...from });
  win.webContents.sendInputEvent({ type: 'mouseDown', ...from, button: 'left', clickCount: 1 });
  for (const portion of [0.25, 0.5, 0.75, 1]) {
    await pause(35);
    const x = Math.round(from.x + (to.x - from.x) * portion);
    const y = Math.round(from.y + (to.y - from.y) * portion);
    win.webContents.sendInputEvent({ type: 'mouseMove', x, y, button: 'left', modifiers: ['leftButtonDown'] });
  }
  win.webContents.sendInputEvent({ type: 'mouseUp', ...to, button: 'left', clickCount: 1 });
  try {
    await until(async () => await dataset(adjustable, 'state') === 'arc', 'Dragging the midpoint did not bend the arc', 3500);
  } catch (error) {
    log('DRAG', { from, to, focused: win.webContents.isFocused(), control: await coords(control), state: await dataset(adjustable, 'state') });
    throw error;
  }
  assert.ok(Math.abs((await coords(control))[1] - 1) < 0.09);
  assert.deepEqual(await coords(b), [-1, 0]);
  assert.deepEqual(await coords(c), [1, 0]);
  await click(`${adjustable} [data-visibility]`);
  assert.equal(await js(`window.ggbApplet.getVisible(${JSON.stringify(control)})`), false);
  await click(`${adjustable} [data-visibility]`);
  await js(`window.ggbApplet.setCoords(${JSON.stringify(control)},0,0)`);
  await until(async () => await dataset(adjustable, 'state') === 'segment', 'The collinear control did not restore the segment');

  await choosePoints(['C', 'D', 'B']); await click('[data-connection=arc]');
  assert.match(await text(shape('arc')), /C–D–B/);
  await js(`window.ggbApplet.setCoords(${JSON.stringify(d)},0,0)`);
  await until(async () => await dataset(shape('arc'), 'state') === 'collinear', 'Collinear points did not invalidate the arc');
  assert.match(await text(shape('arc')), /三点共线/);
  await js(`window.ggbApplet.setCoords(${JSON.stringify(d)},0,1)`);
  await until(async () => await dataset(shape('arc'), 'state') === 'arc', 'Non-collinear points did not restore the arc');
  await click(`${point('B')} [data-remove]`);
  assert.equal(await js("document.querySelector('#connections').children.length"), 0);
  assert.ok(!(await names()).includes(control));
  log('PLOT POINT PLACEMENT AND EDITING; LIVE LINE, SEGMENT, ORDERED ARC, DRAG CONTROL AND DEPENDENCY CLEANUP');

  const propertyForm = '#construction-dialog';
  const field = key => `${propertyForm} [name="${key}"]`;
  async function construct(kind, values, expected) {
    await click('#open-construction'); await fill(field('type'), kind, 'change');
    for (const [key, next] of Object.entries(values)) await fill(field(key), next, key.startsWith('point-') ? 'change' : 'input');
    await click('#preview-construction');
    await wait("!document.querySelector('#submit-construction').disabled", 'Construction could not be previewed');
    assert.equal(await text('#construction-preview'), expected);
    await click('#submit-construction');
    await wait("!document.querySelector('#construction-dialog').open", 'Construction could not be plotted');
  }
  async function analyze(row, command, expected) {
    await js(`document.querySelectorAll('#curves input:checked').forEach(input=>input.click());document.querySelectorAll('#curves input')[${row}].click()`);
    await fill('#property', command, 'change'); await click('#analyze');
    assert.match(await analysisText(win), expected);
  }
  await construct('parabola', { h: '1', k: '2', px: '3', py: '6' }, 'y=(x-1)^2+2');
  await analyze(0, 'Focus', /\(1, 9\/4\)/);
  await analyze(0, 'Directrix', /7\/4/);
  await construct('ellipse', { h: '0', k: '0', a: '5', b: '3' }, 'x^2/25+y^2/9=1');
  await analyze(1, 'Focus', /\(-4, 0\).*\(4, 0\)/);
  await construct('sin', { a: '2', period: 'π', k: '1' }, 'y=2*sin(2*x)+1');
  await js("document.querySelectorAll('#curves [data-edit]')[2].click()");
  assert.equal(await value(field('type')), 'sin');
  assert.equal(await value(field('period')), 'π');
  await fill(field('period'), '0'); await click('#preview-construction');
  await wait("!document.querySelector('#construction-error').hidden", 'Invalid period was not rejected');
  assert.match(await text('#construction-error'), /周期须大于/);
  assert.equal(await js("document.querySelector('#submit-construction').disabled"), true);
  assert.match(await text('#curves'), /y=2\*sin\(2\*x\)\+1/);
  await fill(field('period'), '2*π'); await click('#preview-construction');
  await wait("!document.querySelector('#submit-construction').disabled", 'Updated period was not accepted');
  await click('#submit-construction');
  assert.match(await text('#curves'), /y=2\*sin\(x\)\+1/);
  await construct('circle', { 'point-h': d, radius: '0.125' }, '(x-x_D)^2+(y-y_D)^2=1/64');
  await analyze(3, 'Center', /partial.*x_D.*y_D/);
  await click('#curves > li:last-child [data-edit]');
  assert.equal(await value(field('h')), '');
  assert.match(await text('#construction-preview'), /x_D.*y_D.*1\/64/);
  await click('#cancel-construction');
  await construct('circle', { 'point-h': a, radius: '2' }, '(x-(1/2))^2+(y-(sqrt(2)))^2=4');
  await click(`${point('A')} [data-remove]`);
  await click('#curves > li:last-child [data-edit]');
  assert.equal(await value(field('h')), '1/2');
  assert.equal(await value(field('k')), 'sqrt(2)');
  await click('#cancel-construction');
  await click('#clear-all');
  assert.deepEqual(await names(), []);
  assert.equal(await js("document.querySelectorAll('#points li, #connections li, #curves li, #results li').length"), 0);
  log('EXACT PROPERTY CONSTRUCTIONS AND TEXTBOOK ANALYSIS; FIELD VALIDATION, EDIT AND WORKSPACE RESET');
}

loadApp();
