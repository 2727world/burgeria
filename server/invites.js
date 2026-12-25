import { randomInt } from 'node:crypto';

export const INVITE_MS = 180_000;

/** Waiting slots live only on this server, never in the public room list or database. */
export class Invitations {
  constructor() {
    this.byCode = new Map();
    this.byHost = new Map();
  }

  cancel(host) {
    const slot=this.byHost.get(host);
    if(!slot) return;
    this.byHost.delete(host);
    this.byCode.delete(slot.code);
  }

  open(host,mode,options={},now=Date.now()) {
    this.cancel(host);
    let code;
    do { code=String(randomInt(100000,1000000)); } while(this.byCode.has(code));
    const slot={code,host,mode,options,expires:now+INVITE_MS};
    this.byCode.set(code,slot);
    this.byHost.set(host,slot);
    return slot;
  }

  claim(guest,mode,code,now=Date.now()) {
    const slot=typeof code==='string' && this.byCode.get(code);
    if(!slot || slot.mode!==mode || slot.host===guest || slot.expires<=now) return null;
    this.cancel(slot.host);
    this.cancel(guest);
    return slot;
  }

  expire(now=Date.now()) {
    const expired=[];
    for(const [host,slot] of this.byHost) {
      if(slot.expires>now) continue;
      this.cancel(host);
      expired.push(host);
    }
    return expired;
  }
}
