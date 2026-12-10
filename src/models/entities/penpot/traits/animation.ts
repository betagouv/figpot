export type EasingType = 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out';

export type Direction = 'right' | 'left' | 'up' | 'down';

type AnimationDissolve = {
  animationType: 'dissolve';
  duration: number;
  easing: EasingType;
};

type AnimationSlide = {
  animationType: 'slide';
  duration: number;
  easing: EasingType;
  way: 'in' | 'out';
  direction: Direction;
  offsetEffect: boolean;
};

type AnimationPush = {
  animationType: 'push';
  duration: number;
  easing: EasingType;
  direction: Direction;
};

export type Animation = AnimationDissolve | AnimationSlide | AnimationPush;
