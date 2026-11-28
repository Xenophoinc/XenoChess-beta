/* XENO GUARD reviewer dashboard. All access is enforced by the database; this page holds no secrets.
   Everything from the database is written with textContent. There is no ban or restrict action. */
const $=id=>document.getElementById(id);
const config=window.XENO_GUARD_CONFIG,issue=GuardAPI.problem(config),SKEY="xeno.guard.admin";
const api=issue?null:GuardAPI.create(config,()=>{try{return JSON.parse(sessionStorage.getItem(SKEY))}catch(e){return null}},s=>{try{s?sessionStorage.setItem(SKEY,JSON.stringify(s)):sessionStorage.removeItem(SKEY)}catch(e){}});
const STATUS={open:"Waiting for review",no_concern:"No concern",inconclusive:"Inconclusive",concern_noted:"Concern noted (not proof)"};
const FAMILY={moves:"Move choices",timing:"Timing",history:"Change from earlier games"};
const INNOCENT={moves:["A strong or quickly improving player","Simple or forcing positions","Memorized lines that go beyond the opening list","A weak opponent that makes the right reply easy to see"],
  timing:["A steady personal rhythm","Playing to the increment or a time habit","A slow device, a slow connection or interruptions"],
  history:["Study or practice between games","A different person using the same browser","Earlier games played casually, tired or while learning"]};
const el=(tag,props={},...kids)=>{const e=document.createElement(tag);for(const [k,v] of Object.entries(props))k==="class"?e.className=v:e[k]=v;for(const c of kids)if(c!=null)e.append(c);return e};
const table=(heads,rows)=>el("div",{class:"scroll"},el("table",{},el("thead",{},el("tr",{},...heads.map(h=>el("th",{textContent:h})))),el("tbody",{},...rows.map(cells=>el("tr",{},...cells.map(c=>c instanceof Node?el("td",{},c):el("td",{textContent:c==null?"–":String(c)})))))));
const who=id=>"Player "+String(id).slice(0,8),when=t=>new Date(t).toLocaleString(),pct=x=>x==null?"–":Math.round(x*100)+"%",secs=x=>x==null?"–":(x/1000).toFixed(1)+"s";
const say=(t,bad)=>{$("msg").textContent=t;$("msg").className=bad?"bad":"";$("msg").hidden=!t};
const inList=ids=>"in.("+ids.map(encodeURIComponent).join(",")+")";
let tab="flags",busy=false;
async function guard(task){try{await task()}catch(e){if(e.status===401){await api.signOut();showLogin();say("Please sign in again.",true)}else say(e.message,true)}}
function showLogin(){$("login").hidden=false;$("main").hidden=true}
async function enter(){
  if(await api.rpc("guard_is_admin")!==true){await api.signOut();showLogin();say("This account isn't on the reviewer list.",true);return}
  $("login").hidden=true;$("main").hidden=false;say("");await open_(tab);
}
async function open_(name){
  tab=name;document.querySelectorAll("[data-tab]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.tab===name));
  const view=$("view");view.replaceChildren(el("p",{textContent:"Loading…"}));
  await ({flags:flagList,games:gameList,data:dataView}[name])(view);
}
async function flagList(view){
  const flags=await api.select("guard_flags","select=*&order=created_at.desc&limit=200");
  const filter=el("select",{id:"filter"},...[["open","Waiting for review"],["all","All"],["no_concern",STATUS.no_concern],["inconclusive",STATUS.inconclusive],["concern_noted",STATUS.concern_noted]].map(([v,t])=>el("option",{value:v,textContent:t})));
  const box=el("div");
  const paint=()=>{const shown=flags.filter(f=>filter.value==="all"||f.status===filter.value);
    box.replaceChildren(shown.length?table(["Player","Suggested","Evidence types","Still supported","Status",""],shown.map(f=>[who(f.user_id),when(f.created_at),(f.details.families||[]).map(x=>FAMILY[x]||x).join(" + "),f.current?"Yes":"No: newer results no longer support it",STATUS[f.status],el("button",{textContent:"Open",onclick:()=>guard(()=>flagDetail(f.id))})])):el("p",{textContent:"No flags in this list."}))};
  filter.onchange=paint;view.replaceChildren(el("label",{},"Show ",filter),box);paint();
}
async function playerGames(user){
  const games=await api.select("guard_games","select=*&user_id=eq."+encodeURIComponent(user)+"&order=started_at.desc&limit=60");
  const done=games.filter(g=>g.status==="analyzed");
  const analyses=done.length?await api.select("guard_analyses","select=*&game_id="+inList(done.map(g=>g.id))):[];
  const by=Object.fromEntries(analyses.map(a=>[a.game_id,a]));
  return games.map(g=>({...g,analysis:by[g.id]}));
}
const assessOf=games=>GuardCore.assess(games.filter(g=>g.status==="analyzed"&&g.analysis).map(g=>({id:g.id,playedAt:g.started_at,features:g.analysis.features})));
async function flagDetail(id){
  const [flag]=await api.select("guard_flags","select=*&id=eq."+encodeURIComponent(id));if(!flag)throw Error("That flag no longer exists.");
  const games=await playerGames(flag.user_id),record=games.find(g=>g.id===flag.game_id)||(await api.select("guard_games","select=*&id=eq."+flag.game_id))[0];
  const analysis=record.analysis||(await api.select("guard_analyses","select=*&game_id=eq."+flag.game_id))[0];
  const reviews=await api.select("guard_reviews","select=*&flag_id=eq."+flag.id+"&order=created_at.asc");
  const view=$("view"),f=analysis.features,show=v=>Object.entries(v).map(([k,x])=>k+" "+x).join(", ");
  const families=flag.details.families||[];
  view.replaceChildren(el("button",{textContent:"‹ All flags",onclick:()=>guard(()=>open_("flags"))}),
    el("h2",{textContent:who(flag.user_id)+" · "+when(record.started_at)}),
    el("p",{class:"warn",textContent:"These signals are reasons to look more closely. They do NOT prove cheating. Honest players can match every one of them."}),
    el("p",{textContent:"Status: "+STATUS[flag.status]+(flag.current?"":" · Newer results no longer support this flag.")}),
    el("p",{textContent:"Based on "+flag.details.context.qualityGames+" games with a move-choice signal among "+flag.details.context.countedGames+" counted games."}),
    el("h3",{textContent:"Signals in this game"}),table(["Type","What was seen","Measured","Rule"],flag.details.signals.map(s=>[FAMILY[s.family]||s.family,s.text,show(s.value),show(s.limit)])),
    el("h3",{textContent:"Other possible explanations"}),el("ul",{},...families.flatMap(x=>(INNOCENT[x]||[]).map(t=>el("li",{textContent:t})))),
    el("h3",{textContent:"This game"}),table(["Bot","Color","Time control","Result","Judged moves","Engine's first move","Average loss","Median think","Timing check"],[[record.bot_rating,record.player_color==="w"?"White":"Black",record.time_control,record.outcome,f.judged,pct(f.topMatch),f.avgLoss,secs(f.medianMs),record.timing_ok?"consistent":"failed: timing ignored"]]),
    replay(record,analysis),
    el("h3",{textContent:"Player's recent games"}),historyTable(games),
    el("h3",{textContent:"Your decision"}),decisionForm(flag),
    el("h3",{textContent:"Review history"}),reviews.length?table(["When","Reviewer","Decision","Note"],reviews.map(r=>[when(r.created_at),String(r.reviewer).slice(0,8),STATUS[r.decision],r.note])):el("p",{textContent:"No decisions yet."}));
}
const historyTable=games=>table(["Played","Bot","Result","Judged","First-move match","Avg loss","Accuracy","Think spread","Note"],games.slice(0,25).map(g=>{const f=g.analysis&&g.analysis.features||{};
  return [when(g.started_at),g.bot_rating,g.outcome,f.judged,pct(f.topMatch),f.avgLoss,f.accuracy,f.timeCv,g.status!=="analyzed"?g.status+(f.invalid?": "+f.invalid:""):g.assisted?"assisted: not counted":f.counted?"counted":"too short: not counted"]}));
function replay(record,analysis){
  const positions=[new Chess().fen()],game=new Chess(),sans=[];
  for(const u of record.moves){const m=game.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});if(!m)break;sans.push(m.san);positions.push(game.fen())}
  const byPly=Object.fromEntries(analysis.evidence.map(r=>[r.ply,r]));
  const board=el("div",{id:"gboard"});let at=0;
  const draw=n=>{at=Math.max(0,Math.min(sans.length,n));const p=new Chess(positions[at]);board.replaceChildren(...[...Array(64)].map((_,i)=>{let r=i>>3,c=i%8;if(record.player_color==="b"){r=7-r;c=7-c}
      const x=p.get("abcdefgh"[c]+(8-r)),cell=el("i",{class:(r+c)%2?"d":"l"});if(x)cell.innerHTML='<span class="'+(x.color==="w"?"w":"b")+'">'+pieceSVG(x.type)+"</span>";return cell}));   // fixed piece art only
    label.textContent=at?"After "+Math.ceil(at/2)+(at%2?". ":"… ")+sans[at-1]:"Start position"};
  const label=el("p");
  const nav=el("div",{class:"row"},el("button",{textContent:"‹ Previous",onclick:()=>draw(at-1)}),el("button",{textContent:"Next ›",onclick:()=>draw(at+1)}));
  const rows=analysis.evidence.map(r=>[el("button",{textContent:Math.floor(r.ply/2)+1+(r.ply%2?"… ":". ")+r.san,onclick:()=>draw(r.ply+1)}),secs(r.thinkMs),r.excluded?"–":r.best,r.excluded?"–":r.isTop?"Yes":"No",r.excluded?"–":r.loss,r.excluded?"skipped: "+r.excluded:r.critical?"one move stands out":""]);
  const out=el("div",{class:"replay"},el("div",{},board,label,nav),table(["Player's move","Think","Engine's first move","Same?","Loss","Note"],rows));
  draw(0);return out;
}
function decisionForm(flag){
  const choice=el("select",{id:"decision"},...Object.entries(STATUS).map(([v,t])=>el("option",{value:v,textContent:v==="open"?"Reopen / keep waiting":t})));choice.value="inconclusive";
  const note=el("textarea",{id:"note",rows:3,maxLength:2000,placeholder:"Why? Mention what you checked and other explanations you considered."});
  const save=el("button",{id:"savedecision",textContent:"Save decision",onclick:()=>guard(async()=>{
    if(note.value.trim().length<5){say("Write a short reason first.",true);return}
    save.disabled=true;await api.rpc("guard_review",{p_flag:flag.id,p_decision:choice.value,p_note:note.value.trim()});await flagDetail(flag.id);say("Decision saved. Nothing happens to the player's account.")})});
  return el("div",{class:"form"},el("label",{},"Decision ",choice),note,save);
}
async function gameList(view){
  const games=await api.select("guard_games","select=*&order=received_at.desc&limit=200");
  const pending=games.filter(g=>g.status==="pending").length;
  const users=[...new Set(games.map(g=>g.user_id))];
  const rows=[];
  for(const u of users.slice(0,40)){const mine=await playerGames(u),a=assessOf(mine);
    rows.push([who(u),mine.length,a.countedGames,a.qualityGames,a.status,el("button",{textContent:"View games",onclick:()=>{$("playerbox").replaceChildren(el("h3",{textContent:who(u)}),historyTable(mine));$("playerbox").scrollIntoView()}})])}
  view.replaceChildren(el("p",{textContent:pending+" games waiting for analysis (of the newest "+games.length+")."}),
    rows.length?table(["Player","Games","Counted","With move signal","Summary",""],rows):el("p",{textContent:"No games stored yet."}),
    el("p",{class:"note",textContent:"“High accuracy only, not flagged” means there is no second kind of evidence. Strong players often look like this."}),el("div",{id:"playerbox"}));
}
async function analyzePending(){
  if(busy)return;busy=true;$("analyzeall").disabled=true;const engine=makeEngine();
  try{
    const pending=await api.select("guard_games","select=*&status=eq.pending&order=started_at.asc&limit=40"),users=new Set();
    for(const [i,g] of pending.entries()){
      const out=await GuardAnalyzer.analyzeGame(g,engine,OPENINGS,(k,n)=>say("Game "+(i+1)+" of "+pending.length+": move "+k+" of "+n));
      await api.rpc("guard_save_analysis",{p_game:g.id,p_valid:out.valid,p_features:out.features,p_evidence:out.evidence,p_engine:"Stockfish 10 "+(engine.fast?"wasm":"js")+" depth "+GuardAnalyzer.DEPTH+" multipv 3",p_core:GuardCore.VERSION});
      users.add(g.user_id);
    }
    // also re-check players from games saved earlier, in case a previous run stopped half way
    const recent=await api.select("guard_games","select=user_id&status=eq.analyzed&order=received_at.desc&limit=200");recent.forEach(g=>users.add(g.user_id));
    for(const u of users){const a=assessOf(await playerGames(u));
      await api.rpc("guard_sync_flags",{p_user:u,p_considered:a.rows.slice(-GuardCore.T.window).map(r=>r.id),p_flags:a.flags})}
    await open_(tab);say("Analyzed "+pending.length+" new games and re-checked "+users.size+" players."+(pending.length===40?" Press again for more.":""));
  }finally{engine.terminate();busy=false;$("analyzeall").disabled=false}
}
async function dataView(view){
  const days=el("input",{id:"days",type:"number",min:30,value:180});
  const confirm_=el("div",{class:"row",hidden:true},el("span",{textContent:"Permanently delete those games, their analyses, flags and review notes?"}),el("button",{class:"danger",textContent:"Yes, delete",onclick:()=>guard(async()=>{const n=await api.rpc("guard_purge",{p_days:+days.value});confirm_.hidden=true;say("Deleted "+n+" old game sessions.")})}),el("button",{textContent:"Cancel",onclick:()=>{confirm_.hidden=true}}));
  view.replaceChildren(el("h3",{textContent:"Retention"}),el("p",{textContent:"Delete records you no longer need. The smallest allowed age is 30 days."}),el("label",{},"Delete games older than ",days," days "),el("button",{textContent:"Delete old records",onclick:()=>{confirm_.hidden=false}}),confirm_);
}
$("form").onsubmit=e=>{e.preventDefault();guard(async()=>{say("Signing in…");await api.signInPassword($("email").value.trim(),$("password").value);$("password").value="";await enter()})};
$("signout").onclick=()=>guard(async()=>{await api.signOut();$("view").replaceChildren();showLogin();say("Signed out.")});
$("analyzeall").onclick=()=>guard(analyzePending);
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>guard(()=>open_(b.dataset.tab)));
if(!api){$("form").hidden=true;say(issue==="not set up"?"Not set up yet. Put your project address and publishable key in guard-config.js, next to this page.":"Setup problem: "+issue+".",true)}
else if(api.signedIn)guard(enter);
