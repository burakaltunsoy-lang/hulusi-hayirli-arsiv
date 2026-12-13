# Hulusi ve Hayirli Arsivleri

Ahmed Hulusi eserleri ve Hayrettin Zor (Hayirli) sohbetlerini ayni web arayuzunde sunan statik HTML/JavaScript uygulamasi.

## Ozellikler

- Ahmed Hulusi: 2.960 belge. Hayirli: 214 Google Dokumani ve 11 PDF metni, toplam 225 belge.
- Varsayilan NLP aramasi ve ozgun alintilar API anahtari, LLM veya buyuk model indirmesi gerektirmez.
- Turkce kelime bicimleri, kontrollu yazim varyantlari ve iliskili kavramlarla kaynak bulma.
- Tam eser/sohbet adi, tarih, paragraf konumu ve oncesi-sonrasiyla ozgun alinti.
- Kutuphane, tam metin, favoriler, kisisel notlar ve okuma konumlari.
- Istegen kullanicilar icin kendi OpenAI API anahtariyla bulut yorumu, dogal seslendirme ve canli asistan. Bu ozellikler ucretli API kullanir.

## Kurulum ve kontroller

Android APK kaynakları ve derleme talimatı: [android/README.md](android/README.md). Android sürümü iki arşivi cihazın içinde tutar ve varsayılan NLP aramasını çevrimdışı çalıştırır.

Node.js 22.16+ ve npm:

```sh
npm ci
npm run build
npm test
```

Hazir arsiv verileri `data-input/` icindedir. Normal build icin arsivi yeniden toplamak veya onceki gelistirici makinesindeki dosyalara ulasmak gerekmez. Ilk bagimlilik kurulumu internet gerektirir.

## Yayinlama

Build sonrasi `dist/` klasorunu HTTPS destekleyen statik bir sunucuya yukleyin. Uygulama alan adinin kok dizininde calisir. GitHub deposu olusturmak tek basina siteyi yayinlamaz.

Sunucu `.js` ve `.mjs` dosyalarini JavaScript, `.wasm` dosyalarini `application/wasm` olarak sunmalidir. Arsiv `.gz` dosyalarina otomatik `Content-Encoding: gzip` eklemeyin; uygulama bunlari kendisi acar. Eksik veri dosyalarini SPA `index.html` yanitina yonlendirmeyin.

Cloudflare panelinden dogrudan yukleme dosya sayisi sinirina takilabilir. Git tabanli build veya uygun CLI dagitimi kullanilabilir. Daha once uretilen paketlenmis Cloudflare ZIP ayri bir dagitim bicimidir.

## Dizinler

- `src/nlp.mjs`: API ve model kullanmayan arama motoru.
- `src/archive-worker.mjs`: tarayicida arsiv arama ve belge erisimi.
- `src/core/`: alinti, istege bagli bulut cevap/ses ve kisisel kayit islemleri.
- `renderer/`: arayuz ve kullanim rehberi.
- `data-input/`: tam belgeler, dizinler, lisans/bildirimler ve istege bagli anlam modeli.
- `scripts/build.mjs`: statik yayin dosyalarini olusturur.
- `tests/`: arsiv, NLP, kaynak butunlugu, gezinme ve anahtar guvenligi kontrolleri.

Buyuk model dosyasi 20 MiB parcalara ayrilmistir. Anlam modeli yalniz kullanici isterse indirilir; NLP aramasinda kullanilmaz. Arsiv verileri normal web verisi olarak gerektikce yuklenir.

## Veri ve erisim

Bu repo iki arsivin metinlerini icerir. Depoyu ozel tutun; paylasimi kendi grubunuzun tercihine gore yonetin. Kaynak bildirimleri ve ucuncu taraf lisanslari `data-input/` altinda korunmustur. Yeni bir genel lisans atanmamistir; metinler ve bilesenler kendi kosullarina tabidir. Resmi Ahmed Hulusi veya Hayrettin Zor uygulamasi degildir.

API anahtarlari kaynak koda gomulmez; tarayicida yalniz sayfa oturumu belleginde tutulur. Notlar ve gecmis ziyaretcinin tarayicisindadir. API anahtarlarini veya kisisel yedekleri GitHub'a yuklemeyin.

## Arsivi yeniden uretme

`prepare-data.py` ve `prepare-hayirli.py` yalniz ham arsiv degistiginde kullanilir. Bu scriptlerde kaynak arsiv yollarini kendi ortaminiza gore ayarlayin; normal build bu scriptleri calistirmaz.

Ham Hayirli arsiviyle ek paragraf karsilastirmasi icin `HAYIRLI_ORIGINAL_ARCHIVE` degiskenini ham `archive.json.gz` dosyasina ayarlayabilirsiniz. Bu olmadan standart manifest, butunluk ve arama kontrolleri calisir.

Bu snapshot mevcut ChatGPT Sites yayininin `.git` gecmisini, yayin kimligini veya erisim bilgilerini icermez. Mevcut yayin bagimsiz olarak calismaya devam eder.
