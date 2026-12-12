import test from 'node:test';
import assert from 'node:assert/strict';
import { arxivAbstracts, fetchPubmedEeg, parsePubmedEeg, pubmedGet } from './abstract-sources.mjs';

const now = new Date('2026-12-12T15:19:00.000Z');
const today='2026-12-12';
const rawAbstract='A bounded synthetic finding reports p &lt; 0.05 in a toy mathematical example. No methods are provided.';
const validTitle='EEG-based depression detection via temporal-frequency-dynamical feature fusion';
const atom=(v=1, settings={}) =>
  `<entry><id>${settings.id ?? `http://arxiv.org/abs/2612.99999v${v}`}</id><title>${settings.title ?? validTitle}</title>
   <published>${settings.published ?? '2026-09-20T02:17:00Z'}</published>
   <updated>${settings.updated ?? '2026-12-11T02:17:00Z'}</updated>
   <summary type="text">${settings.summary ?? rawAbstract}</summary>
   ${settings.comment ? `<arxiv:comment>${settings.comment}</arxiv:comment>` : ''}</entry>`;
const atoms=(...entries)=>`<feed><opensearch:totalResults>${entries.length}</opensearch:totalResults>${entries.join('')}</feed>`;
const exact=(v)=>`https://arxiv.org/abs/2612.99999v${v}`;

test('arXiv records exact version URLs and distinct first/revision dates', () => {
  const out=arxivAbstracts(atoms(atom(1,{updated:'2026-09-20T02:17:00Z'}),atom(2)),{today});
  assert.equal(out.size,2);
  assert.equal(out.has('https://arxiv.org/abs/2612.99999'),false);
  assert.deepEqual(out.get(exact(2)),{id:'arxiv:2612.99999',title:validTitle,
    abstract:rawAbstract.replace('&lt;', '<'),source:'arxiv',url:exact(2),published:'2026-09-20',updated:'2026-12-11'});
  assert.equal(out.get(exact(1)).updated,'2026-09-20');
});

test('arXiv rejects foreign or bare IDs, inconsistent dates, and overlong or malformed text', () => {
  const matches=(entry)=>arxivAbstracts(atoms(entry),{today}).size;
  assert.equal(matches(atom(1,{id:'https://fake.invalid/abs/2612.99999v1'})),0);
  assert.equal(matches(atom(1,{id:'https://arxiv.org/abs/2612.99999'})),0);
  assert.equal(matches(atom(1,{published:'2025-11-20T02:17:00Z'})),0);
  assert.equal(matches(atom(1,{published:'2026-02-30T02:17:00Z'})),0);
  assert.equal(matches(atom(1,{updated:'2026-12-13T02:17:00Z'})),0);
  assert.equal(matches(atom(1,{updated:'2026-01-13T02:17:00Z'})),0);
  assert.equal(matches(atom(1,{summary:'x'.repeat(5001)})),0);
  assert.equal(matches(atom(1,{summary:`<a href="https://bad.invalid">${rawAbstract}</a>`})),0);
  assert.throws(()=>arxivAbstracts('<!DOCTYPE feed [<!ENTITY xx "quoted">]>'+atoms(atom()),{today}),/Unexpected/);
  assert.throws(()=>arxivAbstracts(atoms(atom()).replace('>1<','>0<'),{today}),/count/);
});

test('an explicit same-base withdrawal suppresses an older version in the same response', () => {
  const response=atoms(atom(1),atom(2,{comment:'This paper has been withdrawn by the authors.'}));
  assert.equal(arxivAbstracts(response,{today}).size,0);
  assert.equal(arxivAbstracts(atoms(atom(2),atom(2,{summary:rawAbstract+' Two contradictory variants.'})),{today}).size,0);
  assert.equal(arxivAbstracts(atoms(),{today}).size,0);
  assert.equal(arxivAbstracts(atoms(atom(1,{title:'Withdrawn: EEG-based depression detection'})),{today}).size,0);
});

const pubmed=(pmid, {
  doi='10.9999/example.1', event='<ArticleDate DateType="Electronic"><Year>2026</Year><Month>11</Month><Day>17</Day></ArticleDate>',
  title=validTitle, tags='', corrections='',
}={})=>`<PubmedArticle><MedlineCitation><PMID Version="1">${pmid}</PMID><Article><ArticleTitle>${title}</ArticleTitle>
  <Journal><Title>Source Journal</Title></Journal><AuthorList><Author><ForeName>Test</ForeName><LastName>Author</LastName></Author></AuthorList>
  <Abstract><AbstractText>This publisher text must never enter any result.</AbstractText></Abstract>
  ${tags}${event}</Article>${corrections}</MedlineCitation>
  <PubmedData><ArticleIdList><ArticleId IdType="doi">${doi}</ArticleId></ArticleIdList></PubmedData></PubmedArticle>`;
const pubset=(...papers)=>`<?xml version="1.0" ?>\n<!DOCTYPE PubmedArticleSet PUBLIC "-//NLM//DTD PubMedArticle, 1st January 2025//EN" "https://dtd.nlm.nih.gov/ncbi/pubmed/out/pubmed_250101.dtd">\n<PubmedArticleSet>${papers.join('')}</PubmedArticleSet>`;
test('PubMed returns only exact IDs, DOI and explicit electronic date; drops abstract', () => {
  const rows=parsePubmedEeg(pubset(pubmed('1'),pubmed('222',{doi:'10.9999/other'})),{ids:['1'],today});
  assert.deepEqual(rows,[{id:'doi:10.9999/example.1',doi:'10.9999/example.1',title:validTitle,published:'2026-11-17',
    authors:['Test Author'],venue:'Source Journal',source:'pubmed',url:'https://doi.org/10.9999/example.1',pmid:'1'}]);
  assert.equal(JSON.stringify(rows).includes('publisher text'),false);
  const conflict=pubset(pubmed('1'),pubmed('1',{doi:'10.9999/other'}));
  assert.deepEqual(parsePubmedEeg(conflict,{ids:['1'],today}),[]);
});

test('PubMed excludes retractions, non-clinical word matches, imprecise dates and invalid DOIs', () => {
  const rows=parsePubmedEeg(pubset(
    pubmed('1',{tags:'<PublicationType UI="fake">Retracted Publication</PublicationType>'}),
    pubmed('2',{corrections:'<CommentsCorrections RefType="RetractionIn"></CommentsCorrections>'}),
    pubmed('3',{event:'<PubDate><Year>2026</Year><MedlineDate>December</MedlineDate></PubDate>'}),
    pubmed('4',{event:'<ArticleDate DateType="Electronic"><Year>2025</Year><Month>11</Month><Day>17</Day></ArticleDate>'}),
    pubmed('5',{title:'EEG detection of cortical spreading depression in a fictional sample'}),
    pubmed('6',{doi:'invalid/example.1'})),{ids:['1','2','3','4','5','6'],today,minDay:'2025-01-01'});
  assert.deepEqual(rows,[]);
  assert.throws(()=>parsePubmedEeg(pubset(pubmed('1')).replace('PubmedArticleSet PUBLIC','PubmedArticleSet [<!ENTITY e "bad">] PUBLIC'),{ids:['1'],today}),/Unexpected/);
});

test('PubMed query is bounded, public, network/parse failures remain unknown and empty avoids the second call', async () => {
  const requests=[];
  const get=url=>{ requests.push(url);
    return url.pathname.endsWith('esearch.fcgi') ? '{"esearchresult":{"idlist":["1","1"]}}' : pubset(pubmed('1'));
  };
  assert.equal((await fetchPubmedEeg({now, minDay:'2023-01-01', get, spacing:0})).length,1);
  assert.equal(requests.length,2);
  assert.equal(requests[0].origin,'https://eutils.ncbi.nlm.nih.gov');
  assert.match(requests[0].searchParams.get('term'),/2025\/12\/01:2026\/12\/12\[epdt\]$/);
  assert.equal(requests[0].searchParams.get('retmax'),'35');
  assert.equal(requests[1].searchParams.get('id'),'1');
  assert.deepEqual(await fetchPubmedEeg({now,spacing:0,get:()=> '{"esearchresult":{"idlist":[]}}'}),[]);
  await assert.rejects(fetchPubmedEeg({now,spacing:0,get:()=> {throw new Error('provider unavailable');}}),/provider unavailable/);
  await assert.rejects(fetchPubmedEeg({now,spacing:0,get:()=> '{"esearchresult":{"idlist":["https://evil.example"]}}'}),/Unexpected/);
  await assert.rejects(pubmedGet(new URL('https://eutils.ncbi.nlm.nih.gov.evil.example/entrez/eutils/esearch.fcgi')), /Unexpected/);
});

test('a reference DOI cannot stand in for the article DOI; conflicting withdrawal is not reintroduced', () => {
  const referenceOnly=pubmed('1').replace('<ArticleIdList>', '<ReferenceList><Reference><ArticleIdList>')
    .replace('</ArticleIdList>', '</ArticleIdList></Reference></ReferenceList>');
  assert.deepEqual(parsePubmedEeg(pubset(referenceOnly),{ids:['1'],today}),[]);
  const conflicted=pubset(pubmed('1'),pubmed('2',{corrections:'<CommentsCorrections RefType="RetractionIn" />'}));
  assert.deepEqual(parsePubmedEeg(conflicted,{ids:['1','2'],today}),[]);
});
