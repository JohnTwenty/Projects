import { BoardState, Coord, SegmentInstance, TokenInstance, Id } from '../core/types.js';
import { parseSegmentLibrary } from '../io/segmentLib.parse.js';
import { parseTokenLibrary } from '../io/tokenLib.parse.js';
import { parseMission } from '../io/mission.parse.js';
import { serializeMission } from '../io/mission.serialize.js';
export type { MissionData } from '../io/mission.parse.js';
import { type InternalState, hasAsset, createState, resetBoard, placeSegment, removeSegmentAtCoordInternal, placeToken, removeTokenInternal, cellTypeAt, cellsInSameSegment, tokensAt, findByIdInternal } from '../core/boardState.js';

export const DEFAULT_BOARD_SIZE = 45;

export function newBoard(size: number, segmentLibrary: string, tokenLibrary: string): BoardState {
  const segDefs = parseSegmentLibrary(segmentLibrary);
  const tokDefs = parseTokenLibrary(tokenLibrary);
  const state = createState(size, segDefs, tokDefs);
  (state as any).getCellType = (coord: Coord) => cellTypeAt(state as any, coord);
  return state;
}

export function importBoardText(state: BoardState, text: string) {
  return applyMission(state, parseMission(text));
}

// The editor and game expand old maps without changing the generic file importer.
export function importPlayableMission(state: BoardState, text: string) {
  const mission = parseMission(text);
  if (mission.size === 40) mission.size = DEFAULT_BOARD_SIZE;
  mission.tokens = mission.tokens.filter(t => t.type !== 'lurk');
  // Missions authored before squads had a single unnumbered deployment group.
  for (const token of mission.tokens) {
    if (token.type === 'blip' || /^(drop|start)_marine$/.test(token.type)) token.type += '_1';
  }
  return applyMission(state, mission);
}

function applyMission(state: BoardState, mission: ReturnType<typeof parseMission>) {
  const board = state as InternalState;
  resetBoard(board, mission.size || state.size);
  // Skip missing library entries while keeping placement checks for known assets.
  mission.segments = mission.segments.filter(s => hasAsset(board, s));
  mission.tokens = mission.tokens.filter(t => hasAsset(board, t));
  for (const s of mission.segments) {
    placeSegment(board, s);
  }
  for (const t of mission.tokens) {
    placeToken(board, t);
  }
  return mission;
}

export function exportBoardText(
  state: BoardState,
  missionName: string,
  extras?: { rules?: Record<string, unknown> },
): string {
  return serializeMission(state, missionName, extras);
}

// Mutations
export function addSegment(state: BoardState, seg: SegmentInstance): void {
  placeSegment(state as any, seg);
}

export function removeSegment(state: BoardState, id: Id): void {
  const inst = findByIdInternal(state as any, id) as SegmentInstance | undefined;
  if (inst) {
    removeSegmentAtCoordInternal(state as any, inst.origin);
  }
}

export function addToken(state: BoardState, tok: TokenInstance): void {
  placeToken(state as any, tok);
}

export function removeToken(state: BoardState, tokenId: Id): void {
  removeTokenInternal(state as any, tokenId);
}

// Queries
export function getCellType(state: BoardState, coord: Coord): number {
  return cellTypeAt(state as any, coord);
}

export function getCellsInSameSegment(state: BoardState, coord: Coord): Coord[] {
  return cellsInSameSegment(state as any, coord);
}

export function getTokensAt(state: BoardState, coord: Coord): TokenInstance[] {
  return tokensAt(state as any, coord);
}

export function getBoardDimensions(state: BoardState): { width: number; height: number } {
  return { width: state.size, height: state.size };
}

export function findById(state: BoardState, id: Id): SegmentInstance | TokenInstance | undefined {
  return findByIdInternal(state as any, id);
}
