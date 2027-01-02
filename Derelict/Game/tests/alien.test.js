import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { alienView } from '../dist/src/alienView.js';
import { AlienAI } from '../../Players/dist/src/index.js';
import { newBoard, importPlayableMission } from '../../BoardState/dist/api/public.js';
import { BasicRules, marineHasLineOfSight } from '../../Rules/dist/src/index.js';

test('alien view strips private attributes and copies board coordinates', () => {
  const board = { tokens: [
    { type: 'marine', rot: 0, cells: [{x:1,y:1}], attrs: { secret: 42 } },
    { type: 'entry_alien', instanceId: 'e', rot: 90, cells: [{x:2,y:1}] },
  ] };
  const reserves = [{type:'blip_2',rot:90,instanceId:'b',entryId:'e',cells:[]}];
  const view = alienView(board,reserves,marineHasLineOfSight);
  assert.deepEqual(view.pieces[0], { type:'marine',rot:0,cell:{x:1,y:1} });
  assert.deepEqual(view.pieces[2], { type:'blip_2',rot:90,cell:{x:2,y:1},reserveId:'b' });
  assert.notEqual(view.pieces[2].cell,board.tokens[1].cells[0]);
});

test('aliens reach stationary marines on Suicide Mission using only offered actions', async t => {
  let seed = 1;
  t.mock.method(Math, 'random', () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 2 ** 32;
  });
  const read = path => readFileSync(new URL('../../public/' + path, import.meta.url),'utf8');
  const board = newBoard(45,read('assets/segments.txt'),read('assets/tokens.txt'));
  importPlayableMission(board,read('missions/Suicide-Mission.txt'));
  const rules = new BasicRules(board);
  const ai = new AlienAI(() => alienView(board,rules.supply.units,marineHasLineOfSight));
  const marines = { choose: async options => {
    assert.ok(rules.getState().turn <= 5, 'no contact after five turns');
    return options.find(o => o.action === 'pass') ?? options.find(o => o.action === 'accept') ?? options[0];
  }};
  let decisions = 0;
  const contact = new Error('made contact');
  const aliens = { choose: async options => {
    assert.ok(++decisions < 1000, 'possible free action loop');
    const choice = await ai.choose(options);
    assert.ok(options.includes(choice), 'AI must return one of the offered objects');
    if (choice.action === 'assault' && board.tokens.some(m => m.type.startsWith('marine') &&
        m.cells[0].x === choice.coord.x && m.cells[0].y === choice.coord.y)) throw contact;
    return choice;
  }};
  await assert.rejects(rules.runGame(marines,aliens), contact);
});
