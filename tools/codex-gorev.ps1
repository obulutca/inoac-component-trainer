# Codex'e bir gorev verir (Claude kullanir; Fransizca ve YouTube Playable projelerindeki duzenin kopyasi).
# Ornek: .\tools\codex-gorev.ps1 -PromptFile tools\gorevler\C1-kamera.txt -Tip kod
#
# Gorev tipleri (model + effort; YouTube projesinde olculerek secildi):
#   basit          gpt-6-luna     low     dosya duzenleme, bicim donusturme, ceviri, toplu yeniden adlandirma
#   arastirma      gpt-6.2-sol    medium  web arastirmasi (web aramasi otomatik acik)
#   kod            gpt-6.2-sol    medium  net bir tariften kod/taslak yazma
#   zor-kod        gpt-6.2-sol    high    hata ayiklama, karmasik mantik
#   uzman          gpt-6.2-astra  high    yalniz Sol'un basaramadigi isler (nadiren)
#   gorsel         gpt-6.2-sol    low     gorsel uretimi
#   gorsel-kontrol gpt-6.1-terra  low     ekran goruntusu / gorsel inceleme (ikinci goz)
#
# Limit korumasi: 5 saatlik >= %85 veya haftalik >= %90 ise gorev baslamaz (-Force ile asilir).
# 5 saatlik >= %60 veya haftalik tempodan 15 puan hizliysa bir kademe ucuzlatir
# (5 saatlik pencerenin sifirlanmasina 2 saatten az kaldiysa %60 kurali uygulanmaz).
# Gizlilik: gorev metni .env veya sirlari anarsa gorev baslamaz (AGENTS.md). Sirket verisi (parca fotograflari,
# program listeleri, veritabani) Codex'e gitmez; Codex yalniz koda bakar (kod zaten acik GitHub deposunda).
# Her gorev tools\gorevler\kullanim-gunlugu.csv'ye bir satir yazar (once/sonra kullanim).
param(
  [Parameter(Mandatory = $true)][string]$PromptFile,
  [Parameter(Mandatory = $true)]
  [ValidateSet("basit", "arastirma", "kod", "zor-kod", "uzman", "gorsel", "gorsel-kontrol")][string]$Tip,
  [string]$OutFile,
  [switch]$Web,
  [switch]$Network,
  [switch]$Force,
  [string]$Model,   # modeli elle sec (ornek: gpt-6.3-astra; 13 Ara 2026'dan beri Codex'te calisiyor); verilirse ucuzlatma yapilmaz
  [string]$WorkDir = "C:\Inaoc Test"
)
$repo = Split-Path $PSScriptRoot -Parent
if (-not [IO.Path]::IsPathRooted($WorkDir)) { $WorkDir = Join-Path $repo $WorkDir }
$profiles = @{
  "basit"          = @{ Model = "gpt-6-luna";    Effort = "low" }
  "arastirma"      = @{ Model = "gpt-6.2-sol";   Effort = "medium" }
  "kod"            = @{ Model = "gpt-6.2-sol";   Effort = "medium" }
  "zor-kod"        = @{ Model = "gpt-6.2-sol";   Effort = "high" }
  "uzman"          = @{ Model = "gpt-6.2-astra"; Effort = "high" }
  "gorsel"         = @{ Model = "gpt-6.2-sol";   Effort = "low" }
  "gorsel-kontrol" = @{ Model = "gpt-6.1-terra"; Effort = "low" }
}
$model = $profiles[$Tip].Model
$effort = $profiles[$Tip].Effort
$manual = [bool]$Model
if ($manual) { $model = $Model }
if ($Tip -eq "arastirma") { $Web = $true }

# --- Gizlilik korumasi ---
$prompt = Get-Content $PromptFile -Raw -Encoding UTF8
$gizli = '\.env|service_role|supabase[\\/]\.temp|SUPABASE_.*KEY'
if ($prompt -match $gizli) {
  "DURDURULDU: gorev metni gizli bir yeri aniyor ($($Matches[0])). Codex bunlari okumaz (AGENTS.md)."
  exit 3
}

# --- Limit korumasi ---
$u = & (Join-Path $PSScriptRoot "codex-kullanim.ps1") -Object
if ($u) {
  if (-not $Force -and ($u.Used5h -ge 85 -or $u.UsedWeek -ge 90)) {
    "DURDURULDU: Codex limiti dolmak uzere (5s %$($u.Used5h), haftalik %$($u.UsedWeek)). Sifirlanmayi bekle veya -Force kullan."
    exit 2
  }
  $resetSoon = $false
  if ($u.Reset5h) { $resetSoon = (([DateTimeOffset]::FromUnixTimeSeconds([int64]$u.Reset5h) - [DateTimeOffset]::Now).TotalMinutes -lt 120) }
  if (-not $manual -and (($u.Used5h -ge 60 -and -not $resetSoon) -or $u.UsedWeek -gt $u.WeekElapsed + 15)) {
    $old = "$model/$effort"
    if ($model -eq "gpt-6.2-astra") { $model = "gpt-6.2-sol" }
    $effort = @{ "high" = "medium"; "medium" = "low"; "low" = "low" }[$effort]
    "UCUZLATILDI: $old -> $model/$effort (5s %$($u.Used5h), haftalik %$($u.UsedWeek), hafta %$($u.WeekElapsed) gecti)"
  }
}

$pkg = Get-AppxPackage OpenAI.Codex
if (-not $pkg) { throw "Codex uygulamasi bulunamadi." }
$codex = Join-Path $pkg.InstallLocation "app\resources\codex.exe"

$a = @("exec", "-C", $WorkDir, "--skip-git-repo-check", "-s", "workspace-write",
       "-m", $model, "-c", "model_reasoning_effort=`"$effort`"")
if ($Web)     { $a += @("-c", 'web_search="live"') }
if ($Network) { $a += @("-c", "sandbox_workspace_write.network_access=true") }
if ($OutFile) { $a += @("-o", $OutFile) }
$a += "-"

"Gorev: $Tip -> $model / $effort (klasor: $WorkDir)"
$t0 = Get-Date
$prompt | & $codex @a
$exit = $LASTEXITCODE
"exit: $exit"
& (Join-Path $PSScriptRoot "codex-kullanim.ps1")

# --- Kullanim gunlugu ---
$s = & (Join-Path $PSScriptRoot "codex-kullanim.ps1") -Object
$log = Join-Path $PSScriptRoot "gorevler\kullanim-gunlugu.csv"
if (-not (Test-Path $log)) { "tarih;gorev;tip;model;5s_once;5s_sonra;hafta_once;hafta_sonra;dk;exit" | Set-Content $log -Encoding UTF8 }
$dk = [Math]::Round(((Get-Date) - $t0).TotalMinutes, 1)
"{0};{1};{2};{3};{4};{5};{6};{7};{8};{9}" -f $t0.ToString("yyyy-MM-dd HH:mm"), (Split-Path $PromptFile -Leaf), $Tip, "$model/$effort",
  $u.Used5h, $s.Used5h, $u.UsedWeek, $s.UsedWeek, $dk, $exit | Add-Content $log -Encoding UTF8
