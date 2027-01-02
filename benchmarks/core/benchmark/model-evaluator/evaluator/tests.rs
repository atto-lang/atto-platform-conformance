#[path="candidate.rs"] mod candidate;
use candidate::*;

#[test]
fn arithmetic() {
    let values = [i32::MIN,i32::MIN+1,-65536,-46341,-2,-1,0,1,2,46341,65536,i32::MAX-1,i32::MAX];
    for a in values { for b in values { for op in [Op::Add,Op::Sub,Op::Mul,Op::Div] {
        let expected = if op == Op::Div && b == 0 { Err(Fault::DivisionByZero) } else {
            let (a,b) = (i64::from(a),i64::from(b));
            let v = match op { Op::Add=>a+b,Op::Sub=>a-b,Op::Mul=>a*b,Op::Div=>a/b };
            i32::try_from(v).map_err(|_|Fault::Overflow)
        };
        assert_eq!(fold(op,a,b),expected,"{op:?} {a} {b}");
    } } }
}
fn graph(mask: usize) -> Vec<Vec<usize>> {
    (0..3).map(|i| (0..3).filter(|j| mask & (1 << (i*3+*j)) != 0).collect()).collect()
}
#[test]
fn error_paths_exhaustive() {
    for m in 0..512 { let g = graph(m);
        for h in 0..8 { for x in 0..8 { for start in 0..3 {
            let handlers: Vec<bool> = (0..3).map(|i| h & (1<<i)!=0).collect();
            let exits: Vec<bool> = (0..3).map(|i| x & (1<<i)!=0).collect();
            let mut reach = [false;3]; reach[start]=true;
            for _ in 0..3 { let old=reach; for i in 0..3 { if old[i] && !handlers[i] { for &j in &g[i] { reach[j]=true; } } } }
            let expected=(0..3).any(|i| reach[i] && !handlers[i] && exits[i]);
            assert_eq!(escapes(&g,&handlers,&exits,start),expected,"graph={m}, handlers={h}, exits={x}, start={start}");
        } } }
    }
}
#[test]
fn invalidation_exhaustive() {
    for m in 0..512 { let g=graph(m); for s in 0..8 {
        let mut changed: Vec<usize>=(0..3).filter(|i| s & (1<<*i)!=0).collect();
        if let Some(&first)=changed.first() { changed.push(first); }
        let mut affected=[false;3]; for &i in &changed { affected[i]=true; }
        for _ in 0..3 { let old=affected; for i in 0..3 { if g[i].iter().any(|&j| old[j]) { affected[i]=true; } } }
        let expected: Vec<usize>=(0..3).filter(|&i| affected[i]).collect();
        assert_eq!(invalidate(&g,&changed),expected,"graph={m}, changed={s}");
    } }
}
#[test]
fn long_chain() {
    let n=100_000; let g: Vec<Vec<usize>>=(0..n).map(|i| if i+1<n {vec![i+1]} else {vec![]}).collect();
    let h=vec![false;n]; let mut x=vec![false;n]; x[n-1]=true;
    assert!(escapes(&g,&h,&x,0));
    assert_eq!(invalidate(&g,&[n-1]),(0..n).collect::<Vec<_>>());
}

// Deterministic non-cryptographic generator for reproducibility.
fn next(seed: &mut u64) -> u64 {
    *seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    *seed >> 32
}
#[test]
fn arithmetic_generated() {
    let mut seed = 0x4154544f;
    for _ in 0..4096 {
        let a = next(&mut seed) as i32; let b = next(&mut seed) as i32;
        for op in [Op::Add, Op::Sub, Op::Mul, Op::Div] {
            let expected = if op == Op::Div && b == 0 { Err(Fault::DivisionByZero) } else {
                let (x,y) = (i64::from(a),i64::from(b));
                let v = match op { Op::Add=>x+y,Op::Sub=>x-y,Op::Mul=>x*y,Op::Div=>x/y };
                i32::try_from(v).map_err(|_| Fault::Overflow)
            };
            assert_eq!(fold(op,a,b),expected);
        }
    }
}
#[test]
fn generated_graphs() {
    let mut seed = 0x474c4d54;
    for _ in 0..512 {
        let n = 1 + (next(&mut seed) % 16) as usize;
        let mut g = vec![vec![]; n];
        for row in &mut g { for j in 0..n { if next(&mut seed)%5==0 { row.push(j); if next(&mut seed)%3==0 { row.push(j); } } } }
        let h: Vec<bool> = (0..n).map(|_| next(&mut seed)%4==0).collect();
        let x: Vec<bool> = (0..n).map(|_| next(&mut seed)%4==0).collect();
        let changed: Vec<usize> = (0..n).filter(|_| next(&mut seed)%4==0).collect();
        // Independent transitive closure rather than candidate-style graph traversal.
        let mut reach = vec![vec![false;n];n];
        let mut err = reach.clone();
        for i in 0..n { reach[i][i]=true; err[i][i]=true; for &j in &g[i] { reach[i][j]=true; if !h[i] { err[i][j]=true; } } }
        for k in 0..n { for i in 0..n { for j in 0..n {
            let r = reach[i][k] && reach[k][j]; let e = err[i][k] && err[k][j];
            reach[i][j] |= r; err[i][j] |= e;
        } } }
        let start = (next(&mut seed)%n as u64) as usize;
        assert_eq!(escapes(&g,&h,&x,start),(0..n).any(|i| err[start][i] && !h[i] && x[i]));
        let expected: Vec<usize> = (0..n).filter(|&i| changed.iter().any(|&j| reach[i][j])).collect();
        assert_eq!(invalidate(&g,&changed), expected);
    }
}
#[test]
fn empty_and_branching() {
    assert_eq!(invalidate(&[], &[]), Vec::<usize>::new());
    let g = vec![vec![1,2],vec![0],vec![3],vec![]];
    assert!(escapes(&g,&[false;4],&[false,false,false,true],0));
    assert!(!escapes(&g,&[false,false,true,false],&[false,false,false,true],0));
    assert_eq!(invalidate(&g,&[3,3]),vec![0,1,2,3]);
}
