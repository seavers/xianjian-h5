import { isBlocked } from '../engine/obstacle.js';
import { followLeader } from '../engine/party.js';
import { state } from '../engine/state.js';
import { applyWave, stepShake } from './screenEffects.js';
import { loadMap, loadGop, loadMgo, loadFon, u9s, u3s, loadFbp } from '../resources/pal.js';

export const updateCount = [0, 0, 0];
let tiles = [];

// 缓存上一次绘制的背景状态
let lastMapId = null;
let lastMapX = null;
let lastMapY = null;
let lastNightPalette = null;
let isWaved = false; // 当前背景带着波纹，下一帧要重画干净

function drawImage(img, x, y, drawContext) {
  if (!img) return;

  const WIDTH = state.WIDTH;
  const HEIGHT = state.HEIGHT;
  const mapX = state.mapX;
  const mapY = state.mapY;

  if (x > mapX - WIDTH && x < mapX + WIDTH && y > mapY - HEIGHT && y < mapY + HEIGHT) {
    const ctx = drawContext || state.contexts.main;
    if (ctx) {
      ctx.drawImage(img, x - mapX + 0xA0, y - mapY + 0x70);
    }
  }
}

export function drawMapBack(forceUpdate) {
  const backCtx = state.contexts.back;
  if (!backCtx) return;

  // 1. 自动脏检查：如果镜头坐标、地图ID、调色板配置都未改变，跳过重绘背景
  if (!forceUpdate && !isWaved &&
    state.mapId === lastMapId &&
    state.mapX === lastMapX &&
    state.mapY === lastMapY &&
    state.fNightPalette === lastNightPalette
  ) {
    return;
  }

  const data = loadMap(state.mapId);
  const mapX = state.mapX;
  const mapY = state.mapY;

  // 2. 视口裁剪：计算当前 320x200 视口对应的 128x128 瓦片范围 (瓦片步长 16px)
  // 向外扩展 1~2 个瓦片进行容错，避免视野边缘露白
  const startX = Math.max(0, Math.floor((mapX - 0xA0) / 16) - 1);
  const endX = Math.min(127, startX + 22);
  
  const startY = Math.max(0, Math.floor((mapY - 0x70) / 16) - 1);
  const endY = Math.min(127, startY + 15);

  // 清除旧的背景
  backCtx.clearRect(0, 0, 320, 200);

  // 3. 局部按需渲染，直接将可视瓦片画入 backCtx 局部视口中
  for (let y = startY; y <= endY; y++) {
    for (let x = startX; x <= endX; x++) {
      const posX = 16 * x;
      const posY = 16 * y + (x % 2 === 0 ? 0 : 8);
      const index = y * 128 + x;

      // 绘制第一层背景瓦片
      const tileId1 = u9s(data, index);
      const img1 = loadGop(state.mapId, tileId1);
      if (img1) {
        backCtx.drawImage(img1, posX - 16 - mapX + 0xA0, posY - 8 - mapY + 0x70);
      }

      // 绘制第二层覆盖瓦片（如有）
      let tileId2 = u9s(data, index, 2);
      tileId2--;
      if (tileId2 !== -1) {
        const img2 = loadGop(state.mapId, tileId2);
        if (img2) {
          backCtx.drawImage(img2, posX - 16 - mapX + 0xA0, posY - 8 - mapY + 0x70);
        }
      }
    }
  }

  // 4. 更新上一次绘制的快照缓存
  lastMapId = state.mapId;
  lastMapX = state.mapX;
  lastMapY = state.mapY;
  lastNightPalette = state.fNightPalette;
  isWaved = applyWave(backCtx);
}

export function drawEventObject() {
  for (let i = state.startEventId + 1; i <= state.endEventId; i++) {
    const o = state.eventObjects[i];
    if (!o || o.mgoId === 0 || o.state <= 0 || o.nouse > 0) continue; // nouse 为负时只是暂停活动，仍然画出来

    const mgo = loadMgo(o.mgoId, o.frame);
    if (!mgo) continue;
    o.tile = mgo;
    tiles.push(o);
  }
}

export function drawMapFront() {
  const data = loadMap(state.mapId);

  // 起波纹时，前景瓦片只补画会挡住人物的那些，其余随背景一起波动
  const sprites = isWaved ? tiles.map(({ x, y, tile }) => ({ x, y, halfWidth: tile.width / 2, height: tile.height })) : [];
  const coversSprite = (x, y) => sprites.some((s) => Math.abs(s.x - x) < s.halfWidth + 16 && y + 8 > s.y - s.height && y - 32 < s.y);

  const startY = Math.max(0, state.my - 7);
  const endY = Math.min(127, state.my + 7);
  const startX = Math.max(0, state.mx * 2 - 10);
  const endX = Math.min(127, state.mx * 2 + 10);

  for (let y = startY; y < endY; y++) {
    for (let x = startX; x < endX; x++) {
      const index = y * 128 + x;
      const tileId1 = u9s(data, index);
      let tileId2 = u9s(data, index, 2);
      const zindex = u3s(data, index);
      const zindex2 = u3s(data, index, 2);

      const posX = 16 * x;
      const posY = 16 * y + (x % 2 === 0 ? 0 : 8);

      if (isWaved && !coversSprite(posX, posY)) continue;

      if (zindex > 0) {
        const img = loadGop(state.mapId, tileId1);
        tiles.push({
          type: 'tile',
          x: posX,
          y: posY,
          layer: zindex,
          tile: img,
          z: 0
        });
      }

      tileId2--;
      if (tileId2 === -1) continue;

      if (zindex2 > 0) {
        const img = loadGop(state.mapId, tileId2);
        tiles.push({
          type: 'tile',
          x: posX,
          y: posY,
          layer: zindex2,
          tile: img,
          z: 1 // 同层级时比较小 z
        });
      }
    }
  }
}

export function drawRole() {
  followLeader();
  const members = [...state.party, ...state.followers];
  for (const role of members) {
    if (role) {
      const roleImg = loadMgo(role.tileId, role.frame);
      if (roleImg) {
        role.tile = roleImg;
        role.type = 'role';
        tiles.push(role);
      }
    }
  }
}

export function drawMiddle() {
  // 层级核心排序算法
  tiles.sort((a, b) => {
    const al = a.layer > 256 ? a.layer - 65536 : a.layer;
    const bl = b.layer > 256 ? b.layer - 65536 : b.layer;
    return (a.y - b.y) / 8 + (al - bl) || a.y - b.y || ((a.z || 0) - (b.z || 0));
  });

  for (let i = 0; i < tiles.length; i++) {
    const o = tiles[i];
    if (!o.tile) continue; // 防御性判断：若图片资源加载失败，则跳过绘制

    if (o.type === 'tile') {
      drawImage(o.tile, o.x - o.tile.width / 2, o.y - o.tile.height + 7);
    } else if (o.type === 'npc') {
      drawImage(o.tile, o.x - o.tile.width / 2, o.y - o.tile.height + 7);
    } else if (o.type === 'role') {
      drawImage(o.tile, o.x - o.tile.width / 2, o.y - o.tile.height + 4);
    }
  }
}

// 核心屏幕同步重绘逻辑
export function renderScreen(refreshType) {
  const mainCtx = state.contexts.main;
  if (!mainCtx) return;

  // 步骤 2：如果是淡入淡出帧更新，直接在此返回，避免触动底下常规画面
  if (refreshType === 'fadeIn' || refreshType === 'fadeOut') {
    updateFadeInOut();
    updateCount[1]++;
    return ;
  }

  // 步骤 3：如果是战斗模式，常规重绘交由战斗系统的 draw() 完成
  if (state.currentMode === 'battle') {
    console.log('renderScreen 进入了 battle 分支，这个不应该的');
    return;
  }

  // 步骤 4：根据大地图刷新标记，载入并局部更新大地图背景瓦片
  updateCount[0]++;
  stepShake();
  drawMapBack(refreshType);

  // 步骤 5：如果当前有 FBP 背景图需要展示，直接在主屏幕绘制 FBP 图像，并跳过后续地图与实体绘制
  if (state.currentFbpId !== undefined && state.currentFbpId !== -1) {
    mainCtx.clearRect(0, 0, mainCtx.canvas.width, mainCtx.canvas.height);
    const fbpImg = loadFbp(state.currentFbpId);
    if (fbpImg) {
      mainCtx.drawImage(fbpImg, 0, 0);
    }
    updateCount[1]++;
    return;
  }

  // 步骤 6：收集并绘制大地图的前景瓦片与所有事件实体、主角及跟随者
  tiles = [];
  drawEventObject();
  drawRole();
  drawMapFront();
  
  mainCtx.clearRect(0, 0, mainCtx.canvas.width, mainCtx.canvas.height);
  drawMiddle();

  updateCount[1]++;
}

function updateFadeInOut() {
  const fadeCtx = state.contexts.fade;
  if (!fadeCtx) return;

  // 必须先清空 startup 层，防止半透明遮罩帧叠加
  fadeCtx.clearRect(0, 0, fadeCtx.canvas.width, fadeCtx.canvas.height);

  // 若处于渐变期间，根据当前透明度绘制半透明遮罩
  if (state.fadeAlpha > 0) {
    const color = state.fadeColor || '0, 0, 0';
    fadeCtx.fillStyle = `rgba(${color}, ${state.fadeAlpha})`;
    fadeCtx.fillRect(0, 0, fadeCtx.canvas.width, fadeCtx.canvas.height);
    fadeCtx.canvas.style.display = 'block';
  }
}

export function update(refreshType, callback) {
  // 普通画面重绘逻辑，直接同步完成
  renderScreen(refreshType);
  if (callback) callback();
}

// 0能走, 1不能走
export const canWalk = (x, y, half) => isBlocked(32 * x + 16 * half, 16 * y + 8 * half) ? 1 : 0;

export function drawMenu(drawContext, text, x, y, color) {
  for (let i = 0; i < text.length; i++) {
    const fonId = text.charCodeAt(i);
    const img = loadFon(fonId);
    if (img && drawContext) {
      drawContext.drawImage(img, x + i * 16, y);
    }
  }
}

export async function checkNeedDraw() {
  if (state.needToFadeIn) {
    state.fadeAlpha = 0;
    state.needToFadeIn = false;
    state.isPaused = false;
    updateFadeInOut();
  } else {
    update(true);
  }
}

export function clearDrawToBlack() {
  const backCtx = state.contexts.back;
  const mainCtx = state.contexts.main;
  if(!backCtx || !mainCtx) {
    return;
  }

  backCtx.clearRect(0, 0, 320, 200);
  mainCtx.clearRect(0, 0, mainCtx.canvas.width, mainCtx.canvas.height);
}
