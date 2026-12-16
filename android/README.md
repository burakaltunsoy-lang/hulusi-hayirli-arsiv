# Android APK — 3.2.1

Son web uygulamasını iki arşiviyle birlikte Android içinde çalıştırır. 2.960 Hulusi ve 225 Hayırlı belgesinin tam metinleri, alıntı araması ve isteğe bağlı ek anlam modeli APK içindedir. Varsayılan NLP araması internet, API veya model indirmesi istemez.

Android 8.0+ ve güncel Android System WebView gerekir. Eski WebView sürümünde uygulama eksik özelliği bildirir. Tüm donanım mimarilerinde aynı APK kullanılır; native JNI kütüphanesi içermez.

- Yerel okuma Android TextToSpeech ile çalışır; telefonda kurulu çevrimdışı Türkçe ses gerektirir. Duraklat/devam son bildirilen kelime konumundan sürer. Yerel ses kalitesi telefondaki ses motoruna bağlıdır.
- Bulut yorumu, doğal bulut sesi ve canlı sesli asistan önceki web sürümündeki gibi ziyaretçinin API anahtarını ve internetini kullanır. APK'ya ortak anahtar eklenmez.
- Mikrofon yalnız canlı asistan istenince izin ister. Arka plana geçince canlı bağlantı ve okuma duraklatılır.
- Canlı asistan ekranı kendi içinde kayar; metin okuma çubuğu bu ekranda gizlenir, diğer ekranlarda geri gelir. Dar telefonlarda menü iki sütun halinde gösterilir.
- Android mikrofon girişi WebView getUserMedia yerine AudioRecord kullanır. Desteklenen örnekleme hızı/ses kaynağı denenir ve PCM16 mono 24 kHz akışı üretilir. Başlatma, durdurma ve arka plan geçişleri aynı oturuma bağlanır.
- Android geri düğmesi önce uygulama içindeki gezinme geçmişinde geri döner.
- Kişisel JSON yedeği Android dosya seçicisiyle kaydedilir/alınır. Depolama için geniş erişim izni istenmez.
- APK güncellemelerinde aynı paket ve imza korunmalıdır. Eski native 2.0 uygulamasının özel kayıtları silinmez; eski native geçmiş/favoriler yeni WebView arayüzüne otomatik taşınmaz.
- Web ve APK arşivleri birbirinden bağımsız dağıtılır. Android arşiv güncellemesi yeni APK yüklenerek yapılır.

## Kaynaktan derleme

Önce kök dizinde `npm ci`. Node.js 22.16+, JDK 17+ ve Android SDK build-tools 35 / platform 35 gerekir. JDK yerine JRE ve `--ecj /path/to/ecj.jar` ile Eclipse Java derleyicisi kullanılabilir. Gizli imzalama dosyalarını repo dışında saklayın.

```sh
python3 android/scripts/build_apk.py \
  --build-tools /path/to/android-sdk/build-tools/35.0.0 \
  --android-jar /path/to/android-sdk/platforms/android-35/android.jar \
  --keystore /private/archive-signing.p12 \
  --password-file /private/signing-password.txt \
  --alias hulusi \
  --output /path/to/Arsivler-3.2.apk \
  --previous-apk /path/to/previous.apk
```

`--previous-apk` imza uyumluluğunu kontrol eder. Aynı kullanıcıya güncelleme dağıtılırken bu kontrolü kullanın. Özel anahtar kaybolursa aynı uygulamaya imzalı güncelleme yapılamaz.

Betik ortak web sürümünü yeniden derler, HTTPS yerel asset origin için paketler, Java kaynaklarını DEX'e çevirir, APK'yı imzalar ve imzalı APK içindeki tüm arşiv asset'lerinin hash/boyutunu doğrular. `.json` doğrulama raporu ve `.sha256` dosyası üretir.

## Kontrol

```sh
npm test
node --test android/tests/*.test.mjs
```

İsteğe bağlı mobil tarayıcı akış kontrolü için Playwright kurulumunu `PLAYWRIGHT_MODULE` ile gösterip `node android/tests/browser-smoke.mjs` çalıştırın. Bu kontrol yalnız APK için hazırlanmış yerel dosyaları sunar; iki arşiv, tam metin, Android adaptörünün duraklat/devam akışı, yedek ve dış ağ isteği kontrolünü yapar. Native Android adaptörü bu tarayıcı testinde taklit edilir.

`node android/tests/live-layout.mjs` küçük ekran/büyük yazı yerleşimini ve taklit edilmiş canlı API/native mikrofonla başlatma, kapatma, yeniden başlatma ve arka plan akışlarını kontrol eder. Ücretli API'ye bağlanmaz; fiziksel Android mikrofon testi yerine geçmez.

Fiziksel cihazda kurulum, uçak modunda ilk açılış/arama, iki arşiv arasında geçiş, Türkçe TTS, duraklat/devam, geri düğmesi ve mikrofon izinleri ayrıca denenmelidir. APK imza doğrulaması ve masaüstü tarayıcı kontrolleri, gerçek Android cihaz testi yerine geçmez.
