import { plotTypes } from './analysis-options.mjs';
import { createAxisLabels } from './axis-labels.mjs';

export const lessonLineColors = { tangent: [17, 124, 91], secant: [130, 64, 166] };

function graphNumber(value) {
  const [mantissa, exponent] = String(value).split('e');
  return exponent === undefined ? mantissa : `((${mantissa})*10^(${exponent}))`;
}

export function createGraph(api, preferences, axisLayer) {
  let nextId = 1;
  let lineWidth = preferences?.lineWidth ?? 4;

  function view() {
    const properties = api.getViewProperties(1);
    return typeof properties === 'string' ? JSON.parse(properties) : properties;
  }

  function visibleRange() {
    const { xMin, width, invXscale } = view();
    const xMax = xMin + width * invXscale;
    if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMin >= xMax) {
      throw new Error('无法读取坐标系范围，请重置视图后再试。');
    }
    return [xMin, xMax];
  }

  const hideTooltip = name => api.evalCommand(`SetTooltipMode(${name},2)`);

  function run(command, keep, allowUndefined = false) {
    const before = new Set(api.getAllObjectNames());
    try {
      api.evalCommandGetLabels(command);
      return api.getAllObjectNames().filter((name) => {
        if (before.has(name)) return false;
        if ((allowUndefined || api.isDefined(name)) && keep(name, api.getObjectType(name))) {
          hideTooltip(name);
          return true;
        }
        api.deleteObject(name);
        return false;
      });
    } catch (error) {
      for (const name of api.getAllObjectNames()) {
        if (!before.has(name)) api.deleteObject(name);
      }
      throw error;
    }
  }

  function createPoint(coords, label, rgb) {
    const name = `Point${nextId++}`;
    const definition = `${name}=(${coords.map(graphNumber).join(',')})`;
    if (!run(definition, (object, type) => object === name && type === 'point').length) {
      throw new Error('无法放置点，请检查坐标。');
    }
    api.setFixed(name, false, true);
    api.setCaption(name, label);
    api.setLabelStyle(name, 3);
    api.setLabelVisible(name, true);
    api.setPointSize(name, 5);
    api.setColor(name, ...rgb);
    api.setLayer(name, 5);
    return name;
  }

  const readPoint = name => [api.getXcoord(name), api.getYcoord(name)];

  function connectionShape(definition, rgb, allowUndefined = false) {
    const name = `Shape${nextId++}`;
    if (!run(`${name}=${definition}`, object => object === name, allowUndefined).length) throw new Error('无法绘制连线，请检查选中的点。');
    api.setColor(name, ...rgb);
    api.setLineThickness(name, lineWidth);
    api.setLabelVisible(name, false);
    return name;
  }

  function removeConnection({ shapes, control }) {
    for (const name of Object.values(shapes)) if (api.exists(name)) api.deleteObject(name);
    if (control && api.exists(control)) api.deleteObject(control);
  }

  api.setRounding('6');
  api.setErrorDialogsActive(false);
  api.setAxesVisible(preferences?.showAxes ?? true, preferences?.showAxes ?? true);
  api.setGridVisible(preferences?.showGrid ?? true);
  const axisLabels = createAxisLabels(api, axisLayer, view, preferences);
  return {
    setAxes(visible, labels) { api.setAxesVisible(visible, visible); axisLabels.setVisible(visible, labels); },
    setGrid(visible) { api.setGridVisible(visible); },
    setLineWidth(width, names) {
      lineWidth = width;
      api.setRepaintingActive(false);
      try { for (const name of names) api.setLineThickness(name, width); }
      finally { api.setRepaintingActive(true); }
    },
    resetView() {
      const { width, height } = view();
      const scale = Math.max(14 / width, 10 / height);
      api.setCoordSystem(-scale * width / 2, scale * width / 2, -scale * height / 2, scale * height / 2);
      axisLabels.refresh();
    },
    resize(width, height) {
      api.setSize(Math.round(width), Math.round(height));
      api.recalculateEnvironments();
      axisLabels.refresh();
    },
    clear() {
      api.setRepaintingActive(false);
      try { for (const name of api.getAllObjectNames()) if (api.exists(name)) api.deleteObject(name); nextId = 1; }
      finally { api.setRepaintingActive(true); }
      this.resetView();
    },
    plot(formula, rgb) {
      const name = `mp${nextId++}`;
      const equation = formula.kind !== 'function';
      const command = equation ? `${name}:${formula.expression}` : `${name}(x)=${formula.expression}`;
      const plotted = run(command, (object, type) => {
        if (object !== name) return false;
        if (type === 'emptyset') throw new Error('这条等式没有可绘制的实点。');
        return plotTypes.has(type) || (equation && (type === 'implicitpoly' || type === 'point'));
      });
      if (plotted.length !== 1) throw new Error('未能绘图。请检查公式是否定义了一条有效曲线。');
      const type = api.getObjectType(name);
      api.setColor(name, ...rgb);
      if (type === 'point') api.setPointSize(name, 5);
      else api.setLineThickness(name, lineWidth);
      api.setLabelVisible(name, false);
      return { name, type, ...formula };
    },
    createPoint,
    readPoint,
    movePoint(name, coords) { api.setCoords(name, ...coords); },
    watchPoint(name, onMove) {
      api.registerObjectUpdateListener(name, () => onMove(readPoint(name)));
      return () => api.unregisterObjectUpdateListener(name);
    },
    pointAt(x, y) {
      const { xMin, yMin, width, height, invXscale, invYscale } = view();
      if (x < 0 || y < 0 || x > width || y > height) throw new Error('请在坐标系内单击。');
      const coords = [xMin + x * invXscale, yMin + (height - y) * invYscale];
      if (!coords.every(Number.isFinite)) throw new Error('无法换算当前坐标，请重置视图后再试。');
      return coords;
    },
    createConnection(kind, names, rgb, controlLabel) {
      const construction = { shapes: {} };
      const [start, end] = [names[0], names.at(-1)];
      const { shapes } = construction;
      try {
        if (kind === 'line') shapes.line = connectionShape(`Line(${start},${end})`, rgb);
        if (kind === 'segment' || kind === 'adjustable') shapes.segment = connectionShape(`Segment(${start},${end})`, rgb);
        if (kind === 'adjustable') {
          const a = readPoint(start), b = readPoint(end);
          const midpoint = [a[0] / 2 + b[0] / 2, a[1] / 2 + b[1] / 2];
          construction.control = createPoint(midpoint, controlLabel, rgb);
        }
        if (kind === 'arc' || kind === 'adjustable') {
          const middle = construction.control ?? names[1];
          shapes.arc = connectionShape(`CircumcircularArc(${start},${middle},${end})`, rgb, kind === 'adjustable');
        }
        return construction;
      } catch (error) { removeConnection(construction); throw error; }
    },
    showConnection({ shapes, control }, state, visible) {
      const active = shapes[state];
      const defined = active && api.isDefined(active);
      for (const name of Object.values(shapes)) api.setVisible(name, Boolean(visible && defined && name === active));
      if (control) api.setVisible(control, visible);
      return !active || Boolean(defined);
    },
    removeConnection,
    visibleRange,
    markResults(markers) {
      const names = [];
      api.setRepaintingActive(false);
      try {
        for (const marker of markers) {
          const name = `Result${nextId++}`;
          const command = marker.type === 'point'
            ? `${name}=(${graphNumber(marker.x)},${graphNumber(marker.y)})`
            : `${name}:(${graphNumber(marker.a)})*x+(${graphNumber(marker.b)})*y=${graphNumber(-marker.c)}`;
          if (!run(command, (object, type) => object === name && type === marker.type).length) continue;
          names.push(name);
          api.setColor(name, 80, 59, 147);
          api.setFixed(name, true, false);
          api.setLabelVisible(name, false);
          if (marker.type === 'line') api.setLineStyle(name, 1);
          else api.setPointSize(name, 5);
        }
      } catch (error) {
        for (const name of names) api.deleteObject(name);
        throw error;
      } finally { api.setRepaintingActive(true); }
      return names;
    },
    remove(name) { api.deleteObject(name); },
    show(name, visible) { api.setVisible(name, visible); },
    teach(derivative, onMove) {
      // Uppercase labels make coordinate pairs points rather than vectors in GeoGebra.
      const prefix = `Lesson${nextId++}`;
      const names = {};
      let changing = false;
      let observedX = NaN;
      function create(key, definition) {
        const name = `${prefix}${key}`;
        if (!api.evalCommand(`${name}${definition.startsWith(':') ? '' : '='}${definition}`) || !api.exists(name)) {
          console.warn('Derivative construction failed:', name, definition, api.getAllObjectNames().filter((item) => item.startsWith(prefix)));
          throw new Error('无法建立导数演示，请重新计算后再试。');
        }
        names[key] = name;
        hideTooltip(name);
        api.setFixed(name, true, false);
        api.setLabelVisible(name, false);
        return name;
      }
      function dispose() {
        if (names.p) api.unregisterObjectUpdateListener(names.p);
        for (const name of Object.values(names).reverse()) if (api.exists(name)) api.deleteObject(name);
        if (api.exists(derivative.name)) api.setVisible(derivative.name, derivative.visible);
      }
      try {
        const p = create('p', 'Point(xAxis)');
        const k = create('k', '1');
        const a = create('a', '(0,0)');
        const b = create('b', '(1,1)');
        const c = create('c', '(1,0)');
        create('d', '(0,1)');
        for (const key of ['a', 'b', 'c', 'd']) api.setFixed(names[key], false, false);
        create('t', `:y=${k}*(x-x(${p}))+y(${a})`);
        create('s', `Line(${a},${b})`);
        create('dx', `Segment(${a},${c})`); create('dy', `Segment(${c},${b})`);
        api.setFixed(p, false, true);
        for (const [key, caption, color] of [
          ['p', 'a', [34, 92, 212]], ['a', 'A', [34, 92, 212]],
          ['b', 'B', [130, 64, 166]], ['d', 'f′(a)', [199, 104, 19]],
        ]) {
          api.setCaption(names[key], caption); api.setLabelStyle(names[key], 3);
          api.setPointSize(names[key], key === 'p' ? 6 : 5); api.setColor(names[key], ...color);
          api.setLayer(names[key], key === 'p' ? 7 : 6);
        }
        for (const key of ['s', 'dx', 'dy']) { api.setColor(names[key], ...lessonLineColors.secant); api.setLineStyle(names[key], 1); api.setLineThickness(names[key], 3); }
        api.setColor(names.t, ...lessonLineColors.tangent); api.setLineThickness(names.t, 4);
        api.registerObjectUpdateListener(p, () => {
          const x = api.getXcoord(p);
          if (!changing && Number.isFinite(x) && Math.abs(x - observedX) > 1e-9) { observedX = x; onMove(x); }
        });
        return {
          focus(state) {
            if (!state?.pointValid) return;
            const { width, height } = view();
            const values = [0, state.y, state.nextY, state.slope].filter(Number.isFinite);
            const low = Math.min(...values), high = Math.max(...values);
            const margin = Math.max(.8, (high - low) * .15);
            const scale = Math.max(6 / width, (high - low + 2 * margin) / height);
            const cx = state.a + state.h / 2, cy = (low + high) / 2;
            api.setCoordSystem(cx - width * scale / 2, cx + width * scale / 2, cy - height * scale / 2, cy + height * scale / 2);
          },
          update(state, { tangent = true, derivativeVisible = true, visible = true } = {}) {
            changing = true;
            api.setRepaintingActive(false);
            try {
              observedX = state.a;
              if (Math.abs(api.getXcoord(p) - state.a) > 1e-10) api.setCoords(p, state.a, 0);
              if (state.pointValid) api.setCoords(a, state.a, state.y);
              if (state.secantValid) { api.setCoords(b, state.a + state.h, state.nextY); api.setCoords(c, state.a + state.h, state.y); }
              if (state.tangentValid) api.setCoords(names.d, state.a, state.slope);
              api.setValue(k, state.tangentValid ? state.slope : 0);
              const shown = { p: visible, a: visible && state.pointValid, b: visible && state.secantValid,
                d: visible && derivativeVisible && state.tangentValid, t: visible && tangent && state.tangentValid,
                s: visible && state.secantValid, dx: visible && state.secantValid, dy: visible && state.secantValid };
              for (const [key, name] of Object.entries(names)) {
                api.setVisible(name, Boolean(shown[key]));
                if (['p', 'a', 'b', 'd'].includes(key)) api.setLabelVisible(name, Boolean(shown[key]));
              }
              api.setVisible(derivative.name, derivativeVisible && derivative.visible);
            } finally { api.setRepaintingActive(true); changing = false; }
          },
          dispose,
        };
      } catch (error) { dispose(); throw error; }
    },
  };
}
