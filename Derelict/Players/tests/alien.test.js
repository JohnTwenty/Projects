import test from 'node:test';
import assert from 'node:assert/strict';
import { AlienAI } from '../dist/src/index.js';

const piece = (type,x,y,rot=0,reserveId) => ({type,cell:{x,y},rot,reserveId});
const option = (action,x,y) => Object.freeze({type:'action',action,coord:{x,y}});
const pass = {type:'action',action:'pass'};
const open = c => c.x>=0 && c.x<10 && c.y>=0 && c.y<10;
async function choose(pieces, options, floor=open, exposed=()=>false) {
  const ai = new AlienAI(() => ({pieces,floor,exposed}));
  const before = structuredClone(pieces);
  const answer = await ai.choose(Object.freeze(options));
  assert.ok(options.includes(answer));
  assert.deepEqual(pieces,before);
  return answer;
}

test('attack immediately, but never manufacture an unavailable assault', async () => {
  const pieces = [piece('alien',1,1),piece('marine',1,2)];
  const attack = option('assault',1,2);
  const turn = option('turnLeft',1,1);
  assert.equal(await choose(pieces,[pass,turn,attack]),attack);
  assert.equal(await choose(pieces,[pass,turn]),pass);
});

test('route around a wall even when that means moving away from the target', async () => {
  const pieces = [piece('alien',1,2),piece('marine',4,2)];
  const up = option('move',1,1);
  const down = option('move',1,3);
  const floor = c => open(c) && (c.x !== 2 || c.y === 0);
  assert.equal(await choose(pieces,[pass,down,up,option('turnLeft',1,2)],floor),up);
});

test('prefer the safe flank and open a closed door on the only approach', async () => {
  const pieces = [piece('alien',1,2),piece('marine',5,2)];
  const flank = option('move',2,1);
  const direct = option('move',2,2);
  const left = option('turnLeft',1,2);
  assert.equal(await choose(pieces,[pass,left,direct,flank],open,c=>c.y===2 && c.x===2),flank);
  const door = option('door',2,2);
  assert.equal(await choose([...pieces,piece('door',2,2)],[pass,left,door],
    c=>open(c) && c.y===2),door);
});

test('prefer the flamer on an objective mission and avoid a crowded reserve', async () => {
  const pieces = [piece('marine',0,1),piece('marine_flame',8,1),piece('objective_flame',8,9)];
  const near = option('deploy',2,1);
  const other = option('deploy',6,1);
  assert.equal(await choose(pieces,[near,other]),other);
  pieces.push(piece('alien',6,1,0,'a'),piece('blip_3',6,1,0,'b'));
  assert.equal(await choose(pieces,[near,other]),near);
});

test('a blocked blip can reveal, but a full reserve is not sacrificed', async () => {
  const pieces = [piece('blip_3',2,1,0,'b'),piece('marine',4,1)];
  const reveal = {type:'action',action:'reveal',unitId:'b'};
  const wait = {...pass,unitId:'b'};
  assert.equal(await choose(pieces,[wait,reveal]),reveal);
  pieces.push(piece('alien',2,1,0,'a'));
  assert.equal(await choose(pieces,[wait,reveal]),wait);
});

test('finish free orientation within two turns, including a 180 degree change', async () => {
  const unit = piece('alien',1,1);
  const done = {type:'action',action:'done'};
  const left = option('turnLeft',1,1);
  const right = option('turnRight',1,1);
  for(let i=0;i<3;i++) {
    const choice = await choose([unit,piece('marine',1,0)],[left,right,done]);
    if(i===2) assert.equal(choice,done);
    else {
      assert.notEqual(choice,done);
      unit.rot = (unit.rot + (choice===left ? 270 : 90))%360;
    }
  }
});
