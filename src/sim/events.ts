export type SimEventKind = 'stick' | 'puck' | 'post' | 'skate' | 'net' | 'board' | 'whistle';

export interface SimEvent {
  tick: number;
  kind: SimEventKind;
  /** 0..1 loudness hint. */
  strength: number;
}
