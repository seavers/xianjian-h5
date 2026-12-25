// 把整张场景地图拼成一张图。画一次要解码上千个图块，因此保留最近几张
import { loadGop, loadMap, u9s } from '../../js/resources/pal.js';

const GRID = 128;
// 图块以格子中心为准向左上各偏半格，拼图整体右移下移这么多，才不会切掉边缘
export const MAP_OFFSET = { x: 16, y: 8 };
const SIZE = { width: 2064, height: 2064 };
const MAX_CACHED = 4;

const cached = new Map();

function draw(mapId) {
  const canvas = Object.assign(document.createElement('canvas'), SIZE);
  const ctx = canvas.getContext('2d');
  const data = loadMap(mapId);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const index = y * GRID + x;
      const [left, top] = [16 * x, 16 * y + (x % 2) * 8];
      const ground = loadGop(mapId, u9s(data, index));
      if (ground) ctx.drawImage(ground, left, top);
      const overlayId = u9s(data, index, 2) - 1;
      const overlay = overlayId >= 0 ? loadGop(mapId, overlayId) : null;
      if (overlay) ctx.drawImage(overlay, left, top);
    }
  }
  return canvas;
}

// paletteKey 区分白天黑夜等不同配色，调色板变了要重新画
export function getMapImage(mapId, paletteKey) {
  const key = `${mapId} ${paletteKey}`;
  const image = cached.get(key) ?? draw(mapId);
  cached.delete(key); // 重新插入，保持最近用过的在后面
  cached.set(key, image);
  if (cached.size > MAX_CACHED) cached.delete(cached.keys().next().value);
  return image;
}
