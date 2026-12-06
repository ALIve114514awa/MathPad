importScripts('/nerdamer.js');
const calculator = import('./calculations.mjs').then(({ createCalculator }) => createCalculator(self.nerdamer));
self.onmessage = async ({ data }) => {
  try {
    if (data.kind === 'construction' || data.kind === 'connection') {
      const { calculateConstruction, calculateConnection } = await import('./construction-calculation.mjs');
      const calculate = data.kind === 'construction' ? calculateConstruction : calculateConnection;
      self.postMessage({ result: calculate(self.nerdamer, data.input) });
      return;
    }
    if (data.kind === 'curve') {
      const { createCurveAnalysis } = await import('./curve-analysis.mjs');
      self.postMessage({ result: createCurveAnalysis(self.nerdamer)(data.input) });
      return;
    }
    const engine = await calculator;
    if (!['derivative', 'sequence', 'lesson'].includes(data.kind)) throw new Error('未知的计算类型。');
    self.postMessage({ result: engine[data.kind](data.input) });
  } catch (error) {
    self.postMessage({ error: error.message || '暂不能计算此表达式，请检查输入。', field: error.field });
  }
};
