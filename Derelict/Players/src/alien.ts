import type { Coord } from 'derelict-boardstate';
import type { Choice, Player } from './index.js';

interface Piece {
  type: string;
  rot: number;
  cell: Coord;
  // Only reserve counters have an ID here. Their cell is their assigned entry.
  reserveId?: string;
}

interface AlienView {
  pieces: Piece[];
  floor(cell: Coord): boolean;
  exposed(cell: Coord, from?: Coord): boolean;
}

const key = (c: Coord) => c.x + ',' + c.y;
const equal = (a: Coord, b: Coord) => a.x === b.x && a.y === b.y;
const marine = (p: Piece) => p.type.startsWith('marine');
const blip = (p: Piece) => p.type.startsWith('blip_');
const alienUnit = (p: Piece) => p.type === 'alien' || blip(p);
const directions = [[0,1], [-1,0], [0,-1], [1,0]];
const offset = (c: Coord, [dx,dy]: number[]) => ({ x: c.x + dx, y: c.y + dy });
const neighbors = [...directions, [1,1], [-1,-1], [1,-1], [-1,1]];

function best<T>(items: T[], score: (item: T) => number) {
  return items.reduce((a, b) => score(b) < score(a) ? b : a);
}

// Work backwards from orthogonal assault positions. A closed door costs an
// extra action. Friendly units are temporary obstacles, never legal shortcuts.
function approach(view: AlienView, board: Piece[], from?: Coord) {
  const costs = new Map<string, number>();
  const queue: Coord[] = [];
  const blocked = new Set<string>();
  const penalty = new Map<string, number>();
  const objective = board.some(p => p.type === 'objective_flame');
  for (const p of board) {
    if (marine(p) || p.type === 'flame') blocked.add(key(p.cell));
    if (p.type === 'door') penalty.set(key(p.cell), 1);
    if (alienUnit(p) && !(from && equal(p.cell, from))) penalty.set(key(p.cell), 3);
  }
  const risk = new Map<string, number>();
  const distance = (c: Coord) => costs.get(key(c)) ?? Infinity;
  function relax(c: Coord, cost: number) {
    const k = key(c);
    if (blocked.has(k) || cost >= distance(c) || !view.floor(c)) return;
    if (!risk.has(k)) risk.set(k, view.exposed(c, from) ? 3 : 0);
    cost += (penalty.get(k) ?? 0) + risk.get(k)!;
    if (cost < distance(c)) {
      costs.set(k, cost);
      queue.push(c);
    }
  }
  for (const m of board.filter(marine)) {
    const priority = objective && m.type === 'marine_flame' ? -2 : 0;
    for (const d of directions) relax(offset(m.cell, d), priority);
  }
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    for (const d of neighbors) relax(offset(c, d), distance(c) + 1);
  }
  return distance;
}

// Every decision returns an original option. Planning never writes to the
// board or asks the rules to simulate an action or roll dice.
export class AlienAI implements Player {
  constructor(private readonly observe: () => AlienView) {}

  async choose(options: Choice[]): Promise<Choice> {
    if (!options.length) throw new Error('Alien player received no legal choices');
    if (options.length === 1) return options[0];
    const find = (action: Choice['action']) => options.find(o => o.action === action);
    const immediate = find('turn') ?? find('confirm');
    if (immediate) return immediate;

    const view = this.observe();
    const board = view.pieces.filter(p => !p.reserveId);
    const reserves = view.pieces.filter(p => p.reserveId);
    const at = (cell: Coord, test: (p: Piece) => boolean) =>
      board.find(p => equal(cell, p.cell) && test(p));
    const assault = options.find(o => o.action === 'assault' && o.coord && at(o.coord, marine));
    if (assault) return assault;

    const actor = (o: Choice) => o.unitId
      ? reserves.find(p => p.reserveId === o.unitId)
      : o.coord && at(o.coord, alienUnit);
    const left = find('turnLeft');
    const pass = find('pass');
    const active = left ? actor(left) : pass && actor(pass);
    const distance = approach(view, board, active?.reserveId ? undefined : active?.cell);
    const entryCost = (c: Coord) => distance(c) +
      2 * reserves.filter(p => equal(p.cell, c)).length +
      (at(c, alienUnit) ? 4 : 0);
    const placements = options.filter(o => o.action === 'deploy');
    if (placements.length && !left) return best(placements, o => entryCost(o.coord!));

    // Rotate only toward a fixed heading. This bounds even zero-AP rotations.
    function face(unit: Piece, target: Coord) {
      const scores = directions.map(([dx,dy]) =>
        dx * (target.x - unit.cell.x) + dy * (target.y - unit.cell.y));
      if (scores[unit.rot / 90] === Math.max(...scores)) return undefined;
      const desired = scores.indexOf(Math.max(...scores));
      const steps = (desired - unit.rot / 90 + 4) % 4;
      return steps === 0 ? undefined : steps === 3 ? left : find('turnRight');
    }
    const done = find('done');
    if (done || placements.length) {
      const unit = active ?? (left?.coord && at(left.coord, marine));
      if (unit) {
        const adjacent = directions.map(d => offset(unit.cell, d));
        const target = adjacent.find(c => at(c, marine)) ?? best(adjacent, distance);
        const rotation = face(unit, target);
        if (rotation) return rotation;
      }
      return done ?? best(placements, o => distance(o.coord!));
    }

    const enter = find('entry');
    const reveal = find('reveal');
    if (active?.reserveId && reveal) {
      const count = Number(active.type.slice(-1));
      const aliens = view.pieces.filter(p => p.type === 'alien');
      const fits = aliens.length + count <= 22 &&
        reserves.filter(p => p.type === 'alien' && equal(p.cell, active.cell)).length + count <= 3;
      if (fits && (!enter || count > 1 || distance(active.cell) <= 5)) return reveal;
    }
    if (enter) return enter;

    if (active && !active.reserveId) {
      const adjacent = directions.map(d => offset(active.cell, d));
      const target = adjacent.find(c => at(c, marine));
      if (target && !blip(active)) {
        const turn = face(active, target);
        if (turn) return turn;
      }
      const here = distance(active.cell);
      const progress = options.filter(o => o.coord && distance(o.coord) < here &&
        (o.action === 'move' || (o.action === 'door' && at(o.coord, p => p.type === 'door'))));
      if (reveal && (here <= 5 || !progress.length)) return reveal;
      if (progress.length) {
        const step = best(progress, o => distance(o.coord!) + (o.apCost ?? 0) - 1);
        if (step.apCost === 2 && left?.apCost === 0) {
          const turn = face(active, step.coord!);
          if (turn) return turn;
        }
        return step;
      }
      const doors = neighbors.map(d => offset(active.cell, d)).filter(c => at(c, p => p.type === 'door') && distance(c) < here);
      if (doors.length) {
        const turn = face(active, best(doors, distance));
        if (turn) return turn;
      }
    }

    const allies = options.filter(o => o.action === 'activate');
    if (allies.length) {
      return best(allies, o => {
        const unit = actor(o);
        if (!unit) return Infinity;
        const blocked = unit.reserveId && at(unit.cell, alienUnit);
        return distance(unit.cell) + (blocked ? 100 : 0) + (blip(unit) ? 1 : 0);
      });
    }
    return pass ?? options[0];
  }
}
