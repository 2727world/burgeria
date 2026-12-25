/**
 * Two-player delivery race. Players send steering commands only. Each boat runs
 * on the server's clock, a short distance behind the visual clock so a packet
 * in flight can still reach the next gate. No scores are read from the wire.
 */
import { Voyage, validRoute, GEAR, VOYAGE_VERSION } from '../public/js/shared/voyage.js';
import { INVITE_MS } from './invites.js';

export const START_DELAY=2750;
export const INPUT_GRACE=420;
const READY_LIMIT=14_000;
const cleanName=player=>String(player||'船长').replace(/[<>&"']/g,'').trim().slice(0,16)||'船长';
const boatState=g=>({lane:g.lane,lives:g.lives,delivered:g.delivered,score:g.score,active:g.active});

export function raceWinner(a,b) {
  if(Boolean(a.lives)!==Boolean(b.lives)) return a.lives ? 0 : 1;
  const advantage=(a.delivered-b.delivered)||(a.score-b.score);
  return advantage===0?-1:advantage>0?0:1;
}

export class Regattas {
  constructor(invites,send,record) {
    this.invites=invites;
    this.send=send;
    this.record=record;
    this.byPlayer=new Map();
    this.races=new Set();
    this.names=new Map();
    this.seq=0;
  }
  message(ws,m,now=Date.now()) {
    const race=this.byPlayer.get(ws);
    const error=msg=>this.send(ws,{t:'race_error',msg});
    if(m.t==='race_ping') {
      if(Number.isFinite(m.sent)) this.send(ws,{t:'race_pong',sent:m.sent});
      return;
    }
    if(m.t==='race_leave') {this.leave(ws,now);return;}
    if(race){
      const side=race.seats.indexOf(ws);
      const game=race.games[side];
      if(m.t==='race_ready' && !race.start) {
        race.ready[side]=true;
        if(race.ready.every(Boolean)) {
          race.start=now+START_DELAY;
          for(const seat of race.seats) this.send(seat,{t:'race_begin',delay:START_DELAY});
        }
      } else if(m.t==='race_move' && race.start && now>=race.start && !game.ended) {
        const elapsed=now-race.start;
        if(!Number.isInteger(m.at)||m.at<0||m.at>elapsed+150||elapsed>=game.duration+INPUT_GRACE) return;
        const timestamp=Math.max(game.time,elapsed-INPUT_GRACE,Math.min(elapsed,m.at));
        if(game.input(timestamp,m.code)) this.send(race.seats[1-side],{t:'race_turn',lane:game.lane,active:game.active});
      }
      return;
    }
    if(!['race_host','race_join'].includes(m.t)) return;
    if(m.version!==VOYAGE_VERSION) return error('航线版本不同，请刷新网页');
    this.names.set(ws,cleanName(m.player));
    if(m.t==='race_host') {
      if(!validRoute(m.route)||!Number.isInteger(m.gear)||!GEAR[m.gear]) return error('航线或装备不可用');
      const slot=this.invites.open(ws,'sea',{route:m.route,gear:m.gear},now);
      return this.send(ws,{t:'race_code',code:slot.code,ttlMs:INVITE_MS});
    }
    const slot=this.invites.claim(ws,'sea',m.code,now);
    if(!slot||!this.names.has(slot.host)||slot.host.readyState!==1) return error('快送房间码无效或已过期，请重新输入');
    const {route,gear}=slot.options;
    const seats=[slot.host,ws];
    const next={seats,route,gear,start:0,created:now,ready:[false,false],last:0,
      id:'sea-'+route+'-'+now.toString(36)+'-'+(++this.seq).toString(36),
      names:seats.map(s=>this.names.get(s)), games:seats.map(()=>new Voyage(route,gear))};
    this.races.add(next);
    seats.forEach((s,i)=>{
      this.byPlayer.set(s,next);
      this.send(s,{t:'race_lineup',route,gear,side:i,opponent:next.names[1-i]});
    });
  }

  step(now=Date.now()) {
    for(const race of this.races) {
      if(!race.start){
        if(now-race.created>READY_LIMIT) this.finish(race,-1,'timeout',now);
        continue;
      }
      const elapsed=now-race.start;
      if(elapsed<0) continue;
      for(const game of race.games) game.advance(Math.max(0,elapsed-INPUT_GRACE));
      if(race.games.some(g=>g.ended)){
        this.finish(race,raceWinner(...race.games),race.games.some(g=>!g.lives)?'sunk':'finish',now);
      }else if(now-race.last>=225){
        race.last=now;
        const state={t:'race_state',elapsed,boats:race.games.map(boatState)};
        for(const seat of race.seats) this.send(seat,state);
      }
    }
  }

  leave(ws,now=Date.now()) {
    this.invites.cancel(ws);
    const race=this.byPlayer.get(ws);
    if(race) this.finish(race,1-race.seats.indexOf(ws),'left',now);
    this.names.delete(ws);
  }

  finish(race,winner,reason,now) {
    if(!this.races.delete(race)) return;
    const boats=race.games.map(boatState);
    race.seats.forEach(ws=>{
      this.byPlayer.delete(ws);
      this.names.delete(ws);
      this.send(ws,{t:'race_finish',winner,reason,boats});
    });
    if(!race.start||now<race.start) return;
    const [a,b]=race.games;
    this.record({room:race.id,winner:winner<0?'平局':race.names[winner],scoreA:a.score,scoreB:b.score,
      rounds:a.route.stops,durationMs:Math.min(a.duration,now-race.start)});
  }
}
