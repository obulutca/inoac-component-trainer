# Codex (ChatGPT Plus) kullanim durumunu gosterir.
# Veri, en son Codex oturumunun kaydindaki rate_limits bilgisidir (canli degil, son calistirma anindaki deger).
# -Object: metin yerine nesne dondurur (codex-gorev.ps1 limit korumasi icin kullanir).
param([switch]$Object)

# Not: Windows, acik kalan dosyalarda LastWriteTime'i gec gunceller; bu yuzden son 10 dosyanin
# her birindeki en son olcumu okuyup icerideki zaman damgasi en yeni olani seciyoruz.
$files = Get-ChildItem "$env:USERPROFILE\.codex\sessions" -Recurse -Filter *.jsonl |
  Sort-Object CreationTime -Descending | Select-Object -First 10
$j = $null
foreach ($file in $files) {
  $m = Select-String -Path $file.FullName -Pattern '"rate_limits":\{"limit_id"' | Select-Object -Last 1
  if (-not $m) { continue }
  $cand = $m.Line | ConvertFrom-Json
  if (-not $j -or [string]$cand.timestamp -gt [string]$j.timestamp) { $j = $cand }
}
if (-not $j) { if ($Object) { return $null }; "Kullanim bilgisi bulunamadi."; exit 1 }

$rl = $j.payload.rate_limits
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
# Haftalik pencerenin ne kadari gecti? (ideal tempo: kullanim % <= gecen sure %)
$wkElapsed = 100
if ($rl.secondary.resets_at -and $rl.secondary.window_minutes) {
  $left = [double]$rl.secondary.resets_at - $now
  $wkElapsed = [Math]::Round(100 * (1 - $left / ($rl.secondary.window_minutes * 60)))
  if ($wkElapsed -lt 0) { $wkElapsed = 0 }; if ($wkElapsed -gt 100) { $wkElapsed = 100 }
}
$info = [pscustomobject]@{
  Measured   = $j.timestamp
  Plan       = $rl.plan_type
  Used5h     = [double]$rl.primary.used_percent
  Reset5h    = $rl.primary.resets_at
  UsedWeek   = [double]$rl.secondary.used_percent
  ResetWeek  = $rl.secondary.resets_at
  WeekElapsed = $wkElapsed
  Reached    = $rl.rate_limit_reached_type
}
# Pencere sifirlandiysa eski olcum gecersizdir
if ($info.Reset5h -and $info.Reset5h -lt $now) { $info.Used5h = 0 }
if ($info.ResetWeek -and $info.ResetWeek -lt $now) { $info.UsedWeek = 0; $info.WeekElapsed = 0 }
if ($Object) { return $info }

function Format-Reset($epoch) {
  if (-not $epoch) { return "?" }
  ([DateTimeOffset]::FromUnixTimeSeconds([int64]$epoch)).LocalDateTime.ToString("dd.MM HH:mm")
}
"Codex kullanimi (plan: $($info.Plan), olcum: $($info.Measured))"
"  5 saatlik pencere : %{0} kullanildi, sifirlanma {1}" -f $info.Used5h, (Format-Reset $info.Reset5h)
"  Haftalik pencere  : %{0} kullanildi, sifirlanma {1} (haftanin %{2}'i gecti)" -f $info.UsedWeek, (Format-Reset $info.ResetWeek), $info.WeekElapsed
if ($info.UsedWeek -gt $info.WeekElapsed + 15) { "  UYARI: haftalik tuketim tempodan hizli" }
if ($info.Reached) { "  UYARI: limit doldu ($($info.Reached))" }
