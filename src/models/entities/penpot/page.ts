import { PenpotNode } from '@figpot/src/models/entities/penpot/node';

// A prototype flow, starting from a board
export type Flow = {
  id: string;
  name: string;
  startingFrame: string;
};

export type PenpotPage = {
  id: string;
  name: string;
  background?: string;
  flows?: Record<string, Flow>;
  objects: Record<string, PenpotNode>;
};
