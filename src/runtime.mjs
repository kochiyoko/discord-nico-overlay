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
export function assertRuntime(version=process.versions.node){
  const [major,minor,patch]=version.split('.').map(Number);
  if((major===24&&minor>=23)||(major===26&&(minor>13||(minor===13&&patch>=1))))return;
  throw new Error('修正済みのNode.js 24.23.0以降の24系、または26.13.1以降の26系が必要です。Windows配布ZIPのStart.cmdを使ってください。');
}
