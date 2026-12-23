# Fragt ein Sprachmodell in einem eigenen Runspace. Schlüssel kommen nur vom
# Server und stehen weder in Antworten noch in Fehlermeldungen.
param($Context, [hashtable]$Plan)

$ErrorActionPreference = 'Stop'

function Send-Result {
    param([int]$Status, $Object)
    $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Object -Depth 8 -Compress))
    $Context.Response.StatusCode = $Status
    $Context.Response.ContentType = 'application/json; charset=utf-8'
    $Context.Response.ContentLength64 = $bytes.Length
    $Context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $Context.Response.Close()
}

function Invoke-Model {
    param([string]$Method, [string]$Url, [string]$Body)
    $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::new($Method), $Url)
    foreach ($name in $Plan.headers.Keys) { [void]$request.Headers.TryAddWithoutValidation($name, "$($Plan.headers[$name])") }
    if ($Body) { $request.Content = [System.Net.Http.StringContent]::new($Body, [Text.Encoding]::UTF8, 'application/json') }
    $response = $client.SendAsync($request).GetAwaiter().GetResult()
    $text = [Text.Encoding]::UTF8.GetString($response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult())
    return @{ status = [int]$response.StatusCode; text = $text }
}

function Get-Reason {
    param([int]$Status, [string]$Text)
    $detail = ''
    try {
        $data = $Text | ConvertFrom-Json
        $detail = if ($data.error -is [string]) { $data.error } elseif ($data.error.message) { "$($data.error.message)" } elseif ($data.message -is [string]) { $data.message } else { '' }
    } catch { }
    foreach ($secret in $Plan.secrets) { if ($secret) { $detail = $detail.Replace($secret, '…') } }
    if ($detail.Length -gt 300) { $detail = $detail.Substring(0, 300) + ' …' }
    $hint = switch ($Status) {
        401 { "$($Plan.name) hat den Schlüssel abgelehnt." }
        402 { "Bei $($Plan.name) fehlt Guthaben." }
        403 { "$($Plan.name) verweigert den Zugriff mit diesem Schlüssel." }
        404 { "$($Plan.name) kennt dieses Modell oder diese Adresse nicht." }
        413 { "Die Anfrage ist für $($Plan.name) zu lang." }
        429 { "$($Plan.name) nimmt gerade keine Anfragen an: Limit erreicht oder kein Guthaben." }
        default { "$($Plan.name) hat mit einem Fehler geantwortet (HTTP $Status)." }
    }
    if ($detail) { return "$hint Meldung: $detail" }
    return $hint
}

try {
    Add-Type -AssemblyName System.Net.Http -ErrorAction SilentlyContinue
    $handler = [System.Net.Http.HttpClientHandler]::new()
    # Weiterleitungen könnten den Schlüssel an einen anderen Host tragen.
    $handler.AllowAutoRedirect = $false
    if ($Plan.local) { $handler.UseProxy = $false }
    $client = [System.Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds($Plan.timeout)
    try {
        $answer = Invoke-Model $Plan.method $Plan.url $Plan.body
        if ($answer.status -eq 405 -and $Plan.task -eq 'models') { $answer = Invoke-Model 'POST' $Plan.url '{}' }
        if ($answer.status -ne 200) { Send-Result 502 @{ error = (Get-Reason $answer.status $answer.text); code = 'ki'; upstreamStatus = $answer.status }; return }
        $data = $answer.text | ConvertFrom-Json
        if ($Plan.task -eq 'models') {
            $list = if ($Plan.style -eq 'ollama') { $data.models } else { $data.data }
            $models = @($list | Where-Object { $_ } | ForEach-Object {
                $id = if ($Plan.style -eq 'ollama') { "$($_.name)" } else { "$($_.id)" }
                $name = if ($_.display_name) { "$($_.display_name)" } else { $id }
                @{ id = $id; name = $name; created = "$($_.created)"; chat = if ($null -ne $_.capabilities -and $null -ne $_.capabilities.completion_chat) { [bool]$_.capabilities.completion_chat } else { $true } }
            } | Where-Object { $_.id })
            Send-Result 200 @{ models = $models }
            return
        }
        $stop = ''
        if ($Plan.style -eq 'anthropic') {
            $text = (@($data.content | Where-Object { $_.type -eq 'text' } | ForEach-Object { "$($_.text)" }) -join '')
            $stop = "$($data.stop_reason)"
        } elseif ($Plan.style -eq 'ollama') {
            $text = "$($data.message.content)"; $stop = "$($data.done_reason)"
        } else {
            $choice = @($data.choices)[0]
            # Mistral liefert bei manchen Modellen eine Liste von Textteilen.
            $text = if ($choice.message.content -is [string]) { $choice.message.content } else { (@($choice.message.content | Where-Object { $_.type -eq 'text' } | ForEach-Object { "$($_.text)" }) -join '') }
            $stop = "$($choice.finish_reason)"
        }
        $text = ([regex]::Replace("$text", '(?s)<think>.*?</think>', '')).Trim()
        if (-not $text) {
            $message = if ($stop -in @('refusal', 'content_filter')) { "$($Plan.name) hat die Antwort abgelehnt." } else { "$($Plan.name) hat keinen Text geliefert. Ein anderes Modell hilft oft weiter." }
            Send-Result 502 @{ error = $message; code = 'ki' }
            return
        }
        Send-Result 200 @{ text = $text; cut = ($stop -in @('max_tokens', 'length', 'model_context_window_exceeded')); provider = $Plan.name; model = $Plan.model }
    } finally { $client.Dispose(); $handler.Dispose() }
} catch {
    $inner = $_.Exception
    while ($inner.InnerException) { $inner = $inner.InnerException }
    $message = if ($inner -is [System.Threading.Tasks.TaskCanceledException] -or $inner -is [TimeoutException]) { "$($Plan.name) hat nach $($Plan.timeout) Sekunden nicht geantwortet." }
        elseif ($Plan.local) { "$($Plan.name) ist unter $($Plan.shown) nicht erreichbar. Läuft das Programm?" }
        else { "$($Plan.name) ist nicht erreichbar: $($inner.Message)" }
    try { Send-Result 504 @{ error = $message; code = 'ki' } } catch { try { $Context.Response.Abort() } catch { } }
}
