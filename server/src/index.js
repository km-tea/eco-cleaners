import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';
import { Server } from 'socket.io';
import { nanoid } from 'nanoid';
import pg from 'pg';
import { readFileSync } from 'node:fs';
const {Pool}=pg;
const app=express(); app.use(cors({origin:process.env.CLIENT_ORIGIN?.split(',')||true})); app.use(express.json());
const server=http.createServer(app);
const io=new Server(server,{cors:{origin:process.env.CLIENT_ORIGIN?.split(',')||'*',methods:['GET','POST']},pingInterval:10000,pingTimeout:20000});
const pool=process.env.DATABASE_URL?new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_URL.includes('localhost')?false:{rejectUnauthorized:false}}):null;
const rooms=new Map();
const TRASH_TOTAL=Math.max(20000,Number(process.env.TRASH_COUNT)||20000);
const CAPACITY=[0,10,20,35,55,80,110,145,185,230,280];
const TOOL_NAMES={1:'맨손',2:'집게',3:'삽',4:'대형 삽',5:'빗자루',6:'소형 청소기',7:'산업용 청소기',8:'고성능 흡입기',9:'대형 흡입기',10:'초고속 정화기'};
const TOOL_BATCH=[0,1,2,4,6,8,11,14,18,22,26];
const TOOL_SIZE_LEVEL={small:1,medium:2,large:5};
const UPGRADE_LEVELS={speed:10,capacity:10,tool:10,coin:10};
const UPGRADE_PRICES={
 speed:[0,45,75,115,165,230,310,405,515,640],
 capacity:[0,40,70,110,160,225,305,400,510,635],
 tool:[0,70,105,150,210,285,375,480,600,735],
 coin:[0,35,65,100,145,200,270,355,455,570]
};
const COIN_MULTIPLIERS=[1,1.1,1.2,1.35,1.5,1.7,1.9,2.15,2.4,2.7];
const QUIZZES=[{id:'q1',question:'플라스틱 병을 버리기 전에 가장 먼저 해야 할 일은 무엇일까요?',choices:['내용물을 비우고 헹구기','뚜껑을 닫아 일반 쓰레기에 버리기','병을 찌그러뜨려 아무 곳에나 버리기'],answer:0,explain:'내용물을 비우고 깨끗하게 헹군 뒤 분리배출해요.'},{id:'q2',question:'음식물 쓰레기를 줄이는 가장 좋은 방법은 무엇일까요?',choices:['먹을 만큼만 준비하기','남은 음식을 모두 일반 쓰레기에 버리기','일회용 식기를 더 많이 사용하기'],answer:0,explain:'먹을 만큼 준비하면 음식물 쓰레기를 줄일 수 있어요.'},{id:'q3',question:'다음 중 재사용이 가능한 행동은 무엇일까요?',choices:['일회용 컵을 매번 새로 쓰기','텀블러를 씻어 다시 사용하기','종이컵을 여러 개 겹쳐 버리기'],answer:1,explain:'텀블러를 여러 번 사용하면 일회용품 소비를 줄일 수 있어요.'}];
const QUESTION_BANK=JSON.parse(readFileSync(new URL('../data/question-bank.json',import.meta.url),'utf8'));
const OBJECTIVE_QUESTIONS=QUESTION_BANK.filter(q=>q.type==='객관식'&&!q.media&&Array.isArray(q.choices)&&q.choices.length>=2&&Number(q.answerChoiceNumber)>=1&&Number(q.answerChoiceNumber)<=q.choices.length&&!/(그림을 보고|다음 그림|그림에서 나타내는|그림 자료|사진을 보고|다음 사진|그림과 같이|그림에 나타난|그림 속)/.test(String(q.question||'')+String(q.passage||'')));
function pickQuestion(){const q=OBJECTIVE_QUESTIONS[Math.floor(Math.random()*OBJECTIVE_QUESTIONS.length)];if(!q)return QUIZZES[Math.floor(Math.random()*QUIZZES.length)];return{id:q.id,subject:q.subject,unit:q.unit,difficulty:q.difficulty,question:q.question,passage:q.passage||'',choices:q.choices,answer:Number(q.answerChoiceNumber)-1,explain:`정답: ${q.answer}`};}
function publicQuiz(q,purpose,extra={}){return{id:q.id,subject:q.subject||'환경',unit:q.unit||'',difficulty:q.difficulty||'',question:q.question,passage:q.passage||'',choices:q.choices,purpose,...extra};}

function createTrash(count=TRASH_TOTAL){
 let seed=9137;const rand=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646;};
 // 넓은 맵에 10개의 오염물 적치 구역을 만든다. 서버 데이터는 그대로 1만 개 이상 유지한다.
 const piles=[[180,180],[430,165],[760,165],[1100,190],[1290,390],[180,520],[430,690],[760,700],[1080,670],[1260,680]];
 return Array.from({length:count},(_,i)=>{const roll=rand(),center=piles[i%piles.length],angle=rand()*Math.PI*2,radius=Math.sqrt(rand())*(i%10===0?155:105);
  const x=Math.max(35,Math.min(1405,center[0]+Math.cos(angle)*radius+(rand()-.5)*24));
  const y=Math.max(35,Math.min(825,center[1]+Math.sin(angle)*radius+(rand()-.5)*24));
  return{id:`trash-${String(i+1).padStart(5,'0')}`,x,y,kind:roll<.004?'gem':'trash',size:roll<.76?'small':roll<.96?'medium':'large',cleaned:false};});
}
function capacity(r){return CAPACITY[Math.min(10,Math.max(1,r.upgrades.capacity||1))];}
function coinMultiplier(r){return COIN_MULTIPLIERS[Math.min(10,Math.max(1,r.upgrades.coin||1))-1]||1;}
function toolLevel(r){return Math.min(10,Math.max(1,Number(r.upgrades.tool)||1));}
function toolBatch(r){return TOOL_BATCH[toolLevel(r)]||1;}
function allowedSizes(r){const level=toolLevel(r);return ['small','medium','large'].filter(size=>level>=TOOL_SIZE_LEVEL[size]);}
function publicRoom(r){return{id:r.id,name:r.name,stage:r.stage,stageLabel:'바다 정화',status:r.status,playerCount:[...r.players.values()].filter(p=>p.connected).length,occupiedCount:r.players.size};}
function publicState(r,includeTrash=false){r.stats.capacity=capacity(r);const state={players:[...r.players.values()].map(({id,name,x,y,connected})=>({id,name,x,y,connected})),stats:r.stats,upgrades:r.upgrades,status:r.status};if(includeTrash)state.trash=r.trash.filter(t=>!t.cleaned);return state;}
function broadcastRooms(){io.emit('rooms:list',[...rooms.values()].filter(r=>!r.archived).map(publicRoom));}
async function persistRoom(r){if(!pool)return;const payload={name:r.name,stage:r.stage,status:r.status,players:[...r.players.values()].map(p=>({id:p.id,name:p.name,x:p.x,y:p.y,connected:p.connected,reconnectToken:p.reconnectToken})),trash:r.trash,stats:r.stats,upgrades:r.upgrades,updatedAt:new Date().toISOString()};await pool.query(`INSERT INTO game_rooms(id,room_name,state,updated_at) VALUES($1,$2,$3::jsonb,NOW()) ON CONFLICT(id) DO UPDATE SET room_name=EXCLUDED.room_name,state=EXCLUDED.state,updated_at=NOW()`,[r.id,r.name,JSON.stringify(payload)]);}
async function loadRooms(){if(!pool)return;try{const q=await pool.query("SELECT id,room_name,state FROM game_rooms WHERE archived=false ORDER BY updated_at DESC LIMIT 100");for(const row of q.rows){const s=row.state||{};const legacy=!s.stats?.bag||!s.trash||s.trash.length<TRASH_TOTAL;const r={id:row.id,name:row.room_name,stage:s.stage||'ocean',status:s.status||'waiting',players:new Map((s.players||[]).map(p=>[p.id,{...p,socketId:null,connected:false,disconnectedAt:Date.now()}])),trash:legacy?createTrash():s.trash,stats:legacy?{coins:0,gems:0,cleaned:0,collected:0,recycled:0,total:TRASH_TOTAL,progress:0,bag:0,bagCoins:0,bagGems:0,capacity:10}:{coins:0,gems:0,cleaned:0,collected:0,recycled:0,total:TRASH_TOTAL,progress:0,bag:0,bagCoins:0,bagGems:0,capacity:10,...s.stats},upgrades:{speed:1,capacity:1,tool:1,coin:1,automation:0,...(s.upgrades||{})},currentQuiz:null,pendingQuizzes:new Map(),depositing:false,teacherName:'',archived:false};r.stats.total=TRASH_TOTAL;r.stats.capacity=capacity(r);rooms.set(r.id,r);}}catch(e){console.error('DB restore failed:',e.message);}}
app.get('/health',(_,res)=>res.json({ok:true,service:'eco-cleaners-server',database:!!pool,rooms:rooms.size}));
app.get('/api/rooms',(_,res)=>res.json([...rooms.values()].filter(r=>!r.archived).map(publicRoom)));
app.get('/api/rooms/:id',(req,res)=>{const r=rooms.get(req.params.id);if(!r||r.archived)return res.status(404).json({error:'방을 찾을 수 없습니다.'});res.json(publicRoom(r));});
function emitState(r){io.to(r.id).emit('room:state',publicState(r));broadcastRooms();}
function distance(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
function nearZone(p,zone){const target=zone==='shop'?{x:829,y:429}:{x:600,y:429};return distance(p,target)<260;}
function collect(r,p,targetId){if(!r||!p||r.status==='paused')return;r.pendingQuizzes ||= new Map();if(r.pendingQuizzes.has(p.id)){io.to(p.socketId).emit('room:notice','문제를 먼저 풀고 청소를 계속해 주세요.');return;}const target=r.trash.find(t=>t.id===targetId&&!t.cleaned);if(!target||distance(p,target)>245)return;
 r.stats.capacity=capacity(r);const tool=toolLevel(r);const allowed=allowedSizes(r);const maxCount=toolBatch(r);const free=capacity(r)-r.stats.bag;if(free<=0){io.to(p.socketId).emit('room:error','가방이 가득 찼어요. 중앙 재활용 시설에서 비워 주세요.');return;}
 const candidates=r.trash.filter(t=>!t.cleaned&&allowed.includes(t.size)&&distance(t,target)<(tool===1?15:tool<5?115:tool<8?190:260)).sort((a,b)=>distance(a,target)-distance(b,target)).slice(0,Math.min(maxCount,free));if(!candidates.some(t=>t.id===target.id))candidates.unshift(target);
 let collected=0,value=0,gems=0;for(const item of candidates.slice(0,free)){if(item.cleaned||!allowed.includes(item.size))continue;item.cleaned=true;collected++;value+=item.kind==='gem'?0:item.size==='small'?1:item.size==='medium'?3:8;if(item.kind==='gem')gems++;io.to(r.id).emit('trash:cleaned',{id:item.id});}
 r.stats.bag+=collected;r.stats.bagCoins+=value;r.stats.bagGems+=gems;r.stats.collected=(r.stats.collected||0)+collected;r.stats.capacity=capacity(r);r.stats.progress=Math.floor((r.stats.recycled||0)/r.stats.total*100);io.to(r.id).emit('bag:update',{stats:r.stats,upgrades:r.upgrades,collected});if(r.stats.bag>=capacity(r))io.to(r.id).emit('room:notice','가방이 가득 찼어요! 중앙 재활용 시설로 이동해 주세요.');if(r.stats.collected%25===0)persistRoom(r).catch(console.error);
 // 청소 성공 후 플레이어별 약 5% 확률로 학습 퀴즈를 출제한다.
 if(Math.random()<0.05&&!r.pendingQuizzes.has(p.id)){const q=pickQuestion();r.pendingQuizzes.set(p.id,{...q,purpose:'pickup',createdAt:Date.now()});io.to(p.socketId).emit('quiz:open',publicQuiz(q,'pickup',{message:'오염물을 수거하다가 학습 퀴즈를 발견했어요! 정답을 맞히면 추가 코인을 받아요.'}));}
}
io.on('connection',socket=>{
 socket.emit('rooms:list',[...rooms.values()].filter(r=>!r.archived).map(publicRoom));socket.on('rooms:list',()=>socket.emit('rooms:list',[...rooms.values()].filter(r=>!r.archived).map(publicRoom)));
 socket.on('room:create',async({name,teacherName,teacherCode}={})=>{if(process.env.TEACHER_CODE&&teacherCode!==process.env.TEACHER_CODE){socket.emit('room:error','교사 관리 코드가 올바르지 않습니다.');return;}const id=nanoid(7).toUpperCase();const r={id,name:String(name||'새로운 정화 작전').slice(0,50),stage:'ocean',status:'waiting',players:new Map(),trash:createTrash(),stats:{coins:0,gems:0,cleaned:0,collected:0,recycled:0,total:TRASH_TOTAL,progress:0,bag:0,bagCoins:0,bagGems:0,capacity:10},upgrades:{speed:1,capacity:1,tool:1,coin:1,automation:0},currentQuiz:null,pendingQuizzes:new Map(),depositing:false,teacherName:String(teacherName||'교사').slice(0,20),archived:false};rooms.set(id,r);await persistRoom(r);socket.emit('room:created',publicRoom(r));broadcastRooms();});
 socket.on('room:join',async({roomId,name,reconnectToken}={})=>{const r=rooms.get(String(roomId||'').toUpperCase())||rooms.get(roomId);if(!r||r.archived){socket.emit('room:error','해당 게임 방을 찾을 수 없습니다.');return;}let p=reconnectToken?[...r.players.values()].find(x=>x.reconnectToken===reconnectToken):null;if(p){if(p.socketId&&p.socketId!==socket.id)io.to(p.socketId).emit('session:replaced');p.socketId=socket.id;p.connected=true;p.disconnectedAt=null;}else{const occupied=[...r.players.values()].filter(x=>x.connected||Date.now()-(x.disconnectedAt||0)<(Number(process.env.RECONNECT_GRACE_MS)||900000));if(occupied.length>=4){socket.emit('room:error','이 방은 4명이 참여 중입니다. 잠시 후 다시 시도해 주세요.');return;}p={id:nanoid(10),name:String(name||'초록 지킴이').slice(0,16),x:700+Math.random()*60,y:760+Math.random()*35,connected:true,socketId:socket.id,reconnectToken:nanoid(32),disconnectedAt:null};r.players.set(p.id,p);}socket.data.roomId=r.id;socket.data.playerId=p.id;socket.join(r.id);r.stats.capacity=capacity(r);socket.emit('room:joined',{room:publicRoom(r),player:{id:p.id,name:p.name,x:p.x,y:p.y},players:[...r.players.values()].map(({id,name,x,y,connected})=>({id,name,x,y,connected})),trash:r.trash.filter(t=>!t.cleaned),stats:r.stats,upgrades:r.upgrades,reconnectToken:p.reconnectToken});emitState(r);await persistRoom(r);});
 socket.on('player:move',pos=>{const r=rooms.get(socket.data.roomId),p=r?.players.get(socket.data.playerId);if(!r||!p||!p.connected)return;const x=Number(pos?.x),y=Number(pos?.y);if(!Number.isFinite(x)||!Number.isFinite(y))return;p.x=Math.max(20,Math.min(1420,x));p.y=Math.max(20,Math.min(844,y));socket.to(r.id).emit('player:update',[...r.players.values()].map(({id,name,x,y,connected})=>({id,name,x,y,connected})));});
 socket.on('trash:clean',({id}={})=>{const r=rooms.get(socket.data.roomId),p=r?.players.get(socket.data.playerId);collect(r,p,id);});socket.on('trash:clean:nearest',()=>{const r=rooms.get(socket.data.roomId),p=r?.players.get(socket.data.playerId);if(!r||!p)return;const allowed=allowedSizes(r);const target=r.trash.filter(t=>!t.cleaned&&allowed.includes(t.size)).sort((a,b)=>distance(a,p)-distance(b,p))[0];if(target)collect(r,p,target.id);});
 socket.on('recycle:deposit',async()=>{const r=rooms.get(socket.data.roomId),p=r?.players.get(socket.data.playerId);if(!r||!p)return;if(!nearZone(p,'recycle'))return socket.emit('room:error','중앙 재활용 시설 가까이에서 이용해 주세요.');if(r.depositing)return socket.emit('room:error','이미 재활용 처리 중입니다.');if(!r.stats.bag)return socket.emit('room:error','가방에 수거한 오염물이 없어요.');r.depositing=true;io.to(r.id).emit('recycle:started',{seconds:5,amount:r.stats.bag});setTimeout(async()=>{if(!rooms.has(r.id))return;const amount=r.stats.bag;r.stats.coins+=Math.round((r.stats.bagCoins||0)*coinMultiplier(r));r.stats.gems+=(r.stats.bagGems||0);r.stats.recycled+=amount;r.stats.cleaned=r.stats.recycled;r.stats.progress=Math.floor(r.stats.recycled/r.stats.total*100);r.stats.bag=0;r.stats.bagCoins=0;r.stats.bagGems=0;r.depositing=false;io.to(r.id).emit('recycle:complete',{stats:r.stats,amount});await persistRoom(r).catch(console.error);},5000);});
 socket.on('team:upgrade',async({type}={})=>{
  const r=rooms.get(socket.data.roomId),p=r?.players.get(socket.data.playerId);if(!r||!p)return;
  if(!nearZone(p,'shop'))return socket.emit('room:error','상점 가까이 이동한 뒤 다시 눌러 주세요.');
  r.pendingQuizzes ||= new Map();if(r.pendingQuizzes.has(p.id))return socket.emit('room:error','먼저 진행 중인 문제를 풀어 주세요.');
  const levels=UPGRADE_LEVELS;if(!Object.prototype.hasOwnProperty.call(levels,type))return;
  const current=Math.max(1,Number(r.upgrades[type])||1);if(current>=levels[type])return socket.emit('room:error','이 업그레이드는 최고 단계입니다.');
  const cost=UPGRADE_PRICES[type][current];
  if(r.stats.coins<cost)return socket.emit('room:error',`코인이 부족해요. ${cost}코인이 필요합니다. 현재 ${r.stats.coins}코인이 있어요.`);
  const q=pickQuestion();r.pendingQuizzes.set(p.id,{...q,purpose:'upgrade',upgradeType:type,cost,createdAt:Date.now()});
  socket.emit('quiz:open',publicQuiz(q,'upgrade',{upgradeType:type,cost,message:`${cost}코인을 사용해 업그레이드하려면 문제를 맞혀야 해요.`}));
 });
 socket.on('quiz:request',()=>{const r=rooms.get(socket.data.roomId),p=r?.players.get(socket.data.playerId);if(!r||!p)return;r.pendingQuizzes ||= new Map();if(r.pendingQuizzes.has(p.id))return socket.emit('room:error','먼저 진행 중인 문제를 풀어 주세요.');const q=pickQuestion();r.pendingQuizzes.set(p.id,{...q,purpose:'optional',createdAt:Date.now()});socket.emit('quiz:open',publicQuiz(q,'optional',{message:'문제를 풀고 학습 보상을 받아 보세요.'}));});
 socket.on('quiz:answer',async({answer}={})=>{const r=rooms.get(socket.data.roomId),p=r?.players.get(socket.data.playerId);if(!r||!p)return;r.pendingQuizzes ||= new Map();const pending=r.pendingQuizzes.get(p.id);if(!pending)return;
  const correct=Number(answer)===pending.answer;let reward=0,upgradeApplied=false;
  if(correct&&pending.purpose==='upgrade'){
   const levels=UPGRADE_LEVELS;const current=Math.max(1,Number(r.upgrades[pending.upgradeType])||1);
   if(r.stats.coins>=pending.cost&&current<levels[pending.upgradeType]){r.stats.coins-=pending.cost;r.upgrades[pending.upgradeType]=current+1;r.stats.capacity=capacity(r);upgradeApplied=true;}
  }else if(correct){reward=Math.round((pending.purpose==='pickup'?10:20)*coinMultiplier(r));r.stats.coins+=reward;}
  r.pendingQuizzes.delete(p.id);
  const type=pending.upgradeType;const message=upgradeApplied?(type==='coin'?`코인 획득량 업그레이드 완료! 현재 ${Math.round(coinMultiplier(r)*100)}%입니다.`:`팀 공용 ${type==='capacity'?'가방':type==='tool'?'청소 도구':'이동 속도'} 업그레이드 완료!`):'';
  socket.emit('quiz:result',{correct,reward,explain:pending.explain||`정답은 ${pending.choices?.[pending.answer]||''}입니다.`,purpose:pending.purpose,upgradeApplied,upgradeType:type,stats:r.stats,upgrades:r.upgrades,message});
  if(upgradeApplied){emitState(r);io.to(r.id).emit('bag:update',{stats:r.stats,upgrades:r.upgrades});io.to(r.id).emit('room:notice',`${p.name} 학생이 퀴즈를 통과해 팀 공용 업그레이드를 구매했어요! ${message}`);}
  else if(correct){socket.emit('room:notice',`정답! 보너스 ${reward}코인을 획득했어요.`);}
  else if(pending.purpose==='upgrade')socket.emit('room:notice','오답이에요. 코인은 차감되지 않았고 업그레이드도 적용되지 않았어요. 다시 상점에서 도전할 수 있어요.');
  else socket.emit('room:notice','아쉬워요! 정답을 확인하고 다음 문제에 도전해 보세요.');
  await persistRoom(r).catch(console.error);
 });
 socket.on('room:start',async({roomId}={})=>{const r=rooms.get(roomId||socket.data.roomId);if(!r)return;r.status='playing';emitState(r);await persistRoom(r);});socket.on('room:pause',async({roomId}={})=>{const r=rooms.get(roomId||socket.data.roomId);if(!r)return;r.status='paused';emitState(r);await persistRoom(r);});socket.on('room:save',async({roomId}={})=>{const r=rooms.get(roomId||socket.data.roomId);if(!r)return;try{await persistRoom(r);socket.emit('room:saved',{at:new Date().toISOString()});}catch(e){socket.emit('room:error','저장에 실패했습니다. 서버 설정을 확인해 주세요.');}});
 socket.on('room:leave',()=>{const r=rooms.get(socket.data.roomId),p=r?.players.get(socket.data.playerId);if(r&&p){p.connected=false;p.socketId=null;p.disconnectedAt=Date.now();socket.leave(r.id);emitState(r);persistRoom(r).catch(console.error);}socket.data.roomId=null;socket.data.playerId=null;});socket.on('disconnect',()=>{const r=rooms.get(socket.data.roomId),p=r?.players.get(socket.data.playerId);if(r&&p){p.connected=false;p.socketId=null;p.disconnectedAt=Date.now();emitState(r);persistRoom(r).catch(console.error);}});
});
setInterval(()=>{const now=Date.now();for(const r of rooms.values()){for(const [id,p] of r.players)if(!p.connected&&p.disconnectedAt&&now-p.disconnectedAt>Number(process.env.RECONNECT_GRACE_MS||900000))r.players.delete(id);}broadcastRooms();},30000);
const port=Number(process.env.PORT)||3001;await loadRooms();server.listen(port,()=>console.log(`Eco Cleaners server listening on ${port}`));
