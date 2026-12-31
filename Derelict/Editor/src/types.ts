export interface Renderer {
  setSpriteManifest(manifest: { entries: any[] }): void;
  loadSpriteManifestFromText(text: string): void;
  setAssetResolver(
    resolver: (key: string) => HTMLImageElement | ImageBitmap | undefined,
  ): void;
  resize(w: number, h: number): void;
  render(
    ctx: CanvasRenderingContext2D,
    state: BoardState,
    vp: any,
    opt?: any,
  ): void;
  drawGhost(
    ctx: CanvasRenderingContext2D,
    ghost: EditorState['ghost'] | null,
    state: BoardState,
    vp: any,
  ): void;
}

export interface BoardState {
  size: number;
  missionName: string;
  segmentDefs: {
    segmentId: string;
    name?: string;
    width?: number;
    height?: number;
    grid?: number[][];
  }[];
  tokenTypes: { type: string }[];
  segments: any[];
  tokens: any[];
}

export interface BoardStateAPI {
  newBoard(size: number, segLibText: string, tokenLibText: string): BoardState;
  addSegment(
    state: BoardState,
    seg: {
      instanceId: string;
      type: string;
      origin: { x: number; y: number };
      rot: 0 | 90 | 180 | 270;
    },
  ): void;
  removeSegment(state: BoardState, id: string): void;
  addToken(
    state: BoardState,
    tok: {
      instanceId: string;
      type: string;
      rot: 0 | 90 | 180 | 270;
      cells: { x: number; y: number }[];
    },
  ): void;
  removeToken(state: BoardState, id: string): void;
  importBoardText(state: BoardState, text: string): void | { rules?: Record<string, unknown> };
  exportBoardText(state: BoardState, missionName: string, extras?: {rules: Record<string, boolean>}): string;
  getCellType(state: BoardState, coord: { x: number; y: number }): number | -1;
  findById(
    state: BoardState,
    id: string,
  ): { rot: 0 | 90 | 180 | 270; [k: string]: any } | undefined;
}

export type GhostKind = 'segment' | 'token' | null;

export interface EditorState {
  selected?: { kind: 'segment' | 'token'; id: string } | null;
  ghost?: {
    kind: GhostKind;
    id: string;
    rot: 0 | 90 | 180 | 270;
    cell: { x: number; y: number } | null;
  } | null;
  cell?: { x: number; y: number } | null;
}
