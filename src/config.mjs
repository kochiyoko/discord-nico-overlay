export const DEFAULTS = Object.freeze({
  streamkitUrl: '', fontSize: 76, duration: 4, fixedDuration: 3,
  opacity: 1, maxActive: 80, overflow: 'overlap', commands: true,
  showNames: false, ignoreBots: true, showGifs: true, delay: 0,
  blockedUsers: [], blockedWords: [], enabled: true,
});

export function parseStreamkitUrl(value) {
  const url = new URL(value);
  const match = url.pathname.match(/^\/overlay\/chat\/(\d{15,22})\/(\d{15,22})\/?$/);
  if (url.origin !== 'https://streamkit.discord.com' || !match || url.username || url.password) {
    throw new Error('StreamkitのChat Widget URLを指定してください。');
  }
  // Chatに不要な招待コードやVoice用パラメーターを保存・配信しない。
  return { url: `${url.origin}/overlay/chat/${match[1]}/${match[2]}?fade_chat=0`, guildId: match[1], channelId: match[2] };
}

export function validateConfig(input) {
  const config = { ...DEFAULTS };
  const ranges = { fontSize: [24, 120], duration: [2, 15], fixedDuration: [1, 15],
    opacity: [0.1, 1], maxActive: [5, 200], delay: [0, 30] };
  for (const [key, [min, max]] of Object.entries(ranges)) {
    const n = input[key] ?? DEFAULTS[key];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw new Error(`${key} は ${min}〜${max} の数値で指定してください。`);
    config[key] = key === 'maxActive' ? Math.floor(n) : n;
  }
  for (const key of ['commands', 'showNames', 'ignoreBots', 'showGifs', 'enabled']) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') throw new Error(`${key} が不正です。`);
    config[key] = input[key] ?? DEFAULTS[key];
  }
  if (input.overflow && !['overlap', 'drop'].includes(input.overflow)) throw new Error('混雑時の設定が不正です。');
  config.overflow = input.overflow ?? DEFAULTS.overflow;
  for (const key of ['blockedUsers', 'blockedWords']) {
    const list = input[key] ?? [];
    if (!Array.isArray(list) || list.length > 200 || list.some(v => typeof v !== 'string' || v.length > 200)) throw new Error('NG設定が長すぎます。');
    config[key] = [...new Set(list.map(v => v.trim()).filter(Boolean))];
  }
  config.streamkitUrl = input.streamkitUrl ? parseStreamkitUrl(input.streamkitUrl).url : '';
  return config;
}
