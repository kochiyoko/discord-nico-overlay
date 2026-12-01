import { homedir } from 'node:os';
import { join } from 'node:path';

export function dataDirectory(env = process.env) {
  return env.NICO_DATA_DIR || join(env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'DiscordNicoOverlay');
}
export function applicationPort(env = process.env) {
  const port = Number(env.PORT || 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORTは1〜65535で指定してください。');
  return port;
}
export const APP_ID = 'discord-nico-overlay';
