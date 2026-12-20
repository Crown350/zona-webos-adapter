"""Stage and package the app with the official, locally installed webOS CLI."""
import argparse,os,pathlib,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser();p.add_argument('--cli',type=pathlib.Path,help='Optional path to ares-package.js');args=p.parse_args()
cli=args.cli.resolve() if args.cli else ROOT/'node_modules/@webos-tools/cli/bin/ares-package.js'
if not cli.is_file():raise SystemExit('Official webOS CLI missing. Run npm install first.')
subprocess.run([sys.executable,str(ROOT/'scripts/stage.py')],check=True,cwd=ROOT)
subprocess.run([sys.executable,str(ROOT/'scripts/check.py'),'--built'],check=True,cwd=ROOT)
env=dict(os.environ);env['APPDATA']=str(ROOT/'tool-state')
(ROOT/'dist').mkdir(exist_ok=True)
subprocess.run(['node',str(cli),'--no-minify',str(ROOT/'build/app'),str(ROOT/'build/service'),'--outdir',str(ROOT/'dist')],check=True,cwd=ROOT,env=env)
