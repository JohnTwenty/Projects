import { Reinforcements, type MissionFlags, type ReserveUnit } from './reinforcements.js';
import type { BoardState, Coord, TokenInstance, Rotation } from 'derelict-boardstate';
import type { Player, Choice } from 'derelict-players';

const CANNON_CAPACITY = 10;
const RELOAD_COST = 4;

function cannonAmmo(marine: TokenInstance): number {
  const ammo = marine.attrs?.cannonAmmo;
  return typeof ammo === 'number' ? ammo : CANNON_CAPACITY;
}

function canReload(marine: TokenInstance, ap: number) {
  return marine.type === 'marine_cannon' && !marine.attrs?.cannonReloaded && ap >= RELOAD_COST;
}

function canFireShots(marine: TokenInstance) {
  const weapon = getMarineWeapon(marine.type);
  return weapon === 'bolter' || (weapon === 'cannon' && cannonAmmo(marine) > 0);
}

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const RESET = '\x1b[0m';

function formatRolls(rolls: number[]): string {
  return rolls
    .map((r, i) => `${i === 0 ? RED : GREEN}${r}${RESET}`)
    .join(', ');
}

export interface Rules {
  validate(state: BoardState): void;
  runGame(p1: Player, p2: Player): Promise<void>;
}

// Basic rules implementation allowing a marine to move forward one cell
export class BasicRules implements Rules {
  private nextDeactId = 1;
  private nextAlienId = 1;
  private nextBlipId = 1;
  private nextGuardId = 1;
  private nextOverwatchId = 1;
  private nextJamId = 1;
  private nextFlameId = 1;
  private turn = 1;
  private activePlayer = 1;
  private commandPoints = 0;
  private flamerFuel = 6;
  private marineTurnStarted = false;
  private alienTurnStarted = false;
  readonly supply: Reinforcements;
  private marineDeploymentDone = false;
  private overwatchHistory = new Map<string, string | null>();
  constructor(
    private board: BoardState,
    private onChange?: (state: BoardState) => void,
    private onStatus?: (info: {
      turn: number;
      activePlayer: number;
      ap?: number;
      commandPoints?: number;
      flamerFuel?: number;
    }) => void,
    initialState?: MissionFlags & {
      reinforcements?: string;
      turn?: number;
      activePlayer?: number;
      commandPoints?: number;
      flamerFuel?: number;
    },
    private onLog?: (message: string, color?: string) => void,
    private onOverwatch?: (shooter: Coord, target: Coord, result?: string) => Promise<void>,
  ) {
    const { no_blip_2s = false, finite_aliens = false, no_lurk = false } = initialState ?? {};
    this.supply = new Reinforcements(board, { no_blip_2s, finite_aliens, no_lurk }, initialState?.reinforcements);
    if (initialState) {
      if (typeof initialState.turn === 'number') this.turn = initialState.turn;
      if (typeof initialState.activePlayer === 'number') this.activePlayer = initialState.activePlayer;
      if (typeof initialState.commandPoints === 'number') {
        this.commandPoints = initialState.commandPoints;
        if (this.activePlayer === 1) {
          this.marineTurnStarted = true;
        }
      }
      if (typeof initialState.flamerFuel === 'number') {
        this.flamerFuel = initialState.flamerFuel;
      }
    }
    const allUnits = [...board.tokens, ...this.supply.units];
    for (const { instanceId } of allUnits) {
      const n = /^alien-(\d+)$/.exec(instanceId);
      if (n) this.nextAlienId = Math.max(this.nextAlienId, Number(n[1]) + 1);
    }
    const existingBlipIds = allUnits
      .map((t) => t.instanceId)
      .filter((id): id is string => typeof id === 'string' && id.startsWith('blip-'))
      .map((id) => Number.parseInt(id.slice(5), 10))
      .filter((n) => Number.isFinite(n));
    if (existingBlipIds.length > 0) {
      this.nextBlipId = Math.max(...existingBlipIds) + 1;
    }
    for (const marine of board.tokens) {
      if (marine.type === 'marine_cannon') {
        marine.attrs = { ...marine.attrs, cannonAmmo: cannonAmmo(marine) };
      }
    }
    const flamerMarine = this.board.tokens.find((t) => t.type === 'marine_flame');
    if (flamerMarine) {
      const ammo = getFlamerAmmoRemaining(flamerMarine);
      if (typeof ammo === 'number') {
        this.flamerFuel = ammo;
      }
      if (!flamerMarine.attrs) {
        flamerMarine.attrs = {};
      }
      (flamerMarine.attrs as Record<string, unknown>).flamerAmmo = this.flamerFuel;
    }
    this.alienTurnStarted = this.activePlayer === 2;
    if (this.turn > 1 || this.activePlayer !== 1 || this.marineTurnStarted) {
      this.marineDeploymentDone = true;
    }
  }

  saveReinforcements() {
    return { ...this.supply.flags, reinforcements: JSON.stringify(this.supply.state) };
  }

  getState() {
    return {
      turn: this.turn,
      activePlayer: this.activePlayer,
      commandPoints: this.commandPoints,
      flamerFuel: this.flamerFuel,
    };
  }

  private evaluateVictoryConditions(): { winner: 'marine' | 'alien'; reason: string } | null {
    const tokens = this.board.tokens;
    const marines = tokens.filter((t) => isMarine(t));
    const eliminated = !tokens.some(t => isBlip(t) || t.type === 'alien') &&
      !this.supply.units.length && !this.supply.possible;
    const objectiveCells = tokens
      .filter((t) => t.type === 'objective_flame')
      .flatMap((t) => t.cells);
    const objectiveOnFire = objectiveCells.some((cell) =>
      tokens.some(
        (tok) => tok.type === 'flame' && tok.cells.some((c) => sameCoord(c, cell)),
      ),
    );
    if (objectiveOnFire) {
      return { winner: 'marine', reason: 'Objective ignited by flames' };
    }

    if (!marines.length) return { winner: 'alien', reason: 'All marines have been eliminated' };
    const elimination = eliminated ? { winner: 'marine' as const, reason: 'No aliens or reinforcements remain' } : null;
    if (!objectiveCells.length) return elimination;

    const flamerMarine = marines.find((t) => t.type === 'marine_flame');
    if (!flamerMarine) {
      return { winner: 'alien', reason: 'Flamer marine destroyed' };
    }

    const flamerAmmoAttr = getFlamerAmmoRemaining(flamerMarine);
    const flamerAmmo =
      typeof flamerAmmoAttr === 'number' ? flamerAmmoAttr : this.flamerFuel;
    if (typeof flamerAmmo === 'number' && flamerAmmo <= 0) {
      return { winner: 'alien', reason: 'Flamer marine is out of fuel' };
    }

    return elimination;
  }

  outcome?: string;

  private checkVictory(): boolean {
    const result = this.evaluateVictoryConditions();
    if (!result) return false;
    const winner = result.winner === 'marine' ? 'Marine' : 'Alien';
    const color = result.winner === 'marine' ? GREEN : RED;
    this.outcome = winner + ' victory! ' + result.reason;
    this.onLog?.(this.outcome, color);
    return true;
  }

  private emitStatus(ap?: number, activePlayer = this.activePlayer) {
    this.onStatus?.({
      turn: this.turn,
      activePlayer,
      ap,
      commandPoints: this.commandPoints,
      flamerFuel: activePlayer === 1 ? this.flamerFuel : 0,
    });
  }

  private removeMarineStatusTokens(marine: TokenInstance): boolean {
    const coord = marine.cells[0];
    let removed = false;
    let removedOverwatch = false;
    this.board.tokens = this.board.tokens.filter((token) => {
      if (
        (token.type === 'guard' || token.type === 'overwatch') &&
        token.cells.some((c) => sameCoord(c, coord))
      ) {
        removed = true;
        if (token.type === 'overwatch') {
          removedOverwatch = true;
        }
        return false;
      }
      return true;
    });
    if (removedOverwatch) {
      this.overwatchHistory.delete(marine.instanceId);
    }
    return removed;
  }

  private explodeCannon(shooter: TokenInstance) {
    const origin = shooter.cells[0];
    const cells = new Set(getSegmentInfo(this.board, origin)?.cells.map(coordKey));
    this.onLog?.(`Cannon overheats and explodes at (${origin.x}, ${origin.y}). The gunner is killed.`);
    this.overwatchHistory.delete(shooter.instanceId);
    removeToken(this.board, shooter);
    for (const unit of this.board.tokens) {
      if (!isMarine(unit) && unit.type !== 'alien') continue;
      const cell = unit.cells[0];
      if (!cells.has(coordKey(cell))) continue;
      const [roll] = rollDice(1);
      this.onLog?.(`${unit.type} at (${cell.x}, ${cell.y}) rolls ${roll} against the blast (4+ kills): ${roll >= 4 ? 'killed' : 'survives'}.`);
      if (roll >= 4) {
        this.overwatchHistory.delete(unit.instanceId);
        removeToken(this.board, unit);
      }
    }
  }

  // Normal fire and overwatch use the same shot, ammo and malfunction rules.
  private resolveShot(shooter: TokenInstance, target: TokenInstance, sustained: boolean) {
    const cannon = shooter.type === 'marine_cannon';
    const threshold = (cannon ? 5 : 6) - (sustained ? 1 : 0);
    if (cannon) {
      const remaining = cannonAmmo(shooter) - 1;
      shooter.attrs = { ...shooter.attrs, cannonAmmo: remaining };
      this.onLog?.(`Cannon ammo remaining: ${remaining}`);
      if (!remaining) this.removeMarineStatusTokens(shooter);
    }
    this.onLog?.(sustained
      ? `Sustained fire bonus applies (needs ${threshold}+)`
      : `Needs ${threshold}+ on at least one die to hit`);
    const rolls = rollDice(cannon ? 3 : 2);
    this.onLog?.(`Rolls: ${formatRolls(rolls)}`);
    const hit = rolls.some(r => r >= threshold);
    if (!hit) {
      this.onLog?.('Shot misses');
    } else if (this.board.tokens.includes(target)) {
      this.onLog?.('Shot hits! Target destroyed');
      removeToken(this.board, target);
    } else {
      this.onLog?.('Target already destroyed by previous overwatch shot');
    }
    const matching = rolls.every(r => r === rolls[0]);
    const exploded = cannon && shooter.attrs?.cannonReloaded === true && matching;
    if (exploded) this.explodeCannon(shooter);
    return { hit, exploded, jammed: !cannon && matching };
  }

  private moveJamTokens(origin: Coord, destination: Coord): void {
    for (const token of this.board.tokens) {
      if (
        token.type === 'jam' &&
        token.cells.some((c) => sameCoord(c, origin))
      ) {
        moveToken(token, destination);
      }
    }
  }

  validate(state: BoardState): void {
    const hasMarine = state.tokens.some((t) => isMarine(t));
    if (!hasMarine) {
      throw new Error('No marines on board');
    }
  }

  async runGame(p1: Player, p2: Player): Promise<void> {
    let currentPlayer: Player = this.activePlayer === 1 ? p1 : p2;
    let currentSide: 'marine' | 'alien' = this.activePlayer === 1 ? 'marine' : 'alien';
    let active: TokenInstance | null = null;
    let apRemaining = 0;
    const position = (cell: Coord) => `(${cell.x}, ${cell.y})`;
    const spendAP = (actor: TokenInstance, cost: number, description: string) => {
      apRemaining -= cost;
      const name = isBlip(actor) ? 'blip' : actor.type;
      this.onLog?.(
        `${name} at ${position(actor.cells[0])} ${description} (${cost} AP, ${apRemaining} AP remaining).`,
      );
    };
    let lastMove = false;
    let lastAction: 'move' | 'turn' | 'shoot' | null = null;
    let lastShotTargetId: string | null = null;
    let lastTurnWasFree = false;
    const clearMarineStatusTokens = () => {
      let removed = false;
      const removedOverwatch = new Set<string>();
      this.board.tokens = this.board.tokens.filter((t) => {
        if (t.type === 'overwatch') {
          removed = true;
          removedOverwatch.add(coordKey(t.cells[0]));
          return false;
        }
        if (t.type === 'guard' || t.type === 'jam' || t.type === 'flame') {
          removed = true;
          return false;
        }
        return true;
      });
      if (removedOverwatch.size > 0) {
        for (const marine of this.board.tokens.filter((t) => isMarine(t))) {
          if (removedOverwatch.has(coordKey(marine.cells[0]))) {
            this.overwatchHistory.delete(marine.instanceId);
          }
        }
      }
      return removed;
    };
    const checkInvoluntaryReveals = async () => {
      while (true) {
        const marines = this.board.tokens.filter((t) => isMarine(t));
        const blips = this.board.tokens.filter((t) => isBlip(t));
        const target = blips.find((b) =>
          marines.some((m) => marineHasLineOfSight(this.board, m, b.cells[0])),
        );
        if (!target) break;
        const blipType = target.type;
        const existingAliens = this.supply.alienCount;
        const maxTotal = Math.min(
          blipType === 'blip_1'
            ? 1
            : blipType === 'blip_2'
            ? 2
            : 3,
          22 - existingAliens,
        );
        if (maxTotal <= 0) {
          removeToken(this.board, target);
          this.onChange?.(this.board);
          continue;
        }
        target.type = 'alien';
        const origin = { ...target.cells[0] };
        const hadDeact = hasDeactivatedToken(this.board, origin);
        this.onChange?.(this.board);
        this.emitStatus(undefined, 2);
        const initialDeployCells = getDeployCells(this.board, origin, true);
        const totalAliensText =
          maxTotal <= 0
            ? 'no aliens'
            : maxTotal === 1
            ? '1 alien'
            : `${maxTotal} aliens`;
        const availableCellsText = `${initialDeployCells.length} deployment cell${
          initialDeployCells.length === 1 ? '' : 's'
        } available`;
        const revealSuffix = maxTotal <= 0 ? '' : ' (including the revealed alien)';
        this.onLog?.(
          `Forced reveal will place ${totalAliensText}${revealSuffix} with ${availableCellsText}`,
        );
        let remaining = maxTotal - 1;
        let current: TokenInstance = target;
        let firstOrientation = true;
        while (true) {
          const deployCells = remaining > 0 ? getDeployCells(this.board, origin, true) : [];
          const extras: Choice[] = [];
          if (deployCells.length > 0 && remaining > 0) {
            extras.push(
              ...deployCells.map((c) => ({
                type: 'action' as const,
                action: 'deploy' as const,
                coord: c,
                apCost: 0,
                apRemaining: 0,
              })),
            );
          }
          if (remaining === 0 || deployCells.length === 0) {
            extras.push({
              type: 'action' as const,
              action: 'done' as const,
              apCost: 0,
              apRemaining: 0,
            });
          }
          if (firstOrientation) {
            this.onLog?.('Blip revealed as alien; choose its orientation');
          } else {
            this.onLog?.('Blip reveals additional alien; choose its orientation');
          }
          this.onLog?.(extras.some(o => o.action === 'deploy')
            ? 'Orient the alien, then deploy the next alien.'
            : 'Orient the alien, then choose Confirm Facing (N).');
          const choice = await chooseFacing(
            p2,
            current,
            extras,
            this.board,
            this.onChange?.bind(this),
            0,
            this.onLog,
          );
          if (choice.action === 'deploy' && choice.coord) {
            const chosenCoord = deployCells.find((c) => sameCoord(c, choice.coord!));
            if (!chosenCoord) {
              continue;
            }
            const newAlien: TokenInstance = {
              instanceId: `alien-${this.nextAlienId++}`,
              type: 'alien',
              rot: current.rot,
              cells: [{ ...chosenCoord }],
            };
            this.board.tokens.push(newAlien);
            if (hadDeact) {
              this.board.tokens.push({
                instanceId: `deactivated-${this.nextDeactId++}`,
                type: 'deactivated',
                rot: 0,
                cells: [{ ...chosenCoord }],
              });
            }
            this.onChange?.(this.board);
            this.emitStatus(undefined, 2);
            current = newAlien;
            remaining--;
            firstOrientation = false;
            continue;
          }
          break;
        }
      }
    };
    const supply = this.supply;
    const startAlienTurn = async () => {
      if (!this.alienTurnStarted) supply.state.drawsLeft = this.turn === 1 ? 4 : 2;
      this.alienTurnStarted = true;
      this.emitStatus(undefined, 2);
      while (supply.state.drawsLeft > 0 && supply.possible) {
        const type = supply.peek();
        const direct = supply.flags.no_lurk;
        const entries = supply.entries.filter(e => direct
          ? canEnter(this.board, e, type, true)
          : supply.at(e.instanceId).filter(isBlip).length < 3);
        if (entries.length) {
          const choice = await p2.choose(entries.map(e => ({
            type: 'action', action: 'deploy', coord: e.cells[0], apCost: direct ? 1 : 0,
            privateMessage: `Blip ${type.slice(-1)} · ${direct ? 'Enter now' : 'Choose a reserve'} · ${supply.state.drawsLeft} left including this draw`,
          })));
          const entry = entries.find(e => choice.coord && sameCoord(e.cells[0], choice.coord));
          if (!entry) continue;
          const unit = { instanceId: `blip-${this.nextBlipId++}`, type, rot: entry.rot, cells: [] };
          if (direct) {
            this.board.tokens.push({ ...unit, cells: [{ ...entry.cells[0] }], attrs: { enteredTurn: this.turn } });
          } else {
            supply.units.push({ ...unit, entryId: entry.instanceId, arrivalTurn: this.turn });
          }
          this.onLog?.(direct
            ? `A blip enters play at ${position(entry.cells[0])} (1 AP, 5 AP remaining).`
            : `A blip joins the reserve at ${position(entry.cells[0])}.`);
        } else {
          this.onLog?.('No legal placement. Reinforcement discarded.');
        }
        supply.state.stack.pop();
        supply.state.drawsLeft--;
        this.onChange?.(this.board);
      }
      supply.state.drawsLeft = 0;
    };
    const startMarineTurn = async () => {
      const removed = clearMarineStatusTokens();
      if (removed) {
        this.onChange?.(this.board);
        await checkInvoluntaryReveals();
      }
      if (!this.marineTurnStarted) {
        this.commandPoints = 0;
        const roll = rollDice(1);
        let result = roll[0];
        this.onLog?.(`Marine command point roll: ${formatRolls(roll)}`);
        const hasLeader = this.board.tokens.some(
          (t) =>
            isMarine(t) &&
            (t.type === 'marine_sword' || t.type === 'marine_hammer'),
        );
        if (hasLeader) {
          this.onLog?.(
            'A sword or hammer marine is present. The marine player may reroll the command point die.',
          );
          const choice = await p1.choose([
            {
              type: 'action',
              action: 'reroll' as any,
              privateMessage: `Accept to keep ${result} command point${result === 1 ? '' : 's'}. A reroll replaces this roll, even if lower.`,
              apCost: 0,
              apRemaining: 0,
              commandPointsRemaining: result,
            },
            {
              type: 'action',
              action: 'accept' as any,
              apCost: 0,
              apRemaining: 0,
              commandPointsRemaining: result,
            },
          ]);
          const cAct = choice?.action as string | undefined;
          if (cAct === 'reroll') {
            this.onLog?.('Marine player rerolls command point die');
            const reroll = rollDice(1);
            result = reroll[0];
            this.onLog?.(
              `Command point reroll result: ${formatRolls(reroll)}`,
            );
          } else {
            this.onLog?.('Marine player accepts command point roll');
          }
        }
        this.commandPoints = result;
        this.marineTurnStarted = true;
        this.onLog?.(
          `Marine player receives ${result} command point${result === 1 ? '' : 's'}`,
        );
      }
      this.emitStatus(undefined, 1);
    };
    const resolveOverwatchShots = async (alien: TokenInstance) => {
      const targetCoord = { ...alien.cells[0] };
      const targetId = alien.instanceId;
      const marines = this.board.tokens.filter(
        (t) =>
          isMarine(t) &&
          canFireShots(t) &&
          hasTokenAt(this.board, 'overwatch', t.cells[0]),
      );
      const eligible = marines.filter(
        (marine) =>
          chebyshevDistance(marine.cells[0], targetCoord) <= 12 &&
          marineHasLineOfSight(this.board, marine, targetCoord, [alien]),
      );
      if (eligible.length === 0) {
        return this.board.tokens.some((t) => t.instanceId === targetId);
      }
      let boardChanged = false;
      let checkReveals = false;
      for (const marine of eligible) {
        // Another gunner's malfunction may have killed this watcher.
        if (!this.board.tokens.includes(marine)) continue;
        this.onLog?.(
          `${marine.type} on overwatch fires at ${alien.type} in (${targetCoord.x}, ${targetCoord.y})`,
        );
        await this.onOverwatch?.(marine.cells[0], targetCoord);
        const lastTarget = this.overwatchHistory.get(marine.instanceId);
        const sustained = lastTarget === targetId;
        const { hit, exploded, jammed } = this.resolveShot(marine, alien, sustained);
        boardChanged ||= hit || exploded || marine.type === 'marine_cannon';
        checkReveals ||= hit || exploded;
        if (this.onOverwatch) {
          if (boardChanged) this.onChange?.(this.board);
          const result = hit ? 'Hit' : 'Miss';
          await this.onOverwatch(marine.cells[0], targetCoord, exploded ? result + ' · Cannon explodes' : result);
        }
        if (exploded || !canFireShots(marine)) continue;
        const marineCoord = { ...marine.cells[0] };
        if (jammed) {
          this.onLog?.('Bolter jams! Overwatch token is replaced with jam token');
          this.board.tokens = this.board.tokens.filter(
            (t) =>
              !(
                (t.type === 'overwatch' || t.type === 'jam') &&
                t.cells.some((c) => sameCoord(c, marineCoord))
              ),
          );
          const jamToken: TokenInstance = {
            instanceId: `jam-${this.nextJamId++}`,
            type: 'jam',
            rot: 0,
            cells: [marineCoord],
          };
          this.board.tokens.push(jamToken);
          this.overwatchHistory.delete(marine.instanceId);
          boardChanged = true;
          if (this.commandPoints > 0) {
            this.onLog?.(
              'Marine player may spend 1 command point to immediately unjam the bolter',
            );
            const choice = await p1.choose([
              {
                type: 'action' as const,
                action: 'unjam' as any,
                apCost: 0,
                apRemaining: 0,
                commandPointsRemaining: this.commandPoints,
              },
              {
                type: 'action' as const,
                action: 'decline' as any,
                apCost: 0,
                apRemaining: 0,
                commandPointsRemaining: this.commandPoints,
              },
            ]);
            const decision = (choice?.action as string) || '';
            if (decision === 'unjam') {
              this.commandPoints -= 1;
              this.board.tokens = this.board.tokens.filter(
                (t) => t.instanceId !== jamToken.instanceId,
              );
              this.board.tokens.push({
                instanceId: `overwatch-${this.nextOverwatchId++}`,
                type: 'overwatch',
                rot: 0,
                cells: [marineCoord],
              });
              this.overwatchHistory.set(marine.instanceId, null);
              this.onLog?.(
                `Marine spends a command point to unjam (remaining command points: ${this.commandPoints})`,
              );
              this.emitStatus(undefined, 1);
            }
          } else {
            this.onLog?.('Marine player has no command points to unjam');
          }
        } else {
          this.overwatchHistory.set(marine.instanceId, targetId);
        }
      }
      if (boardChanged) {
        this.onChange?.(this.board);
      }
      if (checkReveals) {
        await checkInvoluntaryReveals();
      }
      return this.board.tokens.some((t) => t.instanceId === targetId);
    };
    const afterAlienAction = async () => {
      if (currentSide === 'alien' && active && active.type === 'alien') {
        const alive = await resolveOverwatchShots(active);
        if (!alive) {
          active = null;
          apRemaining = 0;
          lastMove = false;
          lastAction = null;
          lastShotTargetId = null;
          lastTurnWasFree = false;
          this.emitStatus(apRemaining);
        }
      }
    };
    const performMarineDeployment = async () => {
      if (this.marineDeploymentDone) return;
      const starts = this.board.tokens.filter(t => /^start_marine_[1-4]$/.test(t.type));
      const drops = new Map(this.board.tokens
        .filter(t => /^drop_marine_[1-4]$/.test(t.type))
        .map(t => [coordKey(t.cells[0]), t.type.slice(-1)] as const));
      const waiting = new Map<TokenInstance, string>();
      for (const marine of this.board.tokens.filter(isMarine)) {
        const squad = drops.get(coordKey(marine.cells[0]));
        if (squad) waiting.set(marine, squad);
      }
      const dispersed = new Set([...waiting.keys()].filter(m =>
        !starts.some(start => start.type === 'start_marine_' + waiting.get(m))));
      const pick = async (player: Player, action: 'activate' | 'move', coords: Coord[]) => {
        const choice = await player.choose(coords.sort(compareCoords).map(coord => ({
          type: 'action', action, coord: { ...coord }, apCost: 0, apRemaining: 0,
          commandPointsRemaining: this.commandPoints,
        })));
        return choice.coord;
      };
      if (waiting.size) this.onLog?.('Marine deployment phase begins');
      let side = 1;
      while (waiting.size) {
        const free = starts.filter(start => !this.board.tokens.some(t =>
          isUnit(t) && sameCoord(t.cells[0], start.cells[0])));
        const matches = (m: TokenInstance) =>
          free.filter(t => t.type === 'start_marine_' + waiting.get(m));
        const standard = [...waiting.keys()].filter(m => matches(m).length);
        const scatter = standard.length === 0;
        if (scatter && !dispersed.size) break;
        const spaces = scatter ? dispersedSpaces(this.board, waiting) : [];
        if (scatter && !spaces.length) {
          this.board.tokens = this.board.tokens.filter(t => !dispersed.has(t));
          this.onLog?.(`No rooms available. Forfeiting ${dispersed.size} undeployed marines.`);
          this.onChange?.(this.board);
          break;
        }
        const player = side === 1 ? p1 : p2;
        this.emitStatus(undefined, side);
        if (scatter) this.onLog?.(`${side === 1 ? 'Marine' : 'Alien'} player: choose a marine and a room cell.`);
        const eligible = scatter ? [...dispersed] : standard;
        const source = await pick(player, 'activate', eligible.map(m => m.cells[0]));
        const marine = source && eligible.find(m => sameCoord(m.cells[0], source));
        if (!marine) continue;
        const spots = matches(marine);
        const destinations = scatter ? spaces : spots.map(t => t.cells[0]);
        const target = await pick(player, 'move', destinations);
        if (!target || !destinations.some(c => sameCoord(c, target))) continue;
        marine.cells = [{ ...target }];
        waiting.delete(marine);
        dispersed.delete(marine);
        this.overwatchHistory.delete(marine.instanceId);
        this.board.tokens = this.board.tokens.filter(t =>
          !(t.type === 'deactivated' && t.cells.some(c => sameCoord(c, target))));
        if (scatter) {
          this.onChange?.(this.board);
          this.onLog?.('Turn the marine freely, then choose Confirm Facing (N).');
          await chooseFacing(player, marine, [
            { type: 'action', action: 'done', apCost: 0, apRemaining: 0 },
          ], this.board, this.onChange);
          side = 3 - side;
        } else {
          marine.rot = spots.find(t => sameCoord(t.cells[0], target))!.rot;
        }
        this.onChange?.(this.board);
        this.onLog?.(`${marine.type} deploys to (${target.x}, ${target.y}) facing ${marine.rot}°`);
        await checkInvoluntaryReveals();
      }
      this.emitStatus(undefined, 1);
      this.marineDeploymentDone = true;
      this.onLog?.('Marine deployment phase complete');
    };
    if (this.activePlayer === 1) {
      await performMarineDeployment();
      if (this.checkVictory()) return;
      await startMarineTurn();
    } else {
      await startAlienTurn();
    }
    this.emitStatus();
    this.onLog?.(`Player ${this.activePlayer} begins turn ${this.turn}`);
    let lurking = supply.units.find(u => u.instanceId === supply.state.activeId);
    active = this.board.tokens.find(t => t.instanceId === supply.state.activeId) ?? null;
    apRemaining = supply.state.remainingAP ?? 0;
    if (active || lurking) this.emitStatus(lurking ? 6 : apRemaining);
    const orientReserves = async () => {
      const queue = supply.state.orienting;
      while (queue?.length) {
        const alien = supply.units.find(u => u.instanceId === queue[0]);
        if (alien) await chooseFacing(p2, alien, [
          { type: 'action', action: 'done', unitId: alien.instanceId },
        ], this.board, this.onChange, 0, this.onLog);
        queue.shift();
      }
    };
    await orientReserves();
    let pending: Choice | undefined;
    const reserveChoices = (): Choice[] => supply.units
      .filter(u => !u.deactivated && u !== lurking)
      .map(u => ({ type: 'action', action: 'activate', unitId: u.instanceId, apRemaining: 6 }));
    const startingAp = (t: TokenInstance) =>
      isBlip(t) && t.attrs?.enteredTurn === this.turn ? 5 : initialAp(t);
    mainLoop: while (true) {
      const tokens = this.board.tokens.filter((t) =>
        currentSide === 'marine' ? isMarine(t) : t.type === 'alien' || isBlip(t),
      );
      if (this.checkVictory()) return;
      if (!active || !tokens.includes(active) || hasDeactivatedToken(this.board, active.cells[0])) {
        active = null;
        apRemaining = 0;
        lastMove = false;
        lastAction = null;
        lastShotTargetId = null;
        lastTurnWasFree = false;
      }

      const availableTokens = tokens.filter((t) => {
        const hasDeact = hasDeactivatedToken(this.board, t.cells[0]);
        if (!hasDeact) {
          return true;
        }
        if (currentSide === 'marine' && isMarine(t)) {
          return this.commandPoints > 0;
        }
        return false;
      });

      const actionChoices: Choice[] = [
        { type: 'action', action: 'pass', activeCoord: active?.cells[0], apCost: 0, apRemaining: lurking ? 6 : apRemaining },
      ];
      if (active) {
        const moves = getMoveOptions(this.board, active);
        for (const mv of moves) {
          if (apRemaining >= mv.cost) {
            actionChoices.push({
              type: 'action',
              action: 'move',
              coord: mv.coord,
              apCost: mv.cost,
              apRemaining,
            });
          }
        }
        for (const cell of forwardAndDiagonalCells(
          active.cells[0],
          active.rot as Rotation,
        )) {
          const doorToken = this.board.tokens.find((t) =>
            t.cells.some((c) => sameCoord(c, cell)) &&
            (t.type === 'door' || t.type === 'dooropen'),
          );
          if (doorToken) {
            if (
              doorToken.type === 'dooropen' &&
              this.board.tokens.some(
                (t) =>
                  t !== doorToken &&
                  t.cells.some((c) => sameCoord(c, cell)) &&
                  isUnit(t),
              )
            ) {
              // blocked open door, cannot close
            } else if (apRemaining >= 1) {
              actionChoices.push({
                type: 'action',
                action: 'door',
                coord: cell,
                apCost: 1,
                apRemaining,
              });
            }
          }
        }
        const front = forwardCell(active.cells[0], active.rot as Rotation);
        const targetToken = getAssaultTarget(this.board, front, active);
        if (
          targetToken &&
          apRemaining >= 1 &&
          ((isMarine(active) &&
            (targetToken.type === 'alien' ||
              targetToken.type === 'door' ||
              targetToken.type === 'dooropen')) ||
            (active.type === 'alien' &&
              (isMarine(targetToken) ||
                targetToken.type === 'door' ||
                targetToken.type === 'dooropen')))
        ) {
          actionChoices.push({
            type: 'action',
            action: 'assault' as any,
            coord: front,
            apCost: 1,
            apRemaining,
          });
        }
        const tCost = getTurnCost(active, lastMove, lastAction, lastTurnWasFree);
        if (apRemaining >= tCost) {
          actionChoices.push({
            type: 'action',
            action: 'turnLeft',
            coord: active.cells[0],
            apCost: tCost,
            apRemaining,
          });
          actionChoices.push({
            type: 'action',
            action: 'turnRight',
            coord: active.cells[0],
            apCost: tCost,
            apRemaining,
          });
        }
        if (isMarine(active)) {
          if (this.commandPoints > 0) {
            actionChoices.push({
              type: 'action',
              action: 'command',
              apCost: 0,
              apRemaining,
              commandPointsRemaining: this.commandPoints,
            });
          }
          const weapon = getMarineWeapon(active.type);
          if (canReload(active, apRemaining)) {
            actionChoices.push({ type: 'action', action: 'reload', apCost: RELOAD_COST, apRemaining });
          }
          if (canFireShots(active)) {
            const shotCost = lastAction === 'move' || lastAction === 'turn' ? 0 : 1;
            if (apRemaining >= shotCost) {
              const targets = getShootTargets(this.board, active);
              for (const target of targets) {
                actionChoices.push({
                  type: 'action',
                  action: 'shoot',
                  coord: target.cells[0],
                  apCost: shotCost,
                  apRemaining,
                });
              }
            }
            if (apRemaining >= 2) {
              actionChoices.push({
                type: 'action',
                action: 'overwatch',
                apCost: 2,
                apRemaining,
              });
            }
          } else if (weapon === 'flamer') {
            if (apRemaining >= 2 && this.flamerFuel > 0) {
              const targets = getFlamerTargets(this.board, active);
              for (const target of targets) {
                actionChoices.push({
                  type: 'action',
                  action: 'shoot',
                  coord: target.coord,
                  apCost: 2,
                  apRemaining,
                  flamerFuelRemaining: this.flamerFuel,
                });
              }
            }
          }
        }
        if (isMarine(active) && apRemaining >= 2) {
          actionChoices.push({
            type: 'action',
            action: 'guard',
            apCost: 2,
            apRemaining,
          });
        }
      if (
        isBlip(active) &&
        apRemaining >= 6 &&
        supply.alienCount < 22
      ) {
          actionChoices.push({
            type: 'action',
            action: 'reveal',
            apCost: 6,
            apRemaining,
          });
        }
        for (const t of availableTokens) {
          if (t !== active) {
            const startAp =
              currentSide === 'marine' &&
              isMarine(t) &&
              hasDeactivatedToken(this.board, t.cells[0])
                ? 0
                : startingAp(t);
            actionChoices.push({
              type: 'action',
              action: 'activate',
              coord: t.cells[0],
              apCost: 0,
              apRemaining: startAp,
            });
          }
        }
      } else {
        for (const t of availableTokens) {
          const startAp =
            currentSide === 'marine' &&
            isMarine(t) &&
            hasDeactivatedToken(this.board, t.cells[0])
              ? 0
              : startingAp(t);
          actionChoices.push({
            type: 'action',
            action: 'activate',
            coord: t.cells[0],
            apCost: 0,
            apRemaining: startAp,
          });
        }
      }

      if (currentSide === 'marine') {
        for (const opt of actionChoices) {
          opt.commandPointsRemaining = this.commandPoints;
        }
      }

      if (currentSide === 'alien') {
        actionChoices[0].unitId = lurking?.instanceId;
        if (active && isBlip(active)) actionChoices[0].privateMessage = 'Active blip · ' + active.type.slice(-1);
        actionChoices.push(...reserveChoices());
        if (lurking) {
          const gate = supply.entries.find(t => t.instanceId === lurking?.entryId);
          if (gate && canEnter(this.board, gate, lurking.type, lurking.arrivalTurn === this.turn)) {
            actionChoices.push({ type: 'action', action: 'entry', coord: gate.cells[0],
              unitId: lurking.instanceId, apCost: 1, apRemaining: 6 });
          }
          if (isBlip(lurking)) actionChoices.push({ type: 'action', action: 'reveal',
            unitId: lurking.instanceId, apCost: 6, apRemaining: 6 });
        }
      }
      supply.state.activeId = lurking?.instanceId ?? active?.instanceId;
      supply.state.remainingAP = lurking ? 6 : apRemaining;
      const action: Choice = pending ?? (!lurking && !active && actionChoices.length === 1
        ? actionChoices[0] : await currentPlayer.choose(actionChoices));
      pending = undefined;
      if (lurking && action.action === 'entry') {
        const destination = actionChoices.find(o => o.action === 'entry')?.coord;
        if (!destination) continue;
        const { entryId, arrivalTurn, deactivated, ...unit } = lurking;
        supply.remove(lurking);
        lurking = undefined;
        active = { ...unit, cells: [{ ...destination }] };
        this.board.tokens.push(active);
        apRemaining = 5;
        lastMove = false;
        lastAction = null;
        lastTurnWasFree = false;
        this.onChange?.(this.board);
        this.emitStatus(apRemaining);
        this.onLog?.(`${isBlip(active) ? 'Blip' : 'Alien'} enters play at ${position(destination)} (1 AP, 5 AP remaining).`);
        await afterAlienAction();
        continue;
      }
      if (lurking && action.action === 'reveal') {
        const entryId: string = lurking.entryId;
        const value = Number(lurking.type.slice(-1));
        const count = Math.max(0, Math.min(value, 22 - supply.alienCount,
          3 - supply.at(entryId).filter(t => t.type === 'alien').length));
        if (count < value) {
          const privateMessage = 'Place ' + count + ' and forfeit ' + (value - count) + ' alien(s)?';
          const decision = await p2.choose([
            { type: 'action', action: 'cancel', privateMessage },
            { type: 'action', action: 'confirm', privateMessage },
          ]);
          if (decision.action !== 'confirm') continue;
        }
        this.onLog?.(`Lurking blip reveals ${count} alien(s) in reserve (6 AP, 0 AP remaining).`);
        const rot = lurking.rot;
        supply.remove(lurking);
        lurking = undefined;
        apRemaining = 0;
        this.emitStatus();
        supply.state.activeId = undefined;
        supply.state.orienting = [];
        for (let i = 0; i < count; i++) {
          const alien: ReserveUnit = { instanceId: 'alien-' + this.nextAlienId++, type: 'alien',
            entryId, cells: [], arrivalTurn: this.turn, rot };
          supply.units.push(alien);
          supply.state.orienting.push(alien.instanceId);
        }
        this.onChange?.(this.board);
        await orientReserves();
        continue;
      }
      const actionType = action.action as string;
      const statusTokensRemoved =
        active && isMarine(active) && actionType !== 'unjam'
          ? this.removeMarineStatusTokens(active)
          : false;
      if (statusTokensRemoved) {
        this.onChange?.(this.board);
      }
      switch (actionType) {
        case 'move':
          if (active && action.coord && typeof action.apCost === 'number') {
            const fromCoord = { ...active.cells[0] };
            const originHasFlame = hasFlameToken(this.board, fromCoord);
            const targetHasFlame = hasFlameToken(this.board, action.coord);
            if (!originHasFlame && targetHasFlame) {
              this.onLog?.('Cannot move into flames from a safe cell');
              break;
            }
            spendAP(active, action.apCost, `moves to ${position(action.coord)}`);
            let destroyedByFlames = false;
            if (originHasFlame && targetHasFlame) {
              this.onLog?.(
                `${isBlip(active) ? 'blip' : active.type} attempts to move through flames; needs 1 to survive`,
              );
              const roll = rollDice(1);
              this.onLog?.(`Roll: ${formatRolls(roll)}`);
              if (roll[0] >= 2) {
                this.onLog?.(`${isBlip(active) ? 'blip' : active.type} is destroyed moving through flames`);
                if (isMarine(active)) {
                  this.overwatchHistory.delete(active.instanceId);
                }
                removeToken(this.board, active);
                destroyedByFlames = true;
              } else {
                this.onLog?.(`${isBlip(active) ? 'blip' : active.type} survives the flames`);
              }
            }
            if (!destroyedByFlames) {
              moveToken(active, action.coord);
              this.moveJamTokens(fromCoord, action.coord);
              lastMove = true;
              lastAction = 'move';
              lastShotTargetId = null;
              lastTurnWasFree = false;
            } else {
              active = null;
              apRemaining = 0;
              lastMove = false;
              lastAction = null;
              lastShotTargetId = null;
              lastTurnWasFree = false;
            }
            this.onChange?.(this.board);
            await checkInvoluntaryReveals();
            this.emitStatus(apRemaining);
            if (!destroyedByFlames) {
              await afterAlienAction();
            }
          }
          break;
        case 'turnLeft':
          if (active && typeof action.apCost === 'number') {
            active.rot = (((active.rot + 270) % 360) as Rotation);
            spendAP(active, action.apCost, `turns left`);
            lastMove = false;
            lastAction = 'turn';
            lastShotTargetId = null;
            lastTurnWasFree = action.apCost === 0;
            this.onChange?.(this.board);
            await checkInvoluntaryReveals();
            this.emitStatus(apRemaining);
            await afterAlienAction();
          }
          break;
        case 'turnRight':
          if (active && typeof action.apCost === 'number') {
            active.rot = (((active.rot + 90) % 360) as Rotation);
            spendAP(active, action.apCost, `turns right`);
            lastMove = false;
            lastAction = 'turn';
            lastShotTargetId = null;
            lastTurnWasFree = action.apCost === 0;
            this.onChange?.(this.board);
            await checkInvoluntaryReveals();
            this.emitStatus(apRemaining);
            await afterAlienAction();
          }
          break;
        case 'command':
          if (
            currentSide === 'marine' &&
            active &&
            isMarine(active) &&
            this.commandPoints > 0
          ) {
            this.commandPoints -= 1;
            apRemaining += 1;
            this.onLog?.(
              `Marine spends a command point for +1 AP (remaining command points: ${this.commandPoints})`,
            );
            lastTurnWasFree = false;
            this.emitStatus(apRemaining);
          }
          break;
        case 'reload':
          if (active && canReload(active, apRemaining)) {
            spendAP(active, RELOAD_COST, 'reloads the cannon');
            active.attrs = { ...active.attrs, cannonAmmo: CANNON_CAPACITY, cannonReloaded: true };
            lastMove = false;
            lastAction = null;
            lastShotTargetId = null;
            lastTurnWasFree = false;
            this.onChange?.(this.board);
            this.emitStatus(apRemaining);
          }
          break;
        case 'shoot':
          if (active && isMarine(active) && action.coord) {
            const targetCoord = action.coord;
            const weapon = getMarineWeapon(active.type);
            if (canFireShots(active)) {
              const previousAction = lastAction;
              const shotCost = previousAction === 'move' || previousAction === 'turn' ? 0 : 1;
              if (apRemaining >= shotCost) {
                const target = findShootTarget(this.board, targetCoord);
                if (target) {
                  const targetId = target.instanceId;
                  const sustained = previousAction === 'shoot' && lastShotTargetId === targetId;
                  spendAP(active, shotCost, `fires ${weapon} at ${target.type} in ${position(targetCoord)}`);
                  lastMove = false;
                  if (shotCost === 0) {
                    this.onLog?.('Shot is free immediately after moving or turning');
                  }
                  const { hit, exploded } = this.resolveShot(active, target, sustained);
                  if (exploded) {
                    active = null;
                    apRemaining = 0;
                  }
                  lastAction = exploded ? null : 'shoot';
                  lastShotTargetId = exploded ? null : targetId;
                  lastTurnWasFree = false;
                  if (hit || weapon === 'cannon') this.onChange?.(this.board);
                  if (hit || exploded) await checkInvoluntaryReveals();
                  this.emitStatus(apRemaining);
                }
              }
            } else if (weapon === 'flamer') {
              const flameCost = 2;
              if (apRemaining >= flameCost && this.flamerFuel > 0) {
                const targets = getFlamerTargets(this.board, active);
                const targetInfo = targets.find((t) => sameCoord(t.coord, targetCoord));
                if (targetInfo) {
                  spendAP(active, flameCost, `fires flamer at ${position(targetCoord)}`);
                  lastMove = false;
                  lastAction = 'shoot';
                  lastShotTargetId = null;
                  this.flamerFuel = Math.max(0, this.flamerFuel - 1);
                  if (!active.attrs) {
                    active.attrs = {};
                  }
                  (active.attrs as Record<string, unknown>).flamerAmmo = this.flamerFuel;
                  this.onLog?.(
                    `Flamer fuel remaining: ${this.flamerFuel}`,
                  );
                  const newFlameCells: Coord[] = [];
                  let boardChanged = false;
                  let removedTokens = false;
                  for (const cell of targetInfo.cells) {
                    const cellType = this.board.getCellType
                      ? this.board.getCellType(cell)
                      : 1;
                    if (cellType !== 1) continue;
                    if (hasTokenAt(this.board, 'door', cell)) continue;
                    if (!hasTokenAt(this.board, 'flame', cell)) {
                      const flameCoord = { ...cell };
                      this.board.tokens.push({
                        instanceId: `flame-${this.nextFlameId++}`,
                        type: 'flame',
                        rot: 0,
                        cells: [flameCoord],
                      });
                      newFlameCells.push(flameCoord);
                      boardChanged = true;
                    }
                  }
                  if (newFlameCells.some(c => hasTokenAt(this.board, 'objective_flame', c))) {
                    this.onChange?.(this.board);
                    this.checkVictory();
                    return;
                  }
                  for (const cell of newFlameCells) {
                    const victims = this.board.tokens.filter(
                      (t) =>
                        (isMarine(t) || t.type === 'alien' || isBlip(t)) &&
                        t.cells.some((c) => sameCoord(c, cell)),
                    );
                    for (const victim of victims) {
                      this.onLog?.(
                        `Flamer attack on ${isBlip(victim) ? 'blip' : victim.type} in (${cell.x}, ${cell.y}); needs 2+`,
                      );
                      const roll = rollDice(1);
                      this.onLog?.(`Roll: ${formatRolls(roll)}`);
                      if (roll[0] >= 2) {
                        this.onLog?.(`${isBlip(victim) ? 'blip' : victim.type} is destroyed by flames`);
                        if (isMarine(victim)) {
                          this.overwatchHistory.delete(victim.instanceId);
                        }
                        removeToken(this.board, victim);
                        boardChanged = true;
                        removedTokens = true;
                      } else {
                        this.onLog?.(`${isBlip(victim) ? 'blip' : victim.type} survives the flames`);
                      }
                    }
                  }
                  if (boardChanged) {
                    this.onChange?.(this.board);
                  }
                  if (removedTokens) {
                    await checkInvoluntaryReveals();
                  }
                    if (active && !this.board.tokens.includes(active)) {
                      active = null;
                      apRemaining = 0;
                      lastAction = null;
                      lastShotTargetId = null;
                      lastTurnWasFree = false;
                    }
                    lastTurnWasFree = false;
                    this.emitStatus(apRemaining);
                  }
                }
              }
            }
          break;
        case 'assault':
          if (active && action.coord && typeof action.apCost === 'number') {
            lastAction = null;
            lastShotTargetId = null;
            lastTurnWasFree = false;
            const target = getAssaultTarget(
              this.board,
              action.coord,
              active,
            );
            let assaultExecuted = false;
            if (target) {
              spendAP(active, action.apCost,
                `performs a close assault on ${target.type} at ${position(action.coord)}`);
              lastMove = false;
              assaultExecuted = true;
              if (target.type === 'door' || target.type === 'dooropen') {
                if (isMarine(active) && active.type === 'marine_chain') {
                  this.onLog?.('Chainfist marine destroys the door automatically');
                  removeToken(this.board, target);
                } else {
                  const dice = baseDice(active.type);
                  this.onLog?.(`${active.type} rolls ${dice} dice`);
                  const rolls = rollDice(dice);
                  this.onLog?.(`Rolls: ${formatRolls(rolls)}`);
                  if (rolls.some((r) => r === 6)) {
                    this.onLog?.('Door is destroyed');
                    removeToken(this.board, target);
                  } else {
                    this.onLog?.('Door holds');
                  }
                }
                this.onChange?.(this.board);
                await checkInvoluntaryReveals();
                this.emitStatus(apRemaining);
              } else if (
                (isMarine(active) && target.type === 'alien') ||
                (active.type === 'alien' && isMarine(target))
              ) {
                const attackerPlayer = currentPlayer;
                const defenderPlayer = currentPlayer === p1 ? p2 : p1;
                let marine: TokenInstance;
                let alien: TokenInstance;
                let marinePlayer: Player;
                const marineIsAttacker = isMarine(active);
                if (marineIsAttacker) {
                  marine = active;
                  alien = target;
                  marinePlayer = attackerPlayer;
                } else {
                  marine = target;
                  alien = active;
                  marinePlayer = defenderPlayer;
                }
                const marineFacing = sameCoord(
                  forwardCell(marine.cells[0], marine.rot as Rotation),
                  alien.cells[0],
                );
                let marineDice = baseDice(marine.type);
                let alienDice = baseDice(alien.type);
                if (marineFacing) {
                  if (marine.type === 'marine_hammer') {
                    alienDice--;
                    this.onLog?.('Shield reduces alien dice by 1');
                  }
                  if (marine.type === 'marine_claws') {
                    marineDice++;
                    this.onLog?.('Claws grant +1 marine die');
                  }
                }
                if (alienDice < 0) alienDice = 0;
                if (marineDice < 0) marineDice = 0;
                this.onLog?.(`Rolling ${marineDice} marine ${marineDice === 1 ? 'die' : 'dice'} vs ${alienDice} alien dice`);
                let marineRolls = rollDice(marineDice);
                let alienRolls = rollDice(alienDice);
                this.onLog?.(`Marine rolls: ${formatRolls(marineRolls)}`);
                this.onLog?.(`Alien rolls: ${formatRolls(alienRolls)}`);
                const applyModifiers = (dice: number[]) => {
                  const bonus = marine.type === 'marine_hammer' ? 2 :
                    ['marine_claws', 'marine_sword'].includes(marine.type) ? 1 : 0;
                  if (!marineFacing || !bonus) return dice;
                  const name = marine.type === 'marine_hammer' ? 'Hammer' :
                    marine.type === 'marine_claws' ? 'Claws' : 'Sword';
                  const modified = dice.map(r => r + bonus);
                  this.onLog?.(`${name} adds +${bonus} to marine rolls`);
                  this.onLog?.(`Modified marine rolls: ${formatRolls(modified)}`);
                  return modified;
                };
                marineRolls = applyModifiers(marineRolls);
                const evaluate = () => {
                  const m = Math.max(0, ...marineRolls);
                  const a = Math.max(0, ...alienRolls);
                  if (m === a) return 'tie';
                  return (m > a) === marineIsAttacker ? 'attacker' : 'defender';
                };
                const marineWon = () => evaluate() === (marineIsAttacker ? 'attacker' : 'defender');
                const marineHasGuard = hasTokenAt(this.board, 'guard', marine.cells[0]);
                const requestReroll = async (ability: string, dice: string) => {
                  const result = evaluate() === 'tie' ? 'the assault is tied' : 'the marine is killed';
                  const scores = `Marine ${Math.max(0, ...marineRolls)} vs alien ${Math.max(0, ...alienRolls)}.`;
                  const prompt = `${scores} Without a reroll, ${result}. ${ability} can reroll ${dice}.`;
                  this.onLog?.(prompt);
                  const choice = await marinePlayer.choose([
                    { type: 'action', action: 'reroll' as any, privateMessage: prompt, apCost: 0, apRemaining },
                    { type: 'action', action: 'accept' as any, apCost: 0, apRemaining },
                  ]);
                  if (String(choice.action) === 'reroll') return true;
                  this.onLog?.(`${ability} accepts the current rolls. ${scores}`);
                  return false;
                };
                if (marineFacing && marine.type === 'marine_sword' && !marineWon() &&
                    alienRolls.length && await requestReroll('Parry', 'the highest alien die')) {
                  const old = alienRolls[0];
                  const replacement = rollDice(1)[0];
                  alienRolls[0] = replacement;
                  alienRolls.sort((a, b) => b - a);
                  this.onLog?.(`Parry rerolls the highest alien die from ${old} to ${replacement}.`);
                  this.onLog?.(`Alien rolls after reroll: ${formatRolls(alienRolls)}`);
                }
                if (marineFacing && marineHasGuard && !marineWon() &&
                    await requestReroll('Guard', 'all marine dice')) {
                  this.onLog?.('Guard rerolls all marine dice.');
                  marineRolls = rollDice(marineDice);
                  this.onLog?.(`Marine reroll: ${formatRolls(marineRolls)}`);
                  marineRolls = applyModifiers(marineRolls);
                }
                const outcome = evaluate();
                if (outcome === 'attacker') {
                  this.onLog?.('Attacker wins assault');
                  if (isMarine(target)) {
                    this.overwatchHistory.delete(target.instanceId);
                  }
                  removeToken(this.board, target);
                  this.onChange?.(this.board);
                  await checkInvoluntaryReveals();
                } else if (outcome === 'defender') {
                  this.onLog?.('Defender wins assault');
                  const defFacing = sameCoord(
                    forwardCell(target.cells[0], target.rot as Rotation),
                    active.cells[0],
                  );
                  if (defFacing) {
                    if (isMarine(active)) {
                      this.overwatchHistory.delete(active.instanceId);
                    }
                    removeToken(this.board, active);
                    active = null;
                    apRemaining = 0;
                    lastAction = null;
                    lastShotTargetId = null;
                    lastTurnWasFree = false;
                    this.onChange?.(this.board);
                    await checkInvoluntaryReveals();
                  } else {
                    this.onLog?.(
                      'Defender may turn to face attacker or accept the outcome',
                    );
                    const choice = await defenderPlayer.choose([
                      { type: 'action', action: 'turn' as any, apCost: 0, apRemaining },
                      { type: 'action', action: 'accept' as any, apCost: 0, apRemaining },
                    ]);
                    const dAct = choice.action as string;
                    if (dAct === 'turn') {
                      this.onLog?.('Defender turns to face attacker');
                      target.rot = rotationTowards(target.cells[0], active.cells[0]);
                      this.onChange?.(this.board);
                      await checkInvoluntaryReveals();
                    }
                  }
                } else {
                  this.onLog?.('Assault tied');
                  const defFacing = sameCoord(
                    forwardCell(target.cells[0], target.rot as Rotation),
                    active.cells[0],
                  );
                  if (!defFacing) {
                    this.onLog?.(
                      'Defender may turn to face attacker or accept the outcome',
                    );
                    const choice = await defenderPlayer.choose([
                      { type: 'action', action: 'turn' as any, apCost: 0, apRemaining },
                      { type: 'action', action: 'accept' as any, apCost: 0, apRemaining },
                    ]);
                    const dAct2 = choice.action as string;
                    if (dAct2 === 'turn') {
                      this.onLog?.('Defender turns to face attacker');
                      target.rot = rotationTowards(target.cells[0], active.cells[0]);
                      this.onChange?.(this.board);
                      await checkInvoluntaryReveals();
                    }
                  }
                }
                this.emitStatus(apRemaining);
              }
            }
            if (assaultExecuted) {
              await afterAlienAction();
            }
          }
          break;
        case 'overwatch':
          if (active && isMarine(active) && typeof action.apCost === 'number') {
            if (canFireShots(active)) {
              const coord = { ...active.cells[0] };
              spendAP(active, action.apCost, 'goes on overwatch');
              this.board.tokens = this.board.tokens.filter(
                (t) =>
                  !(
                    (t.type === 'guard' || t.type === 'overwatch') &&
                    t.cells.some((c) => sameCoord(c, coord))
                  ),
              );
              this.board.tokens.push({
                instanceId: `overwatch-${this.nextOverwatchId++}`,
                type: 'overwatch',
                rot: 0,
                cells: [coord],
              });
              this.overwatchHistory.set(active.instanceId, null);
              this.board.tokens.push({
                instanceId: `deactivated-${this.nextDeactId++}`,
                type: 'deactivated',
                rot: 0,
                cells: [coord],
              });
              active = null;
              apRemaining = 0;
              lastMove = false;
              lastAction = null;
              lastShotTargetId = null;
              lastTurnWasFree = false;
              this.onChange?.(this.board);
              this.emitStatus(apRemaining);
            }
          }
          break;
        case 'guard':
          if (active && isMarine(active) && typeof action.apCost === 'number') {
            const coord = { ...active.cells[0] };
            spendAP(active, action.apCost, 'goes on guard');
            this.board.tokens = this.board.tokens.filter(
              (t) => !(t.type === 'overwatch' && t.cells.some((c) => sameCoord(c, coord))),
            );
            this.overwatchHistory.delete(active.instanceId);
            this.board.tokens.push({
              instanceId: `guard-${this.nextGuardId++}`,
              type: 'guard',
              rot: 0,
              cells: [coord],
            });
            this.board.tokens.push({
              instanceId: `deactivated-${this.nextDeactId++}`,
              type: 'deactivated',
              rot: 0,
              cells: [coord],
            });
            active = null;
            apRemaining = 0;
            lastMove = false;
            lastAction = null;
            lastShotTargetId = null;
            lastTurnWasFree = false;
            this.onChange?.(this.board);
            this.emitStatus(apRemaining);
          }
          break;
        case 'reveal':
          if (active && isBlip(active) && typeof action.apCost === 'number') {
            lastAction = null;
            lastShotTargetId = null;
            lastTurnWasFree = false;
            spendAP(active, action.apCost, 'reveals itself');
            const blipType = active.type;
            const existingAliens = this.supply.alienCount;
            const maxTotal = Math.min(
              blipType === 'blip_1'
                ? 1
                : blipType === 'blip_2'
                ? 2
                : 3,
              22 - existingAliens,
            );
            active.type = 'alien';
            this.onChange?.(this.board);
            const origin = { ...active.cells[0] };
            const initialDeployCells = getDeployCells(this.board, origin);
            const totalAliensText =
              maxTotal <= 0
                ? 'no aliens'
                : maxTotal === 1
                ? '1 alien'
                : `${maxTotal} aliens`;
            const availableCellsText = `${initialDeployCells.length} deployment cell${
              initialDeployCells.length === 1 ? '' : 's'
            } available`;
            const revealSuffix = maxTotal <= 0 ? '' : ' (including the revealed alien)';
            this.onLog?.(
              `Reveal will place ${totalAliensText}${revealSuffix} with ${availableCellsText}`,
            );
            let remaining = maxTotal - 1;
            let current = active;
            while (true) {
              const deployCells =
                remaining > 0 ? getDeployCells(this.board, origin) : [];
              const extras: Choice[] = [];
              if (deployCells.length > 0 && remaining > 0) {
                extras.push(
                  ...deployCells.map((c) => ({
                    type: 'action' as const,
                    action: 'deploy' as const,
                    coord: c,
                    apCost: 0,
                    apRemaining,
                  })),
                );
              }
              if (remaining === 0 || deployCells.length === 0) {
                extras.push(...reserveChoices());
                // Allow direct activation or facing confirmation after the last placement.
                const avail = this.board.tokens.filter(
                  (t) =>
                    (currentSide === 'marine'
                      ? isMarine(t)
                      : t.type === 'alien' || isBlip(t)) &&
                    !hasDeactivatedToken(this.board, t.cells[0]),
                );
                for (const t of avail) {
                  extras.push({
                    type: 'action' as const,
                    action: 'activate' as const,
                    coord: t.cells[0],
                    apCost: 0,
                    apRemaining: startingAp(t),
                  });
                }
                extras.push({
                  type: 'action' as const,
                  action: 'done' as const,
                  apCost: 0,
                  apRemaining,
                });
              }
              this.onLog?.(
                extras.some(o => o.action === 'deploy')
                  ? 'Orient the alien, then deploy the next alien.'
                  : 'Orient the alien, then choose Confirm Facing (N) or select an ally.',
              );
              const choice = await chooseFacing(
                currentPlayer,
                current,
                extras,
                this.board,
                this.onChange?.bind(this),
                apRemaining,
                this.onLog,
              );
              if (choice.action === 'deploy' && choice.coord) {
                const newAlien = {
                  instanceId: `alien-${this.nextAlienId++}`,
                  type: 'alien',
                  rot: current.rot,
                  cells: [{ ...choice.coord }],
                };
                this.board.tokens.push(newAlien);
                this.onChange?.(this.board);
                current = newAlien;
                remaining--;
                continue;
              }
              if (choice.action === 'activate') {
                active = null;
                pending = choice;
                continue mainLoop;
              }
              break;
            }
            active = null;
            lastMove = false;
            lastAction = null;
            lastShotTargetId = null;
            lastTurnWasFree = false;
            this.emitStatus(apRemaining);
          }
          break;
        case 'activate': {
          const reserved = supply.units.find(u => u.instanceId === action.unitId && !u.deactivated);
          const target = reserved ?? tokens.find(
            (t) => action.coord && sameCoord(t.cells[0], action.coord),
          );
          if (target) {
            if (active) {
              const coord = active.cells[0];
              if (!hasDeactivatedToken(this.board, coord)) {
                this.board.tokens.push({
                  instanceId: `deactivated-${this.nextDeactId++}`,
                  type: 'deactivated',
                  rot: 0,
                  cells: [{ ...coord }],
                });
                this.onChange?.(this.board);
              }
            }
            if (lurking) lurking.deactivated = true;
            lurking = reserved;
            if (reserved) {
              this.onLog?.(`Player 2 activated a lurking ${isBlip(reserved) ? 'blip' : 'alien'}.`);
              active = null;
              this.emitStatus(6);
              this.onChange?.(this.board);
              break;
            }
            active = target;
            const hadDeact = hasDeactivatedToken(this.board, target.cells[0]);
            if (hadDeact && currentSide === 'marine' && isMarine(target)) {
              this.board.tokens = this.board.tokens.filter(
                (t) =>
                  !(
                    t.type === 'deactivated' &&
                    t.cells.some((c) => sameCoord(c, target.cells[0]))
                  ),
              );
              this.onChange?.(this.board);
            }
            apRemaining =
              hadDeact && currentSide === 'marine' && isMarine(target)
                ? 0
                : startingAp(target);
            lastMove = false;
            lastAction = null;
            lastShotTargetId = null;
            lastTurnWasFree = false;
            this.emitStatus(apRemaining);
            this.onLog?.(
              `Player ${this.activePlayer} activated ${isBlip(target) ? 'blip' : target.type} at (${target.cells[0].x}, ${target.cells[0].y})`,
            );
          }
          break;
        }
        case 'door': {
          const cell = action.coord;
          if (active && cell && typeof action.apCost === 'number') {
            const doorToken = this.board.tokens.find((t) =>
              t.cells.some((c) => sameCoord(c, cell)) &&
              (t.type === 'door' || t.type === 'dooropen'),
            );
            if (doorToken) {
              doorToken.type = doorToken.type === 'door' ? 'dooropen' : 'door';
              spendAP(active, action.apCost,
                `${doorToken.type === 'dooropen' ? 'opens' : 'closes'} the door at ${position(cell)}`);
              lastMove = false;
              lastAction = null;
              lastShotTargetId = null;
              lastTurnWasFree = false;
              this.onChange?.(this.board);
              await checkInvoluntaryReveals();
              this.emitStatus(apRemaining);
              await afterAlienAction();
            }
          }
          break;
        }
        case 'pass': {
          this.onLog?.(`Player ${this.activePlayer} ends their turn.`);
          supply.state.activeId = undefined;
          supply.state.remainingAP = undefined;
          lurking = undefined;
          for (const unit of supply.units) unit.deactivated = false;
          if (this.board.tokens.some((t) => t.type === 'deactivated')) {
            this.board.tokens = this.board.tokens.filter(
              (t) => t.type !== 'deactivated',
            );
            this.onChange?.(this.board);
          }
          if (this.checkVictory()) {
            return;
          }
          const wasMarine = this.activePlayer === 1;
          this.activePlayer = this.activePlayer === 1 ? 2 : 1;
          if (wasMarine) {
            this.marineTurnStarted = false;
            this.alienTurnStarted = false;
          }
          if (this.activePlayer === 1) {
            this.turn++;
            this.commandPoints = 0;
            this.marineTurnStarted = false;
            await startMarineTurn();
          } else {
            this.alienTurnStarted = false;
            await startAlienTurn();
          }
          currentPlayer = currentPlayer === p1 ? p2 : p1;
          currentSide = currentSide === 'marine' ? 'alien' : 'marine';
          active = null;
          apRemaining = 0;
          lastMove = false;
          lastAction = null;
          lastShotTargetId = null;
          lastTurnWasFree = false;
          this.emitStatus();
          this.onLog?.(`Player ${this.activePlayer} begins turn ${this.turn}`);
          break;
        }
      }
    }
  }
}

function sameCoord(a: Coord, b: Coord): boolean {
  return a.x === b.x && a.y === b.y;
}

function compareCoords(a: Coord, b: Coord): number {
  if (a.y !== b.y) return a.y - b.y;
  return a.x - b.x;
}

function isAdjacent(a: Coord, b: Coord): boolean {
  return Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1;
}

function forwardCell(cell: Coord, rot: Rotation): Coord {
  switch (rot) {
    case 0:
      return { x: cell.x, y: cell.y + 1 };
    case 90:
      return { x: cell.x - 1, y: cell.y };
    case 180:
      return { x: cell.x, y: cell.y - 1 };
    case 270:
      return { x: cell.x + 1, y: cell.y };
    default:
      return cell;
  }
}

function backwardCell(cell: Coord, rot: Rotation): Coord {
  return forwardCell(cell, ((rot + 180) % 360) as Rotation);
}

function canMoveTo(board: BoardState, target: Coord): boolean {
  const cellType = board.getCellType ? board.getCellType(target) : 1;
  if (cellType !== 1) return false;
  const occupied = board.tokens.some(
    (t) => blocksMovement(t) && t.cells.some((c) => sameCoord(c, target)),
  );
  return !occupied;
}

function moveToken(token: TokenInstance, target: Coord): void {
  const dx = target.x - token.cells[0].x;
  const dy = target.y - token.cells[0].y;
  token.cells = token.cells.map((c) => ({ x: c.x + dx, y: c.y + dy }));
}

function hasTokenAt(board: BoardState, type: string, coord: Coord): boolean {
  return board.tokens.some(
    (t) => t.type === type && t.cells.some((c) => sameCoord(c, coord)),
  );
}

function hasFlameToken(board: BoardState, coord: Coord): boolean {
  return hasTokenAt(board, 'flame', coord);
}

function getFlamerAmmoRemaining(token: TokenInstance): number | undefined {
  if (!token.attrs) return undefined;
  const attrs = token.attrs as Record<string, unknown>;
  const keys = ['flamerAmmo', 'flameAmmo', 'ammo', 'ammoRemaining'];
  for (const key of keys) {
    const value = attrs[key];
    if (typeof value === 'number') {
      return value;
    }
  }
  return undefined;
}

function coordKey(coord: Coord): string {
  return `${coord.x},${coord.y}`;
}

function coordFromKey(key: string): Coord {
  const [xStr, yStr] = key.split(',');
  return { x: Number(xStr), y: Number(yStr) };
}

function chebyshevDistance(a: Coord, b: Coord): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

interface FlamerTarget {
  coord: Coord;
  cells: Coord[];
  segmentId: string;
  distance: number;
}

function getFlamerTargets(board: BoardState, marine: TokenInstance): FlamerTarget[] {
  const origin = marine.cells[0];
  const segments = new Map<string, FlamerTarget>();
  for (let dx = -12; dx <= 12; dx++) {
    for (let dy = -12; dy <= 12; dy++) {
      const target = { x: origin.x + dx, y: origin.y + dy };
      const distance = chebyshevDistance(origin, target);
      if (distance > 12) continue;
      if (!isWithinBoard(board, target)) continue;
      const cellType = board.getCellType ? board.getCellType(target) : 1;
      if (cellType !== 1) continue;
      if (hasTokenAt(board, 'door', target)) continue;
      const ignore = board.tokens.filter(
        (t) => isUnit(t) && t.cells.some((c) => sameCoord(c, target)),
      );
      if (!marineHasLineOfSight(board, marine, target, ignore)) continue;
      const seg = getSegmentInfo(board, target);
      if (!seg) continue;
      const existing = segments.get(seg.id);
      if (
        !existing ||
        distance < existing.distance ||
        (distance === existing.distance &&
          (target.y < existing.coord.y ||
            (target.y === existing.coord.y && target.x < existing.coord.x)))
      ) {
        segments.set(seg.id, {
          coord: { ...target },
          cells: seg.cells.map((c) => ({ ...c })),
          segmentId: seg.id,
          distance,
        });
      }
    }
  }
  return Array.from(segments.values()).sort((a, b) => {
    if (a.distance !== b.distance) return a.distance - b.distance;
    if (a.coord.y !== b.coord.y) return a.coord.y - b.coord.y;
    return a.coord.x - b.coord.x;
  });
}

interface SegmentInfo {
  id: string;
  cells: Coord[];
}

function getSegmentInfo(board: BoardState, coord: Coord): SegmentInfo | null {
  const direct = (board as any).getCellsInSameSegment?.(coord);
  if (Array.isArray(direct) && direct.length > 0) {
    const cells = direct.map((c: Coord) => ({ ...c }));
    const id = direct
      .map((c: Coord) => coordKey(c))
      .sort()
      .join('|');
    return { id, cells };
  }
  const indices = getBoardIndices(board);
  if (indices) {
    const info = indices.segCells.get(coordKey(coord));
    if (info && info.instanceId !== 'base') {
      const cells: Coord[] = [];
      for (const [key, cellInfo] of indices.segCells.entries()) {
        if (cellInfo.instanceId === info.instanceId) {
          cells.push(coordFromKey(key));
        }
      }
      return { id: info.instanceId, cells };
    }
  }
  return { id: coordKey(coord), cells: [{ ...coord }] };
}

type BoardIndicesLike = {
  segCells: Map<string, { instanceId: string; cellType: number }>;
  tokenCells?: Map<string, string[]>;
};

function getBoardIndices(board: BoardState): BoardIndicesLike | null {
  if (!board) return null;
  const symbols = Object.getOwnPropertySymbols(board);
  for (const sym of symbols) {
    const value = (board as any)[sym];
    if (
      value &&
      typeof value === 'object' &&
      value.segCells instanceof Map &&
      value.tokenCells instanceof Map
    ) {
      return value as BoardIndicesLike;
    }
  }
  return null;
}

function isWithinBoard(board: BoardState, coord: Coord): boolean {
  return coord.x >= 0 && coord.y >= 0 && coord.x < board.size && coord.y < board.size;
}

function dispersedSpaces(board: BoardState, waiting: Map<TokenInstance, string>): Coord[] {
  const rooms = new Set(board.segments.filter(s => /room/i.test(s.type)).map(s => s.instanceId));
  const indices = getBoardIndices(board);
  if (!indices) throw new Error('Dispersed deployment requires the board segment index');
  for (const marine of board.tokens.filter(isMarine)) {
    if (waiting.has(marine)) continue;
    const cell = indices.segCells.get(coordKey(marine.cells[0]));
    if (cell) rooms.delete(cell.instanceId);
  }
  const spaces: Coord[] = [];
  for (const [key, cell] of indices.segCells) {
    if (!rooms.has(cell.instanceId) || cell.cellType !== 1) continue;
    const coord = coordFromKey(key);
    if (canMoveTo(board, coord) && !hasFlameToken(board, coord)) spaces.push(coord);
  }
  return spaces;
}

async function chooseFacing(
  player: Player,
  token: TokenInstance,
  extras: Choice[],
  board: BoardState,
  onChange?: (state: BoardState) => void,
  apRemaining = 0,
  onLog?: (message: string, color?: string) => void,
): Promise<Choice> {
  while (true) {
    const choice = await player.choose([
      ...extras,
      {
        type: 'action',
        action: 'turnLeft',
        coord: token.cells[0],
        unitId: token.cells.length ? undefined : token.instanceId,
        apCost: 0,
        apRemaining,
      },
      {
        type: 'action',
        action: 'turnRight',
        coord: token.cells[0],
        unitId: token.cells.length ? undefined : token.instanceId,
        apCost: 0,
        apRemaining,
      },
    ]);
    if (choice.action === 'turnLeft') {
      token.rot = (((token.rot + 270) % 360) as Rotation);
      onChange?.(board);
      continue;
    }
    if (choice.action === 'turnRight') {
      token.rot = (((token.rot + 90) % 360) as Rotation);
      onChange?.(board);
      continue;
    }
    const cell = token.cells[0];
    const location = cell ? `at (${cell.x}, ${cell.y})` : 'in reserve';
    onLog?.(`Revealed alien ${location} faces ${token.rot}°.`);
    return choice;
  }
}

export function getMoveOptions(board: BoardState, token: TokenInstance): { coord: Coord; cost: number }[] {
  const rot = token.rot as Rotation;
  const pos = token.cells[0];
  let res: { coord: Coord; cost: number }[] = [];
  const originHasFlame = hasFlameToken(board, pos);
  const considerMove = (coord: Coord, cost: number) => {
    if (!canMoveTo(board, coord)) return;
    if (!originHasFlame && hasFlameToken(board, coord)) return;
    res.push({ coord, cost });
  };
  const forward = forwardCell(pos, rot);
  const forwardLeft = leftCell(forward, rot);
  const forwardRight = rightCell(forward, rot);
  considerMove(forward, 1);
  considerMove(forwardLeft, 1);
  considerMove(forwardRight, 1);
  const backward = backwardCell(pos, rot);
  const backwardLeft = leftCell(backward, rot);
  const backwardRight = rightCell(backward, rot);
  if (isMarine(token)) {
    considerMove(backward, 2);
    considerMove(backwardLeft, 2);
    considerMove(backwardRight, 2);
  } else if (token.type === 'alien') {
    considerMove(backward, 2);
    considerMove(backwardLeft, 2);
    considerMove(backwardRight, 2);
  } else if (isBlip(token)) {
    considerMove(backward, 1);
    considerMove(backwardLeft, 1);
    considerMove(backwardRight, 1);
  }
  if (token.type === 'alien' || isBlip(token)) {
    const left = leftCell(pos, rot);
    considerMove(left, 1);
    const right = rightCell(pos, rot);
    considerMove(right, 1);
  }
  if (isBlip(token)) {
    const marines = board.tokens.filter((t) => isMarine(t));
    res = res.filter(
      (mv) =>
        !marines.some(
          (m) =>
            isAdjacent(m.cells[0], mv.coord) ||
            marineHasLineOfSight(board, m, mv.coord, [token]),
        ),
    );
  }
  return res;
}

export function canEnter(board: BoardState, entry: TokenInstance, type: string, fresh: boolean) {
  const dest = entry.cells[0];
  if (!canMoveTo(board, dest) || hasFlameToken(board, dest)) return false;
  if (type === 'alien') return true;
  return !board.tokens.some(m => {
    if (!isMarine(m)) return false;
    const from = m.cells[0];
    return chebyshevDistance(from, dest) <= 1 ||
      (fresh && Math.abs(from.x - dest.x) + Math.abs(from.y - dest.y) <= 6) ||
      marineHasLineOfSight(board, m, dest);
  });
}

function getDeployCells(
  board: BoardState,
  origin: Coord,
  allowVisible = false,
): Coord[] {
  const res: Coord[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (dx === 0 && dy === 0) continue;
      const c = { x: origin.x + dx, y: origin.y + dy };
      const cellType = board.getCellType ? board.getCellType(c) : 1;
      if (cellType !== 1) continue;
      if (
        board.tokens.some(
          (t) => blocksMovement(t) && t.cells.some((cc) => sameCoord(cc, c)),
        )
      )
        continue;
      if (!allowVisible) {
        const marines = board.tokens.filter((t) => isMarine(t));
        if (marines.some((m) => marineHasLineOfSight(board, m, c))) continue;
      }
      res.push(c);
    }
  }
  return res;
}

function initialAp(token: TokenInstance): number {
  if (isMarine(token)) return 4;
  if (token.type === 'alien' || isBlip(token)) return 6;
  return 0;
}

function getTurnCost(
  token: TokenInstance,
  lastMove: boolean,
  lastAction: 'move' | 'turn' | 'shoot' | null,
  lastTurnWasFree: boolean,
): number {
  if (isMarine(token)) return 1;
  if (token.type === 'alien') {
    if (lastMove) return 0;
    if (lastAction === 'turn' && !lastTurnWasFree) return 0;
    return 1;
  }
  if (isBlip(token)) return 0;
  return 1;
}

function forwardAndDiagonalCells(cell: Coord, rot: Rotation): Coord[] {
  const f = forwardCell(cell, rot);
  const fl = leftCell(f, rot);
  const fr = rightCell(f, rot);
  return [f, fl, fr];
}

function leftCell(cell: Coord, rot: Rotation): Coord {
  switch (rot) {
    case 0:
      return { x: cell.x - 1, y: cell.y };
    case 90:
      return { x: cell.x, y: cell.y - 1 };
    case 180:
      return { x: cell.x + 1, y: cell.y };
    case 270:
      return { x: cell.x, y: cell.y + 1 };
    default:
      return cell;
  }
}

function rightCell(cell: Coord, rot: Rotation): Coord {
  switch (rot) {
    case 0:
      return { x: cell.x + 1, y: cell.y };
    case 90:
      return { x: cell.x, y: cell.y + 1 };
    case 180:
      return { x: cell.x - 1, y: cell.y };
    case 270:
      return { x: cell.x, y: cell.y - 1 };
    default:
      return cell;
  }
}

function isBlip(t: { type: string }): boolean {
  return /^blip_[1-3]$/.test(t.type);
}

function isMarine(t: { type: string }): boolean {
  return t.type.startsWith('marine');
}

function isUnit(t: { type: string }): boolean {
  return isMarine(t) || t.type === 'alien' || isBlip(t);
}

function getMarineWeapon(type: string): 'bolter' | 'cannon' | 'flamer' | 'none' {
  switch (type) {
    case 'marine':
    case 'marine_chain':
    case 'marine_sword':
    case 'marine_axe':
      return 'bolter';
    case 'marine_flame':
      return 'flamer';
    case 'marine_cannon':
      return 'cannon';
    default:
      return 'none';
  }
}

function getShootTargets(board: BoardState, marine: TokenInstance): TokenInstance[] {
  return board.tokens.filter(
    (t) =>
      (t.type === 'alien' || t.type === 'door') &&
      marineHasLineOfSight(board, marine, t.cells[0], [t]),
  );
}

function findShootTarget(board: BoardState, coord: Coord): TokenInstance | undefined {
  return board.tokens.find(
    (t) =>
      (t.type === 'alien' || t.type === 'door') &&
      t.cells.some((c) => sameCoord(c, coord)),
  );
}

function getAssaultTarget(
  board: BoardState,
  coord: Coord,
  active: TokenInstance,
): TokenInstance | undefined {
  const tokensAt = board.tokens.filter((t) =>
    t.cells.some((c) => sameCoord(c, coord)),
  );
  const enemy = isMarine(active)
    ? tokensAt.find((t) => t.type === 'alien')
    : active.type === 'alien'
    ? tokensAt.find((t) => isMarine(t))
    : undefined;
  return (
    enemy || tokensAt.find((t) => t.type === 'door' || t.type === 'dooropen')
  );
}

function blocksMovement(t: TokenInstance): boolean {
  return t.type === 'door' || isUnit(t);
}

function hasDeactivatedToken(board: BoardState, coord: Coord): boolean {
  return board.tokens.some(
    (t) => t.type === 'deactivated' && t.cells.some((c) => sameCoord(c, coord)),
  );
}

function removeToken(board: BoardState, token: TokenInstance) {
  const coord = token.cells[0];
  board.tokens = board.tokens.filter(
    (t) =>
      t !== token &&
      !(t.cells.some((c) => sameCoord(c, coord)) &&
        (t.type === 'guard' || t.type === 'overwatch' || t.type === 'jam' || t.type === 'deactivated')),
  );
}

function baseDice(type: string): number {
  if (type === 'alien') return 3;
  if (type === 'door' || type === 'dooropen') return 0;
  if (type.startsWith('marine')) return 1;
  return 0;
}

function rollDice(n: number): number[] {
  const res: number[] = [];
  for (let i = 0; i < n; i++) {
    res.push(Math.floor(Math.random() * 6) + 1);
  }
  return res.sort((a, b) => b - a);
}



function rotationTowards(from: Coord, to: Coord): Rotation {
  if (to.x === from.x && to.y === from.y + 1) return 0;
  if (to.x === from.x - 1 && to.y === from.y) return 90;
  if (to.x === from.x && to.y === from.y - 1) return 180;
  if (to.x === from.x + 1 && to.y === from.y) return 270;
  return 0;
}

function hasLineOfSightOneWay(
  board: BoardState,
  from: Coord,
  to: Coord,
  ignore: TokenInstance[] = [],
): boolean {
  let x0 = from.x;
  let y0 = from.y;
  const x1 = to.x;
  const y1 = to.y;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  while (x !== x1 || y !== y1) {
    const prevX = x;
    const prevY = y;
    const e2 = err * 2;
    let movedX = false;
    let movedY = false;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
      movedX = true;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
      movedY = true;
    }
    const current = { x, y };
    if (!(x === x1 && y === y1) && isObstructed(board, current, ignore)) return false;
    if (movedX && movedY) {
      const c1 = { x, y: prevY };
      const c2 = { x: prevX, y };
      if (isObstructed(board, c1, ignore) && isObstructed(board, c2, ignore)) {
        return false;
      }
    }
  }
  return true;
}

export function hasLineOfSight(
  board: BoardState,
  from: Coord,
  to: Coord,
  ignore: TokenInstance[] = [],
): boolean {
  return (
    hasLineOfSightOneWay(board, from, to, ignore) &&
    hasLineOfSightOneWay(board, to, from, ignore)
  );
}

function isObstructed(
  board: BoardState,
  coord: Coord,
  ignore: TokenInstance[],
): boolean {
  const cellType = board.getCellType ? board.getCellType(coord) : 1;
  if (cellType !== 1) return true;
  return board.tokens.some(
    (t) => !ignore.includes(t) && blocksSight(t) && t.cells.some((c) => sameCoord(c, coord)),
  );
}

function blocksSight(t: TokenInstance): boolean {
  return t.type === 'door' || t.type === 'flame' || isUnit(t);
}

function rotVector(rot: Rotation): { x: number; y: number } {
  switch (rot) {
    case 0:
      return { x: 0, y: 1 };
    case 90:
      return { x: -1, y: 0 };
    case 180:
      return { x: 0, y: -1 };
    case 270:
      return { x: 1, y: 0 };
    default:
      return { x: 0, y: 0 };
  }
}

function withinFov(from: Coord, rot: Rotation, to: Coord): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return true;
  const f = rotVector(rot);
  const dot = dx * f.x + dy * f.y;
  if (dot <= 0) return false;
  const dist2 = dx * dx + dy * dy;
  return dot * dot >= dist2 / 2;
}

export function marineHasLineOfSight(
  board: BoardState,
  marine: TokenInstance,
  to: Coord,
  ignore: TokenInstance[] = [],
): boolean {
  if (!withinFov(marine.cells[0], marine.rot as Rotation, to)) return false;
  return hasLineOfSight(board, marine.cells[0], to, ignore);
}
