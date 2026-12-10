import { requestCalculation } from './calculator.mjs';
import { connectionState, pointExpressions, twoPointEquation } from './construction.mjs';

const connectionLabels = { segment: '线段', line: '直线', arc: '三点圆弧', adjustable: '可调圆弧' };
const issues = {
  coincident: '所选点重合，请移动点后再试。',
  collinear: '三点共线，请移动经过点以绘制圆弧。',
  unavailable: '当前点的位置无法绘制连线。',
};

function pointLabel(index) {
  const letter = String.fromCharCode(65 + index % 26);
  return index < 26 ? letter : `${letter}${Math.floor(index / 26)}`;
}

function describePoint(point) {
  return `${point.label} = (${pointExpressions(point).join(', ')})`;
}

function button(text, action) {
  const control = document.createElement('button');
  control.textContent = text;
  control.type = 'button';
  control.onclick = action;
  return control;
}

function entry(list, name, color, remove, show, edit) {
  const row = document.createElement('li');
  row.className = 'geometry-row';
  row.dataset.name = name;
  row.dataset.visible = 'true';
  const primary = document.createElement('span');
  primary.className = 'geometry-label';
  const dot = document.createElement('span');
  dot.className = 'curve-color';
  dot.style.backgroundColor = `rgb(${color.join(',')})`;
  const label = document.createElement('span');
  const detail = document.createElement('small');
  detail.hidden = true;
  primary.append(dot, label, detail);
  const visibility = button('隐藏', () => {
    const visible = row.dataset.visible !== 'true';
    show(visible);
    row.dataset.visible = String(visible);
    visibility.textContent = visible ? '隐藏' : '显示';
  });
  visibility.dataset.visibility = '';
  const deletion = button('删除', remove);
  deletion.dataset.remove = '';
  row.append(primary, visibility, deletion);
  if (edit) {
    const editPoint = button('编辑', edit);
    editPoint.dataset.edit = '';
    primary.after(editPoint);
  }
  list.append(row);
  return { row, label, detail };
}

export function initializeGeometry({ getGraph, nextColor }) {
  const $ = id => document.getElementById(id);
  const points = new Map();
  const connections = new Set();
  const selected = new Set();
  const place = $('place-point');
  const overlay = $('point-placement');
  const form = $('point-edit-form');
  const dialog = $('point-edit-dialog');
  const tools = Array.from($('connection-tools').querySelectorAll('[data-connection]'));
  let nextPoint = 0;
  let nextControl = 1;
  let editing, job, paintFrame;

  function message(text = '') {
    $('geometry-message').textContent = text;
    $('geometry-message').hidden = !text;
  }

  function updateTools() {
    $('geometry-empty').hidden = points.size > 0;
    $('connection-tools').hidden = points.size < 2;
    for (const control of tools) control.disabled = selected.size !== (control.dataset.connection === 'arc' ? 3 : 2);
    let index = 1;
    for (const name of selected) points.get(name).order.textContent = index++;
  }

  function setPicking(active) {
    overlay.hidden = !active;
    place.setAttribute('aria-pressed', String(active));
    $('point-placement-hint').hidden = !active;
  }

  function closeEditor() {
    job?.cancel(); job = undefined; editing = undefined;
    dialog.close();
  }

  function openEditor(point) {
    editing = point;
    $('point-edit-title').textContent = `编辑点 ${point.label}`;
    $('point-edit-error').hidden = true;
    for (const [index, key] of ['x', 'y'].entries()) {
      form.elements[key].value = point.expressions?.[index] ?? '';
      form.elements[key].placeholder = pointExpressions(point)[index];
      form.elements[key].removeAttribute('aria-invalid');
    }
    $('save-point').disabled = false;
    dialog.showModal();
  }

  function refreshConnection(connection) {
    const graph = getGraph();
    const nodes = connection.points.map(point => point.coords);
    if (connection.control) nodes.splice(1, 0, graph.readPoint(connection.control));
    let state = connectionState(connection.kind, nodes);
    if (!graph.showConnection(connection, state, connection.visible)) state = 'unavailable';
    connection.row.dataset.state = state;
    let description = issues[state] ?? '';
    if (state === 'line' || (state === 'segment' && connection.kind === 'segment')) {
      const parameters = connection.points.map(({ label, expressions }) => ({ label, expressions }));
      const key = JSON.stringify(parameters);
      if (key !== connection.equationKey) {
        connection.job?.cancel();
        connection.job = undefined;
        connection.equationKey = key;
        connection.equation = twoPointEquation(state, parameters);
        if (parameters.every(point => point.expressions)) {
          const current = connection.job = requestCalculation('connection', { kind: state, points: parameters });
          void current.promise.then(({ result }) => {
            if (connection.job !== current || !result) return;
            connection.job = undefined;
            connection.equation = result.equation;
            connection.detail.textContent = result.equation;
          });
        }
      }
      description = connection.equation;
    } else if (!description && connection.kind === 'adjustable') {
      description = `拖动 ${connection.controlLabel} 改变弧形`;
    }
    if (issues[state]) {
      connection.job?.cancel();
      connection.job = connection.equationKey = undefined;
    }
    connection.detail.textContent = description;
    connection.detail.hidden = !description;
  }

  function scheduleConnections() {
    if (paintFrame !== undefined || !connections.size) return;
    paintFrame = requestAnimationFrame(() => {
      paintFrame = undefined;
      for (const connection of connections) refreshConnection(connection);
    });
  }

  function removeConnection(connection) {
    connection.job?.cancel(); connection.job = undefined;
    connection.unwatch?.();
    getGraph().removeConnection(connection);
    connections.delete(connection);
    connection.row.remove();
  }

  function removePoint(point) {
    if (editing === point) closeEditor();
    for (const connection of connections) if (connection.points.includes(point)) removeConnection(connection);
    point.unwatch();
    getGraph().remove(point.name);
    points.delete(point.name);
    selected.delete(point.name);
    point.row.remove();
    message();
    updateTools();
  }

  function displayPoint(point) {
    point.row.title = point.text.textContent = describePoint(point);
  }

  function addPoint({ coords, expressions }) {
    const graph = getGraph();
    const label = pointLabel(nextPoint);
    const rgb = nextColor();
    const name = graph.createPoint(coords, label, rgb);
    nextPoint++;
    const point = { name, label, coords: graph.readPoint(name), expressions };
    const element = entry($('points'), name, rgb, () => removePoint(point), visible => graph.show(name, visible), () => openEditor(point));
    point.row = element.row;
    point.text = element.label;
    point.row.classList.add('point-row');
    point.row.dataset.label = label;
    const chooser = document.createElement('label');
    chooser.className = 'point-chooser';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.setAttribute('aria-label', `选择点 ${label}`);
    point.order = document.createElement('span');
    point.order.className = 'point-order';
    point.order.setAttribute('aria-hidden', 'true');
    chooser.append(check, point.order);
    point.row.prepend(chooser);
    check.onchange = () => {
      if (check.checked) selected.add(name);
      else { selected.delete(name); point.order.textContent = ''; }
      point.row.dataset.selected = String(check.checked);
      message();
      updateTools();
    };
    point.unwatch = graph.watchPoint(name, current => {
      if (point.moving || !current.every(Number.isFinite) || current.every((value, index) => point.coords[index] === value)) return;
      point.coords = current;
      point.expressions = undefined;
      displayPoint(point);
      for (const connection of connections) {
        if (!connection.points.includes(point) || !connection.job) continue;
        connection.job.cancel(); connection.job = connection.equationKey = undefined;
      }
      scheduleConnections();
    });
    points.set(name, point);
    displayPoint(point);
    message();
    updateTools();
  }

  function connect(kind) {
    const graph = getGraph();
    const picked = Array.from(selected, name => points.get(name));
    const state = connectionState(kind === 'adjustable' ? 'segment' : kind, picked.map(point => point.coords));
    if (issues[state]) { message(issues[state]); return; }
    const rgb = nextColor();
    const controlLabel = kind === 'adjustable' ? `M${nextControl}` : undefined;
    try {
      const linked = graph.createConnection(kind, picked.map(point => point.name), rgb, controlLabel);
      const connection = { ...linked, kind, points: picked, controlLabel, visible: true };
      const element = entry($('connections'), Object.values(linked.shapes)[0], rgb, () => removeConnection(connection), visible => {
        connection.visible = visible;
        refreshConnection(connection);
      });
      Object.assign(connection, element);
      connection.label.textContent = `${connectionLabels[kind]} ${picked.map(point => point.label).join('–')}`;
      connection.row.dataset.kind = kind;
      if (connection.control) {
        nextControl++;
        connection.row.dataset.control = connection.control;
        connection.unwatch = graph.watchPoint(connection.control, scheduleConnections);
      }
      connections.add(connection);
      refreshConnection(connection);
      if (kind === 'segment' || kind === 'line') connection.row.scrollIntoView({ block: 'nearest' });
      message();
    } catch (error) { message(error.message || '无法绘制连线。'); }
  }

  for (const control of tools) control.onclick = () => connect(control.dataset.connection);
  place.onclick = () => setPicking(overlay.hidden);
  overlay.onclick = event => {
    const bounds = overlay.getBoundingClientRect();
    try {
      const coords = getGraph().pointAt(event.clientX - bounds.left, event.clientY - bounds.top);
      addPoint({ coords });
      setPicking(false);
    } catch (error) { message(error.message); }
  };
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !overlay.hidden && !document.querySelector('dialog[open]')) {
      setPicking(false);
      place.focus();
    }
  });

  $('cancel-point').onclick = closeEditor;
  dialog.oncancel = event => { event.preventDefault(); closeEditor(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!editing || job) return;
    $('point-edit-error').hidden = true;
    $('save-point').disabled = true;
    const values = { x: form.elements.x.value, y: form.elements.y.value };
    const current = job = requestCalculation('construction', { type: 'point', values });
    const { result, error, field } = await current.promise;
    if (job !== current) return;
    job = undefined;
    $('save-point').disabled = false;
    if (error) {
      $('point-edit-error').textContent = error;
      $('point-edit-error').hidden = false;
      if (field) {
        form.elements[field].setAttribute('aria-invalid', 'true');
        form.elements[field].focus();
      }
      return;
    }
    const graph = getGraph();
    editing.moving = true;
    try { graph.movePoint(editing.name, result.coords); }
    finally { editing.moving = false; }
    editing.coords = graph.readPoint(editing.name);
    editing.expressions = result.expressions;
    displayPoint(editing);
    for (const connection of connections) if (connection.points.includes(editing)) refreshConnection(connection);
    closeEditor();
  };
  form.oninput = event => {
    event.target.removeAttribute('aria-invalid');
    $('point-edit-error').hidden = true;
    if (job) {
      job.cancel(); job = undefined;
      $('save-point').disabled = false;
    }
  };

  return {
    addPoint,
    listPoints() {
      return Array.from(points.values(), point => ({
        name: point.name,
        label: point.label,
        title: describePoint(point),
        coords: point.coords.slice(),
        expressions: point.expressions?.slice(),
      }));
    },
    setReady(ready) { place.disabled = !ready; },
    stopPicking() { setPicking(false); },
    lineObjects() { return Array.from(connections).flatMap(connection => Object.values(connection.shapes)); },
    clear() {
      closeEditor();
      setPicking(false);
      if (paintFrame !== undefined) cancelAnimationFrame(paintFrame);
      paintFrame = undefined;
      for (const point of points.values()) point.unwatch();
      for (const connection of connections) {
        connection.job?.cancel(); connection.job = undefined;
        connection.unwatch?.();
      }
      points.clear(); connections.clear(); selected.clear();
      nextPoint = 0; nextControl = 1;
      $('points').replaceChildren(); $('connections').replaceChildren();
      message(); updateTools();
    },
  };
}
