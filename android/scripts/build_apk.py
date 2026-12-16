#!/usr/bin/env python3
"""Build the shared archive web application as a signed, self-contained Android APK.

Uses Android's official build-tools and platform android.jar; no Gradle/plugin downloads.
The signing key and password file are supplied separately and never included in the APK.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import zipfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
ANDROID = ROOT / 'android'


def run(*args):
    subprocess.run([str(arg) for arg in args], cwd=ROOT, check=True)


def prepare_web():
    run('npm', 'run', 'build')
    output = ANDROID / 'build'
    if output.exists():
        shutil.rmtree(output)
    assets = output / 'assets'
    web = assets / 'web'
    shutil.copytree(ROOT / 'dist', web)
    for filename in ('android.js', 'android.css'):
        shutil.copy2(ANDROID / 'web' / filename, web / filename)
    page = (web / 'index.html').read_text()
    match = re.search(r'<script type="module" src="([^"]*web-bridge\.js[^\"]*)"></script>', page)
    if not match:
        raise RuntimeError('Shared application entry point not found')
    entry = match.group(1)
    page = page[:match.start()] + '<script src="android.js"></script><script type="module" src="android-entry.js"></script>' + page[match.end():]
    page = page.replace('</head>', '<link rel="stylesheet" href="android.css"></head>')
    (web / 'index.html').write_text(page)
    entry_source = '''
const missing = [];
for (const [name, available] of Object.entries({
  Worker: typeof Worker === 'function', DecompressionStream: typeof DecompressionStream === 'function',
  WebCrypto: !!globalThis.crypto?.subtle, randomUUID: typeof globalThis.crypto?.randomUUID === 'function',
  BlobStream: typeof Blob.prototype.stream === 'function', TextDecoder: typeof TextDecoder === 'function',
  AbortTimeout: typeof AbortSignal.timeout === 'function'
})) if (!available) missing.push(name);
function showError(message) {
  document.body.style.cssText = 'display:block;height:auto;overflow:auto;padding:24px;font:17px/1.6 sans-serif';
  const title = document.createElement('h1'); title.textContent = 'Arşiv açılamadı';
  const text = document.createElement('p'); text.textContent = message;
  document.body.replaceChildren(title, text);
}
if (missing.length) showError('Android System WebView veya Chrome uygulamasını güncelleyin ve arşivi yeniden açın. Eksik tarayıcı özellikleri: ' + missing.join(', '));
else {
  window.addEventListener('arsiv-ready', () => {
    const help = document.querySelector('#modelBanner p');
    if (help) help.textContent = 'NLP araması bu model olmadan çalışır. İsteğe bağlı ek anlam modeli APK içindedir; aşağıdaki düğme modeli cihazın belleğine yükler.';
    const download = document.getElementById('downloadModel'); if (download) download.textContent = 'Ek anlam modelini başlat';
    for (const node of document.querySelectorAll('.maintenance p')) {
      if (node.textContent.startsWith('Web arşivi site yöneticisi')) node.textContent = 'Arşiv bu APK içindedir. Yeni arşiv ve uygulama sürümleri yeni APK yüklenerek güncellenir. Kişisel not ve favorilerini ayrıca yedekleyebilirsin.';
    }
  });
  await import(ENTRY).catch(error => showError('Uygulama başlatılamadı: ' + error.message));
}
'''.replace('ENTRY', json.dumps('./' + entry))
    (web / 'android-entry.js').write_text(entry_source)
    guide = (web / 'kullanim.html').read_text()
    guide = guide.replace('uygulama kurulumu veya yapay zekâ modeli indirmen gerekmez. Sayfa açılırken arşiv dosyaları tarayıcıya alınır;', 'ek bir dosya veya yapay zekâ modeli indirmen gerekmez. Her iki arşiv de APK içinde bulunur. Uygulama açılırken arama dizini hazırlanır;')
    guide = guide.replace('Web sayfasına ilk erişim ve arşiv dosyalarının alınması internet gerektirir; bütün ses özelliklerinin çevrimdışı çalışacağı garanti edilmez.', 'Bu Android sürümünde arşivler APK içindedir; ilk açılışta da internet gerekmez. Yerel Türkçe ses için telefonda çevrimdışı Türkçe ses verisinin kurulu olması gerekir. Canlı sesli asistan ve bulut yorumu internet ve API kullanır.')
    guide = guide.replace('Ortak arşiv site yöneticisi tarafından güncellenir.', 'Android arşivi yeni APK sürümü yüklenerek güncellenir.')
    guide = guide.replace('API anahtarı ve model indirmesi gerekmez.</td>', 'İnternet, API anahtarı ve model indirmesi gerekmez.</td>')
    guide = guide.replace('Kurulu Windows ve Android uygulamaları ayrı sürümlerdir.', 'Bu Android APK, aynı web arayüzünü iki arşivle birlikte cihazında çalıştırır.')
    (web / 'kullanim.html').write_text(guide)
    return output, assets


def certificate(signer, apk):
    output = subprocess.check_output([str(signer), 'verify', '--print-certs', str(apk)], text=True)
    match = re.search(r'certificate SHA-256 digest: ([a-f0-9]+)', output)
    if not match:
        raise RuntimeError('Signing certificate not found')
    return match.group(1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build-tools', type=Path, required=True)
    parser.add_argument('--android-jar', type=Path, required=True)
    parser.add_argument('--ecj', type=Path, help='Optional Eclipse compiler JAR when javac is unavailable')
    parser.add_argument('--keystore', type=Path, required=True)
    parser.add_argument('--password-file', type=Path, required=True)
    parser.add_argument('--alias', default='hulusi')
    parser.add_argument('--output', type=Path, default=ROOT.parent / 'Arsivler-3.2.apk')
    parser.add_argument('--previous-apk', type=Path)
    args = parser.parse_args()
    bt = args.build_tools.resolve()
    platform = args.android_jar.resolve()
    for name in ('aapt2', 'd8', 'zipalign', 'apksigner'):
        if not (bt / name).is_file():
            parser.error(f'Android build tool missing: {name}')
    for filename in (platform, args.keystore, args.password_file):
        if not filename.is_file():
            parser.error(f'Required file missing: {filename.name}')
    output, assets = prepare_web()
    for directory in ('generated', 'classes', 'dex'):
        (output / directory).mkdir()
    run(bt / 'aapt2', 'compile', '--dir', ANDROID / 'app/src/main/res', '-o', output / 'resources.zip')
    run(bt / 'aapt2', 'link', '-o', output / 'base.apk', '--manifest', ANDROID / 'app/src/main/AndroidManifest.xml',
        '-I', platform, '--java', output / 'generated', '--auto-add-overlay', '-0', 'gz', '-A', assets, output / 'resources.zip')
    sources = sorted((ANDROID / 'app/src/main/java').rglob('*.java')) + sorted((output / 'generated').rglob('*.java'))
    source_file = output / 'sources.txt'
    source_file.write_text('\n'.join(str(p) for p in sources))
    compiler = ['java', '-jar', args.ecj.resolve()] if args.ecj else ['javac']
    if not args.ecj and not shutil.which('javac'):
        parser.error('Install a JDK or provide --ecj /path/to/ecj.jar')
    run(*compiler, '-source', '8', '-target', '8', '-encoding', 'UTF-8', '-bootclasspath',
        str(platform) + os.pathsep + str(bt / 'core-lambda-stubs.jar'), '-d', output / 'classes', '@' + str(source_file))
    with zipfile.ZipFile(output / 'classes.jar', 'w') as archive:
        for path in (output / 'classes').rglob('*.class'):
            archive.write(path, path.relative_to(output / 'classes'))
    run(bt / 'd8', '--lib', platform, '--min-api', '26', '--output', output / 'dex', output / 'classes.jar')
    with zipfile.ZipFile(output / 'base.apk', 'a', zipfile.ZIP_DEFLATED) as archive:
        for path in (output / 'dex').glob('*.dex'):
            archive.write(path, path.name)
    run(bt / 'zipalign', '-f', '4', output / 'base.apk', output / 'aligned.apk')
    args.output.parent.mkdir(parents=True, exist_ok=True)
    run(bt / 'apksigner', 'sign', '--ks', args.keystore.resolve(), '--ks-key-alias', args.alias,
        '--ks-pass', 'file:' + str(args.password_file.resolve()), '--out', args.output, output / 'aligned.apk')
    run(bt / 'apksigner', 'verify', '--verbose', args.output)
    run(bt / 'zipalign', '-c', '4', args.output)
    signing_hash = certificate(bt / 'apksigner', args.output)
    same_signer = bool(args.previous_apk and certificate(bt / 'apksigner', args.previous_apk) == signing_hash)
    if args.previous_apk and not same_signer:
        raise RuntimeError('Signing key differs from the previous APK; do not distribute as an update')
    # Check the actual signed artifact, not just the source build directory.
    with zipfile.ZipFile(args.output) as archive:
        if archive.testzip() is not None:
            raise RuntimeError('Corrupt APK ZIP entry')
        for required in ('AndroidManifest.xml', 'classes.dex', 'assets/web/index.html', 'assets/web/android.js'):
            assert required in archive.namelist(), required
        counts = {}
        for brand, prefix in (('hulusi', ''), ('hayirli', 'hayirli/')):
            manifest = json.loads(archive.read('assets/web/data/' + prefix + 'manifest.json'))
            counts[brand] = manifest['documents']
            for name, entry in manifest['assets'].items():
                content = archive.read('assets/web/' + name)
                assert len(content) == entry['bytes'], name
                assert hashlib.sha256(content).hexdigest() == entry['sha256'], name
        assert counts == {'hulusi': 2960, 'hayirli': 225}, counts
        assert not any(name.endswith(('.p12', '.jks', '.key', '.pem', '.env')) for name in archive.namelist())
    declaration = ET.parse(ANDROID / 'app/src/main/AndroidManifest.xml').getroot()
    attr = '{http://schemas.android.com/apk/res/android}'
    report = {
        'apk': args.output.name, 'version': declaration.get(attr + 'versionName'), 'version_code': int(declaration.get(attr + 'versionCode')), 'package': 'org.arsiv.hulusi',
        'bytes': args.output.stat().st_size, 'sha256': hashlib.sha256(args.output.read_bytes()).hexdigest(),
        'minimum_android': '8.0', 'target_sdk': 35, 'archives': counts,
        'bundled_full_texts': True, 'offline_nlp': True, 'bundled_optional_semantic_model': True,
        'embedded_api_key': False, 'native_local_tts': True, 'same_signer_as_previous': same_signer,
        'native_microphone': True,
        'physical_device_tested': False, 'paid_api_tested': False,
    }
    args.output.with_suffix('.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    args.output.with_suffix('.sha256').write_text(report['sha256'] + '  ' + args.output.name + '\n')
    print(json.dumps(report, ensure_ascii=False, indent=2), flush=True)


if __name__ == '__main__':
    main()
