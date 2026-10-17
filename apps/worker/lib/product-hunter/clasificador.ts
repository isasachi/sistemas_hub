// La matemática del clasificador del veredicto híbrido, sin dependencias: regresión logística,
// AUC y el umbral a una precisión dada. La usan el entrenamiento (`scripts/entrenar-veredicto.ts`)
// (la sonda de la Fase 0, `probe-veredicto-sin-llm.ts`, conserva su copia: es la medición histórica).

/** AUC: probabilidad de que un positivo puntúe más que un negativo. */
export function auc(scores: number[], y: number[]): number {
  const idx = scores.map((s, i) => [s, y[i]] as const).sort((a, b) => a[0] - b[0])
  let sumPos = 0, pos = 0
  for (let i = 0; i < idx.length; i++) if (idx[i][1]) { sumPos += i + 1; pos++ }
  const neg = idx.length - pos
  return pos && neg ? (sumPos - (pos * (pos + 1)) / 2) / (pos * neg) : NaN
}

/** El mayor recall (y su umbral: puntaje ≥ umbral = positivo) que mantiene `precisionMin`. */
export function recallConPrecision(scores: number[], y: number[], precisionMin: number) {
  const orden = scores.map((s, i) => [s, y[i]] as const).sort((a, b) => b[0] - a[0])
  const totalPos = y.filter(Boolean).length
  let tp = 0, mejor = { recall: 0, umbral: Infinity, n: 0 }
  for (let i = 0; i < orden.length; i++) {
    if (orden[i][1]) tp++
    if (tp / (i + 1) >= precisionMin && tp / totalPos > mejor.recall) mejor = { recall: tp / totalPos, umbral: orden[i][0], n: i + 1 }
  }
  return mejor
}

export interface Logistica { w: number[]; b: number }

export const sigmoide = (m: Logistica, x: ArrayLike<number>) => {
  let z = m.b
  for (let j = 0; j < m.w.length; j++) z += m.w[j] * x[j]
  return 1 / (1 + Math.exp(-z))
}

/** Regresión logística L2 por descenso de gradiente (Adam), con las dos clases pesando lo mismo. */
export function entrenarLogistica(X: ArrayLike<number>[], y: number[], l2 = 1e-3, epocas = 200): Logistica {
  const d = X[0].length
  const w = new Float64Array(d), m = new Float64Array(d), v = new Float64Array(d)
  let b = 0, mb = 0, vb = 0
  const pos = y.filter(Boolean).length, neg = y.length - pos
  const peso = y.map((t) => (t ? y.length / (2 * pos) : y.length / (2 * neg)))
  const lr = 0.05, b1 = 0.9, b2 = 0.999
  for (let ep = 1; ep <= epocas; ep++) {
    const g = new Float64Array(d); let gb = 0
    for (let i = 0; i < X.length; i++) {
      let z = b; const x = X[i]
      for (let j = 0; j < d; j++) z += w[j] * x[j]
      const err = (1 / (1 + Math.exp(-z)) - y[i]) * peso[i]
      for (let j = 0; j < d; j++) g[j] += err * x[j]
      gb += err
    }
    for (let j = 0; j < d; j++) {
      const gj = g[j] / X.length + l2 * w[j]
      m[j] = b1 * m[j] + (1 - b1) * gj; v[j] = b2 * v[j] + (1 - b2) * gj * gj
      w[j] -= (lr * (m[j] / (1 - b1 ** ep))) / (Math.sqrt(v[j] / (1 - b2 ** ep)) + 1e-8)
    }
    gb /= X.length; mb = b1 * mb + (1 - b1) * gb; vb = b2 * vb + (1 - b2) * gb * gb
    b -= (lr * (mb / (1 - b1 ** ep))) / (Math.sqrt(vb / (1 - b2 ** ep)) + 1e-8)
  }
  return { w: [...w], b }
}

const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h }

/**
 * Predicción fuera de muestra, agrupada: cada fila la puntúa un modelo que no vio su GRUPO (nicho o
 * anunciante). Partir por fila infla la cifra: el mismo anunciante repite el copy en muchas filas.
 */
export function validacionCruzada(X: ArrayLike<number>[], y: number[], grupos: string[], folds = 5): number[] {
  const pred = new Array<number>(X.length)
  for (let k = 0; k < folds; k++) {
    const tr = X.map((_, i) => i).filter((i) => hash(grupos[i]) % folds !== k)
    const te = X.map((_, i) => i).filter((i) => hash(grupos[i]) % folds === k)
    const m = entrenarLogistica(tr.map((i) => X[i]), tr.map((i) => y[i]))
    for (const i of te) pred[i] = sigmoide(m, X[i])
  }
  return pred
}
