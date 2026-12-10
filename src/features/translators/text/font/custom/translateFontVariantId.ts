import { TypeStyle } from '@figpot/src/clients/figma';
import { translateFontStyle } from '@figpot/src/features/translators/text/properties/translateFontStyle';

export function translateFontVariantId(fontName: TypeStyle, fontWeight: string) {
  const style = translateFontStyle(fontName);

  return `${style}-${fontWeight}`;
}
