import test from 'node:test';
import assert from 'node:assert/strict';
import { BasicRules } from '../dist/src/index.js';

const piece = (type, x, y, attrs) => ({
  type, instanceId: type + x + ',' + y, rot: 0, cells: [{ x, y }], attrs,
});
const gunner = attrs => piece('marine_cannon', 1, 1, attrs);
const target = () => piece('alien', 1, 3);
const has = (options, action) => options.some(o => o.action === action);

// Stop at the next choice, or at victory if the last unit was killed.
async function play(t, tokens, actions, dice, activePlayer = 1) {
  const board = {
    tokens, size: 8, segments: [], getCellType: () => 1,
    getCellsInSameSegment: () => [{x:1,y:1}, {x:2,y:1}, {x:3,y:1}, {x:4,y:1}],
  };
  const logs = [];
  const rules = new BasicRules(board, undefined, undefined,
    { activePlayer, commandPoints: 0 }, m => logs.push(m));
  t.mock.method(Math, 'random', () => {
    assert.ok(dice.length, 'unexpected die roll');
    return (dice.shift() - 0.5) / 6;
  });
  const stop = new Error('checkpoint');
  let choices;
  const player = { choose: async options => {
    choices = options;
    if (!actions.length) throw stop;
    const action = actions.shift();
    const choice = options.find(o => o.action === action);
    assert.ok(choice, 'missing action ' + action);
    return choice;
  }};
  try {
    await rules.runGame(player, player);
  } catch (e) {
    if (e !== stop) throw e;
  }
  assert.equal(actions.length, 0);
  assert.equal(dice.length, 0);
  return { board, choices, logs };
}

test('cannon starts with ten shots, spends ammo on a free shot and hits on sustained 4+', async t => {
  const marine = gunner();
  const other = piece('marine_cannon', 6, 6);
  const { board, logs } = await play(t, [marine, other, target()],
    ['activate', 'move', 'shoot', 'shoot'], [4,4,4, 4,1,1]);
  assert.equal(marine.attrs.cannonAmmo, 8);
  assert.equal(other.attrs.cannonAmmo, 10);
  assert.ok(board.tokens.includes(marine));
  assert.ok(!board.tokens.some(u => u.type === 'alien'));
  assert.match(logs.join(' '), /fires cannon.*0 AP, 3 AP remaining.*Shot misses.*1 AP, 2 AP remaining.*needs 4\+/);
});

test('reload spends 4 AP even on a partially full cannon and preserves token attributes', async t => {
  const marine = gunner({ cannonAmmo: 2, tag: 1 });
  const { choices } = await play(t, [marine, target()], ['activate','reload'], []);
  assert.deepEqual(marine.attrs, { cannonAmmo: 10, cannonReloaded: true, tag: 1 });
  assert.equal(choices[0].apRemaining, 0);
});

test('a previously reloaded empty cannon cannot shoot, overwatch or reload with 4 AP', async t => {
  const marine = gunner({ cannonAmmo: 0, cannonReloaded: true });
  const { choices } = await play(t, [marine, target()], ['activate'], []);
  for (const action of ['shoot','overwatch','reload']) assert.ok(!has(choices, action));
});

test('last shot disables fire and overwatch, reload needs all four AP', async t => {
  const marine = gunner({ cannonAmmo: 1 });
  const { choices } = await play(t, [marine, target()], ['activate','shoot'], [3,1,1]);
  assert.equal(marine.attrs.cannonAmmo, 0);
  assert.equal(choices[0].apRemaining, 3);
  for (const action of ['shoot','overwatch','reload']) assert.ok(!has(choices, action));
});

test('post-reload triples resolve the hit then only blast marines and aliens on the gunner’s section', async t => {
  const marine = gunner({ cannonAmmo: 10, cannonReloaded: true });
  const survivor = piece('marine', 2, 1);
  const victim = piece('alien', 3, 1);
  const blip = piece('blip_2', 4, 1);
  const outside = piece('marine', 0, 1);
  survivor.rot = 180;
  outside.rot = 180;
  const { board } = await play(t, [marine, target(), survivor, victim, blip, outside],
    ['activate','shoot'], [5,5,5, 3,4]);
  assert.deepEqual(board.tokens, [survivor, blip, outside]);
});

test('overwatch spends the last round without a bolter jam and drops overwatch', async t => {
  const marine = gunner({ cannonAmmo: 1 });
  const { board } = await play(t, [marine, piece('overwatch',1,1), target()],
    ['activate','turnLeft'], [2,2,2], 2);
  assert.equal(marine.attrs.cannonAmmo, 0);
  assert.deepEqual(board.tokens.map(u => u.type), ['marine_cannon','alien']);
});

test('overwatch triple miss explodes and kills another watcher before it fires', async t => {
  const marine = gunner({ cannonReloaded: true });
  const watcher = piece('marine_cannon', 2, 1);
  const { board } = await play(t, [marine, piece('overwatch',1,1), watcher,
    piece('overwatch',2,1), piece('deactivated',2,1), target()],
    ['activate','turnLeft'], [1,1,1, 4], 2);
  assert.equal(watcher.attrs.cannonAmmo, 10);
  assert.deepEqual(board.tokens.map(u => u.type), ['alien']);
});

test('a second watcher still spends ammo after the first kills the target', async t => {
  const first = gunner();
  const second = piece('marine_cannon', 2, 1);
  const { board } = await play(t, [first, piece('overwatch',1,1), second,
    piece('overwatch',2,1), target()], ['activate','turnLeft'], [5,2,1, 3,2,1], 2);
  assert.equal(first.attrs.cannonAmmo, 9);
  assert.equal(second.attrs.cannonAmmo, 9);
  assert.ok(!board.tokens.some(u => u.type === 'alien'));
});

test('overwatch uses sustained fire and never jams a cannon on doubles', async t => {
  const marine = gunner({ cannonReloaded: true });
  const { board } = await play(t, [marine, piece('overwatch',1,1), target()],
    ['activate','turnLeft','turnRight'], [4,4,2, 4,3,1], 2);
  assert.equal(marine.attrs.cannonAmmo, 8);
  assert.deepEqual(board.tokens.map(u => u.type), ['marine_cannon','overwatch']);
});
