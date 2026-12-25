import { ROUTES, GEAR, VOYAGE_VERSION } from './shared/voyage.js';

const $=id=>document.getElementById('v-'+id);

/** One short-lived, private WebSocket connection per invitation / race. */
export class RegattaClient {
  constructor(screen) {
    this.v=screen;
    this.turnAt=-200;
    this.from=1;
    this.rival={lane:1,score:0,delivered:0,lives:3};
    this.delay=0;
    this.confirm=0;
  }

  open(message='') {
    this.v.panel('duo','双人快送','创建快送房');
    const {id,settings}=this.v;
    $('summary').innerHTML='<b></b><div class="room-line"><span>或加入好友的快送房</span></div>'+
      '<form class="room-entry" id="v-join"><input id="v-code" placeholder="6 位房间码" aria-label="快送房间码" '+
      'autocomplete="off" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required /><button class="btn">加入</button></form>';
    $('summary').firstChild.textContent=ROUTES[id].name+' · '+GEAR[settings.gear].name;
    $('code').oninput=e=>{e.target.value=e.target.value.replace(/[^0-9]/g,'').slice(0,6);};
    $('join').onsubmit=e=>{e.preventDefault(); this.connect($('code').value);};
    $('note').textContent=message||'以房主的航线和装备开赛。先比存活，再比送达单数和得分。';
  }

  send(payload) {
    if(this.socket?.readyState===1) this.socket.send(JSON.stringify(payload));
  }

  connect(code='') {
    if(this.socket) return;
    const v=this.v;
    v.audio.unlock();
    $('note').textContent='正在连接比赛服务器…';
    $('ok').disabled=true;
    $('join').lastElementChild.disabled=true;
    const proto=location.protocol==='https:'?'wss:':'ws:';
    const socket=this.socket=new WebSocket(proto+'//'+location.host+'/ws?race=1');
    this.expiry=setTimeout(()=>this.fail('连接超时，请重试'),9500);
    socket.onopen=()=>{
      if(socket!==this.socket) return;
      this.send({t:'race_ping',sent:performance.now()});
      this.send({t:code?'race_join':'race_host',code,route:v.id,gear:v.settings.gear,
        version:VOYAGE_VERSION,player:v.player});
    };
    socket.onmessage=e=>{
      if(socket!==this.socket) return;
      const m=JSON.parse(e.data);
      this.receive(m);
    };
    socket.onclose=()=>{ if(socket===this.socket) this.fail('比赛连接已断开'); };
  }

  reset() {
    clearTimeout(this.expiry);
    this.send({t:'race_leave'});
    this.socket?.close();
    this.socket=null;
    $('ok').disabled=false;
    $('count').hidden=true;
    $('race').classList.remove('is-live');
    $('pause').setAttribute('aria-label','暂停');
  }

  fail(message) {
    const v=this.v;
    this.reset();
    if(v.phase==='duo') this.open(message);
    else {
      v.panel('duoEnd',message,'重新约战');
      $('note').textContent='单人航线和经营存档不受影响。';
    }
  }

  turn(lane,active) {
    if(lane!==this.rival.lane) {
      this.from=this.position(); this.turnAt=performance.now();
    }
    Object.assign(this.rival,{lane,active});
  }

  position() {
    const t=Math.min(1,(performance.now()-this.turnAt)/155);
    return this.from+(this.rival.lane-this.from)*t;
  }

  receive(m) {
    const v=this.v;
    if(m.t==='race_pong') this.delay=Math.min(260,Math.round((performance.now()-m.sent)/2));
    if(m.t==='invite_expired') return this.fail('快送房已过期，请重新开房。');
    if(m.t==='race_error') return this.fail(m.msg);
    if(m.t==='race_code') {
      clearTimeout(this.expiry);
      $('summary').innerHTML='<div class="room-number" id="v-number"></div>好友进入海湾快送，点「双人赛」再输码。';
      $('number').textContent=m.code;
      $('note').textContent='正在等好友 · 房间码 '+Math.round(m.ttlMs/60000)+' 分钟内有效';
      $('ok').textContent='取消开房'; $('ok').disabled=false;
      v.phase='waiting';
    }
    if(m.t==='race_lineup') {
      clearTimeout(this.expiry);
      this.opponent=m.opponent;
      this.side=m.side;
      this.route=m.route;
      this.gear=m.gear;
      $('race').classList.add('is-live');
      $('pause').setAttribute('aria-label','退出双人赛');
      $('count').hidden=false; $('count').textContent='准备中';
      v.start();
      this.expiry=setTimeout(()=>this.fail('对手未能就位'),17500);
      this.send({t:'race_ready'});
    }
    if(m.t==='race_begin') {
      v.run(Math.max(0,m.delay-this.delay));
      this.watchdog();
    }
    if(m.t==='race_turn') this.turn(m.lane,m.active);
    if(m.t==='race_state') {
      this.watchdog();
      const b=m.boats[1-this.side];
      this.turn(b.lane,b.active);
      Object.assign(this.rival,b);
      // Smooth small timing differences, keep input time monotonic on a slow connection.
      const target=performance.now()-m.elapsed-this.delay;
      v.origin+=Math.max(-18,Math.min(18,(target-v.origin)*.18));
    }
    if(m.t==='race_finish') {
      this.reset();
      const win=m.winner===this.side, tie=m.winner<0;
      const title=m.reason==='timeout'?'等待超时':tie?'平局！':win?'快送冠军！':'再战一局？';
      v.panel('duoEnd',title,'再约一局');
      const a=m.boats[this.side],b=m.boats[1-this.side];
      const row=(name,boat)=>{
        const line=document.createElement('div');
        line.className='duo-result';
        const team=document.createElement('span');
        team.textContent=name;
        const result=document.createElement('b');
        result.textContent=boat.delivered+' 单 · '+boat.score+' 分';
        line.append(team,result); $('summary').appendChild(line);
      };
      row('我',a); row(this.opponent,b);
      const reason=m.reason==='left'?(win?'对手退出':'已退赛'):
        m.reason==='sunk'?'快艇耐久耗尽':m.reason==='timeout'?'等待队友准备超时':
        tie?'交餐和分数相同':a.delivered===b.delivered?'交餐数相同，比总分':'按交餐单数决胜';
      $('note').textContent=ROUTES[this.route].name+' · '+reason;
      if(!tie) win?v.audio.win():v.audio.lose();
    }
  }

  watchdog() {
    clearTimeout(this.expiry);
    this.expiry=setTimeout(()=>this.fail('比赛服务器未响应'),8500);
  }

  hint() {
    const diff=this.v.origin-performance.now();
    $('count').hidden=diff<=-530;
    if(!$('count').hidden) {
      const count=diff>0?String(Math.ceil(diff/1000)):'出发！';
      if(count!==$('count').textContent) { $('count').textContent=count; this.v.audio.click(); }
    }
    if(performance.now()<this.confirm) return '再次点 × 或按 Esc 退赛';
    const b=this.rival;
    return this.opponent+'  ·  '+b.delivered+' 单  '+b.score+' 分';
  }

  withdraw() {
    if(performance.now()>=this.confirm) {
      this.confirm=performance.now()+2600;
      $('coach').textContent='再次点 × 或按 Esc 退赛';
      return;
    }
    this.v.chart();
  }
}
