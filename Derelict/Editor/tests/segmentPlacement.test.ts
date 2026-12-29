import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseSegmentDefs } from '../src/segments.js';
import { EditorCore } from '../src/editor/EditorCore.js';
// @ts-ignore -- use compiled BoardState API
import * as BS from '../../../BoardState/dist/api/public.js';

// ensure that placing a segment via the editor mutates the underlying BoardState

const segLib = `legend: 0=wall, 1=corridor
segment corridor_5 3x5
0 0 0 0 0
1 1 1 1 1
0 0 0 0 0
endsegment
`;

const tokLib = `version: 1
type=tokA
`;

describe('segment placement integration', () => {
  function setup() {
    const state = BS.newBoard(10, segLib, tokLib);
    const core = new EditorCore(BS as any, Object.assign(state, {
      segmentDefs: parseSegmentDefs(segLib), tokenTypes: [], missionName: 'Test',
    }));
    BS.addSegment(state, { instanceId: 'a', type: 'corridor_5', origin: { x: 1, y: 1 }, rot: 90 });
    return { state, core };
  }

  it('moves once, keeping the grabbed cell under the pointer through rotation', () => {
    const { state, core } = setup();
    assert.equal(core.pickUpSegment({ x: 2, y: 4 }), true);
    assert.equal(state.segments.length, 0);
    assert.equal(BS.getCellType(state, { x: 2, y: 4 }), 0);
    assert.equal(core.ui.ghost?.rot, 90);
    assert.deepEqual(core.ui.ghost?.cell, { x: 1, y: 1 });
    core.rotateGhost(1);
    core.setGhostCell({ x: 5, y: 6 });
    assert.deepEqual(core.ui.ghost?.cell, { x: 4, y: 5 });
    assert.equal(core.placeGhost().ok, true);
    assert.equal(core.ui.ghost, null);
    assert.equal(state.segments.length, 1);
    assert.equal(state.segments[0].instanceId, 'a');
    assert.equal(state.segments[0].rot, 180);
    assert.equal(BS.getCellType(state, { x: 5, y: 6 }), 1);
  });

  it('keeps a rejected move active, saves the original and restores on cancel', () => {
    const { state, core } = setup();
    BS.addSegment(state, { instanceId: 'b', type: 'corridor_5', origin: { x: 6, y: 1 }, rot: 90 });
    const before = core.saveMission();
    core.pickUpSegment({ x: 1, y: 1 });
    for (const x of [6, 9]) {
      core.setGhostCell({ x, y: 1 });
      assert.equal(core.placeGhost().ok, false);
      assert.equal(core.moving, true);
      assert.equal(core.saveMission(), before);
    }
    core.clearSelection();
    assert.equal(core.saveMission(), before);
    assert.equal(BS.getCellType(state, { x: 2, y: 4 }), 1);
  });

  it('restores on palette switch and deletes only on explicit removal', () => {
    const { state, core } = setup();
    const cell = { x: 2, y: 4 };
    BS.addToken(state, { instanceId: 't', type: 'tokA', rot: 0, cells: [cell] });
    core.pickUpSegment(cell);
    core.selectToken('tokA');
    assert.equal(state.segments.length, 1);
    core.clearSelection();
    core.pickUpSegment(cell);
    core.deleteSelection();
    core.clearSelection();
    assert.equal(state.segments.length, 0);
    assert.equal(state.tokens.length, 1);
    assert.equal(core.ui.ghost, null);
  });

  it('moves a counter once with its ID, attributes and facing, leaving terrain intact', () => {
    const { state, core } = setup();
    const cell = { x: 2, y: 4 };
    const token = { instanceId: 't', type: 'tokA', rot: 90 as const, cells: [cell], attrs: { owner: 'red' } };
    BS.addToken(state, token);
    const before = core.saveMission();
    core.pickUpAt(cell);
    assert.equal(core.ui.ghost?.rot, 90);
    assert.equal(BS.getTokensAt(state, cell).length, 0);
    assert.equal(state.segments.length, 1);
    core.rotate(1);
    core.setGhostCell({ x: 10, y: 2 });
    assert.equal(core.placeGhost().ok, false);
    assert.equal(core.saveMission(), before);
    core.clearSelection();
    assert.deepEqual(BS.getTokensAt(state, cell), [token]);

    const target = { x: 7, y: 2 };
    core.pickUpAt(cell);
    core.rotate(-1);
    core.setGhostCell(target);
    assert.equal(core.placeGhost().ok, true);
    assert.equal(core.ui.ghost, null);
    assert.equal(state.tokens.length, 1);
    assert.deepEqual(BS.getTokensAt(state, target), [{ ...token, rot: 0, cells: [target] }]);
    core.pickUpAt(target);
    core.deleteSelection();
    core.clearSelection();
    assert.equal(state.tokens.length, 0);
  });

  it('lets the user pick one member of a stack and cancel by switching tools', () => {
    const { state, core } = setup();
    const cell = { x: 2, y: 4 };
    for (const id of ['first', 'second']) {
      BS.addToken(state, { instanceId: id, type: 'tokA', rot: 0, cells: [cell] });
    }
    core.pickUpAt(cell);
    assert.equal(core.moving, false);
    core.pickUpToken('first');
    assert.equal(BS.getTokensAt(state, cell)[0].instanceId, 'second');
    core.selectSegment('corridor_5');
    assert.equal(BS.getTokensAt(state, cell).length, 2);
    assert.equal(state.segments.length, 1);
  });

  it('places rotated segment and updates board state', () => {
    const state = BS.newBoard(10, segLib, tokLib);
    const core = new EditorCore(BS as any, state as any);
    core.selectSegment('corridor_5');
    core.rotateGhost(1);
    core.setGhostCell({ x: 0, y: 0 });
    const res = core.placeGhost();
    assert.equal(res.ok, true);
    assert.equal(BS.getCellType(state as any, { x: 1, y: 0 }), 1);
    assert.equal(BS.getCellType(state as any, { x: 0, y: 1 }), 0);
    assert.equal(state.segments.length, 1);
    assert.equal(state.segments[0].rot, 90);
  });
});

