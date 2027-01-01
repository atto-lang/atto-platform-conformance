//! CPU time of a process and everything it started, from /proc. Linux only; None elsewhere.
use std::collections::BTreeMap;
use std::sync::OnceLock;

/// Clock ticks per second, as `getconf` reports it.
fn ticks() -> Option<u64> {
    static T: OnceLock<Option<u64>> = OnceLock::new();
    *T.get_or_init(|| String::from_utf8(std::process::Command::new("getconf").arg("CLK_TCK").output().ok()?.stdout).ok()?.trim().parse().ok())
}
/// Parent and CPU ticks from one /proc/PID/stat line. The name in brackets may hold spaces and brackets.
fn parse(stat: &str) -> Option<(u32, u64)> {
    let f: Vec<&str> = stat[stat.rfind(')')? + 1..].split_whitespace().collect();
    Some((f.get(1)?.parse().ok()?, f.get(11)?.parse::<u64>().ok()? + f.get(12)?.parse::<u64>().ok()?))
}
/// Microseconds of user and system time so far.
pub fn micros(root: u32) -> Option<u64> {
    let all: BTreeMap<u32, (u32, u64)> = std::fs::read_dir("/proc").ok()?.flatten()
        .filter_map(|d| { let pid = d.file_name().to_str()?.parse().ok()?; Some((pid, parse(&std::fs::read_to_string(d.path().join("stat")).ok()?)?)) }).collect();
    all.get(&root)?;
    let ours = |mut pid: u32| loop { if pid == root { return true; } match all.get(&pid) { Some(&(up, _)) if up != 0 => pid = up, _ => return false } };
    Some(all.iter().filter(|p| ours(*p.0)).map(|p| p.1.1).sum::<u64>() * 1_000_000 / ticks()?)
}
#[cfg(test)]
mod tests {
    #[test]
    fn reads_a_stat_line() {
        assert_eq!(super::parse("7 (a) b) S 3 7 7 0 -1 0 1 2 3 4 50 25 9 9 20 0"), Some((3, 75)));
    }
    #[test]
    #[cfg(target_os = "linux")]
    fn counts_this_process_and_its_children() {
        let t = std::time::Instant::now();
        let mut child = std::process::Command::new("sh").args(["-c", "while :; do :; done"]).spawn().unwrap();
        while t.elapsed().as_millis() < 600 { std::thread::sleep(std::time::Duration::from_millis(20)); }
        let (me, alone) = (super::micros(std::process::id()).unwrap(), super::micros(child.id()).unwrap());
        child.kill().unwrap();
        child.wait().unwrap();
        assert!(alone > 100_000 && me >= alone, "{me} {alone}");
    }
}
