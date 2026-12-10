import { Action, DirectionalTransition, Easing, Interaction as FigmaInteraction, NodeAction, Transition, Trigger } from '@figpot/src/clients/figma';
import { Animation, Direction, EasingType } from '@figpot/src/models/entities/penpot/traits/animation';
import { EventType, Interaction } from '@figpot/src/models/entities/penpot/traits/interaction';

// Destinations are Figma node IDs until the whole page is transformed, since a destination may be transformed after its source,
// may not be synchronized (excluded, in another file...) or may not be a board (see `resolveInteractions()`)
// `swap` marks a Figma "swap" whose translation depends on its source being shown as an overlay or not, which is also only known
// once the whole page is transformed
export type PendingInteraction = Interaction & {
  figmaDestinationId?: string;
  swap?: boolean;
};

export type InteractionWarningCollector = (reason: string) => void;

// Note: the Figma REST API names the drag trigger `DRAG` whereas its specification and the plugin API name it `ON_DRAG`
type FigmaTriggerType = Trigger['type'] | 'DRAG';

export function translateEasing(easing: Easing, warn: InteractionWarningCollector): EasingType {
  switch (easing.type) {
    case 'LINEAR':
      return 'linear';
    case 'EASE_IN':
      return 'ease-in';
    case 'EASE_OUT':
      return 'ease-out';
    case 'EASE_IN_AND_OUT':
      return 'ease-in-out';
    case 'EASE_IN_BACK':
      warn(`the "ease in back" easing has no Penpot equivalent, "ease in" is used instead`);

      return 'ease-in';
    case 'EASE_OUT_BACK':
      warn(`the "ease out back" easing has no Penpot equivalent, "ease out" is used instead`);

      return 'ease-out';
    case 'EASE_IN_AND_OUT_BACK':
      warn(`the "ease in and out back" easing has no Penpot equivalent, "ease in and out" is used instead`);

      return 'ease-in-out';
    case 'CUSTOM_CUBIC_BEZIER':
      warn(`custom bezier easings have no Penpot equivalent, "ease" is used instead`);

      return 'ease';
    default:
      // Springs (`GENTLE`, `QUICK`, `BOUNCY`, `SLOW`, `CUSTOM_SPRING`) decelerate until they settle
      warn(`spring easings have no Penpot equivalent, "ease out" is used instead`);

      return 'ease-out';
  }
}

export function translateDirection(direction: DirectionalTransition['direction']): Direction {
  // Both tools name the direction the moving layer goes to
  switch (direction) {
    case 'LEFT':
      return 'left';
    case 'RIGHT':
      return 'right';
    case 'TOP':
      return 'up';
    case 'BOTTOM':
      return 'down';
  }
}

export function translateAnimation(transition: Transition | null, isOverlay: boolean, warn: InteractionWarningCollector): Animation | undefined {
  if (!transition) {
    return undefined;
  }

  // Figma gives durations in seconds, Penpot expects integer milliseconds
  const duration = Math.round(transition.duration * 1000);
  const easing = translateEasing(transition.easing, warn);

  if ('matchLayers' in transition && transition.matchLayers) {
    warn(`smart animate has no Penpot equivalent, transitions matching layers are made without it`);
  }

  switch (transition.type) {
    case 'DISSOLVE':
      return { animationType: 'dissolve', duration, easing };
    case 'SMART_ANIMATE':
    case 'SCROLL_ANIMATE':
      warn(`smart animate has no Penpot equivalent, a dissolve is used instead`);

      return { animationType: 'dissolve', duration, easing };
    // "Move" makes the destination go over the current screen (or the current screen go away from the destination), whereas
    // "slide" also moves the other one a bit, which is the Penpot "offset effect"
    case 'MOVE_IN':
    case 'MOVE_OUT':
    case 'SLIDE_IN':
    case 'SLIDE_OUT':
      return {
        animationType: 'slide',
        duration,
        easing,
        way: transition.type === 'MOVE_IN' || transition.type === 'SLIDE_IN' ? 'in' : 'out',
        direction: translateDirection(transition.direction),
        offsetEffect: transition.type === 'SLIDE_IN' || transition.type === 'SLIDE_OUT',
      };
    case 'PUSH':
      // Penpot does not allow pushing overlays (Figma neither from its interface)
      if (isOverlay) {
        warn(`Penpot cannot push overlays, they are moved in instead`);

        return { animationType: 'slide', duration, easing, way: 'in', direction: translateDirection(transition.direction), offsetEffect: false };
      }

      return { animationType: 'push', duration, easing, direction: translateDirection(transition.direction) };
  }
}

export function translateTrigger(
  trigger: Trigger,
  isBoard: boolean,
  warn: InteractionWarningCollector
): Pick<Interaction, 'eventType' | 'delay'> | null {
  const type = trigger.type as FigmaTriggerType;

  switch (type) {
    // Penpot runs click interactions when the pointer is pressed, which is exactly the Figma "mouse down"
    case 'ON_CLICK':
    case 'MOUSE_DOWN':
      return { eventType: 'click' };
    case 'MOUSE_UP':
      warn(`Penpot has no "mouse up" trigger, a click (run on mouse down) is used instead`);

      return { eventType: 'click' };
    case 'ON_DRAG':
    case 'DRAG':
      warn(`Penpot has no "drag" trigger, a click is used instead`);

      return { eventType: 'click' };
    // Like Figma, Penpot reverts "while hovering" and "while pressing" overlays when the hover or the press ends (not navigations,
    // see `translateNodeAction()`)
    case 'ON_HOVER':
      return { eventType: 'mouse-over' };
    case 'ON_PRESS':
      return { eventType: 'mouse-press' };
    case 'MOUSE_ENTER':
    case 'MOUSE_LEAVE':
      if ('delay' in trigger && trigger.delay > 0) {
        warn(`Penpot cannot delay "mouse enter" and "mouse leave" triggers, the delay is ignored`);
      }

      return { eventType: type === 'MOUSE_ENTER' ? 'mouse-enter' : 'mouse-leave' };
    case 'AFTER_TIMEOUT':
      // Penpot only allows it on boards (Figma only on top-level frames)
      if (!isBoard) {
        warn(`Penpot only runs "after delay" triggers on boards, the interaction is ignored`);

        return null;
      }

      return { eventType: 'after-delay', delay: 'timeout' in trigger ? Math.round(trigger.timeout * 1000) : 0 };
    case 'ON_KEY_DOWN':
      warn(`Penpot has no keyboard trigger, the interaction is ignored`);

      return null;
    default:
      warn(`Penpot has no "${type.toLowerCase().replace(/_/g, ' ')}" trigger, the interaction is ignored`);

      return null;
  }
}

function translateNodeAction(eventType: EventType, action: NodeAction, warn: InteractionWarningCollector): PendingInteraction | null {
  const figmaDestinationId = action.destinationId ?? undefined;

  switch (action.navigation) {
    case 'NAVIGATE':
    case 'SWAP':
      return {
        actionType: 'navigate',
        eventType,
        figmaDestinationId,
        // The current Figma property is `resetScrollPosition`, `preserveScrollPosition` is the deprecated one
        preserveScroll: action.resetScrollPosition === false || action.preserveScrollPosition === true,
        animation: translateAnimation(action.transition, false, warn),
        swap: action.navigation === 'SWAP' ? true : undefined,
      };
    case 'OVERLAY':
      // The Figma REST API does not expose the overlay settings of frames (position, background, close when clicking outside),
      // except the offset of a manual position given on the action itself
      warn(
        `the Figma API does not give the overlay settings of frames, overlays are centered without background nor closing when clicking outside unless positioned manually`
      );

      return {
        actionType: 'open-overlay',
        eventType,
        figmaDestinationId,
        overlayPosType: action.overlayRelativePosition ? 'manual' : 'center',
        overlayPosition: action.overlayRelativePosition
          ? { x: action.overlayRelativePosition.x, y: action.overlayRelativePosition.y }
          : { x: 0, y: 0 },
        animation: translateAnimation(action.transition, true, warn),
      };
    case 'SCROLL_TO':
      warn(`Penpot cannot scroll to a layer, the action is ignored`);

      return null;
    case 'CHANGE_TO':
      warn(`Penpot prototypes cannot change the variant of a component, the action is ignored`);

      return null;
  }
}

export function translateAction(eventType: EventType, action: Action | null, warn: InteractionWarningCollector): PendingInteraction | null {
  if (!action) {
    return null;
  }

  switch (action.type) {
    case 'NODE':
      return translateNodeAction(eventType, action as NodeAction, warn);
    case 'BACK':
      return { actionType: 'prev-screen', eventType };
    case 'CLOSE':
      // Without destination Penpot closes the overlay holding the shape
      return { actionType: 'close-overlay', eventType };
    case 'URL':
      if ('openInNewTab' in action && action.openInNewTab === false) {
        warn(`Penpot always opens links in a new tab`);
      }

      return { actionType: 'open-url', eventType, url: 'url' in action ? action.url : '' };
    case 'SET_VARIABLE':
    case 'SET_VARIABLE_MODE':
    case 'CONDITIONAL':
      warn(`Penpot prototypes have no variables nor conditions, the action is ignored`);

      return null;
    default:
      warn(`Penpot cannot run the "${action.type.toLowerCase().replace(/_/g, ' ')}" action, it is ignored`);

      return null;
  }
}

export function translateInteractions(
  figmaInteractions: FigmaInteraction[] | undefined,
  isBoard: boolean,
  warn: InteractionWarningCollector
): PendingInteraction[] {
  const interactions: PendingInteraction[] = [];

  for (const figmaInteraction of figmaInteractions ?? []) {
    if (!figmaInteraction.trigger) {
      continue;
    }

    const trigger = translateTrigger(figmaInteraction.trigger, isBoard, warn);
    if (!trigger) {
      continue;
    }

    // Figma runs all the actions of a trigger in order, Penpot runs all the interactions having the same trigger in order
    for (const action of figmaInteraction.actions ?? []) {
      const interaction = translateAction(trigger.eventType, action, warn);

      if (interaction) {
        interactions.push(trigger.delay !== undefined ? { ...interaction, delay: trigger.delay } : interaction);
      }
    }
  }

  return interactions;
}
