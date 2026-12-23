$ErrorActionPreference = 'Stop'
# Prüft Namen, Sortierzeichen und ISBN-Angaben aus PICA-Katalogen (ThULB, K10plus).
$repoRoot = Split-Path -Parent $PSScriptRoot
function Ensure-StorageRoot { return [IO.Path]::GetTempPath() }
. (Join-Path (Join-Path $repoRoot 'search') 'search-service.ps1')
$xml = [xml]'<r xmlns="info:srw/schema/5/picaXML-v1.0"><datafield tag="028A"><subfield code="A">Meier</subfield><subfield code="D">Hans-Rudolf</subfield></datafield><datafield tag="028C"><subfield code="A">Meier</subfield></datafield><datafield tag="028C"><subfield code="a">Wirth</subfield><subfield code="d">Hermann</subfield></datafield></r>'
$manager = [Xml.XmlNamespaceManager]::new($xml.NameTable); $manager.AddNamespace('pica', 'info:srw/schema/5/picaXML-v1.0')
$people = @(Get-ThulbPicaPeople $xml.DocumentElement $manager)
if (($people -join '|') -ne 'Meier, Hans-Rudolf|Wirth, Hermann') { throw "Namen falsch: $($people -join '|')" }
$a = New-NormalizedResearchResult -Provider 'thulb' -Title 'Das Gesicht des Hauses' -Isbn @('kart. : EUR 12.00')
$b = New-NormalizedResearchResult -Provider 'thulb' -Title 'Quellen und Schriften' -Isbn @('Pp.')
$c = New-NormalizedResearchResult -Provider 'k10plus' -Title 'Titel' -Isbn @('978-3-7861-2811-3 : EUR 49.00')
if ($a.resultId -eq $b.resultId) { throw 'Verschiedene Titel haben dieselbe Kennung.' }
if ($a.isbn.Count -or "$($c.isbn)" -ne '9783786128113') { throw "ISBN falsch gelesen: $($c.isbn)" }
Write-Output '[OK] PICA-Kataloge: Namen mit Komma, keine falschen ISBN, eindeutige Kennungen.'
