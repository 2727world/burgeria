/**
 * Optional in-progress shift inside the existing day save. Keep JSON data only,
 * never renderer objects or live input state. Current saves without a shift
 * still start at the beginning of the stored day.
 */
import { newFlame } from './shared/flame.js';
import { LAYERS } from './shared/recipes.js';

const gameKeys = [
  'elapsed', 'combo', 'bestCombo', 'served', 'lost', 'scoreSum', 'perfects',
  'queue', 'pending', 'reserved', 'selected', 'grill', 'fryers', 'tray',
  'stacks', 'drinks', 'pattySeq', 'view', 'serving', 'serveReturn', 'shelf',
  'spent', 'consumed', 'dayRevenue', 'xpGainRun', 'takeawayServed',
  'influencer', 'influencerLog', 'stat',
];
const roomKeys = ['time', 'spawnTimer', 'turnovers','cleaned'];
const pick = (source,keys) => Object.fromEntries(keys.map(k=>[k,source[k]]));

export function saveShift(game) {
  if (game.mode!=='solo' || game.dayOver) return undefined;
  const r=game.restaurant;
  return {
    version:1,
    day:game.day,
    game:pick(game,gameKeys),
    flame:newFlame(game.flame),
    pass:pick(game,['passClock','freshCount','freshMoney','handoff']),
    room:{
      ...pick(r,roomKeys),
      seats:r.seats.map(({dirty,taken})=>({dirty,taken})),
      walkers:r.walkers.map(({order,seat,...w})=>({
        ...w, orderId:order?.id, seatIndex:seat ? r.seats.indexOf(seat) : -1,
      })),
    },
  };
}

function validShift(shift,game) {
  if (shift?.version!==1 || shift.day!==game.day) return false;
  const {game:s,room:r}=shift;
  if (!s || !r || gameKeys.some(k=>!(k in s)) || roomKeys.some(k=>!Number.isFinite(r[k]))) return false;
  if (r.seats?.length!==game.restaurant.seats.length || !Array.isArray(r.walkers)) return false;
  if (!['kitchen','lobby'].includes(s.view) || !Number.isFinite(s.elapsed) || s.elapsed<0) return false;
  if (s.grill?.length!==4 || s.fryers?.length!==2 || !Array.isArray(s.tray) || !s.stacks || !s.drinks) return false;
  if (![s.queue,s.pending,s.shelf,s.grill,s.fryers].every(Array.isArray)) return false;
  if (s.selected<0 || s.selected>=Math.max(1,s.queue.length) || !s.shelf.every(t=>LAYERS[t])) return false;
  const tickets=[...s.queue,...s.pending,...r.walkers.flatMap(w=>w.reserved?[w.reserved]:[])];
  if (tickets.some(o=>!o.customer || !Array.isArray(o.recipe) || !o.recipe.every(t=>LAYERS[t]))) return false;
  if (s.queue.some(o=>!r.walkers.some(w=>w.orderId===o.id))) return false;
  if (s.reserved!==r.walkers.filter(w=>!!w.reserved).length) return false;
  return s.served+s.lost+s.queue.length+s.reserved<=game.target;
}

export function restoreShift(game,shift) {
  if (!shift || game.mode!=='solo') return false;
  try {
    if (!validShift(shift,game)) return false;
    const {game:s,room:r}=shift;
    const diner=game.restaurant;
    const seats=diner.buildSeats();
    r.seats.forEach(({taken,dirty},i)=>Object.assign(seats[i],{taken,dirty}));
    const walkers=r.walkers.map(({seatIndex,orderId,...w})=>({
      ...w, seat:seats[seatIndex]||null, order:s.queue.find(o=>o.id===orderId)||null,
    }));
    Object.assign(diner,pick(r,roomKeys),{walkers,seats});
    Object.assign(game,pick(s,gameKeys),{hintLife:0,paused:true,flame:newFlame(shift.flame)});
    for (const key of ['passClock','freshCount','freshMoney','handoff']) {
      const v = shift.pass?.[key];
      game[key] = Number.isFinite(v) && v >= 0 ? v : key === 'passClock' ? s.elapsed : 0;
    }
    game.handoff = Math.min(game.handoff,2);
    game.pointerCancel();
    return true;
  } catch {
    // Recover a readable day save if a partial write lost the in-progress section.
    return false;
  }
}
