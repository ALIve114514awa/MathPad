import { requestCalculation } from './calculator.mjs';
import { constructionConditions, constructionFields, curveForms, pointExpressions } from './construction.mjs';

export const constructionDescription = ({ formula, condition }) => condition ? `${formula}（${condition}）` : formula;

export function initializeCurveConstruction({ plot, getCurve, listPoints }) {
  const dialog = document.getElementById('construction-dialog');
  const form = dialog.querySelector('form');
  const type = form.elements.namedItem('type');
  const method = form.elements.namedItem('method');
  const fields = dialog.querySelector('#construction-fields');
  const preview = dialog.querySelector('#construction-preview');
  const prepare = dialog.querySelector('#preview-construction');
  const submit = dialog.querySelector('#submit-construction');
  const error = dialog.querySelector('#construction-error');
  let editing, prepared, job;
  const references = new Map();

  for (const [value, definition] of Object.entries(curveForms)) type.add(new Option(definition.label, value));

  function message(text = '', field) {
    error.textContent = text;
    error.hidden = !text;
    const control = field && form.elements.namedItem(field);
    if (control) {
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', 'construction-error');
      control.focus();
    }
  }

  function invalidate() {
    job?.cancel(); job = undefined; prepared = undefined;
    prepare.disabled = false; submit.disabled = true;
    preview.textContent = '';
    for (const control of fields.querySelectorAll('[aria-invalid]')) {
      control.removeAttribute('aria-invalid');
      control.removeAttribute('aria-describedby');
    }
    message();
  }

  function showFormula(result, properties) {
    prepared = { result, properties };
    preview.textContent = constructionDescription(result);
    submit.disabled = false;
  }

  function renderField(field, values) {
    const label = document.createElement('label');
    label.textContent = field.label;
    const control = document.createElement(field.choices ? 'select' : 'input');
    control.name = field.key;
    if (field.choices) {
      for (const [key, text] of field.choices) control.add(new Option(text, key));
    } else {
      control.maxLength = 100;
      control.autocomplete = 'off';
      control.spellcheck = false;
    }
    control.value = values[field.key] ?? field.initial;
    label.append(control);
    return label;
  }

  function renderPoint(condition, values, points, saved) {
    const group = document.createElement('fieldset');
    group.className = 'construction-point';
    const legend = document.createElement('legend');
    legend.textContent = condition.label;
    const coordinates = condition.coordinates.map(field => renderField(field, values));
    group.append(legend);
    const key = condition.coordinates[0].key;
    const snapshot = saved[key];
    if (points.length || snapshot) {
      const label = document.createElement('label');
      label.className = 'construction-point-picker';
      label.textContent = '引用已有点';
      const picker = document.createElement('select');
      picker.name = `point-${key}`;
      picker.add(new Option('手动输入', ''));
      if (snapshot) picker.add(new Option(`原构造用点 ${snapshot.title}`, 'snapshot'));
      for (const point of points) picker.add(new Option(point.title, point.name));
      function setReference(point) {
        if (point) references.set(key, point);
        else references.delete(key);
        coordinates.forEach(({ control }, index) => {
          control.placeholder = point ? pointExpressions(point)[index] : '';
          if (point) control.value = point.expressions?.[index] ?? '';
        });
      }
      picker.onchange = () => {
        setReference(picker.value === 'snapshot' ? snapshot : points.find(point => point.name === picker.value));
        invalidate();
      };
      for (const { control } of coordinates) control.oninput = () => { picker.value = ''; setReference(undefined); };
      if (snapshot) {
        picker.value = 'snapshot';
        setReference(snapshot);
      }
      label.append(picker);
      group.append(label);
    }
    group.append(...coordinates);
    return group;
  }

  function renderFields(values = {}, saved = {}) {
    invalidate();
    references.clear();
    method.parentElement.hidden = type.value !== 'line';
    const points = listPoints();
    const conditions = constructionConditions(type.value, method.value);
    fields.replaceChildren(...conditions.map(condition => condition.coordinates
      ? renderPoint(condition, values, points, saved)
      : renderField(condition, values)));
  }

  function open(name) {
    if (dialog.open) return;
    const curve = name ? getCurve(name) : undefined;
    editing = curve?.name;
    const previous = curve?.construction;
    type.value = previous?.type ?? 'line';
    method.value = previous?.method ?? 'points';
    renderFields(previous?.values, previous?.references);
    dialog.querySelector('h2').textContent = curve ? '编辑曲线特性' : '按特性绘图';
    submit.textContent = curve ? '保存修改并绘图' : '插入并绘图';
    if (previous) showFormula(previous.result, previous);
    dialog.showModal();
  }

  function close() {
    invalidate();
    editing = undefined;
    dialog.close();
  }

  async function calculate() {
    if (prepare.disabled) return;
    invalidate();
    const keys = constructionFields(type.value, method.value);
    const values = Object.fromEntries(keys.map(({ key }) => [key, form.elements.namedItem(key).value.trim()]));
    const properties = { type: type.value, method: method.value, values, references: Object.fromEntries(references) };
    prepare.disabled = true;
    preview.textContent = '正在计算方程…';
    const current = job = requestCalculation('construction', properties);
    const outcome = await current.promise;
    if (job !== current || !dialog.open) return;
    job = undefined;
    prepare.disabled = false;
    preview.textContent = '';
    if (outcome.error) message(outcome.error, outcome.field);
    else showFormula(outcome.result, properties);
  }

  type.onchange = method.onchange = () => renderFields();
  fields.oninput = invalidate;
  prepare.onclick = calculate;
  dialog.querySelector('#cancel-construction').onclick = close;
  dialog.oncancel = event => { event.preventDefault(); close(); };
  form.onsubmit = event => {
    event.preventDefault();
    if (!prepared) { calculate(); return; }
    try {
      plot({ ...prepared.properties, result: prepared.result }, editing);
      close();
    } catch (failure) { message(failure.message || '未能绘图。'); }
  };
  return { open, close };
}
