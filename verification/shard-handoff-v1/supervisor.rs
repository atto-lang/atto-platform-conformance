//! Six ordered owner pairs. The third runtime verifies recovery after a forced death.
use std::io::{BufRead, BufReader, Write};
use std::os::unix::process::ExitStatusExt;
use std::process::{Child, Command, Stdio};

fn paused(mut command: Command, expected: &str) -> Child {
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut text = String::new();
    BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut text)
        .unwrap();
    assert_eq!(text.trim(), expected);
    child
}

fn main() {
    let writers = ["java-store", "graal-store", "net-store"];
    let mut runs = 0;
    for a in writers {
        for b in writers {
            if a == b {
                continue;
            }
            let c = writers.into_iter().find(|&x| x != a && x != b).unwrap();
            let file = format!("{a}-{b}.db");
            assert!(!std::path::Path::new(&file).exists());
            let call = |program, phase: &str| {
                let mut cmd = Command::new(format!("./{program}"));
                cmd.args([&file, phase]);
                cmd
            };
            let mut stale = paused(call(a, "start"), "live");
            assert!(call(b, "move").status().unwrap().success());
            stale.stdin.take().unwrap().write_all(b"!").unwrap();
            assert!(stale.wait().unwrap().success());
            let mut writer = paused(call(b, "commit"), "committed");
            writer.kill().unwrap();
            assert_eq!(writer.wait().unwrap().signal(), Some(9));
            assert!(call(c, "recover").status().unwrap().success());
            runs += 1;
            println!("PASS {a} -> {b} SIGKILL -> {c}");
        }
    }
    assert_eq!(runs, 6);
}
