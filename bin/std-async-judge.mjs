export function judge(c, run) {
  const { status, stdout = "", stderr = "" } = run;
  if (run.error || run.signal || !Number.isInteger(status) || status < 0) return false;
  if (c.expect === "exit") return status === c.code;
  if (c.expect === "stdout") return status === 0 && stdout === c.text;
  // A list names the wordings of different compilers. Any one of them counts.
  if (c.expect === "stdout_contains") return status === 0 && [c.text].flat().some(text => stdout.includes(text));
  if (c.expect !== "fail") throw Error("unknown oracle");
  // A missing executable, unsupported surface or killed shell is never
  // evidence of the negative behavior being tested.
  // Fixtures marked before_guest_code print first, so any output means the
  // program started before it was rejected.
  if (c.before_guest_code && stdout !== "") return false;
  return status > 0 && status < 126 && !/\bE_UNSUPPORTED\b/.test(stdout + "\n" + stderr)
    && [c.text].flat().some(text => stdout.includes(text) || stderr.includes(text));
}
