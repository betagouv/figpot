import { TypeStyle } from '@figpot/src/clients/figma';
import { patchFontFamily } from '@figpot/src/features/figma';
import { translateFontName } from '@figpot/src/features/translators/text/font/translateFontName';
import { translateFontStyle } from '@figpot/src/features/translators/text/properties/translateFontStyle';
import { translateFontWeight } from '@figpot/src/features/translators/text/properties/translateFontWeight';
import { BoundVariableRegistry } from '@figpot/src/models/entities/registry';

describe('font weight and style', () => {
  it('should read the weight from the style name', () => {
    // The Figma API gives no PostScript name for the fonts it provides
    expect(translateFontWeight({ fontStyle: 'Bold', fontPostScriptName: null, fontWeight: 700 })).toBe('700');
    expect(translateFontWeight({ fontStyle: 'Semi Bold', fontPostScriptName: null, fontWeight: 600 })).toBe('600');
    expect(translateFontWeight({ fontStyle: 'Regular', fontPostScriptName: null, fontWeight: 400 })).toBe('400');
    expect(translateFontWeight({ fontStyle: 'Italic', fontPostScriptName: null, fontWeight: 400 })).toBe('400');
    expect(translateFontWeight({ fontStyle: 'ExtraBold Italic', fontPostScriptName: 'OpenSans-ExtraBoldItalic', fontWeight: 800 })).toBe('800');
    // Not normalized PostScript suffixes
    expect(translateFontWeight({ fontStyle: 'Semibold', fontPostScriptName: 'SFPro-Semibold', fontWeight: 590 })).toBe('600');
    expect(translateFontWeight({ fontStyle: 'Bold', fontPostScriptName: 'Arial-BoldMT', fontWeight: 700 })).toBe('700');
    // The width is not a weight
    expect(translateFontWeight({ fontStyle: 'Extra Condensed Bold', fontPostScriptName: null, fontWeight: 700 })).toBe('700');
    expect(translateFontWeight({ fontStyle: 'Display Light', fontPostScriptName: null, fontWeight: 300 })).toBe('300');
  });

  it('should fall back on the PostScript name, then on the numeric weight', () => {
    expect(translateFontWeight({ fontPostScriptName: 'Marianne-Medium', fontWeight: 500 })).toBe('500');
    expect(translateFontWeight({ fontStyle: 'Filet', fontPostScriptName: null, fontWeight: 560 })).toBe('600');
    expect(translateFontWeight({})).toBe('400');
  });

  it('should use the style name for the italic only when Figma does not tell it', () => {
    expect(translateFontStyle({ fontStyle: 'Bold Italic' })).toBe('italic');
    expect(translateFontStyle({ fontStyle: 'Bold Italic', italic: false })).toBe('normal');
    expect(translateFontStyle({ fontStyle: 'Bold', italic: true })).toBe('italic');
    expect(translateFontStyle({ fontStyle: 'Bold' })).toBe('normal');
  });

  it('should pick the Google font variant of the weight', () => {
    const registry = {} as BoundVariableRegistry;

    expect(translateFontName(registry, { fontFamily: 'Inter', fontStyle: 'Bold', fontPostScriptName: null, fontWeight: 700 } as TypeStyle)).toEqual({
      fontId: 'gfont-inter',
      fontVariantId: '700',
      fontWeight: '700',
    });
    expect(
      translateFontName(registry, {
        fontFamily: 'Inter',
        fontStyle: 'Semi Bold Italic',
        fontPostScriptName: null,
        fontWeight: 600,
        italic: true,
      } as TypeStyle)
    ).toEqual({ fontId: 'gfont-inter', fontVariantId: '600italic', fontWeight: '600' });
  });

  it('should pick the bundled font variant from the style name', () => {
    const registry = {} as BoundVariableRegistry;

    expect(
      translateFontName(registry, {
        fontFamily: 'Source Sans Pro',
        fontStyle: 'Bold Italic',
        fontPostScriptName: 'SourceSansPro-BoldIt',
        fontWeight: 700,
      } as TypeStyle)
    ).toEqual(expect.objectContaining({ fontVariantId: 'bolditalic', fontWeight: '700' }));
    expect(
      translateFontName(registry, { fontFamily: 'Source Sans Pro', fontStyle: 'Light', fontPostScriptName: null, fontWeight: 300 } as TypeStyle)
    ).toEqual(expect.objectContaining({ fontVariantId: '300' }));
  });

  it('should keep the italic of a replaced font when only its weight is forced', () => {
    const fontSettings = { fontFamily: 'Arial', fontStyle: 'Bold Italic', fontPostScriptName: 'Arial-BoldItalicMT', fontWeight: 700 } as TypeStyle;

    patchFontFamily(fontSettings, [{ search: /^Arial$/, set: 'Arial2', setWeight: 400 }]);

    expect(translateFontWeight(fontSettings)).toBe('400');
    expect(translateFontStyle(fontSettings)).toBe('italic');
  });

  it('should keep the forced weight and style of a replaced font', () => {
    const fontSettings = { fontFamily: 'Arial', fontStyle: 'Black', fontPostScriptName: 'Arial-Black', fontWeight: 900 } as TypeStyle;

    patchFontFamily(fontSettings, [{ search: /^Arial-Black$/, set: 'Arial Black', setWeight: 400, setStyle: 'normal' }]);

    expect(fontSettings).toEqual(expect.objectContaining({ fontFamily: 'Arial Black', fontWeight: 400, italic: false }));
    expect(translateFontWeight(fontSettings)).toBe('400');
    expect(translateFontStyle(fontSettings)).toBe('normal');
  });
});
