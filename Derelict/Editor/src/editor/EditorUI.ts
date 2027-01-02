import layout from './layout.html.js';
import { EditorCore } from './EditorCore.js';
import { qs, createEl, showModal } from '../util/dom.js';
import { pixelToCell, clampCell } from '../util/geometry.js';
import { registerShortcuts } from './Shortcuts.js';
import { downloadText, readFileAsText } from '../util/files.js';
import type { Renderer, BoardState } from '../types.js';

export class EditorUI {
  private viewport: HTMLCanvasElement;
  private overlay: HTMLCanvasElement;
  private segPalette: HTMLElement;
  private segItems: Map<string, HTMLElement> = new Map();
  private selectionList: HTMLElement;

  constructor(
    private container: HTMLElement,
    private core: EditorCore,
    private renderer: Renderer,
  ) {
    container.innerHTML = layout;
    this.viewport = qs<HTMLCanvasElement>(container, '#viewport');
    this.overlay = qs<HTMLCanvasElement>(container, '#overlay');
    this.segPalette = qs<HTMLElement>(container, '#segment-palette');
     this.selectionList = qs<HTMLElement>(container, '#selection-list');
    this.viewport.title = 'Click to move a counter or section · Shift-click to choose a piece';
    this.populatePalettes();
    this.wireEvents();
    this.updateSelectionBar();
  }

  private populatePalettes() {
    const state = this.core.getState();
    for (const seg of state.segmentDefs) {
      const li = createEl('li');
      li.textContent = seg.name || seg.segmentId;
      li.dataset['seg'] = seg.segmentId;
      li.addEventListener('click', () => {
        this.core.selectSegment(seg.segmentId);
        this.setPaletteSelection(seg.segmentId);
        this.render();
        this.updateSelectionBar();
      });
      this.segPalette.appendChild(li);
      this.segItems.set(seg.segmentId, li);
    }
  }

  private wireEvents() {
    // The canvas rect already includes the pane's scroll offset.
    const cellAt = (pointer: MouseEvent) => {
      const rect = this.viewport.getBoundingClientRect();
      return pixelToCell(
        { x: pointer.clientX - rect.left, y: pointer.clientY - rect.top },
        this.getCellSize(this.core.getState()),
      );
    };
    let pointer: MouseEvent | null = null;
    const updatePreview = () => {
      if (!pointer || !this.core.ui.ghost) return;
      this.core.setGhostCell(clampCell(cellAt(pointer), this.core.getState().size));
      this.drawGhost();
    };
    this.viewport.addEventListener('mousemove', (ev) => {
      pointer = ev;
      updatePreview();
    });
    this.viewport.addEventListener('mouseleave', () => { pointer = null; });
    qs<HTMLElement>(this.container, '#viewport-wrap').addEventListener('scroll', updatePreview);
    this.viewport.addEventListener('click', (ev) => {
      const state = this.core.getState();
      const cell = cellAt(ev);
      if (cell.x < 0 || cell.y < 0 || cell.x >= state.size || cell.y >= state.size) return;
      if (this.core.ui.ghost) {
        this.core.setGhostCell(cell);
        const res = this.core.placeGhost();
        if (!res.ok && this.core.ui.ghost?.id === 'entry_alien') {
          const message = createEl('p');
          message.textContent = res.error;
          const dialog = showModal('Cannot place entry', message, [
            { label: 'OK', onClick: () => dialog.close() },
          ]);
        }
        if (res.ok) {
          this.render();
          this.updateSelectionBar();
        }
      } else {
        if (ev.shiftKey) this.core.selectCell(cell);
        else this.core.pickUpAt(cell);
        if (this.core.moving) this.render();
        this.updateSelectionBar();
      }
    });

    const loadBtn = qs<HTMLButtonElement>(this.container, '#btn-load');
    loadBtn.addEventListener('click', () => {
      this.openLoadDialog();
    });

    qs(this.container, '#edit-mission').addEventListener('click', () => {
      const body = createEl('div');
      const flags = { ...this.core.flags };
      const labels = {
        no_blip_2s: 'No blip_2s — exclude all four two-alien blips',
        finite_aliens: 'Finite aliens — draw through the stack once',
        no_lurk: 'No Lurk — enter immediately or discard',
      };
      for (const key of Object.keys(flags) as (keyof typeof flags)[]) {
        const label = createEl('label');
        label.style.display = 'block';
        label.style.marginBottom = '12px';
        const box = createEl('input');
        box.type = 'checkbox';
        box.checked = flags[key];
        box.onchange = () => { flags[key] = box.checked; };
        label.append(box, ' ' + labels[key]);
        body.append(label);
      }
      const dialog = showModal('Mission rules', body, [
        { label: 'Apply', onClick: () => { this.core.flags = flags; dialog.close(); } },
        { label: 'Cancel', onClick: () => dialog.close() },
      ]);
    });
    const saveBtn = qs<HTMLButtonElement>(this.container, '#btn-save');
    saveBtn.addEventListener('click', () => {
      this.openSaveDialog();
    });

    const playBtn = qs<HTMLButtonElement>(this.container, '#btn-play');
    playBtn.addEventListener('click', () => {
      const body = createEl('div');
      body.textContent = 'Open game view? Unsaved changes will be lost.';
      let ref: { close(): void };
      ref = showModal('Play Mission', body, [
        {
          label: 'OK',
          onClick: () => {
            ref.close();
            window.location.href = 'game.html';
          },
        },
        { label: 'Cancel', onClick: () => ref.close() },
      ]);
    });

    const newBtn = qs<HTMLButtonElement>(this.container, '#btn-new');
    newBtn.addEventListener('click', () => {
      const body = createEl('div');
      body.textContent = 'Start a new mission?';
      let ref: { close(): void };
      ref = showModal('Confirm New', body, [
        {
          label: 'OK',
          onClick: () => {
            this.core.clearBoard();
            this.setPaletteSelection(null);
            this.render();
            this.updateSelectionBar();
            this.drawGhost();
            ref.close();
          },
        },
        { label: 'Cancel', onClick: () => ref.close() },
      ]);
    });

    const rotL = qs<HTMLButtonElement>(this.container, '#rot-left');
    rotL.addEventListener('click', () => {
      this.core.rotate(-1);
      this.render();
      this.updateSelectionBar();
    });
    const rotR = qs<HTMLButtonElement>(this.container, '#rot-right');
    rotR.addEventListener('click', () => {
      this.core.rotate(1);
      this.render();
      this.updateSelectionBar();
    });

    registerShortcuts(document, {
      rotate: (d) => {
        this.core.rotate(d);
        this.render();
        this.updateSelectionBar();
      },
      unselect: () => {
        this.core.clearSelection();
        this.setPaletteSelection(null);
        this.updateSelectionBar();
        this.render();
      },
      delete: () => {
        this.core.deleteSelection();
        this.render();
        this.updateSelectionBar();
      },
      save: () => {
        this.openSaveDialog();
      },
    });

    this.container.addEventListener('dragover', (ev) => {
      ev.preventDefault();
      this.container.classList.add('drag-over');
      this.container.style.outline = '2px dashed #66f';
    });
    this.container.addEventListener('dragleave', () => {
      this.container.classList.remove('drag-over');
      this.container.style.outline = '';
    });
    this.container.addEventListener('drop', (ev) => {
      ev.preventDefault();
      this.container.classList.remove('drag-over');
      this.container.style.outline = '';
      const file = ev.dataTransfer?.files[0];
      if (file && file.name.endsWith('.mission.txt')) {
        const body = createEl('div');
        body.textContent = `Load ${file.name}?`;
        let ref: { close(): void };
        ref = showModal('Load Mission', body, [
          {
            label: 'OK',
            onClick: async () => {
              const text = await readFileAsText(file);
              this.core.loadMission(text);
              this.setPaletteSelection(null);
              this.render();
              this.updateSelectionBar();
              ref.close();
            },
          },
          { label: 'Cancel', onClick: () => ref.close() },
        ]);
      }
    });
  }

  private async openLoadDialog() {
    const server = await this.fetchMissionList();
    const local = this.getLocalMissionNames();
    const list = createEl('ul');
    let modalRef: { close(): void };

    const addItem = (label: string, loader: () => void | Promise<void>) => {
      const li = createEl('li');
      li.textContent = label.replace(/\.mission\.txt$/i, '').replace(/\.txt$/i, '');
      li.addEventListener('click', async () => {
        await loader();
        this.setPaletteSelection(null);
        this.render();
        this.updateSelectionBar();
        modalRef.close();
      });
      list.appendChild(li);
    };

    for (const f of server) {
      addItem(f, async () => {
        const text = await fetch(`missions/${f}`).then((r) => r.text());
        this.core.loadMission(text);
      });
    }

    if (local.length) {
      const sep = createEl('li', 'section');
      sep.textContent = 'Local Missions';
      list.appendChild(sep);
      for (const f of local) {
        addItem(f, () => {
          const text = localStorage.getItem('mission:' + f) || '';
          this.core.loadMission(text);
        });
      }
    }

    modalRef = showModal('Select Mission to Load', list, [
      { label: 'Cancel', onClick: () => modalRef.close() },
    ]);
  }

  private async openSaveDialog() {
    const input = createEl('input');
    input.type = 'text';
    input.value = this.core.getMissionName();
    const body = createEl('div');
    body.appendChild(input);
    let modalRef: { close(): void };
    modalRef = showModal('Save Mission', body, [
      {
        label: 'OK',
        onClick: async () => {
          const name = input.value.trim() || 'Unnamed Mission';
          const saved = await this.performSave(name);
          if (saved) modalRef.close();
        },
      },
      { label: 'Cancel', onClick: () => modalRef.close() },
    ]);
    input.focus();
  }

  private async performSave(name: string): Promise<boolean> {
    const base = name.replace(/\s+/g, '-');
    const fileName = base.endsWith('.mission.txt') ? base : base + '.mission.txt';
    const key = 'mission:' + fileName;
    if (typeof localStorage !== 'undefined' && localStorage.getItem(key)) {
      const proceed = await new Promise<boolean>((resolve) => {
        const body = createEl('div');
        body.textContent = `${fileName} exists. Overwrite?`;
        let ref: { close(): void };
        ref = showModal('Confirm Overwrite', body, [
          { label: 'OK', onClick: () => { ref.close(); resolve(true); } },
          { label: 'Cancel', onClick: () => { ref.close(); resolve(false); } },
        ]);
      });
      if (!proceed) return false;
    }
    const text = this.core.saveMission(name);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(key, text);
      } catch {
        /* ignore */
      }
    }
    downloadText(fileName, text);
    return true;
  }

  private async fetchMissionList(): Promise<string[]> {
    const res = await fetch('missions/missions.txt');
    if (!res.ok) return [];
    const text = await res.text();
    return text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
  }

  private getLocalMissionNames(): string[] {
    if (typeof localStorage === 'undefined') return [];
    const names: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('mission:')) names.push(k.slice(8));
    }
    return names;
  }

  setPaletteSelection(segId: string | null) {
    for (const [id, el] of this.segItems) {
      if (id === segId) el.classList.add('selected');
      else el.classList.remove('selected');
    }
  }

  updateSelectionBar() {
    this.selectionList.innerHTML = '';
    const ui = this.core.ui;
    if (ui.ghost) {
      const li = createEl('li');
      li.textContent = ui.ghost.id + ' ';
      const del = createEl('span', 'del');
      del.textContent = 'X';
      if (this.core.moving) {
        li.title = 'Click to place · Esc to restore · Delete to remove';
        del.title = ui.ghost.kind === 'token' ? 'Delete counter' : 'Delete section';
      }
      del.addEventListener('click', () => {
        if (this.core.moving) this.core.deleteSelection();
        else this.core.clearSelection();
        this.setPaletteSelection(null);
        this.updateSelectionBar();
        this.render();
      });
      li.appendChild(del);
      this.selectionList.appendChild(li);
      return;
    }
    const contents = this.core.getSelectionContents();
    if (contents.segment) {
      const def = this.core
        .getState()
        .segmentDefs.find((d) => d.segmentId === contents.segment.type);
      const name = def?.name || contents.segment.type;
      const li = this.makeSelectionItem(
        'segment',
        contents.segment.instanceId,
        name,
      );
      this.selectionList.appendChild(li);
    }
    for (const t of contents.tokens) {
      const li = this.makeSelectionItem('token', t.instanceId, t.type);
      this.selectionList.appendChild(li);
    }
  }

  private makeSelectionItem(
    kind: 'segment' | 'token',
    id: string,
    label: string,
  ): HTMLElement {
    const li = createEl('li');
    const pick = createEl('button');
    pick.textContent = label;
    pick.title = 'Pick up ' + id + ' to move or rotate';
    pick.addEventListener('click', () => {
      const cell = this.core.ui.cell;
      if (!cell) return;
      if (kind === 'token') this.core.pickUpToken(id);
      else this.core.pickUpSegment(cell);
      this.updateSelectionBar();
      this.render();
    });
    const del = createEl('button', 'del');
    del.textContent = 'X';
    del.title = 'Delete ' + label;
    del.addEventListener('click', () => {
      this.core.deleteItem(kind, id);
      this.updateSelectionBar();
      this.render();
    });
    li.append(pick, del);
    return li;
  }

  drawGhost() {
    const ctx = this.overlay.getContext('2d');
    if (!ctx) return;
    const state = this.core.getState();
    const cellSize = this.getCellSize(state);
    this.renderer.drawGhost(ctx, this.core.ui.ghost || null, state, {
      origin: { x: 0, y: 0 },
      scale: 1,
      cellSize,
    });
  }

  render() {
    const ctx = this.viewport.getContext('2d');
    if (ctx) {
      const state = this.core.getState();
      const cellSize = this.getCellSize(state);
      this.renderer.render(ctx, state, {
        origin: { x: 0, y: 0 },
        scale: 1,
        cellSize,
      });
    }
    this.drawGhost();
  }

  private getCellSize(state: BoardState): number {
    const base = Math.min(this.viewport.width, this.viewport.height) / state.size;
    return Math.min(base, 64);
  }
}
