/* XENO GUARD core: pure scoring. No page, network or storage access.
   Output is a prompt for HUMAN REVIEW. It is never proof of cheating. */
const GuardCore=(()=>{
  const VERSION="1.0.0";
  // Heuristic starting points. They have NOT been calibrated on labeled games.
  const T=Object.freeze({
    minPly:8,            // ignore the first 4 moves by each side
    decidedCp:500,       // ignore positions already clearly won or lost
    criticalGap:10,      // best move beats second best by this many win-chance points
    minMoves:15,         // judged moves needed before a game counts
    topMatch:.70, avgLoss:2.0,
    minCritical:4, criticalMatch:.85,
    steadyMoves:25, steadyMaxLoss:6,
    minTimed:15, uniformCv:.35, uniformMinMedian:1500,
    quickMs:3000, quickShare:.60,
    window:20,           // most recent counted games per player
    minGames:5,          // counted games needed before anything is flagged
    minQualityGames:3,   // games with a move-quality signal needed
    baselineGames:5, jumpTop:.25, jumpLoss:2.5
  });
  const chance=cp=>100/(1+Math.exp(-.0025*Math.max(-1500,Math.min(1500,cp))));
  const moveAccuracy=loss=>Math.max(0,Math.min(100,103.1668*Math.exp(-.04354*loss)-3.1669));
  const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
  const sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)))};
  const median=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length;return n%2?s[n>>1]:(s[n/2-1]+s[n/2])/2};
  const round=(x,d=3)=>x==null?null:+x.toFixed(d);

  /* why a move is left out of the statistics, or "" if it is judged */
  function exclusion(m){
    if(m.ply<T.minPly)return "early";
    if(m.book)return "opening book";
    if(m.legal<=1)return "only legal move";
    if(m.recapture)return "obvious recapture";
    if(Math.abs(m.bestCp)>T.decidedCp)return "already decided";
    return "";
  }
  /* moves: the recorded player's moves only:
     {ply, legal, book, recapture, bestCp, secondCp|null, isTop, loss (win-chance points >= 0), thinkMs|null}
     bestCp and secondCp are from the player's point of view. */
  function features(moves,meta={}){
    const judged=moves.filter(m=>!exclusion(m)),n=judged.length;
    const critical=judged.filter(m=>m.secondCp!=null&&chance(m.bestCp)-chance(m.secondCp)>=T.criticalGap);
    const losses=judged.map(m=>m.loss);
    // timing is only used when the upload passed the server's elapsed-time check
    const timed=meta.timingOk===false?[]:judged.filter(m=>Number.isFinite(m.thinkMs));
    const times=timed.map(m=>m.thinkMs);
    const found=meta.timingOk===false?[]:critical.filter(m=>m.isTop&&Number.isFinite(m.thinkMs));
    const normal=timed.filter(m=>!critical.includes(m)).map(m=>m.thinkMs),hard=timed.filter(m=>critical.includes(m)).map(m=>m.thinkMs);
    const f={judged:n,critical:critical.length,
      topMatch:n?round(judged.filter(m=>m.isTop).length/n):null,
      criticalMatch:critical.length?round(critical.filter(m=>m.isTop).length/critical.length):null,
      avgLoss:n?round(mean(losses),2):null,
      accuracy:n?round(mean(losses.map(moveAccuracy)),1):null,
      worstLoss:n?round(Math.max(...losses),2):null,
      lossSpread:n?round(sd(losses),2):null,
      timed:times.length,
      medianMs:times.length?Math.round(median(times)):null,
      timeCv:times.length>1&&mean(times)>0?round(sd(times)/mean(times)):null,
      quickCriticalShare:found.length?round(found.filter(m=>m.thinkMs<T.quickMs).length/found.length):null,
      criticalFound:found.length,
      criticalTimeRatio:hard.length&&normal.length&&median(normal)>0?round(median(hard)/median(normal),2):null};
    f.counted=n>=T.minMoves&&!meta.assisted;
    return f;
  }
  /* per-game signals, grouped into families. Signals in one family are related and count once. */
  function gameSignals(f){
    const out=[],add=(family,id,value,limit,text)=>out.push({family,id,value,limit,text});
    if(!f.counted)return out;
    if(f.topMatch>=T.topMatch&&f.avgLoss<=T.avgLoss)
      add("moves","engine-agreement",{topMatch:f.topMatch,avgLoss:f.avgLoss},{topMatch:T.topMatch,avgLoss:T.avgLoss},"Often chose this engine's first move and lost very little.");
    if(f.critical>=T.minCritical&&f.criticalMatch>=T.criticalMatch)
      add("moves","critical-precision",{critical:f.critical,criticalMatch:f.criticalMatch},{critical:T.minCritical,criticalMatch:T.criticalMatch},"Found the engine's move in most positions where one move stood out.");
    if(f.judged>=T.steadyMoves&&f.worstLoss<T.steadyMaxLoss)
      add("moves","no-slips",{judged:f.judged,worstLoss:f.worstLoss},{judged:T.steadyMoves,worstLoss:T.steadyMaxLoss},"No noticeable slip across a long stretch of judged moves.");
    if(f.timed>=T.minTimed&&f.timeCv!=null&&f.timeCv<=T.uniformCv&&f.medianMs>=T.uniformMinMedian)
      add("timing","uniform-timing",{timeCv:f.timeCv,medianMs:f.medianMs},{timeCv:T.uniformCv,medianMs:T.uniformMinMedian},"Think times were unusually even from move to move.");
    if(f.timed>=T.minTimed&&f.criticalFound>=T.minCritical&&f.quickCriticalShare>=T.quickShare&&f.criticalTimeRatio!=null&&f.criticalTimeRatio<=1.15)
      add("timing","flat-on-hard-moves",{quickCriticalShare:f.quickCriticalShare,criticalTimeRatio:f.criticalTimeRatio},{quickCriticalShare:T.quickShare,criticalTimeRatio:1.15},"Stand-out moves were found quickly, with no extra thought compared with other moves.");
    return out;
  }
  /* games: [{id, playedAt, features}] for ONE player. Looks across games before flagging anything. */
  function assess(games){
    const counted=games.filter(g=>g.features&&g.features.counted).sort((a,b)=>new Date(a.playedAt)-new Date(b.playedAt));
    const rows=counted.map((g,i)=>{
      const signals=gameSignals(g.features),before=counted.slice(Math.max(0,i-T.window),i);
      // compare with the player's own earlier games that did not already show a move-quality signal
      const base=before.filter(x=>!gameSignals(x.features).some(s=>s.family==="moves"));
      if(base.length>=T.baselineGames){
        const top=mean(base.map(x=>x.features.topMatch)),loss=mean(base.map(x=>x.features.avgLoss));
        if(g.features.topMatch-top>=T.jumpTop&&loss-g.features.avgLoss>=T.jumpLoss)
          signals.push({family:"history",id:"sudden-change",value:{topMatch:g.features.topMatch,avgLoss:g.features.avgLoss},limit:{earlierTopMatch:round(top),earlierAvgLoss:round(loss,2),games:base.length},text:"Much stronger than this player's own earlier games."});
      }
      return {id:g.id,signals,families:[...new Set(signals.map(s=>s.family))]};
    });
    const recent=rows.slice(-T.window),quality=recent.filter(r=>r.families.includes("moves"));
    const enough=recent.length>=T.minGames&&quality.length>=T.minQualityGames;
    // a flag needs a move-quality signal AND an independent kind of evidence, repeated across games
    const flags=enough?quality.filter(r=>r.families.length>=2).map(r=>({gameId:r.id,signals:r.signals,families:r.families,
      context:{countedGames:recent.length,qualityGames:quality.length}})):[];
    // repeated accuracy alone is NOT flagged: strong players look like this too
    const watch=enough&&!flags.length;
    return {version:VERSION,countedGames:recent.length,qualityGames:quality.length,flags,watch,rows,
      status:recent.length<T.minGames?"not enough games":flags.length?"review suggested":watch?"high accuracy only, not flagged":"nothing to review"};
  }
  return {VERSION,T,chance,moveAccuracy,exclusion,features,gameSignals,assess};
})();
if(typeof module!=="undefined")module.exports=GuardCore;
