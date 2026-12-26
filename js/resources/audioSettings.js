// 音乐与音效各自的开关，记在浏览器里。游戏内系统菜单与页面上的声音按钮共用
const CHANNELS = ['music', 'effects'];
const listeners = [];

// 没有单独设过时，沿用旧版只有一个总开关时的设置
export const isAudioOn = (channel) => (localStorage.getItem(`${channel}_enabled`) ?? localStorage.getItem('sound_enabled')) !== 'false';
export const isAnyAudioOn = () => CHANNELS.some(isAudioOn);

export function setAudioOn(channel, isOn) {
  localStorage.setItem(`${channel}_enabled`, String(isOn));
  listeners.forEach((listener) => listener());
}

export const setAllAudioOn = (isOn) => CHANNELS.forEach((channel) => setAudioOn(channel, isOn));

export const onAudioChange = (listener) => listeners.push(listener);
