$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $root 'search/search-service.ps1')
if (-not (Get-Command Invoke-OpenAlexResearchProvider -ErrorAction SilentlyContinue)) { . (Join-Path $root 'search/providers/openalex.ps1') }

# Abstracts von OpenAlex enthalten Schluessel, die sich nur in Gross- und
# Kleinschreibung unterscheiden ("The" / "the").
function Invoke-ResearchHttpGet {
    param([string]$Uri)
    return '{"meta":{"count":321},"results":[{"id":"https://openalex.org/W1","title":"Example","publication_year":2020,"type":"article","language":"en","doi":"https://doi.org/10.1/x","authorships":[{"author":{"display_name":"Ada Example"}}],"abstract_inverted_index":{"The":[0],"reads":[2],"model":[1],"the":[3],"page":[4]},"keywords":[{"display_name":"OCR"}],"topics":[],"open_access":{"is_oa":true},"primary_location":{"landing_page_url":"https://example.org/x"}}]}'
}
$response = Invoke-OpenAlexResearchProvider ([PSCustomObject]@{ query = 'x'; limit = 25; offset = 0 })
$result = @($response.results)[0]
if ($response.total -ne 321) { throw "Gesamtzahl falsch: $($response.total)" }
if ($result.title -ne 'Example' -or $result.publicationYear -ne '2020') { throw 'Titel oder Jahr falsch.' }
if ("$($result.authors)" -ne 'Ada Example') { throw "Autorin falsch: $($result.authors)" }
if ($result.abstract -ne 'The model reads the page') { throw "Abstract falsch: $($result.abstract)" }
Write-Host '[OK] OpenAlex: Antwort inklusive Abstract wird korrekt gelesen.'
