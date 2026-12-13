import Phaser from 'phaser';

const COLORS = { grass: 0x244b42, path: 0x49665b, water: 0x1b6570, trash: 0xe8c66a, gem: 0x71e5d0 };
export class GameScene extends Phaser.Scene {
  constructor(){ super('GameScene'); this.players = new Map(); this.trashSprites = new Map(); this.localId = null; this.onCollect = null; this.onMove = null; this.moveSendAccumulator=0; this.lastSentPosition={x:0,y:0}; this.upgrades={speed:1,tool:1}; }
  create(){
    this.cameras.main.setBackgroundColor('#183c37');
    const g=this.add.graphics();
    for(let y=0;y<18;y++) for(let x=0;x<30;x++){
      g.fillStyle(((x+y)%5===0)?COLORS.path:COLORS.grass,1); g.fillRoundedRect(x*48+2,y*48+2,44,44,5);
    }
    g.fillStyle(COLORS.water,1); g.fillRoundedRect(420,100,260,170,24);
    this.add.text(445,120,'바다 정화 구역',{fontFamily:'Arial',fontSize:'18px',color:'#d9fff7',fontStyle:'bold'});
    this.worldLayer=this.add.container(0,0);
    this.cameras.main.setBounds(0,0,1440,864);
    this.cameras.main.setZoom(Math.min(this.scale.width/950, this.scale.height/600,1));
    this.cursors=this.input.keyboard?.createCursorKeys();
    this.input.on('pointerdown',p=>{ if(this.localId){ const w=this.cameras.main.getWorldPoint(p.x,p.y); this.moveTarget={x:w.x,y:w.y}; }});
    this.input.keyboard?.on('keydown-SPACE',()=>this.tryClean());
    this.spawnDemoTrash();
    this.scale.on('resize',()=>this.cameras.main.setZoom(Math.min(this.scale.width/950,this.scale.height/600,1)));
  }
  spawnDemoTrash(){
    const items=[]; for(let i=0;i<85;i++){ const x=70+(i*173)%1280, y=75+(i*97)%700; items.push({id:`demo-${i}`,x,y,kind:i%9===0?'gem':'trash'}); }
    this.setTrash(items);
  }
  setUpgrades(upgrades){this.upgrades=upgrades||this.upgrades;}
  setTrash(items){
    for(const [id,s] of this.trashSprites){ if(!items.some(t=>t.id===id)){s.destroy();this.trashSprites.delete(id);} }
    for(const t of items){ if(this.trashSprites.has(t.id)) continue; const color=t.kind==='gem'?COLORS.gem:COLORS.trash; const s=this.add.circle(t.x,t.y,t.kind==='gem'?10:8,color).setStrokeStyle(2,0xffffff,.75); if(t.kind==='gem') s.setScale(1.2); s.setData('item',t); this.trashSprites.set(t.id,s); }
  }
  setPlayers(players,localId){
    this.localId=localId;
    const seen=new Set();
    for(const p of players){ seen.add(p.id); let obj=this.players.get(p.id); if(!obj){ const c=this.add.container(p.x,p.y); const body=this.add.circle(0,0,13,p.id===localId?0x63d6a6:0x7bb9ff).setStrokeStyle(3,0xffffff); const label=this.add.text(0,-28,p.name,{fontSize:'12px',color:'#fff',backgroundColor:'#16312d',padding:{x:4,y:2}}).setOrigin(.5); c.add([body,label]); obj=c; this.players.set(p.id,c); } obj.setPosition(p.x,p.y); }
    for(const [id,obj] of this.players){if(!seen.has(id)){obj.destroy();this.players.delete(id);}}
    const me=this.players.get(localId); if(me) this.cameras.main.startFollow(me,true,.08,.08);
  }
  update(_,dt){
    if(!this.localId)return; const me=this.players.get(this.localId); if(!me)return;
    let dx=0,dy=0; const speed=(0.15+Math.min(5,(this.upgrades.speed||1)-1)*0.025)*dt;
    if(this.cursors?.left.isDown)dx-=speed; if(this.cursors?.right.isDown)dx+=speed; if(this.cursors?.up.isDown)dy-=speed; if(this.cursors?.down.isDown)dy+=speed;
    if(this.moveTarget){const vx=this.moveTarget.x-me.x,vy=this.moveTarget.y-me.y,d=Math.hypot(vx,vy);if(d>8){dx+=vx/d*speed;dy+=vy/d*speed;}else this.moveTarget=null;}
    if(dx||dy){const x=Phaser.Math.Clamp(me.x+dx,20,1420),y=Phaser.Math.Clamp(me.y+dy,20,844);me.setPosition(x,y);this.moveSendAccumulator+=dt;if(this.moveSendAccumulator>=80){this.moveSendAccumulator=0;this.onMove?.({x,y});}}
  }
  tryClean(){ if(!this.localId)return; const me=this.players.get(this.localId); if(!me)return; let nearest=null,dist=58+Math.max(0,(this.upgrades.tool||1)-1)*12; for(const [id,s] of this.trashSprites){const d=Phaser.Math.Distance.Between(me.x,me.y,s.x,s.y);if(d<dist){nearest={id,s};dist=d;}} if(nearest)this.onCollect?.(nearest.id); }
  cleanItem(id){const s=this.trashSprites.get(id);if(s){s.destroy();this.trashSprites.delete(id);}}
}
