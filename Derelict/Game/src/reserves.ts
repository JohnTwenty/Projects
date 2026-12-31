import type { Choice } from 'derelict-players';
import type { Coord, TokenInstance } from 'derelict-boardstate';

export interface EntryGroup {
  entry: TokenInstance;
  units: (TokenInstance & { deactivated?: boolean })[];
}

type CellRect = (c: Coord) => { x: number; y: number; width: number; height: number };

export function showReserves(container: HTMLElement, rect: CellRect, groups: EntryGroup[],
  choices: Choice[], alien: boolean, isFree: (c: Coord) => boolean, choose: (c: Choice) => void) {
  const nodes: HTMLElement[] = [];
  const mount = (parent: HTMLElement, node: HTMLElement) => {
    nodes.push(node);
    parent.appendChild(node);
  };
  const button = (label: string, click: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = click;
    return b;
  };
  const prompt = choices[0]?.privateMessage;
  const active = choices.find(c => c.unitId && c.action !== 'activate')?.unitId;
  const entry = choices.find(c => c.action === 'entry');
  const done = choices.find(c => c.action === 'done');
  const side = document.getElementById?.('status-region');
  if (side && alien && (prompt || active)) {
    const bar = document.createElement('div');
    bar.className = 'reserve-notice';
    if (prompt) bar.textContent = prompt;
    else if (done) bar.textContent = 'Turn this alien left or right, then confirm.';
    else bar.textContent = entry ? 'Entry available' : 'Entry blocked';
    if (entry) bar.append(button('Enter · 1 AP', () => choose(entry)));
    if (done) bar.append(button('Confirm facing', () => choose(done)));
    mount(side, bar);
  }
  let panel: HTMLElement | undefined;
  let opened: HTMLElement | undefined;
  const occupied = new Set<string>();
  for (const group of groups) {
    if (!group.units.length) continue;
    const cell = group.entry.cells[0];
    const pos = rect(cell);
    const direction = group.entry.rot / 90;
    const fan = document.createElement('button');
    fan.className = 'reserve-fan';
    const count = group.units.length;
    fan.setAttribute('aria-label', 'Reserve at ' + cell.x + ', ' + cell.y + ' · ' + count + ' units');
    // Prefer the cell behind the marker, then try its sides near a board edge.
    const offsets = [[0,-1],[1,0],[0,1],[-1,0],[-1,-1],[1,-1],[1,1],[-1,1]];
    const offsetsInOrder = [...[0,1,3,2].map(n => offsets[(direction+n)%4]), ...offsets.slice(4)];
    const [dx,dy] = offsetsInOrder.find(([x,y]) => {
      const tx = cell.x+x, ty = cell.y+y;
      return tx >= 0 && ty >= 0 && isFree({ x: tx, y: ty }) && (tx+1)*pos.width <= container.scrollWidth &&
        (ty+1)*pos.height <= container.scrollHeight && !occupied.has(tx+','+ty) &&
        !groups.some(g => g.entry.cells[0].x === tx && g.entry.cells[0].y === ty);
    }) ?? [0,0];
    if (!dx && !dy) fan.classList.add('compact');
    occupied.add((cell.x+dx)+','+(cell.y+dy));
    fan.style.left = (pos.x + dx*pos.width + 2) + 'px';
    fan.style.top = (pos.y + dy*pos.height + (dy === -1 ? 29 : 2)) + 'px';
    const sprite = (unit: TokenInstance) => {
      const img = document.createElement('img');
      img.src = 'assets/images/' + (unit.type === 'alien' ? 'alien' : 'blip') + '.png';
      img.alt = '';
      img.style.transform = 'rotate(' + unit.rot + 'deg)';
      return img;
    };
    for (const u of group.units) {
      const img = sprite(u);
      if (u.deactivated) img.style.opacity = '0.4';
      fan.append(img);
    }
    const number = document.createElement('strong');
    number.textContent = String(count);
    fan.append(number);
    mount(container, fan);
    const toggle = () => {
      if (panel) {
        panel.remove();
        nodes.splice(nodes.indexOf(panel), 1);
        panel = undefined;
      }
      if (opened === fan) { opened = undefined; return; }
      opened = fan;
      panel = document.createElement('div');
      panel.className = 'reserve-panel';
      panel.append('Entry (' + cell.x + ', ' + cell.y + ')', button('×', toggle));
      for (const kind of ['Blips','Aliens']) {
        const row = document.createElement('div');
        row.className = 'reserve-row';
        row.append(kind);
        for (const unit of group.units.filter(u => (u.type === 'alien') === (kind === 'Aliens'))) {
          const option = choices.find(c => c.action === 'activate' && c.unitId === unit.instanceId);
          const label = unit.type === 'alien' ? ['↓','←','↑','→'][unit.rot/90] :
            alien ? unit.type.slice(-1) : '?';
          const b = button('', () => { if (option) choose(option); });
          b.append(sprite(unit), label);
          b.disabled = !option;
          b.classList.toggle('spent', !!unit.deactivated);
          b.classList.toggle('current', active === unit.instanceId);
          b.title = unit.deactivated ? 'Deactivated' : option ? 'Activate' : 'In reserve';
          row.append(b);
        }
        panel.append(row);
      }
      mount(container, panel);
      const left = pos.x + pos.width + 5;
      const top = pos.y + pos.height / 2 - panel.offsetHeight / 2;
      const right = container.scrollLeft + container.clientWidth;
      panel.style.left = Math.max(container.scrollLeft, left + panel.offsetWidth < right ?
        left : pos.x - panel.offsetWidth - 5) + 'px';
      panel.style.top = Math.max(container.scrollTop, Math.min(top,
        container.scrollTop + container.clientHeight - panel.offsetHeight)) + 'px';
    };
    fan.onclick = toggle;
    if (active && group.units.some(u => u.instanceId === active)) {
      fan.classList.add('selected');
      toggle();
    }
  }
  return () => {
    nodes.forEach(node => node.remove());
  };
}
