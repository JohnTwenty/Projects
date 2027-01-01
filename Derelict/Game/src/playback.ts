import type { Choice, Player } from 'derelict-players';
import type { Coord } from 'derelict-boardstate';

type Rect = { x: number; y: number; width: number; height: number };

export class Playback {
  private readonly stop = new AbortController();
  private home?: { left: number; top: number };

  constructor(
    private wrap: HTMLElement,
    private speed: HTMLSelectElement,
    private rect: (cell: Coord) => Rect,
    private reserveCell: (id: string) => Coord | undefined,
  ) {}

  dispose() {
    this.stop.abort();
  }

  private async show(label: string, duration: number, cell?: Coord, shooter?: Coord) {
    const signal = this.stop.signal;
    signal.throwIfAborted();
    const delay = duration * Number(this.speed.value);
    if (!delay) return;

    const layer = document.createElement('div');
    layer.className = 'playback';
    if (cell) {
      const r = this.rect(cell);
      if (!this.home) this.home = { left: this.wrap.scrollLeft, top: this.wrap.scrollTop };
      if (r.x < this.wrap.scrollLeft || r.x + r.width > this.wrap.scrollLeft + this.wrap.clientWidth ||
          r.y < this.wrap.scrollTop + 26 || r.y + r.height > this.wrap.scrollTop + this.wrap.clientHeight) {
        this.wrap.scrollTo(r.x - this.wrap.clientWidth / 2, r.y - this.wrap.clientHeight / 2);
      }
      Object.assign(layer.style, {
        left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px',
      });
      const caption = document.createElement('span');
      caption.textContent = label;
      if (r.y < 26) caption.style.top = '0';
      if (r.x + 140 > this.wrap.scrollLeft + this.wrap.clientWidth) caption.style.right = '0';
      layer.append(caption);
      if (shooter) {
        layer.classList.add('shot');
        const source = this.rect(shooter);
        const dx = source.x - r.x, dy = source.y - r.y;
        const line = document.createElement('div');
        line.style.width = Math.hypot(dx, dy) + 'px';
        line.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)';
        layer.append(line);
      }
      this.wrap.append(layer);
    }
    try {
      await new Promise<void>((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(signal.reason); };
        const timer = setTimeout(() => {
          signal.removeEventListener('abort', abort);
          resolve();
        }, delay);
        signal.addEventListener('abort', abort, { once: true });
      });
    } finally {
      layer.remove();
    }
  }

  async overwatch(shooter: Coord, target: Coord, result?: string) {
    await this.show(result ?? 'Overwatch', result ? 500 : 650, target, shooter);
  }

  player(ai: Player): Player {
    return { choose: async (options: Choice[]) => {
      const choice = await ai.choose(options);
      const action = String(choice.action);
      const cell = choice.coord ?? (choice.unitId ? this.reserveCell(choice.unitId) : undefined)
        ?? options.find(o => o.activeCoord)?.activeCoord;
      const labels: Record<string, string> = {
        activate: 'Activate', entry: 'Enter', move: 'Move', deploy: 'Deploy', door: 'Door',
        turnLeft: 'Turn left', turnRight: 'Turn right', assault: 'Assault', reveal: 'Reveal',
      };
      if (labels[action]) {
        const ms = action === 'assault' || action === 'reveal' ? 650 : action === 'activate' ? 200 : 350;
        await this.show(labels[action], ms, cell);
      } else if (action === 'pass') {
        await this.show('', 400);
        if (this.home) this.wrap.scrollTo(this.home);
        this.home = undefined;
      }
      return choice;
    }};
  }
}
