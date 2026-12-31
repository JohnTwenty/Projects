import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { newBoard, importBoardText, importPlayableMission, exportBoardText, addToken } from '../dist/api/public.js';

const fixture = (p) => fs.readFileSync(path.join('fixtures', p), 'utf8');

describe('mission import/export', () => {
  const segLib = fixture('lib_segments.txt');
  const tokLib = fixture('lib_tokens.txt');
  const missionText = fixture('mission.txt');

  it('import mission builds expected BoardState', () => {
    const board = newBoard(40, segLib, tokLib);
    importBoardText(board, missionText);
    assert.strictEqual(board.segments.length, 3);
    assert.strictEqual(board.tokens.length, 2);
  });

  it('expands legacy missions without moving pieces and round-trips the new corner', () => {
    const board = newBoard(45, segLib, tokLib);
    importBoardText(board, missionText);
    assert.equal(board.size, 40);
    const old = exportBoardText(board, 'Test');
    const mission = importPlayableMission(board, missionText);
    assert.equal(mission.size, 45);
    assert.equal(exportBoardText(board, 'Test'), old.replace('board: 40', 'board: 45'));
    addToken(board, { instanceId: 'M2', type: 'marine', rot: 0, cells: [{ x: 44, y: 44 }] });
    const saved = exportBoardText(board, 'Test');
    const restored = newBoard(40, segLib, tokLib);
    importPlayableMission(restored, saved);
    assert.equal(restored.size, 45);
    assert.equal(exportBoardText(restored, 'Test'), saved);
  });

  it('export -> import preserves IDs', () => {
    const board = newBoard(40, segLib, tokLib);
    importBoardText(board, missionText);
    const text = exportBoardText(board, 'Test');
    const board2 = newBoard(40, segLib, tokLib);
    importBoardText(board2, text);
    delete board.getCellType;
    delete board2.getCellType;
    assert.deepStrictEqual(board2, board);
  });

  it('deterministic export ordering', () => {
    const board = newBoard(40, segLib, tokLib);
    importBoardText(board, missionText);
    const text1 = exportBoardText(board, 'Test');
    const text2 = exportBoardText(board, 'Test');
    assert.strictEqual(text1, text2);
  });

  it('export skips tokens missing instanceId', () => {
    const board = newBoard(40, segLib, tokLib);
    importBoardText(board, missionText);
    board.tokens.push({ type: 'door', rot: 0, cells: [{ x: 0, y: 0 }] });
    assert.doesNotThrow(() => exportBoardText(board, 'Test'));
  });

  it('parses and serializes rules section', () => {
    const board = newBoard(40, segLib, tokLib);
    const textWithRules = missionText + '\n\nrules:\n  turn: 3\n  activeplayer: 2\n';
    const mission = importBoardText(board, textWithRules);
    assert.equal(mission.rules.turn, 3);
    assert.equal(mission.rules.activeplayer, 2);
    const out = exportBoardText(board, 'Test', { rules: mission.rules });
      assert.match(out, /rules:\n  activeplayer: 2\n  turn: 3/);
    });
  });


it('migrates unnumbered markers and blips, dropping obsolete lurk tokens', () => {
  const tokens = 'version: 1\ntype=blip_1\ntype=drop_marine_1\ntype=start_marine_1';
  const board = newBoard(45, fixture('lib_segments.txt'), tokens);
  const mission = importPlayableMission(board, [
    'board: 45', 'tokens:', '  x: lurk pos=(2,2) rot=0',
    '  b: blip pos=(2,3) rot=0', '  d: drop_marine pos=(2,4) rot=0',
    '  s: start_marine pos=(2,5) rot=90', 'rules:', '  finite_aliens: true',
  ].join('\n'));
  assert.deepEqual(mission.tokens.map(t => t.type), ['blip_1','drop_marine_1','start_marine_1']);
  assert.equal(mission.rules.finite_aliens, true);
  assert.ok(!exportBoardText(board).includes('lurk'));
});

it('skips missing assets on import while preserving known placements and rules', () => {
  const text = [
    'board: 45', 'instances:', '  old: missing_section pos=(2,2) rot=0',
    '  room: L_room_5x5 pos=(2,2) rot=90', 'tokens:',
    '  x: missing_token pos=(3,3) rot=0', '  m: marine pos=(3,3) rot=180',
    'rules:', '  no_lurk: true',
  ].join('\n');
  for (const load of [importBoardText, importPlayableMission]) {
    const board = newBoard(45, fixture('lib_segments.txt'), fixture('lib_tokens.txt'));
    const mission = load(board, text);
    assert.deepEqual(mission.segments.map(s => s.instanceId), ['room']);
    assert.deepEqual(mission.tokens.map(t => t.instanceId), ['m']);
    assert.equal(mission.rules.no_lurk, true);
    assert.equal(board.segments.length, 1);
    assert.equal(board.tokens.length, 1);
    assert.doesNotMatch(exportBoardText(board), /missing_/);
    assert.throws(() => load(board, text.replace('missing_section', 'L_room_5x5')),
      e => e.code === 'ERR_OVERLAP');
  }
});
