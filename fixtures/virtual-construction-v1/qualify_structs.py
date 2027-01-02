"""Check one execution profile per run. See README for compiler build commands."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
SUITES = {
    'empty-shapes': '1b50aa41d42b6918147d11c55dd2ccb123725a8e02cd733dfaaa1ac581c81d35',
    'owner-attachments': '0fa040f4dd8ef00b28292557a0313c773bcf7b66d77e1eb2546f4987ff64ebb9',
    'named-overloads': '6c4fb9f00e52b7322347efbadab8e489c51938b5957e0065bffa341a137def38',
    'option-overloads': '90b92b44b17f5f00af1b1f35134c09004c5c25fb9ccf62ef2dac68cf90e0809e',
    'generic-overloads': 'c9f64440298c42154bc3e0ed5a88e01b589abfa898658b167f32b1c9b7e74ac9',
}
CODES = {
    'field owner': 'E_TYPE', 'argument type': 'E_TYPE', 'unknown member owner': 'E_TYPE',
    'uninferable type parameter': 'E_TYPE', 'binding nominal identity': 'E_TYPE',
    'missing argument': 'E_ARITY', 'field count': 'E_ARITY',
    'duplicate argument': 'E_DUPLICATE', 'duplicate constructor': 'E_DUPLICATE',
    'overlapping generic signature': 'E_DUPLICATE',
    'unknown label': 'E_ARGUMENT_LABEL', 'inconsistent labels': 'E_ARGUMENT_LABEL',
    'positional after named': 'E_SYNTAX', 'ambiguous overload': 'E_AMBIGUOUS',
    'missing initialization': 'E_STRUCT_INIT', 'duplicate initialization': 'E_STRUCT_INIT',
}
EXTRA = {'delegate-cycle': 'E_STRUCT_INIT', 'duplicate': 'E_DUPLICATE',
         'tie': 'E_AMBIGUOUS', 'method-tie': 'E_AMBIGUOUS', 'delegate-tie': 'E_AMBIGUOUS'}


def records():
    for suite, digest in SUITES.items():
        data = (ROOT / (suite + '-v1.json')).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('fixture drift ' + suite)
        for case in json.loads(data)['cases']:
            expected = case['result'] if case['expect'] == 'return' else CODES[case['reason']]
            yield suite + '/' + case['id'], case['source'].encode(), expected, case.get('reason')
    directory = ROOT / 'overloads'
    manifest = (directory / 'manifest.tsv').read_bytes()
    digest = hashlib.sha256(manifest)
    extra = []
    for row in manifest.decode().splitlines():
        name, expected = row.split('\t')
        if Path(name).name != name or not name.endswith('.atto'):
            raise ValueError('invalid overload filename')
        data = (directory / name).read_bytes()
        digest.update(len(data).to_bytes(4, 'big') + data)
        extra.append(('overloads/' + name, data,
                      EXTRA[Path(name).stem] if expected == 'reject' else int(expected)))
    if digest.hexdigest() != 'ef48114afde2d9884907875e91c392f8b289ddf7c5f0b90df0a60962de75649a':
        raise ValueError('overload manifest or source drift')
    for key, source, expected in extra:
        yield key, source, expected, None


def cases():
    for key, source, expected, _ in records():
        yield key, source, expected


def run(command):
    return subprocess.run(command, capture_output=True, text=True, timeout=60)


def qualify(profile, classpath):
    entries = list(cases())
    if len(entries) != 128 or len({key for key, _, _ in entries}) != 128:
        raise ValueError('incomplete or duplicate cases')
    direct = profile == 'java/jvm'
    command = ['java', '-XX:TieredStopAtLevel=1', '-cp', classpath,
               'dev.oreslang.compiler.StructAotCli'] if direct else [
                   'java', '--enable-native-access=ALL-UNNAMED', '-cp', classpath,
                   'dev.oreslang.StructTruffleGuest']
    passed = denied = 0
    for key, source, expected in entries:
        with tempfile.TemporaryDirectory() as tmp:
            path, jar = Path(tmp) / 'guest.atto', Path(tmp) / 'guest.jar'
            path.write_bytes(source)
            result = run([*command, path, jar] if direct else [*command, path])
            if isinstance(expected, str):
                if (result.returncode != 1 or result.stdout or jar.exists() or jar.is_symlink()
                        or not result.stderr.startswith(expected + ':')):
                    raise RuntimeError((key, expected, result))
                denied += 1
                continue
            if result.returncode:
                raise RuntimeError((key, result))
            if direct:
                with zipfile.ZipFile(jar) as archive:
                    if sorted(archive.namelist()) != ['AttoGuest.class', 'META-INF/MANIFEST.MF']:
                        raise ValueError('unexpected JAR contents ' + key)
                path.unlink()
                result = run(['java', '-Xint', '--limit-modules', 'java.base', '-jar', jar])
            if result.returncode or result.stdout != str(expected) + '\n':
                raise RuntimeError((key, expected, result))
            passed += 1
    print(profile, passed, 'executed guests,', denied, 'compile-time rejections')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('profile', choices=['java/jvm', 'graal/truffle'])
    parser.add_argument('classpath', help='compiled backend and dependencies')
    args = parser.parse_args()
    qualify(args.profile, args.classpath)
