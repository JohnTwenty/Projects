import test from 'node:test';
import assert from 'node:assert/strict';
import { BasicRules, canEnter } from '../dist/src/index.js';
import { Reinforcements } from '../dist/src/reinforcements.js';

const piece = (type, x, y, instanceId = type) => ({ type, instanceId, rot: 0, cells: [{ x, y }] });
const gate = () => piece('entry_alien', 8, 1, 'east');
const board = () => ({ size: 15, segments: [], tokens: [piece('marine', 1, 1), gate()] });
const reserve = (type, id) => ({
  type, instanceId: id, cells: [], entryId: 'east', arrivalTurn: 1, rot: 0,
});
const stop = new Error('checkpoint');
const pick = (options, action, unitId) => {
  const match = options.find(o => o.action === action && (!unitId || o.unitId === unitId));
  assert.ok(match, 'expected ' + action);
  return match;
};
const passing = { choose: async options => pick(options, 'pass') };
const resume = (b, units, flags = {}) => new BasicRules(b, undefined, undefined, {
  activePlayer: 2, ...flags,
  reinforcements: JSON.stringify({ stack: [], reserves: units, drawsLeft: 0 }),
});

test('physical stack, exclusion, recycling, and finite aliens', () => {
  for (const no_blip_2s of [false,true]) {
    const b = board();
    const supply = new Reinforcements(b, { no_blip_2s });
    const counts = () => [1,2,3].map(n => supply.state.stack.filter(t => t === 'blip_' + n).length);
    assert.deepEqual(counts(), [9,no_blip_2s ? 0 : 4,9]);
    b.tokens.push(piece('blip_1',4,4));
    supply.units.push(reserve('blip_3','b'));
    supply.state.stack.length = 0;
    supply.peek();
    assert.deepEqual(counts(), [8,no_blip_2s ? 0 : 4,8]);
    supply.state.stack.length = 0;
    supply.flags.finite_aliens = true;
    assert.equal(supply.peek(), undefined);
    assert.equal(supply.possible, false);
  }
});

test('entry checks Manhattan range on arrival, adjacency and sight every turn, and all physical blockers', () => {
  const b = board();
  const m = b.tokens[0];
  const ok = (type, fresh = true) => canEnter(b, gate(), type, fresh);
  assert.ok(ok('blip_1'));
  m.cells = [{ x: 4, y: 3 }];
  assert.ok(!ok('blip_1'));
  assert.ok(ok('blip_1',false));
  m.cells = [{ x: 7, y: 2 }];
  assert.ok(!ok('blip_1',false));
  assert.ok(ok('alien'));
  m.cells = [{ x: 1, y: 1 }];
  m.rot = 270;
  assert.ok(!ok('blip_1',false));
  assert.ok(ok('alien'));
  m.rot = 0;
  for (const type of ['flame','door','marine','alien','blip_3']) {
    b.tokens.push(piece(type,8,1));
    assert.ok(!ok('alien') && !ok('blip_1'));
    b.tokens.pop();
  }
});

test('three draws fill one reserve, fourth discarded, identities and AP survive save', async () => {
  const b = board();
  const rules = new BasicRules(b);
  let step = 0;
  const alien = { choose: async opts => {
    step++;
    if (step <= 3) return pick(opts,'deploy');
    if (step === 4) return pick(opts,'activate','blip-1');
    if (step === 5) return pick(opts,'activate','blip-2');
    if (step === 6) {
      assert.ok(!opts.some(o => o.unitId === 'blip-1'));
      assert.ok(!opts.some(o => o.action === 'move'));
      return pick(opts,'entry','blip-2');
    }
    assert.equal(pick(opts,'pass').apRemaining,5);
    assert.ok(!opts.some(o => o.action === 'reveal'));
    throw stop;
  }};
  await assert.rejects(rules.runGame(passing,alien), stop);
  assert.equal(rules.supply.state.stack.length,18);
  const saved = rules.saveReinforcements();
  const restored = new BasicRules(b,undefined,undefined,{...saved,activePlayer:2});
  assert.deepEqual(restored.supply.state,rules.supply.state);
  assert.equal(restored.supply.units.length,2);
  assert.equal(restored.supply.units[0].deactivated,true);
  await assert.rejects(restored.runGame(passing,{choose:async opts => {
    assert.equal(pick(opts,'pass').apRemaining,5);
    assert.ok(!opts.some(o => o.unitId === 'blip-1'));
    throw stop;
  }}),stop);
});

test('cancel and confirm excess aliens, orient the survivor, keep existing units', async () => {
  const units = [reserve('blip_3','b'), reserve('alien','a'), reserve('alien','c')];
  const b = board();
  b.tokens.push(piece('door',8,1));
  const rules = resume(b,units);
  let step = 0;
  await assert.rejects(rules.runGame(passing,{choose:async opts => {
    switch (++step) {
      case 1: return pick(opts,'activate','b');
      case 2: return pick(opts,'reveal');
      case 3: assert.match(opts[0].privateMessage,/Place 1 and forfeit 2/); return pick(opts,'cancel');
      case 4: assert.deepEqual(rules.supply.units,units); return pick(opts,'reveal');
      case 5: return pick(opts,'confirm');
      case 6: return pick(opts,'turnLeft');
      case 7: return pick(opts,'done');
      default: throw stop;
    }
  }}),stop);
  assert.deepEqual(rules.supply.units.map(u => u.rot),[0,0,270]);
  assert.equal(rules.supply.alienCount,3);
  assert.equal(b.tokens.length,3);
});

test('No Lurk pays 1 AP once and discards remaining draws when the entry fills', async () => {
  const b = board();
  const rules = new BasicRules(b,undefined,undefined,{no_lurk:true});
  let step = 0;
  await assert.rejects(rules.runGame(passing,{choose:async opts => {
    if (++step === 1) return pick(opts,'deploy');
    if (step === 2) return pick(opts,'activate');
    assert.equal(pick(opts,'pass').apRemaining,5);
    assert.ok(!opts.some(o => o.action === 'reveal'));
    throw stop;
  }}),stop);
  assert.equal(rules.supply.units.length,0);
  assert.equal(rules.supply.state.stack.length,18);
});

test('blocked No Lurk draws do not decide victory until the finite stack is exhausted', async () => {
  const b = board();
  b.tokens.push(piece('door',8,1));
  const logs = [];
  const rules = new BasicRules(b,undefined,undefined,{no_lurk:true,finite_aliens:true,no_blip_2s:true},
    m => logs.push(m));
  await rules.runGame(passing,passing);
  assert.equal(logs.filter(m => m.includes('discarded')).length,18);
  assert.equal(rules.getState().turn,8);
  assert.match(logs.at(-1),/Marine victory/);
});

test('blocked reserve can reveal under marine sight and aliens enter only at their own gate',async () => {
  const b = board();
  b.tokens[0].rot = 270;
  b.tokens.push(piece('entry_alien',4,10,'other'));
  const rules = resume(b,[reserve('blip_1','b')],{finite_aliens:true});
  let step = 0;
  await assert.rejects(rules.runGame(passing,{choose:async opts => {
    switch (++step) {
      case 1: return pick(opts,'activate');
      case 2: assert.ok(!opts.some(o => o.action === 'entry')); return pick(opts,'reveal');
      case 3: return pick(opts,'done');
      case 4: return pick(opts,'activate');
      case 5: assert.deepEqual(pick(opts,'entry').coord,gate().cells[0]); return pick(opts,'entry');
      default: throw stop;
    }
  }}),stop);
  assert.equal(b.tokens.at(-1).type,'alien');
});

test('the last flamer shot wins immediately only if it burns the objective', async () => {
  for (const hit of [true,false]) {
    const b = board();
    b.tokens[0].type = 'marine_flame';
    b.tokens.push(piece('objective_flame',hit ? 1 : 4,3));
    const rules = new BasicRules(b,undefined,undefined,{flamerFuel:1});
    let step = 0;
    await rules.runGame({choose:async opts => {
      if (++step === 1) return pick(opts,'activate');
      assert.equal(step,2);
      return opts.find(o => o.action === 'shoot' && o.coord.x === 1 && o.coord.y === 3);
    }}, passing);
    assert.match(rules.outcome,hit ? /Marine victory/ : /Alien victory/);
  }
});

test('a full reserve of six can select an alien, without taking a blip out of play', async () => {
  const units = ['blip_1','blip_2','blip_3','alien','alien','alien'].map((type,i) => reserve(type,'unit-'+i));
  const rules = resume(board(),units);
  let step = 0;
  await assert.rejects(rules.runGame(passing,{choose:async opts => {
    if (++step === 1) {
      assert.equal(opts.filter(o => o.action === 'activate').length,6);
      return pick(opts,'activate','unit-5');
    }
    if (step === 2) return pick(opts,'entry');
    assert.equal(pick(opts,'pass').apRemaining,5);
    throw stop;
  }}),stop);
  assert.deepEqual(rules.supply.units,units.slice(0,5));
});

test('entry triggers overwatch and a kill ends a finite mission with the last alien gone', async () => {
  const b = board();
  b.tokens[0].rot = 270;
  b.tokens.push(piece('overwatch',1,1));
  const rules = resume(b,[reserve('alien','last')],{finite_aliens:true});
  const rolls = [0.99,0.1];
  const rand = Math.random;
  try {
    Math.random = () => rolls.shift() ?? 0;
    let step = 0;
    await rules.runGame(passing,{choose:async opts => {
      assert.ok(++step <= 2);
      return pick(opts,step === 1 ? 'activate' : 'entry');
    }});
  } finally {
    Math.random = rand;
  }
  assert.equal(rolls.length,0);
  assert.equal(rules.supply.alienCount,0);
  assert.match(rules.outcome,/Marine victory/);
});

test('reserve conversion applies the global alien limit before spending AP', async () => {
  const b = board();
  for (let i=0;i<20;i++) b.tokens.push(piece('alien',i%10,10+Math.floor(i/10),'on-'+i));
  const rules = resume(b,[reserve('alien','a'),reserve('blip_3','b')]);
  let step = 0;
  await assert.rejects(rules.runGame(passing,{choose:async opts => {
    switch (++step) {
      case 1: return pick(opts,'activate','b');
      case 2: return pick(opts,'reveal');
      case 3: assert.match(opts[0].privateMessage,/Place 1 and forfeit 2/); return pick(opts,'confirm');
      case 4: return pick(opts,'done');
      default: throw stop;
    }
  }}),stop);
  assert.equal(rules.supply.alienCount,22);
});

test('a newly drawn blip can wait until next turn to bypass the six-cell check', async () => {
  const b = board();
  b.tokens[0].cells = [{ x:3, y:1 }];
  const rules = resume(b,[reserve('blip_1','waiting')],{finite_aliens:true});
  let step = 0;
  await assert.rejects(rules.runGame(passing,{choose:async opts => {
    switch (++step) {
      case 1: return pick(opts,'activate');
      case 2: assert.ok(!opts.some(o => o.action === 'entry')); return pick(opts,'pass');
      case 3: return pick(opts,'activate');
      case 4: assert.equal(rules.getState().turn,2); return pick(opts,'entry');
      default: throw stop;
    }
  }}),stop);
  assert.deepEqual(b.tokens.at(-1).cells,gate().cells);
});
