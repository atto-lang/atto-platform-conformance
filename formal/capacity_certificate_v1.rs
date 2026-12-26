//! MODEL_ONLY: typed verifier for independently supplied, already-decoded facts.
//! No source extraction, resource acquisition, scheduler or compiled guest claim.
//! JSON shape/unknown-field validation belongs to the decoding boundary.
use std::collections::{BTreeMap, BTreeSet};

pub const MAX_TASKS: usize = 64;
pub const MAX_RESOURCES: usize = 64;
pub const MAX_EXACT_INTEGER: u64 = (1u64 << 53) - 1;

#[derive(Clone, Debug)]
pub struct Resource<'a> {
    pub id: &'a str,
    pub capacity: u64,
}
#[derive(Clone, Debug)]
pub struct Demand<'a> {
    pub resource: &'a str,
    pub units: u64,
}
#[derive(Clone, Debug)]
pub struct Task<'a> {
    pub id: &'a str,
    pub prerequisites: Vec<&'a str>,
    pub bundle: Vec<Demand<'a>>,
}
#[derive(Clone, Debug)]
pub struct Facts<'a> {
    pub schema: &'a str,
    pub profile: &'a str,
    pub resources: Vec<Resource<'a>>,
    pub tasks: Vec<Task<'a>>,
}
#[derive(Clone, Debug)]
pub struct Certificate<'a> {
    pub schema: &'a str,
    pub ranks: Vec<(&'a str, u64)>,
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Rejection {
    FactShapeOrProfile,
    Resource,
    Task,
    Prerequisite,
    Bundle,
    CertShape,
    RankDomain,
    RankEdge,
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct ModelEvidence {
    pub transition_bound: usize,
}
fn valid_id(id: &str) -> bool {
    let b = id.as_bytes();
    !b.is_empty() && b.len() <= 64 && b[0].is_ascii_alphabetic()
        && b[1..].iter().all(|v| v.is_ascii_alphanumeric() || matches!(*v, b'_' | b'-'))
}
/// Conditional certificate check only. Facts and certificate are separate
/// inputs; a caller must independently authenticate the completeness of facts.
pub fn check(facts: &Facts<'_>, cert: &Certificate<'_>) -> Result<ModelEvidence, Rejection> {
    use Rejection::*;
    let n = facts.tasks.len();
    if facts.schema != "atto.progress.facts.v1"
        || facts.profile != "closed-atomic-bundle-dag"
        || n == 0 || n > MAX_TASKS || facts.resources.len() > MAX_RESOURCES {
        return Err(FactShapeOrProfile);
    }
    let mut capacity = BTreeMap::new();
    for r in &facts.resources {
        if !valid_id(r.id) || r.capacity > MAX_EXACT_INTEGER
            || capacity.insert(r.id, r.capacity).is_some() {
            return Err(Resource);
        }
    }
    let mut tasks = BTreeMap::new();
    for t in &facts.tasks {
        if !valid_id(t.id) || t.prerequisites.len() > MAX_TASKS
            || t.bundle.len() > MAX_RESOURCES || tasks.insert(t.id, t).is_some() {
            return Err(Task);
        }
    }
    for t in &facts.tasks {
        let mut prerequisites = BTreeSet::new();
        for p in &t.prerequisites {
            if *p == t.id || !tasks.contains_key(p) || !prerequisites.insert(*p) {
                return Err(Prerequisite);
            }
        }
        let mut bundle = BTreeSet::new();
        for d in &t.bundle {
            if d.units == 0 || d.units > MAX_EXACT_INTEGER || !bundle.insert(d.resource)
                || !capacity.get(d.resource).is_some_and(|c| d.units <= *c) {
                return Err(Bundle);
            }
        }
    }
    if cert.schema != "atto.progress.capacity-certificate.v1" || cert.ranks.len() != n {
        return Err(CertShape);
    }
    let mut ranks = BTreeMap::new();
    for &(id, rank) in &cert.ranks {
        if !tasks.contains_key(id) || rank >= n as u64 || ranks.insert(id, rank).is_some() {
            return Err(RankDomain);
        }
    }
    for t in &facts.tasks {
        for p in &t.prerequisites {
            if ranks[p] >= ranks[t.id] { return Err(RankEdge); }
        }
    }
    Ok(ModelEvidence { transition_bound: 2 * n })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> (Facts<'static>, Certificate<'static>) {
        let ids = ["a", "b", "c"];
        (Facts {
            schema: "atto.progress.facts.v1",
            profile: "closed-atomic-bundle-dag",
            resources: vec![Resource { id: "r", capacity: 1 }],
            tasks: ids.into_iter().map(|id| Task {
                id, prerequisites: vec![], bundle: vec![Demand { resource: "r", units: 1 }],
            }).collect(),
        }, Certificate {
            schema: "atto.progress.capacity-certificate.v1",
            ranks: ids.into_iter().enumerate().map(|(i, id)| (id, i as u64)).collect(),
        })
    }
    #[test]
    fn exhaustive_graph_rank_matrix() {
        let ids = ["a", "b", "c"];
        let edges: Vec<_> = (0..3).flat_map(|a| (0..3).filter(move |b| *b != a).map(move |b| (a,b))).collect();
        let (base, proof) = fixture();
        let (mut graphs, mut cases, mut dags, mut accepted) = (0,0,0,0);
        for mask in 0..64 {
            let mut f = base.clone();
            for (k, &(a,b)) in edges.iter().enumerate() {
                if mask & (1 << k) != 0 { f.tasks[a].prerequisites.push(ids[b]); }
            }
            // Independent reachability closure (not rank validation).
            let mut reach = [[false;3];3];
            for (i,t) in f.tasks.iter().enumerate() {
                for p in &t.prerequisites {
                    reach[i][ids.iter().position(|id| id == p).unwrap()] = true;
                }
            }
            for k in 0..3 { for i in 0..3 { for j in 0..3 {
                reach[i][j] |= reach[i][k] && reach[k][j];
            }}}
            let dag = (0..3).all(|i| !reach[i][i]);
            let mut found = false;
            for a in 0..3 { for b in 0..3 { for c in 0..3 {
                let mut p = proof.clone();
                for (i,r) in [a,b,c].into_iter().enumerate() { p.ranks[i].1 = r; }
                let expected = f.tasks.iter().enumerate().all(|(i,t)|
                    t.prerequisites.iter().all(|p| {
                        let j=ids.iter().position(|id| id==p).unwrap();
                        [a,b,c][j] < [a,b,c][i]
                    }));
                let actual = check(&f,&p);
                assert_eq!(actual.is_ok(), expected, "mask={mask} ranks={a},{b},{c}");
                if let Ok(e) = actual {
                    assert_eq!(e.transition_bound, 6);
                    accepted += 1;
                    found = true;
                }
                cases += 1;
            }}}
            assert_eq!(found, dag);
            dags += usize::from(dag);
            graphs += 1;
        }
        assert_eq!((graphs,cases,dags,accepted),(64,1728,25,123));
        println!("CAPACITY_CERTIFICATE_RUST_MATRIX_PASS graphs=64 certificates=1728 dags=25 accepted=123");
    }
    #[test]
    fn typed_invalid_controls_and_boundaries() {
        use Rejection::*;
        let (f,c) = fixture();
        assert_eq!(check(&f,&c),Ok(ModelEvidence { transition_bound:6 }));
        let mut controls = 0usize;
        macro_rules! reject {
            ($why:ident, $facts:ident, $cert:ident, $body:block) => {{
                #[allow(unused_mut)]
                let (mut $facts, mut $cert) = fixture();
                $body
                assert_eq!(check(&$facts,&$cert),Err($why));
                controls += 1;
            }}
        }
        reject!(FactShapeOrProfile,f,c,{ f.profile = "open"; });
        reject!(FactShapeOrProfile,f,c,{ f.tasks.clear(); });
        reject!(Resource,f,c,{ f.resources.push(f.resources[0].clone()); });
        reject!(Resource,f,c,{ f.resources[0].capacity=MAX_EXACT_INTEGER+1; });
        reject!(Resource,f,c,{ f.resources[0].id="__proto__"; });
        reject!(Bundle,f,c,{ f.tasks[0].bundle[0].units=2; });
        reject!(Bundle,f,c,{ f.tasks[0].bundle[0].units=0; });
        reject!(Bundle,f,c,{ f.tasks[0].bundle[0].resource="missing"; });
        reject!(Bundle,f,c,{ let d=f.tasks[0].bundle[0].clone(); f.tasks[0].bundle.push(d); });
        reject!(Prerequisite,f,c,{ f.tasks[0].prerequisites=vec!["missing"]; });
        reject!(Prerequisite,f,c,{ f.tasks[0].prerequisites=vec!["a"]; });
        reject!(Prerequisite,f,c,{ f.tasks[1].prerequisites=vec!["a","a"]; });
        reject!(Task,f,c,{ f.tasks.push(f.tasks[0].clone()); });
        reject!(CertShape,f,c,{ c.ranks.pop(); });
        reject!(RankDomain,f,c,{ c.ranks[0].0="b"; });
        reject!(RankDomain,f,c,{ c.ranks[0].1=3; });
        reject!(RankEdge,f,c,{ f.tasks[0].prerequisites=vec!["b"]; });
        reject!(RankEdge,f,c,{ f.tasks[0].prerequisites=vec!["b"]; f.tasks[1].prerequisites=vec!["a"]; });
        reject!(CertShape,f,c,{ c.schema="COMPILED_GUEST"; });
        reject!(RankDomain,f,c,{ c.ranks[0].0="__proto__"; });
        assert_eq!(controls,20);
        let ids:Vec<_>=(0..65).map(|i|format!("task{i}")).collect();
        let tasks:Vec<_>=ids.iter().map(|s|super::Task{id:s,prerequisites:vec![],bundle:vec![]}).collect();
        let ranks:Vec<_>=ids.iter().map(|s|(s.as_str(),0)).collect();
        let mut facts=Facts{schema:f.schema,profile:f.profile,resources:vec![],tasks:tasks[..64].to_vec()};
        let cert=Certificate{schema:c.schema,ranks:ranks[..64].to_vec()};
        assert_eq!(check(&facts,&cert),Ok(ModelEvidence{transition_bound:128}));
        facts.tasks=tasks;
        assert_eq!(check(&facts,&cert),Err(FactShapeOrProfile));
        println!("CAPACITY_CERTIFICATE_RUST_CONTROLS_PASS controls=20 max_tasks=64 overflow_rejected=1");
    }
}
