/** Main menu -> chart -> voyage -> settlement. A shift in the restaurant is never touched. */
import { Voyage, GEAR, ROUTES, VOYAGE_VERSION, BOOST_MS } from './shared/voyage.js';
import { PAINTS, speedboat } from './speedboat.js';
import { Seascape } from './seascape.js';
import { drawChart, medal } from './chart.js';
import { api } from './net.js';
import { RegattaClient } from './regatta.js';
import { BestBoat, validTrace } from './ghost.js';

const $ = id => document.getElementById('v-'+id);
const saveKey = 'burgeria.voyage.v'+VOYAGE_VERSION;
const clamp = (n, min, max) => Number.isInteger(n) ? Math.min(Math.max(n,min),max) : min;
const write = (node,text) => { if(node.textContent!==text) node.textContent=text; };
const keyboard = '按 ← → 或 A D 换道，空格冲浪';
const touch = '点航道或左右滑动，能量满了点冲浪';
const gesture = () => matchMedia('(pointer: coarse)').matches ? touch : keyboard;

function loadProgress() {
  let saved;
  try { saved=JSON.parse(localStorage.getItem(saveKey)); } catch { /* fresh chart */ }
  const progress=ROUTES.map((_,i)=>{
    const record=saved?.progress?.[i];
    return {
      score:clamp(record?.score,0,999999), stars:clamp(record?.stars,0,3),
      trace:validTrace(i,record),
    };
  });
  const total=progress.reduce((sum,r)=>sum+r.stars,0);
  const paint=clamp(saved?.paint,0,PAINTS.length-1);
  return {progress,ghost:saved?.ghost!==false,paint:total>=PAINTS[paint].stars?paint:0,gear:clamp(saved?.gear,0,GEAR.length-1)};
}

export class VoyageScreen {
  constructor({audio,leave}) {
    this.audio=audio;
    this.leave=leave;
    this.phase='closed';
    this.pending=0;
    this.id=0;
    this.stored=true;
    this.settings=loadProgress();
    this.frame=this.frame.bind(this);
    this.menuHint();
    this.routes=ROUTES.map((_,i)=>{
      const element=document.createElement('button');
      element.onclick=()=>{this.id=i; this.chart(); this.audio.click();};
      $('routes').appendChild(element);
      return element;
    });
    this.gears=[...document.querySelectorAll('[data-gear]')];
    this.gears.forEach((btn,i)=>{
      btn.querySelector('b').textContent=GEAR[i].name;
      btn.querySelector('small').textContent=GEAR[i].note;
      btn.onclick=()=>{
        this.settings.gear=i;
        this.save(); this.dock(); this.audio.add();
      };
    });
    this.paints=PAINTS.map((color,i)=>{
      const btn=document.createElement('button');
      btn.style.backgroundColor=color.dark;
      btn.onclick=()=>{
        if(color.stars>this.total) {
          $('reward').textContent=color.name+'还差 '+(color.stars-this.total)+' 星';
          this.audio.click(); return;
        }
        this.settings.paint=i;
        this.save(); this.dock(); this.audio.pick();
      };
      $('colors').appendChild(btn);
      return btn;
    });
    $('home').onclick=()=>this.close();
    $('go').onclick=()=>this.start();
    $('duo').onclick=()=>this.challenge();
    $('ghost').onclick=()=>{
      this.settings.ghost=!this.settings.ghost;
      this.save();
      $('ghost').setAttribute('aria-pressed',String(this.settings.ghost));
      this.audio.click();
    };
    $('pause').onclick=()=>this.pause();
    $('return').onclick=()=>this.chart();
    $('retry').onclick=()=>this.start();
    $('ranks').onclick=()=>this.board();
    $('ok').onclick=()=>this.accept();
    for(const [id,action] of [['left',()=>this.steer(-1)],['right',()=>this.steer(1)],['boost',()=>this.input(3)]]){
      $(id).addEventListener('pointerdown',event=>{
        if (event.isPrimary && event.button===0) { event.preventDefault(); action(); }
      });
      $(id).addEventListener('click',event=>{if(!event.detail) action();});
    }
    const world=$('world');
    world.addEventListener('pointerdown',event=>{
      if (this.phase!=='race'||!event.isPrimary||event.button!==0) return;
      event.preventDefault();
      this.pointer={x:event.clientX,id:event.pointerId,swiped:false};
      world.setPointerCapture(event.pointerId);
    });
    world.addEventListener('pointermove',event=>{
      const p=this.pointer;
      if(!p||p.id!==event.pointerId) return;
      const dx=event.clientX-p.x;
      if(Math.abs(dx)>Math.min(64,world.clientWidth*.12)){
        this.steer(Math.sign(dx));
        p.x=event.clientX; p.swiped=true;
      }
    });
    world.addEventListener('pointerup',event=>{
      const p=this.pointer;
      if(!p||p.id!==event.pointerId) return;
      if(!p.swiped) {
        const rect=world.getBoundingClientRect();
        const x=event.clientX-rect.left-rect.width/2;
        const edge=this.scene.step*.41;
        this.input(x<-edge?0:x>edge?2:1);
      }
      this.pointer=null;
    });
    world.addEventListener('pointercancel',()=>{this.pointer=null;});
    window.addEventListener('resize',()=>{
      if(this.phase==='chart'||this.phase==='board') this.mapArt();
      if(this.phase==='pause'||this.phase==='end') this.draw();
    });
    document.addEventListener('visibilitychange',()=>{ if(!this.live&&document.hidden) this.pause(); });
    window.addEventListener('blur',()=>{if(!this.live) this.pause();});
    window.addEventListener('pagehide',()=>{ if(this.live) this.chart(); });
    document.addEventListener('storage',e=>{
      if(e.key===saveKey && ['closed','chart'].includes(this.phase)) {
        this.settings=loadProgress(); this.menuHint();
        if(this.phase==='chart') this.chart();
      }
    });
  }

  get total() { return this.settings.progress.reduce((n,r)=>n+r.stars,0); }
  get unlocked() {
    const next=this.settings.progress.findIndex(r=>!r.stars);
    return next===-1?ROUTES.length-1:next;
  }

  save() {
    // A second tab may have just improved an earlier stage.
    const other=loadProgress();
    this.settings.progress.forEach((r,i)=>{
      const best=other.progress[i];
      if(best.score>r.score || (best.score===r.score && !r.trace)) r.trace=best.trace;
      r.score=Math.max(r.score,best.score);
      r.stars=Math.max(r.stars,other.progress[i].stars);
    });
    try {localStorage.setItem(saveKey,JSON.stringify(this.settings)); this.stored=true;}
    catch { this.stored=false; }
    this.menuHint();
  }

  menuHint() {
    document.querySelector('#btn-voyage small').textContent=this.total ? '★ '+this.total+'/15' : '新 · 5 关';
  }

  open(player) {
    this.player=player;
    this.settings= this.stored ? loadProgress() : this.settings;
    this.id=this.unlocked;
    this.chart();
  }

  stop() {
    $('race').inert=$('map').inert=false;
    cancelAnimationFrame(this.raf);
    this.pointer=null;
    this.pending++;
  }

  close() {
    this.stop();
    this.phase='closed';
    this.audio.click();
    this.leave();
  }

  challenge() {
    this.live?.reset();
    this.live=new RegattaClient(this);
    this.live.open();
  }

  chart() {
    this.live?.reset();
    this.live=null;
    this.stop();
    this.phase='chart';
    $('map').hidden=false;
    $('race').hidden=$('shade').hidden=true;
    const id=this.id, route=ROUTES[id], locked=id>this.unlocked;
    const current=this.settings.progress[id];
    $('total').textContent=this.total+' / 15';
    $('stage').textContent='第 '+(id+1)+' 站  /  共 5 站';
    $('place').textContent=route.name;
    $('story').textContent=route.story;
    $('ghost').hidden=!current.trace || locked;
    $('ghost').setAttribute('aria-pressed',String(this.settings.ghost));
    $('goal').textContent=current.trace?'过关 '+route.goal+'/'+route.stops+' 单':'送达 '+route.goal+' / '+route.stops+' 单过关';
    $('best').textContent=current.score?'最佳 '+current.score:'尚未通关';
    $('duo').disabled=$('go').disabled=locked;
    $('go').textContent=locked?'先完成「'+ROUTES[id-1].name+'」':current.stars?'再闯一次':'开船出发';
    if(!locked) {
      const arrow = document.createElement('i');
      arrow.className='play-triangle'; $('go').appendChild(arrow);
    }
    this.mapArt(); this.dock();
    $('map').querySelector('.v-detail').scrollTop=0;
  }

  mapArt() { drawChart($('chart-art'),this.routes,this.id,this.settings.progress,this.unlocked); }

  dock() {
    const {gear,paint}=this.settings;
    this.gears.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(gear===i)));
    this.paints.forEach((btn,i)=>{
      const item=PAINTS[i];
      const locked=item.stars>this.total;
      btn.title=item.name+(locked?' · 收集 '+item.stars+' 星解锁':'');
      btn.setAttribute('aria-label',btn.title);
      btn.setAttribute('aria-pressed',String(paint===i));
      btn.innerHTML=locked?'<i class="v-lock"></i>':'';
    });
    const c=$('boat').getContext('2d');
    c.clearRect(0,0,280,235);
    c.lineJoin=c.lineCap='round';
    speedboat(c,144,161,1.31,1,-.56,paint,false,false);
    const next=PAINTS.find(color=>color.stars>this.total);
    $('reward').textContent=!this.stored?'存储空间不足，进度仅本页有效':next?next.stars+' 星解锁'+next.name:'全部涂装已解锁';
  }

  start() {
    if(this.id>this.unlocked) return;
    this.stop();
    this.audio.unlock(); this.audio.start();
    $('map').hidden=$('shade').hidden=true;
    $('race').hidden=false;
    this.game=new Voyage(this.live?.route??this.id,this.live?.gear??this.settings.gear);
    const trace=this.settings.progress[this.id].trace;
    this.ghost=(!this.live && this.settings.ghost && trace) ? new BestBoat(this.id,trace) : null;
    $('race').classList.toggle('has-ghost',!!this.ghost);
    this.scene ??= new Seascape($('world'),$('water'));
    this.lastEvent=null;
    this.slow=0;
    if(this.live) this.phase='lineup';
    this.draw();
    if(!this.live) this.run();
  }

  run(delay=0) {
    this.phase='race';
    this.origin=performance.now()+delay-this.game.time;
    this.raf=requestAnimationFrame(this.frame);
  }

  elapsed() { return Math.max(this.game.time,Math.round(performance.now()-this.origin)); }

  frame() {
    if(this.phase!=='race') return;
    const g=this.game, time=this.elapsed();
    if(!this.live && time-g.time>1400) { this.pause(); return; }
    if(time-g.time>42 && this.scene.sea.cap>290000) {
      if(++this.slow>12) { this.scene.sea.cap=285000; this.slow=0; }
    } else this.slow=Math.max(0,this.slow-1);
    g.advance(time);
    this.draw();
    if(g.ended) {
      if(this.live) { this.phase='referee'; $('coach').textContent='等待裁判确认…'; }
      else this.finish();
      return;
    }
    this.raf=requestAnimationFrame(this.frame);
  }

  draw() {
    const g=this.game;
    this.ghost?.advance(g.time);
    this.scene.draw(g,this.settings.paint,this.live || this.ghost);
    const last=g.events.at(-1);
    if(last && last!==this.lastEvent) {
      const sounds={hit:'burn',delivery:'perfect',food:'add',star:'money',boost:'start',block:'flip',
        heart:'bell',bolt:'ready',ramp:'squirt',miss:'error'};
      this.audio[sounds[last.kind]]?.();
      this.lastEvent=last;
    }
    const health='♥'.repeat(g.lives)+'<i>'+'♥'.repeat(3-g.lives)+'</i>';
    if($('health').innerHTML!==health) $('health').innerHTML=health;
    write($('score'),String(g.score));
    write($('combo'),g.combo>=2?g.combo+' 连击  ×'+g.multiplier:'');
    const next=g.nextPier;
    const showGoal=!this.live && g.delivered<g.route.goal;
    write($('orders'),(showGoal?'目标 ':'送达 ')+g.delivered+' / '+(showGoal?g.route.goal:g.route.stops)+' 单');
    write($('cargo'),'汉堡 '+g.cargo+'/3'+(next?'  ·  下站需 '+next.count+' 个':'  ·  已到港'));
    const percent=g.active?(g.boostEnd-g.time)/BOOST_MS:g.energy/100;
    $('boost').firstElementChild.style.transform='scaleX('+percent+')';
    $('boost').classList.toggle('ready',percent===1&&!g.active);
    write($('boost').lastElementChild,g.active?'冲浪中！':g.energy===100?'超级冲浪！':'冲浪 '+g.energy+'%');
    document.querySelector('.v-ticker i').style.transform='scaleX('+g.time/g.duration+')';
    let hint='';
    if(g.id===0) {
      if(g.time<3200) hint=gesture();
      else if(g.time<6500) hint='接住汉堡，再去客人那条航道';
      else if(g.time<8410) hint='第一位客人在右边！';
      else if(g.time<11100) hint='避开浮箱，捡星星攒能量';
      else if(g.energy===100 && !g.boosts) hint='点冲浪或按空格，短暂无敌并自动接餐';
    } else if(g.id!==4 && g.time<2700) hint=g.route.story;
    if(this.ghost) hint='纪录艇 '+this.ghost.rival.delivered+' 单 · '+this.ghost.difference(g.score);
    if(this.live) hint=this.phase==='lineup'?this.live.opponent+' 已就位':this.live.hint();
    write($('coach'),hint);
  }

  input(code) {
    if(this.phase!=='race') return;
    const g=this.game;
    if(this.live && performance.now()<this.origin) return;
    if(g.input(this.elapsed(),code)) {
      if(this.live) this.live.send({t:'race_move',at:g.time,code});
      if(code!==3) this.audio.click();
    } else if(code===3&&!g.active) this.audio.error();
  }
  steer(delta) {
    if(this.phase==='race') this.input(clamp(this.game.lane+delta,0,2));
  }

  panel(phase,title,primary,again=false,back=true) {
    this.stop();
    this.phase=phase;
    $('race').inert=$('map').inert=true;
    $('shade').hidden=false;
    $('title').textContent=title;
    $('summary').replaceChildren();
    $('note').textContent='';
    $('ok').textContent=primary;
    $('retry').hidden=!again;
    $('return').hidden=!back;
    $('ok').focus({preventScroll:true});
    document.querySelector('#v-shade .v-panel').scrollTop=0;
    return this.pending;
  }

  pause() {
    if(this.live && ['lineup','race','referee'].includes(this.phase)) return this.live.withdraw();
    if(this.phase!=='race') return;
    this.panel('pause','暂停航行','继续航行',true);
    const sea=this.scene.sea;
    $('summary').textContent=gesture()+'。接汉堡装船，按数量送到码头。冲浪期间自动收集、无敌并交餐。';
    const toggle=document.createElement('button');
    toggle.className='v-setting';
    const label=()=>{toggle.textContent=sea.available?'海水效果 · '+(sea.enabled?'WebGL 2':'手绘'):'手绘海面 · 设备未启用 WebGL 2';};
    toggle.disabled=!sea.available;
    toggle.onclick=()=>{sea.high=!sea.high; this.draw(); label();};
    label(); $('summary').appendChild(toggle);
    $('note').textContent=GEAR[this.game.gear].name+' · '+GEAR[this.game.gear].note;
  }

  accept() {
    if(this.phase==='duo') return this.live.connect();
    if(this.phase==='waiting'||this.phase==='duoEnd') return this.challenge();
    if(this.phase==='pause') {
      $('race').inert=false;
      $('shade').hidden=true; this.run();
    } else if(this.phase==='board') {
      this.chart(); $('ranks').focus({preventScroll:true});
    } else if(this.phase==='end') {
      if(!this.game.passed) this.start();
      else {
        this.id=Math.min(ROUTES.length-1,this.id+1);
        this.chart();
      }
    }
  }

  async board() {
    const ticket=this.panel('board',ROUTES[this.id].name+' · 前十','返回海图',false,false);
    $('note').textContent='正在查看战绩…';
    try {
      const {rows}=await api.voyageBoard(this.id);
      if(this.pending!==ticket) return;
      let rank=0;
      rows.forEach((row,i)=>{
        if(row.score!==rows[i-1]?.score) rank=i+1;
        const div=document.createElement('div');
        div.className='v-ranking';
        for(const [k,v] of [rank,row.player,'★'.repeat(row.stars),row.score].entries()) {
          const node=document.createElement(k===3?'b':'span');
          node.textContent=v;
          div.appendChild(node);
        }
        $('summary').appendChild(div);
      });
      $('note').textContent=rows.length?'按昵称保留最高分与最多星章':'还没有人上榜，来当第一个吧！';
    } catch {
      if(this.pending===ticket) $('note').textContent='排行榜暂时不可用，仍可在本机闯关。';
    }
  }

  async finish() {
    const g=this.game, final=g.id===ROUTES.length-1, passed=g.passed;
    const title=passed?(final?'击退章鱼，航线全通！':'顺利靠岸！'):(g.lives?'还差 '+(g.route.goal-g.delivered)+' 单':'快艇需要修理');
    const ticket=this.panel('end',title,passed?(final?'返回海图':'下一站 · '+ROUTES[g.id+1].place):'重新挑战',passed,!passed||!final);
    const marks=[['达标',passed],['无伤',passed&&!g.damage],['全送达',passed&&g.delivered===g.route.stops]];
    $('summary').innerHTML='<strong>'+g.score+' 分</strong><div class="v-trio">'+
      marks.map(([label,won])=>'<div>'+medal(won)+label+'</div>').join('')+
      '</div>送达 '+g.delivered+' / '+g.route.stops+' 单　最高 '+g.longest+' 连击';
    if(this.ghost) {
      const comparison=document.createElement('div');
      comparison.className='v-comparison';
      comparison.textContent=(g.lives?'与纪录艇相比':'失事时与纪录艇相比')+' · '+this.ghost.difference(g.score);
      $('summary').appendChild(comparison);
    }
    if(!passed) {
      this.audio.lose();
      $('note').textContent=g.lives?'先攒汉堡，按订单数量送到挥手的客人面前。':'试试救生圈，或留着冲浪穿过障碍。';
      return;
    }
    this.audio.win();
    const old=this.total, current=this.settings.progress[g.id];
    const improved=g.score>current.score;
    if(improved || (g.score===current.score && !current.trace)) current.trace={gear:g.gear,inputs:g.inputs};
    current.stars=Math.max(g.stars,current.stars);
    current.score=Math.max(g.score,current.score);
    this.save();
    const unlocked=PAINTS.find(p=>p.stars>old&&p.stars<=this.total);
    if(unlocked) $('summary').append(document.createElement('br'),'新涂装 · '+unlocked.name);
    else if(old!==15&&this.total===15) $('summary').append(document.createElement('br'),'收集全部 15 颗星！');
    const saved=this.stored?'已存本机':'本机存储空间不足';
    $('note').textContent=saved+' · 正在核算排名';
    try {
      const result=await api.submitVoyage({player:this.player,route:g.id,gear:g.gear,inputs:g.inputs,version:VOYAGE_VERSION});
      if(ticket!==this.pending) return;
      $('note').textContent=(improved?'个人新纪录 · ':'')+'本关第 '+result.rank+' 名 · 最高 '+result.best+' 分'+(this.stored?'':' · '+saved);
    } catch {
      if(ticket===this.pending) $('note').textContent=saved+' · 未能同步排行榜';
    }
  }

  key(event) {
    if(this.phase==='closed') return false;
    const code=event.code;
    if(code==='Escape') {
      if(['lineup','race','referee'].includes(this.phase)) this.pause();
      else if(this.phase==='chart') this.close();
      else if(this.phase==='pause') this.accept();
      else this.chart();
    } else if(this.phase==='race') {
      if(!event.repeat) {
        if(code==='ArrowLeft'||code==='KeyA') this.steer(-1);
        else if(code==='ArrowRight'||code==='KeyD') this.steer(1);
        else if(code==='Space') this.input(3);
        else if(code==='KeyP') this.pause();
        else if(/^Digit[123]$/.test(code)) this.input(Number(code.at(-1))-1);
        else return true;
      }
    } else if(this.phase==='pause'&&code==='KeyP'&&!event.repeat) this.accept();
    else return true;
    event.preventDefault();
    return true;
  }
}
