"""Static source-local regression for checkout authorization across conformance CI.

This verifies declared workflow shape, not runner allocation, source-byte proof,
or GitHub branch protections. Runtime verifier tests exercise actual git trees.
"""
import json
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW_DIR = ROOT / ".github" / "workflows"
CHECKOUT = "actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683"
GUARD = "python3 scripts/verify_raw_checkout.py"
EXPECTED = "${{ github.event.pull_request.head.sha || github.sha }}"
BASELINE = Path(__file__).with_name("workflow-source-admission-baseline.json")
FILTER_PROBE = re.compile(r"(?m)^\s*(?:test\s+-z\s+.*)?git\s+(?:status|diff|hash-object)\b")


def checked_out_workflows():
    paths = sorted((*WORKFLOW_DIR.glob("*.yml"), *WORKFLOW_DIR.glob("*.yaml")))
    assert paths, "no workflows found"
    result = [(path, path.read_text(encoding="utf-8")) for path in paths]
    assert any(CHECKOUT in source for _, source in result), "missing source workflows"
    return result


def checkout_problems(source):
    """The checkout rules this workflow breaks, as short stable names."""
    problems = []
    if "actions/checkout@" in source:
        # A second source checkout could bypass a single, valid preflight.
        # Require one checked-out tree and one guard, not unrelated text.
        rules = {
            "one-checkout": source.count("actions/checkout@") == 1,
            "pinned-checkout": source.count(CHECKOUT) == 1,
            "one-guard": source.count(GUARD) == 1,
            "no-stored-credentials": source.count("persist-credentials: false") == 1,
            "exact-pr-head": EXPECTED in source,
            "expected-sha": "EXPECTED_SHA:" in source,
            "guard-after-checkout": GUARD in source
            and source.index("actions/checkout@") < source.index(GUARD),
        }
        problems += [name for name, holds in rules.items() if not holds]
    if FILTER_PROBE.search(source) or "$(git status" in source or "$(git diff" in source:
        problems.append("no-git-filter-probe")
    return problems


def unexpected(problems_by_name, baseline):
    """Problems that the baseline does not already list for that workflow."""
    return {
        name: extra
        for name, problems in problems_by_name.items()
        if (extra := sorted(set(problems) - set(baseline.get(name, []))))
    }


class WorkflowSourceAdmissionTests(unittest.TestCase):
    def test_workflows_keep_the_checkout_rules(self):
        """New workflows follow every rule; older ones get no worse.

        workflow-source-admission-baseline.json lists what was already broken
        when this check started to run. Do not add to it: fix the workflow, and
        delete its entry when it follows the rules.
        """
        found = {path.name: checkout_problems(source) for path, source in checked_out_workflows()}
        self.assertEqual(unexpected(found, json.loads(BASELINE.read_text(encoding="utf-8"))), {})
        guarded = [path for path, source in checked_out_workflows()
                   if GUARD in source and not found[path.name]]
        self.assertGreaterEqual(len(guarded), 13)

    def test_the_check_catches_each_broken_rule(self):
        good = "\n".join([f"- uses: {CHECKOUT}", "persist-credentials: false",
                          f"EXPECTED_SHA: {EXPECTED}", GUARD])
        self.assertEqual(checkout_problems(good), [])
        broken = {
            "one-checkout": good + "\n- uses: actions/checkout@v4",
            "pinned-checkout": good.replace(CHECKOUT, "actions/checkout@v4"),
            "one-guard": good.replace(GUARD, ""),
            "no-stored-credentials": good.replace("persist-credentials: false", ""),
            "exact-pr-head": good.replace(EXPECTED, "main"),
            "expected-sha": good.replace("EXPECTED_SHA:", ""),
            "guard-after-checkout": GUARD + "\n" + good.replace(GUARD, ""),
            "no-git-filter-probe": good + '\n  test -z "$(git status --porcelain)"',
        }
        for rule, source in broken.items():
            with self.subTest(rule=rule):
                self.assertIn(rule, checkout_problems(source))
        self.assertEqual(unexpected({"new.yml": ["one-guard"]}, {}), {"new.yml": ["one-guard"]})
        self.assertEqual(unexpected({"old.yml": ["one-guard"]}, {"old.yml": ["one-guard"]}), {})
        self.assertEqual(unexpected({"old.yml": ["one-guard", "one-checkout"]}, {"old.yml": ["one-guard"]}),
                         {"old.yml": ["one-checkout"]})

    def test_canary_remains_without_checkout_or_private_source_access(self):
        path = WORKFLOW_DIR / "source-local-runner-allocation-canary.yml"
        source = path.read_text(encoding="utf-8")
        self.assertNotIn("actions/checkout@", source)
        self.assertNotIn(GUARD, source)
        self.assertIn("permissions: {}", source)


if __name__ == "__main__":
    unittest.main()
