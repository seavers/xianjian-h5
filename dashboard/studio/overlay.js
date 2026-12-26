// 盖在游戏画面上的一层：标出物件编号、触发范围、选中的对象，并可以直接点选
// 自己有一张画布，不碰游戏的画面；游戏每画一帧就跟着重画一次
import { game } from '../../js/debug/index.js';
import { getRoleName } from '../../js/data/objects.js';
import { describeNpc } from '../../js/data/world.js';
import { describePurpose } from '../../js/data/xref.js';
import { getSearchPoints, getSearchReach, getTouchDistance } from '../../js/engine/walk.js';
import { loadMgo } from '../../js/resources/pal.js';
import { getStudio, isSelected, openObject, subscribeStudio } from './store.js';

const SCREEN = { width: 320, height: 200, leaderX: 160, leaderY: 112 }; // 主角固定画在屏幕的这个位置
const TILE_AREA = [16, 8]; // 一格是横 32 纵 16 的菱形，这里是半宽与半高
const COLOR = { normal: '#ffd666', hidden: '#8ea0b8', selected: '#ff7a45', range: '#5cdbd3' };

// 列表与画面共用的筛选条件
export const matchesFilter = (npc, { onlyPeople, onlyVisible, onlyTriggers }) =>
  (!onlyPeople || npc.isPerson) && (!onlyVisible || (npc.state > 0 && npc.nouse === 0)) && (!onlyTriggers || (npc.trigScr > 0 && npc.trigMode > 0));

// 画面上的物件，位置换算成 320×200 的屏幕坐标
function readObjects(state) {
  const objects = [];
  for (let id = state.startEventId + 1; id <= state.endEventId; id++) {
    const npc = describeNpc(id);
    if (!npc) continue;
    const x = npc.x - state.mapX + SCREEN.leaderX;
    const y = npc.y - state.mapY + SCREEN.leaderY;
    if (x < -40 || x > SCREEN.width + 40 || y < -40 || y > SCREEN.height + 80) continue;
    const image = npc.isVisible ? loadMgo(npc.mgoId, npc.frame) : null;
    objects.push({ kind: 'npc', id, npc, x, y, box: image ? [x - image.width / 2, y - image.height + 7, image.width, image.height] : [x - 8, y - 8, 16, 16] });
  }
  return objects;
}

// 队伍里的角色，脚下的位置与游戏画的一致
function readParty(state) {
  return state.party.flatMap((role) => {
    const image = loadMgo(role.tileId, role.frame);
    if (!image) return [];
    const x = role.x - state.mapX + SCREEN.leaderX;
    const y = role.y - state.mapY + SCREEN.leaderY;
    return [{ kind: 'role', id: role.index, x, y, box: [x - image.width / 2, y - image.height + 4, image.width, image.height] }];
  });
}

function readFighters(battle) {
  const toObject = (kind, getId) => (fighter, index) => {
    const [width, height] = [fighter.width || 40, fighter.height || 40];
    return { kind, id: getId(fighter), label: `${index + 1}`, x: fighter.x, y: fighter.y, box: [fighter.x - width / 2, fighter.y - height, width, height], hp: fighter.hp };
  };
  return [
    ...battle.enemies.map(toObject('enemy', ({ objId }) => objId)).filter(({ id, hp }) => id && hp > 0),
    ...battle.players.map(toObject('role', ({ index }) => index))
  ];
}

const readScreen = () => game.read((state, live) => {
  if (live.battle) return { mode: 'battle', objects: readFighters(live.battle) };
  const isCovered = state.currentFbpId !== -1 || state.uiMode === 'menu'; // 整屏图片或菜单、商店盖住了场景
  if (state.currentMode !== 'game' || isCovered) return { mode: 'none', objects: [] };
  return { mode: 'scene', objects: [...readObjects(state), ...readParty(state)] };
});

function drawDiamond(ctx, x, y, halfWidth, halfHeight) {
  ctx.beginPath();
  ctx.moveTo(x - halfWidth, y);
  ctx.lineTo(x, y - halfHeight);
  ctx.lineTo(x + halfWidth, y);
  ctx.lineTo(x, y + halfHeight);
  ctx.closePath();
}

// 主角站在哪些地方能触发它。碰触类是一整块菱形；调查类取决于朝向，画出四个朝向下能调查到它的格子
function drawRange(ctx, { npc, x, y }) {
  if (!npc.trigScr || !npc.trigMode || npc.state <= 0) return;
  ctx.fillStyle = COLOR.range;
  ctx.strokeStyle = COLOR.range;
  if (npc.trigMode >= 4) {
    const distance = getTouchDistance(npc.trigMode);
    drawDiamond(ctx, x, y, distance, distance / 2);
    ctx.globalAlpha = 0.18;
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.stroke();
  } else {
    const spots = new Map();
    for (const dir of [0, 1, 2, 3]) {
      getSearchPoints(0, 0, dir).slice(0, getSearchReach(npc.trigMode) + 1).forEach((point) => spots.set(`${point.x},${point.y}`, point));
    }
    ctx.globalAlpha = 0.2;
    for (const point of spots.values()) {
      drawDiamond(ctx, x - point.x, y - point.y, ...TILE_AREA);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function drawLabel(ctx, text, x, y, color) {
  ctx.font = '600 6px -apple-system, sans-serif';
  const width = ctx.measureText(text).width + 4;
  ctx.fillStyle = 'rgba(10, 13, 18, 0.8)';
  ctx.fillRect(x - width / 2, y - 7, width, 8);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y - 1);
}

export function initOverlay() {
  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('overlay'));
  const ctx = canvas.getContext('2d');
  let hovered = null;

  function draw() {
    if (canvas.hidden) return; // 工作台收起了
    const { clientWidth, clientHeight } = canvas;
    const ratio = window.devicePixelRatio || 1;
    const [width, height] = [Math.round(clientWidth * ratio), Math.round(clientHeight * ratio)];
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const { overlay } = getStudio();
    const { mode, objects } = readScreen();
    ctx.setTransform(width / SCREEN.width, 0, 0, height / SCREEN.height, 0, 0);
    ctx.lineWidth = 0.75;
    for (const object of objects) {
      const isChosen = isSelected(object.kind, object.id);
      const isHovered = hovered?.kind === object.kind && hovered.id === object.id;
      const isMarked = object.kind === 'npc' && matchesFilter(object.npc, overlay);
      if (object.kind === 'npc' && (isChosen || (isMarked && overlay.ranges))) drawRange(ctx, object);
      if (isChosen || isHovered) {
        ctx.strokeStyle = isChosen ? COLOR.selected : COLOR.normal;
        const [left, top, width, height] = object.box;
        ctx.strokeRect(left, top, width, height);
      }
      if (mode === 'scene' && (isChosen || isHovered || (isMarked && overlay.labels))) {
        const name = object.kind === 'role' ? getRoleName(object.id) : `${describePurpose(object.id).speaker}#${object.id}`;
        drawLabel(ctx, name, object.x, object.box[1], isChosen ? COLOR.selected : object.npc?.isVisible === false ? COLOR.hidden : COLOR.normal);
      }
    }
  }

  // 鼠标下的对象。重叠时取最前面的，也就是脚的位置最靠下的
  function findAt(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = (ev.clientX - rect.left) / rect.width * SCREEN.width;
    const y = (ev.clientY - rect.top) / rect.height * SCREEN.height;
    const { overlay } = getStudio();
    return readScreen().objects
      .filter(({ npc }) => !npc || npc.isVisible || (overlay.labels && matchesFilter(npc, overlay)))
      .filter(({ box }) => x >= box[0] && x <= box[0] + box[2] && y >= box[1] && y <= box[1] + box[3])
      .sort((a, b) => b.y - a.y)[0] ?? null;
  }

  canvas.addEventListener('mousemove', (ev) => {
    const found = findAt(ev);
    if (found?.kind === hovered?.kind && found?.id === hovered?.id) return;
    hovered = found;
    canvas.style.cursor = found ? 'pointer' : 'default';
    draw();
  });
  canvas.addEventListener('mouseleave', () => { hovered = null; draw(); });
  canvas.addEventListener('click', (ev) => {
    const found = findAt(ev);
    if (found) openObject(found.kind, found.id);
  });

  game.on('frame', draw);
  game.on('update', draw);
  subscribeStudio(draw);
}
