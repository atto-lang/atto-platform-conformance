// HOST_ONLY: finite quorum-set intersection, not a consensus or reconfiguration implementation.
function quorumModel(){
  const old=0b00111,newer=0b11100;
  const pop=x=>{let n=0;for(;x;x&=x-1)n++;return n;};
  const majority=(q,m)=>pop(q&m)>=2;
  const allowed=(q,phase)=>phase===0?((q&~old)===0&&majority(q,old)):phase===1?majority(q,old)&&majority(q,newer):((q&~newer)===0&&majority(q,newer));
  const sets=[0,1,2].map(p=>Array.from({length:32},(_,q)=>q).filter(q=>allowed(q,p)));
  let pairs=0,disjoint=0;
  for(const [a,b] of [[0,0],[0,1],[1,1],[1,2],[2,2]])for(const x of sets[a])for(const y of sets[b]){pairs++;if(!(x&y))disjoint++;}
  // A skipped joint phase allows two disjoint majorities, a counterexample to the intersection premise.
  const skipped=[];for(const x of sets[0])for(const y of sets[2])if(!(x&y))skipped.push([x,y]);
  // Distinct candidates in a single term/configuration require disjoint votes when each identity votes once.
  let voteAssignments=0,dualWins=0,mutantDualWins=0;
  for(let a=0;a<32;a++)for(let b=0;b<32;b++){
    if(allowed(a,1)&&allowed(b,1)){
      mutantDualWins++;
      if(!(a&b))dualWins++;
    }
    if(!(a&b))voteAssignments++;
  }
  if(disjoint||dualWins||!skipped.length||!mutantDualWins)throw Error("quorum intersection or negative control failed");
  return {pairs,disjoint,jointQuorums:sets[1].length,oldQuorums:sets[0].length,newQuorums:sets[2].length,voteAssignments,dualWins,skipJointCounterexamples:skipped.length,doubleVoteCounterexamples:mutantDualWins,example:skipped[0]};
}
console.log(JSON.stringify(quorumModel()));
