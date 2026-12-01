export const COLORS = Object.freeze({ white:'#ffffff', red:'#ff0000', pink:'#ff8080', orange:'#ffc000',
  yellow:'#ffff00', green:'#00ff00', cyan:'#00ffff', blue:'#0000ff', purple:'#c000ff', black:'#000000',
  white2:'#cccc99', red2:'#cc0033', pink2:'#ff33cc', orange2:'#ff6600', yellow2:'#999900',
  green2:'#00cc66', cyan2:'#00cccc', blue2:'#3399ff', purple2:'#6633cc', black2:'#666666' });
// HTML5系の互換実装で用いられる small:medium:big = 18:27:39。
export const RATIOS = { small: 18/27, medium: 1, big: 39/27 };

export function parseComment(value, commands = true) {
  let text = String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  const style = { position:'naka', size:'medium', color:'#ffffff', font:'gothic' };
  if (commands) {
    const match = text.match(/^\[([^\]\n]{1,160})\][ \t]*/);
    if (match) {
      const tokens = match[1].toLowerCase().trim().split(/\s+/);
      // 未知のコマンドを含む括弧は普通の本文として扱う。
      if (tokens.every(t => ['ue','shita','naka','small','medium','big','gothic','mincho'].includes(t) || Object.hasOwn(COLORS,t) || /^#[0-9a-f]{6}$/.test(t))) {
        for (const token of tokens) {
          if (['ue','shita','naka'].includes(token)) style.position=token;
          else if (Object.hasOwn(RATIOS,token)) style.size=token;
          else if (['gothic','mincho'].includes(token)) style.font=token;
          else style.color=COLORS[token] || token;
        }
        text=text.slice(match[0].length);
      }
    }
  }
  const lines = text.replace(/\r\n?/g,'\n').split('\n').slice(0,4);
  text=lines.map(line => Array.from(line).slice(0,120).join('')).join('\n');
  return { text, ...style };
}

// x(t) = x0 - v*t。画面にいる共通時間で二つの矩形が交差するかを調べる。
export function collides(a, b, now, gap = 8) {
  if (a.y + a.height + gap <= b.y || b.y + b.height + gap <= a.y) return false;
  const horizon = Math.min(a.end, b.end) - now;
  if (horizon <= 0) return false;
  const xA = a.x - a.velocity * (now - a.start);
  const xB = b.x - b.velocity * (now - b.start);
  const d0 = xB - xA;
  const d1 = d0 + (a.velocity - b.velocity) * horizon;
  return Math.max(d0,d1) > -b.width-gap && Math.min(d0,d1) < a.width+gap;
}

export class Layout {
  constructor(width=1920,height=1080) { this.width=width; this.height=height; this.active=[]; this.serial=0; }
  prune(now) { this.active=this.active.filter(item => item.end>now); }
  remove(id) { this.active=this.active.filter(item => item.id!==id); }
  clear() { this.active=[]; }
  place({id,width,height,position='naka',duration=4},now,overflow='overlap') {
    this.prune(now);
    const margin=12, gap=8;
    height=Math.min(height,this.height-margin*2);
    const item={id,width,height,position,start:now,end:now+duration,x:position==='naka'?this.width:(this.width-width)/2,
      velocity:position==='naka'?(this.width+width)/duration:0,y:margin,overlap:false};
    const bottom=this.height-margin-height;
    const candidates=position==='shita'
      ? [bottom,...this.active.map(a=>a.y-height-gap)].sort((a,b)=>b-a)
      : [margin,...this.active.map(a=>a.y+a.height+gap)].sort((a,b)=>a-b);
    const y=candidates.find(y => y>=margin && y<=bottom && !this.active.some(a=>collides(a,{...item,y},now,gap)));
    if (y !== undefined) item.y=y;
    else if (overflow==='drop') return null;
    else {
      // 空きがない時だけ弾幕へ。再現可能な位置分散と描画上限を併用する。
      item.y=margin+((this.serial++*0.61803398875)%1)*Math.max(0,bottom-margin);
      item.overlap=true;
    }
    this.active.push(item); return item;
  }
}
