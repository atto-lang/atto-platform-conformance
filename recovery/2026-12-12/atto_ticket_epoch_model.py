from collections import deque
# (generation, accepting, per-slot (phase, epoch)); epochs bounded to 2 per generation.
# 0 free, 1 queued, 2 running. Close drains queued/running before restart.
START=(0,True,((0,0),(0,0)))
def successors(s, mutant=False):
    g,open_,slots=s
    def setslot(i,p,e):
        a=list(slots);a[i]=(p,e);return (g,open_,tuple(a))
    if open_: yield ('close',(g,False,slots),False)
    elif g==0 and all(p==0 for p,e in slots): yield ('restart',(1,True,((0,0),(0,0))),False)
    for i,(p,e) in enumerate(slots):
        if open_ and p==0 and e<2: yield (f'admit {i}/{e+1}',setslot(i,1,e+1),False)
        if p==1: yield (f'dispatch {i}',setslot(i,2,e),False)
        if p in (1,2): yield (f'cancel {i}',setslot(i,0,e),False)
        for cg in range(2):
            for ce in (1,2):
                stale=(cg,ce)!=(g,e)
                accepted=p==2 and cg==g and (ce==e or (mutant and ce<e))
                yield (f'complete {i} generation={cg} epoch={ce}',setslot(i,0,e) if accepted else s,stale)
def explore(mutant=False):
    q=deque([(START,[])]);seen={START}; edges=0
    while q:
        s,path=q.popleft();g,open_,slots=s
        assert all(0<=p<=2 and 0<=e<=2 and (p==0 or e>0) for p,e in slots)
        for action,n,stale in successors(s,mutant):
            edges+=1
            if stale and s!=n:return len(seen),edges,path+[action]
            if not open_ and action.startswith('admit'):raise AssertionError('admit after close')
            if n not in seen:seen.add(n);q.append((n,path+[action]))
    return len(seen),edges,None
if __name__=='__main__':
    a=explore();b=explore(True);print('reference',a);print('epoch-omission mutant',b);assert a[2] is None and b[2] is not None
