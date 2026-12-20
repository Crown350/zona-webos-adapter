"""Offline checks; --built also requires the pinned frontend integration."""
import argparse,ast,json,pathlib,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser();p.add_argument('--built',action='store_true');args=p.parse_args()
for file in (ROOT/'scripts').glob('*.py'):ast.parse(file.read_text(encoding='utf-8'),filename=str(file))
for file in (ROOT/'src').glob('*.js'):subprocess.run(['node','--check',str(file)],check=True,cwd=ROOT)
project=json.loads((ROOT/'project.json').read_text(encoding='utf-8'));package=json.loads((ROOT/'package.json').read_text(encoding='utf-8'))
assert project['version']==package['version']
for name in ['test_native_sources.js','test_poster_paths.js','test_server.js']:
    command=['node',str(ROOT/'tests'/name)]
    if args.built:command.append('--require-build')
    subprocess.run(command,check=True,cwd=ROOT)
print('CHECKS_PASSED',project['version'],'pinned-build' if args.built else 'offline')
