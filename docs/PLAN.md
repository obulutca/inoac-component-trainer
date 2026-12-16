# Komponent Bilgi Testi — Plan

Son güncelleme: 2026-12-05 (Faz 5 yayında)

## Amaç
Spoiler programlarında hangi komponentin (stud, clip, retainer…) kullanıldığını operatörlere
oyun gibi soran bir web uygulaması. Yeni yılda gelecek programlarda parçalar karışmasın diye.
Telefonda ve PC'de aynı link çalışır.

## Kararlar
| # | Karar |
|---|---|
| K-01 | Veri girişi hem telefondan hem PC'den yapılır. Telefonda kamera ile fotoğraf çekilip yüklenir. |
| K-02 | Varsayılan yapı: **Program → Komponent** (bağlantıda **adet**). Komponentin adı boş olabilir (fotoğraf / parça no ile tanınır). |
| K-03 | Yapı adminden değiştirilebilir: yeni seviye (örn. Müşteri, Alt montaj), yeni alan, yeni konu eklenebilir. Bu yüzden veri modeli ilk günden esnek kurulur; varsayılan ayar Program → Komponent'tir. |
| K-04 | Test varsayılan olarak sadece **Antrenman** modunda. **Sınav** modu altyapısı kurulur ama kapalıdır; admin ayarlardan açar. |
| K-05 | **Raporlar** (yetkinlik matrisi, en çok karıştırılan parçalar, Excel) kurulur ama kapalıdır; admin ayarlardan açar. |
| K-06 | Operatörler sisteme giriş yapmaz. Biz testi açıp önlerine koyarız. Sınav/rapor açılırsa testin başında operatör adı / sicil no sorulur. |
| K-07 | Önce Osman'ın kişisel demo sistemi olarak online çalışır (SWC gibi). Onay gelirse şirkete taşınır. |
| K-08 | Teknoloji Claude'un kararı: React + TypeScript + Tailwind (telefona yüklenebilir web uygulaması), Supabase (veritabanı, giriş, fotoğraf deposu), kod kişisel GitHub'da. |
| K-09 | Sisteme sadece şifreyle girilir; herkese açık demo linki yok (parça fotoğrafları gizli olabilir). |
| K-10 | Ekran yazıları İngilizce (operatörler için). Osman ile konuşma Türkçe. |
| K-11 | Tasarım: **B — Yarışma** (koyu kobalt zemin, 4 renkli cevap kutusu, konfeti). Osman koyu temayı sevdiği için admin ekranları da koyu kobalt. Tasarım panosu: https://claude.ai/artifact/9dtctRjTFvVvbmmYS6MEX5 |
| K-12 | Hesaplar: herkes uygulamada kendi hesabını açar, **admin onaylayana kadar hiçbir şey göremez** (rol: pending → viewer / editor / admin). İlk açılan hesap otomatik admin olur. |
| K-13 | Fotoğraflar telefonda/PC'de yüklenmeden önce küçültülür (büyük: 1600 px, küçük: 400 px). Depo özeldir; fotoğraflar sadece giriş yapmış kullanıcılara süreli linkle gösterilir. |
| K-14 | Örnek veriler `DEMO-` ile başlar ve Ayarlar'dan tek tuşla silinir. |
| K-15 | Logo: INOAC Exterior Systems logosu (Osman ekledi), olduğu gibi beyaz bir plaka üzerinde; uygulama simgesi de bu logodan. E-posta onayı kapalı, yeni hesapları admin onaylıyor. |
| K-16 | Antrenmanda **puan gösterilmez** (Osman: "gerek yok"). Sadece doğru/yanlış, seri ve sonda "10'da 8 doğru" + yıldız. |
| K-17 | Excel yükleme için dış paket kullanılmaz (tedarik zinciri riski); .xlsx tarayıcının kendi araçlarıyla okunur. |
| K-18 | Her kayıtta **ad zorunlu ve aynı türde tek**; kod / parça numarası isteğe bağlı. Ekranlar adı büyük, kodu küçük gösterir. Müşteri → program bağlantısı var. (2026-12-10) |
| K-19 | Veri girişi Excel ile: uygulama kendi yapısından bir .xlsx üretir (Start here, her tür için bir sayfa, "Components per program"; açılır listeler, Check sütunu, ilk sayfada durum). Yüklerken önizleme; sorunlu satırlar atlanır, boş hücre hiçbir şeyi silmez, satır silmek kayıt silmez. Yeni sütun / yeni seçenek Excel'den eklenebilir (sadece admin). Fotoğraflar Excel'de değil, içe aktardıktan sonra uygulamada. (2026-12-10) |
| K-20 | Uygulamanın kendi kamerası: her fotoğraf 4:3 ve dik, ortada kılavuz. Galeri/PC fotoğrafları 4:3 kırpma ekranından geçer. Listelerde "Take photos" turu fotoğrafı eksik kayıtları sırayla gezer. (2026-12-10) |
| K-21 | Codex (Osman'ın ChatGPT Plus'ı) yardımcı olarak kullanılır: `tools\codex-gorev.ps1`, kurallar `AGENTS.md`. Claude karar verir ve kontrol eder; Codex'e sadece kod gider, şirket verisi gitmez. (2026-12-10) |

### K-22 · Sorularda adlar (2026-12-15)
Her kayıt türünde adlar varsayılan olarak görünür. Gizlenirse operatör yalnızca fotoğrafı görür. Fotoğrafsız kayıtlar sorulmaz.
Ofis ve Excel için benzersiz adlar korunur. Örneğin “White Clip - 910B” adı kayıtlarda ve raporlarda kalır.

### K-23 · Sonuç raporu PDF dosyası (2026-12-16)
Uygulama her A4 sayfasını görsel olarak çizer ve ek paket kullanmadan PDF dosyasına dönüştürür.
Telefonda dosya paylaşılır veya indirilir. Geniş ekranlarda yazdırma ikinci seçenek olarak kalır.

### K-24 · Sonuç imzaları (2026-12-16)
Operatör ve eğitmen imzaları ad ve tarihle birlikte sonuçta saklanır. Yalnızca yöneticiler erişebilir.
İmza düzenlenmez. Değiştirmek için önce kaldırılır, sonra yeniden imzalanır.

## Fazlar
| Faz | İçerik | Durum / hedef |
|---|---|---|
| 0. Plan | Kapsam, teknoloji, fazlar | ✅ 2026-12-05 |
| 1. Tasarım | Görsel seçenekler, Osman seçer | ✅ 2026-12-05 — B |
| 2. Admin + veri girişi | Giriş, Admin/Editör rolleri, esnek veri modeli (varsayılan Program → Komponent), telefon + PC'den fotoğraflı giriş, örnek ürünler, online link | ✅ 2026-12-05 — yayında: https://obulutca.github.io/inoac-component-trainer/ |
| 3. Antrenman testi | Veriden otomatik soru üretimi, ilk soru tipleri, oyun ekranı | ✅ 2026-12-05 — yayında |
| 4. Admin ayarları | Yapı düzenleyici (seviye / alan / konu ekleme), benzer parçalar, doğrulama, Excel ile toplu yükleme | ✅ 2026-12-05 — yayında |
| 5. Sınav + raporlar | Kapalı gelir, ayarlardan açılır | ✅ 2026-12-05 — yayında (kapalı) |
| 6. Ekstralar | "Nereye takılır?", eşleştirme oyunu, rozetler, çoklu dil | Sonra |

## İlk soru tipleri (Faz 3) — yapıldı
- Bu programda hangisi var? (program → 4 fotoğraf)
- Bu hangi parça? (fotoğraf → 4 isim; aynı fotoğrafa sahip parçalar birlikte çıkmaz)
- Bu parçayı hangi program kullanıyor? (fotoğraf → 2-4 program)
- Doğru / Yanlış ("X, Y programına takılır.")
- Kaç adet?

Kurallar: sadece doğrulanmış (Verified) kayıtlar kullanılır. Yanlış şıklar önce benzer parçalardan seçilir
(önce "Looks like" ile eşlenmiş parçalar, sonra aynı tip alanı, örn. iki klips). Yanlışlıkla benzer parça
seçilirse "Careful: …" ipucu gösterilir.
Başlangıç ekranında programlar, soru sayısı (5/10/20) ve soru süresi (kapalı/10/20/30 sn) seçilir.
Oyun tam ekran açılır (menü yok). Puan yok (K-16). Sonuç ekranı: kaçta kaç doğru, yıldız, en iyi seri, yanlışların doğru cevapları.
Antrenman hiçbir şey kaydetmez (sınav/rapor kapalı).

## Faz 4 — yapıldı
- **Check** (sadece admin): editörlerin eklediği/değiştirdiği kayıtlar burada bekler; tek tek veya toplu doğrulanır. Menüde bekleyen sayısı görünür.
- **Looks like**: her kayıt sayfasında birbirine benzeyen parçalar eşlenir ve "nasıl ayırt edilir" ipucu yazılır.
- **Import** (editör + admin): Excel (.xlsx) veya CSV yüklenir ya da Excel'den kopyalanıp yapıştırılır. Bir satır = bir program + bir parça + adet.
  Sütun adları esnek (Program, Part No, Qty, Description…). Önce önizleme: yeni program/parça/bağlantı, adet değişikliği, atlanan satırlar.
  Ya hepsi girer ya hiçbiri. Varsayılan: var olan kayıtlar değişmez; yeni kayıtlar Check'te bekler. Şablon ve mevcut veri CSV olarak indirilebilir.
- **Yapı düzenleyici** (Ayarlar): yeni kayıt türü (örn. Fixture), yeni alan (metin / sayı / seçim listesi / evet-hayır), sıralama, silme;
  türler arası bağlantı (adetli/adetsiz). İçinde kayıt olan tür silinemez.

## Faz 5 — yapıldı (ikisi de kapalı gelir; Ayarlar > Modes'tan açılır)
- **Exam**: amir operatörün adını (ve varsa sicil no) yazar, programları/soru sayısını (10/20/30)/süreyi seçer, ekranı verir.
  Sınavda doğru/yanlış gösterilmez, titreşim yok, cevaptan sonra kendiliğinden sonraki soruya geçer. Sonda: Geçti / Geçmedi,
  kaçta kaç, yanlışların doğruları. Sonuç otomatik kaydedilir (bağlantı koparsa "Try again"). Geçme notu Ayarlar'da (varsayılan %80).
- **Reports** (sadece admin): yetkinlik matrisi (operatör × program, % doğru, renkli), en çok karıştırılan parçalar
  ("Mark as look-alikes" ile tek tıkla benzer parça eşi), en zor parçalar, tüm sonuçlar (detay + silme), operatör adı/sicil düzeltme.
  Excel için CSV: sonuçlar, her cevap, matris.
- Raporlar açıkken antrenmanda da operatör adı sorulur (isteğe bağlı); yazılırsa tur kaydedilir.
- Operatörler giriş yapmaz (K-06). Sonuçları sadece admin görür; kaydetme veritabanında tek bir fonksiyonla yapılır
  ve sınav/rapor kapalıysa kayıt reddedilir.
