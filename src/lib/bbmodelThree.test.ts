import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOX_FACE_ORDER,
  computeCubeTransformSpec,
  computeFaceUvCorners,
  resolveBbmodelTextureIndex,
  resolveFallbackElementColor,
  triangulateMeshFaceIndices,
} from './bbmodelThree';
import type {NormalizedBbmodel} from '../../shared/bbmodel';

test('computeCubeTransformSpec respects parent outliner origin and element inflate', () => {
  const spec = computeCubeTransformSpec(
    {
      type: 'cube',
      from: [4, 10, 4],
      to: [12, 18, 12],
      origin: [8, 12, 8],
      rotation: [0, 90, 0],
      inflate: 0.5,
    },
    [8, 8, 8],
  );

  assert.deepEqual(spec.size, [9, 9, 9]);
  assert.deepEqual(spec.pivotPosition, [0, 4, 0]);
  assert.deepEqual(spec.meshOffset, [0, 2, 0]);
  assert.ok(Math.abs(spec.rotationRad[1] - Math.PI / 2) < 1e-6);
});

test('computeFaceUvCorners maps Blockbench top-down pixel UVs to WebGL bottom-up UVs', () => {
  const corners = computeFaceUvCorners([0, 0, 8, 8], 16, 16, 0);
  // [TL, TR, BL, BR]
  assert.deepEqual(corners, [
    [0, 1],
    [0.5, 1],
    [0, 0.5],
    [0.5, 0.5],
  ]);

  const rotated90 = computeFaceUvCorners([0, 0, 8, 8], 16, 16, 90);
  assert.deepEqual(rotated90, [
    [0, 0.5],
    [0, 1],
    [0.5, 0.5],
    [0.5, 1],
  ]);
});

test('resolveBbmodelTextureIndex matches numeric index, string id, and uuid', () => {
  const model: NormalizedBbmodel = {
    meta: {format_version: '4.10', model_format: 'free'},
    resolution: {width: 16, height: 16},
    elements: [],
    outliner: [],
    textures: [
      {id: '0', uuid: 'tex-a', name: 'cloak.png'},
      {id: '1', uuid: 'tex-b', name: 'trim.png'},
    ],
  };

  assert.equal(BOX_FACE_ORDER.length, 6);
  assert.equal(resolveBbmodelTextureIndex(0, model), 0);
  assert.equal(resolveBbmodelTextureIndex('1', model), 1);
  assert.equal(resolveBbmodelTextureIndex('tex-b', model), 1);
  assert.equal(resolveBbmodelTextureIndex('cloak.png', model), 0);
  assert.equal(resolveBbmodelTextureIndex(null, model), -1);
});

test('triangulateMeshFaceIndices fans n-gons into triangles and parses hex colors', () => {
  assert.deepEqual(triangulateMeshFaceIndices(2), []);
  assert.deepEqual(triangulateMeshFaceIndices(3), [0, 1, 2]);
  assert.deepEqual(triangulateMeshFaceIndices(4), [0, 1, 2, 0, 2, 3]);
  assert.equal(resolveFallbackElementColor('#E25303'), 0xe25303);
  assert.equal(resolveFallbackElementColor('#fff'), 0xffffff);
});
