// 障碍检测：地图格子与挡路的事件物件（对应 sdlpal 的 PAL_CheckObstacleWithRange）
import { loadMap } from '../resources/pal.js';
import { state } from './state.js';

const BLOCKER = 2; // 物件状态达到 2 就挡路，灵珠归位后的状态 3 也算
const MAP_SIZE = 128;

export const mod = (value, size) => ((value % size) + size) % size;

// 像素坐标落在哪个菱形格子里
export function toTile(px, py) {
  const x = Math.floor(px / 32);
  const y = Math.floor(py / 16);
  const [dx, dy] = [mod(px, 32), mod(py, 16) * 2];
  if (dx + dy < 16) return [x, y, 0];
  if (dx + dy >= 48) return [x + 1, y + 1, 0];
  if (32 - dx + dy < 16) return [x + 1, y, 0];
  if (32 - dx + dy < 48) return [x, y, 1];
  return [x, y + 1, 0];
}

function isTileBlocked(px, py) {
  const [x, y, half] = toTile(px, py);
  if (x < 0 || y < 0 || x * 2 + half >= MAP_SIZE || y >= MAP_SIZE) return true;
  return (loadMap(state.mapId).getByte((x * 2 + half + y * MAP_SIZE) * 4 + 1) & 0x20) !== 0;
}

export const isBlocker = (obj) => obj.state >= BLOCKER;

function hasBlocker(px, py, self) {
  for (let i = state.startEventId + 1; i <= state.endEventId; i++) {
    const obj = state.eventObjects[i];
    if (obj && obj !== self && isBlocker(obj) && Math.abs(obj.x - px) + Math.abs(obj.y - py) * 2 < 16) return true;
  }
  return false;
}

// self 是正在移动的物件，不会被自己挡住；checkObjects 为假时只看地图
export const isBlocked = (px, py, { self = null, checkObjects = true } = {}) =>
  isTileBlocked(px, py) || (checkObjects && hasBlocker(px, py, self));
