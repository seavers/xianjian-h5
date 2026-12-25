// 对象卡片的总表：开发页的检查器与资料库都从这里取
import { html } from '../ui/react.js';
import { EnemyCard, ItemCard, MagicCard, PoisonCard, StoreCard, TeamCard } from './objectCards.js';
import { RoleCard } from './roleCard.js';
import { ScriptCard } from './scriptCard.js';
import { NpcCard, SceneCard } from './worldCards.js';

const CARDS = {
  role: RoleCard, item: ItemCard, magic: MagicCard, enemy: EnemyCard, team: TeamCard, poison: PoisonCard, store: StoreCard, npc: NpcCard, scene: SceneCard,
  script: ScriptCard
};

export const hasCard = (kind) => Object.hasOwn(CARDS, kind);

// key 随对象变化，换一个对象时从头开始，不保留上一个的展开状态
export const ObjectCard = ({ kind, id }) => (hasCard(kind) ? html`<${CARDS[kind]} key=${`${kind} ${id}`} id=${id} />` : html`<p class="empty">这类对象还没有卡片</p>`);
