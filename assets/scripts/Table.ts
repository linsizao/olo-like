import { bounded, Ink, palette } from './Arena';
import { BoardTransition, blendColor, Movement, pauseGap, splitInk } from './BoardTransition';
import { field, pieceScale, Player, Point } from './Match';
import { Profile, StoragePort } from './Profile';
import { difficulties, Difficulty } from './ai/AIConfig';
import { GameSession } from './session/GameSession';
import { rules } from './Rules';
import { discColors, pickPlayerColors } from './PlayerColors';
import { TouchAudio } from './TouchAudio';
import type { ShareCard } from './WeChatShare';
export type { Ink } from './Arena';

type Page = 'menu'|'difficulty'|'play'|'pause'|'rules'|'result'|'settings'|'records';
type Control = { id:string; x:number; y:number; width:number; height:number; run:()=>void };
// Board units at a design height of 1024. Either seated player can pull toward themselves.
const seamHitRadius = 28;
const seamSlop = 6;
const pausePullDistance = 42;
const menuLinkSize = 42;
const menuRowSpacing = 88;
const levelColors = [discColors.green,discColors.blue,discColors.red];
const levelNames = { easy:['简单','Easy'], normal:['普通','Normal'], hard:['困难','Hard'] } as const;
const menuPalette = [discColors.blue.zone, discColors.green.zone, discColors.yellow.zone, discColors.red.zone];
function menuColor(time:number) {
  const phase=time/4, index=Math.floor(phase)%menuPalette.length;
  const from=menuPalette[index], to=menuPalette[(index+1)%menuPalette.length];
  const t=phase%1;
  return blendColor(from,to,t*t*(3-2*t));
}
export class Table {
  page: Page = 'menu';
  profile: Profile;
  audio: TouchAudio;
  private session: GameSession;
  private recordLevel?: Difficulty;
  revision = 0;
  private motion: BoardTransition | null = null;
  private menuTime = 0;
  private seriesWins: [number,number] = [0,0];
  private seriesStreak = 0;
  private lastRound: readonly [number,number] = [0,0];
  private roundRecorded = false;
  private controls: Control[] = [];
  private pressed = '';
  private start: Point | null = null;
  private seamGap: number | null = null;
  private scroll = 0;
  private scrollStart = 0;
  private slider: 'musicVolume'|'soundVolume'|null = null;
  private tr = (zh:string,en:string) => this.profile.options.english ? en : zh;
  private sound = (name:string,force?:number,size?:number) => this.audio.cue(name,force,size);
  constructor(storage?: StoragePort, private requestExit?: () => boolean, private share?: (card: ShareCard) => void) {
    this.profile = new Profile(storage); this.audio = new TouchAudio(this.profile.options);
    this.session = new GameSession(this.sound, [discColors.blue, discColors.red]);
  }
  get arena() { return this.session.arena; }
  get difficulty() { return this.session.difficulty; }
  private levelName(level: Difficulty) {
    const [zh,en] = levelNames[level];
    return this.tr(zh,en);
  }
  get match() { return this.arena.match; }
  private get winner(): Player | null {
    const [lower,upper]=this.lastRound;
    return lower===upper ? null : lower>upper ? 0 : 1;
  }
  shareCard(mode: 'auto' | 'score' = 'auto'): ShareCard {
    const english=this.profile.options.english, winner=this.winner;
    // 同屏分享卡包含双人文案，单人战绩只在本机显示。
    if (this.difficulty || this.page!=='result' || winner===null) return {kind:'menu',english};
    const colors=this.arena.colors;
    return {
      kind:mode==='auto' && this.seriesStreak>=2 ? 'streak' : 'score', english,
      score:[this.lastRound[winner],this.lastRound[1-winner]],
      colors:[colors[winner],colors[1-winner]], streak:this.seriesStreak
    };
  }
  private go(page: Page) {
    this.cancel(); this.controls = []; this.page = page; this.revision++;
  }
  get inSeries() { return this.page==='play' || this.page==='pause' || this.page==='result'; }
  get showsBoard() { return this.inSeries || this.motion?.kind==='leave'; }
  private slide(kind:Movement, page:Page, gap:number, wash:number) {
    this.go(page);
    this.motion=new BoardTransition(kind,gap,wash);
  }
  // 连局保留座位、难度和颜色，只轮换先手。
  private begin(next=false, level?: Difficulty) {
    const starter:Player=next?(1-this.match.starter) as Player:0;
    if (!next) this.seriesWins=[0,0];
    const layout = this.arena.layout;
    this.session=new GameSession(this.sound, next ? this.arena.colors : pickPlayerColors(),next ? this.difficulty : level);
    this.arena.layout = layout;
    this.match.player=this.match.starter=starter;
    this.roundRecorded=false;
    this.slide(next?'next':'enter','play',1,.24);
    this.sound('resume');
  }
  private pause() {
    const gap = this.seamGap ?? this.motion?.gap ?? 0;
    const wash = this.seamGap !== null ? gap/pauseGap : this.motion?.wash ?? 0;
    this.seamGap = null;
    this.slide('pause','pause',gap,wash);
    this.sound('pause');
  }
  private resume() {
    const gap = this.seamGap ?? pauseGap;
    this.seamGap = null;
    this.slide('resume','play',gap,gap/pauseGap);
    this.sound('resume');
  }
  private leave() {
    if (this.page==='pause') this.slide('leave','menu',this.motion?.gap??pauseGap,this.motion?.wash??1);
    else this.go('menu');
    this.seriesWins=[0,0];
    this.seriesStreak=0;
  }
  back() {
    if (this.page==='play') { this.pause(); return true; }
    if (this.page==='pause') {
      this.cancel();
      if (!this.requestExit?.()) this.leave();
      return true;
    }
    if (this.motion) return true;
    if (this.page==='result') { this.leave(); return true; }
    if (this.page==='menu') return false;
    this.go('menu'); return true;
  }
  background() { if (this.page==='play') this.pause(); this.cancel(); this.audio.sleep(true); }
  foreground() { this.audio.sleep(false); }
  cancel() {
    const paused = this.page==='pause';
    if (this.seamGap!==null && this.seamGap!==(paused?pauseGap:0)) {
      this.motion = new BoardTransition(paused?'pause':'resume',this.seamGap,this.seamGap/pauseGap);
    }
    this.seamGap = null;
    // 暂停或取消玩家触摸时，保留 AI 已经执行到一半的手势。
    if (this.session.humanTurn) this.arena.cancel();
    this.pressed=''; this.start=null; this.slider=null; this.revision++;
  }
  private hit(point:Point) { return this.controls.find(control=>Math.abs(point.x-control.x)<=control.width/2 && Math.abs(point.y-control.y)<=control.height/2); }
  private startsAtSeam(point: Point) {
    const distance = Math.abs(point.y-field.middle);
    if (this.page==='play') return distance <= seamHitRadius;
    return this.page==='pause' && Math.abs(distance-pauseGap*field.middle) <= seamHitRadius &&
      Math.abs(point.x-field.right/2) <= 28*pieceScale(field.right)+seamHitRadius;
  }
  down(point:Point) {
    this.audio.unlock(); this.start=point; this.revision++;
    if (this.motion) { this.start=null; return; }
    const hit=this.hit(point);
    if (hit) {
      this.pressed=hit.id;
      if (hit.id === 'musicVolume' || hit.id === 'soundVolume') { this.slider=hit.id; this.setVolume(point); }
      return;
    }
    if (this.page === 'rules') this.scrollStart=this.scroll;
    if (this.page === 'play' && this.session.humanTurn && !this.startsAtSeam(point)) this.arena.down(point);
  }
  private setVolume(point:Point) {
    if (!this.slider) return;
    this.profile.options[this.slider]=Math.round(100*bounded((point.x/field.right-0.15)/0.7,0,1))/100; this.profile.save();
  }
  move(point:Point) {
    if (!this.start) return;
    if (this.slider) { this.setVolume(point); return; }
    if (this.pressed) return;
    if (this.page === 'rules') this.scroll=bounded(this.scrollStart+this.start.y-point.y,0,(rules.length-1)*105-535);
    if (this.startsAtSeam(this.start)) {
      const dy = point.y-this.start.y;
      const paused = this.page==='pause';
      const distance = paused ? dy*Math.sign(field.middle-this.start.y) : Math.abs(dy);
      if (this.seamGap===null) {
        const dx = Math.abs(point.x-this.start.x);
        if (Math.max(dx,Math.abs(dy)) <= seamSlop) return;
        if (dx > Math.abs(dy)) { this.start=null; return; }
        if (distance <= seamSlop) return;
      }
      const travel = bounded((distance-seamSlop)/field.middle,0,pauseGap);
      this.seamGap = paused ? pauseGap-travel : travel;
    } else if (this.page==='play' && this.session.humanTurn) this.arena.move(point);
    this.revision++;
  }
  up(point:Point) {
    this.audio.unlock();
    if (!this.start) return;
    this.move(point);
    if (!this.start) return;
    if (this.seamGap !== null) {
      const paused = this.page==='pause';
      const travel = paused ? pauseGap-this.seamGap : this.seamGap;
      if (travel*field.middle < pausePullDistance) this.cancel();
      else if (paused) this.resume();
      else this.pause();
      return;
    }
    const pressed=this.pressed, hit=this.hit(point), slider=this.slider;
    this.pressed=''; this.start=null; this.slider=null;
    if (slider) { this.sound('select'); return; }
    if (pressed) {
      if (hit?.id===pressed) { this.sound('click'); hit.run(); }
      this.revision++; return;
    }
    if (this.page==='play' && this.session.humanTurn) this.arena.up(point);
    this.revision++;
  }
  private winningTrack() { return this.winner===null ? 'draw' : this.winner===0 ? 'blue' : 'red'; }
  tick(seconds:number) {
    const dt=bounded(seconds,0,0.1); this.revision++;
    if (this.page==='menu' || this.motion?.kind==='enter') this.menuTime+=dt;
    if (this.motion) {
      this.motion.elapsed+=dt;
      if (this.motion.elapsed>=this.motion.duration) this.motion=null;
    } else if (this.page==='play' && this.seamGap===null) {
      // 棋盘分开或暂停时，搜索、出手动画和物理一起冻结。
      this.session.tick(dt);
      if (this.match.phase==='over') {
        if (!this.roundRecorded) {
          const previousWinner=this.winner;
          this.lastRound=this.match.score();
          const winner=this.winner;
          if (winner!==null) this.seriesWins[winner]++;
          this.seriesStreak=winner===null ? 0 : winner===previousWinner ? this.seriesStreak+1 : 1;
          this.profile.finish(this.lastRound,this.difficulty);
          this.roundRecorded=true;
        }
        if (!this.arena.busy) { this.slide('finish','result',0,0); this.sound(this.winningTrack()); }
      }
    }
    const track = this.page==='result' ? this.winningTrack() :
      (this.page==='play' || this.page==='pause') ? 'quiet' : 'loop';
    this.audio.update(track);
  }
  draw(ink:Ink) {
    this.controls=[];
    const width=field.right, center=width/2, scale=pieceScale(width), tr=this.tr, colors=palette;
    const label=(y:number,value:string,size:number,color=colors.ink,x=center) => ink.text(x,y,value,size*scale,color);
    const register=(id:string,x:number,y:number,w:number,h:number,run:()=>void) => {
      if (!this.motion && this.seamGap===null) this.controls.push({id,x,y,width:w,height:h,run});
    };
    const link=(id:string,x:number,y:number,value:string,run:()=>void,w:number,h:number,size=28,color=colors.ink) => {
      label(y,value,this.pressed===id?size*0.94:size,color,x); register(id,x,y,w,h,run);
    };
    const button=(id:string,y:number,value:string,run:()=>void,h=68) =>
      link(id,center,y,value,run,width*0.81,h,32);
    const title=(name:string) => label(170,name,52);
    const home=()=>this.go('menu');
    const motion=this.motion, kind=motion?.kind;
    if (this.page==='play' && !motion && !this.seamGap) { this.arena.draw(ink); return; }
    const level=this.difficulty;
    const showDifficulty=this.page==='difficulty' || (kind==='enter' && !!level);
    const showMenu=this.page==='menu' || (kind==='enter' && !level);
    const showPause=this.page==='pause' || kind==='resume' || this.seamGap!==null;
    const showResult=this.page==='result' || kind==='next';
    const [lower,upper]=this.lastRound;
    const resultColor=this.winner===null?'#56989D':this.arena.colors[this.winner].disc;
    const pauseColor='#EADF66';
    const progress=motion?.progress??1;
    const menuTint=menuColor(this.menuTime);
    const backdrop=kind==='leave'?blendColor(pauseColor,menuTint,progress):
      showMenu?menuTint:showPause?pauseColor:
      showResult?blendColor(pauseColor,resultColor,kind==='finish'?progress:1):colors.paper;
    ink.rect(0,0,width,field.height,backdrop);
    if (showDifficulty) {
      // 用三种大小的圆片表示难度，圆片和文字都可以点。
      title(tr('单人挑战','Solo challenge'));
      difficulties.forEach((difficulty,index)=>{
        const y=306+index*180, size=[16,33,50][index]*scale;
        const color=levelColors[index];
        const radius=this.pressed===difficulty ? size*.9 : size;
        ink.dot(center,y,radius,color.disc);
        label(y+size+36,this.levelName(difficulty),34);
        register(difficulty,center,y+23,width*.7,158,()=>this.begin(false,difficulty));
      });
      button('back',913,tr('返回','Back'),home);
    } else if (showMenu) {
      if (kind==='leave' && progress<.4) {
        const fading=blendColor(colors.paper,backdrop,progress/.4);
        label(512,tr('继续','Continue'),menuLinkSize,fading,width*.30);
        label(512,tr('菜单','Menu'),menuLinkSize,fading,width*.70);
      }
      const items: [string,string,()=>void][]=[
        ['solo',tr('单人挑战','Solo challenge'),()=>this.go('difficulty')],
        ['start',this.share?tr('双人同屏','Local 2P'):tr('双人','2 Player'),()=>this.begin()],
        ['rules',tr('规则','Rules'),()=>{this.scroll=0;this.go('rules');}],
        ['settings',tr('设置','Settings'),()=>this.go('settings')],
        ['records',tr('记录','Records'),()=>{this.recordLevel=undefined;this.go('records');}]
      ];
      if (this.share) items.push(['share',tr('分享','Share'),()=>this.share?.(this.shareCard())]);
      const opacity=kind==='enter'?1-progress:
        kind==='leave'?bounded((progress-.4)/.6,0,1):1;
      const color=blendColor(backdrop,colors.paper,opacity);
      items.forEach(([id,value,run],index) => {
        const y=field.middle+(index-(items.length-1)/2)*menuRowSpacing-(this.share?0:32);
        link(id,center,y,value,run,width*.60,72,menuLinkSize,color);
      });
    } else if (showPause || showResult) {
      if (showResult) {
        ink.text(center,296,String(upper),280*scale,colors.paper,!level,true);
        ink.text(center,728,String(lower),280*scale,colors.paper,false,true);
        ink.text(width*.072,this.arena.layout.resultRow,String(this.seriesWins[1]),30*scale,colors.paper,!level);
        ink.text(width*.928,field.height-this.arena.layout.resultRow,String(this.seriesWins[0]),30*scale,colors.paper);
        // 单人结算页的双方分数都朝向下方玩家。
        if (level) {
          label(this.arena.layout.resultRow,'AI · '+this.levelName(level),32,colors.paper);
          label(field.height-this.arena.layout.resultRow,tr('你','You'),32,colors.paper);
        }
      }
      const canShare=showResult && !level && this.share && this.winner!==null;
      const y=canShare?474:showResult?491:512, height=canShare?78:110;
      link('continue',width*.30,y,showResult && level ? tr('再来一局','Rematch') : tr('继续','Continue'),()=>showResult?this.begin(true):this.resume(),width*.38,height,menuLinkSize,colors.paper);
      link('menu',width*.70,y,tr('菜单','Menu'),()=>this.leave(),width*.38,height,menuLinkSize,colors.paper);
      if (canShare) {
        const streak=this.seriesStreak>=2;
        link('shareScore',streak?width*.30:center,554,tr('分享比分','Share score'),
          ()=>this.share?.(this.shareCard('score')),width*.38,74,32,colors.paper);
        if (streak) link('shareStreak',width*.70,554,tr(`分享 ${this.seriesStreak} 连胜`,'Share streak'),
          ()=>this.share?.(this.shareCard()),width*.38,74,32,colors.paper);
      }
    }
    if (motion || showPause) {
      const gap = this.seamGap ?? motion?.gap ?? pauseGap;
      const wash = this.seamGap !== null ? gap/pauseGap : motion?.wash ?? 1;
      if (gap<1) {
        const shadow=(1-bounded(gap/(showPause || kind==='leave'?pauseGap:.84),0,1))*.63;
        if (gap>0 && shadow>0) ink.rect(0,field.middle*(1-gap),width,field.height*gap,
          '#000000'+Math.round(shadow*255).toString(16).padStart(2,'0'));
        this.arena.draw(splitInk(ink,gap,wash,this.arena.colors),kind!=='enter' && kind!=='next');
        if (showPause && gap>0) {
          const half = 28*scale, radius = 2*scale;
          const grip = blendColor(colors.paper,colors.muted,wash*.72);
          for (const y of [field.middle*(1-gap),field.middle*(1+gap)]) {
            ink.rect(center-half,y-radius,half*2,radius*2,grip);
            ink.dot(center-half,y,radius,grip);
            ink.dot(center+half,y,radius,grip);
          }
        }
      }
      return;
    }
    if (this.page==='rules') {
      title(tr('游戏规则','Rulebook'));
      rules.forEach((item,index)=>{
        const pos=273+index*105-this.scroll;
        if (pos>214 && pos<882) {
          label(pos,tr(item[0],item[2]),30);
          label(pos+39,tr(item[1],item[3]),23,colors.muted);
        }
      });
      button('back',957,tr('返回','Back'),home);
    } else if (this.page==='settings') {
      title(tr('本地设置','Settings'));
      const opts=this.profile.options;
      const toggle=(key:'music'|'sound'|'haptic'|'english',y:number,name:string)=>{
        const value=key==='english'?(opts.english?'English':'简体中文'):opts[key]?tr('开','On'):tr('关','Off');
        button(key,y,name+'      '+value,()=>{opts[key]=!opts[key];this.profile.save();},55);
      };
      const slider=(key:'musicVolume'|'soundVolume',y:number)=>{
        const amount=opts[key], left=width*0.15, length=width*0.7;
        ink.rect(left,y-2,length,4,colors.mist); ink.rect(left,y-2,length*amount,4,colors.accent);
        ink.dot(left+length*amount,y,10*scale,colors.ink); label(y+30,Math.round(amount*100)+'%',19,colors.muted);
        register(key,center,y,length+22*scale,48,()=>{});
      };
      toggle('music',305,tr('背景音乐','Music')); slider('musicVolume',374);
      toggle('sound',455,tr('操作音效','Sound')); slider('soundVolume',523);
      toggle('haptic',612,tr('震动反馈','Vibration')); toggle('english',688,tr('语言','Language'));
      button('back',945,tr('返回','Back'),home);
    } else if (this.page==='records') {
      title(tr('对局记录','Match records'));
      // 同屏和各档单人战绩分别读取，旧的同屏数据不参与单人统计。
      const selected=this.recordLevel;
      const record=selected ? this.profile.solo[selected] : this.profile.ledger;
      const tabs = [undefined,...difficulties];
      tabs.forEach((difficulty,index)=>{
        const x=width*(.17+.22*index);
        const active=selected===difficulty;
        const name=difficulty ? this.levelName(difficulty) : tr('双人','Local');
        link(difficulty??'local',x,266,name,()=>{this.recordLevel=difficulty;},width*.21,75,30,active?colors.ink:colors.muted);
        if (active) ink.rect(x-32*scale,294,64*scale,4*scale,difficulty?levelColors[index-1].disc:colors.ink);
      });
      label(380,String(record.games),85); label(450,tr('已完成对局','Completed matches'),26,colors.muted);
      const captions=selected ? [tr('胜','Wins'),tr('平','Draws'),tr('负','Losses')] :
        [tr('下方胜','Lower wins'),tr('平局','Draws'),tr('上方胜','Upper wins')];
      [record.blue,record.draws,record.red].forEach((value,index)=>{
        const x=width*(.24+.26*index);
        label(545,captions[index],25,colors.muted,x);
        label(600,String(value),45,colors.ink,x);
      });
      label(700,tr('累计得分','Lifetime points')+'     '+record.bluePoints+' : '+record.redPoints,28);
      label(765,tr('最高连胜','Longest streak')+'     '+record.best,28);
      button('back',917,tr('返回主菜单','Main menu'),home);
    }
  }
}
