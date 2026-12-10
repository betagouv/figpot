import { CanvasNode, IsLayerTrait, SubcanvasNode, TransitionSourceTrait } from '@figpot/src/clients/figma';
import { isPageRootFrameFromId, rootFrameId } from '@figpot/src/features/translators/translateId';
import { PendingInteraction, translateInteractions } from '@figpot/src/features/translators/translateInteractions';
import { PenpotNode } from '@figpot/src/models/entities/penpot/node';
import { Flow, PenpotPage } from '@figpot/src/models/entities/penpot/page';
import { Interaction } from '@figpot/src/models/entities/penpot/traits/interaction';
import { AbstractRegistry } from '@figpot/src/models/entities/registry';
import { deterministicUuid } from '@figpot/src/utils/uuid';

// Prototypes often reuse the same unsupported features (smart animate, variant changes...), so instead of a warning per layer
// the reasons are counted during the whole transformation and summarized at its end
const warnings = new Map<string, number>();

export function collectInteractionWarning(reason: string) {
  warnings.set(reason, (warnings.get(reason) ?? 0) + 1);
}

export function resetInteractionWarnings() {
  warnings.clear();
}

export function reportInteractionWarnings() {
  if (warnings.size === 0) {
    return;
  }

  const lines = Array.from(warnings.entries())
    .sort(([, countA], [, countB]) => countB - countA)
    .map(([reason, count]) => `  - ${reason} (${count} time${count > 1 ? 's' : ''})`);

  console.warn(`some Figma prototype interactions cannot be reproduced exactly in Penpot:\n${lines.join('\n')}`);

  warnings.clear();
}

// Not all node types can be a prototype source (e.g. sections)
export function transformInteractions(
  figmaNode: Pick<IsLayerTrait, 'id'> & Partial<Pick<TransitionSourceTrait, 'interactions'>>,
  isBoard: boolean
): { interactions?: Interaction[] } {
  const interactions = translateInteractions(figmaNode.interactions, isBoard, collectInteractionWarning);

  // Destinations are resolved once the whole page is transformed (`resolveInteractions()`)
  return interactions.length > 0 ? { interactions } : {};
}

// The closest of the given boards holding the node, the node itself included (e.g. an overlay board with its own interactions)
function findClosestOneOf(objects: PenpotPage['objects'], node: PenpotNode, frameIds: Set<string>): string | null {
  let current: PenpotNode | undefined = node;

  while (current) {
    if (frameIds.has(current.id)) {
      return current.id;
    }

    // The root frame has itself as parent
    if (!current.parentId || current.parentId === current.id) {
      return null;
    }

    current = objects[current.parentId];
  }

  return null;
}

// Replace Figma destinations by Penpot ones, dropping the interactions whose destination cannot be one in Penpot. It must run once
// all nodes of the page are transformed since a destination may be transformed after its source
export function resolveInteractions(registry: AbstractRegistry, page: PenpotPage) {
  const mapping = registry.getMapping();

  const resolveDestination = (node: PenpotNode, figmaDestinationId: string): string | null => {
    const destinationId = mapping.nodes.get(figmaDestinationId);
    const destination = destinationId ? page.objects[destinationId] : undefined;

    // Same rules as Penpot: the destination must be a board, other than the shape itself and the board holding it
    if (!destinationId || !destination || destination.type !== 'frame' || destinationId === node.id || destinationId === node.frameId) {
      return null;
    }

    return destinationId;
  };

  // A Figma swap replaces the current overlay when done from one, and a Figma "close" closes the overlay holding the source, so we
  // need to know which boards are opened as overlays. A board reached by a swap from an overlay is an overlay too (e.g. the steps of
  // a wizard), hence repeating until no board is added
  const overlayIds = new Set<string>();
  let overlayAdded = true;

  while (overlayAdded) {
    overlayAdded = false;

    for (const node of Object.values(page.objects)) {
      for (const interaction of (node.interactions ?? []) as PendingInteraction[]) {
        if (
          !interaction.figmaDestinationId ||
          !(interaction.actionType === 'open-overlay' || (interaction.swap && findClosestOneOf(page.objects, node, overlayIds)))
        ) {
          continue;
        }

        const destinationId = resolveDestination(node, interaction.figmaDestinationId);

        if (destinationId && !overlayIds.has(destinationId)) {
          overlayIds.add(destinationId);
          overlayAdded = true;
        }
      }
    }
  }

  for (const node of Object.values(page.objects)) {
    if (!node.interactions) {
      continue;
    }

    const interactions: Interaction[] = [];
    // Without destination Penpot closes the board holding the source, which is not the overlay when the source is in a nested board
    const closestOverlayId = findClosestOneOf(page.objects, node, overlayIds);

    for (const pendingInteraction of node.interactions as PendingInteraction[]) {
      const { figmaDestinationId, swap, ...interaction } = pendingInteraction;

      if (figmaDestinationId !== undefined) {
        const destinationId = resolveDestination(node, figmaDestinationId);

        if (!destinationId) {
          collectInteractionWarning(
            `the destination of an interaction is not synchronized or cannot be one in Penpot (not a board, or the board holding the source), the interaction is ignored`
          );

          continue;
        }

        interaction.destination = destinationId;
      }

      if (interaction.actionType === 'close-overlay' && !interaction.destination && closestOverlayId) {
        interaction.destination = closestOverlayId;
      }

      // In Figma, "back" from an overlay closes it, whereas in Penpot it would go back to the previous screen behind the overlay
      if (interaction.actionType === 'prev-screen' && closestOverlayId) {
        interactions.push({ actionType: 'close-overlay', eventType: interaction.eventType, delay: interaction.delay, destination: closestOverlayId });

        continue;
      }

      if (interaction.actionType === 'open-overlay' && interaction.overlayPosType === 'manual' && interaction.overlayPosition) {
        // Figma gives the offset from the source, whereas Penpot measures it from the board holding the source
        const sourceFrame = node.frameId ? page.objects[node.frameId] : undefined;

        // A screen (or a layer directly on the page) is its own reference, as for Figma
        if (sourceFrame && sourceFrame.id !== rootFrameId && !isPageRootFrameFromId(sourceFrame.id) && 'x' in node && 'x' in sourceFrame) {
          interaction.overlayPosition = {
            x: interaction.overlayPosition.x + node.x - sourceFrame.x,
            y: interaction.overlayPosition.y + node.y - sourceFrame.y,
          };
        }
      }

      if (swap && interaction.actionType === 'navigate') {
        if (closestOverlayId) {
          // Penpot cannot replace an overlay, so closing it before opening the destination as a new one
          interactions.push({
            actionType: 'close-overlay',
            eventType: interaction.eventType,
            delay: interaction.delay,
            destination: closestOverlayId,
          });
          interactions.push({
            actionType: 'open-overlay',
            eventType: interaction.eventType,
            delay: interaction.delay,
            destination: interaction.destination,
            overlayPosType: 'center',
            overlayPosition: { x: 0, y: 0 },
            animation: interaction.animation?.animationType === 'push' ? undefined : interaction.animation,
          });

          continue;
        }

        collectInteractionWarning(`Penpot has no "swap" navigation, a navigation is used instead (it is kept in the history for "back" actions)`);
      }

      if (interaction.actionType === 'navigate' && (interaction.eventType === 'mouse-over' || interaction.eventType === 'mouse-press')) {
        collectInteractionWarning(`Penpot does not go back to the previous screen when the hover or the press ends, the navigation is kept`);
      }

      interactions.push(interaction);
    }

    if (interactions.length > 0) {
      // Same shape as the interactions made in Penpot, so both can be compared field by field. Except overlays placed relatively
      // to the screen (as in Figma), that Penpot would place relatively to the source
      node.interactions = interactions.map((interaction) => ({
        ...interaction,
        destination: interaction.destination ?? null,
        positionRelativeTo:
          (interaction.actionType === 'open-overlay' || interaction.actionType === 'toggle-overlay') && interaction.overlayPosType !== 'manual'
            ? null
            : node.id,
        preserveScroll: interaction.preserveScroll ?? false,
      }));
    } else {
      delete node.interactions;
    }
  }
}

export function transformFlows(
  registry: AbstractRegistry,
  figmaPage: Pick<CanvasNode, 'id' | 'flowStartingPoints'>,
  page: PenpotPage
): PenpotPage['flows'] {
  const mapping = registry.getMapping();
  const flows: Record<string, Flow> = {};

  for (const flowStartingPoint of figmaPage.flowStartingPoints ?? []) {
    const startingFrameId = mapping.nodes.get(flowStartingPoint.nodeId);

    if (!startingFrameId || page.objects[startingFrameId]?.type !== 'frame') {
      collectInteractionWarning(`the starting frame of a flow is not synchronized, the flow is ignored`);

      continue;
    }

    // Deterministic so renaming a flow from Figma updates it instead of recreating it
    const flowId = deterministicUuid(`flow/${figmaPage.id}/${flowStartingPoint.nodeId}`);

    flows[flowId] = { id: flowId, name: flowStartingPoint.name, startingFrame: startingFrameId };
  }

  return Object.keys(flows).length > 0 ? flows : undefined;
}

// Figma prototypes only show top-level frames as screens, those directly on the page or inside sections (which are never screens)
function getFigmaScreenIds(figmaNodes: readonly SubcanvasNode[], screenIds: Set<string> = new Set()): Set<string> {
  for (const figmaNode of figmaNodes) {
    if (figmaNode.type === 'SECTION') {
      getFigmaScreenIds(figmaNode.children, screenIds);
    } else {
      screenIds.add(figmaNode.id);
    }
  }

  return screenIds;
}

// Penpot shows any board in its view mode unless hidden, and hides the boards drawn or moved into another one. So, as Penpot, only
// the screens are kept visible with the destinations of interactions and the starts of flows (to reach screens moved in a group for example)
// Note: it must run once the interactions are resolved
export function transformViewerVisibility(registry: AbstractRegistry, figmaPage: Pick<CanvasNode, 'children'>, page: PenpotPage) {
  const mapping = registry.getMapping();
  const visibleIds = new Set<string>();

  for (const figmaScreenId of getFigmaScreenIds(figmaPage.children)) {
    const screenId = mapping.nodes.get(figmaScreenId);

    if (screenId) {
      visibleIds.add(screenId);
    }
  }

  for (const flow of Object.values(page.flows ?? {})) {
    visibleIds.add(flow.startingFrame);
  }

  for (const node of Object.values(page.objects)) {
    for (const interaction of node.interactions ?? []) {
      if ('destination' in interaction && interaction.destination) {
        visibleIds.add(interaction.destination);
      }
    }
  }

  for (const node of Object.values(page.objects)) {
    // The root frame of the page is not a board
    if (node.type === 'frame' && node.parentId !== node.id && !visibleIds.has(node.id as string)) {
      node.hideInViewer = true;
    }
  }
}
