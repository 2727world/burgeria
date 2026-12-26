/** Kitchen invariants. No renderer, animation timing or network dependencies. */
import assert from 'node:assert/strict';
import { serviceOrders, gapAfter, planBurger, sear, freshTip, servingHeat, serviceGrade, WISHES, platingGrade, waitGrade, preference } from '../public/js/shared/service.js';
import { unlockedShelf, stackOf } from '../public/js/shared/recipes.js';

const make = (day, changes = {}) => serviceOrders(35, 12, {
  day, allowFries:true, unlocks:unlockedShelf(day), drinks:['cola','coffee'], ...changes,
});

assert.deepEqual(make(1).slice(0,4).map(o => [o.pattyCount, o.fries, !!o.drink]), [
  [1,false,false], [1,true,false], [1,false,true], [2,true,true],
]);
for (let day = 1; day < 30; day++) {
  for (const order of make(day,{unlocks:['onion'], allowFries:false, drinks:[]})) {
    assert(!order.drink && !order.fries);
    assert(stackOf(order.recipe).every(t => ['onion','patty'].includes(t)));
    assert(order.patience >= 25000);
  }
  const orders=make(day);
  for (const order of orders) {
    const need = stackOf(order.recipe);
    const cold = need.filter(t=>t!=='patty');
    assert(need.length <= 12);
    assert.equal(order.pattyCount, need.length - cold.length);
    for (let n=0;n<=cold.length;n++) {
      const stack=cold.slice(0,n).map(type=>({type}));
      const p=planBurger(order,stack);
      assert.equal(p.wrong,-1);
      assert(!p.complete);
      assert.equal(p.filled,n);
      assert.equal(p.recipe[p.prep],cold[n]);
    }
    const stack=cold.map(type=>({type}));
    for (let n=0;n<order.pattyCount;n++) {
      const p=planBurger(order,stack);
      assert(p.insertedAt>=0);
      stack.splice(p.insertedAt,0,{type:'patty'});
    }
    assert.deepEqual(stack.map(l=>l.type),need);
    assert(planBurger(order,stack).complete);
  }
}
assert(gapAfter(1,1,0)<gapAfter(2,1,0));
assert(make(1).every(o=>!o.wish));
assert(make(7).filter(o=>o.index%3===1).every(o=>!o.wish));
for (const [kind,takeaway,wish] of [['influencer',false,'plate'],['critic',false,'plate'],
  ['worker',true,'express'],['regular',false,'warm'],['foodie',false,'sear']]) {
  const o={index:2,takeaway,customer:{kind}};
  assert.equal(preference(o,4),wish);
  assert(WISHES[wish].ask && WISHES[wish].happy && WISHES[wish].missed);
  assert.equal(preference({...o,index:1},7),null);
}
assert.equal(platingGrade(1,{wish:'plate'}),1);
assert(platingGrade(.95,{wish:'plate'})<platingGrade(.95,{}));
assert(platingGrade(0,{})>=.85);
const o=make(1)[0];
assert.equal(planBurger(o,[{type:'lettuce'}]).wrong,1);
assert.equal(planBurger(o,[{type:'cheese'}]).staged,true);
assert(!planBurger(o,[{type:'cheese'},{type:'lettuce'}]).complete);
const rate = 1/6.4;
assert(sear(0,1.5,rate,true,false)>.82 && sear(0,1.5,rate,false,false)<.25);
assert(sear(.81,.1,rate*2,true,true)<.86);
assert.equal(sear(1.3,3,rate,true,true),1.3);
assert.equal(sear(0,30,rate,true,true),.94);
const small = (dt) => {
  let p=0;
  for (let i=0;i<Math.round(1.8/dt);i++) p=sear(p,dt,rate,true,false);
  return p;
};
assert(Math.abs(small(.1)-small(.01))<1e-8);
const meal={maxPatience:40000,patienceLeft:32000,pattyCount:1,fries:true,friesDone:{cookedAt:6}};
const stack=[{type:'patty',cookedAt:2}];
const fresh=servingHeat(meal,stack,8);
assert.equal(fresh.left,2);
assert.equal(servingHeat(meal,stack,8,true).left,6);
assert.equal(freshTip(fresh,95,true,2),6);
assert.equal(freshTip(fresh,84,true,2),0);
assert.equal(freshTip(fresh,100,false,4),0);
assert.equal(freshTip(servingHeat(meal,stack,11),100,true,3),0);
assert.equal(serviceGrade(meal,fresh,.8),1);
const late={...meal,patienceLeft:19000};
assert(waitGrade({...late,wish:'express'})<waitGrade(late));
assert(serviceGrade({...late,wish:'express'},fresh,.4)<serviceGrade(late,fresh,.4));
const cold=servingHeat(meal,stack,24);
assert(serviceGrade({...meal,wish:'warm'},cold,.8)<serviceGrade(meal,cold,.8));
assert(serviceGrade(meal,servingHeat(meal,stack,20),.8)<.5);
assert.equal(serviceGrade(meal,servingHeat({},[],9),.75),.75);
console.log('✓ 首日节奏、缺货、348 张配方预铺与夹肉、压煎响应、热度和小费');
