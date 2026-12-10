import { TypeStyle } from '@figpot/src/clients/figma';

// Style words (lower-cased, without spaces) naming a weight
const WEIGHTS: Record<string, string> = {
  hairline: '100',
  thin: '100',
  ultralight: '200',
  extralight: '200',
  light: '300',
  book: '400',
  normal: '400',
  regular: '400',
  roman: '400',
  medium: '500',
  demi: '600',
  demibold: '600',
  semibold: '600',
  bold: '700',
  extrabold: '800',
  ultrabold: '800',
  black: '900',
  heavy: '900',
  extrablack: '900',
  ultrablack: '900',
};

// Longest first so "extrabold" is found before the "bold" inside it
const WEIGHT_WORDS = Object.keys(WEIGHTS).sort((a, b) => b.length - a.length);

// Style words about the slant or the width, removed before looking for the weight. A width word takes its own "semi"/"extra"/"ultra"
// with it, so "Extra Condensed Bold" leaves "Bold" and not "Extra Bold"
const NON_WEIGHT_WORDS = /(?:semi|extra|ultra)?[\s-]*(?:condensed|compressed|narrow|wide|extended|expanded)|italic|oblique|slanted/g;

function weightFromWords(words: string): string | undefined {
  const normalizedWords = words
    .toLowerCase()
    .replace(NON_WEIGHT_WORDS, '')
    .replace(/[\s-]+/g, '');

  if (normalizedWords === '') {
    return '400';
  }

  // Beyond the exact words, a prefix like an optical size ("Display Bold", "Text Light") is ignored
  const word = WEIGHTS[normalizedWords] ? normalizedWords : WEIGHT_WORDS.find((weightWord) => normalizedWords.includes(weightWord));

  return word ? WEIGHTS[word] : undefined;
}

// Like the Penpot plugin and converter, the weight is read from the style name ("Semi Bold", "Bold Italic"...). The PostScript name
// is not reliable: the Figma API often gives none for the fonts it provides (Inter, Roboto...), and its suffix is not normalized
// ("SFPro-Semibold", "Arial-BoldMT"). The numeric `fontWeight` neither since variable fonts have intermediate values (590, 550...)
export function translateFontWeight(fontName: Pick<TypeStyle, 'fontStyle' | 'fontPostScriptName' | 'fontWeight'>): string {
  const fromStyle = fontName.fontStyle ? weightFromWords(fontName.fontStyle) : undefined;

  if (fromStyle) {
    return fromStyle;
  }

  const postScriptSuffix = fontName.fontPostScriptName?.split('-').slice(1).join('-');
  const fromPostScript = postScriptSuffix ? weightFromWords(postScriptSuffix) : undefined;

  if (fromPostScript) {
    return fromPostScript;
  }

  // A style without any weight word (e.g. "Filet"), the closest standard weight is used
  if (typeof fontName.fontWeight === 'number' && fontName.fontWeight > 0) {
    return Math.min(900, Math.max(100, Math.round(fontName.fontWeight / 100) * 100)).toString();
  }

  return '400';
}

export function isItalicStyleName(styleName: string | null | undefined): boolean {
  return !!styleName && /italic|oblique/i.test(styleName);
}
