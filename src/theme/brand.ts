// Geometria da marca do Memento: cinco barras de onda sonora que desenham um "M".
// Mesma geometria de assets/brand/make.py (ícone e splash nativa).

/** (topo, base) de cada barra, em fração da altura da marca. */
export const MARK_BARS: readonly (readonly [number, number])[] = [
  [0, 1],
  [0.06, 0.62],
  [0.22, 0.8],
  [0.06, 0.62],
  [0, 1],
];

/** Largura de cada barra em fração do tamanho da marca. */
export const MARK_BAR_RATIO = 0.145;

/** Tamanho da marca na abertura: a splash nativa usa imageWidth 200 com a marca em 62,5% do PNG. */
export const INTRO_MARK_SIZE = 125;
