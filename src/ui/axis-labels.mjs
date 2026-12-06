import { fractionText } from './exact-math.mjs';

function axisStep(unitsPerPixel) {
  const target = 64 * unitsPerPixel;
  if (!(target > 0) || !Number.isFinite(target)) return undefined;
  let exponent = Math.floor(Math.log10(target));
  const scaled = target / (10 ** exponent);
  const multiplier = [1, 2, 5].find(candidate => candidate >= scaled - 1e-12) ?? 1;
  if (scaled > 5 + 1e-12) exponent++;
  const distance = multiplier * 10 ** exponent;
  return distance > 0 && Number.isFinite(distance) ? { multiplier, exponent, distance } : undefined;
}

function label(index, { multiplier, exponent }) {
  const coefficient = BigInt(index) * BigInt(multiplier);
  if (!coefficient) return '0';
  if (exponent < -6 || exponent > 10) return `${coefficient} × 10^${exponent}`;
  return exponent < 0 ? fractionText(coefficient, 10n ** BigInt(-exponent)) : String(coefficient * 10n ** BigInt(exponent));
}

function ticks(min, scale, size, step) {
  const start = Math.floor(min / step.distance);
  const end = Math.ceil((min + scale * size) / step.distance);
  if (![start, end].every(Number.isSafeInteger) || end - start > 200) return [];
  const result = [];
  for (let index = start; index <= end; index++) {
    const pixel = (index * step.distance - min) / scale;
    if (pixel >= 0 && pixel <= size) result.push({ pixel, text: label(index, step).replaceAll('-', '−') });
  }
  return result;
}

export function getAxisLabels({ xMin, yMin, width, height, invXscale, invYscale }) {
  const x = axisStep(invXscale), y = axisStep(invYscale);
  if (!x || !y || ![xMin, yMin, width, height].every(Number.isFinite)) return { labels: [] };
  const left = -xMin / invXscale;
  const top = height + yMin / invYscale;
  const labels = [];
  if (top >= 0 && top <= height) {
    for (const { pixel, text } of ticks(xMin, invXscale, width, x)) {
      if (pixel < 10 || pixel > width - 10) continue;
      labels.push({ text, left: pixel + (text === '0' ? 7 : 0), top, side: top > height - 21 ? 'above' : 'below' });
    }
  }
  if (left >= 0 && left <= width) {
    for (const { pixel, text } of ticks(yMin, invYscale, height, y)) {
      if (text === '0' || pixel < 9 || pixel > height - 9) continue;
      labels.push({ text, left, top: height - pixel, side: left < 54 ? 'right' : 'left' });
    }
  }
  return { distances: [x.distance, y.distance], labels };
}

export function createAxisLabels(api, layer, view, preferences) {
  let frame, lastView, lastSteps;
  let showAxes = preferences?.showAxes ?? true;
  let showLabels = preferences?.showAxisLabels ?? true;
  api.setGraphicsOptions(1, { axes: { x: { showNumbers: false }, y: { showNumbers: false } } });

  function refresh() {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      const bounds = view();
      const signature = JSON.stringify([bounds.xMin, bounds.yMin, bounds.width, bounds.height, bounds.invXscale, bounds.invYscale, showAxes, showLabels]);
      if (signature === lastView) return;
      lastView = signature;
      const { distances, labels } = getAxisLabels(bounds);
      const steps = distances?.join(',');
      if (steps && steps !== lastSteps) {
        lastSteps = steps;
        api.setAxisSteps(1, ...distances, 1);
      }
      layer.hidden = !showAxes || !showLabels;
      layer.replaceChildren(...(layer.hidden ? [] : labels.map(({ text, left, top, side }) => {
        const item = document.createElement('span');
        item.textContent = text;
        item.dataset.side = side;
        item.style.left = `${left}px`;
        item.style.top = `${top}px`;
        return item;
      })));
    });
  }

  api.registerClientListener(event => {
    const type = event.type ?? event[0];
    if (type === 'viewChanged2D' || type === 'viewPropertiesChanged') refresh();
  });
  refresh();
  return {
    refresh,
    setVisible(axes, labels) { showAxes = axes; showLabels = labels; refresh(); },
  };
}
