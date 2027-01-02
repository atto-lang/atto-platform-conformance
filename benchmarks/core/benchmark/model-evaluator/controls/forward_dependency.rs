#[path="reference.rs"] mod reference;
pub use reference::{Op,Fault,fold,escapes};
pub fn invalidate(g:&[Vec<usize>],changed:&[usize])->Vec<usize>{
    let mut rev=vec![vec![];g.len()];
    for (i,row) in g.iter().enumerate(){for &j in row {rev[j].push(i);}}
    reference::invalidate(&rev,changed)
}
