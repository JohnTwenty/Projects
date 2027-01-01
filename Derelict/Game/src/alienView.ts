import type { BoardState, Coord, TokenInstance } from 'derelict-boardstate';

// Project only board information and the alien player's own counters.
// Neither the draw pile nor marine command points are inputs to this function.
export function alienView(
  board: BoardState,
  reserves: (TokenInstance & { entryId: string })[],
  visible: (board: BoardState, marine: TokenInstance, target: Coord, ignore: TokenInstance[]) => boolean,
) {
  const same = (a: Coord, b: Coord) => a.x === b.x && a.y === b.y;
  const watchers = board.tokens.filter(t => t.type.startsWith('marine') &&
    board.tokens.some(o => o.type === 'overwatch' && same(o.cells[0], t.cells[0])));
  const pieces = board.tokens.map(t => ({ type: t.type, rot: t.rot, cell: { ...t.cells[0] } }));
  const waiting = reserves.flatMap(u => {
    const gate = board.tokens.find(t => t.type === 'alien_entry' && t.instanceId === u.entryId);
    return gate ? [{ type: u.type, rot: u.rot, reserveId: u.instanceId, cell: { ...gate.cells[0] } }] : [];
  });
  return {
    pieces: [...pieces, ...waiting],
    floor: (c: Coord) => board.getCellType?.(c) === 1,
    exposed: (c: Coord, from?: Coord) => watchers.some(m => {
      const pos = m.cells[0];
      if (Math.max(Math.abs(pos.x - c.x), Math.abs(pos.y - c.y)) > 12) return false;
      const ignore = from ? board.tokens.filter(t => same(t.cells[0], from) &&
        (t.type === 'alien' || t.type.startsWith('blip_'))) : [];
      return visible(board, m, c, ignore);
    }),
  };
}
