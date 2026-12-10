import { Interaction as FigmaInteraction } from '@figpot/src/clients/figma';
import { translateAnimation, translateInteractions } from '@figpot/src/features/translators/translateInteractions';

describe('translateInteractions()', () => {
  const navigate = (destinationId: string | null, extra: object = {}) => ({
    type: 'NODE',
    destinationId,
    navigation: 'NAVIGATE',
    transition: null,
    resetScrollPosition: true,
    ...extra,
  });

  const translate = (interactions: object[], isBoard = false) => {
    const warnings: string[] = [];
    const result = translateInteractions(interactions as FigmaInteraction[], isBoard, (reason) => warnings.push(reason));

    return { result, warnings };
  };

  it('should translate the triggers having a Penpot equivalent', () => {
    const { result, warnings } = translate([
      { trigger: { type: 'ON_CLICK' }, actions: [navigate('1:1')] },
      { trigger: { type: 'MOUSE_DOWN', delay: 0 }, actions: [navigate('1:1')] },
      { trigger: { type: 'ON_HOVER' }, actions: [navigate('1:1')] },
      { trigger: { type: 'ON_PRESS' }, actions: [navigate('1:1')] },
      { trigger: { type: 'MOUSE_ENTER', delay: 0 }, actions: [navigate('1:1')] },
      { trigger: { type: 'MOUSE_LEAVE', delay: 0 }, actions: [navigate('1:1')] },
    ]);

    expect(result.map((interaction) => interaction.eventType)).toEqual(['click', 'click', 'mouse-over', 'mouse-press', 'mouse-enter', 'mouse-leave']);
    expect(warnings).toEqual([]);
  });

  it('should approximate or ignore the triggers without Penpot equivalent, with a warning', () => {
    const { result, warnings } = translate([
      { trigger: { type: 'MOUSE_UP', delay: 0 }, actions: [navigate('1:1')] },
      // The REST API names it `DRAG`
      { trigger: { type: 'DRAG' }, actions: [navigate('1:1')] },
      { trigger: { type: 'MOUSE_ENTER', delay: 0.5 }, actions: [navigate('1:1')] },
      { trigger: { type: 'ON_KEY_DOWN', device: 'KEYBOARD', keyCodes: [65] }, actions: [navigate('1:1')] },
    ]);

    expect(result.map((interaction) => interaction.eventType)).toEqual(['click', 'click', 'mouse-enter']);
    expect(warnings).toHaveLength(4);
  });

  it('should only keep the "after timeout" trigger on boards, converting its delay to milliseconds', () => {
    const interactions = [{ trigger: { type: 'AFTER_TIMEOUT', timeout: 1.5 }, actions: [navigate('1:1')] }];

    expect(translate(interactions, true).result).toEqual([expect.objectContaining({ eventType: 'after-delay', delay: 1500 })]);
    expect(translate(interactions, false).result).toEqual([]);
  });

  it('should translate each action of a trigger into an interaction, in the same order', () => {
    const { result } = translate([
      {
        trigger: { type: 'ON_CLICK' },
        actions: [{ type: 'URL', url: 'https://example.org', openInNewTab: true }, navigate('1:1'), null],
      },
    ]);

    expect(result).toEqual([
      { actionType: 'open-url', eventType: 'click', url: 'https://example.org' },
      expect.objectContaining({ actionType: 'navigate', eventType: 'click', figmaDestinationId: '1:1' }),
    ]);
  });

  it('should translate the actions having a Penpot equivalent', () => {
    const { result } = translate([
      { trigger: { type: 'ON_CLICK' }, actions: [{ type: 'BACK' }, { type: 'CLOSE' }, navigate(null, { resetScrollPosition: false })] },
      { trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: '1:2', navigation: 'OVERLAY', transition: null }] },
      {
        trigger: { type: 'ON_CLICK' },
        actions: [{ type: 'NODE', destinationId: '1:3', navigation: 'OVERLAY', transition: null, overlayRelativePosition: { x: 30, y: 40 } }],
      },
      { trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: '1:4', navigation: 'SWAP', transition: null }] },
    ]);

    expect(result).toEqual([
      { actionType: 'prev-screen', eventType: 'click' },
      { actionType: 'close-overlay', eventType: 'click' },
      { actionType: 'navigate', eventType: 'click', figmaDestinationId: undefined, preserveScroll: true, animation: undefined, swap: undefined },
      expect.objectContaining({ actionType: 'open-overlay', figmaDestinationId: '1:2', overlayPosType: 'center', overlayPosition: { x: 0, y: 0 } }),
      expect.objectContaining({ actionType: 'open-overlay', figmaDestinationId: '1:3', overlayPosType: 'manual', overlayPosition: { x: 30, y: 40 } }),
      expect.objectContaining({ actionType: 'navigate', figmaDestinationId: '1:4', swap: true }),
    ]);
  });

  it('should ignore the actions without Penpot equivalent, with a warning', () => {
    const { result, warnings } = translate([
      {
        trigger: { type: 'ON_CLICK' },
        actions: [
          { type: 'NODE', destinationId: '1:1', navigation: 'CHANGE_TO', transition: null },
          { type: 'NODE', destinationId: '1:1', navigation: 'SCROLL_TO', transition: null },
          { type: 'SET_VARIABLE', variableId: 'VariableID:1:1', variableValue: { type: 'BOOLEAN', resolvedType: 'BOOLEAN', value: true } },
          { type: 'CONDITIONAL', conditionalBlocks: [] },
        ],
      },
    ]);

    expect(result).toEqual([]);
    expect(warnings).toHaveLength(4);
  });
});

describe('translateAnimation()', () => {
  const easing = { type: 'EASE_OUT' } as const;

  it('should convert durations from seconds to integer milliseconds', () => {
    expect(translateAnimation({ type: 'DISSOLVE', duration: 0.30000001192092896, easing }, false, () => {})).toEqual({
      animationType: 'dissolve',
      duration: 300,
      easing: 'ease-out',
    });
  });

  it('should translate "move" and "slide" transitions to Penpot slides, only "slide" ones having the offset effect', () => {
    expect(translateAnimation({ type: 'MOVE_IN', direction: 'LEFT', duration: 0.3, easing }, false, () => {})).toEqual({
      animationType: 'slide',
      duration: 300,
      easing: 'ease-out',
      way: 'in',
      direction: 'left',
      offsetEffect: false,
    });
    expect(translateAnimation({ type: 'SLIDE_OUT', direction: 'TOP', duration: 0.3, easing }, false, () => {})).toMatchObject({
      way: 'out',
      direction: 'up',
      offsetEffect: true,
    });
  });

  it('should push screens but not overlays', () => {
    const push = { type: 'PUSH', direction: 'BOTTOM', duration: 0.3, easing } as const;

    expect(translateAnimation(push, false, () => {})).toEqual({ animationType: 'push', duration: 300, easing: 'ease-out', direction: 'down' });
    expect(translateAnimation(push, true, () => {})).toMatchObject({ animationType: 'slide', way: 'in', direction: 'down' });
  });

  it('should approximate smart animate and the easings without Penpot equivalent, with a warning', () => {
    const warnings: string[] = [];

    expect(
      translateAnimation({ type: 'SMART_ANIMATE', duration: 0.3, easing: { type: 'GENTLE' } }, false, (reason) => warnings.push(reason))
    ).toEqual({
      animationType: 'dissolve',
      duration: 300,
      easing: 'ease-out',
    });
    expect(warnings).toHaveLength(2);
  });
});
