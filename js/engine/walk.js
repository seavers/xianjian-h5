// 玩家控制的行走与碰触触发，每个逻辑帧各处理一次（对应 sdlpal 的 PAL_UpdateParty 与 PAL_GameUpdate）
import { getFrameWalkCount, refreshRoleFrame, refreshWalkFrame, setRolePos } from './actor.js';
import { isBlocked, isBlocker, toTile } from './obstacle.js';
import { standParty } from './party.js';
import { state } from './state.js';

// 方向编号：0 下、1 左、2 上、3 右
const DIRECTIONS = { down: 0, left: 1, up: 2, right: 3 };
const TOUCH_NEAR = 4; // trigMode 4 至 8 为碰触触发，数字越大范围越远

let isWalking = false;

const getLeader = () => state.party[0] || state.roles[0];

// 停步：收脚站好，并让下次起步先迈另一只脚
function standStill(leader) {
  isWalking = false;
  if (getFrameWalkCount(leader) <= 0) return;
  leader.count = ((leader.count ?? 0) & 2) ^ 2;
  leader.frame = 0;
  refreshRoleFrame(leader);
  standParty();
}

const STEP_X = [-16, -16, 16, 16];
const STEP_Y = [8, -8, -8, 8];

// 会走动的 NPC 压到主角身上时，把主角推到旁边能站的地方
export function stepAside() {
  for (let i = state.startEventId + 1; i <= state.endEventId; i++) {
    const obj = state.eventObjects[i];
    if (!obj || !isBlocker(obj) || !obj.mgoId) continue;
    const { x, y } = getLeader();
    if (Math.abs(obj.x - x) + Math.abs(obj.y - y) * 2 > 12) continue;
    for (let turn = 1; turn <= 4; turn++) {
      const dir = (obj.dir + turn) % 4;
      const [toX, toY] = [x + STEP_X[dir], y + STEP_Y[dir]];
      if (isBlocked(toX, toY)) continue;
      setRolePos(...toTile(toX, toY));
      break;
    }
  }
}

// 朝 direction 走一步，direction 为 null 表示没有按方向键；撞到障碍时只转身
export function walkParty(direction, canWalk) {
  const leader = getLeader();
  if (!leader) return;
  if (!direction) {
    if (isWalking) standStill(leader);
    return;
  }

  const dir = leader.dir = DIRECTIONS[direction];
  const x = state.mx * 32 + state.mhalf * 16 + (dir >= 2 ? 16 : -16);
  const y = state.my * 16 + state.mhalf * 8 + (dir === 0 || dir === 3 ? 8 : -8);
  const target = /** @type {const} */ ([Math.floor(x / 32), Math.floor(y / 16), x % 32 === 0 ? 0 : 1]);
  if (canWalk(...target) !== 0) {
    standStill(leader);
    return;
  }

  isWalking = true;
  refreshWalkFrame(leader);
  setRolePos(...target);
}

// 按确认键时依次调查的 13 个位置，由近到远：脚下，然后沿朝向展开 4 排、每排 3 个
export function getSearchPoints(x, y, dir) {
  const stepX = dir === 2 || dir === 3 ? 16 : -16;
  const stepY = dir === 0 || dir === 3 ? 8 : -8;
  const points = [{ x, y }];
  for (let i = 0; i < 4; i++) {
    const [baseX, baseY] = [x + stepX * i, y + stepY * i];
    points.push({ x: baseX + stepX, y: baseY + stepY }, { x: baseX, y: baseY + stepY * 2 }, { x: baseX + stepX * 2, y: baseY });
  }
  return points;
}

// 触发方式 1 至 3 的物件能被调查到第几个位置
export const getSearchReach = (trigMode) => trigMode * 6 - 4;

// 主角是否进入了物件的碰触范围
export function isTouching(obj) {
  if (obj.state <= 0 || obj.trigMode < TOUCH_NEAR || !obj.trigScr) return false;
  const x = state.mx * 32 + state.mhalf * 16;
  const y = state.my * 16 + state.mhalf * 8;
  return Math.abs(obj.x - x) + Math.abs(obj.y - y) * 2 < getTouchDistance(obj.trigMode);
}

// 碰触范围是菱形：横向距离加两倍纵向距离小于此值
export const getTouchDistance = (trigMode) => (trigMode - TOUCH_NEAR) * 32 + 16;

// 碰触到会走动的 NPC 时，主角站住，NPC 面向主角。返回是否需要重绘
export function faceTouchedNpc(npc) {
  if (!npc.frameWalkCount) return false;
  const leader = getLeader();
  const isBelow = leader.y > npc.y;
  if (leader.x > npc.x) npc.dir = isBelow ? 3 : 2;
  else npc.dir = isBelow ? 0 : 1;
  npc.frame = 0;
  refreshRoleFrame(npc);
  standStill(leader);
  return true;
}
