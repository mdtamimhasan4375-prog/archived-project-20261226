"use strict";
/* Sheikh Hasina prediction market — static GitHub Pages version.
   All state lives in this browser's localStorage. Virtual/demo BDT only. */
const LS = { accounts:"shm_accounts", session:"shm_session", market:"shm_market", trades:"shm_trades", comments:"shm_comments", rounds:"shm_rounds" };
const START_BALANCE = 10000, POOL_SEED = 10000;

const $ = id => document.getElementById(id);
const bn = n => Number(n).toLocaleString("bn-BD",{maximumFractionDigits:0});
const bn1 = n => Number(n).toLocaleString("bn-BD",{minimumFractionDigits:1,maximumFractionDigits:1});
const esc = s => String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

function load(key, fallback){ try{ const v=localStorage.getItem(key); return v?JSON.parse(v):fallback; }catch(e){ return fallback; } }
function save(key, val){ localStorage.setItem(key, JSON.stringify(val)); }

let accounts = load(LS.accounts, {});           // name -> {salt, hash, balance, yes, no, owner, created}
let session  = load(LS.session, null);          // username or null
let market   = load(LS.market, null) || freshMarket(1);
let trades   = load(LS.trades, []);
let comments = load(LS.comments, []);
let rounds   = load(LS.rounds, []);
let side = "yes", authMode = "signup";

function freshMarket(round){
  return { round, yesPool:POOL_SEED, noPool:POOL_SEED, volume:0, tradeCount:0,
           history:[{t:Date.now(), p:50}] };
}
function persist(){ save(LS.accounts,accounts); save(LS.session,session); save(LS.market,market);
                    save(LS.trades,trades); save(LS.comments,comments); save(LS.rounds,rounds); }
function me(){ return session && accounts[session] ? accounts[session] : null; }
function yesPrice(){ return market.yesPool/(market.yesPool+market.noPool); }
function priceOf(s){ return s==="yes" ? yesPrice() : 1-yesPrice(); }
function toast(msg){ const t=$("toast"); t.textContent=msg; t.classList.remove("hidden");
                     clearTimeout(t._h); t._h=setTimeout(()=>t.classList.add("hidden"),3400); }

/* ---------- password hashing (salted SHA-256, never plain text) ---------- */
async function hashPass(salt, pass){
  const data = new TextEncoder().encode(salt+":"+pass);
  if (window.crypto && crypto.subtle){
    const buf = await crypto.subtle.digest("SHA-256", data);
    return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
  }
  let h1=0xdeadbeef, h2=0x41c6ce57; // fallback for non-secure contexts
  for (const ch of salt+":"+pass){ const c=ch.charCodeAt(0);
    h1=Math.imul(h1^c,2654435761); h2=Math.imul(h2^c,1597334677); }
  return (h2>>>0).toString(16)+(h1>>>0).toString(16);
}
function newSalt(){ return [...crypto.getRandomValues(new Uint8Array(8))].map(b=>b.toString(16).padStart(2,"0")).join(""); }

/* ---------- auth ---------- */
function openAuth(mode){ authMode=mode; $("authError").classList.add("hidden");
  $("authTitle").textContent = mode==="signup" ? "অ্যাকাউন্ট খুলুন" : "লগইন করুন";
  $("authSubmit").textContent = mode==="signup" ? "অ্যাকাউন্ট খুলুন" : "লগইন করুন";
  $("authSwitch").textContent = mode==="signup" ? "আগে থেকে অ্যাকাউন্ট আছে? লগইন করুন" : "নতুন অ্যাকাউন্ট খুলুন";
  $("authModal").classList.remove("hidden"); $("authName").focus(); }
function closeAuth(){ $("authModal").classList.add("hidden"); }
function authError(msg){ const e=$("authError"); e.textContent=msg; e.classList.remove("hidden"); }

async function submitAuth(){
  const name=$("authName").value.trim(), pass=$("authPass").value;
  if (name.length<2) return authError("নাম কমপক্ষে ২ অক্ষরের হতে হবে।");
  if (pass.length<4) return authError("পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।");
  if (authMode==="signup"){
    if (accounts[name]) return authError("এই নামে অ্যাকাউন্ট আছে — লগইন করুন।");
    const salt=newSalt();
    accounts[name]={ salt, hash:await hashPass(salt,pass), balance:START_BALANCE,
                     yes:0, no:0, owner:Object.keys(accounts).length===0, created:Date.now() };
    session=name; persist(); closeAuth(); render();
    toast("🎉 স্বাগতম "+name+"! ১০,০০০ ভার্চুয়াল BDT ব্যালেন্স পেয়েছেন।");
  } else {
    const acc=accounts[name];
    if (!acc) return authError("এই নামে অ্যাকাউন্ট নেই — আগে অ্যাকাউন্ট খুলুন।");
    if (await hashPass(acc.salt,pass) !== acc.hash) return authError("পাসওয়ার্ড ভুল হয়েছে।");
    session=name; persist(); closeAuth(); render();
    toast("👋 আবার স্বাগতম, "+name+"!");
  }
  $("authPass").value="";
}

/* ---------- trading ---------- */
function setSide(s){ side=s;
  $("sideYes").classList.toggle("active", s==="yes");
  $("sideNo").classList.toggle("active", s==="no");
  updateEstimate(); }
function updateEstimate(){
  const amt=parseFloat($("amount").value), el=$("estimate");
  if (!amt || amt<=0){ el.textContent="পরিমাণ লিখলেই সম্ভাব্য শেয়ার ও পে-আউট দেখা যাবে।"; return; }
  const p=priceOf(side), shares=amt/p;
  el.textContent="≈ "+bn(shares)+"টি “"+(side==="yes"?"আসবে":"আসবে না")+"” শেয়ার পাবেন · ঠিক হলে পে-আউট ≈ "+bn(shares)+" BDT (দাম "+bn1(p*100)+"%)";
}
function placeTrade(){
  const acc=me();
  if (!acc){ openAuth("signup"); toast("ট্রেড ধরতে আগে অ্যাকাউন্ট খুলুন।"); return; }
  const amt=Math.floor(parseFloat($("amount").value));
  if (!amt || amt<10) return toast("⚠️ কমপক্ষে ১০ BDT ট্রেড ধরতে হবে।");
  if (amt>acc.balance) return toast("⚠️ ব্যালেন্সে এত BDT নেই। আপনার ব্যালেন্স: "+bn(acc.balance)+" BDT");
  const p=priceOf(side), shares=amt/p;
  acc.balance-=amt; acc[side]+=shares;
  if (side==="yes") market.yesPool+=amt; else market.noPool+=amt;
  market.volume+=amt; market.tradeCount++;
  market.history.push({t:Date.now(), p:yesPrice()*100});
  trades.unshift({user:session, side, amount:amt, shares, price:p*100, round:market.round, t:Date.now(), kind:"buy"});
  persist(); render();
  toast("✅ ট্রেড ধরা হয়েছে: "+(side==="yes"?"আসবে":"আসবে না")+" — "+bn(amt)+" BDT");
}
function sellShares(s, fraction){
  const acc=me(); if(!acc) return;
  const held=acc[s]; if (held<=0) return;
  const qty=held*fraction, p=priceOf(s), value=qty*p;
  acc[s]-=qty; acc.balance+=value;
  if (s==="yes") market.yesPool=Math.max(POOL_SEED*0.05, market.yesPool-value);
  else market.noPool=Math.max(POOL_SEED*0.05, market.noPool-value);
  market.volume+=value; market.tradeCount++;
  market.history.push({t:Date.now(), p:yesPrice()*100});
  trades.unshift({user:session, side:s, amount:value, shares:qty, price:p*100, round:market.round, t:Date.now(), kind:"sell"});
  persist(); render();
  toast("💰 বিক্রি হয়েছে: "+bn(value)+" BDT ব্যালেন্সে যোগ হয়েছে।");
}

/* ---------- owner: declare result / new round ---------- */
function declareResult(winner){
  const acc=me(); if(!acc || !acc.owner) return;
  if (!confirm("ফলাফল ঘোষণা করবেন: “"+(winner==="yes"?"আসবে":"আসবে না")+"”? জয়ীদের পে-আউট দিয়ে নতুন রাউন্ড শুরু হবে।")) return;
  let paid=0;
  for (const name of Object.keys(accounts)){
    const a=accounts[name]; paid+=a[winner]; a.balance+=a[winner]; a.yes=0; a.no=0;
  }
  rounds.unshift({round:market.round, winner, paid, trades:market.tradeCount, volume:market.volume, t:Date.now()});
  market=freshMarket(market.round+1);
  persist(); render();
  toast("🏁 রাউন্ড শেষ! মোট পে-আউট "+bn(paid)+" BDT। নতুন রাউন্ড ৫০/৫০ দামে শুরু।");
}

/* ---------- comments ---------- */
function postComment(){
  if (!me()){ openAuth("signup"); toast("কমেন্ট করতে আগে অ্যাকাউন্ট খুলুন।"); return; }
  const text=$("commentInput").value.trim();
  if (!text) return toast("⚠️ আগে কিছু লিখুন।");
  comments.unshift({user:session, text, t:Date.now()});
  $("commentInput").value=""; persist(); renderComments();
}

/* ---------- rendering ---------- */
function positionValue(a){ return a.yes*yesPrice() + a.no*(1-yesPrice()); }
function renderTop(){
  const acc=me(), el=$("topActions");
  if (acc){
    el.innerHTML='<span class="balance-pill">💰 '+bn(acc.balance)+' BDT</span>'+
      '<span class="balance-pill">👤 '+esc(session)+(acc.owner?" (মালিক)":"")+'</span>'+
      '<button type="button" class="ghost-btn" id="logoutBtn">লগআউট</button>';
    $("logoutBtn").onclick=()=>{ session=null; persist(); render(); toast("লগআউট হয়েছে।"); };
  } else {
    el.innerHTML='<button type="button" class="ghost-btn" id="loginBtn">লগইন</button>'+
      '<button type="button" class="primary-btn" id="signupBtn">অ্যাকাউন্ট খুলুন</button>';
    $("loginBtn").onclick=()=>openAuth("login");
    $("signupBtn").onclick=()=>openAuth("signup");
  }
}
function renderAccount(){
  const acc=me(), el=$("accountBody");
  if (!acc){
    el.innerHTML='<p class="empty">ট্রেড ধরতে অ্যাকাউন্ট খুলুন — ফ্রি <b>১০,০০০ ভার্চুয়াল BDT</b> পাবেন।</p>'+
      '<button type="button" class="trade-btn" id="accSignup">অ্যাকাউন্ট খুলুন</button>';
    $("accSignup").onclick=()=>openAuth("signup"); return;
  }
  const rows=["yes","no"].map(s=>{
    const held=acc[s], val=held*priceOf(s);
    return "<tr><td><span class='tag "+s+"'>"+(s==="yes"?"আসবে":"আসবে না")+"</span></td>"+
      "<td>"+bn(held)+" শেয়ার</td><td>"+bn(val)+" BDT</td>"+
      "<td>"+(held>0?'<button type="button" class="sell-btn" data-sell="'+s+'">বিক্রি করুন</button>':"—")+"</td></tr>";
  }).join("");
  el.innerHTML="<p>ব্যালেন্স: <b>"+bn(acc.balance)+" BDT</b> · পজিশনের মূল্য: <b>"+bn(positionValue(acc))+" BDT</b> · মোট: <b>"+bn(acc.balance+positionValue(acc))+" BDT</b></p>"+
    "<table><tr><th>পক্ষ</th><th>শেয়ার</th><th>বর্তমান মূল্য</th><th></th></tr>"+rows+"</table>";
  el.querySelectorAll("[data-sell]").forEach(b=>b.onclick=()=>sellShares(b.dataset.sell,1));
}
function renderLeaderboard(){
  const names=Object.keys(accounts);
  const el=$("leaderboard");
  if (!names.length){ el.innerHTML='<p class="empty">এখনো কোনো অ্যাকাউন্ট নেই। প্রথম অ্যাকাউন্ট খুলুন!</p>'; return; }
  const sorted=names.map(n=>({n,total:accounts[n].balance+positionValue(accounts[n])}))
                    .sort((a,b)=>b.total-a.total).slice(0,10);
  el.innerHTML="<table><tr><th>#</th><th>নাম</th><th>মোট মূল্য</th></tr>"+
    sorted.map((r,i)=>"<tr><td>"+bn(i+1)+"</td><td>"+esc(r.n)+(r.n===session?" (আপনি)":"")+"</td><td>"+bn(r.total)+" BDT</td></tr>").join("")+"</table>";
}
function renderTrades(){
  const el=$("tradeHistory");
  const list=trades.filter(t=>t.round===market.round).slice(0,15);
  if (!list.length){ el.innerHTML='<p class="empty">এই রাউন্ডে এখনো কোনো ট্রেড হয়নি। প্রথম ট্রেডটা আপনিই ধরুন!</p>'; return; }
  el.innerHTML="<table><tr><th>নাম</th><th>পক্ষ</th><th>পরিমাণ</th><th>দাম</th></tr>"+
    list.map(t=>"<tr><td>"+esc(t.user)+"</td><td><span class='tag "+t.side+"'>"+(t.side==="yes"?"আসবে":"আসবে না")+"</span>"+(t.kind==="sell"?" বিক্রি":"")+"</td><td>"+bn(t.amount)+" BDT</td><td>"+bn1(t.price)+"%</td></tr>").join("")+"</table>";
}
function renderComments(){
  const el=$("comments");
  if (!comments.length){ el.innerHTML='<p class="empty">এখনো কোনো কমেন্ট নেই। আপনার ধারণা লিখুন!</p>'; return; }
  el.innerHTML=comments.slice(0,30).map(c=>'<div class="comment"><b>'+esc(c.user)+"</b><small>"+
    new Date(c.t).toLocaleString("bn-BD")+"</small><p>"+esc(c.text)+"</p></div>").join("");
}
function renderOwner(){
  const acc=me();
  $("ownerCard").classList.toggle("hidden", !(acc && acc.owner));
  $("pastRounds").innerHTML = rounds.length
    ? "<h3>আগের রাউন্ড</h3><table><tr><th>রাউন্ড</th><th>ফলাফল</th><th>পে-আউট</th></tr>"+
      rounds.map(r=>"<tr><td>"+bn(r.round)+"</td><td>"+(r.winner==="yes"?"আসবে ✅":"আসবে না ❌")+"</td><td>"+bn(r.paid)+" BDT</td></tr>").join("")+"</table>"
    : "";
}
function drawChart(){
  const cv=$("chart"), ctx=cv.getContext("2d"), W=cv.width, H=cv.height, pad=34;
  ctx.clearRect(0,0,W,H);
  ctx.strokeStyle="#334155"; ctx.fillStyle="#94a3b8"; ctx.font="13px sans-serif";
  [0,25,50,75,100].forEach(v=>{ const y=H-pad-(v/100)*(H-2*pad);
    ctx.beginPath(); ctx.moveTo(pad,y); ctx.lineTo(W-10,y); ctx.stroke();
    ctx.fillText(v+"%",4,y+4); });
  const pts=market.history;
  ctx.strokeStyle="#22c55e"; ctx.lineWidth=3; ctx.beginPath();
  pts.forEach((pt,i)=>{ const x=pad+(pts.length===1?0.5:i/(pts.length-1))*(W-pad-16);
    const y=H-pad-(pt.p/100)*(H-2*pad);
    i===0?ctx.moveTo(x,y):ctx.lineTo(x,y); });
  ctx.stroke(); ctx.lineWidth=1;
  const last=pts[pts.length-1];
  ctx.fillStyle="#22c55e";
  ctx.beginPath(); ctx.arc(W-16,H-pad-(last.p/100)*(H-2*pad),5,0,7); ctx.fill();
}
function render(){
  const yp=yesPrice()*100;
  $("roundNo").textContent=bn(market.round);
  $("yesPct").textContent=bn1(yp)+"%";
  $("noPct").textContent=bn1(100-yp)+"%";
  $("yesBar").style.width=yp+"%";
  $("statTrades").textContent=bn(market.tradeCount);
  $("statVolume").textContent=bn(market.volume)+" BDT";
  $("statAccounts").textContent=bn(Object.keys(accounts).length);
  renderTop(); renderAccount(); renderLeaderboard(); renderTrades(); renderComments(); renderOwner();
  drawChart(); updateEstimate();
}

/* ---------- wiring ---------- */
$("sideYes").onclick=()=>setSide("yes");
$("sideNo").onclick=()=>setSide("no");
$("amount").addEventListener("input",updateEstimate);
document.querySelectorAll(".chip").forEach(c=>c.onclick=()=>{ $("amount").value=c.dataset.amt; updateEstimate(); });
$("tradeBtn").onclick=placeTrade;
$("commentBtn").onclick=postComment;
$("commentInput").addEventListener("keydown",e=>{ if(e.key==="Enter") postComment(); });
$("authClose").onclick=closeAuth;
$("authSubmit").onclick=submitAuth;
$("authSwitch").onclick=()=>openAuth(authMode==="signup"?"login":"signup");
$("authPass").addEventListener("keydown",e=>{ if(e.key==="Enter") submitAuth(); });
$("declareYes").onclick=()=>declareResult("yes");
$("declareNo").onclick=()=>declareResult("no");
persist(); render();
