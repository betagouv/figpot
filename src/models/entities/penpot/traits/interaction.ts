import { Animation } from '@figpot/src/models/entities/penpot/traits/animation';
import { Point } from '@figpot/src/models/entities/penpot/traits/point';
import { Uuid } from '@figpot/src/models/entities/penpot/traits/uuid';

export type EventType = 'click' | 'mouse-press' | 'mouse-over' | 'mouse-enter' | 'mouse-leave' | 'after-delay';

type OverlayPosType = 'manual' | 'center' | 'top-left' | 'top-right' | 'top-center' | 'bottom-left' | 'bottom-right' | 'bottom-center';

// `delay` (milliseconds) is only used by the `after-delay` event. Like Penpot, `destination`, `positionRelativeTo` and `preserveScroll`
// are set on all interactions even when the action does not use them (`null` destination, the source shape as reference)
type InteractionBase = {
  eventType: EventType;
  delay?: number;
  destination?: Uuid | null;
  positionRelativeTo?: Uuid | null;
  preserveScroll?: boolean;
};

type InteractionNavigate = InteractionBase & {
  actionType: 'navigate';
  animation?: Animation;
};

type InteractionOpenOverlay = InteractionBase & {
  actionType: 'open-overlay';
  overlayPosition?: Point;
  overlayPosType?: OverlayPosType;
  closeClickOutside?: boolean;
  backgroundOverlay?: boolean;
  animation?: Animation;
};

type InteractionToggleOverlay = InteractionBase & {
  actionType: 'toggle-overlay';
  overlayPosition?: Point;
  overlayPosType?: OverlayPosType;
  closeClickOutside?: boolean;
  backgroundOverlay?: boolean;
  animation?: Animation;
};

type InteractionCloseOverlay = InteractionBase & {
  actionType: 'close-overlay';
  animation?: Animation;
};

type InteractionPrevScreen = InteractionBase & {
  actionType: 'prev-screen';
};

type InteractionOpenUrl = InteractionBase & {
  actionType: 'open-url';
  url: string;
};

export type Interaction =
  | InteractionNavigate
  | InteractionOpenOverlay
  | InteractionToggleOverlay
  | InteractionCloseOverlay
  | InteractionPrevScreen
  | InteractionOpenUrl;
