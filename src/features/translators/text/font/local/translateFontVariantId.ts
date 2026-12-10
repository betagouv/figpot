import { TypeStyle } from '@figpot/src/clients/figma';
import { LocalFont } from '@figpot/src/features/translators/text/font/local/localFont';
import { extractFontFamilySuffix } from '@figpot/src/features/translators/text/properties/translateFontFamily';
import { translateFontStyle } from '@figpot/src/features/translators/text/properties/translateFontStyle';

export function translateFontVariantId(localFont: LocalFont, fontName: TypeStyle, fontWeight: string): string {
  // check match by style and weight (the bold variants of the bundled font are weighted "bold" instead of "700")
  const style = translateFontStyle(fontName);
  const variantWithStyleWeight = localFont.variants?.find(
    (variant) => (variant.weight === 'bold' ? '700' : variant.weight) === fontWeight && variant.style === style
  );

  if (variantWithStyleWeight !== undefined) {
    return variantWithStyleWeight.id;
  }

  // Then by suffix or id (lower-cased, e.g. "extralightitalic"), from the style name first since PostScript suffixes are not normalized
  const potentialSuffixes = [(fontName.fontStyle ?? '').replace(/\s/g, ''), extractFontFamilySuffix(fontName)]
    .map((suffix) => suffix.toLowerCase())
    .filter((suffix) => suffix !== '');

  for (const potentialSuffix of potentialSuffixes) {
    const variant = localFont.variants?.find((variant) => variant.suffix === potentialSuffix || variant.id === potentialSuffix);

    if (variant !== undefined) {
      return variant.id;
    }
  }

  return 'regular'; // Seems this default would be acceptable
}
