import { createEditor } from './index.js';
import { parseSegmentDefs } from './segments.js';

async function init() {
  const app = document.getElementById('app');
  if (!app) return;

  const [{ createRenderer, drawSquadBadge }, BoardState] = await Promise.all([
    import(new URL('../../../Renderer/dist/src/renderer.js', import.meta.url).href),
    import(new URL('../../../BoardState/dist/api/public.js', import.meta.url).href),
  ]);

  const [segLib, tokLib, spriteManifestText] = await Promise.all([
    fetch('assets/segments.txt').then((r) => r.text()),
    fetch('assets/tokens.txt').then((r) => r.text()),
    fetch('assets/sprites.manifest.txt').then((r) => r.text()),
  ]);

  const renderer = createRenderer();
  renderer.loadSpriteManifestFromText(spriteManifestText);

  // Build a simple lookup of sprite file paths for token types
  const spriteMap = new Map<string, string>();
  for (const line of spriteManifestText.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 2 && !line.startsWith('#')) {
      spriteMap.set(parts[0], parts[1]);
    }
  }

  // Extract segment definitions for editor palettes and ghost rendering
  const segmentDefs = parseSegmentDefs(segLib);
  const tokenTypes = tokLib
    .split(/\r?\n/)
    .filter((l) => l.startsWith('type='))
    .map((l) => l.split('=')[1]);

  const state: any = BoardState.newBoard(BoardState.DEFAULT_BOARD_SIZE, segLib, tokLib);
  // Augment state for Editor expectations
  state.segmentDefs = segmentDefs;
  state.tokenTypes = tokenTypes.map((t) => ({ type: t }));
  state.missionName = 'Unnamed Mission';

  const editorApi = { ...BoardState, importBoardText: BoardState.importPlayableMission };
  const { core, ui } = createEditor(app, renderer, editorApi, state);

  const imageCache = new Map<string, HTMLImageElement>();
  renderer.setAssetResolver((key: string) => {
    let img = imageCache.get(key);
    if (!img) {
      img = document.createElement('img');
      img.src = key;
      img.addEventListener('load', () => ui.render());
      imageCache.set(key, img);
    }
    return img;
  });

  const tokenPalette = document.getElementById('token-palette');
  let selectedTokenBtn: HTMLButtonElement | null = null;
  if (tokenPalette) {
    for (const t of state.tokenTypes) {
      const btn = document.createElement('button');
      const img = document.createElement('img');
      const file = spriteMap.get(t.type);
      if (file && /^(drop|start)_marine_[1-4]$/.test(t.type)) {
        const icon = document.createElement('canvas');
        icon.width = icon.height = 64;
        icon.style.width = icon.style.height = '48px';
        img.onload = () => {
          const ctx = icon.getContext('2d')!;
          ctx.drawImage(img, 0, 0, 64, 64);
          drawSquadBadge(ctx, t.type, 0, 0, 64);
        };
        btn.appendChild(icon);
      } else {
        btn.appendChild(img);
      }
      if (file) img.src = file;
      const label = document.createElement('div');
      label.textContent = t.type;
      btn.appendChild(label);
      btn.addEventListener('click', () => {
        core.selectToken(t.type);
        ui.setPaletteSelection(null);
        ui.render();
        ui.updateSelectionBar();
        if (selectedTokenBtn) selectedTokenBtn.classList.remove('selected');
        btn.classList.add('selected');
        selectedTokenBtn = btn;
      });
      tokenPalette.appendChild(btn);
    }
  }

  function clearTokenSelection() {
    if (selectedTokenBtn) {
      selectedTokenBtn.classList.remove('selected');
      selectedTokenBtn = null;
    }
  }

  const segPalette = document.getElementById('segment-palette');
  const viewport = app.querySelector<HTMLCanvasElement>('#viewport')!;
  const unselectBtn = document.getElementById('unselect');
  segPalette?.addEventListener('click', clearTokenSelection);
  viewport.addEventListener('click', clearTokenSelection);
  unselectBtn?.addEventListener('click', clearTokenSelection);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') clearTokenSelection();
  });

  // Match the game board. Resizing the window only changes the scrollable pane.
  const size = BoardState.DEFAULT_BOARD_SIZE * 64;
  const overlay = app.querySelector<HTMLCanvasElement>('#overlay')!;
  viewport.width = viewport.height = overlay.width = overlay.height = size;
  renderer.resize(size, size);
  ui.render();
}

init();
