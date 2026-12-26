//! Run with rustc --edition 2021 --test corpus.rs -o /tmp/virtual-tests && /tmp/virtual-tests
use std::{collections::BTreeMap, fs, path::Path};

#[test]
fn closed_virtual_construction_corpus() {
    let dir = Path::new(file!()).parent().unwrap();
    let dir = if dir.as_os_str().is_empty() {
        Path::new(".")
    } else {
        dir
    };
    let mut expected = BTreeMap::new();
    for kind in ["class", "struct"] {
        for case in [
            "zero", "prefix", "kind", "arity", "unknown", "split", "bare", "doubled",
        ] {
            let result = if matches!(case, "zero" | "prefix") {
                "42"
            } else {
                "reject"
            };
            expected.insert(format!("{kind}-{case}.atto"), result);
        }
    }
    for (case, result) in [
        ("pair", "42"),
        ("independent", "42"),
        ("type", "reject"),
        ("incomplete", "reject"),
    ] {
        expected.insert(format!("struct-{case}.atto"), result);
    }
    let mut actual = BTreeMap::new();
    for row in include_str!("manifest.tsv").lines() {
        let (name, result) = row.split_once('\t').unwrap();
        assert!(
            actual.insert(name.to_owned(), result).is_none(),
            "duplicate {name}"
        );
    }
    assert_eq!(actual, expected);
    let mut names = Vec::new();
    for entry in fs::read_dir(dir).unwrap() {
        let entry = entry.unwrap();
        let name = entry.file_name().into_string().unwrap();
        if name.ends_with(".atto") {
            assert!(entry.file_type().unwrap().is_file());
            names.push(name);
        }
    }
    names.sort();
    assert_eq!(names, expected.into_keys().collect::<Vec<_>>());
    for (prefix, qualified, from, to) in [
        ("class-prefix", "class-zero", "new Box()", "Box::new()"),
        (
            "struct-prefix",
            "struct-pair",
            "make Point(39,3)",
            "Point::make(39,3)",
        ),
    ] {
        let read = |name: &str| fs::read_to_string(dir.join(format!("{name}.atto"))).unwrap();
        let source = read(prefix);
        assert_eq!(source.matches(from).count(), 1);
        assert_eq!(source.replace(from, to), read(qualified));
    }
}
