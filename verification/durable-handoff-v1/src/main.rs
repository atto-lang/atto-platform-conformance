//! Linux test broker. Only the generated guests compute counter transitions.
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use std::io::Write;
use std::os::unix::process::ExitStatusExt;
use std::path::Path;
use std::process::{Command, Stdio};

const BACKENDS: [&str; 3] = ["java", "net", "cranelift"];
const DESCRIPTOR: &str = "0107436f756e74657205636f756e7401244154544f53543031013782cc560597ec4601000100000000000000002b35b70ef92e387a";

// Reference encoder for the one-field ATTOST01 snapshot embedded in the golden descriptor.
fn snapshot(value: i64) -> Vec<u8> {
    let mut bytes: Vec<_> = (34..90)
        .step_by(2)
        .map(|i| u8::from_str_radix(&DESCRIPTOR[i..i + 2], 16).unwrap())
        .collect();
    bytes[20..28].copy_from_slice(&value.to_le_bytes());
    let checksum = bytes.iter().fold(0xcbf29ce484222325u64, |h, &b| {
        (h ^ u64::from(b)).wrapping_mul(0x100000001b3)
    });
    bytes.extend(checksum.to_le_bytes());
    bytes
}

fn decode(bytes: &[u8]) -> Option<i64> {
    let value = i64::from_le_bytes(bytes.get(20..28)?.try_into().ok()?);
    ((0..=1_000_000_000).contains(&value) && snapshot(value) == bytes).then_some(value)
}

fn transition(dir: &Path, backend: &str, state: i64, op: i64, delta: i64) -> i64 {
    assert!(BACKENDS.contains(&backend));
    let mut guest = Command::new(dir.join(backend))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    writeln!(guest.stdin.take().unwrap(), "{state} {op} {delta}").unwrap();
    let output = guest.wait_with_output().unwrap();
    assert!(output.status.success());
    let text = String::from_utf8(output.stdout).unwrap();
    let mut lines = text.lines();
    assert_eq!(lines.next(), Some(DESCRIPTOR));
    let value = lines.next().unwrap().parse().unwrap();
    assert!(lines.next().is_none());
    value
}

fn open(db: &Path) -> Connection {
    let conn = Connection::open(db).unwrap();
    let mode: String = conn
        .query_row("PRAGMA journal_mode=WAL", [], |r| r.get(0))
        .unwrap();
    assert_eq!(mode, "wal");
    conn.execute_batch("PRAGMA synchronous=FULL; PRAGMA wal_autocheckpoint=0;")
        .unwrap();
    conn
}

#[derive(Debug, PartialEq)]
enum Outcome {
    Written(i64),
    Replay(i64),
    Fenced,
    Conflict,
    Rejected,
    Corrupt,
}

fn crash() -> ! {
    Command::new("kill")
        .args(["-KILL", &std::process::id().to_string()])
        .status()
        .unwrap();
    panic!("expected SIGKILL")
}

fn apply(db: &Path, owner: &str, epoch: i64, id: i64, delta: i64, cut: &str) -> Outcome {
    let mut conn = open(db);
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .unwrap();
    let checkpoint: Option<Vec<u8>> = tx
        .query_row(
            "SELECT state FROM actor WHERE owner=? AND epoch=?",
            params![owner, epoch],
            |r| r.get(0),
        )
        .optional()
        .unwrap();
    let Some(bytes) = checkpoint else {
        return Outcome::Fenced;
    };
    let Some(value) = decode(&bytes) else {
        return Outcome::Corrupt;
    };
    let receipt: Option<(i64, i64)> = tx
        .query_row("SELECT delta,result FROM receipt WHERE id=?", [id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()
        .unwrap();
    if let Some((old, result)) = receipt {
        return if old == delta {
            Outcome::Replay(result)
        } else {
            Outcome::Conflict
        };
    }
    let next = transition(db.parent().unwrap(), owner, value, 1, delta);
    if next < 0 {
        return Outcome::Rejected;
    }
    assert_eq!(
        tx.execute(
            "UPDATE actor SET state=? WHERE owner=? AND epoch=?",
            params![snapshot(next), owner, epoch]
        )
        .unwrap(),
        1
    );
    tx.execute(
        "INSERT INTO receipt VALUES(?,?,?)",
        params![id, delta, next],
    )
    .unwrap();
    tx.execute("INSERT INTO outbox VALUES(?,?)", params![id, next])
        .unwrap();
    if cut == "before" {
        crash()
    }
    tx.commit().unwrap();
    if cut == "after" {
        crash()
    }
    Outcome::Written(next)
}

fn check(db: &Path, count: i64, receipts: &[(i64, i64, i64)]) {
    let conn = open(db);
    let bytes: Vec<u8> = conn
        .query_row("SELECT state FROM actor", [], |r| r.get(0))
        .unwrap();
    assert_eq!(decode(&bytes), Some(count));
    let mut q = conn
        .prepare("SELECT id,delta,result FROM receipt ORDER BY id")
        .unwrap();
    let actual: Vec<(i64, i64, i64)> = q
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(actual, receipts);
    let mut q = conn
        .prepare("SELECT id,result FROM outbox ORDER BY id")
        .unwrap();
    let actual: Vec<(i64, i64)> = q
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(
        actual,
        receipts.iter().map(|r| (r.0, r.2)).collect::<Vec<_>>()
    );
}

fn exercise(dir: &Path, source: &str, target: &str, cut: &str) {
    use Outcome::*;
    let db = dir.join(format!("{source}-{target}-{cut}.db"));
    assert!(!db.exists());
    let conn = open(&db);
    conn.execute_batch(
        "CREATE TABLE actor(owner TEXT,epoch INTEGER,state BLOB);
        CREATE TABLE receipt(id INTEGER PRIMARY KEY,delta INTEGER,result INTEGER);
        CREATE TABLE outbox(id INTEGER PRIMARY KEY,result INTEGER);",
    )
    .unwrap();
    conn.execute(
        "INSERT INTO actor VALUES(?,1,?)",
        params![source, snapshot(0)],
    )
    .unwrap();
    drop(conn);
    assert_eq!(apply(&db, source, 1, 1, 7, ""), Written(7));
    let status = Command::new(std::env::current_exe().unwrap())
        .arg(&db)
        .args([source, cut])
        .status()
        .unwrap();
    assert_eq!(status.signal(), Some(9));
    let first = [(1, 7, 7)];
    let both = [(1, 7, 7), (2, 35, 42)];
    if cut == "before" {
        check(&db, 7, &first)
    } else {
        check(&db, 42, &both)
    }
    let takeover = |next| {
        open(&db)
            .execute(
                "UPDATE actor SET owner=?,epoch=epoch+1 WHERE owner=? AND epoch=1",
                params![next, source],
            )
            .unwrap()
    };
    assert_eq!(takeover(target), 1);
    assert_eq!(takeover(source), 0);
    assert_eq!(apply(&db, source, 1, 3, 1, ""), Fenced);
    assert_eq!(
        apply(&db, target, 2, 2, 35, ""),
        if cut == "before" {
            Written(42)
        } else {
            Replay(42)
        }
    );
    assert_eq!(apply(&db, target, 2, 2, 36, ""), Conflict);
    assert_eq!(apply(&db, target, 2, 1, 7, ""), Replay(7));
    assert_eq!(apply(&db, target, 2, 3, 1_000_000_000, ""), Rejected);
    check(&db, 42, &both);
    assert_eq!(apply(&db, target, 2, 3, 1, ""), Written(43));
    check(&db, 43, &[(1, 7, 7), (2, 35, 42), (3, 1, 43)]);
    for index in [0, 9, 20, 35] {
        let mut bad = snapshot(43);
        bad[index] ^= 1;
        open(&db)
            .execute("UPDATE actor SET state=?", [bad])
            .unwrap();
        assert_eq!(apply(&db, target, 2, 4, 1, ""), Corrupt);
    }
    open(&db)
        .execute("UPDATE actor SET state=?", [snapshot(43)])
        .unwrap();
    check(&db, 43, &[(1, 7, 7), (2, 35, 42), (3, 1, 43)]);
    println!("PASS {source} -> {target}, SIGKILL {cut} commit");
}

fn main() {
    let args: Vec<_> = std::env::args().collect();
    if let [_, db, source, cut] = &args[..] {
        assert!(matches!(cut.as_str(), "before" | "after"));
        panic!(
            "crash point missed: {:?}",
            apply(Path::new(db), source, 1, 2, 35, cut)
        );
    }
    assert_eq!(args.len(), 2);
    let dir = Path::new(&args[1]);
    for source in BACKENDS {
        for target in BACKENDS {
            for cut in ["before", "after"] {
                exercise(dir, source, target, cut)
            }
        }
    }
}
