import { compileFormula, parseCurveFormula, parseExpression } from './expression.mjs';
import { pythonToFormula } from './python-expression.mjs';
import { readMathML } from './mathml.mjs';
import { createGraph } from './graph.mjs';
import { parsePointInput } from './construction.mjs';
import { constructionDescription, initializeCurveConstruction } from './curve-construction-view.mjs';
import { initializeGeometry } from './geometry-view.mjs';
import { availableProperties, supportsExactAnalysis } from './analysis-options.mjs';
import { initializeAnalysis } from './analysis-view.mjs';
import { initializeCalculator, requestCalculation } from './calculator.mjs';
import { initializeDerivativeGroup } from './derivative-group.mjs';
import { initializeDerivativeLesson } from './derivative-lesson.mjs';
import { initializeSidebarResize } from './sidebar-resize.mjs';
import { initializeSettings } from './settings-page.mjs';

const $ = (id) => document.getElementById(id);
const colors = [[34, 92, 212], [175, 65, 36], [17, 124, 91], [130, 64, 166], [165, 110, 10], [11, 112, 144]];
const curves = new Map();
const selected = new Set();
const scripts = new Map();
const dialog = $('formula-dialog');
const input = $('formula-text');
const submit = $('submit-formula');
const graphHost = $('graph');
const handCanvas = $('hand-canvas');

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const navigation = $('workspace-tabs');
function positionIndicator() {
  const active = navigation.querySelector('[aria-pressed="true"]');
  const indicator = navigation.querySelector('.nav-indicator');
  indicator.style.transform = 'translate(' + active.offsetLeft + 'px, ' + active.offsetTop + 'px)';
}
const indicatorObserver = new ResizeObserver(positionIndicator);
indicatorObserver.observe(navigation);
for (const tab of navigation.querySelectorAll('button')) indicatorObserver.observe(tab);
positionIndicator();

function iconButton(icon, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button';
  button.title = label;
  button.setAttribute('aria-label', label);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.classList.add('icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + icon);
  svg.append(use);
  button.append(svg);
  return button;
}

document.addEventListener('pointerdown', event => {
  const button = event.target.closest('button:enabled');
  if (!button || reducedMotion.matches || event.button !== 0 || button.closest('#graph, #hand-canvas')) return;
  const bounds = button.getBoundingClientRect();
  button.style.setProperty('--press-x', event.clientX - bounds.left + 'px');
  button.style.setProperty('--press-y', event.clientY - bounds.top + 'px');
});


let graph;
let colorIndex = 0;
let mode = 'hand';
let hand;
let handState = 'idle';
let handTimer;
let handGeneration = 0;
let draftVersion = 0;
let draftFromHand = false;
let pointJob;
let generatedDerivativeCurves = [];
let pendingDerivative;
let resizeFrame;
let editingName;
const derivativeGroup = initializeDerivativeGroup($('derivative-formulas'));
const lesson = initializeDerivativeLesson(setCurveVisibility, () => settings.values?.lessonDuration ?? 3500, derivativeGroup.updateLines);
const geometry = initializeGeometry({ getGraph: () => graph, nextColor: () => colors[colorIndex++ % colors.length] });
const construction = initializeCurveConstruction({
  getCurve: name => curves.get(name),
  listPoints: geometry.listPoints,
  plot(properties, name) {
    const text = constructionDescription(properties.result);
    if (name) editExpression(name, text, 'properties', properties);
    else addExpression(text, undefined, 'properties', properties);
  },
});

function showText(element, text) {
  element.textContent = text;
  element.hidden = !text;
}

const analysis = initializeAnalysis({
  list: $('results'), cancelButton: $('cancel-analysis'),
  graph: () => graph, getCurve: name => curves.get(name), preferences: () => settings.values,
  showMessage: message => showText($('analysis-message'), message),
});

function loadScript(url) {
  if (scripts.has(url)) return scripts.get(url);
  const promise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    function failed() {
      clearTimeout(timer);
      script.remove();
      scripts.delete(url);
      reject(new Error(url.startsWith('/') ? '本地组件文件不可用。' : '无法连接组件服务。'));
    }
    const timer = setTimeout(failed, 16000);
    script.onload = () => { clearTimeout(timer); resolve(); };
    script.onerror = failed;
    script.src = url;
    document.head.append(script);
  });
  scripts.set(url, promise);
  return promise;
}

function resizeGraph() {
  if (resizeFrame !== undefined) return;
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = undefined;
    const { clientWidth, clientHeight } = graphHost;
    if (graph && clientWidth > 0 && clientHeight > 0) graph.resize(clientWidth, clientHeight);
  });
}

async function loadGraph() {
  $('graph-state').dataset.state = 'loading';
  $('graph-state').textContent = '正在加载绘图组件…';
  $('graph-message-title').textContent = '正在准备坐标系';
  $('graph-message-detail').textContent = '正在加载本地绘图资源。';
  $('retry-graph').hidden = true;
  const target = document.createElement('div');
  target.className = 'graph-mount';
  graphHost.querySelector('.graph-mount')?.remove();
  graphHost.prepend(target);
  try {
    await loadScript('/geogebra/deployggb.js');
    graph = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('绘图组件加载超时。')), 60000);
      try {
        const applet = new window.GGBApplet({
          appName: 'classic', language: 'en', perspective: 'G', preventFocus: true,
          width: Math.max(100, graphHost.clientWidth), height: Math.max(100, graphHost.clientHeight),
          showToolBar: false, showMenuBar: false, showAlgebraInput: false,
          showResetIcon: false, showZoomButtons: true, showFullscreenButton: false,
          enableRightClick: false, enableShiftDragZoom: true, allowStyleBar: false,
          disableAutoScale: true, scale: 1,
          appletOnLoad: (api) => {
            clearTimeout(timer);
            if (!target.isConnected) return;
            try { resolve(createGraph(api, settings.values, $('axis-labels'))); } catch (error) { reject(error); }
          },
        }, true);
        applet.setHTML5Codebase(new URL('/geogebra/HTML5/5.0/web3d/', window.location.href).href);
        applet.inject(target);
      } catch (error) {
        clearTimeout(timer);
        reject(error);
      }
    });
    $('graph-message').hidden = true;
    $('graph-state').dataset.state = 'ready';
    $('graph-state').textContent = '绘图组件已就绪';
    $('reset-view').disabled = false;
    resizeGraph();
    graph.resetView();
    if (pendingDerivative) synchronizeDerivative(pendingDerivative.result, pendingDerivative.sourceName);
  } catch (error) {
    graph = undefined;
    target.remove();
    console.warn('GeoGebra load failed', error);
    $('graph-state').dataset.state = 'error';
    $('graph-state').textContent = '绘图组件不可用';
    $('graph-message-title').textContent = '无法加载坐标系';
    $('graph-message-detail').textContent = '请确认程序已完整解压，然后重新加载；仍无法使用时请重新解压完整运行包。';
    $('retry-graph').hidden = false;
  }
  geometry.setReady(Boolean(graph));
  $('open-construction').disabled = !graph;
  for (const example of document.querySelectorAll('[data-curve-example]')) example.disabled = !graph;
  updateSubmit();
}

// Only typeset nodes accepted by the existing input parser. No user-supplied TeX.
function inputTex(node, minimum = 0) {
  const wrap = (tex, precedence) => precedence < minimum ? '\\left(' + tex + '\\right)' : tex;
  if (node.op === '/') return '\\frac{' + inputTex(node.left) + '}{' + inputTex(node.right) + '}';
  if (node.op === '^') return wrap('{' + inputTex(node.left, 5) + '}^{' + inputTex(node.right) + '}', 4);
  if (node.op) {
    const product = node.op === '*';
    const precedence = product ? 2 : 1;
    const operator = product ? (node.left.number && node.right.variable ? '' : '\\cdot ') : node.op;
    return wrap(inputTex(node.left, precedence) + operator + inputTex(node.right, precedence + 1), precedence);
  }
  if (node.child) return wrap(node.sign + inputTex(node.child, 3), 3);
  if (node.args) {
    const [a, b] = node.args.map(arg => inputTex(arg));
    if (node.call === 'abs') return '\\left|' + a + '\\right|';
    if (node.call === 'sqrt') return '\\sqrt{' + a + '}';
    if (node.call === 'nroot') return '\\sqrt[' + b + ']{' + a + '}';
    if (node.call === 'log') return '\\log_{' + a + '}\\left(' + b + '\\right)';
    return '\\operatorname{' + node.call + '}\\left(' + a + '\\right)';
  }
  if (node.constant) return node.constant === 'π' ? '\\pi ' : 'e';
  return node.variable ?? node.number;
}

function typesetInput(target, text, syntax) {
  target.textContent = text;
  if (!text || !window.katex || syntax === 'properties') return;
  try {
    const point = syntax === 'hand' && parsePointInput(text);
    let tex;
    if (point) {
      tex = '\\left(' + inputTex(parseExpression(point.x, [])) + ', ' + inputTex(parseExpression(point.y, [])) + '\\right)';
    } else {
      const { left, right } = parseCurveFormula(syntax === 'python' ? pythonToFormula(text) : text);
      tex = (left ? inputTex(left) : 'y') + '=' + inputTex(right);
    }
    window.katex.render(tex, target, { trust: false, maxExpand: 500 });
  } catch {
    // During editing a partial formula may not parse yet. Submission handles errors.
    target.textContent = text;
  }
}

function updateSubmit() {
  const waiting = mode === 'hand' && draftFromHand && (handState === 'pending' || handState === 'error');
  submit.disabled = !graph || !input.value.trim() || waiting || Boolean(pointJob);
  submit.title = graph ? '' : '绘图组件尚未就绪。';
  const preview = $('formula-preview');
  preview.hidden = !dialog.open || !input.value.trim() || waiting;
  if (!preview.hidden) typesetInput(preview, input.value.trim(), mode);
}

function cancelPointInput() {
  pointJob?.cancel();
  pointJob = undefined;
}

function handStatus(state, message) {
  handState = state;
  $('hand-area').classList.toggle('unavailable', state === 'error' && !hand);
  $('hand-status').textContent = message;
  $('retry-hand').hidden = state !== 'error';
  $('clear-hand').disabled = !hand;
  updateSubmit();
}

async function createHand() {
  const generation = ++handGeneration;
  let recognitionVersion;
  clearTimeout(handTimer);
  hand = undefined;
  handCanvas.replaceChildren();
  handStatus('loading', '正在加载手写组件…');
  try {
    await loadScript('https://www.wiris.net/demo/hand/hand.js');
    if (generation !== handGeneration || !dialog.open || mode !== 'hand') return;
    const instance = window.com.wiris.js.JsHand.newInstance();
    hand = instance;
    const current = () => hand === instance && dialog.open;

    function pending() {
      if (handState !== 'pending') recognitionVersion = draftVersion;
      clearTimeout(handTimer);
      handStatus('pending', '正在识别手写公式…');
      handTimer = setTimeout(() => {
        if (current()) handStatus('error', '识别超时，可重试或直接在下方输入。');
      }, 12000);
    }

    instance.addHandListener({
      strokesChanged: () => { if (current()) pending(); },
      contentChanged: () => {
        if (!current()) return;
        clearTimeout(handTimer);
        try {
          const mathml = instance.getMathML();
          const recognized = mathml ? readMathML(mathml).trim() : '';
          if (mode === 'hand' && !pointJob && recognitionVersion === draftVersion) {
            input.value = recognized;
            draftFromHand = Boolean(recognized);
            showText($('formula-error'), '');
          }
          handStatus('ready', recognized ? '识别完成，可检查下方的输入。' : '在上方手写公式或坐标。');
        } catch (error) {
          handStatus('error', `${error.message} 可直接在下方输入。`);
        }
      },
      recognitionError: () => {
        if (!current()) return;
        clearTimeout(handTimer);
        handStatus('error', '手写识别失败，可重试或直接在下方输入。');
      },
    });
    instance.insertInto(handCanvas);
    handStatus('ready', '用鼠标或触控笔在上方书写。');
  } catch (error) {
    if (generation === handGeneration && dialog.open) {
      hand = undefined;
      console.warn('MathType Hand load failed', error);
      handStatus('error', '手写组件无法加载，可直接在下方输入。');
    }
  }
}

function setMode(next) {
  if (next !== mode) {
    cancelPointInput();
    draftVersion++;
  }
  mode = next;
  $('mode-hand').setAttribute('aria-pressed', String(mode === 'hand'));
  $('mode-python').setAttribute('aria-pressed', String(mode === 'python'));
  $('hand-area').hidden = mode !== 'hand';
  $('python-reference').hidden = mode !== 'python';
  $('formula-label').textContent = mode === 'python' ? 'Python 数学表达式' : editingName ? '公式（可直接修改）' : '公式或点的坐标（可直接输入）';
  input.placeholder = mode === 'python' ? '例如 x**2 + sin(x) 或 lambda x: x**2' : '例如 y=x^2 或 (1/2, sqrt(2))';
  input.dataset.syntax = mode;
  if (mode === 'python') input.setAttribute('aria-describedby', 'python-reference');
  else input.removeAttribute('aria-describedby');
  showText($('formula-error'), '');
  if (mode === 'hand' && !hand) createHand();
  if (mode !== 'hand') input.focus();
  updateSubmit();
}

function showPropertyPicker(open) {
  $('property-picker').hidden = !open;
  $('more-properties').setAttribute('aria-expanded', String(open));
}
$('more-properties').onclick = () => showPropertyPicker($('property-picker').hidden);
const shortcuts = document.querySelectorAll('[data-property]');
for (const button of shortcuts) {
  button.onclick = () => {
    const [name] = selected;
    if (selected.size === 1) analysis.calculate(button.dataset.property, [curves.get(name)]);
  };
}
function selectionChanged() {
  const [name] = selected;
  const property = $('property');
  const entries = selected.size === 1 ? availableProperties(curves.get(name)) : [];
  property.replaceChildren(new Option('曲线特性', ''), ...entries.map(([command, label]) => new Option(label, command)));
  property.disabled = entries.length === 0;
  for (const button of shortcuts) {
    button.disabled = !entries.some(([key]) => key === button.dataset.property);
  }
  $('more-properties').disabled = property.disabled;
  if (property.disabled) showPropertyPicker(false);
  $('analyze').disabled = true;
  const intersect = $('intersect');
  intersect.disabled = selected.size !== 2 || !Array.from(selected, name => curves.get(name)).every(supportsExactAnalysis);
  intersect.title = selected.size === 2 && intersect.disabled ? '当前选中的曲线组合暂不支持精确求交。' : '';
  $('differentiate-selected').disabled = selected.size !== 1 || curves.get(name).kind !== 'function';
  $('selection-hint').textContent = selected.size === 0 ? '选一条曲线分析特性，选两条求交点。'
    : selected.size > 2 ? '最多选择两条曲线进行分析。'
    : selected.size === 2 ? intersect.title || '已选择两条曲线，可求交点。'
    : !entries.length ? '这条曲线暂不支持精确分析。' : '';
  if ($('results').ariaBusy === 'false') showText($('analysis-message'), '');
}

function updateVisibilityButton(button, curve) {
  const label = (curve.visible ? '隐藏 ' : '显示 ') + curve.text;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.querySelector('use').setAttribute('href', curve.visible ? '#i-eye' : '#i-eye-off');
}

function addCurveRow(curve, previousRow) {
  const item = document.createElement('li');
  const row = document.createElement('div');
  row.className = 'curve-row';
  row.dataset.name = curve.name;
  row.dataset.syntax = curve.inputMode;
  row.dataset.visible = String(curve.visible);
  row.dataset.selected = String(selected.has(curve.name));
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = selected.has(curve.name);
  checkbox.setAttribute('aria-label', `选择 ${curve.text}`);
  checkbox.onchange = () => {
    if (checkbox.checked) selected.add(curve.name);
    else selected.delete(curve.name);
    row.dataset.selected = String(checkbox.checked);
    selectionChanged();
  };

  const formula = document.createElement('label');
  checkbox.id = 'select-' + curve.name;
  formula.htmlFor = checkbox.id;
  formula.className = 'curve-formula';
  formula.title = curve.text;
  const dot = document.createElement('span');
  dot.className = 'curve-color';
  dot.style.backgroundColor = `rgb(${curve.color.join(',')})`;
  const value = document.createElement('span');
  typesetInput(value, curve.text, curve.inputMode);
  formula.append(dot, value);

  const visibility = iconButton('eye', '隐藏');
  visibility.dataset.visibility = '';
  updateVisibilityButton(visibility, curve);
  visibility.onclick = () => setCurveVisibility(curve, !curve.visible);

  const more = iconButton('more', '更多操作 · ' + curve.text);
  const menu = document.createElement('div');
  menu.className = 'curve-menu';
  menu.popover = 'auto';
  more.popoverTargetElement = menu;
  const edit = iconButton('edit', '编辑');
  edit.dataset.edit = '';
  edit.append('编辑');
  edit.setAttribute('aria-label', `编辑 ${curve.text}`);
  edit.onclick = () => {
    menu.hidePopover();
    if (derivativeGroup.owns(curve.name) || calculator.referencesDerivativeSource(curve.name)) {
      calculator.suspendDerivative(); lesson.pause();
    }
    if (curve.construction) construction.open(curve.name);
    else openFormula(curve);
  };

  const remove = iconButton('clear', '删除');
  remove.append('删除');
  remove.setAttribute('aria-label', '删除 ' + curve.text);
  remove.onclick = () => {
    const animate = menu.matches(':popover-open') && !reducedMotion.matches;
    menu.hidePopover();
    if (animate) {
      // Keep only an inert visual placeholder while the live curve is removed.
      const ghost = document.createElement('li');
      ghost.inert = true;
      ghost.className = 'leaving-curve';
      ghost.style.height = row.offsetHeight + 'px';
      ghost.append(formula.cloneNode(true));
      item.before(ghost);
      ghost.animate([{ opacity: 1 }, { opacity: 0, height: 0 }], { duration: 180, easing: 'ease-in' })
        .onfinish = () => ghost.remove();
    }
    removeCurve(curve.name);
  };
  menu.append(edit, remove);
  row.append(checkbox, formula, visibility, more, menu);
  item.append(row);
  if (previousRow) previousRow.parentElement.replaceWith(item);
  else {
    $('curves').append(item);
    if (!reducedMotion.matches && item.offsetHeight) {
      item.animate([{ height: 0, opacity: 0, overflow: 'clip' }, { height: item.offsetHeight + 'px', opacity: 1, overflow: 'clip' }],
        { duration: 220, easing: 'ease-out' });
    }
  }
  updateCount();
}

function updateCount() {
  $('curve-count').textContent = curves.size;
  $('empty-curves').hidden = curves.size > 0;
}

function openFormula(curve) {
  if (dialog.open) return;
  geometry.stopPicking();
  editingName = curve?.name;
  input.value = curve?.text || '';
  draftFromHand = false;
  draftVersion++;
  $('formula-title').textContent = curve ? '编辑曲线' : '新增公式或点';
  submit.textContent = curve ? '保存修改并绘图' : '插入并绘图';
  showText($('formula-error'), '');
  dialog.showModal();
  dialog.scrollTop = 0;
  setMode(curve?.inputMode ?? settings.values?.inputMode ?? 'hand');
  if (curve || (mode === 'hand' && window.innerHeight < 540)) input.focus();
}
$('open-formula').onclick = () => openFormula();
for (const example of document.querySelectorAll('[data-curve-example]')) {
  example.onclick = () => {
    try {
      const curve = addExpression(example.dataset.curveExample);
      document.getElementById('select-' + curve.name).click();
      revealPlot();
    } catch (error) {
      showText($('analysis-message'), error.message);
    }
  };
}
$('open-construction').onclick = () => {
  geometry.stopPicking();
  construction.open();
};
function closeFormula() {
  cancelPointInput();
  mode = 'hand';
  ++handGeneration;
  clearTimeout(handTimer);
  hand = undefined;
  handState = 'idle';
  handCanvas.replaceChildren();
  dialog.close();
  editingName = undefined;
  $('formula-title').textContent = '新增公式或点';
  submit.textContent = '插入并绘图';
}
$('dismiss-formula').onclick = $('cancel-formula').onclick = closeFormula;
dialog.oncancel = (event) => {
  event.preventDefault();
  closeFormula();
};
$('mode-hand').onclick = () => setMode('hand');
$('mode-python').onclick = () => setMode('python');
for (const button of document.querySelectorAll('[data-python-example]')) {
  button.onclick = () => {
    input.value = button.dataset.pythonExample;
    input.dispatchEvent(new Event('input'));
    input.focus();
  };
}
$('clear-hand').onclick = () => {
  input.value = '';
  input.dispatchEvent(new Event('input'));
  createHand();
};
$('retry-hand').onclick = () => {
  if (!hand) return createHand();
  try { hand.setStrokes(hand.getStrokes()); } catch { createHand(); }
};
input.oninput = () => {
  cancelPointInput();
  draftFromHand = false;
  draftVersion++;
  showText($('formula-error'), '');
  updateSubmit();
};
for (const button of document.querySelectorAll('[data-symbol]')) {
  button.onclick = () => {
    const symbol = mode === 'python' ? button.dataset.pythonSymbol || button.dataset.symbol : button.dataset.symbol;
    input.setRangeText(symbol, input.selectionStart, input.selectionEnd, 'end');
    const caret = input.selectionEnd + Number(button.dataset.caret ?? 0);
    input.setSelectionRange(caret, caret);
    input.focus();
    input.dispatchEvent(new Event('input'));
  };
}
async function plotFormula() {
  if (submit.disabled) return;
  const text = input.value.trim();
  try {
    const inputMode = mode;
    const values = inputMode === 'hand' ? parsePointInput(text) : undefined;
    if (values) {
      if (editingName) throw new Error('正在编辑曲线。添加点请使用「添加函数」或「放置点」。');
      const current = pointJob = requestCalculation('construction', { type: 'point', values });
      updateSubmit();
      const { result, error } = await current.promise;
      if (pointJob !== current) return;
      pointJob = undefined;
      updateSubmit();
      if (error) throw new Error(error);
      geometry.addPoint(result);
      closeFormula();
      return;
    }
    if (editingName) editExpression(editingName, text, inputMode);
    else addExpression(text, undefined, inputMode);
    closeFormula();
    revealPlot();
  } catch (error) {
    showText($('formula-error'), error.message || '未能绘图。');
    input.focus();
    $('formula-error').scrollIntoView({ block: 'nearest' });
  }
}
function addExpression(text, colorOverride, inputMode = 'hand', construction) {
  if (!graph) throw new Error('绘图组件尚未就绪，请等待坐标系加载完成后再试。');
  const color = colorOverride || colors[colorIndex % colors.length];
  const formula = construction?.result.formula ?? (inputMode === 'python' ? pythonToFormula(text) : text);
  const plotted = graph.plot(compileFormula(construction?.result.drawFormula ?? formula), color);
  const curve = { ...plotted, text, formula, inputMode, construction, color, visible: true };
  colorIndex++;
  curves.set(curve.name, curve);
  addCurveRow(curve);
  return curve;
}
function editExpression(name, text, inputMode = 'hand', construction) {
  const previous = curves.get(name);
  if (!previous) throw new Error('原曲线已被删除或替换，请重新选择需要编辑的曲线。');
  // Plot and validate first so an invalid edit never destroys the existing curve.
  const formula = construction?.result.formula ?? (inputMode === 'python' ? pythonToFormula(text) : text);
  const plotted = graph.plot(compileFormula(construction?.result.drawFormula ?? formula), previous.color);
  const replacement = { ...plotted, text, formula, inputMode, construction, color: previous.color, visible: previous.visible };
  graph.show(replacement.name, replacement.visible);
  const previousRow = document.querySelector(`.curve-row[data-name="${name}"]`);
  const associated = analysis.detachCurve(name);
  const linkedSource = calculator.referencesDerivativeSource(name);
  const isTeachingSource = linkedSource || derivativeGroup.sourceName === name;
  if (linkedSource || derivativeGroup.owns(name)) {
    const nextSource = isTeachingSource && replacement.kind === 'function' && !construction?.result.drawFormula ? replacement : undefined;
    calculator.invalidateDerivative(nextSource?.formula, name, nextSource?.name);
    derivativeGroup.clear();
  }
  graph.remove(name);
  const entries = Array.from(curves, ([key, curve]) => key === name ? [replacement.name, replacement] : [key, curve]);
  curves.clear(); for (const [key, curve] of entries) curves.set(key, curve);
  if (selected.delete(name)) selected.add(replacement.name);
  generatedDerivativeCurves = generatedDerivativeCurves.map((curve) => curve.name === name ? replacement : curve);
  addCurveRow(replacement, previousRow); selectionChanged();
  for (const result of associated) {
    const sources = result.sources.map(source => source === name ? replacement : curves.get(source));
    if (!analysis.calculate(result.command, sources, result.open)) {
      showText($('analysis-message'), '修改后的曲线不支持原分析项。');
    }
  }
}
function setCurveVisibility(curve, visible) {
  curve.visible = visible; graph.show(curve.name, visible);
  const row = document.querySelector(`.curve-row[data-name="${curve.name}"]`);
  if (row) {
    row.dataset.visible = String(visible);
    updateVisibilityButton(row.querySelector('[data-visibility]'), curve);
  }
  analysis.refreshVisibility(); lesson.refresh();
}
function removeCurve(name) {
  if (!curves.has(name)) return;
  if (derivativeGroup.owns(name) || calculator.referencesDerivativeSource(name)) {
    calculator.invalidateDerivative(undefined, name);
    derivativeGroup.clear();
  }
  analysis.detachCurve(name);
  graph.remove(name); curves.delete(name); selected.delete(name);
  document.querySelector(`.curve-row[data-name="${name}"]`)?.parentElement.remove();
  generatedDerivativeCurves = generatedDerivativeCurves.filter((curve) => curve.name !== name);
  updateCount(); selectionChanged();
}
function synchronizeDerivative(result, sourceName) {
  if (!result.teaching) {
    pendingDerivative = undefined;
    lesson.clear();
    $('derivative-status').textContent = '已保留可核验的式子和求导步骤，可按原式条件继续推导。';
    return;
  }
  pendingDerivative = { result, sourceName };
  if (!graph) { $('derivative-status').textContent = '导数已算出，坐标系就绪后自动同步。'; return; }
  const created = [];
  try {
    const teaching = result.teaching;
    let source = curves.get(sourceName);
    if (sourceName && !source) throw new Error('原函数已删除，请重新选择需要求导的函数。');
    if (!source) {
      source = addExpression(teaching.source, [34, 92, 212]);
      created.push(source);
    }
    created.push(addExpression(teaching.derivative, [199, 104, 19]));
    if (teaching.order > 1) created.push(addExpression(result.plots[1].formula, [130, 64, 166]));
    const derivatives = created.filter((curve) => curve !== source);
    lesson.start(graph, source, derivatives[0], teaching);
    derivativeGroup.clear();
    for (const curve of generatedDerivativeCurves) if (curve !== source) removeCurve(curve.name);
    generatedDerivativeCurves = created;
    derivativeGroup.mount(source, derivatives, teaching.order);
    $('derivative-status').textContent = teaching.order > 1 ? '已同步原函数、一阶导函数和所选高阶导函数；切线与变化率演示始终使用一阶导数。' : '原函数与一阶导函数已同步到坐标系。';
    pendingDerivative = undefined;
    $('derivative-status').dataset.state = 'ready';
  } catch (error) {
    for (const curve of created) removeCurve(curve.name);
    lesson.clear(); pendingDerivative = undefined;
    $('derivative-status').textContent = `公式结果已保留，暂不能同步教学图像：${error.message} 含参数时请先换成具体数值。`;
    $('derivative-status').dataset.state = 'error';
  }
}
$('formula-form').onsubmit = (event) => {
  event.preventDefault();
  plotFormula();
};
$('property').onchange = () => { $('analyze').disabled = !$('property').value; };
$('analyze').onclick = () => {
  const [name] = selected;
  if (selected.size === 1 && $('property').value) analysis.calculate($('property').value, [curves.get(name)]);
};
$('intersect').onclick = () => {
  if (selected.size === 2) analysis.calculate('Intersect', Array.from(selected, name => curves.get(name)));
};
function revealPlot() {
  if (matchMedia('(max-width: 620px)').matches) $('graph-workspace').scrollTop = 0;
}
$('place-point').addEventListener('click', revealPlot);
$('reset-view').onclick = () => { graph.resetView(); revealPlot(); };
$('clear-all').onclick = () => {
  pendingDerivative = undefined;
  calculator.reset(); lesson.clear(); closeFormula();
  derivativeGroup.clear();
  analysis.clear();
  construction.close(); geometry.clear();
  graph?.clear();
  curves.clear(); selected.clear(); generatedDerivativeCurves = []; colorIndex = 0;
  $('curves').replaceChildren();
  input.value = ''; draftVersion++;
  showText($('formula-error'), ''); showText($('analysis-message'), '');
  updateCount(); selectionChanged(); updateSubmit();
};
$('retry-graph').onclick = loadGraph;
$('differentiate-selected').onclick = () => {
  const curve = curves.get(selected.values().next().value);
  if (curve?.kind !== 'function') return;
  if (curve.construction?.result.drawFormula) analysis.calculate('Derivative', [curve]);
  else calculator.derive({ formula: curve.formula || curve.text, point: '1', order: 1 }, curve.name);
};
new ResizeObserver(resizeGraph).observe(graphHost);
window.addEventListener('resize', resizeGraph);
const sidebar = initializeSidebarResize((key, width) => settings.update({ [key]: width }));
const settings = initializeSettings((next, previous) => {
  if (next.sidebarWidth !== previous?.sidebarWidth || next.lessonWidth !== previous?.lessonWidth) sidebar.setWidths(next);
  document.documentElement.dataset.handHeight = next.handHeight;
  if (next.showAxes !== previous?.showAxes || next.showAxisLabels !== previous?.showAxisLabels) graph?.setAxes(next.showAxes, next.showAxisLabels);
  if (next.showGrid !== previous?.showGrid) graph?.setGrid(next.showGrid);
  if (next.lineWidth !== previous?.lineWidth) graph?.setLineWidth(next.lineWidth, [...curves.keys(), ...geometry.lineObjects()]);
  if (next.lessonFormulaPlacement !== previous?.lessonFormulaPlacement) derivativeGroup.setPlacement(next.lessonFormulaPlacement);
});
let returnWorkspace = 'graph-workspace';
const calculator = initializeCalculator(addExpression, {
  onDerivative: synchronizeDerivative,
  onEdit: () => { pendingDerivative = undefined; lesson.clear(); },
  onWorkspace(id, panel) {
    geometry.stopPicking();
    if (id !== 'graph-workspace') lesson.pause();
    const inSettings = id === 'settings-workspace';
    $('graph-heading').hidden = id !== 'graph-workspace';
    $('page-title').textContent = panel === 'curves-panel' ? '函数与图像' : '导数教学';
    positionIndicator();
    if (id === 'graph-workspace') {
      $('input-sidebar').scrollTop = 0;
      $('graph-workspace').scrollTop = 0;
      resizeGraph();
    }
    if (inSettings) {
      document.querySelector('.settings-scroll').scrollTop = 0;
      $('settings-title').focus();
    } else returnWorkspace = id;
  },
});
$('back-to-workspace').onclick = () => {
  calculator.workspace(returnWorkspace);
  navigation.querySelector('[aria-pressed="true"]').focus();
};
await settings.load();
loadGraph();
