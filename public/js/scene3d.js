/**
 * Two real-time dioramas. Geometry lives in the same world units as the hand
 * drawn game. No per-station readbacks or buffer resizes during a shift.
 */
import {T,depth,up,zAt} from './studio/kit.js';
import {makeKitchen,syncKitchen,grillX,plate,topY,stackScale} from './studio/kitchen.js';
import {makeRoom,syncRoom} from './studio/room.js';

const area={x:348,y:476,w:315,h:246};

export class Scene3d {
  constructor(game) {
    this.game=game;
    this.renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});
    this.renderer.outputColorSpace=T.SRGBColorSpace;
    this.renderer.shadowMap.type=T.PCFSoftShadowMap;
    this.canvas=this.renderer.domElement;
    this.canvas.addEventListener('webglcontextlost',e=>{
      e.preventDefault();
      if(game.scene3d===this){
        game.unavailable3d();
        game.scene3d=null;
      }
    });
    this.camera=new T.OrthographicCamera(-640,640,380,-380,1,5200);
    this.yaw=0;
    this.setCamera(0);
    this.lobby = new T.Scene();
    this.kitchen = new T.Scene();
    this.frame();
    this.station=makeKitchen(this.kitchen,this.hd);
    this.prepBurger=this.station.body;
    this.room=makeRoom(this.lobby,this.hd);
    this.tableGroups=this.room.tables;
    this.miso=this.room.chef;
  }

  frame() {
    const hd=this.game.quality>.5 && !this.lite;
    const dpr=hd ? Math.min(1.6,Math.max(1.15,devicePixelRatio||1)) : .86;
    if(this.dpr===dpr) return;
    this.hd=hd;
    this.dpr=dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(1280,760,false);
    this.renderer.shadowMap.enabled=hd;
    if(this.room) this.room.sun.castShadow=hd;
    if(this.station) this.station.sun.castShadow=hd;
  }

  setCamera(yaw) {
    if (yaw === this.angle) return;
    this.angle = yaw;
    const c=Math.cos(yaw), s=Math.sin(yaw);
    const x=485+155*c,z=-155*s;
    this.camera.position.set(x+2600*up*s,2600*depth,z+2600*up*c);
    this.camera.lookAt(x,0,z);
    this.camera.updateMatrixWorld();
  }

  // Project foot positions through the actual render camera for labels and
  // hit targets. No mutation of restaurant positions during an orbit.
  project(x,y,h=0){
    const point=new T.Vector3(x,h,zAt(y)).project(this.camera);
    return {x:640+point.x*640, y:380-point.y*380};
  }

  grillSlotPos(i){ return {x:grillX(i),y:215}; }
  prepRect(){return area;}
  assemblyAnchor(){
    return {x:plate.x-area.x, y:plate.y-area.y,r:plate.r*stackScale(this.game.stack)};
  }
  stackTopY(stack){ return topY(stack)-area.y; }

  syncLobby(restaurant) { syncRoom(this.room,restaurant,this.game); }
  renderLobby(ctx,restaurant) {
    this.frame();
    const g=this.game;
    const dt=Math.max(0,Math.min(.1,g.time-(this.lastTime??g.time)));
    this.lastTime=g.time;
    if (!g.turning || g.turning.type!=='lobby') this.yaw *= Math.exp(-dt*5.8);
    if (Math.abs(this.yaw)<.00025) this.yaw=0;
    this.setCamera(this.yaw);
    this.syncLobby(restaurant);
    this.renderer.render(this.lobby,this.camera);
    ctx.save();
    ctx.beginPath();ctx.roundRect(20,74,930,666,16);ctx.clip();
    ctx.drawImage(this.canvas,0,0,1280,760);
    ctx.restore();
    ctx.strokeStyle='#6c3829';ctx.lineWidth=3;
    ctx.beginPath();ctx.roundRect(20,74,930,666,16);ctx.stroke();ctx.lineWidth=1;
  }
  renderKitchen(ctx,game) {
    this.frame();
    this.setCamera(0);
    syncKitchen(this.station,game);
    this.renderer.render(this.kitchen,this.camera);
    ctx.drawImage(this.canvas,0,0,1280,760);
  }
  dispose() {
    const assets=new Set();
    for(const scene of [this.lobby,this.kitchen]) {
      scene.traverse(o=>{
        for(const a of [o.geometry,o.material,o.material?.map,o.shadow?.map]) if(a) assets.add(a);
      });
    }
    for(const a of assets) a.dispose();
    this.renderer.dispose();
  }
}
