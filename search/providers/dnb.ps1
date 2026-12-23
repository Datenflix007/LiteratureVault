# woe="a b" sucht bei der DNB die feste Wortfolge. Jedes Wort wird deshalb
# einzeln verlangt; nur Text in Anführungszeichen bleibt zusammen.
function ConvertTo-DnbCql {
    param($Request)
    $parts = @()
    $operator = ''
    foreach ($match in [regex]::Matches((Get-ResearchQueryText $Request), '"[^"]+"|[^\s"]+')) {
        $term = $match.Value
        if ($term -match '^(AND|OR|NOT|UND|ODER)$' -and $term -ceq $term.ToUpperInvariant()) {
            $operator = switch ($term) { 'UND' { 'AND' } 'ODER' { 'OR' } default { $term } }
            continue
        }
        $term = $term.Replace('"', '').Replace('\', '').Trim()
        if ($term -notmatch '[\p{L}\p{N}]') { continue }
        if ($term -match '^-(.+)$') { $term = $matches[1]; $operator = 'NOT' }
        if ($parts.Count) { $parts += $(if ($operator) { $operator } else { 'AND' }) }
        elseif ($operator -eq 'NOT') { $operator = ''; continue }
        $parts += 'woe="' + $term + '"'
        $operator = ''
    }
    return ($parts -join ' ')
}

function Get-DnbMarcValues {
    param($Record, [string]$Tag, [string[]]$Codes)
    $values = @()
    foreach ($field in @($Record.SelectNodes("./*[local-name()='datafield'][@tag='$Tag']"))) {
        foreach ($subfield in @($field.SelectNodes("./*[local-name()='subfield']") | Where-Object { $Codes -contains "$($_.GetAttribute('code'))" })) {
            $value = "$($subfield.InnerText)".Trim()
            if ($value) { $values += $value }
        }
    }
    return @($values | Select-Object -Unique)
}

function Invoke-DnbResearchProvider {
    param($Request)
    $cql = ConvertTo-DnbCql $Request
    if (-not $cql) { return [PSCustomObject]@{ results = @(); total = 0 } }
    $count = [math]::Min([int]$Request.limit, 100)
    $startRecord = [int]$Request.offset + 1
    $uri = "https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&recordSchema=MARC21-xml&maximumRecords=$count&startRecord=$startRecord&query=$([uri]::EscapeDataString($cql))"
    [xml]$xml = Invoke-ResearchHttpGet $uri
    $manager = [System.Xml.XmlNamespaceManager]::new($xml.NameTable)
    $manager.AddNamespace('srw', 'http://www.loc.gov/zing/srw/')
    $manager.AddNamespace('marc', 'http://www.loc.gov/MARC21/slim')
    $total = 0
    $totalNode = $xml.SelectSingleNode('//srw:numberOfRecords', $manager)
    if ($totalNode) { [void][int]::TryParse("$($totalNode.InnerText)", [ref]$total) }
    $results = @()
    foreach ($record in @($xml.SelectNodes('//srw:recordData/marc:record', $manager))) {
        $id = @($record.SelectNodes('./marc:controlfield[@tag="001"]', $manager) | ForEach-Object { $_.'#text' })[0]
        $title = (Get-DnbMarcValues $record '245' @('a', 'b') -join ': ')
        $authors = @(Get-DnbMarcValues $record '100' @('a')) + @(Get-DnbMarcValues $record '700' @('a'))
        $year = @((Get-DnbMarcValues $record '264' @('c')) + (Get-DnbMarcValues $record '260' @('c')) | ForEach-Object { if ($_ -match '(1[5-9]|20)\d{2}') { $matches[0] } } | Select-Object -First 1)[0]
        $isbn = Get-DnbMarcValues $record '020' @('a')
        $issn = Get-DnbMarcValues $record '022' @('a')
        $keywords = @(Get-DnbMarcValues $record '650' @('a', 'x', 'y')) + @(Get-DnbMarcValues $record '653' @('a'))
        $publisher = @(Get-DnbMarcValues $record '264' @('b'))[0]
        $sourceUrl = $(if ($id) { "https://portal.dnb.de/opac.htm?method=showFullRecord&currentResultId=$id%26any&currentPosition=1" } else { "https://portal.dnb.de/" })
        $results += New-NormalizedResearchResult -Provider 'dnb' -ProviderRecordId "$id" -Title $title -Authors $authors -PublicationYear "$year" -PublicationType 'bibliografischer Nachweis' -Keywords $keywords -Isbn $isbn -Issn $issn -SourceUrl $sourceUrl -Publisher "$publisher" -Place "$(@((Get-DnbMarcValues $record '264' @('a')) + (Get-DnbMarcValues $record '260' @('a')))[0])" -PublicationTitle "$(@(Get-DnbMarcValues $record '773' @('t'))[0])"
    }
    return [PSCustomObject]@{ results = @($results); total = $total }
}
