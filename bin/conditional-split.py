"""Run from a workspace containing sibling atto-* checkouts with JDK 25 on PATH."""
import json
import runpy
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def require(ok, message):
    if not ok:
        raise ValueError(message)


def compare(spec, java, graal, probe):
    require(spec['schema'] == 'atto.pure-conditionals.scalar.v1', 'wrong contract')
    require(spec['inputs'] == java['INPUTS'] == list(range(-12, 21)), 'wrong input domain')
    cases = spec['cases']
    require(len(cases) == len({c['id'] for c in cases}) == 12, 'incomplete scalar cases')
    # The Java probe declares the scalar cases before its four extra programs.
    literals = probe.split('var programs = List.of(', 1)[1].split(');', 1)[0]
    expressions = json.loads('[' + literals + ']')
    sources = ['pub fnc main(int x): int { const int y = ' + expression + '; return y; }'
               for expression in expressions]
    require(sources == [case['source'] for case in cases], 'Java source corpus differs')
    rows = []
    for i, case in enumerate(cases):
        results = [java['expected'](i, x) for x in spec['inputs']]
        expected = ['checked_overflow' if n is None else n for n in results]
        require(expected == case['expected'], 'Java oracle differs for ' + case['id'])
        rows.append('\t'.join([case['id'], case['source'], *map(str, expected)]))
    require(graal == '\n'.join(rows) + '\n', 'Graal guest fixture differs from spec')


def reports(folder, suites):
    for name, minimum in suites.items():
        full = 'dev.oreslang.' + name
        suite = ET.parse(folder / ('TEST-' + full + '.xml')).getroot()
        cases = suite.findall('testcase')
        require(suite.get('name') == full and len(cases) == int(suite.attrib['tests'])
                and len(cases) >= minimum, 'missing tests in ' + full)
        for field in ('errors', 'failures', 'skipped'):
            require(int(suite.attrib[field]) == 0, field + ' in ' + full)
        require(len({case.attrib['name'] for case in cases}) == len(cases)
                and all(case.get('classname') == full and
                        not any(child.tag in {'failure', 'error', 'skipped'} for child in case)
                        for case in cases), 'invalid results in ' + full)


def main(workspace):
    java = workspace / 'atto-source.java'
    graal = workspace / 'atto-source.graal'
    require(not java.samefile(graal), 'separate checkouts required')
    for repo in (java, graal, workspace / 'atto-spec'):
        sha = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=repo, text=True).strip()
        require(not subprocess.check_output(['git', 'status', '--porcelain'], cwd=repo),
                'dirty checkout ' + repo.name)
        print(repo.name, sha, flush=True)
    script = java / 'scripts/pure-conditional-aot.py'
    spec = workspace / 'atto-spec/conformance/pure-conditionals-scalar-v1.json'
    fixture = graal / 'tests/fixtures/conditional-scalar-v1.tsv'
    compare(json.loads(spec.read_text()), runpy.run_path(str(script)), fixture.read_text(),
            (java / 'src/test/java/dev/oreslang/PureConditionalAotProbe.java').read_text())
    result = subprocess.run([sys.executable, str(script)], cwd=java, check=True,
                            text=True, stdout=subprocess.PIPE)
    require(result.stdout.splitlines()[-1] ==
            'backend=java mode=direct-jar passed=528; auxiliary C11 UBSan passed=1056',
            'incomplete direct JAR run')
    print(result.stdout.splitlines()[-1], flush=True)
    suites = dict(ConditionalScalarGuestTest=1, ConditionalCleanupGuestTraceTest=4,
                  ConditionalEffectGuestTraceTest=7, ValueConditionalEffectsTest=9)
    subprocess.run(['mvn', '-B', '-ntp', 'clean', 'test', '-Dtest=' + ','.join(suites)],
                   cwd=graal, check=True)
    reports(graal / 'target/surefire-reports', suites)
    print('backend=graal mode=truffle scalar=396')


if __name__ == '__main__':
    main(Path(sys.argv[1]).resolve())
