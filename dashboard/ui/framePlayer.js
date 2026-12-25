// 逐帧播放一组图片：可以暂停、拖到某一帧
import { React, html, useSpritePlayer } from './react.js';
import { Button, Sprite } from './widgets.js';

const { useState } = React;

// frames 为 { count, getFrame }；frameKey 变化表示换了一组图片
export function FramePlayer({ frameKey, frames, width = 160, height = 140, speed = 150 }) {
  const [isPlaying, setIsPlaying] = useState(true);
  const [frame, setFrame] = useSpritePlayer({ playSpeed: speed, isPlaying: isPlaying && frames.count > 1, maxFrames: frames.count, onFrameChange: undefined });
  const shown = frames.count ? frame % frames.count : 0;
  if (!frames.count) return html`<p class="dim">没有图片</p>`;
  return html`
    <div class="row" style=${{ alignItems: 'flex-end' }}>
      <${Sprite} width=${width} height=${height} imageKey=${`${frameKey}-${shown}`} image=${() => frames.getFrame(shown)} />
      ${frames.count > 1 && html`
        <div class="stack" style=${{ gap: '4px' }}>
          <span class="dim">第 ${shown + 1} / ${frames.count} 帧</span>
          <input type="range" min="0" max=${frames.count - 1} value=${shown} style=${{ width: '110px' }} aria-label="选择第几帧"
            onChange=${(ev) => { setIsPlaying(false); setFrame(Number(ev.target.value)); }} />
          <${Button} onClick=${() => setIsPlaying(!isPlaying)}>${isPlaying ? '停住' : '播放'}</${Button}>
        </div>`}
    </div>
  `;
}
