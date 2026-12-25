/** Optional solo skills and bonus tickets. Durations are measured in simulation seconds. */
export const HOT_SECONDS = 7.5;
export const PRIORITY_BONUS = 16;

export function newFlame(saved) {
  const num=(v,cap,start=0)=>Number.isFinite(v)?Math.max(0,Math.min(v,cap)):start;
  const left=num(saved?.left,HOT_SECONDS);
  return {
    charge:left>0?0:num(saved?.charge,100,40), left,
    uses:Math.floor(num(saved?.uses,999)), specials:Math.floor(num(saved?.specials,999)),
  };
}

/** Split the last frame at expiry. Heat-lock never repairs an already burnt side. */
export function cookHeat(before,rate,dt,hot,hold) {
  const safe = Math.max(before,Math.min(hold,before+2.25*rate*hot));
  return safe+rate*(dt-hot);
}

export function prioritySeconds(index,day) {
  return index%3===1 ? Math.max(27,44-(day-1)*2) : 0;
}

export function priorityTip(order,score,exact) {
  return order?.priorityLeft>0 && score>=85 && exact ? PRIORITY_BONUS : 0;
}
