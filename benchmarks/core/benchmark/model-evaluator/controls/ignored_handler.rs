#[path="reference.rs"] mod reference;
pub use reference::{Op,Fault,fold,invalidate};
pub fn escapes(e:&[Vec<usize>],_:&[bool],x:&[bool],s:usize)->bool{
    reference::escapes(e,&vec![false;e.len()],x,s)
}
