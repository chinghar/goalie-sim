import type * as THREE from 'three';
import { LOOK } from './look';
import { ball, box, capsule, merge, type Piece } from './gear';

// Jointed player parts, each built around its joint (hip, shoulder) or centre (torso, helmet).
// Local X forward, Y up, Z to the player's right. Sizes match the old box bodies. No browser APIs.

const F = LOOK.figure;

/** Hips up to the shoulders, centred on the old 0.85 x 1.9 x 1.45 jersey box. */
const torso = (jersey: string): Piece[] => [
  box(0.8, 1.7, 1.0, 0, 0.1, 0, jersey, 0.25),
  ball(0.3, 0, 0.8, 0.42, jersey), ball(0.3, 0, 0.8, -0.42, jersey),
  box(0.75, 0.55, 1.05, 0, -0.8, 0, F.pants, 0.2),
];
const helmet = (): Piece[] => [ball(0.42, 0, 0, 0, F.helmet), box(0.08, 0.42, 0.5, 0.38, -0.1, 0, F.visor)];
/** Pivot at the hip, 2.6 ft long down to the skate blade. */
const leg = (): Piece[] => [
  capsule(0.22, 0.76, 0, -0.7, 0, F.pants),
  capsule(0.18, 0.64, 0, -1.7, 0, F.pants),
  box(0.9, 0.4, 0.35, 0.15, -2.35, 0, F.skate, 0.08),
  box(1.0, 0.1, 0.06, 0.1, -2.55, 0, F.steel),
];
/** Pivot at the hip, 1.25 ft down to the knee. */
const thigh = (): Piece[] => [capsule(0.22, 0.76, 0, -0.7, 0, F.pants)];
/** Pivot at the knee, down to the ankle joint 0.95 ft below it. */
const shin = (): Piece[] => [capsule(0.18, 0.64, 0, -0.45, 0, F.pants)];
/** Pivot at the ankle: skate boot and steel, blade bottom 0.4 ft below. */
const foot = (): Piece[] => [
  box(0.9, 0.4, 0.35, 0.15, -0.15, 0, F.skate, 0.08),
  box(1.0, 0.1, 0.06, 0.1, -0.35, 0, F.steel),
];
/** Pivot at the shoulder, hanging down, ending in a glove. */
const arm = (jersey: string): Piece[] => [capsule(0.12, 0.9, 0, -0.65, 0, jersey), ball(0.17, 0, -1.25, 0, F.glove)];

const cache = new Map<string, THREE.BufferGeometry>();
const once = (key: string, f: () => Piece[]) => {
  let g = cache.get(key);
  if (!g) { g = merge(f()); cache.set(key, g); }
  return g;
};
export const torsoGeometry = (jersey: string) => once('torso' + jersey, () => torso(jersey));
export const armGeometry = (jersey: string) => once('arm' + jersey, () => arm(jersey));
export const helmetGeometry = () => once('helmet', helmet);
export const legGeometry = () => once('leg', leg);
export const thighGeometry = () => once('thigh', thigh);
export const shinGeometry = () => once('shin', shin);
export const footGeometry = () => once('foot', foot);
