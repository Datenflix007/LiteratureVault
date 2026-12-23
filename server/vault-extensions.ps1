# Erweiterungen des lokalen Servers: Archivabruf, Projektdokumente
# (Handapparat, Text, Werkverzeichnis) und zitierfähige Zotero-Daten.

# --- Archivabruf -----------------------------------------------------------
# Der Browser darf viele Archive wegen CORS nicht direkt lesen. Der Server holt
# die Daten stellvertretend, aber ausschließlich von diesen Adressen.
# cacheDays = 0: nicht zwischenspeichern (NARA untersagt das für die Katalog-API).
$script:FetchRules = @()
$script:FetchRulesStamp = $null

# Die Liste liegt in quellen.psd1 und wird bei Änderungen neu gelesen.
function Update-FetchRules {
    $file = Join-Path (Join-Path $ScriptDir 'server') 'quellen.psd1'
    $stamp = (Get-Item -LiteralPath $file).LastWriteTimeUtc
    if ($script:FetchRulesStamp -eq $stamp) { return }
    $script:FetchRules = @((Import-PowerShellDataFile -LiteralPath $file).Quellen)
    $script:FetchRulesStamp = $stamp
}

function Find-FetchRule {
    param([string]$Url)
    $uri = $null
    if (-not [Uri]::TryCreate($Url, [UriKind]::Absolute, [ref]$uri)) { return $null }
    if ($uri.Scheme -ne 'https' -or -not $uri.IsDefaultPort -or $uri.UserInfo) { return $null }
    Update-FetchRules
    foreach ($rule in $script:FetchRules) {
        if ($uri.Host -ieq $rule.host -and $uri.AbsolutePath -cmatch $rule.path) { return $rule }
    }
    return $null
}

function Get-Sha256Hex {
    param([string]$Text)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text))) -replace '-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}

$script:FetchPool = $null
$script:FetchJobs = [System.Collections.Generic.List[object]]::new()

function Start-VaultFetch {
    param($Context, $Body)
    $url = "$(Get-BodyValue $Body 'url')".Trim()
    $rule = Find-FetchRule $url
    if (-not $rule) { Send-Json $Context @{ error = 'Diese Adresse gehört nicht zu den freigegebenen Archiven und Katalogen.' } 403; return }

    $headers = @{ 'User-Agent' = 'LiteratureVault/0.6 (+https://github.com/Datenflix007/LiteratureVault; lokale Recherche)' }
    if ($rule.accept) { $headers['Accept'] = $rule.accept }
    $requestUrl = $url
    if ($rule.key) {
        $value = "$((Import-EnvFile)[$rule.key])".Trim()
        if ($value) {
            if ($rule.keyHeader) { $headers[$rule.keyHeader] = $value }
            elseif ($rule.keyParameter) {
                $separator = if ($url.Contains('?')) { '&' } else { '?' }
                $requestUrl = "$url$separator$($rule.keyParameter)=$([Uri]::EscapeDataString($value))"
            }
        } elseif ($rule.keyRequired) {
            Send-Json $Context @{ error = 'Für diese Quelle fehlt ein API-Schlüssel.'; code = 'missing-key'; key = $rule.key } 424
            return
        }
    }

    $cachePath = ''
    if ($rule.cacheDays -gt 0) {
        $cachePath = Join-Path (Join-Path (Join-Path $ScriptDir '.cache') 'fetch') ((Get-Sha256Hex $url) + '.txt')
        if (Test-Path -LiteralPath $cachePath) {
            $age = (Get-Date) - (Get-Item -LiteralPath $cachePath).LastWriteTime
            if ($age.TotalDays -gt $rule.cacheDays -or [bool](Get-BodyValue $Body 'refresh' $false)) { Remove-Item -LiteralPath $cachePath -Force -ErrorAction SilentlyContinue }
        }
    }

    if (-not $script:FetchPool) {
        $script:FetchPool = [runspacefactory]::CreateRunspacePool(1, 10)
        $script:FetchPool.Open()
        $script:FetchWorker = Get-Content -LiteralPath (Join-Path (Join-Path $ScriptDir 'server') 'fetch-worker.ps1') -Raw -Encoding UTF8
    }
    foreach ($job in @($script:FetchJobs | Where-Object { $_.handle.IsCompleted })) {
        try { $job.shell.EndInvoke($job.handle) | Out-Null } catch { }
        $job.shell.Dispose()
        [void]$script:FetchJobs.Remove($job)
    }
    Add-CorsHeaders $Context
    $Context.Response.Headers.Add('Access-Control-Expose-Headers', 'X-Vault-Cache')
    $shell = [powershell]::Create()
    $shell.RunspacePool = $script:FetchPool
    [void]$shell.AddScript($script:FetchWorker).AddArgument($Context).AddArgument($url).AddArgument($requestUrl).AddArgument($headers).AddArgument($cachePath).AddArgument($script:FetchRules)
    $script:FetchJobs.Add([PSCustomObject]@{ shell = $shell; handle = $shell.BeginInvoke() })
}

$script:ResearchPool = $null
$script:ResearchCacheLock = [object]::new()

# Suche in den Katalogen des Servers, ohne die Oberfläche anzuhalten.
function Start-VaultResearch {
    param($Context, $Request, $Project = $null)
    if (-not $script:ResearchPool) {
        $script:ResearchPool = [runspacefactory]::CreateRunspacePool(1, 4)
        $script:ResearchPool.Open()
        $script:ResearchWorker = Get-Content -LiteralPath (Join-Path (Join-Path $ScriptDir 'server') 'research-worker.ps1') -Raw -Encoding UTF8
        $script:ResearchFunctions = @{}
        foreach ($name in @('Get-BodyValue', 'Test-BodyProperty', 'Import-EnvFile', 'Get-StoragePath', 'Ensure-StorageRoot')) { $script:ResearchFunctions[$name] = (Get-Item -Path "function:$name").ScriptBlock.ToString() }
    }
    foreach ($job in @($script:FetchJobs | Where-Object { $_.handle.IsCompleted })) {
        try { $job.shell.EndInvoke($job.handle) | Out-Null } catch { }
        $job.shell.Dispose()
        [void]$script:FetchJobs.Remove($job)
    }
    Add-CorsHeaders $Context
    $shell = [powershell]::Create()
    $shell.RunspacePool = $script:ResearchPool
    [void]$shell.AddScript($script:ResearchWorker).AddArgument($Context).AddArgument($Request).AddArgument($Project).AddArgument($ScriptDir).AddArgument($script:ResearchFunctions).AddArgument($script:ResearchCacheLock)
    $script:FetchJobs.Add([PSCustomObject]@{ shell = $shell; handle = $shell.BeginInvoke() })
}

# --- Projektdokumente ------------------------------------------------------
# Handapparat, Text und Werkverzeichnis liegen als eigene JSON-Dateien im
# synchronisierten Ordner. Der Inhalt wird unverändert gespeichert. Die Revision
# verhindert, dass ein zweites Fenster oder Gerät einen neueren Stand überschreibt.
$script:VaultDocumentNames = @('handapparat', 'text', 'werke', 'personen', 'vorlagen', 'ki')

function Get-VaultDocumentFolder {
    param([string]$Scope)
    if ($Scope -ne 'allgemein') {
        if ($Scope -notmatch '^[a-f0-9]{32}$') { throw 'Ungültiges Projekt.' }
        if (-not @((Get-ProjectStore).projects | Where-Object { $_.id -eq $Scope }).Count) { throw 'Projekt wurde nicht gefunden.' }
    }
    return Join-Path (Join-Path (Get-ProjectsRootPath) '.literaturevault') $Scope
}

function Read-VaultDocument {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return @{ revision = ''; raw = 'null' } }
    $raw = [IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
    if ([string]::IsNullOrWhiteSpace($raw)) { return @{ revision = ''; raw = 'null' } }
    return @{ revision = (Get-Sha256Hex $raw).Substring(0, 16); raw = $raw }
}

function Write-VaultDocument {
    param([string]$Folder, [string]$Name, [string]$Raw, [bool]$KeepCopy = $false)
    if (-not (Test-Path -LiteralPath $Folder)) { New-Item -ItemType Directory -Path $Folder -Force | Out-Null }
    $path = Join-Path $Folder "$Name.json"
    if (Test-Path -LiteralPath $path) {
        # Höchstens alle zehn Minuten eine Fassung zurücklegen, die letzten 20 behalten.
        $versions = @(Get-ChildItem -LiteralPath $Folder -Filter "$Name.*.fassung" -File | Sort-Object Name -Descending)
        $newest = $versions | Select-Object -First 1
        if ($KeepCopy -or -not $newest -or ((Get-Date) - $newest.LastWriteTime).TotalMinutes -ge 10) {
            $copy = Join-Path $Folder "$Name.$(Get-Date -Format 'yyyyMMdd-HHmmss').fassung"
            Copy-Item -LiteralPath $path -Destination $copy -Force
            (Get-Item -LiteralPath $copy).LastWriteTime = Get-Date
            $versions | Select-Object -Skip 19 | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
        }
    }
    $temporary = "$path.tmp"
    [IO.File]::WriteAllText($temporary, $Raw, [Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $temporary -Destination $path -Force
}

function Read-RawBody {
    param($Request)
    $reader = New-Object IO.StreamReader($Request.InputStream, [Text.Encoding]::UTF8)
    return $reader.ReadToEnd()
}

function Send-VaultDocument {
    param($Context, $Document, [int]$Status = 200)
    Send-Response $Context $Status ('{"revision":"' + $Document.revision + '","data":' + $Document.raw + '}')
}

function Handle-VaultDocument {
    param($Context, [string]$Method, [string]$Scope, [string]$Name, [string]$Version)
    if ($script:VaultDocumentNames -notcontains $Name) { Send-Json $Context @{ error = 'Unbekanntes Dokument.' } 404; return }
    $folder = Get-VaultDocumentFolder $Scope
    $path = Join-Path $folder "$Name.json"
    if ($Version) {
        if ($Method -ne 'GET') { Send-Json $Context @{ error = 'Not found' } 404; return }
        if ($Version -eq 'liste') {
            $entries = @()
            if (Test-Path -LiteralPath $folder) {
                $entries = @(Get-ChildItem -LiteralPath $folder -Filter "$Name.*.fassung" -File | Sort-Object Name -Descending | ForEach-Object {
                    [PSCustomObject]@{ id = ($_.Name -replace '^[a-z]+\.(\d{8}-\d{6})\.fassung$', '$1'); bytes = $_.Length }
                })
            }
            Send-Json $Context @($entries)
            return
        }
        $old = Join-Path $folder "$Name.$Version.fassung"
        if (-not (Test-Path -LiteralPath $old)) { Send-Json $Context @{ error = 'Diese Fassung gibt es nicht mehr.' } 404; return }
        Send-VaultDocument $Context (Read-VaultDocument $old)
        return
    }
    if ($Method -eq 'GET') { Send-VaultDocument $Context (Read-VaultDocument $path); return }
    if ($Method -ne 'PATCH') { Send-Json $Context @{ error = 'Not found' } 404; return }
    $raw = (Read-RawBody $Context.Request).Trim()
    if ($raw.Length -gt 20MB) { throw 'Das Dokument ist größer als 20 MB.' }
    if (-not $raw.StartsWith('{')) { throw 'Das Dokument ist kein gültiges JSON-Objekt.' }
    try { $raw | ConvertFrom-Json | Out-Null } catch { throw 'Das Dokument ist kein gültiges JSON-Objekt.' }
    $current = Read-VaultDocument $path
    $base = "$($Context.Request.QueryString['basis'])"
    if ($base -ne $current.revision) {
        Send-Response $Context 409 ('{"error":"Dieser Stand wurde inzwischen an anderer Stelle geändert.","code":"conflict","revision":"' + $current.revision + '","data":' + $current.raw + '}')
        return
    }
    Write-VaultDocument $folder $Name $raw ([bool]$Context.Request.QueryString['sichern'])
    Send-Json $Context @{ revision = (Get-Sha256Hex $raw).Substring(0, 16) }
}

function Remove-VaultDocuments {
    param([string]$ProjectId)
    if ($ProjectId -notmatch '^[a-f0-9]{32}$') { return }
    $folder = Join-Path (Join-Path (Get-ProjectsRootPath) '.literaturevault') $ProjectId
    if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
}

# --- Zitierfähige Zotero-Daten --------------------------------------------
function ConvertTo-CitableItem {
    param($Item, [string]$Kind = '')
    if ($null -eq $Item -or $null -eq $Item.data) { return $null }
    if ("$($Item.data.itemType)" -in @('attachment', 'note', 'annotation')) { return $null }
    $data = [ordered]@{}
    foreach ($field in @('key', 'itemType', 'title', 'shortTitle', 'creators', 'date', 'place', 'publisher', 'edition', 'series', 'seriesNumber', 'volume', 'issue', 'pages', 'publicationTitle', 'bookTitle', 'encyclopediaTitle', 'dictionaryTitle', 'proceedingsTitle', 'websiteTitle', 'university', 'institution', 'thesisType', 'archive', 'archiveLocation', 'callNumber', 'libraryCatalog', 'DOI', 'ISBN', 'url', 'accessDate')) {
        $property = $Item.data.PSObject.Properties[$field]
        if ($null -ne $property -and "$($property.Value)" -ne '') { $data[$field] = $property.Value }
    }
    return [PSCustomObject]@{ kind = $Kind; data = [PSCustomObject]$data }
}

function Get-CitableItems {
    param([string]$ProjectId, [string]$Query)
    $result = [System.Collections.Generic.List[object]]::new()
    if ($Query) {
        if ($Query.Trim().Length -lt 2) { return @() }
        foreach ($item in @(Invoke-ZoteroLocalApi "/users/0/items/top?format=json&limit=25&q=$([Uri]::EscapeDataString($Query.Trim()))")) {
            $entry = ConvertTo-CitableItem $item
            if ($entry) { $result.Add($entry) }
        }
        return @($result.ToArray())
    }
    $project = Get-ProjectById $ProjectId
    $seen = @{}
    $root = "$($project.zoteroCollectionKey)".Trim().ToUpperInvariant()
    if ($root -match '^[A-Z0-9]{8}$') {
        foreach ($child in @(Get-ZoteroCollectionChildren $root)) {
            $kind = switch ("$($child.data.name)") { 'Literatur' { 'literature' } 'Quellen' { 'source' } default { '' } }
            if (-not $kind) { continue }
            foreach ($item in @(Get-ZoteroCollectionReferences "$($child.data.key)")) {
                $entry = ConvertTo-CitableItem $item $kind
                if ($entry -and -not $seen["$($entry.data.key)"]) { $seen["$($entry.data.key)"] = $true; $result.Add($entry) }
            }
        }
    }
    $missing = @($project.references | Where-Object { -not $seen["$($_.zoteroKey)"] })
    for ($index = 0; $index -lt $missing.Count; $index += 40) {
        $chunk = @($missing[$index..([math]::Min($index + 39, $missing.Count - 1))])
        $keys = ($chunk | ForEach-Object { $_.zoteroKey }) -join ','
        foreach ($item in @(Invoke-ZoteroLocalApi "/users/0/items?format=json&limit=100&itemKey=$keys")) {
            $reference = @($chunk | Where-Object { $_.zoteroKey -eq "$($item.data.key)" } | Select-Object -First 1)
            if (-not $reference) { continue }
            $entry = ConvertTo-CitableItem $item "$($reference[0].kind)"
            if ($entry -and -not $seen["$($entry.data.key)"]) { $seen["$($entry.data.key)"] = $true; $result.Add($entry) }
        }
    }
    return @($result.ToArray())
}

# --- Routen ----------------------------------------------------------------
# Gibt $true zurück, wenn die Anfrage hier beantwortet wurde.
# --- Treffer bewerten ------------------------------------------------------
# Die Oberfläche fragt weitere Kataloge gleichzeitig ab. Relevanz und Einordnung
# rechnet hier derselbe Code wie bei den übrigen Katalogen.
function Get-ScoredResults {
    param($Body)
    $request = New-ResearchRequest (Get-BodyValue $Body 'request' $null)
    $projectId = "$(Get-BodyValue $Body 'projekt')"
    $project = $null
    if ($projectId -match '^[a-f0-9]{32}$') { $project = Get-ProjectById $projectId; Ensure-ProjectModel $project }
    $results = foreach ($r in @(Get-BodyValue $Body 'results' @()) | Select-Object -First 600) {
        $value = @{}
        foreach ($property in $r.PSObject.Properties) { $value[$property.Name] = $property.Value }
        New-NormalizedResearchResult -Provider "$($value.provider)" -ProviderRecordId "$($value.recordId)" -Title "$($value.title)" -Authors @($value.authors | Where-Object { $_ }) -PublicationYear "$($value.year)" -PublicationType "$($value.type)" -Abstract "$($value.abstract)" -Keywords @($value.keywords | Where-Object { $_ }) -Language "$($value.language)" -Doi "$($value.doi)" -Isbn @($value.isbn | Where-Object { $_ }) -Issn @($value.issn | Where-Object { $_ }) -SourceUrl "$($value.sourceUrl)" -FulltextUrl "$($value.fulltextUrl)" -OpenAccessStatus $(if ($value.oa) { "$($value.oa)" } else { 'unknown' }) -Publisher "$($value.publisher)" -PublicationTitle "$($value.container)" -Volume "$($value.volume)" -Issue "$($value.issue)" -Pages "$($value.pages)" -Place "$($value.place)" -SourceYear "$($value.sourceYear)"
    }
    return @(Merge-NormalizedResearchResults @($results) | Where-Object { Test-ResearchResultFilter $_ $request } | ForEach-Object { Add-ResearchClassification (Add-ResearchRelevance $_ $project $request) $project })
}

# --- Sprachmodelle ---------------------------------------------------------
# Anbieter und feste Adressen. Der Browser kann keine Adresse vorgeben, nur die
# Einstellungen: ein Schlüssel geht damit nie an einen anderen Host.
$script:AiProviders = [ordered]@{
    anthropic = @{ name = 'Claude (Anthropic)'; style = 'anthropic'; base = 'https://api.anthropic.com/v1'; key = 'ANTHROPIC_API_KEY' }
    openai = @{ name = 'ChatGPT (OpenAI)'; style = 'openai'; base = 'https://api.openai.com/v1'; key = 'OPENAI_API_KEY' }
    mistral = @{ name = 'Mistral'; style = 'openai'; base = 'https://api.mistral.ai/v1'; key = 'MISTRAL_API_KEY' }
    academiccloud = @{ name = 'Academic Cloud (GWDG)'; style = 'openai'; base = 'https://chat-ai.academiccloud.de/v1'; key = 'ACADEMICCLOUD_API_KEY' }
    ollama = @{ name = 'Ollama'; style = 'ollama'; base = 'http://127.0.0.1:11434'; url = 'OLLAMA_URL' }
    eigener = @{ name = 'Eigener Anbieter'; style = 'openai'; base = 'http://127.0.0.1:1234/v1'; key = 'AI_API_KEY'; keyOptional = $true; url = 'AI_BASE_URL' }
}

function Test-LocalAddress {
    param([Uri]$Uri)
    return $Uri.IsLoopback -or $Uri.Host -match '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+$'
}

# Unverschlüsselt nur auf dem eigenen Rechner oder im eigenen Netz.
function Get-AiAddress {
    param([string]$Url)
    $uri = $null
    if (-not [Uri]::TryCreate($Url.Trim().TrimEnd('/'), [UriKind]::Absolute, [ref]$uri) -or $uri.UserInfo -or $uri.Query -or $uri.Fragment) { throw 'Die Adresse des Sprachmodells ist ungültig.' }
    if ($uri.Scheme -ne 'https' -and -not ($uri.Scheme -eq 'http' -and (Test-LocalAddress $uri))) { throw 'Außerhalb des eigenen Netzes muss die Adresse mit https beginnen.' }
    return $uri.AbsoluteUri.TrimEnd('/')
}

function Get-AiSettings {
    $env = Import-EnvFile
    $id = "$($env['AI_PROVIDER'])".Trim()
    if (-not $script:AiProviders.Contains($id)) { $id = '' }
    $providers = @(foreach ($key in $script:AiProviders.Keys) {
        $p = $script:AiProviders[$key]
        $base = if ($p.url -and "$($env[$p.url])".Trim()) { "$($env[$p.url])".Trim() } else { $p.base }
        $isLocal = $false; try { $isLocal = Test-LocalAddress ([Uri]$base) } catch { }
        [PSCustomObject]@{ id = $key; name = $p.name; needsKey = [bool]($p.key -and -not $p.keyOptional); takesKey = [bool]$p.key; keySet = [bool]($p.key -and "$($env[$p.key])".Trim()); takesUrl = [bool]$p.url; url = if ($p.url) { $base } else { '' }; local = $isLocal }
    })
    $current = $providers | Where-Object { $_.id -eq $id } | Select-Object -First 1
    $model = "$($env['AI_MODEL'])".Trim()
    return [PSCustomObject]@{ provider = $id; model = $model; ready = [bool]($current -and $model -and ($current.keySet -or -not $current.needsKey)); providers = $providers }
}

function Set-AiSettings {
    param($Body)
    $env = Import-EnvFile
    $id = "$(Get-BodyValue $Body 'provider')".Trim()
    if ($id -and -not $script:AiProviders.Contains($id)) { throw 'Unbekannter Anbieter.' }
    # Zeilenumbrüche würden in der .env weitere Einträge anlegen.
    $line = { param($value) ("$value" -replace '[\r\n\x00]', '').Trim() }
    if ($id -ne "$($env['AI_PROVIDER'])") { $env['AI_MODEL'] = '' }
    $env['AI_PROVIDER'] = $id
    if ($id) {
        $p = $script:AiProviders[$id]
        if ($p.url -and (Test-BodyProperty $Body 'url')) {
            $given = & $line (Get-BodyValue $Body 'url')
            $next = if ($given) { Get-AiAddress $given } else { '' }
            $before = "$($env[$p.url])"
            # Neue Adresse, alter Schlüssel: der gehört dem bisherigen Host.
            if ($p.key -and $before -and $next -ne $before) { $env[$p.key] = '' }
            $env[$p.url] = $next
        }
        $key = & $line (Get-BodyValue $Body 'key')
        if ($p.key -and $key) { $env[$p.key] = $key }
        if ($p.key -and [bool](Get-BodyValue $Body 'forget' $false)) { $env[$p.key] = '' }
        if (Test-BodyProperty $Body 'model') { $env['AI_MODEL'] = & $line (Get-BodyValue $Body 'model') }
    }
    Save-EnvFile $env
    return Get-AiSettings
}

function New-AiPlan {
    param([string]$Task, $Body)
    $env = Import-EnvFile
    $id = "$($env['AI_PROVIDER'])".Trim()
    if (-not $script:AiProviders.Contains($id)) { throw 'Es ist noch kein Sprachmodell eingerichtet.' }
    $p = $script:AiProviders[$id]
    $base = Get-AiAddress $(if ($p.url -and "$($env[$p.url])".Trim()) { "$($env[$p.url])" } else { $p.base })
    $key = if ($p.key) { "$($env[$p.key])".Trim() } else { '' }
    if ($p.key -and -not $p.keyOptional -and -not $key) { throw "Für $($p.name) fehlt der Schlüssel." }
    $headers = @{ 'User-Agent' = 'LiteratureVault/0.7' }
    if ($p.style -eq 'anthropic') { $headers['x-api-key'] = $key; $headers['anthropic-version'] = '2023-06-01' } elseif ($key) { $headers['Authorization'] = "Bearer $key" }
    $isLocal = Test-LocalAddress ([Uri]$base)
    $plan = @{ task = $Task; name = $p.name; style = $p.style; headers = $headers; secrets = @($key); shown = $base; local = $isLocal; method = 'GET'; body = ''; model = ''; timeout = 25 }
    if ($Task -eq 'models') {
        $plan.url = if ($p.style -eq 'ollama') { "$base/api/tags" } elseif ($p.style -eq 'anthropic') { "$base/models?limit=100" } else { "$base/models" }
        return $plan
    }
    $model = "$($env['AI_MODEL'])".Trim()
    if (-not $model) { throw 'Es ist noch kein Modell gewählt.' }
    $system = "$(Get-BodyValue $Body 'system')"
    $prompt = "$(Get-BodyValue $Body 'prompt')"
    if (-not $prompt.Trim()) { throw 'Die Anfrage ist leer.' }
    if ($system.Length + $prompt.Length -gt 200000) { throw 'Die Anfrage ist zu lang.' }
    $user = @{ role = 'user'; content = $prompt }
    $data = if ($p.style -eq 'anthropic') { @{ model = $model; max_tokens = 8000; system = $system; messages = @($user) } }
        elseif ($p.style -eq 'ollama') { @{ model = $model; stream = $false; options = @{ num_ctx = 16384 }; messages = @(@{ role = 'system'; content = $system }, $user) } }
        else { @{ model = $model; messages = @(@{ role = 'system'; content = $system }, $user) } }
    $plan.model = $model
    $plan.method = 'POST'
    $plan.body = ConvertTo-Json -InputObject $data -Depth 8 -Compress
    $plan.url = if ($p.style -eq 'anthropic') { "$base/messages" } elseif ($p.style -eq 'ollama') { "$base/api/chat" } else { "$base/chat/completions" }
    # Lokale Modelle laden beim ersten Aufruf mehrere Gigabyte.
    $plan.timeout = if ($isLocal) { 600 } else { 180 }
    return $plan
}

$script:AiPool = $null
function Start-VaultAi {
    param($Context, [hashtable]$Plan)
    if (-not $script:AiPool) {
        $script:AiPool = [runspacefactory]::CreateRunspacePool(1, 3)
        $script:AiPool.Open()
        $script:AiWorker = Get-Content -LiteralPath (Join-Path (Join-Path $ScriptDir 'server') 'ki-worker.ps1') -Raw -Encoding UTF8
    }
    Add-CorsHeaders $Context
    $shell = [powershell]::Create()
    $shell.RunspacePool = $script:AiPool
    [void]$shell.AddScript($script:AiWorker).AddArgument($Context).AddArgument($Plan)
    $script:FetchJobs.Add([PSCustomObject]@{ shell = $shell; handle = $shell.BeginInvoke() })
}

function Invoke-VaultExtension {
    param($Context, [string]$Path, [string]$Method)
    if ($Path -eq '/api/fetch' -and $Method -eq 'POST') {
        Start-VaultFetch $Context (Read-JsonBody $Context.Request)
        return $true
    }
    if ($Path -match '^/api/dokumente/([a-z0-9]+)/([a-z]+)(?:/(liste|\d{8}-\d{6}))?$') {
        Handle-VaultDocument $Context $Method $matches[1] $matches[2] "$($matches[3])"
        return $true
    }
    if ($Path -eq '/api/ki' -and $Method -eq 'GET') { Send-Json $Context (Get-AiSettings); return $true }
    if ($Path -eq '/api/ki' -and $Method -eq 'POST') { Send-Json $Context (Set-AiSettings (Read-JsonBody $Context.Request)); return $true }
    if ($Path -eq '/api/ki/modelle' -and $Method -eq 'GET') { Start-VaultAi $Context (New-AiPlan 'models' $null); return $true }
    if ($Path -eq '/api/ki/antwort' -and $Method -eq 'POST') { Start-VaultAi $Context (New-AiPlan 'answer' (Read-JsonBody $Context.Request)); return $true }
    if ($Path -eq '/api/recherche/bewerten' -and $Method -eq 'POST') {
        Send-Json $Context @{ results = @(Get-ScoredResults (Read-JsonBody $Context.Request)) }
        return $true
    }
    if ($Path -eq '/api/zotero/zitierbar' -and $Method -eq 'GET') {
        $query = "$($Context.Request.QueryString['q'])"
        $project = "$($Context.Request.QueryString['projekt'])"
        if (-not $query -and $project -notmatch '^[a-f0-9]{32}$') { throw 'Es fehlt ein Projekt oder ein Suchbegriff.' }
        Send-Json $Context @(Get-CitableItems $project $query)
        return $true
    }
    return $false
}
