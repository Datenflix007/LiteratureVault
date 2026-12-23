$ErrorActionPreference = 'Stop'
# Prüft die Freigabeliste des Archivabrufs und das Speichern der Projektdokumente.
$ScriptDir = Split-Path -Parent $PSScriptRoot
$root = Join-Path ([IO.Path]::GetTempPath()) ("vault-test-" + [guid]::NewGuid().ToString('N'))
function Get-ProjectsRootPath { return $root }
function Get-ProjectStore { return [PSCustomObject]@{ projects = @([PSCustomObject]@{ id = 'a' * 32 }) } }
. (Join-Path (Join-Path $ScriptDir 'server') 'vault-extensions.ps1')
foreach ($url in @('https://services.dnb.de/sru/dnb?query=x', 'https://digi.ub.uni-heidelberg.de/diglit/kunstwart1')) { if (-not (Find-FetchRule $url)) { throw "Sollte erlaubt sein: $url" } }
foreach ($url in @('http://services.dnb.de/sru/dnb', 'https://services.dnb.de.example.org/sru/dnb', 'https://services.dnb.de@example.org/sru/dnb', 'https://services.dnb.de:8443/sru/dnb', 'https://raw.githubusercontent.com/anderes/repo/main/x', 'https://127.0.0.1/', 'file:///etc/passwd', '')) { if (Find-FetchRule $url) { throw "Darf nicht erlaubt sein: $url" } }
try {
    $folder = Get-VaultDocumentFolder ('a' * 32)
    foreach ($scope in @('..', ('b' * 32))) { $failed = $false; try { Get-VaultDocumentFolder $scope | Out-Null } catch { $failed = $true }; if (-not $failed) { throw "Bereich '$scope' hätte abgelehnt werden müssen." } }
    Write-VaultDocument $folder 'text' '{"a":"Müßig 1"}'
    Write-VaultDocument $folder 'text' '{"a":"2"}'
    Write-VaultDocument $folder 'text' '{"a":"3"}'
    if ((Read-VaultDocument (Join-Path $folder 'text.json')).raw -ne '{"a":"3"}') { throw 'Der letzte Stand fehlt.' }
    $versions = @(Get-ChildItem -LiteralPath $folder -Filter '*.fassung')
    if ($versions.Count -ne 1) { throw "Es sollte genau eine Fassung zurückliegen, nicht $($versions.Count)." }
    if ((Read-VaultDocument $versions[0].FullName).raw -ne '{"a":"Müßig 1"}') { throw 'Die frühere Fassung ist beschädigt.' }
} finally { if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force } }
Write-Output '[OK] Archivabruf ist auf freigegebene Adressen begrenzt, Dokumente und Fassungen werden sicher gespeichert.'
