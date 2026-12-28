// 把整张场景地图拼成一张图。画一次要解码上千个图块，因此保留最近几张
import { loadGop, loadMap, u9s } from '../../js/resources/pal.js';

const GRID = 128;
// 图块以格子中心为准向左上各偏半格，拼图整体右移下移这么多，才不会切掉边缘
export const MAP_OFFSET = { x: 16, y: 8 };
const SIZE = { width: 2064, height: 2064 };
const MAX_CACHED = 4;

const cached = new Map();

// 画出地图的一块，left、top 为这一块在整张拼图里的位置
function draw(mapId, { left, top, width, height }) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d');
  const data = loadMap(mapId);
  const clamp = (value) => Math.min(GRID, Math.max(0, value));
  // 图块宽 32、高 15，奇数列再低 8；多算一圈，碰到边的都画上
  const columns = [clamp(Math.floor(left / 16) - 2), clamp(Math.ceil((left + width) / 16))];
  const rows = [clamp(Math.floor(top / 16) - 2), clamp(Math.ceil((top + height) / 16))];
  for (let y = rows[0]; y < rows[1]; y++) {
    for (let x = columns[0]; x < columns[1]; x++) {
      const index = y * GRID + x;
      const [tileLeft, tileTop] = [16 * x - left, 16 * y + (x % 2) * 8 - top];
      const ground = loadGop(mapId, u9s(data, index));
      if (ground) ctx.drawImage(ground, tileLeft, tileTop);
      const overlayId = u9s(data, index, 2) - 1;
      const overlay = overlayId >= 0 ? loadGop(mapId, overlayId) : null;
      if (overlay) ctx.drawImage(overlay, tileLeft, tileTop);
    }
  }
  return canvas;
}

// 以地图像素 (x, y) 为中心的一小块，只画用得到的图块
export const drawMapPatch = (mapId, { x, y }, size) =>
  draw(mapId, { left: Math.round(x + MAP_OFFSET.x - size / 2), top: Math.round(y + MAP_OFFSET.y - size / 2), width: size, height: size });

// paletteKey 区分白天黑夜等不同配色，调色板变了要重新画
export function getMapImage(mapId, paletteKey) {
  const key = `${mapId} ${paletteKey}`;
  let image = cached.get(key);
  if (!image) {
    image = draw(mapId, { left: 0, top: 0, ...SIZE });
    image.addEventListener('contextlost', () => cached.delete(key)); // 已被浏览器清空，下次重新画
  }
  cached.delete(key); // 重新插入，保持最近用过的在后面
  cached.set(key, image);
  if (cached.size > MAX_CACHED) cached.delete(cached.keys().next().value);
  return image;
}
