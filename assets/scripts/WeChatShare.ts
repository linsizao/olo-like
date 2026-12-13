import { palette } from './Arena';
import { discColors, PlayerColors } from './PlayerColors';

export type ShareCard = { english: boolean } & (
  { kind: 'menu' } |
  { kind: 'score' | 'streak'; score: readonly [number, number]; colors: PlayerColors; streak: number }
);
type Message = { title: string; imageUrl?: string };
interface ShareCanvas {
  width: number;
  height: number;
  getContext(type: '2d'): CanvasRenderingContext2D;
  toTempFilePathSync(options: { fileType: 'png'; destWidth: number; destHeight: number }): string;
}
interface ShareHost {
  createCanvas?(): ShareCanvas;
  shareAppMessage?(message: Message): void;
  showShareMenu?(options: { menus: string[] }): void;
  onShareAppMessage?(listener: () => Message): void;
  offShareAppMessage?(listener: () => Message): void;
  showToast?(options: { title: string; icon: 'none' }): void;
}
declare const wx: ShareHost | undefined;

function copy(card: ShareCard) {
  const english = card.english;
  if (card.kind === 'menu') return english
    ? { title: 'One phone, two players. Up for a game?', challenge: 'Up for a game?' }
    : { title: '一部手机，两个人，来一局？', challenge: '来一局？' };
  if (card.kind === 'streak') return english
    ? { title: `${card.streak} wins in a row. Can you stop me?`, challenge: `${card.streak} wins. Can you stop me?` }
    : { title: `已经连赢 ${card.streak} 局，谁来终结我？`, challenge: `${card.streak} 连胜，谁来终结？` };
  const score = card.score.join(':');
  return english
    ? { title: `I just won ${score}. Can you beat me?`, challenge: 'Can you beat me?' }
    : { title: `刚刚打出了 ${score}，你能赢我吗？`, challenge: '你能赢我吗？' };
}

function renderCard(canvas: ShareCanvas, card: ShareCard, challenge: string) {
  const colors = card.kind === 'menu' ? [discColors.blue, discColors.red] : card.colors;
  const scores = card.kind === 'menu' ? [1, 1] : card.score;
  const context = canvas.getContext('2d');
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const text = (value: string, left: number, top: number, size: number) => {
    context.fillStyle = palette.ink;
    context.font = `${size}px sans-serif`;
    context.fillText(value, left, top);
  };
  const circle = (left: number, top: number, radius: number, color: string) => {
    context.fillStyle = color;
    context.beginPath();
    context.arc(left, top, radius, 0, Math.PI * 2);
    context.fill();
  };
  colors.forEach((color, index) => {
    const center = 250 + index * 500;
    context.fillStyle = color.zone;
    context.fillRect(index * 500, 0, 500, 800);
    circle(center, 390, 178, palette.paper);
    circle(center, 390, 162, color.disc);
    text(String(scores[index]), center, 400, scores[index] > 9 ? 172 : 228);
  });
  if (card.kind === 'menu') text('VS', 500, 390, 76);
  else {
    circle(500, 354, 14, palette.ink);
    circle(500, 426, 14, palette.ink);
  }
  text(card.english ? 'Two players · One phone' : '一部手机 · 双人同屏', 500, 112, 48);
  text(challenge, 500, 675, card.english ? 56 : 68);
  return canvas.toTempFilePathSync({ fileType: 'png', destWidth: canvas.width, destHeight: canvas.height });
}

export class WeChatShare {
  private host = typeof wx === 'undefined' ? undefined : wx;
  private canvas?: ShareCanvas;
  private listener?: () => Message;

  readonly send = this.host?.shareAppMessage ? (card: ShareCard) => {
    try { this.host?.shareAppMessage?.(this.message(card)); }
    catch { this.host?.showToast?.({ title: card.english ? 'Sharing unavailable' : '暂时无法分享', icon: 'none' }); }
  } : undefined;

  start(current: () => ShareCard) {
    if (!this.host?.onShareAppMessage || this.listener) return;
    this.listener = () => this.message(current());
    try {
      this.host.onShareAppMessage(this.listener);
      this.host.showShareMenu?.({ menus: ['shareAppMessage'] });
    } catch {}
  }

  dispose() {
    if (this.listener) this.host?.offShareAppMessage?.(this.listener);
    this.listener = undefined;
    this.canvas = undefined;
  }

  private message(card: ShareCard): Message {
    const { title, challenge } = copy(card);
    const message: Message = { title: (card.english ? 'Local play · ' : '双人同屏｜') + title };
    try {
      if (!this.canvas && this.host?.createCanvas) {
        this.canvas = this.host.createCanvas();
        this.canvas.width = 1000;
        this.canvas.height = 800;
      }
      if (this.canvas) message.imageUrl = renderCard(this.canvas, card, challenge);
    } catch {}
    return message;
  }
}
