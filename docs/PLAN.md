# Komponent Bilgi Testi — Plan

Son güncelleme: 2026-12-05 (Faz 3 yayında)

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
| K-11 | Tasarım: **B — Yarışma** (koyu kobalt zemin, 4 renkli cevap kutusu, puan, konfeti). Osman koyu temayı sevdiği için admin ekranları da koyu kobalt. Tasarım panosu: https://claude.ai/artifact/9dtctRjTFvVvbmmYS6MEX5 |
| K-12 | Hesaplar: herkes uygulamada kendi hesabını açar, **admin onaylayana kadar hiçbir şey göremez** (rol: pending → viewer / editor / admin). İlk açılan hesap otomatik admin olur. |
| K-13 | Fotoğraflar telefonda/PC'de yüklenmeden önce küçültülür (büyük: 1600 px, küçük: 400 px). Depo özeldir; fotoğraflar sadece giriş yapmış kullanıcılara süreli linkle gösterilir. |
| K-14 | Örnek veriler `DEMO-` ile başlar ve Ayarlar'dan tek tuşla silinir. |
| K-15 | Logo: INOAC Exterior Systems logosu (Osman ekledi), olduğu gibi beyaz bir plaka üzerinde; uygulama simgesi de bu logodan. E-posta onayı kapalı, yeni hesapları admin onaylıyor. |

## Fazlar
| Faz | İçerik | Durum / hedef |
|---|---|---|
| 0. Plan | Kapsam, teknoloji, fazlar | ✅ 2026-12-05 |
| 1. Tasarım | Görsel seçenekler, Osman seçer | ✅ 2026-12-05 — B |
| 2. Admin + veri girişi | Giriş, Admin/Editör rolleri, esnek veri modeli (varsayılan Program → Komponent), telefon + PC'den fotoğraflı giriş, örnek ürünler, online link | ✅ 2026-12-05 — yayında: https://obulutca.github.io/inoac-component-trainer/ |
| 3. Antrenman testi | Veriden otomatik soru üretimi, ilk soru tipleri, oyun ekranı | ✅ 2026-12-05 — yayında |
| 4. Admin ayarları | Yapı düzenleyici (seviye / alan / konu ekleme), benzer parçalar, doğrulama, Excel ile toplu yükleme | Gelecek hafta |
| 5. Sınav + raporlar | Kapalı gelir, ayarlardan açılır | Sonra |
| 6. Ekstralar | "Nereye takılır?", eşleştirme oyunu, rozetler, çoklu dil | Sonra |

## İlk soru tipleri (Faz 3) — yapıldı
- Bu programda hangisi var? (program → 4 fotoğraf)
- Bu hangi parça? (fotoğraf → 4 isim; aynı fotoğrafa sahip parçalar birlikte çıkmaz)
- Bu parçayı hangi program kullanıyor? (fotoğraf → 2-4 program)
- Doğru / Yanlış ("X, Y programına takılır.")
- Kaç adet?

Kurallar: sadece doğrulanmış (Verified) kayıtlar kullanılır. Yanlış şıklar önce benzer parçalardan seçilir
(aynı tip alanı, örn. iki klips). Puan: doğru cevap 100 + süre bonusu (en çok 50) + seri bonusu (en çok 50).
Başlangıç ekranında programlar, soru sayısı (5/10/20) ve soru süresi (kapalı/10/20/30 sn) seçilir.
Oyun tam ekran açılır (menü yok). Sonuç ekranı: yıldız, puan, en iyi seri, cihazdaki en iyi skor, yanlışların doğru cevapları.
Antrenman hiçbir şey kaydetmez (sınav/rapor kapalı).
