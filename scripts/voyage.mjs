import assert from 'node:assert/strict';
import { BestBoat, validTrace } from '../public/js/ghost.js';
import { Voyage, ROUTES, GEAR, makeCourse, MAX_INPUTS, MOVE_MS, replayVoyage } from '../public/js/shared/voyage.js';

for (const [route, config] of ROUTES.entries()) {
  const gates = makeCourse(route);
  assert.deepEqual(gates, makeCourse(route));
  assert.equal(gates.filter(g => g.kind === 'pier').length, config.stops);
  for (const lane of [0,1,2]) {
    const idle = new Voyage(route);
    idle.input(0,lane);
    idle.advance(idle.duration);
    assert(!idle.passed, '停在同一条航道不应自动过关');
  }
  // Every course has a beatable line without power-ups, on each starting loadout.
  for (const gear of GEAR.keys()) {
    const race = new Voyage(route, gear);
    for (const gate of gates) {
      if (gate.lane !== race.lane) assert(race.input(gate.at - MOVE_MS - 50, gate.lane));
      race.advance(gate.at);
    }
    race.advance(race.duration);
    assert.equal(race.stars, 3, config.name);
    assert.equal(race.delivered, config.stops);
    assert.equal(race.damage, 0);
    assert.deepEqual(replayVoyage(route, gear, race.inputs), race.result());
    assert.equal(race.input(0, 1), false);

    // Repeat with coarse frame boundaries. Ramp and turbo collisions must agree.
    const assisted = new Voyage(route,gear);
    for (const target of gates) {
      const time = target.at - 300;
      assisted.advance(time);
      if (assisted.energy === 100 && !assisted.active) assisted.input(time, 3);
      assisted.input(time, target.lane);
    }
    assisted.advance(assisted.duration + 2000);
    assert.equal(assisted.stars, 3);
    assert(assisted.boosts > 0);
    assert.deepEqual(replayVoyage(route, gear, assisted.inputs), assisted.result());
    assert(assisted.score > race.score);

    const record = { score: assisted.score, trace: {gear, inputs:assisted.inputs} };
    assert.equal(validTrace(route, {...record,score:0}), null);
    assert.equal(validTrace(route, {...record,score:assisted.score-1}), null);
    assert.equal(validTrace(route, {...record,trace:{gear,inputs:'bad'}}),null);
    const ghost = new BestBoat(route, validTrace(route, record));
    for(let at=0; at<assisted.duration; at+=451) {
      ghost.advance(at);
      const pos=ghost.position();
      assert(pos>=0 && pos<=2);
      ghost.advance(at); // a redraw while paused cannot create an extra move
      assert.equal(ghost.position(), pos);
    }
    ghost.advance(assisted.duration);
    assert.deepEqual(ghost.rival.result(),assisted.result());
    assert.equal(ghost.difference(assisted.score),'平分');
  }
  console.log('✓ ' + config.name + '  三套装备可满星，粗粒度时钟、纪录艇与回放一致');
}

const steering = new Voyage(0);
assert(!steering.input(0, 3));
assert(steering.input(30, 0));
assert.equal(steering.position(30), 1);
assert.equal(steering.position(30 + MOVE_MS), 0);
assert(!steering.input(10, 2));
assert(!steering.input(110, 0));
assert(steering.input(111, 2));
assert(steering.position(111) < 1);
assert.equal(steering.position(111 + MOVE_MS), 2);
const danger = new Voyage(4,0);
for (const gate of danger.gates) {
  if (danger.ended) break;
  const arm = gate.cells.indexOf('arm');
  if (arm !== -1) danger.input(gate.at - 300, arm);
  danger.advance(gate.at);
}
assert(danger.ended && !danger.passed);
assert.equal(danger.shield,false);
assert.equal(danger.lives,0);
assert.equal(danger.stars,0);
assert.equal(replayVoyage(4,0,danger.inputs),null);
for (const bad of [[], {}, null, [[1]], [[0,-1]], [[100,1]], [[0,3]], [[1234,2],[2,1]],
  [[1.2,0]], [[5,'0']], [[0,0,1]], [[999999,0]], Array(MAX_INPUTS + 1).fill([0,0])]) {
  assert.equal(replayVoyage(0,0,bad),null);
}
for (const id of [-1,99,'1',1.2,undefined]) assert.equal(replayVoyage(id,1,[]),null);
assert.equal(replayVoyage(1,-1,[]),null);
console.log('✓ 碰撞、护盾、反向转弯、沉船与无效输入');
