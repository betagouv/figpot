import { CanvasNode } from '@figpot/src/clients/figma';
import { MappingType } from '@figpot/src/features/document';
import { resolveInteractions, transformFlows, transformViewerVisibility } from '@figpot/src/features/transformers/partials/transformInteractions';
import { PenpotPage } from '@figpot/src/models/entities/penpot/page';
import { AbstractRegistry } from '@figpot/src/models/entities/registry';

describe('prototype interactions of a page', () => {
  // Figma IDs are the Penpot ones prefixed by "f-"
  const registry = {
    getMapping: () =>
      ({ nodes: new Map(['screenA', 'screenB', 'overlay', 'swapOverlay', 'button', 'section'].map((id) => [`f-${id}`, id])) }) as MappingType,
  } as AbstractRegistry;

  const buildPage = (): PenpotPage =>
    ({
      id: 'page',
      name: 'Page',
      objects: {
        root: { id: 'root', parentId: 'root', type: 'frame' },
        section: { id: 'section', parentId: 'root', frameId: 'root', type: 'frame' },
        screenA: { id: 'screenA', parentId: 'section', frameId: 'section', type: 'frame' },
        screenB: { id: 'screenB', parentId: 'root', frameId: 'root', type: 'frame' },
        overlay: { id: 'overlay', parentId: 'root', frameId: 'root', type: 'frame' },
        swapOverlay: { id: 'swapOverlay', parentId: 'root', frameId: 'root', type: 'frame' },
        button: {
          id: 'button',
          parentId: 'screenA',
          frameId: 'screenA',
          type: 'frame',
          interactions: [
            { actionType: 'navigate', eventType: 'click', figmaDestinationId: 'f-screenB' },
            { actionType: 'open-overlay', eventType: 'click', figmaDestinationId: 'f-overlay' },
            // Not synchronized
            { actionType: 'navigate', eventType: 'click', figmaDestinationId: 'f-excluded' },
            // The board holding the source
            { actionType: 'navigate', eventType: 'click', figmaDestinationId: 'f-screenA' },
            // Not a board
            { actionType: 'navigate', eventType: 'click', figmaDestinationId: 'f-text' },
            { actionType: 'navigate', eventType: 'click', figmaDestinationId: 'f-swapOverlay', swap: true },
          ],
        },
        overlayButton: {
          id: 'overlayButton',
          parentId: 'overlay',
          frameId: 'overlay',
          type: 'rect',
          interactions: [{ actionType: 'navigate', eventType: 'click', figmaDestinationId: 'f-swapOverlay', swap: true }],
        },
        text: { id: 'text', parentId: 'screenB', frameId: 'screenB', type: 'text' },
      },
    }) as unknown as PenpotPage;

  it('should close and replace the overlay holding the source, follow chains of overlays and offset manual positions', () => {
    const wizardRegistry = {
      getMapping: () =>
        ({ nodes: new Map(['screen', 'step1', 'step2', 'step3', 'toast1', 'toast2', 'menu'].map((id) => [`f-${id}`, id])) }) as MappingType,
    } as AbstractRegistry;
    const page = {
      id: 'page',
      name: 'Page',
      objects: {
        root: { id: 'root', parentId: 'root', type: 'frame' },
        screen: {
          id: 'screen',
          parentId: 'root',
          frameId: 'page_rootFrame',
          type: 'frame',
          x: 1000,
          y: 0,
          // A screen is its own reference, like in Figma
          interactions: [
            {
              actionType: 'open-overlay',
              eventType: 'click',
              figmaDestinationId: 'f-menu',
              overlayPosType: 'manual',
              overlayPosition: { x: 20, y: 40 },
            },
          ],
        },
        page_rootFrame: { id: 'page_rootFrame', parentId: 'page_rootFrame', type: 'frame', x: 0, y: 0 },
        trigger: {
          id: 'trigger',
          parentId: 'screen',
          frameId: 'screen',
          type: 'rect',
          x: 1300,
          y: 500,
          interactions: [
            {
              actionType: 'open-overlay',
              eventType: 'click',
              figmaDestinationId: 'f-step1',
              overlayPosType: 'center',
              overlayPosition: { x: 0, y: 0 },
            },
            {
              actionType: 'open-overlay',
              eventType: 'click',
              figmaDestinationId: 'f-toast1',
              overlayPosType: 'center',
              overlayPosition: { x: 0, y: 0 },
            },
            // Figma gives the offset from the trigger
            {
              actionType: 'open-overlay',
              eventType: 'mouse-over',
              figmaDestinationId: 'f-menu',
              overlayPosType: 'manual',
              overlayPosition: { x: 0, y: 40 },
            },
          ],
        },
        step1: { id: 'step1', parentId: 'root', frameId: 'root', type: 'frame' },
        header: { id: 'header', parentId: 'step1', frameId: 'step1', type: 'frame' },
        // In a nested board, Penpot would close the header without explicit destination
        close: {
          id: 'close',
          parentId: 'header',
          frameId: 'header',
          type: 'rect',
          interactions: [{ actionType: 'close-overlay', eventType: 'click' }],
        },
        // In Figma, "back" from an overlay closes it
        back: { id: 'back', parentId: 'step1', frameId: 'step1', type: 'rect', interactions: [{ actionType: 'prev-screen', eventType: 'click' }] },
        next1: {
          id: 'next1',
          parentId: 'header',
          frameId: 'header',
          type: 'rect',
          interactions: [{ actionType: 'navigate', eventType: 'click', figmaDestinationId: 'f-step2', swap: true }],
        },
        step2: { id: 'step2', parentId: 'root', frameId: 'root', type: 'frame' },
        // Only an overlay because step 2 is reached by a swap from an overlay
        next2: {
          id: 'next2',
          parentId: 'step2',
          frameId: 'step2',
          type: 'rect',
          interactions: [{ actionType: 'navigate', eventType: 'click', figmaDestinationId: 'f-step3', swap: true }],
        },
        step3: { id: 'step3', parentId: 'root', frameId: 'root', type: 'frame' },
        // The swap is set on the overlay board itself
        toast1: {
          id: 'toast1',
          parentId: 'root',
          frameId: 'root',
          type: 'frame',
          interactions: [{ actionType: 'navigate', eventType: 'after-delay', delay: 2000, figmaDestinationId: 'f-toast2', swap: true }],
        },
        toast2: { id: 'toast2', parentId: 'root', frameId: 'root', type: 'frame' },
        menu: { id: 'menu', parentId: 'root', frameId: 'root', type: 'frame' },
      },
    } as unknown as PenpotPage;

    resolveInteractions(wizardRegistry, page);

    expect(page.objects['close'].interactions).toEqual([expect.objectContaining({ actionType: 'close-overlay', destination: 'step1' })]);
    expect(page.objects['back'].interactions).toEqual([expect.objectContaining({ actionType: 'close-overlay', destination: 'step1' })]);
    expect(page.objects['next1'].interactions).toEqual([
      expect.objectContaining({ actionType: 'close-overlay', destination: 'step1' }),
      expect.objectContaining({ actionType: 'open-overlay', destination: 'step2' }),
    ]);
    expect(page.objects['next2'].interactions).toEqual([
      expect.objectContaining({ actionType: 'close-overlay', destination: 'step2' }),
      expect.objectContaining({ actionType: 'open-overlay', destination: 'step3' }),
    ]);
    expect(page.objects['toast1'].interactions).toEqual([
      expect.objectContaining({ actionType: 'close-overlay', eventType: 'after-delay', delay: 2000, destination: 'toast1' }),
      expect.objectContaining({ actionType: 'open-overlay', eventType: 'after-delay', delay: 2000, destination: 'toast2' }),
    ]);
    // Penpot measures it from the board holding the trigger
    expect(page.objects['trigger'].interactions?.[2]).toEqual(
      expect.objectContaining({ overlayPosType: 'manual', overlayPosition: { x: 300, y: 540 }, positionRelativeTo: 'trigger' })
    );
    expect(page.objects['screen'].interactions).toEqual([expect.objectContaining({ overlayPosType: 'manual', overlayPosition: { x: 20, y: 40 } })]);
  });

  it('should only keep the interactions whose destination can be one in Penpot, replacing swaps from overlays', () => {
    const page = buildPage();

    resolveInteractions(registry, page);

    // Like in Penpot, all interactions reference the source shape and have a scroll setting
    const common = { positionRelativeTo: 'button', preserveScroll: false };

    expect(page.objects['button'].interactions).toEqual([
      { actionType: 'navigate', eventType: 'click', destination: 'screenB', ...common },
      // Centered on the screen as in Figma, not on the source
      { actionType: 'open-overlay', eventType: 'click', destination: 'overlay', ...common, positionRelativeTo: null },
      // A swap from a screen is a navigation
      { actionType: 'navigate', eventType: 'click', destination: 'swapOverlay', ...common },
    ]);
    // A swap from an overlay closes it before opening the destination as a new overlay
    expect(page.objects['overlayButton'].interactions).toEqual([
      { actionType: 'close-overlay', eventType: 'click', destination: 'overlay', positionRelativeTo: 'overlayButton', preserveScroll: false },
      expect.objectContaining({ actionType: 'open-overlay', eventType: 'click', destination: 'swapOverlay', overlayPosType: 'center' }),
    ]);
  });

  it('should create flows starting from synchronized boards only, with stable identifiers', () => {
    const page = buildPage();
    const figmaPage = {
      id: '0:1',
      flowStartingPoints: [
        { nodeId: 'f-screenA', name: 'Main flow' },
        { nodeId: 'f-excluded', name: 'Excluded flow' },
      ],
    } as Pick<CanvasNode, 'id' | 'flowStartingPoints'>;

    const flows = transformFlows(registry, figmaPage, page);

    expect(Object.values(flows ?? {})).toEqual([{ id: expect.any(String), name: 'Main flow', startingFrame: 'screenA' }]);
    expect(transformFlows(registry, figmaPage, page)).toEqual(flows);
  });

  it('should hide from the view mode the boards that are not screens, sections included, unless reached by an interaction', () => {
    const page = buildPage();
    const figmaPage = {
      children: [
        { id: 'f-section', type: 'SECTION', children: [{ id: 'f-screenA', type: 'FRAME' }] },
        { id: 'f-screenB', type: 'FRAME' },
      ],
    } as unknown as Pick<CanvasNode, 'children'>;

    resolveInteractions(registry, page);
    transformViewerVisibility(registry, figmaPage, page);

    const hiddenIds = Object.values(page.objects)
      .filter((node) => node.type === 'frame' && node.hideInViewer)
      .map((node) => node.id);

    expect(hiddenIds).toEqual(['section', 'button']);
  });
});
