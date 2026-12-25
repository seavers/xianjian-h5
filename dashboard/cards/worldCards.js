// 场景、物件与脚本的卡片
import { DIRECTIONS, getObjectStateName, getTriggerModeName } from '../../js/data/labels.js';
import { describeNpc, describeScene, formatTile } from '../../js/data/world.js';
import { loadMgo, loadMgoCount } from '../../js/resources/pal.js';
import { React, html } from '../ui/react.js';
import { Ref, useLinks } from '../ui/links.js';
import { Facts, Section, Sprite, Tag } from '../ui/widgets.js';
import { CardHead, ScriptRef } from './parts.js';

// ---- 物件 ----

function getNpcKind(npc) {
  if (npc.isPerson) return '人物';
  return npc.mgoId ? '人物或物品' : '看不见的触发点';
}

export function NpcCard({ id }) {
  const npc = useLinks().useData(() => describeNpc(id), [id]);
  if (!npc) return html`<p class="empty">没有编号为 #${id} 的物件</p>`;
  return html`
    <${CardHead} kind="物件" id=${id} name=${getNpcKind(npc)}
      picture=${npc.mgoId > 0 && html`<${Sprite} width=${88} height=${88} imageKey=${`${npc.mgoId}-${npc.frame}`} image=${() => loadMgo(npc.mgoId, npc.frame)} />`}>
      <div class="row">
        <${Tag} tone=${npc.isVisible ? 'good' : undefined}>${npc.nouse !== 0 ? `消失中，还剩 ${Math.abs(npc.nouse)} 帧` : getObjectStateName(npc.state)}</${Tag}>
        ${npc.trigScr > 0 && html`<${Tag}>${getTriggerModeName(npc.trigMode)}</${Tag}>`}
      </div>
    </${CardHead}>
    <${Section} title="资料">
      <${Facts} items=${[
        ['所在场景', npc.sceneId > 0 && html`<${Ref} kind="scene" id=${npc.sceneId}>#${npc.sceneId}</${Ref}>`],
        ['格子', formatTile(npc.tile)], ['地图像素坐标', `${npc.x}, ${npc.y}`], ['图层', npc.layer > 0x7FFF ? npc.layer - 0x10000 : npc.layer],
        ['触发脚本', npc.trigScr > 0 ? html`<${ScriptRef} id=${npc.trigScr} />` : '无'],
        ['自动脚本', npc.autoScr > 0 ? html`<${ScriptRef} id=${npc.autoScr} />` : '无'],
        ['朝向', npc.frameWalkCount > 0 && DIRECTIONS[npc.dir]],
        ['造型', npc.mgoId > 0 && `mgo.mkf #${npc.mgoId}，第 ${npc.frame} / ${loadMgoCount(npc.mgoId)} 帧`]
      ]} />
    </${Section}>
  `;
}

// ---- 场景 ----

export function SceneCard({ id }) {
  const { useData, formatScene } = useLinks();
  const scene = useData(() => {
    const info = describeScene(id);
    return info && { ...info, objects: info.objectIds.map(describeNpc).filter(Boolean).map(({ id: objectId, isPerson, isVisible, mgoId, frame, trigScr }) => ({ id: objectId, isPerson, isVisible, mgoId, frame, trigScr })) };
  }, [id]);
  if (!scene) return html`<p class="empty">没有编号为 #${id} 的场景</p>`;
  const people = scene.objects.filter(({ isPerson }) => isPerson);
  const others = scene.objects.filter(({ isPerson }) => !isPerson);
  const list = (objects) => html`<div class="row">${objects.map((object) => html`<${Ref} key=${object.id} kind="npc" id=${object.id} title=${object.isVisible ? '' : '现在看不见'}>#${object.id}</${Ref}>`)}</div>`;
  return html`
    <${CardHead} kind="场景" id=${id} name=${formatScene(id)} />
    <${Section} title="资料">
      <${Facts} items=${[
        ['地图', `#${scene.mapId}`],
        ['进入时执行', scene.enterScript > 0 ? html`<${ScriptRef} id=${scene.enterScript} />` : '无'],
        ['传送离开时执行', scene.exitScript > 0 ? html`<${ScriptRef} id=${scene.exitScript} />` : '无']
      ]} />
    </${Section}>
    <${Section} title="人物" count=${people.length}>
      <div class="row">${people.map((npc) => html`
        <span key=${npc.id} class="row-tight" style=${{ opacity: npc.isVisible ? 1 : 0.5 }}>
          <${Sprite} width=${36} imageKey=${`${npc.mgoId}-${npc.frame}`} image=${() => loadMgo(npc.mgoId, npc.frame)} /><${Ref} kind="npc" id=${npc.id}>#${npc.id}</${Ref}>
        </span>`)}</div>
    </${Section}>
    <${Section} title="物品、机关与触发点" count=${others.length}>${list(others)}</${Section}>
  `;
}
