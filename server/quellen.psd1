# Adressen, die der lokale Server stellvertretend abrufen darf. Der Browser darf
# viele Archive wegen CORS nicht selbst lesen. Alles andere wird abgewiesen.
# cacheDays = 0: nicht zwischenspeichern (NARA untersagt das fuer die Katalog-API).
@{
    Quellen = @(
        @{ host = 'api.deutsche-digitale-bibliothek.de'; path = '^/2/search/index/search/select$'; cacheDays = 1 }
        @{ host = 'portal.ehri-project.eu'; path = '^/api/v1/[A-Za-z0-9_.%-]+$'; cacheDays = 7 }
        @{ host = 'api.europeana.eu'; path = '^/record/v2/search\.json$'; cacheDays = 0; key = 'EUROPEANA_API_KEY'; keyHeader = 'X-Api-Key'; keyRequired = $true }
        @{ host = 'query.wikidata.org'; path = '^/sparql$'; cacheDays = 1; accept = 'application/sparql-results+json' }
        @{ host = 'raw.githubusercontent.com'; path = '^/usnationalarchives/nsdap/main/docs/nsdap\.json$'; cacheDays = 30 }
        @{ host = 'nara-nsdap.s3.us-east-2.amazonaws.com'; path = '^/A3340-(MFKL|MFOK)/A3340-(MFKL|MFOK)-[A-Z0-9]+/\d+\.json$'; cacheDays = 365 }
        @{ host = 'catalog.archives.gov'; path = '^/api/v2/records/search$'; cacheDays = 0; key = 'NARA_API_KEY'; keyHeader = 'x-api-key'; keyRequired = $true; accept = 'application/json' }
        @{ host = 'services.dnb.de'; path = '^/sru/(dnb|authorities)$'; cacheDays = 7 }
        @{ host = 'api.crossref.org'; path = '^/v1/works$'; cacheDays = 7; key = 'CROSSREF_MAILTO'; keyParameter = 'mailto' }
        @{ host = 'api.openalex.org'; path = '^/(works|authors)$'; cacheDays = 7; key = 'OPENALEX_API_KEY'; keyParameter = 'api_key' }
        @{ host = 'digi.ub.uni-heidelberg.de'; path = '^/diglit/[A-Za-z0-9_-]+/?$'; cacheDays = 90 }
        @{ host = 'zs.thulb.uni-jena.de'; path = '^/(servlets/solr/select|rsc/search|receive/jportal_[a-z]+_\d+)$'; cacheDays = 30 }
        @{ host = 'lobid.org'; path = '^/(resources|gnd)/search$|^/gnd/[0-9X-]+\.json$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'hub.culturegraph.org'; path = '^/entityfacts/[0-9X-]+$'; cacheDays = 30; accept = 'application/json' }
        @{ host = 'kalliope-verbund.info'; path = '^/sru$'; cacheDays = 7 }
        @{ host = 'correspsearch.net'; path = '^/api/v[12](\.\d)?/[a-z-]+\.(xql|json)$'; cacheDays = 7 }
        @{ host = 'personendatenbank.germania-sacra.de'; path = '^/api/v1\.0/person$'; cacheDays = 7 }
        @{ host = 'database.factgrid.de'; path = '^/(w/api\.php|sparql)$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'www.deutsche-biographie.de'; path = '^/pnd[0-9X]+\.html$'; cacheDays = 30 }
        @{ host = 'discovery.nationalarchives.gov.uk'; path = '^/API/search/records$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'de.wikipedia.org'; path = '^/(w/api\.php|api/rest_v1/page/summary/[^/]+)$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'de.wikisource.org'; path = '^/w/api\.php$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'commons.wikimedia.org'; path = '^/w/api\.php$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'www.wikidata.org'; path = '^/w/api\.php$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'archive.org'; path = '^/(advancedsearch\.php|services/search/beta/page_production/)$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'openlibrary.org'; path = '^/search\.json$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'www.googleapis.com'; path = '^/books/v1/volumes$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'www.loc.gov'; path = '^/(books/|search/|collections/chronicling-america/)$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'zenodo.org'; path = '^/api/records$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.datacite.org'; path = '^/dois$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'doaj.org'; path = '^/api/search/articles/[^/]+$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'dblp.org'; path = '^/search/publ/api$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'export.arxiv.org'; path = '^/api/query$'; cacheDays = 7 }
        @{ host = 'api.archives-ouvertes.fr'; path = '^/search/$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.ies.ed.gov'; path = '^/eric/$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.openaire.eu'; path = '^/graph/v[12]/(researchProducts|research-products)$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.semanticscholar.org'; path = '^/graph/v1/paper/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'sru.k10plus.de'; path = '^/[a-z0-9-]+$'; cacheDays = 7 }
        @{ host = 'gallica.bnf.fr'; path = '^/SRU$'; cacheDays = 7 }
        @{ host = 'catalogue.bnf.fr'; path = '^/api/SRU$'; cacheDays = 7 }
        @{ host = 'swisscovery.slsp.ch'; path = '^/view/sru/41SLSP_NETWORK$'; cacheDays = 7 }
        @{ host = 'obv-at-oenb.alma.exlibrisgroup.com'; path = '^/view/sru/43ACC_ONB$'; cacheDays = 7 }
        @{ host = 'digi.bib.uni-mannheim.de'; path = '^/$'; cacheDays = 7 }
        @{ host = 'api.digitale-sammlungen.de'; path = '^/iiif/services/search/v1/[a-z0-9]+$'; cacheDays = 7 }
        @{ host = 'www.digitale-sammlungen.de'; path = '^/api/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.deutsche-digitale-bibliothek.de'; path = '^/2/search/index/newspaper-issues/select$'; cacheDays = 7 }
        @{ host = 'st.museum-digital.de'; path = '^/json/objects$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'global.museum-digital.org'; path = '^/json/objects$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'data.slub-dresden.de'; path = '^/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'www.sudoc.abes.fr'; path = '^/cbs/sru/$'; cacheDays = 7 }
        @{ host = 'jsru.kb.nl'; path = '^/sru/sru$'; cacheDays = 7 }
        @{ host = 'data.bn.org.pl'; path = '^/api/bibs\.json$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.nb.no'; path = '^/catalog/v1/items$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'libris.kb.se'; path = '^/xsearch$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.lib.harvard.edu'; path = '^/v2/items\.json$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'zenon.dainst.org'; path = '^/api/v1/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.openaire.eu'; path = '^/search/publications$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'viewer.eluxemburgensia.lu'; path = '^/api/viewer2/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'kramerius5.nkp.cz'; path = '^/search/api/v5\.0/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'ddc.dwds.de'; path = '^/dstar/[a-z_]+/dstar\.perl$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'collections.thulb.uni-jena.de'; path = '^/servlets/solr/select$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'www.db-thueringen.de'; path = '^/servlets/solr/select$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'data.deutsche-biographie.de'; path = '^/beta/solr-open/$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.openarch.nl'; path = '^/1\.0/records/search\.json$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'pmb.acdh.oeaw.ac.at'; path = '^/apis/api/entities/person/$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'data.riksarkivet.se'; path = '^/api/records$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'arachne.dainst.org'; path = '^/data/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.vam.ac.uk'; path = '^/v2/objects/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'sru.bsz-bw.de'; path = '^/swb$'; cacheDays = 7 }
        @{ host = 'edoc.hu-berlin.de'; path = '^/server/api/discover/search/objects$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.econbiz.de'; path = '^/v1/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.wellcomecollection.org'; path = '^/catalogue/v2/works$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'eu03.alma.exlibrisgroup.com'; path = '^/view/sru/[0-9A-Z_]+$'; cacheDays = 7 }
        @{ host = 'na03.alma.exlibrisgroup.com'; path = '^/view/sru/[0-9A-Z_]+$'; cacheDays = 7 }
        @{ host = 'nls.alma.exlibrisgroup.com'; path = '^/view/sru/[0-9A-Z_]+$'; cacheDays = 7 }
        @{ host = 'bibsys.alma.exlibrisgroup.com'; path = '^/view/sru/[0-9A-Z_]+$'; cacheDays = 7 }
        @{ host = 'princeton.alma.exlibrisgroup.com'; path = '^/view/sru/[0-9A-Z_]+$'; cacheDays = 7 }
        @{ host = 'obv-at-obvsg.alma.exlibrisgroup.com'; path = '^/view/sru/[0-9A-Z_]+$'; cacheDays = 7 }
        @{ host = 'opac.sbn.it'; path = '^/opacmobilegw/search\.json$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'cir.nii.ac.jp'; path = '^/opensearch/all$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'ndlsearch.ndl.go.jp'; path = '^/api/opensearch$'; cacheDays = 7 }
        @{ host = 'api.jstage.jst.go.jp'; path = '^/searchapi/do$'; cacheDays = 7 }
        @{ host = 'www.ebi.ac.uk'; path = '^/europepmc/webservices/rest/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'theses.fr'; path = '^/api/v1/theses/recherche/$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'helda.helsinki.fi'; path = '^/server/api/discover/search/objects$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'kops.uni-konstanz.de'; path = '^/server/api/discover/search/objects$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.si.edu'; path = '^/openaccess/api/v1\.0/search$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'api.smk.dk'; path = '^/api/v1/art/search/$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'openaccess-api.clevelandart.org'; path = '^/api/artworks/$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'www.digitalcommonwealth.org'; path = '^/search\.json$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'kulturarvsdata.se'; path = '^/ksamsok/api$'; cacheDays = 7 }
        @{ host = 'en.wikisource.org'; path = '^/w/api\.php$'; cacheDays = 7; accept = 'application/json' }
        @{ host = 'www.dhi.ac.uk'; path = '^/api/data/oldbailey_record$'; cacheDays = 7; accept = 'application/json' }
    )
}
