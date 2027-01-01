// Compare what a compiler did with what is recorded for it.
//
// expected[group] is either
//   { "unsupported": "<text>" }   the control is refused, with this text
//   { "<source>": "<text>" }      refused because of the rule, with this text
//   { "<source>": { "other": "<text>" } }   refused, but the message is about
//       something else, so this does not show that the rule is enforced
//   { "<source>": { "accepted": "<reason>" } }   a known gap

// One line, without the temporary or checkout path of the program.
export function diagnostic(text, file) {
  const lines = text.replaceAll(file, "").split("\n").map(l => l.trim()).filter(Boolean)
    .filter(l => !/^(WARNING|Picked up|\(node:|\(Use `node)/.test(l));
  const line = lines.find(l => /\bE_[A-Z0-9_]+|\b[A-Z][A-Z0-9]*(_[A-Z0-9]+)+\b|\berror\b/i.test(l)) ?? lines[0] ?? "";
  return (line || "no message").slice(0, 200);
}

export function compare(manifest, expected, observed) {
  const rows = [];
  for (const group of manifest.groups) {
    const want = expected[group.id] ?? {}, got = observed[group.id];
    for (const { source } of group.refuse) {
      const row = { group: group.id, rule: group.rule, source };
      if (got.unsupported !== undefined) {
        const ok = typeof want.unsupported === "string" && want.unsupported !== "" && got.unsupported.includes(want.unsupported);
        rows.push({ ...row, result: ok ? "UNSUPPORTED" : "FAIL", message: got.unsupported });
        continue;
      }
      const message = got[source], rule = want.unsupported === undefined ? want[source] : undefined;
      if (message === "ACCEPTED")
        rows.push({ ...row, result: rule?.accepted ? "KNOWN_GAP" : "FAIL", message, ...(rule?.accepted && { reason: rule.accepted }) });
      else {
        const text = typeof rule === "string" ? rule : rule?.other;
        const ok = typeof text === "string" && text !== "" && message.includes(text);
        rows.push({ ...row, result: !ok ? "FAIL" : typeof rule === "string" ? "REFUSED" : "OTHER_REASON", message });
      }
    }
  }
  return { rows, failed: rows.filter(r => r.result === "FAIL").length };
}
