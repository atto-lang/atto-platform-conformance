// Finite capture-order reference oracle; not actual compiler execution.
function checkOrders(){
 let cases=0,perms=0,mutants={canonical_eval:0,early_ordinary:0,rebind:0,wrong_slot:0};
 function visit(order,n){
  if(order.length<n){for(let i=0;i<n;i++)if(!order.includes(i))visit([...order,i],n);return;}
  perms++;
  const values=Array.from({length:n},(_,i)=>i+17);
  const source=[...order,n,n+1];
  const expectedSlots=values.join(",");
  for(let fail=-1;fail<source.length;fail++){
   const trap=fail<0?-1:source[fail];
   function evalOrder(seq){const trace=[],slots=Array(n);let bad=-1;
    for(const k of seq){trace.push(k);if(k===trap){bad=k;break;}if(k<n)slots[k]=values[k];}
    return {trace:trace.join(","),bad,slots:slots.join(",")};
   }
   const ref=evalOrder(source);
   const capture=evalOrder(order);
   const direct=evalOrder(source);
   const stored= capture.bad>=0?capture: {trace:source.slice(0,fail<0?source.length:fail+1).join(","),bad:trap,slots:capture.slots};
   if(JSON.stringify(ref)!==JSON.stringify(direct)||JSON.stringify(ref)!==JSON.stringify(stored))throw Error("order mismatch");
   if(fail<0&&ref.slots!==expectedSlots)throw Error("slot mismatch");
   if(evalOrder([...order].sort((a,b)=>a-b).concat(n,n+1)).trace!==ref.trace)mutants.canonical_eval++;
   if(evalOrder([n,n+1,...order]).trace!==ref.trace)mutants.early_ordinary++;
   if(fail<0){if([...source,...order].join(",")!==ref.trace)mutants.rebind++;
    if(order.map(k=>values[k]).join(",")!==expectedSlots)mutants.wrong_slot++;}
   cases++;
  }
 }
 for(let n=1;n<=8;n++)visit([],n);
 if(Object.values(mutants).some(n=>!n))throw Error("undetected mutant");
 return {perms,cases,mutants};
}
console.log(JSON.stringify(checkOrders(),null,2));
