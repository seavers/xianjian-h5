// 队伍站位测试：并排跟随、停步收脚、列队与重合，以及障碍检测
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import './helpers/battleEnv.js';

const { state } = await import('../js/engine/state.js');
const { followLeader, gatherParty, lineUpParty, standParty } = await import('../js/engine/party.js');
const { isBlocked, toTile } = await import('../js/engine/obstacle.js');
const { stepAside } = await import('../js/engine/walk.js');
const { refreshWalkFrame, resetWalkFrame } = await import('../js/engine/actor.js');

const member = (index) => ({ type: 'role', index, tileId: index, x: 0, y: 0, dir: 0, frame: 0, frameWalkCount: 3, count: 0 });
let leader, second, third, follower;

const isOpen = (x, y) => [-32, 0, 32].every((dx) => [-32, 0, 32].every((dy) => !isBlocked(x + dx, y + dy)));
function findOpenSpot() {
  for (let y = 320; y < 1700; y += 16) for (let x = 320; x < 1700; x += 32) if (isOpen(x, y)) return [x, y];
  throw new Error('地图上没有空地');
}

beforeEach(() => {
  [leader, second, third, follower] = [0, 1, 2, 3].map(member);
  Object.assign(state, { mapId: 12, party: [leader, second, third], followers: [follower], roleHistory: [], startEventId: 0, endEventId: 0, eventObjects: [null] });
  [leader.x, leader.y] = findOpenSpot();
});

function walk(steps, dir, dx, dy) {
  for (let i = 1; i <= steps; i++) {
    Object.assign(leader, { x: leader.x + dx, y: leader.y + dy, dir, count: i });
    followLeader();
  }
}
const offsets = () => [second, third, follower].map(({ x, y }) => [x - leader.x, y - leader.y]);

test('走动时第二、三人并排跟在后面，跟随者再往后', () => {
  const [x, y] = [leader.x, leader.y];
  followLeader();
  Object.assign(state, { mapId: 12 });
  leader.x = x - 16 * 6;
  leader.y = y - 8 * 6;
  lineUpParty();
  walk(6, 3, 16, 8);
  const [a, b, c] = offsets();
  assert.ok(a[0] < 0 && b[0] <= 0 && c[0] < 0, '都在主角身后');
  assert.deepEqual(c, [-64, -32], '跟随者在四步之后');
});

test('主角站着时队员保持剧情摆好的姿势，停步时收脚', () => {
  followLeader();
  walk(1, 3, 16, 8);
  standParty();
  assert.deepEqual([second, third].map(({ frame }) => frame % 3), [0, 0]);
  second.frame = 7;
  followLeader();
  assert.equal(second.frame, 7);
});

test('0xA1 全队重合，走开后又散开', () => {
  gatherParty();
  assert.deepEqual(offsets(), [[0, -1], [0, -1], [0, -1]]);
  followLeader();
  assert.deepEqual(offsets(), [[0, -1], [0, -1], [0, -1]], '站着不散开');
});

test('像素换算成菱形格子，地图之外都算障碍', () => {
  assert.deepEqual([toTile(320, 160), toTile(336, 168)], [[10, 10, 0], [10, 10, 1]]);
  assert.equal(isBlocked(-32, 160), true);
  assert.equal(isBlocked(320, 5000), true);
});

test('挡路的 NPC 压到主角身上时，把主角推到旁边；不挡路的不推', () => {
  const [x, y] = [leader.x, leader.y];
  const npc = { type: 'npc', id: 1, mgoId: 5, x, y, dir: 0, state: 1, nouse: 0 };
  Object.assign(state, { eventObjects: [null, npc], endEventId: 1, mapX: x, mapY: y });
  stepAside();
  assert.deepEqual([state.mapX, state.mapY], [x, y]);
  npc.state = 2;
  stepAside();
  assert.deepEqual([Math.abs(state.mapX - x), Math.abs(state.mapY - y)], [16, 8]);
});

test('每个朝向两帧的 NPC 走动时两帧交替，到站收脚', () => {
  const npc = { type: 'npc', dir: 1, frame: 0, frameWalkCount: 2 };
  const frames = [1, 2, 3].map(() => { refreshWalkFrame(npc); return npc.frame; });
  assert.deepEqual(frames, [2, 3, 2]);
  refreshWalkFrame(npc);
  resetWalkFrame(npc);
  assert.equal(npc.frame, 2);
});
