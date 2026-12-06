'use strict';
// STANDOFFЕР VS ТИМА — онлайн-сервер. Запуск: node server.js  (Node 18+, без зависимостей)
// Сервер авторитарный: комнаты, пароли, лимит 5 комнат, выбор догоняющего, поимка, артефакты, награды.
const http=require('http'),fs=require('fs'),path=require('path'),cr=require('crypto');
const PORT=+process.env.PORT||8080,MAXR=5,DRAW=5000,GRACE=60000,OFF=15000,TS=+process.env.TSCALE||1;
const R=n=>cr.randomInt(n),now=Date.now,J=JSON.stringify;
// t — секунд на раунд, s — старт убегающих, e — старт догоняющего, pt — безопасные точки (артефакты)
const LV=[{t:30,W:800,s:[60,400],e:[700,185],pt:[[700,300],[450,290],[250,300],[70,300],[300,415],[520,415],[720,420]]},
{t:45,W:800,s:[60,400],e:[730,190],pt:[[700,200],[600,330],[420,285],[250,330],[100,240],[400,410],[650,410]]},
{t:60,W:1400,s:[60,380],e:[1320,300],pt:[[1250,250],[1050,230],[820,300],[620,240],[400,240],[250,300],[540,345],[850,410]]},
{t:110,W:1000,s:[60,300],e:[900,330],pt:[[800,330],[640,320],[330,240],[250,400],[130,300],[560,420],[800,420]]}];
LV.forEach(l=>l.t*=TS);
const rooms=new Map(),toks=new Map(),lb=new Map();let seq=0;
const clean=(s,n)=>String(s==null?'':s).replace(/[\u0000-\u001f<>&"'`]/g,'').trim().slice(0,n);
const tell=(p,o)=>p&&p.w&&p.w.send(J(o)),cast=(r,o)=>r.ps.forEach(p=>tell(p,o)),err=(p,c)=>tell(p,{t:'err',c});
const pub=r=>({id:r.id,name:r.name,own:(r.ps.find(p=>p.id==r.owner)||{}).name||'',n:r.ps.length,max:r.max,pw:r.hash?1:0,st:r.st});
const sendList=p=>tell(p,{t:'rooms',rooms:[...rooms.values()].map(pub)});
const bList=()=>toks.forEach(p=>!p.room&&sendList(p));
const push=r=>cast(r,{t:'room',r:{...pub(r),owner:r.owner,votes:[0,1,2,3].map(i=>r.ps.filter(p=>p.vote===i).length),
 ps:r.ps.map(p=>({id:p.id,n:p.name,skin:p.skin,rd:p.ready|0,pg:p.ping|0,off:p.off?1:0}))}});
const sys=(r,m)=>cast(r,{t:'chat',n:'',m,ts:now()});
function setpw(o,pw){pw=String(pw||'').slice(0,32);if(pw){o.salt=cr.randomBytes(8);o.hash=cr.scryptSync(pw,o.salt,32)}else o.hash=o.salt=null}
const okpw=(o,pw)=>{try{return cr.timingSafeEqual(cr.scryptSync(String(pw||'').slice(0,32),o.salt,32),o.hash)}catch(e){return false}};
const goMsg=r=>({t:'go',map:r.map,seeker:r.seeker,T:+Math.max(0,LV[r.map].t-(now()-r.t0)/1000).toFixed(1),art:r.art,p:r.ps.map(q=>[q.id,q.x|0,q.y|0,q.caught?1:0])});

function drop(p,why){const r=p.room;if(!r)return;r.ps=r.ps.filter(q=>q!==p);p.room=null;p.ready=0;if(why)tell(p,{t:why});
 if(!r.ps.length){rooms.delete(r.id);bList();return}
 if(r.owner==p.id)r.owner=r.ps[0].id;
 sys(r,p.name+' вышел');
 if(r.st=='play'){if(r.seeker==p.id)return fin(r,'x');if(!r.ps.some(q=>q.role=='r'&&!q.caught))return fin(r,'s')}
 push(r);bList()}
function closeRoom(r){r.ps.slice().forEach(p=>{p.room=null;p.ready=0;tell(p,{t:'closed'})});r.ps=[];rooms.delete(r.id);bList()}
// w: 's' поймал всех, 'r' время вышло, 'x' раунд прерван (награды не выдаются)
function fin(r,w){if(r.st!='play'||r.done)return;r.done=1;r.on=0;
 const res=r.ps.map(q=>{const win=w=='s'?q.role=='s':w=='r'?q.role=='r':0;q.streak=win?(q.streak||0)+1:(w=='x'?q.streak||0:0);
  const g=w=='x'?0:win?(q.role=='s'?60+15*q.cc:30+10*q.art+(q.caught?0:20))+Math.min(50,10*(q.streak-1)):5+5*q.art+10*q.cc;
  const xp=w=='x'?0:(win?40:15)+10*q.art+10*q.cc;
  if(w!='x'){const e=lb.get(q.name)||{w:0,g:0};e.g++;if(win)e.w++;lb.set(q.name,e);if(lb.size>500)lb.delete(lb.keys().next().value)}
  return{id:q.id,n:q.name,skin:q.skin,role:q.role,win:+win,esc:+(q.role=='r'&&!q.caught&&w=='r'),caught:q.caught?1:0,art:q.art,cc:q.cc,gold:g,xp,streak:q.streak|0}});
 cast(r,{t:'end',rid:r.rid,w,map:r.map,res});
 r.st='wait';r.seeker=null;r.ps.forEach(q=>{q.ready=0;q.role=''});push(r);bList()}

function on(p,m){const r=p.room;switch(m.t){
case'po':p.ping=Math.max(0,Math.min(999,now()-(+m.ts||0)));break;
case'list':sendList(p);break;
case'lb':tell(p,{t:'lb',top:[...lb].sort((a,b)=>b[1].w-a[1].w).slice(0,10).map(([n,v])=>({n,w:v.w,g:v.g}))});break;
case'mk':{if(r)return err(p,'inroom');if(rooms.size>=MAXR)return err(p,'full'); // лимит проверяется только здесь, на сервере
 let id;do id=String(1000+R(9000));while(rooms.has(id));
 const o={id,name:clean(m.name,22)||'Сервер',owner:p.id,max:Math.max(2,Math.min(6,m.max|0||2)),ps:[p],st:'wait',seen:new Set(),hash:null,salt:null};
 setpw(o,m.pw);rooms.set(id,o);p.room=o;p.ready=0;p.vote=-1;push(o);bList();break}
case'jn':{if(r)return err(p,'inroom');const o=rooms.get(String(m.id));if(!o)return err(p,'gone');
 if(o.st!='wait')return err(p,'playing');if(o.ps.length>=o.max)return err(p,'fullroom');
 if(o.hash){if(now()<(p.bl||0))return err(p,'slow');if(!okpw(o,m.pw)){if(++p.bad>=5){p.bl=now()+30000;p.bad=0}return err(p,'pw')}}
 p.bad=0;o.ps.push(p);p.room=o;p.ready=0;p.vote=-1;sys(o,p.name+' вошёл');push(o);bList();break}
case'lv':drop(p);bList();break;
case'rd':if(r&&r.st=='wait'&&r.owner!=p.id){p.ready=m.v?1:0;push(r)}break;
case'sz':if(r&&r.owner==p.id&&r.st=='wait'){const n=Math.max(2,Math.min(6,m.max|0));if(n>=r.ps.length){r.max=n;push(r);bList()}}break;
case'pwd':if(r&&r.owner==p.id&&r.st=='wait'){setpw(r,m.pw);push(r);bList()}break;
case'kk':if(r&&r.owner==p.id&&r.st=='wait'){const q=r.ps.find(x=>x.id==m.id);if(q&&q!==p){drop(q,'kicked');bList()}}break;
case'cl':if(r&&r.owner==p.id)closeRoom(r);break;
case'vt':if(r&&r.st=='wait'){const v=m.m|0;p.vote=m.m!=null&&v>=0&&v<4?v:-1;push(r)}break;
case'ch':{const s=clean(m.m,120);if(!r||!s)return;const t=now();p.cq=(p.cq||[]).filter(x=>t-x<6000);
 if(p.cq.length>=5||t-(p.cq[p.cq.length-1]||0)<600)return err(p,'spam');p.cq.push(t);cast(r,{t:'chat',n:p.name,m:s,ts:t});break}
case'qm':{const i=m.i|0,t=now();if(!r||i<0||i>4||t-(p.qt||0)<1200)return;p.qt=t;cast(r,{t:'qm',id:p.id,i});break}
case'st':{if(!r||r.owner!=p.id||r.st!='wait')return;if(r.ps.length<2)return err(p,'few');if(r.ps.some(q=>q!==p&&!q.ready))return err(p,'notready');
 const v=[0,0,0,0];r.ps.forEach(q=>q.vote>=0&&v[q.vote]++);const mv=Math.max(...v),c=v.map((x,i)=>x==mv?i:-1).filter(i=>i>=0);r.map=c[R(c.length)]; // ничья -> случайная карта
 let pool=r.ps.filter(q=>!r.seen.has(q.id));if(!pool.length){r.seen.clear();pool=r.ps.slice()} // не повторяем, пока не побывали все
 const sk=pool[R(pool.length)];r.seen.add(sk.id);r.seeker=sk.id;r.st='play';r.done=0;r.on=0;r.rid=++seq;
 const L=LV[r.map],pts=L.pt.slice();r.art=[0,1,2].map(()=>{const a=pts.splice(R(pts.length),1)[0];return[a[0],a[1],0]});
 let i=0;r.ps.forEach(q=>{q.role=q===sk?'s':'r';q.caught=0;q.art=0;q.cc=0;q.vote=-1;
  if(q===sk){q.x=L.e[0];q.y=L.e[1]}else{q.x=L.s[0]+(i%3)*16;q.y=L.s[1]+((i%3)-1)*20-(i>2?30:0);i++}q.z=0;q.fx=1;q.mv=0;q.lt=now()});
 r.dm={t:'draw',seeker:sk.id,map:r.map};cast(r,r.dm);push(r);bList();const id=r.rid;
 setTimeout(()=>{if(rooms.get(r.id)===r&&r.st=='play'&&r.rid==id&&!r.on&&!r.done){r.t0=now();r.on=1;r.ps.forEach(q=>q.lt=now());r.ps.forEach(q=>tell(q,goMsg(r)))}},DRAW);break}
case'ps':{if(!r||r.st!='play'||!r.on||p.caught)return; // позиции проверяются: границы + предел скорости
 const L=LV[r.map],t=now(),dt=Math.max(.05,Math.min(1,(t-p.lt)/1000));p.lt=t;let x=+m.x,y=+m.y;if(!isFinite(x)||!isFinite(y))return;
 x=Math.max(10,Math.min(L.W-10,x));y=Math.max(150,Math.min(440,y));const lim=215*dt+14,d=Math.hypot(x-p.x,y-p.y);
 if(d>lim){x=p.x+(x-p.x)*lim/d;y=p.y+(y-p.y)*lim/d;tell(p,{t:'fix',x:x|0,y:y|0})}
 p.x=x;p.y=y;p.z=Math.max(0,Math.min(24,+m.z||0));p.fx=m.fx<0?-1:1;p.mv=m.mv?1:0;break}
}}

setInterval(()=>{const t=now();
 for(const [k,q] of toks)if(q.off&&!q.room&&t-q.off>GRACE)toks.delete(k);
 for(const r of [...rooms.values()]){
  for(const q of r.ps.slice())if(q.off&&t-q.off>GRACE){toks.delete(q.tok);drop(q)}
  if(!rooms.has(r.id)||r.st!='play'||!r.on)continue;
  const left=Math.max(0,LV[r.map].t-(t-r.t0)/1000),sk=r.ps.find(q=>q.id==r.seeker);
  if(!sk||(sk.off&&t-sk.off>OFF)){fin(r,'x');continue}
  for(const q of r.ps)if(q.role=='r'&&q.off&&t-q.off>OFF&&!q.caught)q.caught=2; // отвалился — не вешаем матч
  const run=r.ps.filter(q=>q.role=='r'&&!q.caught);
  if(t-r.t0>3000&&!sk.off)for(const q of run)if(Math.hypot(sk.x-q.x,sk.y-q.y)<30){q.caught=1;sk.cc++;cast(r,{t:'ev',k:'c',id:q.id,by:sk.id})}
  r.art.forEach((a,i)=>{if(!a[2])for(const q of run)if(!q.caught&&Math.hypot(a[0]-q.x,a[1]-q.y)<32){a[2]=1;q.art++;cast(r,{t:'ev',k:'a',i,id:q.id});break}});
  if(!r.ps.some(q=>q.role=='r'&&!q.caught)){fin(r,'s');continue}
  if(left<=0){fin(r,'r');continue}
  cast(r,{t:'s',T:+left.toFixed(1),p:r.ps.map(q=>[q.id,q.x|0,q.y|0,q.z|0,q.fx,q.mv,q.caught?1:0])})}
},100);
setInterval(()=>{toks.forEach(p=>tell(p,{t:'pg',ts:now()}));rooms.forEach(r=>r.st=='wait'&&push(r));bList()},2000);

function conn(w){let p=null,win=0,wc=0;
 w.onmsg=raw=>{if(now()-win>1000){win=now();wc=0}if(++wc>60)return w.s.destroy(); // ограничение частоты запросов
  let m;try{m=JSON.parse(raw)}catch(e){return}if(!m||typeof m.t!='string')return;
  if(m.t=='hi'){const old=m.tok&&toks.get(String(m.tok));
   if(old){if(old.w&&old.w!==w)old.w.s.destroy();const same=old.w===w;p=old;p.w=w;p.off=0;
    p.name=clean(m.name,14)||p.name;p.skin=['d','g','s','f','b'].includes(m.skin)?m.skin:p.skin;tell(p,{t:'hi',id:p.id,tok:p.tok,rm:p.room?1:0});
    if(!same&&p.room){push(p.room);if(p.room.st=='play')tell(p,p.room.on?goMsg(p.room):p.room.dm)}if(!p.room)sendList(p);return}
   p={id:'p'+(++seq),tok:cr.randomBytes(16).toString('hex'),w,room:null,bad:0,ping:0,streak:0,off:0,
    name:clean(m.name,14)||'Игрок',skin:['d','g','s','f','b'].includes(m.skin)?m.skin:'d'};
   toks.set(p.tok,p);tell(p,{t:'hi',id:p.id,tok:p.tok,rm:0});sendList(p);return}
  if(p)on(p,m)};
 w.onclose=()=>{if(p&&p.w===w){p.w=null;p.off=now();if(p.room)push(p.room)}}}

// минимальный WebSocket (RFC 6455) без внешних библиотек
function Sock(s){const o={buf:Buffer.alloc(0),s,onmsg(){},onclose(){}};
 o.send=d=>{if(s.destroyed)return;const b=Buffer.from(d),l=b.length;let h;
  if(l<126)h=Buffer.from([0x81,l]);else if(l<65536){h=Buffer.alloc(4);h[0]=0x81;h[1]=126;h.writeUInt16BE(l,2)}else{h=Buffer.alloc(10);h[0]=0x81;h[1]=127;h.writeBigUInt64BE(BigInt(l),2)}
  s.write(Buffer.concat([h,b]))};
 s.on('data',c=>{o.buf=Buffer.concat([o.buf,c]);for(;;){const b=o.buf;if(b.length<2)return;const op=b[0]&15,mk=b[1]&128;let l=b[1]&127,p=2;
  if(l==126){if(b.length<4)return;l=b.readUInt16BE(2);p=4}else if(l==127){if(b.length<10)return;l=Number(b.readBigUInt64BE(2));p=10}
  if(l>65536||!mk)return s.destroy();if(b.length<p+4+l)return;
  const k=b.subarray(p,p+4),d=Buffer.from(b.subarray(p+4,p+4+l));for(let i=0;i<l;i++)d[i]^=k[i&3];o.buf=b.subarray(p+4+l);
  if(op==8){s.end(Buffer.from([0x88,0]));return}if(op==9)s.write(Buffer.concat([Buffer.from([0x8a,d.length&127]),d]));else if(op==1)o.onmsg(d.toString())}});
 s.on('close',()=>o.onclose());s.on('error',()=>s.destroy());return o}

const srv=http.createServer((q,s)=>{if(q.url=='/health'){s.end('ok');return}
 fs.readFile(path.join(__dirname,'index.html'),(e,d)=>{if(e){s.writeHead(404);s.end('index.html не найден');return}s.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});s.end(d)})});
srv.on('upgrade',(q,s)=>{const k=q.headers['sec-websocket-key'];if(!k||String(q.headers.upgrade).toLowerCase()!='websocket')return s.destroy();
 s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+cr.createHash('sha1').update(k+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');conn(Sock(s))});
srv.listen(PORT,()=>console.log('STANDOFFER server on :'+PORT));
