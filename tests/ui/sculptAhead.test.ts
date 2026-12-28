import { expect, it } from 'vitest';
import * as figure from '../../src/render/figure';
import { addShape, gearShapes, setCoarse, takeShapes } from '../../src/render/gear';
import { gearColors } from '../../src/render/look';
import { makeRig } from '../../src/render/rig';
import { GEAR_PRESETS } from '../../src/ui/gearPresets';
import * as THREE from 'three';

it.each([['Medium and High', false], ['Low', true]])('%s: the background jobs cover every shape the players and goalies need, so none is sculpted while the page waits', async (_, low) => {
  setCoarse(low);
  const g = globalThis as unknown as { onmessage: unknown };
  g.onmessage = null;
  const { JOBS } = await import('../../src/render/sculptWorker');
  const near = gearColors(GEAR_PRESETS.classic), far = { ...near, stripes: true, padStyle: undefined, maskStyle: undefined };
  for (const job of JOBS) job(near, far);
  const sent = new Set<string>(), shapes = takeShapes(sent);
  expect(shapes.length).toBeGreaterThan(20);
  gearShapes(near);
  gearShapes({ ...far, jersey: '#8f2430' }, 'far');
  for (const n of figure.NUMBERS) makeRig('#c33', new THREE.MeshBasicMaterial(), 'skater', undefined, undefined, n);
  makeRig('#c33', new THREE.MeshBasicMaterial(), 'shooter');
  expect(takeShapes(sent).map((s) => s.key)).toEqual([]);

  // A shape keeps its meshes when it comes back from another thread.
  addShape({ ...shapes[0]!, key: `copy${low}` });
  expect(takeShapes(sent)[0]!.meshes).toEqual(shapes[0]!.meshes);
});
