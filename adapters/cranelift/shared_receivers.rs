//! Run inside the pinned Cranelift checkout with ATTO_FIXTURES pointing at
//! the unmodified platform-conformance fixtures. Each success links and runs.
#[path = "support/nominal_guest.rs"]
mod guest;
use std::{env, fs, path::Path};

fn check(group: &str, cases: &[(&str, Result<i64, &str>)]) {
    let root = env::var_os("ATTO_FIXTURES").unwrap();
    let directory = Path::new(&root).join(group);
    for &(name, expected) in cases {
        let source = fs::read_to_string(directory.join(format!("{name}.atto"))).unwrap();
        let label = format!("{group}/{name}");
        match expected {
            Ok(value) => {
                let object = guest::compile(&source).unwrap_or_else(|e| panic!("{label}: {e}"));
                assert_eq!(guest::run_object(object), Some(value), "{label}");
                println!("executed {label} -> {value}");
            }
            Err(reason) => {
                let error = guest::compile(&source).expect_err(&label);
                assert!(
                    error.contains("E_NOMINAL_SOURCE") && error.contains(reason),
                    "{label}: {error}"
                );
                println!("rejected {label} -> {reason}");
            }
        }
    }
}

#[test]
fn implicit() {
    let shadow = Err("local 'read' shadows an instance method");
    check(
        "implicit-receiver-v1",
        &[
            ("arity", Ok(42)),
            ("private-helper", Ok(42)),
            ("family-over-free", Ok(42)),
            ("scoped-shadow-does-not-leak", Ok(42)),
            ("sibling-branch-shadow", Ok(42)),
            ("index-binder-does-not-leak", Ok(42)),
            (
                "wrong-arity-no-free-fallback",
                Err("unknown method or arity read"),
            ),
            ("shadowed-parameter", shadow),
            ("scoped-shadow-in-branch", shadow),
            ("nested-branch-shadow", shadow),
            ("index-binder-shadows-in-loop", shadow),
        ],
    );
}

#[test]
fn mutable() {
    let immutable = Err("E_MUTABILITY: exclusive loan requires writable object authority");
    check(
        "mutable-receiver-v1",
        &[
            ("updates", Ok(42)),
            ("chain", Ok(51)),
            ("two-fields", Ok(51)),
            ("two-instances", Ok(85)),
            ("named", Ok(42)),
            ("inferred", Ok(42)),
            ("immutable", immutable),
            ("inferred-immutable", immutable),
            ("arity", Err("unknown method or arity bump")),
            ("hidden", Err("private method")),
            (
                "readonly-promise",
                Err("E_BORROW: a readonly loan cannot acquire exclusive authority"),
            ),
        ],
    );
}

#[test]
fn pure_core() {
    check(
        "core-alloc-std-v2",
        &[
            ("01-core-size-boundaries", Ok(1)),
            ("02-core-overflow-guards", Ok(1)),
            ("11-core-byte-bounds", Ok(1)),
        ],
    );
}

#[test]
fn inherited_writers() {
    check("interface-receiver-v1", &[("inherited-writers", Ok(42))]);
}
