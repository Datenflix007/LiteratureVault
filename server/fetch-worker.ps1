# Läuft in einem eigenen Runspace, damit ein langsamer Archivserver die
# Oberfläche nicht anhält. Kennt nur, was ihm übergeben wird.
param($Context, [string]$Url, [string]$RequestUrl, [hashtable]$Headers, [string]$CachePath, $Rules, [int]$TimeoutSeconds = 60)

$ErrorActionPreference = 'Stop'
# Bibliotheken schützen sich mit Browserprüfungen (Anubis, mod_repudiator) vor
# automatischen Abrufen. Das wird gemeldet und nicht umgangen.
$botCheck = 'Die Bibliothek lässt gerade nur Browser zu und lehnt den automatischen Abruf ab.'

function Test-Rule {
    param([Uri]$Uri)
    if ($Uri.Scheme -ne 'https' -or -not $Uri.IsDefaultPort -or $Uri.UserInfo) { return $false }
    foreach ($rule in $Rules) {
        if ($Uri.Host -ieq $rule.host -and $Uri.AbsolutePath -cmatch $rule.path) { return $true }
    }
    return $false
}

function Send-Body {
    param([int]$Status, [byte[]]$Bytes, [string]$ContentType, [string]$Cache = 'miss')
    $Context.Response.StatusCode = $Status
    $Context.Response.ContentType = $ContentType
    $Context.Response.Headers.Add('X-Vault-Cache', $Cache)
    $Context.Response.ContentLength64 = $Bytes.Length
    $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    $Context.Response.Close()
}

function Send-Failure {
    param([int]$Status, [string]$Message, [int]$Upstream = 0, [string]$Code = '')
    $json = ConvertTo-Json -InputObject @{ error = $Message; upstreamStatus = $Upstream; code = $Code } -Compress
    Send-Body $Status ([Text.Encoding]::UTF8.GetBytes($json)) 'application/json; charset=utf-8'
}

try {
    if ($CachePath -and (Test-Path -LiteralPath $CachePath)) {
        Send-Body 200 ([IO.File]::ReadAllBytes($CachePath)) 'text/plain; charset=utf-8' 'hit'
        return
    }
    Add-Type -AssemblyName System.Net.Http -ErrorAction SilentlyContinue
    $handler = [System.Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $handler.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
    $client = [System.Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds($TimeoutSeconds)
    try {
        $target = [Uri]$RequestUrl
        $response = $null
        for ($hop = 0; $hop -lt 5; $hop++) {
            $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Get, $target)
            foreach ($name in $Headers.Keys) {
                # Schlüssel gehen nur an den Host, für den sie bestimmt sind.
                if ($name -match 'key' -and $target.Host -ine ([Uri]$RequestUrl).Host) { continue }
                [void]$request.Headers.TryAddWithoutValidation($name, "$($Headers[$name])")
            }
            $response = $client.SendAsync($request).GetAwaiter().GetResult()
            $status = [int]$response.StatusCode
            if ($status -lt 300 -or $status -ge 400 -or -not $response.Headers.Location) { break }
            $target = [Uri]::new($target, $response.Headers.Location)
            if ($target.AbsolutePath -match 'challenge') { Send-Failure 502 $botCheck $status 'bot-check'; return }
            if (-not (Test-Rule $target)) { Send-Failure 502 "Die Quelle leitet auf eine nicht freigegebene Adresse um ($($target.Host))." $status; return }
        }
        $status = [int]$response.StatusCode
        if ($status -ne 200) {
            $hint = switch ($status) { 401 { 'Der API-Schlüssel wurde abgelehnt.' } 403 { 'Die Quelle verweigert den Zugriff.' } 404 { 'Die Adresse gibt es dort nicht.' } 429 { 'Die Quelle meldet zu viele Anfragen. Bitte kurz warten.' } default { 'Die Quelle hat nicht wie erwartet geantwortet.' } }
            Send-Failure 502 "$hint (HTTP $status, $($target.Host))" $status
            return
        }
        $bytes = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
        $charset = ''
        if ($response.Content.Headers.ContentType) { $charset = "$($response.Content.Headers.ContentType.CharSet)".Trim().Trim('"') }
        if ($charset -and $charset -ine 'utf-8') {
            try { $bytes = [Text.Encoding]::UTF8.GetBytes([Text.Encoding]::GetEncoding($charset).GetString($bytes)) } catch { }
        }
        $head = [Text.Encoding]::UTF8.GetString($bytes, 0, [math]::Min($bytes.Length, 4000))
        if ($head -match 'anubis_challenge|not a bot!|rep-pow-challenge') { Send-Failure 502 $botCheck $status 'bot-check'; return }
        if ($CachePath) {
            try {
                $folder = Split-Path -Parent $CachePath
                if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder -Force | Out-Null }
                $temporary = "$CachePath.$([guid]::NewGuid().ToString('N')).tmp"
                [IO.File]::WriteAllBytes($temporary, $bytes)
                Move-Item -LiteralPath $temporary -Destination $CachePath -Force
            } catch { }
        }
        Send-Body 200 $bytes 'text/plain; charset=utf-8'
    } finally {
        $client.Dispose(); $handler.Dispose()
    }
} catch {
    $inner = $_.Exception
    while ($inner.InnerException) { $inner = $inner.InnerException }
    $message = if ($inner -is [System.Threading.Tasks.TaskCanceledException] -or $inner -is [TimeoutException]) { 'Die Quelle hat nicht rechtzeitig geantwortet.' } else { "Die Quelle ist nicht erreichbar: $($inner.Message)" }
    try { Send-Failure 504 $message } catch { try { $Context.Response.Abort() } catch { } }
}
