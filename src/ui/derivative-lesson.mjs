import { requestCalculation } from './calculator.mjs';
import { createDerivativeModel, evaluateConstant, lessonDivisors } from './derivative-model.mjs';
import { exactNumerals, fractionText } from './exact-math.mjs';

const $ = (id) => document.getElementById(id);
function lessonStep(index, sign) {
  if (index % 100 === 0) {
    const exponent = index / 100;
    return exponent < 0 ? fractionText(BigInt(sign), 10n ** BigInt(-exponent)) : String(BigInt(sign) * 10n ** BigInt(exponent));
  }
  return `${sign < 0 ? '-' : ''}10^(${fractionText(BigInt(index), 100n)})`;
}

export function initializeDerivativeLesson(onVisibility, getDuration, onLines) {
  let model, scene, source, derived, teaching, frame, sign = 1, a = 1, aExpression, lastState;
  let job, timer, requestKey, exact, inputError = '';
  const host = $('derivative-teaching');
  const aInput = $('lesson-a'), aSlider = $('lesson-a-slider'), hSlider = $('lesson-h');

  function cancelExact() {
    clearTimeout(timer); timer = undefined;
    job?.cancel(); job = undefined;
  }

  function pause() {
    const playing = frame !== undefined;
    cancelAnimationFrame(frame); frame = undefined;
    $('lesson-play').textContent = '播放 h → 0';
    $('lesson-play').setAttribute('aria-pressed', 'false');
    if (playing) refresh();
  }

  function scheduleExact(step) {
    if (!requestKey || exact || job || timer !== undefined || frame !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      const current = job = requestCalculation('lesson', { formula: teaching.source, derivative: teaching.derivative, point: aExpression, step });
      void current.promise.then(({ result }) => {
        if (job !== current) return;
        job = undefined;
        exact = result ?? {};
        refresh();
      });
    }, 120);
  }

  function refresh() {
    if (!model) return;
    try {
      const index = Math.round(100 * Number(hSlider.value));
      const step = lessonStep(index, sign);
      const key = aExpression === undefined ? undefined : `${aExpression}|${step}`;
      if (key !== requestKey) {
        cancelExact(); exact = undefined; requestKey = key;
      }
      const state = model.at(a, sign * 10 ** (index / 100));
      if (exact?.locationDefined === false || exact?.pointDefined === false) {
        state.pointValid = state.tangentValid = state.secantValid = false;
      }
      if (exact?.boundary || exact?.tangentDefined === false) state.tangentValid = false;
      if (exact?.secantDefined === false) state.secantValid = false;
      lastState = state;
      $('lesson-show-derivative').checked = derived.visible;
      const point = exact?.a ?? aExpression ?? 'a';
      if (document.activeElement !== aInput) aInput.value = aExpression === undefined ? '' : point;
      aInput.placeholder = aExpression === undefined ? 'a（图上取点）' : '';
      aSlider.min = Math.min(-5, Math.floor(a - 1)); aSlider.max = Math.max(5, Math.ceil(a + 1)); aSlider.value = a;
      aSlider.setAttribute('aria-valuetext', point);
      hSlider.setAttribute('aria-valuetext', step);
      $('lesson-h-value').textContent = step;
      $('lesson-direction').textContent = sign === 1 ? '从右侧趋近' : '从左侧趋近';
      const f = `f(${point})`;
      const delta = `f((${point})+(${step})) − ${f}`;
      const difference = `(${delta})/(${step})`;
      const pointUnavailable = exact?.pointDefined === false || exact?.locationDefined === false;
      const tangentUnavailable = pointUnavailable || exact?.boundary || exact?.tangentDefined === false;
      const secantUnavailable = pointUnavailable || exact?.secantDefined === false;
      const fields = [
        pointUnavailable ? 'f(a) 未定义' : point === 'a' ? f : `f(a) = ${exact?.y ?? f}`,
        `Δx = ${step}`,
        `Δy = ${secantUnavailable ? '未定义' : exact?.deltaY ?? delta}`,
        `割线斜率 = ${secantUnavailable ? '未定义' : exact?.secantSlope ?? difference}`,
        `一阶导数 f′(a) = ${tangentUnavailable ? '待按定义判断' : exact?.slope ?? `f′(${point})`}`,
      ];
      $('lesson-readout').replaceChildren(...fields.map(text => {
        const field = document.createElement('span'); field.textContent = text; return field;
      }));
      let notice = '按当前取值检查原式的实数定义域，再计算差商。';
      if (exact?.locationDefined === false) notice = '取点 a 须为有定义的实数。';
      else if (pointUnavailable) notice = 'a 不在原函数的实数定义域内。';
      else if (exact?.boundary) notice = '此点位于绝对值或符号函数的分界，请比较左、右差商的极限。';
      else if (tangentUnavailable) notice = '该点的导数式没有有限实数值，请按定义判断。';
      else if (exact?.slopeSign === 0) notice = '切线水平。可继续比较该点两侧的函数值，判断是否为极值点。';
      else if (exact?.slopeSign === 1) notice = '瞬时变化率为正，切线向右上方倾斜。';
      else if (exact?.slopeSign === -1) notice = '瞬时变化率为负，切线向右下方倾斜。';
      if (exact?.secantDefined === false) notice += ' a+h 不在定义域内，请调整 h。';
      $('lesson-notice').textContent = inputError || notice;
      $('lesson-notice').dataset.invalid = String(Boolean(inputError || tangentUnavailable || secantUnavailable));
      $('lesson-table').tBodies[0].replaceChildren(...lessonDivisors.map((divisor, i) => {
        const row = document.createElement('tr');
        const side = direction => pointUnavailable ? '未定义'
          : exact?.sides?.[i]?.[direction === '−' ? 0 : 1] ?? `(f((${point}) ${direction} 1/${divisor}) − ${f})/(${direction}1/${divisor})`;
        for (const value of [`1/${divisor}`, side('−'), side('+')]) row.insertCell().textContent = value;
        return row;
      }));
      host.dataset.a = point; host.dataset.h = step;
      host.dataset.slope = tangentUnavailable ? '未定义' : exact?.slope ?? '';
      host.dataset.secant = secantUnavailable ? '未定义' : exact?.secantSlope ?? '';
      const tangent = $('lesson-show-tangent').checked;
      scene.update(state, {
        tangent,
        derivativeVisible: $('lesson-show-derivative').checked,
        visible: source.visible,
      });
      onLines({
        tangent: { equation: pointUnavailable ? '此处切线未定义'
          : tangentUnavailable ? '此处切线待按定义判断' : exact?.tangent ?? `y − ${f} = f′(${point})(x − (${point}))`,
          valid: state.tangentValid, visible: source.visible && tangent },
        secant: { equation: secantUnavailable ? '当前割线未定义' : exact?.secant ?? `y − ${f} = [${difference}](x − (${point}))`,
          valid: state.secantValid, visible: source.visible },
      });
      scheduleExact(step);
    } catch (error) {
      cancelAnimationFrame(frame); frame = undefined; onLines(undefined);
      $('lesson-notice').textContent = error.message; $('lesson-notice').dataset.invalid = 'true';
    }
  }
  function clear() {
    scene?.dispose(); model = scene = source = derived = teaching = undefined;
    pause(); cancelExact();
    lastState = exact = requestKey = undefined;
    inputError = ''; aInput.removeAttribute('aria-invalid');
    for (const key of ['a', 'h', 'slope', 'secant']) delete host.dataset[key];
    host.hidden = true;
    onLines(undefined);
  }
  aInput.oninput = () => {
    pause();
    try {
      const value = evaluateConstant(aInput.value);
      if (!Number.isFinite(value) || Math.abs(value) > 10000) throw new Error('取点须为 −10000 到 10000 之间的实数。');
      a = value; aExpression = exactNumerals(aInput.value.trim()); inputError = '';
      aInput.removeAttribute('aria-invalid');
    } catch {
      inputError = '请输入 −10000 到 10000 之间的实数表达式。';
      aInput.setAttribute('aria-invalid', 'true');
    }
    refresh();
  };
  aInput.onblur = () => { if (!inputError) refresh(); };
  aSlider.oninput = () => {
    pause(); a = Number(aSlider.value); aExpression = fractionText(BigInt(Math.round(100 * a)), 100n);
    inputError = ''; aInput.removeAttribute('aria-invalid'); refresh();
  };
  hSlider.oninput = () => { pause(); refresh(); };
  $('lesson-direction').onclick = () => { pause(); sign *= -1; refresh(); };
  $('lesson-show-tangent').onchange = refresh;
  $('lesson-show-derivative').onchange = () => { if (derived) onVisibility(derived, $('lesson-show-derivative').checked); };
  $('lesson-clear').onclick = clear;
  $('lesson-focus').onclick = () => scene?.focus(lastState);
  $('lesson-play').onclick = () => {
    if (!model) return;
    if (frame !== undefined) return pause();
    const begin = performance.now();
    const duration = getDuration();
    const start = Math.max(0, Number(hSlider.value));
    let previous = 0;
    $('lesson-play').textContent = '暂停演示'; $('lesson-play').setAttribute('aria-pressed', 'true');
    function animate(time) {
      const progress = Math.min(1, (time - begin) / duration);
      if (time - previous > 45 || progress === 1) {
        hSlider.value = String(start + (-3 - start) * progress); refresh(); previous = time;
      }
      if (progress < 1 && model) frame = requestAnimationFrame(animate);
      else pause();
    }
    frame = requestAnimationFrame(animate);
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  $('lesson-definition-math').textContent = 'f′(a) = lim[h→0] (f(a+h)−f(a))/h，h≠0';
  window.katex?.render("f'(a)=\\lim_{h\\to0}\\frac{f(a+h)-f(a)}{h},\\quad h\\ne0", $('lesson-definition-math'), { throwOnError: false, trust: false });
  return {
    start(graph, original, derivative, lesson) {
      const nextModel = createDerivativeModel(lesson.source, lesson.derivative);
      clear(); source = original; derived = derivative; model = nextModel; teaching = lesson;
      a = Number.isFinite(lesson.point) ? lesson.point : 0;
      aExpression = Number.isFinite(lesson.point) ? lesson.pointExpression : '0';
      sign = 1; hSlider.value = '0';
      $('lesson-show-tangent').checked = $('lesson-show-derivative').checked = true;
      scene = graph.teach(derivative, (x) => {
        pause(); a = x; aExpression = undefined; inputError = ''; aInput.removeAttribute('aria-invalid'); refresh();
      });
      host.hidden = false;
      host.querySelector('.legend-source').style.color = `rgb(${source.color.join(',')})`;
      $('lesson-question').textContent = teaching.source === 'x^3'
        ? '观察 a=0：切线水平，函数在两侧仍继续上升。导数为零一定是极值吗？'
        : teaching.source === 'abs(x)'
          ? '观察 a=0 的左右差商：它们是否趋于同一个值？此处能画出唯一切线吗？'
          : '先猜切线向上还是向下。让 B 靠近 A，比较割线斜率与 f′(a)；移动 a，观察导函数上的对应点。';
      refresh();
      const currentScene = scene;
      requestAnimationFrame(() => requestAnimationFrame(() => { if (scene === currentScene) scene.focus(lastState); }));
    },
    refresh, pause, clear,
  };
}
