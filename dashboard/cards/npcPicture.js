// 物件的小图。原版里约四分之一的物件没有自己的造型，看得到的东西是直接画在地图上的：
// 能得到物品的显示物品图标，其余的（出口、机关等）截取它所在位置的地图
import { describeItem, getObjectName } from '../../js/data/objects.js';
import { describeScene } from '../../js/data/world.js';
import { describePurpose } from '../../js/data/xref.js';
import { loadBall, loadMgo } from '../../js/resources/pal.js';
import { drawMapPatch } from '../ui/mapImage.js';
import { html } from '../ui/react.js';
import { Sprite } from '../ui/widgets.js';

const LARGE = 64; // 方框不小于这么多像素时，地图放大一倍来看

// npc 取自 describeNpc；key 相同则图相同，draw 按方框大小画出来，没有可画的返回 null
export function getNpcPicture({ id, mgoId, frame, x, y, sceneId }) {
  if (mgoId > 0) return { key: `mgo${mgoId}-${frame}`, draw: () => loadMgo(mgoId, frame) };
  const itemId = describePurpose(id).items.find((item) => describeItem(item).imageId > 0); // 鲤鱼、银杏果原版没有图标
  if (itemId) return { key: `item${itemId}`, title: getObjectName(itemId), draw: () => loadBall(describeItem(itemId).imageId) };
  const mapId = describeScene(sceneId)?.mapId;
  if (!mapId) return { key: 'none', draw: () => null };
  return { key: `map${mapId} ${x},${y}`, title: '它没有造型，这是那里的地图', draw: (size) => drawMapPatch(mapId, { x, y }, size >= LARGE ? size / 2 : size) };
}

export function NpcPicture({ npc, width }) {
  const { key, title, draw } = getNpcPicture(npc);
  return html`<${Sprite} width=${width} imageKey=${key} title=${title} image=${() => draw(width)} />`;
}
