import { Voyage, replayVoyage } from './shared/voyage.js';

/** Discard incompatible, malformed or incomplete runs without losing stars or scores. */
export function validTrace(route, record) {
  const trace = record?.trace;
  if (!trace || !record.score) return null;
  const result = replayVoyage(route, trace.gear, trace.inputs);
  return result?.score === record.score ? { gear: trace.gear, inputs: trace.inputs } : null;
}

/** Follow a personal record with its own equipment and clock, without producing new inputs. */
export class BestBoat {
  constructor(route, trace) {
    this.label = '纪录';
    this.rival = new Voyage(route, trace.gear);
    this.inputs = trace.inputs;
    this.next = 0;
  }

  advance(time) {
    while (this.next < this.inputs.length && this.inputs[this.next][0] <= time) {
      this.rival.input(...this.inputs[this.next++]);
    }
    this.rival.advance(time);
  }

  position() { return this.rival.position(); }

  difference(score) {
    const delta = score - this.rival.score;
    if (!delta) return '平分';
    return (delta > 0 ? '领先 ' : '落后 ') + Math.abs(delta) + ' 分';
  }
}
