import type { BoardState, TokenInstance } from 'derelict-boardstate';

export interface MissionFlags {
  no_blip_2s?: boolean;
  finite_aliens?: boolean;
  no_lurk?: boolean;
}

export interface ReserveUnit extends TokenInstance {
  entryId: string;
  arrivalTurn: number;
  deactivated?: boolean;
}

export interface ReinforcementState {
  stack: string[];
  reserves: ReserveUnit[];
  drawsLeft: number;
  activeId?: string;
  remainingAP?: number;
  orienting?: string[];
}

export class Reinforcements {
  readonly state: ReinforcementState;

  constructor(private board: BoardState, readonly flags: MissionFlags, saved?: string) {
    this.state = saved ? JSON.parse(saved) : { stack: [], reserves: [], drawsLeft: 0 };
    if (!saved) {
      if (flags.no_blip_2s) board.tokens = board.tokens.filter(t => t.type !== 'blip_2');
      this.rebuild();
    }
  }

  get entries() {
    return this.board.tokens.filter(t => t.type === 'alien_entry');
  }

  get units() {
    return this.state.reserves;
  }

  at(entryId: string) {
    return this.units.filter(u => u.entryId === entryId);
  }

  get alienCount() {
    return [...this.board.tokens, ...this.units].filter(t => t.type === 'alien').length;
  }

  // The difference between the physical set and units in play is the discard pool.
  private available() {
    const inPlay = [...this.board.tokens, ...this.units];
    const pool: string[] = [];
    for (const [type, count] of [['blip_1', 9], ['blip_2', this.flags.no_blip_2s ? 0 : 4], ['blip_3', 9]] as const) {
      const used = inPlay.filter(t => t.type === type).length;
      for (let i = used; i < count; i++) pool.push(type);
    }
    return pool;
  }

  private rebuild() {
    const pool = this.available();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    this.state.stack = pool;
  }

  get possible() {
    return this.entries.length > 0 && (this.state.stack.length > 0 ||
      (!this.flags.finite_aliens && this.available().length > 0));
  }

  // Leave the pending draw on top until its placement or discard is committed.
  peek() {
    if (!this.state.stack.length && !this.flags.finite_aliens) this.rebuild();
    return this.state.stack[this.state.stack.length - 1];
  }

  remove(unit: ReserveUnit) {
    this.state.reserves = this.units.filter(u => u !== unit);
  }
}
