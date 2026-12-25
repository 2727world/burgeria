import assert from 'node:assert/strict';
import { Regattas, START_DELAY, INPUT_GRACE, raceWinner } from '../server/regatta.js';
import { Invitations } from '../server/invites.js';
import { ROUTES, Voyage, VOYAGE_VERSION } from '../public/js/shared/voyage.js';

const slots=new Invitations(), db=[];
const races=new Regattas(slots,(ws,m)=>ws.mail.push(m),m=>db.push(m));
const send=(ws,t,now,opts={})=>races.message(ws,{t,player:ws.name,version:VOYAGE_VERSION,...opts},now);
const socket=name=>({readyState:1,mail:[],name});
const a=socket('店长'),b=socket('客人');
let now=100000;

function join(route,gear) {
  send(a,'race_host',now,{route,gear});
  const {code}=a.mail.at(-1);
  assert.match(code,/^[1-9][0-9]{5}$/);
  assert.equal(slots.claim(b,'kitchen',code),null);
  send(b,'race_join',now,{code});
  assert.equal(slots.byCode.size,0);
  assert.equal(a.mail.at(-1).opponent,b.name);
  assert.equal(b.mail.at(-1).route,route);
  send(a,'race_ready',now);
  assert.equal(a.mail.at(-1).t,'race_lineup');
  send(b,'race_ready',now);
  assert.equal(a.mail.at(-1).delay,START_DELAY);
  send(a,'race_move',now,{code:2,at:10});
  assert.equal(races.byPlayer.get(a).games[0].lane,1);
  now+=START_DELAY;
}

send(a,'race_host',now,{route:5,gear:3});
assert.equal(a.mail.at(-1).t,'race_error');
send(a,'race_host',now,{route:0,gear:1,version:0});
assert.equal(a.mail.at(-1).t,'race_error');
assert(!slots.byCode.size);
for(const i of ROUTES.keys()) {
  join(i,0);
  const game=new Voyage(i,0);
  const start=now;
  const race=races.byPlayer.get(a);
  send(a,'race_move',now,{at:30000,code:2});
  send(b,'progress',now,{score:999999});
  assert.equal(race.games[0].inputs.length,0);
  assert.equal(race.games[1].score,0);
  for(const gate of game.gates){
    const at=gate.at-200;
    now=start+at+80;
    races.step(now);
    game.input(at,gate.lane);
    if(!race.games[0].ended){
      send(a,'race_move',now,{at,code:gate.lane});
      send(b,'race_move',now,{at,code:gate.lane});
      if(race.games[0].energy===100&&!race.games[0].active) {
        send(a,'race_move',now,{at,code:3});
        game.input(at,3);
      }
    }
  }
  game.advance(game.duration);
  now=start+game.duration+INPUT_GRACE;
  races.step(now);
  const result=a.mail.at(-1);
  assert.equal(result.t,'race_finish');
  assert.equal(result.reason,'finish');
  assert.equal(result.winner,0);
  assert.deepEqual(b.mail.at(-1),result);
  assert.equal(result.boats[0].score,game.score);
  assert.equal(result.boats[1].delivered,game.route.stops);
  assert.equal(races.races.size,0);
  assert.equal(races.byPlayer.size,0);
  assert.equal(db.at(-1).winner,a.name);
  console.log('✓',game.route.name,'同图与同装备、80ms 延迟、独立裁判与自动入库');
}
const length=db.length;
join(1,1);
races.leave(b,now-1000);
assert.equal(a.mail.at(-1).reason,'left');
assert.equal(db.length,length,'倒计时退赛不写战绩');
join(2,1);
races.leave(a,now+1000); races.leave(b,now+1000);
assert.equal(b.mail.at(-1).winner,1);
assert.equal(db.length,length+1,'已经开赛只记录一次');
assert.equal(raceWinner({lives:0,delivered:5},{lives:1,delivered:0}),1);
assert.equal(raceWinner({lives:1,delivered:2,score:400},{lives:1,delivered:1,score:500}),0);
assert.equal(raceWinner({lives:2,delivered:1,score:50},{lives:1,delivered:1,score:50}),-1);
send(a,'race_host',now,{route:0,gear:2});
send(b,'race_join',now,{code:a.mail.at(-1).code});
races.step(now+15000);
assert.equal(a.mail.at(-1).reason,'timeout');
assert(!races.races.size && !races.byPlayer.size && !races.names.size);
console.log('✓ 拒绝伪分、时钟和装备校验、断线、沉船、平局、准备超时与资源回收');
