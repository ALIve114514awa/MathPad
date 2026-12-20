import { analysisMethods } from './analysis-options.mjs';

const $ = id => document.getElementById(id);
const numeric = new Set(['retractDelay', 'sidebarWidth', 'lessonWidth', 'lineWidth', 'lessonDuration']);

function initializeCategories() {
  const nav = $('settings-nav');
  const tabs = [...nav.querySelectorAll('[role="tab"]')];
  const narrow = matchMedia('(max-width: 740px)');
  const updateOrientation = () => nav.setAttribute('aria-orientation', narrow.matches ? 'horizontal' : 'vertical');
  narrow.addEventListener('change', updateOrientation);
  updateOrientation();

  function select(active) {
    for (const tab of tabs) {
      const selected = tab === active;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute('aria-selected', String(selected));
      $(tab.getAttribute('aria-controls')).hidden = !selected;
    }
    document.querySelector('.settings-scroll').scrollTop = 0;
    $('settings-status').textContent = '';
  }
  for (const tab of tabs) tab.onclick = () => select(tab);
  nav.addEventListener('keydown', event => {
    const i = tabs.indexOf(event.target);
    if (i < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const stride = narrow.matches ? 3 : 1;
    const target = {
      Home: 0, End: tabs.length - 1, ArrowLeft: i - 1, ArrowRight: i + 1,
      ArrowUp: i - stride, ArrowDown: i + stride,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = tabs[(target + tabs.length) % tabs.length];
    select(next);
    next.focus();
  });
}

// The other worktree shares the Electron profile and only retains known settings.json keys.
// Keep these renderer preferences independent of its schema.
function initializeAppearance(status, showError) {
  const storageKey = 'mathpad.ui.appearance.v1';
  const panel = $('appearance');
  const radios = [...panel.querySelectorAll('input[type="radio"]')];
  const defaults = Object.fromEntries(radios.filter(item => item.defaultChecked).map(item => [item.name, item.value]));
  const current = { ...defaults };
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    showError('无法读取外观偏好，已使用默认外观。');
  }
  for (const radio of radios) {
    if (saved?.[radio.name] === radio.value) current[radio.name] = radio.value;
  }

  function render() {
    Object.assign(document.documentElement.dataset, current);
    for (const radio of radios) radio.checked = current[radio.name] === radio.value;
    $('accent-name').textContent = panel.querySelector('[name="accent"]:checked').ariaLabel;
    $('reset-appearance').disabled = radios.every(item => item.checked === item.defaultChecked);
  }

  function save(next, message) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      render();
      status.textContent = '';
      showError('外观未能保存，已保留原来的外观。');
      return;
    }
    Object.assign(current, next);
    render();
    showError('');
    status.textContent = message;
  }

  const reset = message => save(defaults, message);
  panel.addEventListener('change', ({ target }) => {
    if (radios.includes(target)) save({ ...current, [target.name]: target.value }, '已保存。');
  });
  $('reset-appearance').onclick = () => reset('已恢复默认外观。');
  render();
  return reset;
}

function readLegacyWidths() {
  try {
    return {
      sidebarWidth: Math.round(Number(localStorage.getItem('mathpad.sidebarWidth'))),
      lessonWidth: Math.round(Number(localStorage.getItem('mathpad.lessonWidth'))),
    };
  } catch { return {}; }
}

export function initializeSettings(onChange) {
  initializeCategories();
  const bridge = window.mathPadSettings;
  const methods = $('analysis-methods');
  for (const [key, [label, choices]] of Object.entries(analysisMethods)) {
    if (choices.length === 2) {
      const group = document.createElement('div');
      group.className = 'setting-choices';
      group.setAttribute('role', 'radiogroup');
      group.setAttribute('aria-label', label);
      const name = document.createElement('span');
      name.textContent = label;
      group.append(name);
      for (const [value, text] of choices) {
        const option = document.createElement('label');
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = radio.dataset.setting = key;
        radio.value = value;
        option.append(radio, text);
        group.append(option);
      }
      methods.append(group);
      continue;
    }
    const row = document.createElement('label');
    row.className = 'setting-row';
    const select = document.createElement('select');
    select.dataset.setting = key;
    select.append(...choices.map(([value, text]) => new Option(text, value)));
    row.append(label, select);
    methods.append(row);
  }
  const controls = Array.from(document.querySelectorAll('[data-setting]'));
  const error = $('settings-error');
  const status = $('settings-status');
  let values;

  function showError(message) {
    error.textContent = message;
    error.hidden = !message;
  }

  function render() {
    if (!values) return;
    for (const control of controls) {
      const value = values[control.dataset.setting];
      if (control.type === 'checkbox') control.checked = value;
      else if (control.type === 'radio') control.checked = control.value === value;
      else control.value = String(value);
    }
    document.querySelector('[data-setting="retractDelay"]').disabled = !values.retractBall;
    document.querySelector('[data-setting="showAxisLabels"]').disabled = !values.showAxes;
  }

  function apply(next) {
    const previous = values;
    values = next;
    render();
    onChange(next, previous);
  }

  async function perform(action, message) {
    showError('');
    status.textContent = '';
    try {
      const result = await action();
      if (result.error) throw new Error(result.error);
      status.textContent = message;
      return true;
    } catch (error) {
      render();
      showError(error.message || '设置未能保存。');
      return false;
    }
  }

  const update = patch => perform(() => bridge.update(patch), '已保存。');
  for (const control of controls) {
    control.onchange = () => {
      const key = control.dataset.setting;
      if (!control.validity.valid || (control.type === 'number' && !control.value)) {
        render();
        showError(`请输入 ${control.min} 至 ${control.max} 之间的整数。`);
        return;
      }
      const value = control.type === 'checkbox' ? control.checked : numeric.has(key) ? Number(control.value) : control.value;
      void update({ [key]: value });
    };
  }
  const resetAppearance = initializeAppearance(status, showError);
  $('reset-settings').onclick = async () => {
    if (window.confirm('将所有设置恢复为默认值？当前工作台内容会保留。') && await perform(bridge.reset, '')) {
      resetAppearance('已恢复默认设置。');
    }
  };
  $('reset-ball-position').onclick = () => { void perform(bridge.resetBallPosition, '悬浮球已回到左侧中间。'); };
  bridge.onChange(apply);
  bridge.onError(showError);

  return {
    get values() { return values; },
    update,
    async load() {
      try {
        const result = await bridge.load(readLegacyWidths());
        if (!values) apply(result.values);
        showError(result.error || '');
        $('open-settings').disabled = false;
      } catch (error) {
        showError(`无法加载设置：${error.message}`);
      }
    },
  };
}
