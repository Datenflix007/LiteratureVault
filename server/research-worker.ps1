# Fragt die Kataloge des Servers in einem eigenen Runspace ab. Vorher hielt jede
# Suche den ganzen lokalen Server an, solange ein Katalog auf sich warten ließ.
param($Context, $Request, $Project, [string]$ScriptDir, [hashtable]$Functions, $CacheLock)

$ErrorActionPreference = 'Stop'
try {
    Set-Location -LiteralPath $ScriptDir
    if (-not (Get-Command Invoke-ResearchSearch -ErrorAction SilentlyContinue)) {
        foreach ($name in $Functions.Keys) { Set-Item -Path "function:global:$name" -Value ([scriptblock]::Create($Functions[$name])) }
        . (Join-Path (Join-Path $ScriptDir 'search') 'search-service.ps1')
        # Mehrere Suchen schreiben denselben Zwischenspeicher: nacheinander und ohne fremde Einträge zu verlieren.
        function global:Save-ResearchCache {
            param($Cache)
            $taken = $false
            try {
                [System.Threading.Monitor]::Enter($global:ResearchCacheLock, [ref]$taken)
                $path = Get-ResearchCachePath
                $entries = @($Cache.entries)
                if (Test-Path -LiteralPath $path) {
                    try {
                        $known = @($entries | ForEach-Object { $_.key })
                        $entries += @((Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json).entries | Where-Object { $_.key -notin $known })
                    } catch { }
                }
                $keep = [PSCustomObject]@{ version = 1; entries = @($entries | Sort-Object createdAt -Descending | Select-Object -First 40) }
                $temporary = "$path.$([guid]::NewGuid().ToString('N')).tmp"
                [IO.File]::WriteAllText($temporary, (ConvertTo-Json -InputObject $keep -Depth 20), [Text.UTF8Encoding]::new($false))
                Move-Item -LiteralPath $temporary -Destination $path -Force
            } catch { } finally { if ($taken) { [System.Threading.Monitor]::Exit($global:ResearchCacheLock) } }
        }
    }
    $global:ResearchCacheLock = $CacheLock
    $status = 200
    $json = ConvertTo-Json -InputObject (Invoke-ResearchSearch $Request $Project) -Depth 20
} catch {
    $status = 500
    $json = ConvertTo-Json -InputObject @{ error = "$($_.Exception.Message)" } -Compress
}
try {
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $Context.Response.StatusCode = $status
    $Context.Response.ContentType = 'application/json; charset=utf-8'
    $Context.Response.ContentLength64 = $bytes.Length
    $Context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $Context.Response.Close()
} catch { try { $Context.Response.Abort() } catch { } }
