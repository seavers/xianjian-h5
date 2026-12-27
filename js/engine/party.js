// 队员与跟随者的站位（对应 sdlpal 的 PAL_UpdatePartyGestures）。
// 主角走动时，第二、三名队员并排跟在他身后，跟随者再往后一字排开；主角站着时他们保持原位，剧情可以单独摆他们的姿势
import { THREE_FRAME_WALK } from './actor.js';
import { isBlocked } from './obstacle.js';
import { state } from './state.js';

const STEP = { x: 16, y: 8 };
const MAX_HISTORY = 200;
const JUMP = 64; // 一次移动超过此距离算瞬移，重新列队

const isLeft = (dir) => dir === 0 || dir === 1; // 下、左
const isUp = (dir) => dir === 1 || dir === 2;   // 左、上
// 朝向 dir 时身后一步的位移
export const getBehind = (dir) => ({ x: isLeft(dir) ? STEP.x : -STEP.x, y: isUp(dir) ? STEP.y : -STEP.y });

let placedMembers = ''; // 上次站好位的是哪些人，有人入队或离队时重新站位

const getMembers = () => [...state.party.slice(1), ...state.followers].filter(Boolean);
const getMemberKey = () => [...state.party.slice(1).map((role) => role.index), 'f', ...state.followers.map((role) => role.tileId)].join();
const toPoint = ({ x, y, dir, frame, layer }) => ({ x, y, dir, frame, layer });

// 沿主角走过的路往回 distance（按纵向像素计）处的位置；dir 为到达该处时的朝向，leaving 为离开时的朝向
export function getTrailPoint(history, distance) {
  let passed = 0;
  for (let i = 0; i < history.length - 1; i++) {
    const [from, to] = [history[i], history[i + 1]];
    const length = Math.abs(from.y - to.y);
    if (length > 0 && passed + length >= distance) {
      const ratio = (distance - passed) / length;
      return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio, dir: to.dir, leaving: from.dir };
    }
    passed += length;
  }
  const last = history[history.length - 1];
  return { x: last.x, y: last.y, dir: last.dir, leaving: last.dir };
}

const getFrameCount = (role) => role.frameWalkCount || 3;

// phase 是迈步的第几拍（0 至 3），0 为站立
function setStep(role, dir, phase) {
  const count = getFrameCount(role);
  role.dir = dir;
  role.frame = dir * count + (count === 3 ? THREE_FRAME_WALK[phase] : phase % count);
}

// 队员并排站在主角两步之后的位置旁边，旁边有障碍就站到路上
function getMemberPosition(slot) {
  const base = getTrailPoint(state.roleHistory, STEP.y * 2);
  const isSideways = base.leaving === 1 || base.leaving === 3;
  const offset = slot === 2 ? { x: isSideways ? -STEP.x : STEP.x, y: STEP.y } : getBehind(base.leaving);
  const target = { x: base.x + offset.x, y: base.y + offset.y };
  return isBlocked(target.x, target.y) ? base : target;
}

const getFollowerPoint = (i) => getTrailPoint(state.roleHistory, STEP.y * (4 + i));

function placeWalking(leader) {
  const phase = Math.max(0, leader.count ?? 0) % 4;
  const facing = getTrailPoint(state.roleHistory, STEP.y * 2).dir;
  state.party.slice(1).forEach((role, i) => {
    const { x, y } = getMemberPosition(i + 1);
    Object.assign(role, { x, y, layer: leader.layer });
    setStep(role, facing, phase);
  });
  state.followers.forEach((role, i) => {
    const { x, y, leaving } = getFollowerPoint(i);
    Object.assign(role, { x, y, layer: leader.layer });
    setStep(role, leaving, (4 - phase) % 4); // 与主角迈相反的脚
  });
}

// 在主角身后排成一列，轨迹也照此补好。姿势不动，由剧情安排
export function lineUpParty(leader = state.party[0]) {
  const behind = getBehind(leader.dir);
  const getPoint = (i) => ({ ...toPoint(leader), x: leader.x + behind.x * i, y: leader.y + behind.y * i });
  state.roleHistory = Array.from({ length: state.party.length + state.followers.length + 5 }, (_, i) => getPoint(i));
  getMembers().forEach((role, i) => {
    const { x, y, layer } = getPoint(i + 1);
    Object.assign(role, { x, y, layer });
    role.dir ??= leader.dir;
    role.frame ??= 0;
  });
  placedMembers = getMemberKey();
}

// 每次重绘前调用：主角移动过，队伍就跟上
export function followLeader() {
  const leader = state.party[0];
  if (!leader) return;
  const last = state.roleHistory[0];
  const distance = last ? Math.abs(leader.x - last.x) + Math.abs(leader.y - last.y) * 2 : Infinity;
  if (distance > JUMP) {
    lineUpParty(leader);
    getMembers().forEach((role) => setStep(role, leader.dir || 0, 0));
    return;
  }

  if (distance > 0) {
    state.roleHistory.unshift(toPoint(leader));
    if (state.roleHistory.length > MAX_HISTORY) state.roleHistory.pop();
  } else {
    Object.assign(last, { dir: leader.dir, frame: leader.frame, layer: leader.layer });
  }
  if (distance === 0 && placedMembers === getMemberKey()) {
    getMembers().forEach((role) => { role.layer = leader.layer; });
    return;
  }
  placeWalking(leader);
  placedMembers = getMemberKey();
}

// 主角停步时，其他人也收脚站好
export function standParty() {
  if (state.roleHistory.length === 0) return;
  const facing = getTrailPoint(state.roleHistory, STEP.y * 2).dir;
  state.party.slice(1).forEach((role) => setStep(role, facing, 0));
  state.followers.forEach((role, i) => setStep(role, getFollowerPoint(i).leaving, 0));
}

// 所有人与主角重合，之后随走动逐渐散开（0xA1）
export function gatherParty() {
  const leader = state.party[0];
  state.roleHistory = Array.from({ length: state.party.length + state.followers.length + 5 }, () => toPoint(leader));
  setStep(leader, leader.dir, 0);
  getMembers().forEach((role) => {
    Object.assign(role, { x: leader.x, y: leader.y - 1, layer: leader.layer });
    setStep(role, leader.dir, 0);
  });
  placedMembers = getMemberKey();
}
