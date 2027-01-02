#!/usr/bin/env bash
# Trusted local benchmark command only; no shell interpolation or receipt authentication.
# Usage: measure-command.sh constrained|smoke NEW_RESULT_DIR SECONDS /absolute/program [args...]
set -euo pipefail
export LC_ALL=C
[[ $# -ge 4 ]] || { echo 'expected mode, new result directory, timeout and absolute executable' >&2; exit 2; }
mode=$1; dest=$2; seconds=$3; shift 3
[[ $mode == constrained || $mode == smoke ]] || exit 2
[[ $seconds =~ ^[1-9][0-9]{0,2}$ && $seconds -le 300 ]] || exit 2
[[ $1 == /* && -f $1 && -x $1 ]] || { echo 'executable unavailable' >&2; exit 2; }
# Require a unified v2 hierarchy. Read limits, never modify host controls.
IFS= read -r membership < /proc/self/cgroup
[[ $membership == 0::/* ]] || { echo 'cgroup v2 required' >&2; exit 2; }
group=/sys/fs/cgroup${membership#0::}
[[ -r $group/cpu.max && -r $group/memory.max ]] || exit 2
read -r quota period < "$group/cpu.max"
read -r memory < "$group/memory.max"
profile=unqualified
if [[ $mode == constrained ]]; then
  [[ $quota =~ ^[0-9]{1,12}$ && $period =~ ^[0-9]{1,12}$ && $period -gt 0 && $quota -eq $((2 * period)) && $memory == 2147483648 ]] || {
    echo 'requires local cgroup cpu.max = two CPUs and memory.max = 2 GiB; no measurement taken' >&2; exit 2;
  }
  profile=leaf_limits_observed
fi
mkdir -- "$dest" # never overwrite another result
printf 'mode\t%s\nprofile\t%s\ncpu_quota\t%s\ncpu_period\t%s\nmemory_limit_bytes\t%s\n' "$mode" "$profile" "$quota" "$period" "$memory" > "$dest/context.tsv"
# Bound each output file to 8 MiB (Bash ulimit -f uses 1024-byte blocks normally).
# Inherit stdout/stderr files; no unbounded in-memory capture.
status=0
(
  ulimit -f 8192
  /usr/bin/time -o "$dest/time.tsv" -f $'elapsed_seconds\t%e\nuser_seconds\t%U\nsystem_seconds\t%S\nmax_single_process_rss_kib\t%M' -- \
    /usr/bin/timeout --kill-after=2s "${seconds}s" "$@"
) > "$dest/stdout" 2> "$dest/stderr" || status=$?
printf 'exit_status\t%s\ncorrectness\tnot_verified\nperformance_claim\tnot_verified\n' "$status" >> "$dest/context.tsv"
# GNU time RSS is not a simultaneous process-tree peak; no ratio is emitted.
# Exit 124/137 may be a program exit, timeout or kill; retain raw status.
exit "$status"
