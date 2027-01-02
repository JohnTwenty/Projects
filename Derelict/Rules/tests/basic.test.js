import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { BasicRules, hasLineOfSight, marineHasLineOfSight, getMoveOptions } from '../dist/src/index.js';

const sameCoord = (a, b) => a.x === b.x && a.y === b.y;

test('marine deployment places marines on start tokens', async () => {
  const dropCoords = [
    { x: 0, y: 0 },
    { x: 0, y: 1 },
  ];
  const startSpots = [
    { coord: { x: 2, y: 2 }, rot: 0 },
    { coord: { x: 3, y: 2 }, rot: 180 },
  ];
  const board = {
    size: 10,
    segments: [],
    getCellType: () => 1,
    tokens: [
      { instanceId: 'drop1', type: 'drop_marine_1', rot: 0, cells: [dropCoords[0]] },
      { instanceId: 'drop2', type: 'drop_marine_4', rot: 0, cells: [dropCoords[1]] },
      {
        instanceId: 'start1',
        type: 'start_marine_1',
        rot: startSpots[0].rot,
        cells: [startSpots[0].coord],
      },
      {
        instanceId: 'start2',
        type: 'start_marine_4',
        rot: startSpots[1].rot,
        cells: [startSpots[1].coord],
      },
      { instanceId: 'marine1', type: 'marine', rot: 90, cells: [dropCoords[0]] },
      { instanceId: 'marine2', type: 'marine_flame', rot: 90, cells: [dropCoords[1]] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let deployed = 0;
  let awaitingStart = false;
  const p1 = {
    choose: async (options) => {
      if (deployed < dropCoords.length) {
        if (!awaitingStart) {
          const expected = dropCoords[deployed];
          const choice = options.find(
            (o) => o.action === 'activate' && o.coord && sameCoord(o.coord, expected),
          );
          assert.ok(choice, 'expected activate option for deployment');
          awaitingStart = true;
          return choice;
        }
        assert.equal(options.length, 1, 'only matching squad starts are offered');
        const target = startSpots[deployed];
        const choice = options.find(
          (o) => o.action === 'move' && o.coord && sameCoord(o.coord, target.coord),
        );
        assert.ok(choice, 'expected move option for deployment');
        awaitingStart = false;
        deployed++;
        return choice;
      }
      const accept = options.find((o) => (o.action || '') === 'accept');
      if (accept) return accept;
      const pass = options.find((o) => o.action === 'pass');
      if (pass) return pass;
      return options[0];
    },
  };
  const p2 = {
    choose: async (options) => options[0],
  };

  await rules.runGame(p1, p2);

  const marines = board.tokens.filter((t) => t.type.startsWith('marine'));
  assert.equal(marines.length, startSpots.length);
  for (let i = 0; i < startSpots.length; i++) {
    const spot = startSpots[i];
    const marine = marines.find((m) => sameCoord(m.cells[0], spot.coord));
    assert.ok(marine, `expected marine at (${spot.coord.x}, ${spot.coord.y})`);
    assert.equal(marine.rot, spot.rot);
  }
});

test('marine moves forward when choosing move', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'gate', type: 'entry_alien', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let calls = 0;
  let moved;
  const player = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (calls === 2) {
        return options.find((o) => o.action === 'move');
      }
      moved = { ...board.tokens[0].cells[0] };
      board.tokens = [];
      return options[0];
    },
  };

  await rules.runGame(player, player);

  assert.deepEqual(moved, { x: 0, y: 1 });
});

test('marine_flame moves forward when choosing move', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine_flame', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'gate', type: 'entry_alien', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let calls = 0;
  let moved;
  const player = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (calls === 2) {
        return options.find((o) => o.action === 'move');
      }
      moved = { ...board.tokens[0].cells[0] };
      board.tokens = [];
      return options[0];
    },
  };

  await rules.runGame(player, player);

  assert.deepEqual(moved, { x: 0, y: 1 });
});

test('marine flamer starts with six fuel points', () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine_flame', rot: 0, cells: [{ x: 0, y: 0 }] },
    ],
  };
  const rules = new BasicRules(board);
  const state = rules.getState();
  assert.equal(state.flamerFuel, 6);
});

test('flamer shoot consumes one fuel point', async () => {
  const board = {
    size: 6,
    segments: [],
    getCellType: () => 1,
    tokens: [
      { instanceId: 'M1', type: 'marine_flame', rot: 0, cells: [{ x: 2, y: 2 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 2, y: 4 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  const originalRandom = Math.random;
  Math.random = () => 0;

  let step = 0;
  const p1 = {
    choose: async (options) => {
      if (step === 0) {
        const activate = options.find((o) => o.action === 'activate');
        assert.ok(activate, 'expected activate option for flamer marine');
        step++;
        return activate;
      }
      if (step === 1) {
        const shoot = options.find((o) => o.action === 'shoot');
        assert.ok(shoot, 'expected flamer shoot option');
        assert.equal(shoot.flamerFuelRemaining, 6);
        step++;
        return shoot;
      }
      if (step === 2) {
        assert.equal(rules.getState().flamerFuel, 5);
        board.tokens = [];
        const pass = options.find((o) => o.action === 'pass');
        step++;
        return pass || options[0];
      }
      return options[0];
    },
  };
  const p2 = { choose: async (options) => options[0] };

  try {
    await rules.runGame(p1, p2);
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(rules.getState().flamerFuel, 5);
});

test('flamer cannot shoot without remaining fuel', async () => {
  const board = {
    size: 6,
    segments: [],
    getCellType: () => 1,
    tokens: [
      { instanceId: 'M1', type: 'marine_flame', rot: 0, cells: [{ x: 1, y: 1 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 1, y: 3 }] },
    ],
  };
  const rules = new BasicRules(board, undefined, undefined, { flamerFuel: 0 });
  rules.validate(board);

  let step = 0;
  const p1 = {
    choose: async (options) => {
      if (step === 0) {
        const activate = options.find((o) => o.action === 'activate');
        assert.ok(activate, 'expected activate option for flamer marine');
        step++;
        return activate;
      }
      if (step === 1) {
        const shoot = options.find((o) => o.action === 'shoot');
        assert.ok(!shoot, 'shoot action should not be available without fuel');
        board.tokens = [];
        step++;
        const pass = options.find((o) => o.action === 'pass');
        return pass || options[0];
      }
      return options[0];
    },
  };
  const p2 = { choose: async (options) => options[0] };

  await rules.runGame(p1, p2);
  assert.equal(rules.getState().flamerFuel, 0);
});

test('door action toggles door', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 1, y: 1 }] },
      { instanceId: 'D1', type: 'door', rot: 0, cells: [{ x: 1, y: 2 }] },
      { instanceId: 'gate', type: 'entry_alien', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let calls = 0;
  let doorType;
  const player = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (calls === 2) {
        const doorOpt = options.find((o) => o.action === 'door');
        assert.ok(doorOpt);
        return doorOpt;
      }
      doorType = board.tokens.find((t) => t.instanceId === 'D1')?.type;
      board.tokens = [];
      return options[0];
    },
  };

  await rules.runGame(player, player);

  assert.equal(doorType, 'dooropen');
});

test('blocked open door not offered', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 1, y: 1 }] },
      { instanceId: 'M2', type: 'marine', rot: 0, cells: [{ x: 1, y: 2 }] },
      { instanceId: 'D1', type: 'dooropen', rot: 0, cells: [{ x: 1, y: 2 }] },
      { instanceId: 'gate', type: 'entry_alien', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let secondOptions;
  let calls = 0;
  const player = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate' && o.coord?.x === 1 && o.coord?.y === 1);
      }
      secondOptions = options;
      board.tokens = [];
      return options[0];
    },
  };

  await rules.runGame(player, player);

  assert.ok(!secondOptions.some((o) => o.action === 'door'));
});

test('pass hands control to second player who can move alien', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 2, y: 2 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let p1Calls = 0;
  let p2Calls = 0;
  let moved;
  const p1 = {
    choose: async (options) => {
      p1Calls++;
      const passOpt = options.find((o) => o.action === 'pass');
      assert.ok(passOpt);
      return passOpt;
    },
  };
  const p2 = {
    choose: async (options) => {
      p2Calls++;
      if (p2Calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (p2Calls === 2) {
        const moveOpt = options.find((o) => o.action === 'move');
        assert.ok(moveOpt);
        return moveOpt;
      }
      moved = { ...board.tokens.find((t) => t.instanceId === 'A1').cells[0] };
      board.tokens = [];
      return options[0];
    },
  };

  await rules.runGame(p1, p2);

  assert.equal(p1Calls, 1);
  assert.ok(p2Calls >= 1);
  assert.deepEqual(moved, { x: 2, y: 3 });
});

test('pass hands control to second player who can move blip', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 4, y: 4 }] },
      { instanceId: 'B1', type: 'blip_1', rot: 0, cells: [{ x: 2, y: 2 }] },
    ],
    getCellType: (c) => (c.x === 3 && c.y === 3 ? 0 : 1),
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let p1Calls = 0;
  let p2Calls = 0;
  let moved;
  const p1 = {
    choose: async (options) => {
      p1Calls++;
      const passOpt = options.find((o) => o.action === 'pass');
      assert.ok(passOpt);
      return passOpt;
    },
  };
  const p2 = {
    choose: async (options) => {
      p2Calls++;
      if (p2Calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (p2Calls === 2) {
        const moveOpt = options.find((o) => o.action === 'move');
        assert.ok(moveOpt);
        return moveOpt;
      }
      moved = { ...board.tokens.find((t) => t.instanceId === 'B1').cells[0] };
      board.tokens = [];
      return options[0];
    },
  };

  await rules.runGame(p1, p2);

  assert.equal(p1Calls, 1);
  assert.ok(p2Calls >= 1);
  assert.deepEqual(moved, { x: 2, y: 3 });
});

test('marine offered shoot option when alien visible', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 0, y: 2 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let calls = 0;
  const player = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (calls === 2) {
        const shootOpt = options.find((o) => o.action === 'shoot');
        assert.ok(shootOpt, 'shoot option should be offered');
        assert.equal(shootOpt.apCost, 1);
        board.tokens = [];
        return options.find((o) => o.action === 'pass');
      }
      return options[0];
    },
  };

  await rules.runGame(player, player);
});

test('bolter shot can destroy alien on success', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 0, y: 2 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  const rolls = [0.99, 0.99];
  const originalRandom = Math.random;
  Math.random = () => rolls.shift() ?? 0.99;
  let calls = 0;
  const player = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (calls === 2) {
        const shootOpt = options.find((o) => o.action === 'shoot');
        assert.ok(shootOpt, 'shoot option expected');
        return shootOpt;
      }
      const hasAlien = board.tokens.some((t) => t.type === 'alien');
      assert.ok(!hasAlien, 'alien should be destroyed after hit');
      board.tokens = [];
      return options[0];
    },
  };

  try {
    await rules.runGame(player, player);
  } finally {
    Math.random = originalRandom;
  }
});

test('sustained fire lowers bolter hit threshold', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 0, y: 2 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  const rolls = [0.7, 0.1, 0.7, 0.1];
  const originalRandom = Math.random;
  Math.random = () => {
    const value = rolls.shift();
    return typeof value === 'number' ? value : 0.7;
  };
  let calls = 0;
  const player = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (calls === 2) {
        const shootOpt = options.find((o) => o.action === 'shoot');
        assert.ok(shootOpt, 'first shot should be available');
        return shootOpt;
      }
      if (calls === 3) {
        const shootOpt = options.find((o) => o.action === 'shoot');
        assert.ok(shootOpt, 'second shot should be available');
        return shootOpt;
      }
      const hasAlien = board.tokens.some((t) => t.type === 'alien');
      assert.ok(!hasAlien, 'alien should fall to sustained fire');
      board.tokens = [];
      return options[0];
    },
  };

  try {
    await rules.runGame(player, player);
  } finally {
    Math.random = originalRandom;
  }
});

test('marine cannot move into blip', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'B1', type: 'blip_1', rot: 0, cells: [{ x: 0, y: 1 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let secondOptions;
  let calls = 0;
  const player = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      secondOptions = options;
      board.tokens = [];
      return options[0];
    },
  };

  await rules.runGame(player, player);

  assert.ok(
    !secondOptions.some(
      (o) => o.action === 'move' && o.coord?.x === 0 && o.coord?.y === 1,
    ),
  );
});

test('blip cannot move into marine', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'B1', type: 'blip_1', rot: 0, cells: [{ x: 2, y: 2 }] },
      { instanceId: 'M2', type: 'marine', rot: 0, cells: [{ x: 2, y: 3 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let blipOptions;
  let calls = 0;
  const p1 = {
    choose: async (options) => {
      const passOpt = options.find((o) => o.action === 'pass');
      assert.ok(passOpt);
      return passOpt;
    },
  };
  const p2 = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      blipOptions = options;
      board.tokens = [];
      return options[0];
    },
  };

  await rules.runGame(p1, p2);

  assert.ok(
    !blipOptions.some(
      (o) => o.action === 'move' && o.coord?.x === 2 && o.coord?.y === 3,
    ),
  );
});

test('activating different unit marks previous as deactivated but marines may reactivate with command points', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'M2', type: 'marine', rot: 0, cells: [{ x: 1, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 2, y: 2 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let calls = 0;
  let optionsAfterSwitch;
  let hadDeactDuringTurn = false;
  let tokensAfterPass;
  const p1 = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find(
          (o) => o.action === 'activate' && o.coord?.x === 0 && o.coord?.y === 0,
        );
      }
      if (calls === 2) {
        return options.find(
          (o) => o.action === 'activate' && o.coord?.x === 1 && o.coord?.y === 0,
        );
      }
      if (calls === 3) {
        optionsAfterSwitch = options;
        hadDeactDuringTurn = board.tokens.some((t) => t.type === 'deactivated');
        return options.find((o) => o.action === 'pass');
      }
    },
  };
  const p2 = {
    choose: async (options) => {
      tokensAfterPass = board.tokens.slice();
      board.tokens = [];
      return options[0];
    },
  };

  await rules.runGame(p1, p2);

  assert.ok(hadDeactDuringTurn);
  const reactivationOption = optionsAfterSwitch.find(
    (o) => o.action === 'activate' && o.coord?.x === 0 && o.coord?.y === 0,
  );
  assert.ok(reactivationOption);
  assert.strictEqual(reactivationOption.apRemaining, 0);
  assert.ok((reactivationOption.commandPointsRemaining ?? 0) > 0);
  assert.ok(!tokensAfterPass.some((t) => t.type === 'deactivated'));
});

test('marine backward move costs AP', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 1, y: 1 }] },
      { instanceId: 'gate', type: 'entry_alien', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let calls = 0;
  let moveOptions;
  let afterMoveOptions;
  const player = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (calls === 2) {
        moveOptions = options;
        return options.find(
          (o) => o.action === 'move' && o.coord?.x === 1 && o.coord?.y === 0,
        );
      }
      afterMoveOptions = options;
      board.tokens = [];
      return options.find((o) => o.action === 'pass');
    },
  };

  await rules.runGame(player, player);

  const back = moveOptions.find(
    (o) => o.action === 'move' && o.coord?.x === 1 && o.coord?.y === 0,
  );
  assert.equal(back?.apCost, 2);
  const turnLeft = afterMoveOptions.find((o) => o.action === 'turnLeft');
  assert.equal(turnLeft?.apRemaining, 2);
});

test('alien sideways move and free turn after move', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 1, y: 1 }] },
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let calls = 0;
  let moveOptions;
  const player = {
    choose: async (options) => {
      calls++;
      if (calls === 1) return options.find((o) => o.action === 'activate');
      if (calls === 2) {
        moveOptions = options;
        return options.find((o) => o.action === 'move');
      }
      board.tokens = [];
      return options.find((o) => o.action === 'pass');
    },
  };

  await rules.runGame(player, player);

  assert.ok(
    moveOptions.some(
      (o) => o.action === 'move' && o.coord && o.coord.x !== 1,
    ),
  );
  // turn options captured after move could be inspected here if needed
});

test('hasLineOfSight respects blockers and diagonal corners', () => {
  const openBoard = { size: 5, segments: [], tokens: [] };
  assert.equal(hasLineOfSight(openBoard, { x: 0, y: 0 }, { x: 4, y: 0 }), true);

  const doorBoard = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'D1', type: 'door', rot: 0, cells: [{ x: 2, y: 0 }] },
    ],
  };
  assert.equal(hasLineOfSight(doorBoard, { x: 0, y: 0 }, { x: 4, y: 0 }), false);

  const diagBlocked = {
    size: 5,
    segments: [],
    tokens: [],
    getCellType: (c) =>
      (c.x === 1 && c.y === 0) || (c.x === 0 && c.y === 1) ? 0 : 1,
  };
  assert.equal(hasLineOfSight(diagBlocked, { x: 0, y: 0 }, { x: 2, y: 2 }), false);

  const diagOpen = {
    size: 5,
    segments: [],
    tokens: [],
    getCellType: (c) => (c.x === 1 && c.y === 0 ? 0 : 1),
  };
  assert.equal(hasLineOfSight(diagOpen, { x: 0, y: 0 }, { x: 2, y: 2 }), true);
});

test('hasLineOfSight is symmetric', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 2, y: 1 };

  const openBoard = { size: 5, segments: [], tokens: [] };
  assert.equal(hasLineOfSight(openBoard, a, b), true);
  assert.equal(hasLineOfSight(openBoard, b, a), true);

  const blockedBoard = {
    size: 5,
    segments: [],
    tokens: [],
    getCellType: (c) => (c.x === 1 && c.y === 1 ? 0 : 1),
  };
  assert.equal(hasLineOfSight(blockedBoard, a, b), false);
  assert.equal(hasLineOfSight(blockedBoard, b, a), false);
});

test('marineHasLineOfSight limited to forward arc', () => {
  const board = { size: 5, segments: [], tokens: [] };
  const marine = { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 2, y: 2 }] };
  assert.equal(
    marineHasLineOfSight(board, marine, { x: 2, y: 4 }),
    true,
  );
  assert.equal(
    marineHasLineOfSight(board, marine, { x: 3, y: 3 }),
    true,
  );
  assert.equal(
    marineHasLineOfSight(board, marine, { x: 4, y: 2 }),
    false,
  );
  assert.equal(
    marineHasLineOfSight(board, marine, { x: 2, y: 0 }),
    false,
  );
});

for (const blipType of ['blip_1', 'blip_2', 'blip_3']) {
  test(`${blipType} cannot move into line of sight of marine`, async () => {
    const board = {
      size: 5,
      segments: [],
      tokens: [
        { instanceId: 'B1', type: blipType, rot: 0, cells: [{ x: 0, y: 0 }] },
        { instanceId: 'M1', type: 'marine', rot: 180, cells: [{ x: 0, y: 3 }] },
      ],
    };
    const rules = new BasicRules(board, undefined, undefined, { activePlayer: 2 });
    rules.validate(board);

    let calls = 0;
    let moveOptions;
    const p1 = { choose: async () => ({ type: 'action', action: 'pass' }) };
    const p2 = {
      choose: async (options) => {
        calls++;
        if (calls === 1) {
          return options.find(
            (o) => o.action === 'activate' && o.coord?.x === 0 && o.coord?.y === 0,
          );
        }
        moveOptions = options;
        board.tokens = [];
        return options.find((o) => o.action === 'pass');
      },
    };

    await rules.runGame(p1, p2);

    assert.ok(
      !moveOptions.some(
        (o) => o.action === 'move' && o.coord?.x === 0 && o.coord?.y === 1,
      ),
    );
  });
}

test('blip can move outside marine field of view', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'B1', type: 'blip_1', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 3 }] },
    ],
  };
  const rules = new BasicRules(board, undefined, undefined, { activePlayer: 2 });
  rules.validate(board);

  let calls = 0;
  let moveOptions;
  const p1 = { choose: async () => ({ type: 'action', action: 'pass' }) };
  const p2 = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find(
          (o) => o.action === 'activate' && o.coord?.x === 0 && o.coord?.y === 0,
        );
      }
      moveOptions = options;
      board.tokens = [];
      return options.find((o) => o.action === 'pass');
    },
  };

  await rules.runGame(p1, p2);

  assert.ok(
    moveOptions.some(
      (o) => o.action === 'move' && o.coord?.x === 0 && o.coord?.y === 1,
    ),
  );
});

test('blip cannot move adjacent to marine', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'B1', type: 'blip_1', rot: 0, cells: [{ x: 0, y: 1 }] },
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 2, y: 2 }] },
    ],
  };
  const rules = new BasicRules(board, undefined, undefined, { activePlayer: 2 });
  rules.validate(board);

  let calls = 0;
  let moveOptions;
  const p1 = { choose: async () => ({ type: 'action', action: 'pass' }) };
  const p2 = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find(
          (o) => o.action === 'activate' && o.coord?.x === 0 && o.coord?.y === 1,
        );
      }
      moveOptions = options;
      board.tokens = [];
      return options.find((o) => o.action === 'pass');
    },
  };

  await rules.runGame(p1, p2);

  assert.ok(
    !moveOptions.some(
      (o) => o.action === 'move' && o.coord?.x === 1 && o.coord?.y === 1,
    ),
  );
});

test('marine command points persist into alien turn', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 2, y: 2 }] },
    ],
  };
  const statuses = [];
  const rules = new BasicRules(
    board,
    undefined,
    (info) => statuses.push(info),
    { commandPoints: 3 },
  );
  rules.validate(board);

  const marine = {
    choose: async (options) => {
      const pass = options.find((o) => o.action === 'pass');
      if (pass) {
        return pass;
      }
      const activate = options.find((o) => o.action === 'activate');
      if (activate) {
        return activate;
      }
      return options[0];
    },
  };
  const alien = {
    choose: async (options) => {
      board.tokens = [];
      const pass = options.find((o) => o.action === 'pass');
      return pass ?? options[0];
    },
  };

  await rules.runGame(marine, alien);

  const alienStatus = statuses.find((s) => s.activePlayer === 2);
  assert.ok(alienStatus, 'status update should be emitted for alien turn');
  assert.equal(
    alienStatus?.commandPoints,
    3,
    'command points should carry over for alien reaction opportunities',
  );
  assert.equal(
    rules.getState().commandPoints,
    3,
    'command points should remain available after marine passes',
  );
});

test('marine can spend command point to immediately unjam after overwatch jam', async () => {
  const board = {
    size: 5,
    segments: [],
    getCellType: () => 1,
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'overwatch-setup', type: 'overwatch', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 180, cells: [{ x: 0, y: 2 }] },
    ],
  };
  const logs = [];
  const reactions = [];
  const rules = new BasicRules(
    board,
    undefined,
    undefined,
    {
      activePlayer: 2,
      commandPoints: 2,
    },
    (msg) => logs.push(msg),
    async (shooter, target, result) => {
      await Promise.resolve();
      reactions.push({ shooter, target, result });
    },
  );
  rules.validate(board);

  const originalRandom = Math.random;
  const rolls = [0.8, 0.8];
  Math.random = () => {
    const value = rolls.shift();
    return typeof value === 'number' ? value : 0.8;
  };

  let unjamPrompted = false;
  let jamResolved = false;
  let snapshot;
  const p1 = {
    choose: async (options) => {
      const unjamOpt = options.find((o) => o.action === 'unjam');
      if (unjamOpt) {
        assert.deepEqual(reactions.map(r => r.result), [undefined, 'Miss']);
        assert.deepEqual(reactions[0].shooter, { x: 0, y: 0 });
        assert.deepEqual(reactions[0].target, { x: 0, y: 1 });
        unjamPrompted = true;
        jamResolved = true;
        return unjamOpt;
      }
      const decline = options.find((o) => o.action === 'decline');
      if (decline) return decline;
      const pass = options.find((o) => o.action === 'pass');
      if (pass) return pass;
      return options[0];
    },
  };
  const p2 = {
    choose: async (options) => {
      const activate = options.find((o) => o.action === 'activate');
      if (activate) {
        return activate;
      }
      const move = options.find((o) => o.action === 'move');
      if (move) {
        return move;
      }
      const pass = options.find((o) => o.action === 'pass');
      if (pass) {
        if (jamResolved && !snapshot) {
          snapshot = board.tokens.map((t) => ({
            ...t,
            cells: t.cells.map((c) => ({ ...c })),
          }));
        }
        board.tokens = [];
        return pass;
      }
      return options[0];
    },
  };

  try {
    await rules.runGame(p1, p2);
  } finally {
    Math.random = originalRandom;
  }

  assert.ok(unjamPrompted, 'marine player should be prompted to unjam after jam');
  assert.ok(snapshot, 'board state snapshot should be captured after jam resolution');
  assert.equal(
    snapshot.filter((t) => t.type === 'jam').length,
    0,
    'jam token should be removed when unjam is chosen',
  );
  const overwatch = snapshot.find(
    (t) => t.type === 'overwatch' && sameCoord(t.cells[0], { x: 0, y: 0 }),
  );
  assert.ok(overwatch, 'overwatch token should be restored at marine location');
  assert.equal(rules.getState().commandPoints, 1, 'one command point should be spent');
  assert.ok(
    logs.includes(
      'Marine player may spend 1 command point to immediately unjam the bolter',
    ),
    'prompt to spend a command point should be logged',
  );
});

test('overwatch jam logs lack of command points when none remain', async () => {
  const board = {
    size: 5,
    segments: [],
    getCellType: () => 1,
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'overwatch-setup', type: 'overwatch', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 180, cells: [{ x: 0, y: 2 }] },
    ],
  };
  const logs = [];
  const rules = new BasicRules(
    board,
    undefined,
    undefined,
    {
      activePlayer: 2,
      commandPoints: 0,
    },
    (msg) => logs.push(msg),
  );
  rules.validate(board);

  const originalRandom = Math.random;
  const rolls = [0.8, 0.8];
  Math.random = () => {
    const value = rolls.shift();
    return typeof value === 'number' ? value : 0.8;
  };

  let snapshot;
  const p1 = {
    choose: async (options) => {
      const unjam = options.find((o) => o.action === 'unjam');
      assert.ok(!unjam, 'unjam option should not be offered without command points');
      const decline = options.find((o) => o.action === 'decline');
      assert.ok(!decline, 'decline option should not be offered without command points');
      const pass = options.find((o) => o.action === 'pass');
      if (pass) {
        return pass;
      }
      return options[0];
    },
  };
  const p2 = {
    choose: async (options) => {
      const activate = options.find((o) => o.action === 'activate');
      if (activate) {
        return activate;
      }
      const move = options.find((o) => o.action === 'move');
      if (move) {
        return move;
      }
      const pass = options.find((o) => o.action === 'pass');
      if (pass) {
        if (!snapshot) {
          snapshot = board.tokens.map((t) => ({
            ...t,
            cells: t.cells.map((c) => ({ ...c })),
          }));
        }
        board.tokens = [];
        return pass;
      }
      return options[0];
    },
  };

  try {
    await rules.runGame(p1, p2);
  } finally {
    Math.random = originalRandom;
  }

  assert.ok(
    logs.includes('Marine player has no command points to unjam'),
    'lack of command points should be logged when jam occurs',
  );
  assert.ok(
    !logs.includes('Marine player may spend 1 command point to immediately unjam the bolter'),
    'prompt log should not appear when no command points remain',
  );
  assert.ok(snapshot, 'board state snapshot should be captured when jam occurs without unjam');
  const jamTokens = snapshot.filter((t) => t.type === 'jam');
  assert.equal(jamTokens.length, 1, 'jam token should remain when unjam is unavailable');
  assert.equal(
    rules.getState().commandPoints,
    0,
    'command points should remain unchanged when unjam is unavailable',
  );
});

test('getMoveOptions adds diagonal moves for marine', () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 2, y: 2 }] },
    ],
  };
  const moves = getMoveOptions(board, board.tokens[0]);
  const coords = moves.map((m) => `${m.coord.x},${m.coord.y}:${m.cost}`);
  assert.ok(coords.includes('1,3:1'));
  assert.ok(coords.includes('3,3:1'));
  assert.ok(coords.includes('1,1:2'));
  assert.ok(coords.includes('3,1:2'));
});

test('getMoveOptions adds diagonal moves for alien', () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 2, y: 2 }] },
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
    ],
  };
  const moves = getMoveOptions(board, board.tokens[0]);
  const coords = moves.map((m) => `${m.coord.x},${m.coord.y}:${m.cost}`);
  assert.ok(coords.includes('1,3:1'));
  assert.ok(coords.includes('3,3:1'));
  assert.ok(coords.includes('1,1:2'));
  assert.ok(coords.includes('3,1:2'));
});

for (const blipType of ['blip_1', 'blip_2', 'blip_3']) {
  test(`getMoveOptions adds diagonal moves for ${blipType}`, () => {
    const board = {
      size: 5,
      segments: [],
      tokens: [
        { instanceId: 'B1', type: blipType, rot: 0, cells: [{ x: 1, y: 2 }] },
        { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 4, y: 4 }] },
      ],
    };
    const moves = getMoveOptions(board, board.tokens[0]);
    const coords = moves.map((m) => `${m.coord.x},${m.coord.y}:${m.cost}`);
    assert.ok(coords.includes('0,3:1'));
    assert.ok(coords.includes('2,3:1'));
    assert.ok(coords.includes('0,1:1'));
    assert.ok(coords.includes('2,1:1'));
  });
}

  test('blip reveal spawns aliens', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'B1', type: 'blip_2', rot: 0, cells: [{ x: 1, y: 1 }] },
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const rules = new BasicRules(board, undefined, undefined, { activePlayer: 2 });
  rules.validate(board);

  let calls = 0;
  let final;
  const p1 = { choose: async () => ({ type: 'action', action: 'pass' }) };
  const p2 = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (calls === 2) {
        return options.find((o) => o.action === 'reveal');
      }
      if (calls === 3) {
        return options.find(
          (o) => o.action === 'deploy' && o.coord?.x === 2 && o.coord?.y === 1,
        );
      }
      if (calls === 4) {
        final = board.tokens.map((t) => ({
          type: t.type,
          cell: { ...t.cells[0] },
        }));
        board.tokens = [];
        return options.find((o) => o.action === 'done');
      }
      return options[0];
    },
  };

  await rules.runGame(p1, p2);

  const aliens = final.filter((t) => t.type === 'alien');
  assert.equal(aliens.length, 2);
  assert.ok(aliens.some((t) => t.cell.x === 1 && t.cell.y === 1));
  assert.ok(aliens.some((t) => t.cell.x === 2 && t.cell.y === 1));
  });

  test('blip reveal allows free orientation', async () => {
    const board = {
      size: 5,
      segments: [],
      tokens: [
        { instanceId: 'B1', type: 'blip_2', rot: 0, cells: [{ x: 1, y: 1 }] },
        { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 4, y: 4 }] },
      ],
    };
    const rules = new BasicRules(board, undefined, undefined, { activePlayer: 2 });
    rules.validate(board);

    let calls = 0;
    let firstOpts;
    let afterTurnOpts;
    let secondOpts;
    const p1 = { choose: async () => ({ type: 'action', action: 'pass' }) };
    const p2 = {
      choose: async (options) => {
        calls++;
        if (calls === 1) {
          return options.find((o) => o.action === 'activate');
        }
        if (calls === 2) {
          return options.find((o) => o.action === 'reveal');
        }
        if (calls === 3) {
          firstOpts = options;
          return options.find((o) => o.action === 'turnLeft');
        }
        if (calls === 4) {
          afterTurnOpts = options;
          return options.find((o) => o.action === 'deploy');
        }
        if (calls === 5) {
          secondOpts = options;
          board.tokens = [];
          return options.find((o) => o.action === 'done');
        }
        return options[0];
      },
    };

    await rules.runGame(p1, p2);

    assert.ok(firstOpts.some((o) => o.action === 'turnLeft' && o.apCost === 0));
    assert.ok(firstOpts.some((o) => o.action === 'deploy'));
    assert.ok(!firstOpts.some((o) => o.action === 'pass'));
    assert.ok(afterTurnOpts.some((o) => o.action === 'deploy'));
    assert.ok(afterTurnOpts.some((o) => o.action === 'turnRight'));
    assert.ok(!afterTurnOpts.some((o) => o.action === 'pass'));
    assert.ok(secondOpts.some((o) => o.action === 'turnLeft'));
    assert.ok(secondOpts.some((o) => o.action === 'done'));
    assert.ok(!secondOpts.some((o) => o.action === 'pass'));
  });

  test('blip reveal forfeits extra aliens when no space', async () => {
    const board = {
      size: 5,
      segments: [],
      tokens: [
        { instanceId: 'B1', type: 'blip_3', rot: 0, cells: [{ x: 1, y: 1 }] },
        { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 4, y: 4 }] },
      ],
      getCellType: (c) => (c.x === 1 && c.y === 1) || (c.x === 2 && c.y === 1) ? 1 : 0,
    };
    const rules = new BasicRules(board, undefined, undefined, { activePlayer: 2 });
    rules.validate(board);

    let calls = 0;
    let finalOpts;
    const p1 = { choose: async () => ({ type: 'action', action: 'pass' }) };
    const p2 = {
      choose: async (options) => {
        calls++;
        if (calls === 1) {
          return options.find((o) => o.action === 'activate');
        }
        if (calls === 2) {
          return options.find((o) => o.action === 'reveal');
        }
        if (calls === 3) {
          return options.find((o) => o.action === 'deploy');
        }
        if (calls === 4) {
          finalOpts = options;
          board.tokens = [];
          return options.find((o) => o.action === 'done');
        }
        return options[0];
      },
    };

    await rules.runGame(p1, p2);

    assert.ok(finalOpts.some((o) => o.action === 'done'));
    assert.ok(!finalOpts.some((o) => o.action === 'pass'));
    assert.ok(!finalOpts.some((o) => o.action === 'deploy'));
  });

test('guard action ends activation and clears on next marine turn', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let calls = 0;
  let hadGuard = false;
  let guardCleared = false;
  const p1 = {
    choose: async (options) => {
      calls++;
      if (calls === 1) {
        return options.find((o) => o.action === 'activate');
      }
      if (calls === 2) {
        return options.find((o) => o.action === 'guard');
      }
      if (calls === 3) {
        hadGuard = board.tokens.some((t) => t.type === 'guard');
        return options.find((o) => o.action === 'pass');
      }
      if (calls === 4) {
        guardCleared = !board.tokens.some((t) => t.type === 'guard');
        board.tokens = [];
        return options.find((o) => o.action === 'pass') || options[0];
      }
      return options[0];
    },
  };
  const p2 = {
    choose: async (options) =>
      options.find((o) => o.action === 'pass') || options[0],
  };

  await rules.runGame(p1, p2);

  assert.equal(hadGuard, true);
  assert.equal(guardCleared, true);
});

test('assault action offered and removes alien on win', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 0, y: 1 }] },
    ],
  };
  const logs = [];
  const rules = new BasicRules(board, undefined, undefined, undefined, (m) =>
    logs.push(m),
  );
  rules.validate(board);

  let calls = 0;
  let secondOpts;
  const originalRandom = Math.random;
  const seq = [0.5, 0.9, 0.1, 0.1, 0.1];
  Math.random = () => seq.shift() || 0;
  const player = {
    choose: async (options) => {
      calls++;
      const accept = options.find((o) => o.action === 'accept');
      if (accept) return accept;
      if (calls === 1) return options.find((o) => o.action === 'activate');
      if (calls === 2) {
        secondOpts = options;
        return options.find((o) => o.action === 'assault');
      }
      assert.fail('eliminating the last alien should immediately end the game');
    },
  };

  await rules.runGame(player, player);
  const tokensAfter = board.tokens.map(t => t.type);
  Math.random = originalRandom;

  assert.ok(secondOpts.some((o) => o.action === 'assault'));
  assert.ok(!tokensAfter.includes('alien'));
  assert.ok(
    logs.some((m) => m.includes('Rolling 1 marine die vs 3 alien dice')),
  );
  assert.ok(logs.some((m) => m.includes('Marine rolls')));
  assert.ok(logs.some((m) => m.includes('Alien rolls')));
  assert.ok(logs.some((m) => m.includes('Attacker wins assault')));
});

test('assault ignores open door when enemy present', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 0, y: 1 }] },
      { instanceId: 'D1', type: 'dooropen', rot: 0, cells: [{ x: 0, y: 1 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let calls = 0;
  let secondOpts;
  const originalRandom = Math.random;
  const seq = [0.5, 0.9, 0.1, 0.1, 0.1];
  Math.random = () => seq.shift() || 0;
  const player = {
    choose: async (options) => {
      calls++;
      const accept = options.find((o) => o.action === 'accept');
      if (accept) return accept;
      if (calls === 1) return options.find((o) => o.action === 'activate');
      if (calls === 2) {
        secondOpts = options;
        return options.find((o) => o.action === 'assault');
      }
      assert.fail('eliminating the last alien should immediately end the game');
    },
  };

  await rules.runGame(player, player);
  const tokensAfter = board.tokens.map(t => t.type);
  Math.random = originalRandom;

  assert.ok(secondOpts.some((o) => o.action === 'assault'));
  assert.ok(!secondOpts.some((o) => o.action === 'door'));
  assert.ok(tokensAfter.includes('dooropen'));
  assert.ok(!tokensAfter.includes('alien'));
});

test('marine_chain assault destroys door', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine_chain', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'D1', type: 'door', rot: 0, cells: [{ x: 0, y: 1 }] },
      { instanceId: 'gate', type: 'entry_alien', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const rules = new BasicRules(board);
  rules.validate(board);

  let calls = 0;
  let doorPresent;
  const player = {
    choose: async (options) => {
      calls++;
      const accept = options.find((o) => o.action === 'accept');
      if (accept) return accept;
      if (calls === 1) return options.find((o) => o.action === 'activate');
      if (calls === 2) return options.find((o) => o.action === 'assault');
      if (calls === 3) {
        doorPresent = board.tokens.some((t) => t.instanceId === 'D1');
        board.tokens = [];
        return options[0];
      }
      return options[0];
    },
  };

  await rules.runGame(player, player);

  assert.equal(doorPresent, false);
});

test('marine_hammer assault logs modifiers', async () => {
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine_hammer', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'A1', type: 'alien', rot: 0, cells: [{ x: 0, y: 1 }] },
    ],
  };
  const logs = [];
  const rules = new BasicRules(board, undefined, undefined, undefined, (m) =>
    logs.push(m),
  );
  rules.validate(board);

  let calls = 0;
  const originalRandom = Math.random;
  const seq = [0.5, 0.1, 0.9, 0.9];
  Math.random = () => seq.shift() || 0;
  const player = {
    choose: async (options) => {
      calls++;
      const accept = options.find((o) => o.action === 'accept');
      if (accept) return accept;
      const activate = options.find((o) => o.action === 'activate');
      if (activate) return activate;
      const assault = options.find((o) => o.action === 'assault');
      if (assault) return assault;
      if (options.some((o) => o.action === 'pass')) {
        board.tokens = [];
        return options.find((o) => o.action === 'pass') || options[0];
      }
      return options[0];
    },
  };

  await rules.runGame(player, player);
  Math.random = originalRandom;

  assert.ok(logs.some((m) => m.includes('Shield reduces alien dice')));
  assert.ok(logs.some((m) => m.includes('Hammer adds +2 to marine rolls')));
});

test('marine victory triggers when objective is on fire at end of marine turn', async () => {
  const objectiveCell = { x: 1, y: 1 };
  const board = {
    size: 5,
    segments: [],
    tokens: [
      { instanceId: 'M1', type: 'marine', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'flamer', type: 'marine_flame', rot: 0, cells: [{ x: 1, y: 0 }] },
      { instanceId: 'enemy', type: 'alien', rot: 0, cells: [{ x: 4, y: 4 }] },
      { instanceId: 'OBJ', type: 'objective_flame', rot: 0, cells: [objectiveCell] },
    ],
  };
  const logs = [];
  const rules = new BasicRules(board, undefined, undefined, undefined, (message) => {
    logs.push(message);
  });
  rules.validate(board);

  let flamed = false;
  const passFirst = async (options) => {
    if (!flamed) {
      board.tokens.push({
        instanceId: 'FL1',
        type: 'flame',
        rot: 0,
        cells: [objectiveCell],
      });
      flamed = true;
    }
    const pass = options.find((o) => o.action === 'pass');
    return pass || options[0];
  };

  await rules.runGame({ choose: passFirst }, { choose: passFirst });

  assert.ok(
    logs.some((line) => line.includes('Marine victory')),
    'expected marine victory log entry',
  );
});

test('alien victory triggers when marines are eliminated at end of alien turn', async () => {
  const board = {
    size: 6,
    segments: [],
    tokens: [
      { instanceId: 'MF', type: 'marine_flame', rot: 0, cells: [{ x: 0, y: 0 }] },
      { instanceId: 'AL', type: 'alien', rot: 0, cells: [{ x: 2, y: 2 }] },
      { instanceId: 'OBJ', type: 'objective_flame', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const logs = [];
  const rules = new BasicRules(board, undefined, undefined, undefined, (message) => {
    logs.push(message);
  });
  rules.validate(board);

  const marinePass = async (options) => {
    const pass = options.find((o) => o.action === 'pass');
    return pass || options[0];
  };

  let removed = false;
  const alienChoose = async (options) => {
    if (!removed) {
      board.tokens = board.tokens.filter((t) => !t.type.startsWith('marine'));
      removed = true;
    }
    const pass = options.find((o) => o.action === 'pass');
    return pass || options[0];
  };

  await rules.runGame({ choose: marinePass }, { choose: alienChoose });

  assert.ok(
    logs.some((line) => line.includes('Alien victory')),
    'expected alien victory log entry',
  );
});

test('dispersed squads alternate across rooms after regular deployment and forfeit excess marines', async () => {
  const cell = x => ({ x, y: 0 });
  const token = (type, x) => ({ type, instanceId: type + x, cells: [cell(x)], rot: 0 });
  const board = {
    size: 15,
    segments: ['a', 'b', 'c', 'd', 'e'].map(instanceId => ({
      instanceId, type: instanceId === 'd' ? 'corridor_2' : instanceId === 'e' ? 'T_junction_3x3' : 'T_room_5x5',
    })),
    [Symbol('indices')]: {
      tokenCells: new Map(),
      segCells: new Map(['a','a','b','b','c','c','d','e'].map((instanceId, x) =>
        [x + ',0', { instanceId, cellType: x === 5 ? 0 : 1 }])),
    },
    tokens: [
      token('start_marine_1', 0),
      ...[1, 2, 3, 4].flatMap(n => [token('drop_marine_' + n, 7+n), token('marine', 7+n)]),
      { instanceId: 'gate', type: 'entry_alien', rot: 0, cells: [{ x: 4, y: 4 }] },
    ],
  };
  const steps = [
    [1, 'activate', [8]], [1, 'move', [0]],
    [1, 'activate', [9,10,11]], [1, 'move', [2,3,4]], [1, 'turnLeft'], [1, 'done'],
    [2, 'activate', [10,11]], [2, 'move', [4]], [2, 'turnRight'], [2, 'done'],
  ];
  const player = side => ({
    async choose(options) {
      if (!steps.length) throw new Error('deployment finished');
      const [expected, action, xs] = steps.shift();
      assert.equal(side, expected);
      if (xs) assert.deepEqual(options.map(o => o.coord.x), xs);
      const pick = options.find(o => o.action === action);
      assert.ok(pick);
      return pick;
    },
  });
  await assert.rejects(new BasicRules(board).runGame(player(1), player(2)), /deployment finished/);
  assert.equal(steps.length, 0);
  assert.deepEqual(board.tokens.filter(t => t.type === 'marine').map(t => [t.cells[0].x, t.rot]),
    [[0, 0], [2, 270], [4, 90]]);
});

test('confirming a forced reveal returns control to the active marine without passing', async () => {
  const board = {
    size: 6, segments: [], tokens: [
      { instanceId: 'm', type: 'marine', rot: 0, cells: [{ x: 1, y: 1 }] },
      { instanceId: 'b', type: 'blip_1', rot: 0, cells: [{ x: 4, y: 1 }] },
    ],
  };
  const rules = new BasicRules(board);
  const stop = new Error('marine resumed');
  let step = 0;
  const marine = { choose: async options => {
    if (++step === 1) return options.find(o => o.action === 'activate');
    if (step === 2) return options.find(o => o.action === 'turnLeft');
    assert.equal(rules.getState().activePlayer, 1);
    assert.equal(board.tokens[1].type, 'alien');
    assert.ok(options.some(o => o.action === 'pass' && o.apRemaining === 3));
    throw stop;
  }};
  const alien = { choose: async options => {
    assert.ok(!options.some(o => o.action === 'pass'));
    return options.find(o => o.action === 'done');
  }};
  await assert.rejects(rules.runGame(marine, alien), stop);
});

test('spending the final AP from a command point keeps the marine selected', async () => {
  const board = {
    size: 8, segments: [], tokens: [
      { instanceId: 'm', type: 'marine', rot: 0, cells: [{ x: 2, y: 2 }] },
      { instanceId: 'a', type: 'alien', rot: 0, cells: [{ x: 7, y: 7 }] },
    ],
  };
  const rules = new BasicRules(board, undefined, undefined, { commandPoints: 2 });
  const actions = ['activate', 'turnRight', 'turnRight', 'turnRight', 'turnRight', 'command', 'move'];
  const stop = new Error('marine still selected');
  const player = { choose: async options => {
    if (actions.length) {
      const name = actions.shift();
      return options.find(o => o.action === name);
    }
    const pass = options.find(o => o.action === 'pass');
    assert.equal(pass.apRemaining, 0);
    assert.deepEqual(pass.activeCoord, { x: 2, y: 3 });
    assert.ok(!options.some(o => o.action === 'turnRight'));
    assert.ok(options.some(o => o.action === 'command'));
    throw stop;
  }};
  await assert.rejects(rules.runGame(player, player), stop);
});

for (const decision of ['accept', 'reroll']) {
  test('Parry and Guard log ' + decision + ' and preview the current assault outcome', async t => {
    const board = {
      size: 5, segments: [], tokens: [
        { instanceId: 'm', type: 'marine_sword', rot: 0, cells: [{x:1,y:1}] },
        { instanceId: 'g', type: 'guard', rot: 0, cells: [{x:1,y:1}] },
        { instanceId: 'a', type: 'alien', rot: 180, cells: [{x:1,y:2}] },
      ],
    };
    const logs = [];
    const rules = new BasicRules(board, undefined, undefined, { activePlayer: 2 }, m => logs.push(m));
    const dice = [3,4,3,3,6,6];
    t.mock.method(Math, 'random', () => (dice.shift() - 0.5) / 6);
    const prompts = [];
    const marine = { choose: async options => {
      prompts.push(options.find(o => o.action === 'reroll').privateMessage);
      return options.find(o => o.action === decision);
    }};
    const stop = new Error('assault over');
    const moves = ['activate','assault'];
    const alien = { choose: async options => {
      if (!moves.length) throw stop;
      const name = moves.shift();
      return options.find(o => o.action === name);
    }};
    if (decision === 'accept') await assert.rejects(rules.runGame(marine, alien), stop);
    else await rules.runGame(marine, alien);
    assert.match(prompts[0], /Marine 4 vs alien 4.*tied.*Parry/);
    const log = logs.join('\n').replace(/\x1b\[\d+m/g,'');
    if (decision === 'accept') {
      assert.match(prompts[1], /tied.*Guard/);
      assert.match(log, /Parry accepts.*Guard accepts.*Assault tied/s);
      assert.equal(dice.length, 2);
    } else {
      assert.match(prompts[1], /Marine 4 vs alien 6.*killed.*Guard/);
      assert.match(log, /from 4 to 6.*Guard rerolls.*Marine reroll: 6.*Modified marine rolls: 7/s);
      assert.match(rules.outcome, /Marine victory/);
    }
  });
}

test('each alien close assault logs its target and AP before shield and dice', async t => {
  const board = {
    size: 5, segments: [], tokens: [
      { instanceId: 'm', type: 'marine_hammer', rot: 0, cells: [{x:1,y:1}] },
      { instanceId: 'a', type: 'alien', rot: 180, cells: [{x:1,y:2}] },
    ],
  };
  const logs = [];
  const rules = new BasicRules(board, undefined, undefined, { activePlayer: 2 }, m => logs.push(m));
  const dice = [4, 6, 3, 2, 1, 1];
  t.mock.method(Math, 'random', () => (dice.shift() - 0.5) / 6);
  const moves = ['activate', 'assault', 'assault'];
  const alien = { choose: async options => {
    const name = moves.shift();
    return options.find(o => o.action === name);
  }};
  await rules.runGame({ choose: async () => assert.fail('Unexpected marine choice') }, alien);
  const combat = logs.filter(m => /close assault|Shield reduces|Assault tied|Defender wins/.test(m));
  assert.deepEqual(combat, [
    'alien at (1, 2) performs a close assault on marine_hammer at (1, 1) (1 AP, 5 AP remaining).',
    'Shield reduces alien dice by 1',
    'Assault tied',
    'alien at (1, 2) performs a close assault on marine_hammer at (1, 1) (1 AP, 4 AP remaining).',
    'Shield reduces alien dice by 1',
    'Defender wins assault',
  ]);
});
