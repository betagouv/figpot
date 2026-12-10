import { TypeStyle } from '@figpot/src/clients/figma';
import { isItalicStyleName } from '@figpot/src/features/translators/text/properties/translateFontWeight';
import { TextFontStyle } from '@figpot/src/models/entities/penpot/shapes/text';

// `italic` is missing when not set, the style name ("Bold Italic"...) is then used
export function translateFontStyle(node: Pick<TypeStyle, 'italic' | 'fontStyle'>): TextFontStyle {
  return node.italic === true || (node.italic === undefined && isItalicStyleName(node.fontStyle)) ? 'italic' : 'normal';
}
