import type { BoardState, Coord } from "derelict-boardstate";
import type { Rules } from "derelict-rules";
import type { Player, GameApi, Choice } from "derelict-players";

export interface RendererLike {
  render(state: BoardState): void;
}

import { showReserves, type EntryGroup } from './reserves.js';

export interface ChooseUI {
  reserves?: () => EntryGroup[];
  container: HTMLElement;
  cellToRect: (coord: Coord) => {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  buttons: {
    activate: HTMLButtonElement;
    move: HTMLButtonElement;
    assault: HTMLButtonElement;
    shoot: HTMLButtonElement;
    turnLeft: HTMLButtonElement;
    turnRight: HTMLButtonElement;
    manipulate: HTMLButtonElement;
    overwatch: HTMLButtonElement;
    reveal: HTMLButtonElement;
    deploy: HTMLButtonElement;
    guard: HTMLButtonElement;
    reload?: HTMLButtonElement;
    command: HTMLButtonElement;
    pass: HTMLButtonElement;
  };
}

// Core game orchestrator providing the GameApi for human players
export class Game implements GameApi {
  private cleanup?: () => void;

  constructor(
    private board: BoardState,
    private renderer: RendererLike,
    private rules: Rules,
    private player1: Player,
    private player2: Player,
    private ui?: ChooseUI,
    private logger?: (msg: string, color?: string) => void,
  ) {}

  async start(): Promise<void> {
    this.renderer.render(this.board);
    this.rules.validate(this.board);
    await this.rules.runGame(this.player1, this.player2);
  }

  async choose(options: Choice[], alien = false): Promise<Choice> {
    if (!this.ui) return options[0];

    // Ensure any previous selection overlays or listeners are removed
    this.cleanup?.();

    return new Promise<Choice>((resolve) => {
      const { container, cellToRect, buttons } = this.ui!;
      const modalActions = ["reroll", "accept", "turn", "unjam", "decline", "confirm", "cancel"];
      const useModal =
        options.length > 0 &&
        options.length <= 2 &&
        options.every(
          (o) =>
            o.type === "action" &&
            !("coord" in o && o.coord) &&
            modalActions.includes(String((o as any).action)),
        );

      if (useModal) {
        const overlay = document.createElement("div");
        overlay.className = "modal-overlay";
        const dlg = document.createElement("div");
        dlg.className = "modal";
        const heading = document.createElement("h2");
        const reroll = options.find(o => String(o.action) === 'reroll');
        heading.textContent = reroll ? 'Reroll or accept?' : options[0].privateMessage ?? "Choose";
        dlg.appendChild(heading);
        if (reroll?.privateMessage) {
          const explanation = document.createElement('p');
          explanation.textContent = reroll.privateMessage;
          dlg.appendChild(explanation);
        }
        const btnRow = document.createElement("div");
        btnRow.className = "actions";
        const cleanup = () => {
          overlay.remove();
          this.cleanup = undefined;
        };
        for (const opt of options) {
          const btn = document.createElement("button");
          const label = String((opt as any).action).replace(
            /^./,
            (c) => c.toUpperCase(),
          );
          btn.textContent = label;
          btn.addEventListener("click", () => {
            cleanup();
            resolve(opt);
          });
          btnRow.appendChild(btn);
        }
        dlg.appendChild(btnRow);
        overlay.appendChild(dlg);
        document.body.appendChild(overlay);
        this.cleanup = cleanup;
        return;
      }

      buttons.move.textContent = "(M)ove";
      buttons.assault.textContent = "(A)ssault";
      buttons.shoot.textContent = "(S)hoot";
      buttons.manipulate.textContent = "(E)manipulate";
      buttons.turnLeft.textContent = "Turn (L)eft";
      buttons.turnRight.textContent = "Turn (R)ight";
      buttons.overwatch.textContent = "(O)verwatch";
      buttons.turnLeft.style.color = "";
      buttons.turnRight.style.color = "";
      buttons.shoot.style.color = "";
      buttons.reveal.textContent = "(V)reveal";
      buttons.deploy.textContent = "(D)eploy";
      buttons.guard.textContent = "(G)uard";
      buttons.command.textContent = "(C)ommand";
      buttons.overwatch.style.color = "";

      let shootLabel = "(S)hoot";

      const overlays: {
        el: HTMLElement;
        type:
          | "activate"
          | "assault"
          | "shoot"
          | "move"
          | "door"
          | "turn"
          | "deploy";
      }[] = [];

      const addOverlay = (
        coord: Coord,
        color: string,
        type: "activate" | "assault" | "shoot" | "move" | "door" | "deploy",
        onClick?: () => void,
        apCost?: number,
      ) => {
        const rect = cellToRect(coord);
        const div = document.createElement("div");
        div.style.position = "absolute";
        div.style.left = `${rect.x}px`;
        div.style.top = `${rect.y}px`;
        div.style.width = `${rect.width}px`;
        div.style.height = `${rect.height}px`;
        div.style.boxSizing = "border-box";
        div.style.border = `2px solid ${color}`;
        const zMap: Record<
          "activate" | "assault" | "shoot" | "move" | "door" | "deploy",
          number
        > = {
          shoot: 5,
          activate: 4,
          move: 3,
          door: 2,
          assault: 1,
          deploy: 0,
        };
        div.style.zIndex = String(zMap[type]);
        if (onClick) {
          div.style.cursor = "pointer";
          div.addEventListener("click", (e) => {
            e.stopPropagation();
            onClick();
          });
        } else {
          div.style.pointerEvents = "none";
        }
        if (type === "move" && typeof apCost === "number") {
          div.addEventListener("mouseenter", () => {
            buttons.move.textContent = `(M)ove: ${apCost} AP`;
          });
          div.addEventListener("mouseleave", () => {
            buttons.move.textContent = "(M)ove";
          });
        }
        if (type === "assault" && typeof apCost === "number") {
          div.addEventListener("mouseenter", () => {
            buttons.assault.textContent = `(A)ssault: ${apCost} AP`;
          });
          div.addEventListener("mouseleave", () => {
            buttons.assault.textContent = "(A)ssault";
          });
        }
        if (type === "shoot" && typeof apCost === "number") {
          div.addEventListener("mouseenter", () => {
            buttons.shoot.textContent = `(S)hoot: ${apCost} AP`;
          });
          div.addEventListener("mouseleave", () => {
            buttons.shoot.textContent = shootLabel;
          });
        }
        container.appendChild(div);
        overlays.push({ el: div, type });
      };

      const addTurnHighlight = (coord: Coord) => {
        const rect = cellToRect(coord);
        const div = document.createElement("div");
        div.style.position = "absolute";
        div.style.left = `${rect.x}px`;
        div.style.top = `${rect.y}px`;
        div.style.width = `${rect.width}px`;
        div.style.height = `${rect.height}px`;
        div.style.boxSizing = "border-box";
        div.style.border = "2px solid white";
        div.style.pointerEvents = "none";
        container.appendChild(div);
        overlays.push({ el: div, type: "turn" });
      };

      for (const opt of options) {
        if (opt.type === "action" && (opt.action as any) === "shoot" && opt.coord) {
          addOverlay(
            opt.coord,
            "orange",
            "shoot",
            () => {
              cleanup();
              resolve(opt);
            },
            opt.apCost,
          );
        }
        if (opt.type === "action" && opt.action === "move" && opt.coord) {
          addOverlay(
            opt.coord,
            "green",
            "move",
            () => {
              cleanup();
              resolve(opt);
            },
            opt.apCost,
          );
        }
        if (
          opt.type === "action" &&
          (opt.action as any) === "assault" &&
          opt.coord
        ) {
          addOverlay(
            opt.coord,
            "red",
            "assault",
            () => {
              cleanup();
              resolve(opt);
            },
            opt.apCost,
          );
        }
        if (opt.type === "action" && opt.action === "door" && opt.coord) {
          addOverlay(opt.coord, "blue", "door", () => {
            cleanup();
            resolve(opt);
          });
        }
        if (opt.action === 'entry' && opt.coord) {
          addOverlay(opt.coord, '#00edca', 'deploy', () => { cleanup(); resolve(opt); });
        }
        if (opt.type === "action" && opt.action === "deploy" && opt.coord) {
          addOverlay(opt.coord, "green", "deploy", () => {
            cleanup();
            resolve(opt);
          });
        }
      }

      // Highlight cells that can be activated. The rules already
      // specify which coordinates are valid, so we don't need to
      // inspect the board or filter by token type here.
      for (const opt of options) {
        if (opt.type === "action" && opt.action === "activate" && opt.coord) {
          addOverlay(opt.coord, "purple", "activate", () => {
            cleanup();
            resolve(opt);
          });
        }
      }

      const doorOpt = options.find(
        (o) => o.type === "action" && o.action === "door",
      );
      if (doorOpt) {
        buttons.manipulate.textContent = `(E)manipulate: ${doorOpt.apCost ?? 0} AP`;
      }
      const assaultOpt = options.find(
        (o) => o.type === "action" && (o.action as any) === "assault",
      );
      if (assaultOpt) {
        buttons.assault.textContent = `(A)ssault: ${assaultOpt.apCost ?? 0} AP`;
        buttons.assault.style.color = assaultOpt.apCost === 0 ? "green" : "";
      }
      const shootOpt = options.find(
        (o) => o.type === "action" && (o.action as any) === "shoot",
      );
      if (shootOpt) {
        shootLabel = `(S)hoot: ${shootOpt.apCost ?? 0} AP`;
        buttons.shoot.textContent = shootLabel;
        buttons.shoot.style.color = shootOpt.apCost === 0 ? "green" : "";
      } else {
        shootLabel = "(S)hoot";
        buttons.shoot.textContent = shootLabel;
        buttons.shoot.style.color = "";
      }
      const overwatchOpt = options.find(
        (o) => o.type === "action" && o.action === "overwatch",
      );
      if (overwatchOpt) {
        const cost = overwatchOpt.apCost ?? 0;
        buttons.overwatch.textContent = `(O)verwatch: ${cost} AP`;
        buttons.overwatch.style.color = cost === 0 ? "green" : "";
      } else {
        buttons.overwatch.textContent = "(O)verwatch";
        buttons.overwatch.style.color = "";
      }
      const commandOpt = options.find(
        (o) => o.type === "action" && o.action === "command",
      );
      if (commandOpt) {
        const cp = commandOpt.commandPointsRemaining ?? 0;
        buttons.command.textContent = `(C)ommand: ${cp} CP`;
      } else {
        buttons.command.textContent = "(C)ommand";
      }
      const leftOpt = options.find(
        (o) => o.type === "action" && o.action === "turnLeft",
      );
      if (leftOpt) {
        buttons.turnLeft.textContent = `Turn (L)eft: ${leftOpt.apCost ?? 0} AP`;
        buttons.turnLeft.style.color = leftOpt.apCost === 0 ? "green" : "";
      }
      const rightOpt = options.find(
        (o) => o.type === "action" && o.action === "turnRight",
      );
      if (rightOpt) {
        buttons.turnRight.textContent = `Turn (R)ight: ${rightOpt.apCost ?? 0} AP`;
        buttons.turnRight.style.color = rightOpt.apCost === 0 ? "green" : "";
      }

      let filter:
        | "activate"
        | "assault"
        | "shoot"
        | "move"
        | "door"
        | "deploy"
        | null =
        null;
      const setFilter = (
        f:
          | "activate"
          | "assault"
          | "shoot"
          | "move"
          | "door"
          | "deploy"
          | null,
      ) => {
        filter = f;
        for (const o of overlays) {
          o.el.style.display =
            !filter || o.type === filter || o.type === "turn"
              ? "block"
              : "none";
        }
        buttons.activate.classList.toggle("active", filter === "activate");
        buttons.assault.classList.toggle("active", filter === "assault");
        buttons.shoot.classList.toggle("active", filter === "shoot");
        buttons.move.classList.toggle("active", filter === "move");
        buttons.manipulate.classList.toggle("active", filter === "door");
        buttons.deploy.classList.toggle("active", filter === "deploy");
      };

      const confirmFacing = options.find(o => o.action === 'done');
      buttons.activate.textContent = confirmFacing ? 'Confirm Facing (N)' : 'Activate Ally (N)';
      function onActivate() {
        if (buttons.activate.disabled) return;
        if (confirmFacing) {
          cleanup();
          resolve(confirmFacing);
          return;
        }
        setFilter(filter === "activate" ? null : "activate");
      }
      function onMove() {
        if (buttons.move.disabled) return;
        setFilter(filter === "move" ? null : "move");
      }
      function onAssault() {
        if (buttons.assault.disabled) return;
        setFilter(filter === "assault" ? null : "assault");
      }
      function onShoot() {
        if (buttons.shoot.disabled) return;
        setFilter(filter === "shoot" ? null : "shoot");
      }
      function onManipulate() {
        if (buttons.manipulate.disabled) return;
        setFilter(filter === "door" ? null : "door");
      }
      function onReveal() {
        if (buttons.reveal.disabled) return;
        const opt = options.find(
          (o) => o.type === "action" && o.action === "reveal",
        );
        if (opt) {
          cleanup();
          resolve(opt);
        }
      }
      function onDeploy() {
        if (buttons.deploy.disabled) return;
        setFilter(filter === "deploy" ? null : "deploy");
      }
      const reload = options.find(o => o.action === "reload");
      function onReload() {
        if (!reload) return;
        cleanup();
        resolve(reload);
      }
      function onGuard() {
        if (buttons.guard.disabled) return;
        const opt = options.find(
          (o) => o.type === "action" && o.action === "guard",
        );
        if (opt) {
          cleanup();
          resolve(opt);
        }
      }
      function onOverwatch() {
        if (buttons.overwatch.disabled) return;
        const opt = options.find(
          (o) => o.type === "action" && o.action === "overwatch",
        );
        if (opt) {
          cleanup();
          resolve(opt);
        }
      }
      function onTurnLeft() {
        if (buttons.turnLeft.disabled) return;
        const opt = options.find(
          (o) => o.type === "action" && o.action === "turnLeft",
        );
        if (opt) {
          cleanup();
          resolve(opt);
        }
      }
      function onTurnRight() {
        if (buttons.turnRight.disabled) return;
        const opt = options.find(
          (o) => o.type === "action" && o.action === "turnRight",
        );
        if (opt) {
          cleanup();
          resolve(opt);
        }
      }

      function onCommand() {
        if (buttons.command.disabled) return;
        const opt = options.find(
          (o) => o.type === "action" && o.action === "command",
        );
        if (opt) {
          cleanup();
          resolve(opt);
        }
      }

      function onPass() {
        if (buttons.pass.disabled) return;
        const opt = options.find(
          (o) => o.type === "action" && o.action === "pass",
        );
        if (opt) {
          cleanup();
          resolve(opt);
        }
      }

      // Free orientation has a facing target even outside normal activation.
      const selected = options.find(o => o.activeCoord)?.activeCoord ??
        options.find(o => o.action === 'turnRight')?.coord;
      if (selected) addTurnHighlight(selected);

      const clearReserves = showReserves(container, cellToRect, this.ui?.reserves?.() ?? [],
        options, alien, c => this.board.getCellType?.(c) !== 1 &&
          !this.board.tokens.some(t => t.cells.some(cell => cell.x === c.x && cell.y === c.y)),
        (option) => { cleanup(); resolve(option); });
      const cleanup = () => {
        clearReserves();
        for (const o of overlays) o.el.remove();
        buttons.activate.textContent = 'Activate Ally (N)';
        buttons.activate.removeEventListener("click", onActivate);
        buttons.move.removeEventListener("click", onMove);
        buttons.assault.removeEventListener("click", onAssault);
        buttons.shoot.removeEventListener("click", onShoot);
        buttons.manipulate.removeEventListener("click", onManipulate);
        buttons.reveal.removeEventListener("click", onReveal);
        buttons.deploy.removeEventListener("click", onDeploy);
        if (buttons.reload) {
          buttons.reload.hidden = true;
          buttons.reload.removeEventListener("click", onReload);
        }
        buttons.guard.removeEventListener("click", onGuard);
        buttons.overwatch.removeEventListener("click", onOverwatch);
        buttons.turnLeft.removeEventListener("click", onTurnLeft);
        buttons.turnRight.removeEventListener("click", onTurnRight);
        buttons.command.removeEventListener("click", onCommand);
        buttons.pass.removeEventListener("click", onPass);
        if (document.removeEventListener) {
          document.removeEventListener("keydown", onKey);
        }
        buttons.activate.classList.remove("active");
        buttons.assault.classList.remove("active");
        buttons.shoot.classList.remove("active");
        buttons.move.classList.remove("active");
        buttons.manipulate.classList.remove("active");
        buttons.deploy.classList.remove("active");
        buttons.guard.classList.remove("active");
        buttons.move.textContent = "(M)ove";
        buttons.assault.textContent = "(A)ssault";
        buttons.shoot.textContent = "(S)hoot";
        buttons.manipulate.textContent = "(E)manipulate";
        buttons.turnLeft.textContent = "Turn (L)eft";
        buttons.turnRight.textContent = "Turn (R)ight";
        buttons.assault.style.color = "";
        buttons.shoot.style.color = "";
        buttons.turnLeft.style.color = "";
        buttons.turnRight.style.color = "";
        buttons.overwatch.textContent = "(O)verwatch";
        buttons.overwatch.style.color = "";
        buttons.command.textContent = "(C)ommand";
        this.cleanup = undefined;
      };
      this.cleanup = cleanup;

      buttons.activate.addEventListener("click", onActivate);
      buttons.move.addEventListener("click", onMove);
      buttons.assault.addEventListener("click", onAssault);
      buttons.shoot.addEventListener("click", onShoot);
      buttons.manipulate.addEventListener("click", onManipulate);
      buttons.reveal.addEventListener("click", onReveal);
      buttons.deploy.addEventListener("click", onDeploy);
      if (buttons.reload && reload) {
        buttons.reload.hidden = false;
        buttons.reload.textContent = `Reload (T): ${reload.apCost} AP`;
        buttons.reload.addEventListener("click", onReload);
      }
      buttons.guard.addEventListener("click", onGuard);
      buttons.overwatch.addEventListener("click", onOverwatch);
      buttons.turnLeft.addEventListener("click", onTurnLeft);
      buttons.turnRight.addEventListener("click", onTurnRight);
      buttons.command.addEventListener("click", onCommand);
      buttons.pass.addEventListener("click", onPass);

      const keyMap: Record<string, () => void> = {
        n: onActivate,
        m: onMove,
        a: onAssault,
        s: onShoot,
        e: onManipulate,
        v: onReveal,
        d: onDeploy,
        g: onGuard,
        t: onReload,
        o: onOverwatch,
        l: onTurnLeft,
        r: onTurnRight,
        c: onCommand,
        p: onPass,
      };
      const onKey = (e: KeyboardEvent) => {
        const fn = keyMap[e.key.toLowerCase()];
        if (fn) {
          e.preventDefault();
          fn();
        }
      };
      if (document.addEventListener) {
        document.addEventListener("keydown", onKey);
      }

      const hasActivate = options.some(
        (o) => o.type === "action" && o.action === "activate" && o.coord,
      );
      buttons.activate.disabled = !confirmFacing && !hasActivate;
      buttons.move.disabled = !options.some(
        (o) => o.type === "action" && o.action === "move",
      );
      buttons.assault.disabled = !options.some(
        (o) => o.type === "action" && (o.action as any) === "assault",
      );
      buttons.shoot.disabled = !options.some(
        (o) => o.type === "action" && (o.action as any) === "shoot",
      );
      buttons.manipulate.disabled = !options.some(
        (o) => o.type === "action" && o.action === "door",
      );
      buttons.turnLeft.disabled = !options.some(
        (o) => o.type === "action" && o.action === "turnLeft",
      );
      buttons.turnRight.disabled = !options.some(
        (o) => o.type === "action" && o.action === "turnRight",
      );
      buttons.reveal.disabled = !options.some(
        (o) => o.type === "action" && o.action === "reveal",
      );
      buttons.deploy.disabled = !options.some(
        (o) => o.type === "action" && o.action === "deploy",
      );
      buttons.guard.disabled = !options.some(
        (o) => o.type === "action" && o.action === "guard",
      );
      buttons.overwatch.disabled = !options.some(
        (o) => o.type === "action" && o.action === "overwatch",
      );
      buttons.command.disabled = !options.some(
        (o) => o.type === "action" && o.action === "command",
      );
      buttons.pass.textContent = '(P)ass';
      buttons.pass.disabled = !options.some(
        (o) => o.type === "action" && o.action === "pass",
      );
    });
  }

  // Clean up any in-progress UI interactions
  dispose(): void {
    this.cleanup?.();
  }

  log(message: string, color?: string): void {
    this.logger?.(message, color);
  }

  async messageBox(_message: string): Promise<boolean> {
    return true;
  }
}
