import hashlib,json,pathlib,re,shutil
BASE=pathlib.Path(__file__).resolve().parents[1]
root=BASE/'vendor'
lock=json.loads((BASE/'upstream.lock.json').read_text(encoding='utf-8'))
for item in lock['resources']:
    source=root/item['file']
    if not source.is_file():raise SystemExit('Missing pinned asset: '+item['file']+'. Run python scripts/fetch_vendor.py first.')
    if hashlib.sha256(source.read_bytes()).hexdigest()!=item['sha256']:raise SystemExit('Upstream hash mismatch: '+item['file'])
app=BASE/'build/app'
service=BASE/'build/service'
www=service/'www'
for p in (app,service,www/'assets',www/'player/assets'):p.mkdir(parents=True,exist_ok=True)
changes=[]
for role in ('catalog-asset','player-asset'):
    data=[item for item in lock['resources'] if item['role']==role]
    for item in data:
        name=item['file']; source=root/name
        assert hashlib.sha256(source.read_bytes()).hexdigest()==item['sha256'],name
        target=www/'player/assets'/name[len('player-'):] if name.startswith('player-') else www/'assets'/name
        if name=='player-loader.js':target=www/'player/loader.js'
        if not name.endswith('.js'):shutil.copyfile(source,target);continue
        text=source.read_text(encoding='utf-8')
        if name.startswith('index-'):
            pattern=r'(\w+)="https://kinoserial.online",(\w+)=\[\1\]'
            text,count=re.subn(pattern,lambda m:m[1]+'=window.location.origin+"/player/",'+m[2]+'=[window.location.origin]',text)
            if not count:
                text,count=re.subn(r'(\w+)=\[(\w+)="https://kinoserial.online"\]',lambda m:m[1]+'=[('+m[2]+'=window.location.origin+"/player/",window.location.origin)]',text)
            assert count==1,(name,'player origin match',count)
            text=text.replace('https://msx.benzac.de/exit.html','/__exit')
            text,poster_count=re.subn(r'(fallbackSrc:t="/assets/logoForCover\.png"[\s\S]{0,140}?isLazy:\w+=!0\}\)=>\{)',r'\1e=window.__codexPosterURL(e);t=window.__codexPosterURL(t);',text)
            assert poster_count==1,(name,'poster component proxy')
            changes.append({'file':name,'player_origin_rewrites':count,'poster_component_proxy':poster_count})
        elif name.startswith('player-index-'):
            before='"https://w1.zona.im,https://msx.zona.ms"'
            assert text.count(before)==1,(name,'trusted origin')
            text=text.replace(before,'window.location.origin')
            choice='?e.streamId===t.streamId&&e.resolution===t.resolution:e.streamId===t.streamId&&e.resolution===t.resolution&&e.translation===t.name'
            assert text.count(choice)==1,(name,'native voice matching')
            text=text.replace(choice,'?e.streamId===t.streamId&&e.resolution===t.resolution&&(e.streamId!==33||e.translation===t.name):e.streamId===t.streamId&&e.resolution===t.resolution&&e.translation===t.name')
            text,count=re.subn(r'e=>e\.resolution===(\w+)\.HLS&&e\.streamId===r\.streamId\)',r'e=>e.resolution===\1.HLS&&e.streamId===r.streamId&&(e.streamId!==33||e.translation===r.name))',text)
            assert count==1,(name,'native HLS quality matching')
            text,count=re.subn(r't\.find\((e=>e\.resolution===\w+\.HLS&&e\.streamId===r\.streamId&&\(e\.streamId!==33\|\|e\.translation===r\.name\))\)',r't.filter(\1).sort((e,t)=>r.streamId===33?t.height-e.height:0)[0]',text)
            assert count==1,(name,'native HLS maximum height')
            text,count=re.subn(r'if\((\w+)&&\1\.readyState>=(\w+)\)return r\(\),void 0;',r'if(\1&&\1.readyState>=\2&&!t.includes("/__cvh/media"))return r(),void 0;',text)
            assert count==1,(name,'native HLS source-ready barrier')
            changes.append({'file':name,'trusted_origin_rewrites':1,'native_cdnvideohub_voice_matching':1,'native_cdnvideohub_quality_matching':1,'native_cdnvideohub_maximum_height':1,'native_cdnvideohub_new_source_readiness':1})
        target.write_text(text,encoding='utf-8',newline='\n')
def patch_html(name,player=False):
    text=(root/name).read_text(encoding='utf-8')
    def strip_script(m):
        return '' if 'mc.yandex.ru' in m[0] else m[0]
    text=re.sub(r'<script\b[^>]*>[\s\S]*?</script>',strip_script,text,flags=re.I)
    text=re.sub(r'<noscript\b[^>]*>[\s\S]*?</noscript>',lambda m:'' if 'mc.yandex.ru' in m[0] else m[0],text,flags=re.I)
    # This TV uses Chromium 87. Load exactly one supported legacy entry.
    def legacy_only(m):
        tag=m[0]
        if re.search(r'type=[\"\x27]module',tag,re.I) or re.search(r'\snomodule(?:\s|>)',tag,re.I):return ''
        if any(x in tag for x in ('__zonaNeedsLegacy','__zonaLegacyLoaded','__vite_is_modern_browser','System.import(')):return ''
        return tag
    text=re.sub(r'<script\b[^>]*>[\s\S]*?</script>',legacy_only,text,flags=re.I)
    if player:
        entry='<script src="/assets/polyfills-legacy-Ds_7R3FO.js"></script><script>System.import("/assets/index-legacy-BGj0QWnX.js").catch(function(e){console.error(e)});</script>'
    else:
        entry='<script src="/assets/polyfills-legacy-55LEr-9n.js"></script><script>System.import("/assets/index-legacy-CuxpQadQ.js").catch(function(e){console.error(e)});</script>'
    text=text.replace('</body>',entry+'</body>')
    if player:
        text=text.replace('"/assets/','"/player/assets/').replace('"/loader.js','"/player/loader.js')
        text,count=re.subn(r'(<script src="/player/loader\.js[^>]*></script>)',r'\1<script src="/native-bridge.js" defer></script>',text)
        assert count==1,('native source bridge placement',count)
    text=text.replace('<head>','<head><script src="/guard.js"></script>',1)
    assert 'mc.yandex.ru' not in text
    target=www/'player/index.html' if player else www/'index.html'
    target.write_text(text,encoding='utf-8',newline='\n')
patch_html('msx.html')
patch_html('player.html',True)
for name in ('server.js','service.js','native-sources.js'):shutil.copyfile(BASE/'src'/name,service/name)
shutil.copyfile(BASE/'src'/('guard.js'),www/'guard.js')
shutil.copyfile(BASE/'src'/('native-bridge.js'),www/'native-bridge.js')
shutil.copyfile(BASE/'src'/('app-index.html'),app/'index.html')
for name in ('icon.png','largeIcon.png'):
    if (root/name).exists():shutil.copyfile(root/name,app/name)
if (root/'Roboto.woff2').exists():
    (www/'fonts').mkdir(exist_ok=True)
    shutil.copyfile(root/'Roboto.woff2',www/'fonts/Roboto.woff2')
if (root/'icons.svg').exists():shutil.copyfile(root/'icons.svg',www/'icons.svg')
(app/'appinfo.json').write_text(json.dumps(json.loads((BASE/'project.json').read_text(encoding='utf-8')),indent=2),encoding='utf-8')
(service/'package.json').write_text(json.dumps({'name':'org.codex.zona.service','version':'1.0.0','main':'service.js','description':'Local frontend and public catalog proxy for ZONA'},indent=2),encoding='utf-8')
(service/'services.json').write_text(json.dumps({'id':'org.codex.zona.service','description':'ZONA local adapter','services':[{'name':'org.codex.zona.service','description':'ZONA local adapter'}]},indent=2),encoding='utf-8')
(BASE/'build/patch-manifest.json').write_text(json.dumps({'changes':changes,'telemetry':'Yandex Metrika script and fallback image removed','api':'Public MSX catalog; no account, credentials, Premium or server entitlement patches'},indent=2),encoding='utf-8')
print('ZONA_PORT_STAGED',len(changes),'JavaScript changes; local-only service; no account patches')
