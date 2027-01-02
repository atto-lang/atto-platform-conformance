//! Synthetic independent scalar files: not a connected module graph yet.
//! Return values stay in 0..=98 for exact comparison with native process exit status.
//! rustc --edition=2021 tools/migration_corpus.rs -o migration-corpus
//! ./migration-corpus NEW_DIRECTORY 100
use std::{fs, io, path::Path};

fn fixture(index: u32) -> (String, String, u32) {
    let left = (index.wrapping_mul(17).wrapping_add(3)) % 50;
    let right = (index.wrapping_mul(31).wrapping_add(7)) % 50;
    (format!("case-{index:05}.atto"),
     format!("pub fnc main(): int {{ return {left} + {right}; }}\n"),
     left + right)
}

fn generate(root: &Path, count: u32) -> io::Result<()> {
    if !matches!(count, 100 | 1000 | 10000) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "count must be 100, 1000 or 10000"));
    }
    // Never overwrite a previous corpus; the caller must discard a partial
    // directory on I/O failure. Manifest is published only after all files.
    fs::create_dir(root)?;
    let mut manifest = String::from("path\texpected_integer\tstatus\n");
    for index in 0..count {
        let (name, text, expected) = fixture(index);
        fs::write(root.join(&name), text)?;
        manifest.push_str(&format!("{name}\t{expected}\tnot_executed\n"));
    }
    fs::write(root.join("manifest.tsv"), manifest)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args_os().skip(1);
    let root = args.next().ok_or("missing new directory")?;
    let count = args.next().ok_or("missing count")?;
    if args.next().is_some() { return Err("unexpected argument".into()); }
    generate(Path::new(&root), count.to_str().ok_or("invalid count")?.parse()?)?;
    Ok(())
}

#[test]
fn deterministic_names_and_values() {
    assert_eq!(fixture(0), ("case-00000.atto".into(), "pub fnc main(): int { return 3 + 7; }\n".into(), 10));
    let names: std::collections::BTreeSet<_> = (0..10000).map(|i| fixture(i).0).collect();
    assert_eq!(names.len(), 10000);
    assert_eq!(fixture(9999).2, (9999 * 17 + 3) % 50 + (9999 * 31 + 7) % 50);
    assert!((0..10000).all(|i| fixture(i).2 <= 98));
}
