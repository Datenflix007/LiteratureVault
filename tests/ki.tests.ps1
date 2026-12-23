$ErrorActionPreference = 'Stop'
# Prüft, dass Schlüssel nur an den eigenen Anbieter gehen und Adressen begrenzt sind.
$ScriptDir = Split-Path -Parent $PSScriptRoot
$script:env0 = [ordered]@{}
function Import-EnvFile { $copy = [ordered]@{}; foreach ($k in $script:env0.Keys) { $copy[$k] = $script:env0[$k] }; return $copy }
function Save-EnvFile { param([hashtable]$Values) $script:env0 = [ordered]@{}; foreach ($k in $Values.Keys) { $script:env0[$k] = $Values[$k] } }
function Get-BodyValue { param($Body, [string]$Name, $Default = '') $p = $Body.PSObject.Properties[$Name]; if ($p) { return $p.Value }; return $Default }
function Test-BodyProperty { param($Body, [string]$Name) return [bool]$Body.PSObject.Properties[$Name] }
. (Join-Path (Join-Path $ScriptDir 'server') 'vault-extensions.ps1')
function Assert { param($Ok, [string]$Message) if (-not $Ok) { throw $Message } }

$s = Get-AiSettings
Assert (-not $s.ready -and $s.providers.Count -eq 6) 'Ohne Einrichtung darf nichts bereit sein.'
$s = Set-AiSettings ([PSCustomObject]@{ provider = 'anthropic'; key = "sk-geheim`nGITHUB_TOKEN=x"; model = 'm1' })
Assert ($s.ready) 'Claude sollte bereit sein.'
Assert (-not ((ConvertTo-Json $s -Depth 5) -match 'geheim')) 'Der Schlüssel darf den Server nicht verlassen.'
Assert ($env0['ANTHROPIC_API_KEY'] -notmatch "`n") 'Zeilenumbruch im Schlüssel.'
$plan = New-AiPlan 'answer' ([PSCustomObject]@{ system = 'S'; prompt = 'Fräge'; url = 'https://boese.example' })
Assert ($plan.url -eq 'https://api.anthropic.com/v1/messages' -and $plan.headers['x-api-key'] -and -not $plan.headers['Authorization']) 'Falsches Ziel für Claude.'
$body = $plan.body | ConvertFrom-Json
Assert ($body.model -eq 'm1' -and $body.max_tokens -gt 0 -and @($body.messages).Count -eq 1 -and $body.messages[0].content -eq 'Fräge') 'Falsche Anfrage an Claude.'
$s = Set-AiSettings ([PSCustomObject]@{ provider = 'mistral' })
Assert (-not $s.ready -and $s.model -eq '') 'Nach dem Wechsel darf kein altes Modell gelten.'
$failed = $false; try { New-AiPlan 'models' $null | Out-Null } catch { $failed = $true }; Assert $failed 'Ohne Schlüssel darf nichts gesendet werden.'
foreach ($bad in @('http://example.org/v1', 'ftp://127.0.0.1', 'https://a:b@example.org', 'http://127.0.0.1.example.org/v1', 'http://10.evil.example/v1')) { $failed = $false; try { Get-AiAddress $bad | Out-Null } catch { $failed = $true }; Assert $failed "Adresse sollte abgelehnt werden: $bad" }
foreach ($good in @('http://127.0.0.1:1234/v1/', 'http://192.168.0.5:11434', 'https://example.org/v1')) { Get-AiAddress $good | Out-Null }
Set-AiSettings ([PSCustomObject]@{ provider = 'eigener'; url = 'https://eins.example/v1'; key = 'k1'; model = 'm' }) | Out-Null
Set-AiSettings ([PSCustomObject]@{ provider = 'eigener'; url = 'https://zwei.example/v1' }) | Out-Null
Assert (-not $env0['AI_API_KEY']) 'Der Schlüssel des alten Hosts darf nicht an den neuen gehen.'
$plan = New-AiPlan 'models' $null
Assert ($plan.url -eq 'https://zwei.example/v1/models' -and -not $plan.headers['Authorization']) 'Falsche Modellabfrage.'
Write-Output '[OK] Sprachmodelle: feste Ziele, Schlüssel bleiben beim Anbieter, Adressen sind begrenzt.'
