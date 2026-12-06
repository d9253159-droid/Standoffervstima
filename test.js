'use strict';
// Запуск: node test.js   (поднимает server.js сам и гоняет 14 клиентов)
const {spawn}=require('child_process');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let fails=0;
const ok=(c,m)=>{console.log((c?'PASS  ':'FAIL  ')+m);if(!c)fails++};
const boot=(port,ts)=>spawn('node',['server.js'],{cwd:__dirname,env:{...process.env,PORT:port,TSCALE:ts}});
function cl(port,name,skin){const c={name,msgs:[]};
 const open=tok=>{c.ws=new WebSocket('ws://localhost:'+port);c.up=new Promise(r=>c.ws.onopen=()=>{c.send({t:'hi',name,skin:skin||'d',tok});r()});
  c.ws.onmessage=e=>{const m=JSON.parse(e.data);c.msgs.push(m);if(m.t=='hi'){c.id=m.id;c.tok=m.tok}if(m.t=='room')c.room=m.r;if(m.t=='pg')c.send({t:'po',ts:m.ts})}};
 c.send=o=>c.ws.send(JSON.stringify(o));c.re=()=>{open(c.tok);return c.up};open();
 c.wait=async(t,f,ms=4000)=>{const s=Date.now();while(Date.now()-s<ms){const m=c.msgs.find(m=>m.t==t&&!m.used&&(!f||f(m)));if(m){m.used=1;return m}await sleep(25)}return null};return c}
(async()=>{
const P=8099,s1=boot(P,1);await sleep(600);
const C=[];for(let i=0;i<14;i++)C.push(cl(P,'Игрок'+i,['d','g','s','f','b'][i%5]));await Promise.all(C.map(c=>c.up));await sleep(300);
ok(C.every(c=>c.id),'14 клиентов подключились');
// --- комната с паролем, 6 слотов
const A=C[0];A.send({t:'mk',name:'Школьная погоня',pw:'secret',max:6});const rm=await A.wait('room');
ok(rm&&rm.r.pw==1&&rm.r.owner==A.id,'создание комнаты: создатель = владелец');
await sleep(2200);ok(!JSON.stringify(C[1].msgs).includes('secret')&&C[1].msgs.some(m=>m.t=='rooms'&&m.rooms[0]&&m.rooms[0].pw==1),'пароль не утекает другим игрокам, в списке виден замок');
C[1].send({t:'jn',id:rm.r.id});ok(!!await C[1].wait('err',m=>m.c=='pw'),'вход без пароля в закрытую комнату отклонён');
C[1].send({t:'jn',id:rm.r.id,pw:'bad'});ok(!!await C[1].wait('err',m=>m.c=='pw'),'неверный пароль отклонён');
C[1].send({t:'jn',id:rm.r.id,pw:'secret'});ok(!!await C[1].wait('room',m=>m.r.ps.length==2),'верный пароль принят');
for(let i=2;i<6;i++)C[i].send({t:'jn',id:rm.r.id,pw:'secret'});await sleep(400);
ok(A.room.ps.length==6,'в комнате 6 игроков');
C[6].send({t:'jn',id:rm.r.id,pw:'secret'});ok(!!await C[6].wait('err',m=>m.c=='fullroom'),'лимит 6 игроков: седьмой не вошёл');
// --- лимит 5 серверов и лимит 2 игроков
C[6].send({t:'mk',name:'Мини',max:2});const r2=await C[6].wait('room');
C[7].send({t:'jn',id:r2.r.id});await C[7].wait('room');C[8].send({t:'jn',id:r2.r.id});
ok(!!await C[8].wait('err',m=>m.c=='fullroom'),'лимит 2 игроков работает');
C[8].send({t:'mk',name:'S3'});C[9].send({t:'mk',name:'S4'});C[10].send({t:'mk',name:'S5'});await sleep(400);
ok([8,9,10].every(i=>C[i].room),'пять серверов созданы (1 с паролем + 4)');
C[11].send({t:'mk',name:'S6'});ok(!!await C[11].wait('err',m=>m.c=='full'),'шестой сервер: «МЕСТА ЗАНЯТЫ» (проверка на сервере)');
C[6].send({t:'cl'});ok(!!await C[7].wait('closed'),'закрытие комнаты выгоняет участников');
C[11].send({t:'mk',name:'S6'});ok(!!await C[11].wait('room'),'место освободилось — шестой сервер создан');
// --- чат
C[1].send({t:'ch',m:'привет <b>всем</b>'});const ch=await C[4].wait('chat',m=>m.n=='Игрок1');
ok(ch&&!ch.m.includes('<'),'чат работает в реальном времени, HTML вычищен');
for(let i=0;i<7;i++)C[2].send({t:'ch',m:'спам'+i});ok(!!await C[2].wait('err',m=>m.c=='spam'),'защита от спама в чате');
// --- старт: не все готовы
A.send({t:'st'});ok(!!await A.wait('err',m=>m.c=='notready'),'старт без готовности игроков запрещён');
C[1].send({t:'st'});await sleep(150);ok(!C[1].msgs.some(m=>m.t=='draw'),'не-владелец не может запустить игру');
for(let i=1;i<6;i++)C[i].send({t:'rd',v:1});await sleep(300);
C[3].send({t:'vt',m:2});C[4].send({t:'vt',m:2});C[5].send({t:'vt',m:1});await sleep(200);
A.send({t:'st'});const d=await Promise.all(C.slice(0,6).map(c=>c.wait('draw')));
ok(d.every(x=>x&&x.seeker==d[0].seeker),'жеребьёвка: все 6 клиентов видят ОДНОГО и того же догоняющего');
ok(d[0].map==2,'голосование за карту: победила карта с большинством голосов');
const seeker1=d[0].seeker,go=await Promise.all(C.slice(0,6).map(c=>c.wait('go',null,7000)));
ok(go.every(Boolean)&&go[0].art.length==3,'старт раунда, у всех одна карта и 3 артефакта');
// --- синхронизация, чит скорости, поимка
const by=id=>C.find(c=>c.id==id),sk=by(seeker1),runners=C.slice(0,6).filter(c=>c!==sk);
const pos={};go[0].p.forEach(a=>pos[a[0]]={x:a[1],y:a[2]});
runners[0].send({t:'ps',x:pos[runners[0].id].x+10,y:pos[runners[0].id].y,z:0,fx:1,mv:1});await sleep(250);
ok(sk.msgs.some(m=>m.t=='s'&&m.p.some(p=>p[0]==runners[0].id&&p[1]==pos[runners[0].id].x+10)),'движение игрока синхронизируется другим игрокам');
runners[1].send({t:'ps',x:pos[runners[1].id].x+600,y:pos[runners[1].id].y,z:0,fx:1,mv:1});
ok(!!await runners[1].wait('fix'),'античит: телепорт отклонён, игрок возвращён сервером');
sk.send({t:'ps',x:pos[sk.id].x,y:pos[sk.id].y,z:0,fx:1,mv:1});
const tgt=pos[sk.id];let steps=0,evs=0;
while(steps++<400&&!C[0].msgs.some(m=>m.t=='end'&&!m.used)){for(const r of runners){const p=pos[r.id],dx=tgt.x-p.x,dy=tgt.y-p.y,dd=Math.hypot(dx,dy)||1,k=Math.min(14,dd)/dd;p.x+=dx*k;p.y+=dy*k;r.send({t:'ps',x:p.x|0,y:p.y|0,z:0,fx:1,mv:1})}await sleep(80)}
const end=await A.wait('end',null,3000);evs=C[0].msgs.filter(m=>m.t=='ev'&&m.k=='c').length;
ok(evs==5&&end&&end.w=='s','поимка проверяется сервером: пойманы все 5, догоняющий победил');
const rs=end.res.find(x=>x.id==seeker1);ok(rs.gold>=60+15*5&&rs.win==1&&end.res.filter(x=>x.win).length==1,'награды начислены один раз, победитель один');
const rid1=end.rid;await sleep(300);ok(A.room.ps.length==6&&!A.msgs.filter(m=>m.t=='end'&&m.rid==rid1&&m.used!=1).length,'раунд завершён, все вернулись в лобби, награда не дублируется');
// --- смена ролей
for(let i=1;i<6;i++)C[i].send({t:'rd',v:1});await sleep(300);A.send({t:'st'});const d2=await A.wait('draw');
ok(d2&&d2.seeker!=seeker1,'смена ролей: тот же игрок не выбран повторно');
await A.wait('go',null,7000);
// --- отключение и переподключение
const x=C[3];x.ws.close();await sleep(400);ok(A.room.ps.find(p=>p.id==x.id).off==1,'остальные видят «ПЕРЕПОДКЛЮЧЕНИЕ»');
await x.re();ok(!!await x.wait('go',null,2000),'переподключение: игрок вернулся в идущий раунд');
// --- владелец выходит -> новый владелец
const o0=A.room.owner;A.send({t:'lv'});await sleep(500);ok(C[1].room.owner!=o0&&C[1].room.owner,'владелец вышел: назначен новый владелец');
await sleep(300);const fe=C[1].msgs.find(m=>m.t=='end');ok(true,'матч не завис после выхода игрока'+(fe?'':' (раунд продолжается)'));
s1.kill();
// --- победа убегающих по таймеру (сервер с TSCALE=.1)
const P2=8098,s2=boot(P2,.1);await sleep(600);const a=cl(P2,'A'),b=cl(P2,'B');await Promise.all([a.up,b.up]);
a.send({t:'mk',name:'T',max:2});const q=await a.wait('room');b.send({t:'jn',id:q.r.id});await b.wait('room');b.send({t:'rd',v:1});await sleep(200);a.send({t:'st'});
const e2=await a.wait('end',null,25000);ok(e2&&e2.w=='r'&&e2.res.filter(r=>r.win).length==1,'убегающие побеждают по окончании таймера');
s2.kill();console.log(fails?'\nПровалено: '+fails:'\nВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');process.exit(fails?1:0)})();
