// 地图：看整张场景地图，点哪里就到哪里；地点书签与精确坐标也在这里
import { findSceneEntries, game } from '../../../js/debug/index.js';
import { describeNpc, describeScene, formatTile, toPixel, toTile } from '../../../js/data/world.js';
import { describePurpose, listEntrances } from '../../../js/data/xref.js';
import { useStatic } from '../../ui/links.js';
import { React, drawAndRestore, html } from '../../ui/react.js';
import { MAP_OFFSET, getMapImage } from '../../ui/mapImage.js';
import { Button, Check, Popover, blurInput } from '../../ui/widgets.js';
import { DEFAULT_PLACES, findPlaceError, formatScene, savePlaces, usePlaces } from '../../places.js';
import { getSelection, openObject, showToast, useStudio } from '../store.js';
import { runCommand, useGame } from '../useGame.js';

const { useEffect, useRef, useState } = React;

const COLOR = { person: '#ffd666', thing: '#ff8f8f', hidden: '#8ea0b8', leader: '#5dff9d', entry: '#5cdbd3', exit: '#82b6ff', place: '#c9a6ff', selected: '#ff7a45' };
const ZOOM = { min: 0.15, max: 4 };
const MAP_CENTER = { x: 1024, y: 1024 };
const PICK_RADIUS = 8; // 屏幕像素，离标记这么近算点中它
const DRAG_THRESHOLD = 4;

const TILE_RESULT = { wall: '，那里是障碍', blank: '，那里没有画面' };
export const describeLanding = (tile) => TILE_RESULT[tile] ?? '';

// 场景的入口：从别处过来会落在哪里
function getEntryMarks(sceneId, scripts) {
  const sources = new Map(findSceneEntries(scripts, sceneId).map((tile) => [formatTile(tile), { tile, from: new Set() }]));
  for (const { sceneId: from, landing } of listEntrances(sceneId)) {
    if (landing) sources.get(formatTile(landing))?.from.add(from);
  }
  return [...sources.values()].map(({ tile, from }) => ({
    ...toPixel(tile), label: from.size > 0 ? `从${[...from].slice(0, 2).map(formatScene).join('、')}${from.size > 2 ? '等处' : ''}来` : '入口', color: COLOR.entry
  }));
}

// 物件的标记：看不见而又通往别处的，就是出口
function getObjectMark({ id, x, y, state, mgoId }) {
  const { speaker, scenes } = describePurpose(id);
  const isExit = !mgoId && scenes.length > 0;
  const color = !(state > 0) ? COLOR.hidden : isExit ? COLOR.exit : mgoId ? COLOR.person : COLOR.thing;
  return { id, x, y, label: isExit ? `→${formatScene(scenes[0])}` : `${speaker}#${id}`, color, isExit };
}

// 场景里要标出来的东西，位置为地图像素
function getMarks(sceneId, places, showHidden) {
  const objects = describeScene(sceneId).objectIds.map(describeNpc)
    .filter(({ state, nouse }) => showHidden || (state > 0 && nouse === 0))
    .map(getObjectMark);
  return [
    ...places.filter((place) => place.sceneId === sceneId).map((place) => ({ ...toPixel(place), label: place.name, color: COLOR.place })),
    ...objects
  ];
}

const LABEL_HEIGHT = 14;

// 写出标签；会压住已经写好的标签时不写，放大后自然就有空位
function drawLabel(ctx, { label, color }, [x, y], written) {
  const box = { left: x + 8, right: x + 8 + ctx.measureText(label).width, top: y - LABEL_HEIGHT / 2, bottom: y + LABEL_HEIGHT / 2 };
  if (written.some((other) => box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom)) return;
  written.push(box);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#10141a';
  ctx.fillStyle = color;
  ctx.strokeText(label, box.left, y + 4);
  ctx.fillText(label, box.left, y + 4);
}

function drawMark(ctx, mark, [x, y], isChosen) {
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#10141a';
  ctx.fillStyle = isChosen ? COLOR.selected : mark.color;
  ctx.beginPath();
  ctx.arc(x, y, isChosen || mark.isLeader ? 6 : 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function MapView({ sceneId, isCurrent, showHidden, isFollowing, setIsFollowing }) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const view = useRef({ ...MAP_CENTER, zoom: 0.5 }); // 画面中心对应的地图像素，以及放大倍数
  const drag = useRef(null);
  const [cursor, setCursor] = useState(null);
  useStudio(); // 选中的对象变化时重画
  const places = usePlaces();
  const { mapId, paletteKey, leader } = useGame((state) => ({
    mapId: state.scenes[sceneId].mapId, paletteKey: `${state.paletteId}${state.fNightPalette ? ' 夜' : ''}`, leader: { x: state.mapX, y: state.mapY }
  }));
  const entries = useStatic(() => game.read((state) => getEntryMarks(sceneId, state.scripts)), [sceneId, places]);
  const objects = useGame(() => getMarks(sceneId, places, showHidden));
  const marks = [...entries, ...objects];
  const selection = getSelection();
  const isPinned = isCurrent && isFollowing;

  const toScreen = ({ x, y }) => {
    const { clientWidth, clientHeight } = containerRef.current;
    return /** @type {[number, number]} */ ([(x - view.current.x) * view.current.zoom + clientWidth / 2, (y - view.current.y) * view.current.zoom + clientHeight / 2]);
  };
  const toMap = (ev) => {
    const rect = containerRef.current.getBoundingClientRect();
    return {
      x: (ev.clientX - rect.left - rect.width / 2) / view.current.zoom + view.current.x,
      y: (ev.clientY - rect.top - rect.height / 2) / view.current.zoom + view.current.y
    };
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { clientWidth, clientHeight } = containerRef.current;
    const ratio = window.devicePixelRatio || 1;
    Object.assign(canvas, { width: clientWidth * ratio, height: clientHeight * ratio });
    Object.assign(canvas.style, { width: `${clientWidth}px`, height: `${clientHeight}px` });
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);

    const { zoom } = view.current;
    const image = getMapImage(mapId, paletteKey);
    const [left, top] = toScreen({ x: -MAP_OFFSET.x, y: -MAP_OFFSET.y });
    ctx.imageSmoothingEnabled = zoom < 1;
    ctx.drawImage(image, left, top, image.width * zoom, image.height * zoom);

    ctx.font = '600 11px -apple-system, "PingFang SC", sans-serif';
    const leaderMark = isCurrent ? [{ ...leader, label: '主角', color: COLOR.leader, isLeader: true }] : [];
    const isChosen = (mark) => mark.id !== undefined && selection?.kind === 'npc' && selection.id === mark.id;
    const all = [...marks, ...leaderMark];
    all.forEach((mark) => drawMark(ctx, mark, toScreen(mark), isChosen(mark)));

    // 重要的先写；缩得很小时不写普通物件的名字
    const getRank = (mark) => (isChosen(mark) || mark.isLeader ? 0 : mark.isExit ? 1 : mark.id === undefined ? 2 : zoom >= 0.4 ? 3 : null);
    const written = [];
    for (const rank of [0, 1, 2, 3]) {
      for (const mark of all) if (getRank(mark) === rank) drawLabel(ctx, isChosen(mark) ? { ...mark, color: COLOR.selected } : mark, toScreen(mark), written);
    }
  };

  // 看别的场景时，先对准它的入口
  useEffect(() => {
    if (!isCurrent) Object.assign(view.current, { x: marks[0]?.x ?? MAP_CENTER.x, y: marks[0]?.y ?? MAP_CENTER.y });
  }, [sceneId, isCurrent]);
  useEffect(() => {
    if (isPinned) Object.assign(view.current, leader);
  }, [leader, isPinned]);
  useEffect(() => drawAndRestore(canvasRef.current, draw));
  useEffect(() => {
    const observer = new ResizeObserver(draw);
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  });

  // anchor 为鼠标指着的位置，缩放时保持它不动
  const zoomBy = (factor, anchor = null) => {
    const { zoom, x, y } = view.current;
    const next = Math.min(ZOOM.max, Math.max(ZOOM.min, zoom * factor));
    const keep = 1 - zoom / next;
    view.current = anchor ? { zoom: next, x: x + (anchor.x - x) * keep, y: y + (anchor.y - y) * keep } : { zoom: next, x, y };
    draw();
  };
  const showWhole = () => {
    const { clientWidth, clientHeight } = containerRef.current;
    setIsFollowing(false);
    view.current = { ...MAP_CENTER, zoom: Math.min(clientWidth, clientHeight) / 2064 };
    draw();
  };

  // 滚轮要阻止页面滚动，React 的 onWheel 做不到
  useEffect(() => {
    const element = containerRef.current;
    const onWheel = (ev) => {
      ev.preventDefault();
      zoomBy(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.002)), isPinned ? null : toMap(ev));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  });

  const pickMark = (ev) => {
    const rect = containerRef.current.getBoundingClientRect();
    const [px, py] = [ev.clientX - rect.left, ev.clientY - rect.top];
    const found = marks.filter(({ id }) => id !== undefined)
      .map((mark) => {
        const [x, y] = toScreen(mark);
        return { mark, distance: Math.hypot(x - px, y - py) };
      })
      .filter(({ distance }) => distance <= PICK_RADIUS)
      .sort((a, b) => a.distance - b.distance);
    return found[0]?.mark ?? null;
  };

  const onClick = (ev) => {
    const mark = pickMark(ev);
    if (mark) {
      openObject('npc', mark.id);
      return;
    }
    const { x, y } = toMap(ev);
    const tile = toTile(x, y);
    if (isCurrent) runCommand('moveTo', tile, (result) => `已到 ${formatTile(tile)}${describeLanding(result.tile)}`);
    else runCommand('teleport', { sceneId, position: tile }, (result) => `已到${formatScene(sceneId)}（${formatTile(result.position)}）`);
  };

  const onPointerDown = (ev) => {
    if (ev.button !== 0) return;
    drag.current = { startX: ev.clientX, startY: ev.clientY, viewX: view.current.x, viewY: view.current.y, isMoving: false };
    ev.currentTarget.setPointerCapture(ev.pointerId);
  };
  const onPointerMove = (ev) => {
    const { x, y } = toMap(ev);
    setCursor(toTile(x, y));
    const { current } = drag;
    if (!current) return;
    const [dx, dy] = [ev.clientX - current.startX, ev.clientY - current.startY];
    if (!current.isMoving && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    current.isMoving = true;
    if (isFollowing) setIsFollowing(false);
    Object.assign(view.current, { x: current.viewX - dx / view.current.zoom, y: current.viewY - dy / view.current.zoom });
    draw();
  };
  const onPointerUp = (ev) => {
    const isClick = drag.current && !drag.current.isMoving;
    drag.current = null;
    if (isClick) onClick(ev);
  };

  return html`
    <div class="row">
      <${Button} title="缩小" onClick=${() => zoomBy(1 / 1.5)}>−</${Button}>
      <${Button} title="放大" onClick=${() => zoomBy(1.5)}>＋</${Button}>
      <${Button} onClick=${() => { view.current.zoom = 1; draw(); }}>原始大小</${Button}>
      <${Button} onClick=${showWhole}>整张地图</${Button}>
      <span class="dim nowrap">地图 #${mapId}${cursor && `　光标 ${formatTile(cursor)}`}</span>
    </div>
    <div class="map-view" ref=${containerRef} onPointerDown=${onPointerDown} onPointerMove=${onPointerMove} onPointerUp=${onPointerUp} onPointerLeave=${() => setCursor(null)}>
      <canvas ref=${canvasRef}></canvas>
      <div class="map-hint">点空地到那里，点标记看详情，拖动平移，滚轮缩放</div>
    </div>
  `;
}

// ---- 地点书签 ----

const toJson = (places) => JSON.stringify(places, null, 2);

function PlaceEditor({ close }) {
  const places = usePlaces();
  const [text, setText] = useState(() => toJson(places));
  const [error, setError] = useState(null);
  const save = () => {
    let next = null;
    let problem = null;
    try {
      next = JSON.parse(text);
      problem = findPlaceError(next);
    } catch (parseError) {
      problem = `格式有误：${parseError.message}`;
    }
    setError(problem);
    if (problem) return;
    savePlaces(next);
    showToast(`已保存 ${next.length} 个地点`);
    close();
  };
  return html`
    <div class="stack" style=${{ width: '360px' }}>
      <textarea class="input" rows="12" spellcheck="false" value=${text} onChange=${(ev) => setText(ev.target.value)}></textarea>
      ${error && html`<p class="bad">${error}</p>`}
      <div class="row">
        <${Button} tone="primary" onClick=${save}>保存</${Button}>
        <${Button} onClick=${() => setText(toJson(DEFAULT_PLACES))}>填入默认地点</${Button}>
      </div>
    </div>
  `;
}

function Places({ onView }) {
  const places = usePlaces();
  const here = useGame((state) => ({ sceneId: state.sceneId, x: state.mx, y: state.my, half: state.mhalf, isInGame: state.currentMode !== 'startup' }));
  const [name, setName] = useState('');
  const go = (place) => {
    onView(null);
    runCommand('teleport', { sceneId: place.sceneId, position: place }, `已到${place.name}`);
  };
  const add = (ev) => {
    ev.preventDefault();
    const { sceneId, x, y, half } = here;
    savePlaces([...places, { sceneId, x, y, half, name: name.trim() }]);
    showToast(`已记住“${name.trim()}”`);
    setName('');
  };
  return html`
    <div class="row">
      <span class="dim">地点</span>
      ${places.map((place, i) => html`
        <${Button} key=${i} title=${`场景 #${place.sceneId}（${formatTile(place)}）`} onClick=${() => go(place)}>${place.name}</${Button}>`)}
      <form class="row-tight" onSubmit=${add}>
        <input class="input" style=${{ width: '130px' }} placeholder="给这里起个名字" value=${name} onChange=${(ev) => setName(ev.target.value)} />
        <button class="btn" type="submit" disabled=${!here.isInGame || name.trim() === ''}>记住这里</button>
      </form>
      <${Popover} label="编辑">${(close) => html`<${PlaceEditor} close=${close} />`}</${Popover}>
    </div>
  `;
}

// ---- 场景与坐标 ----

const toInteger = (text) => (/^\d+$/.test(text) ? Number(text) : NaN);

function JumpForms({ viewed, onView }) {
  const [scene, setScene] = useState('');
  const [x, setX] = useState('');
  const [y, setY] = useState('');
  const [half, setHalf] = useState(false);
  const lastSceneId = useGame((state) => state.scenes.length - 1);
  const sceneId = toInteger(scene);
  const isValidScene = sceneId >= 1 && sceneId <= lastSceneId;

  const teleport = (ev) => {
    ev.preventDefault();
    blurInput();
    onView(null);
    runCommand('teleport', { sceneId }, ({ position }) => `已到${formatScene(sceneId)}（${formatTile(position)}）`);
  };
  const switchOnly = () => {
    onView(null);
    runCommand('switchScene', { sceneId }, ({ tile }) => `已切换到${formatScene(sceneId)}，坐标不变${describeLanding(tile)}`);
  };
  const move = (ev) => {
    ev.preventDefault();
    blurInput();
    const tile = { x: toInteger(x), y: toInteger(y), half: half ? 1 : 0 };
    runCommand('moveTo', tile, (result) => `已到 ${formatTile(tile)}${describeLanding(result.tile)}`);
  };

  return html`
    <div class="row">
      <form class="row-tight" onSubmit=${teleport}>
        <span class="dim">场景</span>
        <input class="input" type="number" min="1" max=${lastSceneId} placeholder=${`1～${lastSceneId}`} value=${scene} onChange=${(ev) => setScene(ev.target.value)} />
        <button class="btn" type="submit" disabled=${!isValidScene}>传送</button>
        <${Button} disabled=${!isValidScene} title="不移动主角，只换场景" onClick=${switchOnly}>只切换</${Button}>
        <${Button} disabled=${!isValidScene} title="不离开现在的场景" onClick=${() => onView(sceneId)}>只看地图</${Button}>
      </form>
      <form class="row-tight" onSubmit=${move}>
        <span class="dim">坐标</span>
        <input class="input" type="number" min="0" max="63" placeholder="X" value=${x} onChange=${(ev) => setX(ev.target.value)} />
        <input class="input" type="number" min="0" max="127" placeholder="Y" value=${y} onChange=${(ev) => setY(ev.target.value)} />
        <${Check} checked=${half} onChange=${setHalf}>半格</${Check}>
        <button class="btn" type="submit" disabled=${Number.isNaN(toInteger(x)) || Number.isNaN(toInteger(y))}>移动</button>
      </form>
    </div>
    ${viewed !== null && html`
      <div class="note row">正在看${formatScene(viewed)}，点地图会传送过去<${Button} onClick=${() => onView(null)}>回到当前场景</${Button}></div>`}
  `;
}

export function MapWorkspace() {
  const [viewed, setViewed] = useState(null); // 只看不去的场景；null 为当前场景
  const [showHidden, setShowHidden] = useState(false);
  const [isFollowing, setIsFollowing] = useState(true);
  const currentSceneId = useGame((state) => (state.currentMode === 'startup' ? 0 : state.sceneId));
  const sceneId = viewed ?? currentSceneId;
  return html`
    <div class="stack" style=${{ height: '100%' }}>
      <${Places} onView=${setViewed} />
      <${JumpForms} viewed=${viewed} onView=${setViewed} />
      <div class="row">
        <${Check} checked=${isFollowing} onChange=${setIsFollowing}>跟随主角</${Check}>
        <${Check} checked=${showHidden} onChange=${setShowHidden}>显示未出现的物件</${Check}>
      </div>
      ${sceneId > 0
        ? html`<${MapView} sceneId=${sceneId} isCurrent=${sceneId === currentSceneId} showHidden=${showHidden} isFollowing=${isFollowing} setIsFollowing=${setIsFollowing} />`
        : html`<p class="empty">还没有进入场景</p>`}
    </div>
  `;
}
