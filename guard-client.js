/* XENO GUARD recorder inside the game. OFF unless the site owner configured it AND the player turns it on.
   It records only: Play Bots moves, the player's think time per move, bot rating, color, time control,
   result, and whether in-game Hint/Undo was used (a start record is opened when a game begins). It does not watch tabs, focus, mouse, keyboard,
   clipboard, other sites or the device, and it adds no event listeners for any of those. */
const XenoGuard=(()=>{
  const KEY="xeno.guard",VERSION="1.0.0";   // separate from the progress save; never exported with it
  const config=window.XENO_GUARD_CONFIG,issue=GuardAPI.problem(config);
  const read=()=>{try{const d=JSON.parse(localStorage.getItem(KEY));if(d&&typeof d==="object")return {consent:d.consent===true,session:d.session||null,queue:Array.isArray(d.queue)?d.queue.slice(-20):[]}}catch(e){}return {consent:false,session:null,queue:[]}};
  const write=change=>{const d=read();change(d);try{localStorage.setItem(KEY,JSON.stringify(d))}catch(e){}return d};
  const api=issue?null:GuardAPI.create(config,()=>read().session,s=>write(d=>d.session=s));
  const on=()=>!!api&&read().consent;
  let rec=null,message="",sending=false;

  function begin(){
    rec=null;
    if(!on()||mode!=="bots"){badge();return}
    const mine={game:gameId,think:[],turn:you==="w"?performance.now():null,done:false};
    mine.session=api.signInAnonymously().then(()=>api.rpc("guard_start",{p_bot:BOTS[bot][0],p_color:you,p_time:timeName(tc)})).catch(e=>{say_("This game isn't being recorded: "+e.message);return null});
    rec=mine;badge();
  }
  const current=()=>rec&&on()&&mode==="bots"&&rec.game===gameId?rec:null;
  function moved(color,ply){
    const r=current();if(!r)return;
    r.think.length=ply;   // an undo drops later entries
    r.think[ply]=color===you&&r.turn!=null?Math.max(0,Math.min(86400000,Math.round(performance.now()-r.turn))):null;
    r.turn=color===you?null:performance.now();
  }
  function finished(){
    const r=current();if(!r||r.done||!result())return;
    const hist=game.history({verbose:true});if(!hist.length)return;
    r.done=true;
    const text=result(),payload={p_moves:hist.map(m=>m.from+m.to+(m.promotion||"")),p_think:hist.map((m,i)=>Number.isFinite(r.think[i])?r.think[i]:null),
      p_outcome:/You win/.test(text)?"win":/^Draw/.test(text)?"draw":"loss",p_assisted:!!assisted,p_version:VERSION};
    r.session.then(id=>{if(!id||!on())return;write(d=>d.queue.push({p_session:id,...payload}));flush()});
  }
  async function flush(){
    if(sending||!on())return;sending=true;
    try{for(;;){const item=read().queue[0];if(!item||!on())break;
      try{await api.rpc("guard_finish",item)}
      catch(e){if(!e.status||e.status>=500||e.status===401||e.status===429){say_("A finished game will be sent later.");break}say_("A game was refused by the server: "+e.message)}
      write(d=>d.queue=d.queue.filter(x=>x.p_session!==item.p_session))}}
    finally{sending=false;paint()}
  }
  function enable(){if(!api)return;write(d=>d.consent=true);say_("Recording is on. It starts with your next Play Bots game.");paint()}
  function disable(){write(d=>{d.consent=false;d.queue=[]});rec=null;say_("Recording is off. Nothing more will be sent. Games already sent stay until you delete them.");badge();paint()}
  async function download(){
    try{const data=await api.rpc("guard_export_my_data"),text=JSON.stringify(data,null,2);$("gdata").value=text;$("gdata").hidden=false;say_(data.length+" stored game records are shown below.")}
    catch(e){say_(e.status===401?"There are no records for this browser yet.":"Couldn't get your records: "+e.message)}
  }
  async function erase(){
    try{const n=await api.rpc("guard_delete_my_data");write(d=>{d.queue=[]});rec=null;badge();$("gdata").hidden=true;say_("Deleted "+n+" game records, with their analysis and review notes, from the game database.")}
    catch(e){say_(e.status===401?"There are no records for this browser to delete.":"Delete failed, so your records may still be stored: "+e.message)}
    paint();
  }
  const say_=t=>{message=t;const e=$("gmsg");if(e){e.textContent=t;e.hidden=!t}};
  function badge(){const e=$("gbadge");if(e)e.hidden=!current()}
  function paint(){
    if(!$("gstate"))return;const active=on(),waiting=read().queue.length;
    $("gstate").textContent=!api?"Not set up on this copy of Xeno Chess. Nothing is sent anywhere."+(issue!=="not set up"?" Problem: "+issue+".":""):
      active?"Recording is ON for finished Play Bots games."+(waiting?" Waiting to send: "+waiting+".":""):"Recording is OFF. Nothing is sent.";
    $("gon").hidden=!api||active;$("goff").hidden=!active;$("gagreebox").hidden=!api||active;$("gon").disabled=!$("gagree").checked;
    $("gget").hidden=$("gdel").hidden=!api||!read().session;
  }
  function build(){
    const card=document.createElement("div");card.className="card stack";card.id="gcard";
    card.innerHTML=`<h2>🛡 XENO GUARD fair play</h2><p id="gstate" role="status"></p>
<details><summary>What is recorded, and what isn't</summary><p class="note"><b>Recorded when on:</b> finished Play Bots games (the moves, your time on each move, bot rating, your color, time control, result, whether Hint or Undo was used, game version and times). When a game starts, the bot rating, your color, time control and start time are sent to open a record, even if you don't finish. Moves and think times are sent only after it finishes. A random account ID links your games together. Your player name and saved progress are not sent.</p>
<p class="note"><b>Never recorded:</b> other tabs or sites, whether you switch windows, mouse or keyboard activity, clipboard, camera, microphone, files, moves from unfinished games, or Coach, puzzle, lesson and calculator activity.</p>
<p class="note">The site owner's reviewers can see these records. The database host also sees ordinary connection details such as your IP address. A flag only asks a person to look. It is not proof of cheating and it never bans anyone.</p></details>
<label class="row" id="gagreebox"><input type="checkbox" id="gagree"> I understand what will be recorded and agree.</label>
<div class="row"><button class="btn main" id="gon">Turn on recording</button><button class="btn" id="goff">Turn off</button><button class="btn" id="gget">Show my records</button><button class="btn" id="gdel">Delete my records</button></div>
<div class="row" id="gconfirm" hidden><span>Delete all records for this browser from the database?</span><button class="btn danger" id="gyes">Yes, delete</button><button class="btn" id="gno">Cancel</button></div>
<p class="note" id="gmsg" role="status" hidden></p><textarea id="gdata" class="btn" rows="6" readonly aria-label="Your stored records" hidden></textarea>
<p class="note">Clearing site data removes the random ID from this browser. After that you can't delete those records yourself, so delete them first or ask the site owner.</p>`;
    $("settings").insertBefore(card,$("credits"));
    const note=document.createElement("p");note.id="gbadge";note.className="note";note.hidden=true;note.textContent="🛡 This game will be recorded for fair-play review when it ends. Turn this off in Settings.";
    $("status").after(note);
    $("gagree").onchange=paint;$("gon").onclick=enable;$("goff").onclick=disable;$("gget").onclick=download;
    $("gdel").onclick=()=>{$("gconfirm").hidden=false};$("gno").onclick=()=>{$("gconfirm").hidden=true};$("gyes").onclick=()=>{$("gconfirm").hidden=true;erase()};
    paint();
  }
  /* hooks: wrap three game functions; the originals do all the chess work unchanged */
  function install(){
    const baseNew=newGame,baseMove=doMove,baseSave=saveGame,safe=f=>{try{f()}catch(e){console.warn("XENO GUARD:",e.message)}};
    newGame=function(){const out=baseNew.apply(this,arguments);safe(begin);return out};
    // time the move before the game updates, because the original saves a finished game immediately
    doMove=function(m){
      let legal=false,color=game.turn(),ply=game.history().length;
      safe(()=>{legal=!flagged()&&!!new Chess(game.fen()).move(m);if(legal)moved(color,ply)});
      return baseMove.apply(this,arguments);
    };
    saveGame=function(){const out=baseSave.apply(this,arguments);safe(finished);return out};
    $("new").onclick=$("bnew").onclick=()=>newGame();
    build();flush();
  }
  install();
  return {flush,get on(){return on()},get issue(){return issue}};
})();
