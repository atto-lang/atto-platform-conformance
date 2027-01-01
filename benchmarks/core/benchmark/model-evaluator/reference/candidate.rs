#![allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Op { Add, Sub, Mul, Div }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fault { Overflow, DivisionByZero }

pub fn fold(op: Op, a: i32, b: i32) -> Result<i32, Fault> {
    if op == Op::Div && b == 0 { return Err(Fault::DivisionByZero); }
    match op {
        Op::Add => a.checked_add(b), Op::Sub => a.checked_sub(b),
        Op::Mul => a.checked_mul(b), Op::Div => a.checked_div(b),
    }.ok_or(Fault::Overflow)
}

pub fn escapes(edges: &[Vec<usize>], handlers: &[bool], exits: &[bool], start: usize) -> bool {
    let mut seen = vec![false; edges.len()];
    let mut stack = vec![start]; seen[start] = true;
    while let Some(i) = stack.pop() {
        if handlers[i] { continue; }
        if exits[i] { return true; }
        for &j in &edges[i] { if !seen[j] { seen[j] = true; stack.push(j); } }
    }
    false
}

pub fn invalidate(deps: &[Vec<usize>], changed: &[usize]) -> Vec<usize> {
    let mut reverse = vec![Vec::new(); deps.len()];
    for (i, prereqs) in deps.iter().enumerate() {
        for &j in prereqs { reverse[j].push(i); }
    }
    let mut seen = vec![false; deps.len()];
    let mut stack = Vec::new();
    for &i in changed { if !seen[i] { seen[i] = true; stack.push(i); } }
    while let Some(i) = stack.pop() {
        for &j in &reverse[i] { if !seen[j] { seen[j] = true; stack.push(j); } }
    }
    seen.iter().enumerate().filter_map(|(i, &yes)| yes.then_some(i)).collect()
}
