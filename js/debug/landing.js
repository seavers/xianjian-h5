// 传送落点计算：只依赖原版地图与脚本数据，不读写运行中的游戏状态
import { loadMkf } from '../resources/loader.js';
import { loadMap, loadMkf2 } from '../resources/pal.js';

const MAP_WIDTH = 64;    // 主角坐标 mx 的格数，每格 32px
const MAP_HEIGHT = 128;  // 主角坐标 my 的格数，每格 16px

const SET_POSITION = 0x46;
const SET_SCENE = 0x59;
// 0x00 / 0x01 / 0x02 都会结束一段脚本，配对时不能越过
const SCRIPT_ENDS = new Set([0x00, 0x01, 0x02]);
const PAIR_DISTANCE = 8;

// 部分地图用 0 号瓦片当草地等正常地面，只有当它是纯黑图块时，铺着它的格子才算空白
// 图块开头固定为：宽、高（4 字节）、跳过数、像素数（2 字节），随后是第一个像素的颜色
function isTileZeroBlack(mapId) {
  return loadMkf2(loadMkf('gop.mkf', mapId), 0).getByte(6) === 0;
}

// 判断地图某格的情况：'ok' 可站立 | 'wall' 障碍 | 'blank' 没有画面 | 'outside' 超出地图
export function inspectTile(mapId, { x, y, half }) {
  const isInside = [x, y, half].every(Number.isInteger)
    && x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT && (half === 0 || half === 1);
  if (!isInside) return 'outside';

  const data = loadMap(mapId);
  const offset = (y * 128 + x * 2 + half) * 4;
  const [ground, flags, overlay, overlayFlags] = [0, 1, 2, 3].map((i) => data.getByte(offset + i));
  if (flags & 0x20) return 'wall';

  const isTileZero = ground === 0 && !(flags & 0x10) && overlay === 0 && overlayFlags === 0;
  return isTileZero && isTileZeroBlack(mapId) ? 'blank' : 'ok';
}

// 从原版脚本中找出进入某场景时主角被放在哪里：即"切换场景"指令旁最近的"设置坐标"指令
export function findSceneEntries(scripts, sceneId) {
  const entries = [];
  for (let i = 0; i < scripts.length; i++) {
    if (scripts[i].code !== SET_SCENE || scripts[i].param1 !== sceneId) continue;

    let nearest = null;
    for (const direction of [1, -1]) {
      for (let distance = 1; distance <= PAIR_DISTANCE; distance++) {
        const script = scripts[i + direction * distance];
        if (!script || SCRIPT_ENDS.has(script.code) || script.code === SET_SCENE) break;
        if (script.code === SET_POSITION) {
          if (!nearest || distance < nearest.distance) nearest = { distance, script };
          break;
        }
      }
    }
    if (nearest) {
      const { param1: x, param2: y, param3: half } = nearest.script;
      entries.push({ x, y, half });
    }
  }
  return entries;
}

// 按像素距离找最近的可站立格，整张地图都不能站时返回 null
// 至少离开 minDistance（横向距离加两倍纵向距离，与碰触范围同一种算法）
function findNearestStandable(mapId, from, minDistance = 0) {
  const toPixel = ({ x, y, half }) => [x * 32 + half * 16, y * 16 + half * 8];
  const [fromX, fromY] = toPixel(from);
  let best = null;
  let bestDistance = Infinity;

  for (let y = 0; y < MAP_HEIGHT; y++) {
    for (let x = 0; x < MAP_WIDTH; x++) {
      for (const half of [0, 1]) {
        const [px, py] = toPixel({ x, y, half });
        const distance = Math.hypot(px - fromX, py - fromY);
        if (Math.abs(px - fromX) + Math.abs(py - fromY) * 2 < minDistance) continue;
        if (distance < bestDistance && inspectTile(mapId, { x, y, half }) === 'ok') {
          best = { x, y, half };
          bestDistance = distance;
        }
      }
    }
  }
  return best;
}

// 物件旁边能站立的最近位置，以及从那里看过去的朝向
export function findLandingBeside(mapId, target, minDistance) {
  const landing = findNearestStandable(mapId, target, minDistance);
  if (!landing) return null;
  const dx = (target.x - landing.x) * 32 + (target.half - landing.half) * 16;
  const dy = (target.y - landing.y) * 16 + (target.half - landing.half) * 8;
  const dir = dx > 0 ? (dy > 0 ? 3 : 2) : (dy > 0 ? 0 : 1);
  return { ...landing, dir };
}

// 选定落点：优先用指定坐标，其次用原版入口，都不能站时取最近的可站立格
export function findLanding({ mapId, sceneId, scripts, preferred }) {
  const candidates = [...(preferred ? [preferred] : []), ...findSceneEntries(scripts, sceneId)];
  const mapCenter = { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2, half: 0 };
  return candidates.find((tile) => inspectTile(mapId, tile) === 'ok')
    ?? findNearestStandable(mapId, candidates[0] ?? mapCenter);
}
