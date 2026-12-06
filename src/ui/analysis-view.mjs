import { availableProperties, supportsExactAnalysis } from './analysis-options.mjs';
import { renderCalculationMath, requestCalculation } from './calculator.mjs';

const states = {
  exact: '精确结论', none: '无实结果', infinite: '无穷多个解', partial: '已化简，仍待推导',
};

function resultCard(entry, result, markError) {
  const row = document.createElement('li');
  row.dataset.command = entry.command;
  row.dataset.status = result.status;
  const title = document.createElement('strong');
  title.textContent = entry.title;
  const status = document.createElement('small');
  status.className = 'analysis-status';
  status.textContent = states[result.status];
  row.append(title, status);
  if (result.message) {
    const message = document.createElement('p');
    message.textContent = result.message;
    row.append(message);
  }
  for (const item of result.answers) {
    const value = document.createElement('div');
    value.className = 'analysis-answer';
    if (item.label) {
      const label = document.createElement('small');
      label.textContent = item.label;
      value.append(label);
    }
    const expression = document.createElement('div');
    expression.className = 'analysis-math';
    expression.dataset.expression = item.plain;
    renderCalculationMath(expression, item.tex, item.plain);
    value.append(expression);
    row.append(value);
  }
  if (markError) {
    const notice = document.createElement('small');
    notice.textContent = '部分标记未能绘制，精确结果在此保留。';
    row.append(notice);
  }
  const details = document.createElement('details');
  details.className = 'analysis-proof';
  details.open = entry.open || result.status === 'partial';
  const summary = document.createElement('summary');
  summary.textContent = '查看推导';
  const steps = document.createElement('ol');
  steps.className = 'calculation-steps';
  for (const item of result.steps) {
    const step = document.createElement('li');
    step.append(document.createTextNode(item.text));
    if (item.tex || item.plain) {
      const expression = document.createElement('div');
      expression.className = 'analysis-math';
      renderCalculationMath(expression, item.tex, item.plain);
      step.append(expression);
    }
    steps.append(step);
  }
  details.append(summary, steps);
  row.append(details);
  return { row, details };
}

export function initializeAnalysis({ list, cancelButton, graph, getCurve, preferences, showMessage }) {
  const results = new Map();
  const pending = new Map();
  let active;

  function status(message = '') {
    list.ariaBusy = String(pending.size > 0);
    cancelButton.hidden = pending.size === 0;
    showMessage(pending.size ? '正在按教材推导…' : message);
  }
  function refreshVisibility() {
    for (const entry of results.values()) {
      const show = entry.sources.every(name => getCurve(name)?.visible);
      for (const name of entry.markers) graph()?.show(name, show);
    }
  }
  function removeResult(key) {
    const entry = results.get(key);
    if (!entry) return;
    for (const name of entry.markers) graph()?.remove(name);
    entry.row.remove();
    results.delete(key);
  }
  function removePending(key) {
    const entry = pending.get(key);
    if (active && entry === active.entry) {
      active.job.cancel();
      active = undefined;
    }
    pending.delete(key);
  }
  function finishEntry(entry, result) {
    const previous = results.get(entry.key);
    if (previous) entry.open = previous.details.open;
    let markers = [], markError = false;
    try {
      markers = graph()?.markResults(result.markers) ?? [];
      markError = markers.length !== result.markers.length;
    } catch { markError = true; }
    removeResult(entry.key);
    const card = resultCard(entry, result, markError);
    results.set(entry.key, { ...entry, ...card, markers });
    list.prepend(card.row);
    refreshVisibility();
  }
  function next() {
    if (active || !pending.size) return;
    const entry = pending.values().next().value;
    const job = requestCalculation('curve', entry.input);
    active = { entry, job };
    void job.promise.then(response => {
      if (active?.job !== job) return;
      active = undefined;
      pending.delete(entry.key);
      if (response.result && entry.sources.every(name => getCurve(name))) finishEntry(entry, response.result);
      status(response.error || '');
      next();
    });
  }
  function calculate(command, curves, open = false) {
    if (!curves.every(supportsExactAnalysis)) return false;
    const label = { Intersect: '交点', Derivative: '求导' }[command] ?? availableProperties(curves[0]).find(([key]) => key === command)?.[1];
    if (!label) return false;
    const sources = curves.map(curve => curve.name);
    const key = [command, ...[...sources].sort()].join(':');
    removePending(key);
    let range;
    try { range = graph()?.visibleRange(); } catch {}
    const title = `${label} · ${curves.map(curve => curve.text).join(' 与 ')}`;
    pending.set(key, {
      key, command, title, sources, open,
      input: {
        command,
        formulas: curves.map(curve => curve.formula),
        symbolic: curves.map(curve => {
          const result = curve.construction?.result;
          return result?.drawFormula ? { condition: result.condition } : null;
        }),
        preferences: preferences(), range,
      },
    });
    status();
    next();
    return true;
  }
  function detachCurve(name) {
    const work = new Map([...results, ...pending]);
    const affected = [];
    for (const [key, item] of work) {
      if (!item.sources.includes(name)) continue;
      affected.push({ command: item.command, sources: item.sources, open: results.get(key)?.details.open ?? item.open });
      removePending(key);
      removeResult(key);
    }
    if (affected.length) status();
    next();
    return affected;
  }
  function cancel() {
    for (const key of pending.keys()) removePending(key);
    status('本次计算已取消。');
  }
  cancelButton.onclick = cancel;
  return {
    calculate, detachCurve, refreshVisibility,
    clear() {
      cancel();
      for (const key of results.keys()) removeResult(key);
      status();
    },
  };
}
