import type {
  BoardState,
  BoardStateAPI,
  EditorState,
} from '../types.js';

function nextRot(rot: 0 | 90 | 180 | 270, dir: 1 | -1): 0 | 90 | 180 | 270 {
  const r = (rot + dir * 90 + 360) % 360;
  return r as 0 | 90 | 180 | 270;
}

function rotateLocal(
  local: { x: number; y: number },
  rot: 0 | 90 | 180 | 270,
  def: { width: number; height: number },
): { x: number; y: number } {
  const { width, height } = def;
  const { x, y } = local;
  switch (rot) {
    case 0:
      return { x, y };
    case 90:
      return { x: height - 1 - y, y: x };
    case 180:
      return { x: width - 1 - x, y: height - 1 - y };
    case 270:
      return { x: y, y: width - 1 - x };
  }
}

function segmentContains(
  cell: { x: number; y: number },
  inst: { origin: { x: number; y: number }; rot: 0 | 90 | 180 | 270; type: string },
  def: { width: number; height: number },
): boolean {
  for (let y = 0; y < def.height; y++) {
    for (let x = 0; x < def.width; x++) {
      const r = rotateLocal({ x, y }, inst.rot, def);
      if (inst.origin.x + r.x === cell.x && inst.origin.y + r.y === cell.y) {
        return true;
      }
    }
  }
  return false;
}

type Cell = { x: number; y: number };
type Segment = Parameters<BoardStateAPI['addSegment']>[1];

type Token = Parameters<BoardStateAPI['addToken']>[1];

export class EditorCore {
  private move?:
    | { kind: 'segment'; original: Segment; offset: Cell }
    | { kind: 'token'; original: Token; anchor: Cell };
  private _ui: EditorState = { selected: null, ghost: null, cell: null };
  private missionName: string;
  flags = { no_blip_2s: false, finite_aliens: false, no_lurk: false };

  private loadFlags(rules?: Record<string, unknown>) {
    for (const key of Object.keys(this.flags) as (keyof typeof this.flags)[]) {
      this.flags[key] = rules?.[key] === true;
    }
  }

  constructor(private api: BoardStateAPI, private state: BoardState) {
    this.missionName = state.missionName || 'Unnamed Mission';
    this.state.missionName = this.missionName;
  }

  get ui(): Readonly<EditorState> {
    return JSON.parse(JSON.stringify(this._ui));
  }

  getState(): BoardState {
    return this.state;
  }

  getMissionName(): string {
    return this.missionName;
  }

  private setMissionName(name: string) {
    this.missionName = name;
    this.state.missionName = name;
  }

  get moving(): boolean {
    return !!this.move;
  }

  pickUpAt(cell: Cell): void {
    if (this._ui.ghost) return;
    this.selectCell(cell);
    const { tokens } = this.getSelectionContents();
    // Leave a stack in the selection list until the user chooses a piece.
    if (tokens.length === 1) this.pickUpToken(tokens[0].instanceId);
    else if (!tokens.length) this.pickUpSegment(cell);
  }

  pickUpToken(id: string): void {
    const cell = this._ui.cell;
    if (!cell || this._ui.ghost) return;
    const token: Token | undefined = this.getSelectionContents().tokens.find(t => t.instanceId === id);
    if (!token) return;
    this.api.removeToken(this.state, id);
    this.move = { kind: 'token', original: token, anchor: cell };
    this._ui = {
      ghost: { kind: 'token', id: token.type, rot: token.rot, cell },
      selected: null,
      cell: null,
    };
  }

  pickUpSegment(cell: Cell): boolean {
    if (this._ui.ghost || this._ui.selected) return false;
    this.selectCell(cell);
    const { segment } = this.getSelectionContents();
    if (!segment) return false;

    const { origin, type, rot, instanceId } = segment;
    this.api.removeSegment(this.state, instanceId);
    this.move = {
      kind: 'segment',
      original: segment,
      offset: { x: cell.x - origin.x, y: cell.y - origin.y },
    };
    this._ui = { ghost: { kind: 'segment', id: type, rot, cell: origin }, selected: null, cell: null };
    return true;
  }

  private cancelMove(): void {
    if (!this.move) return;
    if (this.move.kind === 'token') this.api.addToken(this.state, this.move.original);
    else this.api.addSegment(this.state, this.move.original);
    this.move = undefined;
  }

  selectSegment(segmentId: string): void {
    this.cancelMove();
    this._ui.selected = null;
    this._ui.cell = null;
    this._ui.ghost = {
      kind: 'segment',
      id: segmentId,
      rot: 0,
      cell: null,
    };
  }

  selectToken(tokenType: string): void {
    this.cancelMove();
    this._ui.selected = null;
    this._ui.cell = null;
    this._ui.ghost = {
      kind: 'token',
      id: tokenType,
      rot: 0,
      cell: null,
    };
  }

  selectCell(cell: { x: number; y: number }): void {
    this.cancelMove();
    this._ui.ghost = null;
    this._ui.selected = null;
    this._ui.cell = cell;
  }

  clearSelection(): void {
    this.cancelMove();
    this._ui.selected = null;
    this._ui.ghost = null;
    this._ui.cell = null;
  }

  setGhostCell(cell: { x: number; y: number } | null): void {
    const ghost = this._ui.ghost;
    if (!ghost) return;
    const offset = this.move?.kind === 'segment' ? this.move.offset : null;
    ghost.cell = cell && offset ? { x: cell.x - offset.x, y: cell.y - offset.y } : cell;
  }

  rotateGhost(dir: 1 | -1): void {
    const ghost = this._ui.ghost;
    if (!ghost) return;
    if (this.move?.kind === 'segment' && ghost.cell) {
      // Rotate around the square under the pointer, even for rectangular sections.
      const def = this.state.segmentDefs.find((d) => d.segmentId === ghost.id);
      if (!def?.width || !def.height) return;
      const { width, height } = def;
      const bounds = ghost.rot % 180 ? { width: height, height: width } : { width, height };
      const { offset } = this.move;
      this.move.offset = rotateLocal(offset, dir === 1 ? 90 : 270, bounds);
      this.setGhostCell({ x: ghost.cell.x + offset.x, y: ghost.cell.y + offset.y });
    }
    ghost.rot = nextRot(ghost.rot, dir);
  }

  rotate(dir: 1 | -1): void {
    if (this._ui.ghost) {
      this.rotateGhost(dir);
      return;
    }
    const sel = this._ui.selected;
    if (!sel) return;
    const inst = this.api.findById(this.state, sel.id) as any;
    if (!inst) return;
    if (sel.kind === 'segment') {
      const def = this.state.segmentDefs.find((d) => d.segmentId === inst.type);
      if (!def || def.width === undefined || def.height === undefined) return;
      const orig = { ...inst };
      inst.rot = nextRot(inst.rot, dir);
      this.api.removeSegment(this.state, inst.instanceId);
      try {
        this.api.addSegment(this.state, inst);
      } catch {
        this.api.addSegment(this.state, orig);
      }
    } else {
      inst.rot = nextRot(inst.rot, dir);
    }
  }

  placeGhost(): { ok: true } | { ok: false; error: string } {
    const g = this._ui.ghost;
    if (!g || !g.cell) return { ok: false, error: 'no-ghost' };
    if (g.kind === 'token' && g.id === 'entry_alien') {
      const dest = g.cell;
      if (this.api.getCellType(this.state, dest) !== 1 ||
          this.state.tokens.some(t => t.cells.some((c: Cell) => c.x === dest.x && c.y === dest.y))) {
        return { ok: false, error: 'An alien entry needs an empty floor cell.' };
      }
    }
    try {
      if (this.move) {
        if (this.move.kind === 'segment') {
          this.api.addSegment(this.state, { ...this.move.original, origin: g.cell, rot: g.rot });
        } else {
          const { original, anchor } = this.move;
          const dx = g.cell.x - anchor.x;
          const dy = g.cell.y - anchor.y;
          const cells = original.cells.map(({ x, y }) => ({ x: x + dx, y: y + dy }));
          this.api.addToken(this.state, { ...original, cells, rot: g.rot });
        }
        this.move = undefined;
        this.clearSelection();
        return { ok: true };
      }
      if (g.kind === 'segment') {
        const id = `seg-${Date.now()}`;
        this.api.addSegment(this.state, {
          instanceId: id,
          type: g.id,
          origin: g.cell,
          rot: g.rot,
        });
        this._ui.selected = { kind: 'segment', id };
      } else if (g.kind === 'token') {
        const id = `tok-${Date.now()}`;
        this.api.addToken(this.state, {
          instanceId: id,
          type: g.id,
          rot: g.rot,
          cells: [g.cell],
        });
        this._ui.selected = { kind: 'token', id };
      }
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: String(e.message || e) };
    }
  }

  deleteItem(kind: 'segment' | 'token', id: string): void {
    if (kind === 'segment') this.api.removeSegment(this.state, id);
    else this.api.removeToken(this.state, id);
    if (this._ui.selected && this._ui.selected.id === id) this._ui.selected = null;
  }

  deleteSelection(): void {
    if (this.move) {
      this.move = undefined;
      this.clearSelection();
      return;
    }
    const sel = this._ui.selected;
    if (!sel) return;
    this.deleteItem(sel.kind, sel.id);
    this._ui.selected = null;
  }

  selectExisting(kind: 'segment' | 'token', id: string): void {
    this._ui.selected = { kind, id };
  }

  getSelectionContents(): {
    segment: any | null;
    tokens: any[];
  } {
    const cell = this._ui.cell;
    if (!cell) return { segment: null, tokens: [] };
    let segment: any = null;
    for (const s of this.state.segments) {
      const def = this.state.segmentDefs.find((d) => d.segmentId === s.type);
      if (!def || def.width === undefined || def.height === undefined) continue;
      if (segmentContains(cell, s, def as { width: number; height: number })) {
        segment = s;
        break;
      }
    }
    const tokens = this.state.tokens.filter((t: any) =>
      t.cells.some((c: any) => c.x === cell.x && c.y === cell.y),
    );
    return { segment, tokens };
  }

  clearBoard(): void {
    this.loadFlags();
    this.clearSelection();
    this.api.importBoardText(this.state, '');
    this.setMissionName('Unnamed Mission');
  }

  newMission(name: string, size: number, segLibText: string, tokenLibText: string): void {
    this.loadFlags();
    this.clearSelection();
    this.state = this.api.newBoard(size, segLibText, tokenLibText);
    this.setMissionName(name || 'Unnamed Mission');
  }

  loadMission(text: string): void {
    this.clearSelection();
    const m = text.match(/^mission:\s*(.+)$/m);
    this.setMissionName(m ? m[1].trim() : 'Unnamed Mission');
    const mission = this.api.importBoardText(this.state, text);
    this.loadFlags(mission?.rules);
  }

  saveMission(name = this.missionName): string {
    this.setMissionName(name);
    // Save the last committed position while a piece is in hand.
    let snapshot = this.state;
    if (this.move) {
      const key = this.move.kind === 'token' ? 'tokens' : 'segments';
      snapshot = { ...this.state, [key]: [...this.state[key], this.move.original] };
    }
    const rules = Object.fromEntries(Object.entries(this.flags).filter(([, on]) => on));
    return this.api.exportBoardText(snapshot, this.missionName, { rules });
  }
}
