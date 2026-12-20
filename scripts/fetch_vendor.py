"""Download only pinned frontend resources; never fetch an APK or device data."""
import hashlib,json,pathlib,urllib.request
ROOT=pathlib.Path(__file__).resolve().parents[1]
items=json.loads((ROOT/'upstream.lock.json').read_text(encoding='utf-8'))['resources']
cache=ROOT/'vendor';cache.mkdir(exist_ok=True)
for item in items:
    target=cache/item['file']
    if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest()==item['sha256']:
        print('CACHED',item['file']);continue
    request=urllib.request.Request(item['url'],headers={'User-Agent':'Zona-webOS-adapter-build/1.1.8','Accept-Encoding':'identity'})
    with urllib.request.urlopen(request,timeout=30) as response:
        data=response.read(item['bytes']+1)
    if len(data)!=item['bytes'] or hashlib.sha256(data).hexdigest()!=item['sha256']:
        raise SystemExit('Upstream changed: '+item['file']+'. Review upstream.lock.json and patches before updating; no file was replaced.')
    part=target.with_suffix(target.suffix+'.part');part.write_bytes(data);part.replace(target)
    print('VERIFIED',item['file'])
