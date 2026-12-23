$ErrorActionPreference = 'Stop'
# Mehrere Suchwörter müssen bei DNB und ZDB einzeln verlangt werden.
function Get-ResearchQueryText { param($Request) return $Request.query }
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'search/providers/dnb.ps1')
$cases = [ordered]@{
    'Schultze-Naumburg Kulturarbeiten' = 'woe="Schultze-Naumburg" AND woe="Kulturarbeiten"'
    '"Paul Schultze" OR Heimatschutz' = 'woe="Paul Schultze" OR woe="Heimatschutz"'
    'Heimatschutz -Bayern' = 'woe="Heimatschutz" NOT woe="Bayern"'
    'Kunst und Rasse' = 'woe="Kunst" AND woe="und" AND woe="Rasse"'
    '- "' = ''
}
foreach ($query in $cases.Keys) { $found = ConvertTo-DnbCql ([PSCustomObject]@{ query = $query }); if ($found -cne $cases[$query]) { throw "$query ergab: $found" } }
Write-Output '[OK] Suchwörter für DNB und ZDB werden einzeln verknüpft.'
