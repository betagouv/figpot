import { IsLayerTrait } from '@figpot/src/clients/figma';
import { collectInteractionWarning } from '@figpot/src/features/transformers/partials/transformInteractions';
import { ShapeAttributes } from '@figpot/src/models/entities/penpot/shape';

export function transformSceneNode(node: IsLayerTrait): Pick<ShapeAttributes, 'blocked' | 'hidden' | 'fixedScroll'> {
  // Penpot has no sticky layers (scrolling until reaching the top of the screen, then staying there)
  if (node.scrollBehavior === 'STICKY_SCROLLS') {
    collectInteractionWarning(`Penpot has no sticky layers when scrolling, they scroll with the rest of the screen`);
  }

  return {
    blocked: node.locked,
    hidden: node.visible === false,
    // Only set when fixed so other layers keep the Penpot default (absent)
    fixedScroll: node.scrollBehavior === 'FIXED' || node.isFixed === true ? true : undefined,
  };
}
