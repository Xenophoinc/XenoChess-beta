/* XENO GUARD analyzer. Runs in the reviewer's browser, so players cannot supply their own scores.
   Needs chess.js, the engine factory, the opening list and GuardCore. */
const GuardAnalyzer=(()=>{
  const DEPTH=14,LINES=3;
  let book=null;
  function bookSet(openings){
    const set=new Set();
    for(const o of openings){let line="";for(const m of o[2].split(" ")){line+=(line?" ":"")+m.replace(/[+#]/g,"");set.add(line)}}
    return set;
  }
  // top engine moves for one position, scored from the side to move
  function topLines(engine,fen,{depth,count,only}){
    return new Promise((done,fail)=>{
      const found={};
      engine.onerror=()=>fail(Error("the engine stopped"));
      engine.onmessage=e=>{const line=String(e.data),m=line.match(/^info .*? multipv (\d+) .*?score (cp|mate) (-?\d+)(?!.*bound).*? pv (\S+)/);
        if(m)found[m[1]]={cp:m[2]==="cp"?+m[3]:(+m[3]>0?1:-1)*(10000-Math.abs(+m[3])),move:m[4]};
        if(line.startsWith("bestmove"))done(Object.keys(found).sort((a,b)=>a-b).map(k=>found[k]))};
      engine.postMessage("ucinewgame");   // same position, same answer: no memory carried between searches
      engine.postMessage("setoption name MultiPV value "+count);
      engine.postMessage("position fen "+fen);
      engine.postMessage("go depth "+depth+(only?" searchmoves "+only:""));
    });
  }
  const uciOf=m=>m.from+m.to+(m.promotion||"");
  // record: a stored game row. Returns {valid, features, evidence}.
  async function analyzeGame(record,engine,openings,onStep=()=>{},depth=DEPTH){
    book=book||bookSet(openings);
    const game=new Chess(),plies=[];
    for(const [i,u] of record.moves.entries()){
      const fen=game.fen(),legal=game.moves({verbose:true});
      const found=legal.find(m=>uciOf(m)===u);
      if(!found||game.game_over())return {valid:false,features:{counted:false,invalid:"move "+(i+1)+" is not legal"},evidence:[]};
      game.move(found.san);
      plies.push({fen,legal:legal.length,move:found,line:game.history().map(s=>s.replace(/[+#]/g,"")).join(" ")});
    }
    const claimed=game.in_checkmate()?(game.turn()===record.player_color?"loss":"win"):null;
    if(claimed&&claimed!==record.outcome)return {valid:false,features:{counted:false,invalid:"the reported result doesn't match the final checkmate"},evidence:[]};
    const mine=plies.map((p,i)=>({...p,ply:i})).filter(p=>p.move.color===record.player_color),rows=[];
    for(const [k,p] of mine.entries()){
      onStep(k+1,mine.length);
      const previous=plies[p.ply-1]&&plies[p.ply-1].move;
      const row={ply:p.ply,san:p.move.san,legal:p.legal,book:book.has(p.line),recapture:false,bestCp:0,secondCp:null,isTop:false,loss:0,thinkMs:record.think_ms[p.ply],best:""};
      if(p.ply>=GuardCore.T.minPly&&!row.book&&p.legal>1){
        const lines=await topLines(engine,p.fen,{depth,count:LINES});
        if(!lines.length)throw Error("the engine returned nothing");
        const best=lines[0],bm=new Chess(p.fen).move({from:best.move.slice(0,2),to:best.move.slice(2,4),promotion:best.move[4]});
        row.best=bm?bm.san:best.move;row.bestCp=best.cp;row.secondCp=lines[1]?lines[1].cp:null;
        row.isTop=uciOf(p.move)===best.move;
        let played=lines.find(l=>l.move===uciOf(p.move));
        if(!played)played=(await topLines(engine,p.fen,{depth,count:1,only:uciOf(p.move)}))[0];
        row.loss=row.isTop||!played?0:+Math.max(0,GuardCore.chance(best.cp)-GuardCore.chance(played.cp)).toFixed(2);
        row.recapture=!!(row.isTop&&previous&&previous.captured&&bm&&bm.captured&&bm.to===previous.to);
      }
      row.excluded=GuardCore.exclusion(row);
      row.critical=!row.excluded&&row.secondCp!=null&&GuardCore.chance(row.bestCp)-GuardCore.chance(row.secondCp)>=GuardCore.T.criticalGap;
      rows.push(row);
    }
    return {valid:true,features:GuardCore.features(rows,{assisted:record.assisted,timingOk:record.timing_ok}),evidence:rows};
  }
  return {DEPTH,analyzeGame,bookSet};
})();
