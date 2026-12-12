import { useCallback, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from '@react-navigation/native';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { LibraryEntry, LibraryStatus, MatrixRow } from '../types';
import { useAppState } from '../state/AppState';
import { useAuth } from '../hooks/useAuth';
import { TabParamList, useNav } from '../navigation/types';
import { cleanText, formatAuthors } from '../logic/cardView';
import { EMPTY_MATRIX, MATRIX_COLUMNS, shortCitation, toBibTeX, toMarkdown, toMatrixCSV, toRIS } from '../logic/exporters';
import { buildSurveyTex } from '../logic/overleaf';
import { providerSurveyTex, scopedLibraryExport } from '../logic/exportScope';
import { shareTextFile } from '../platform/files';
import { openInOverleaf } from '../platform/overleaf';
import { sendToZotero, type ZoteroDelivery } from '../platform/zoteroClient';
import { Button, Chip, EmptyState, ListRow, Screen, Segmented, Sheet, T, TextField } from '../ui/kit';
import { space } from '../ui/theme';
import { useToast } from '../ui/Toast';

const TABS: { key: LibraryStatus; label: string }[] = [
  { key: 'saved', label: 'Saved' },
  { key: 'later', label: 'Read later' },
  { key: 'survey', label: 'Survey' },
];

function filledCount(e: LibraryEntry): number {
  const m = e.matrix || e.paper.matrixRow;
  return m ? Object.values(m).filter(Boolean).length : 0;
}

export function LibraryScreen({ navigation: tabs, route }: BottomTabScreenProps<TabParamList, 'Library'>) {
  const nav = useNav();
  const toast = useToast();
  const { user } = useAuth();
  const { state, updateEntry, noteExport, setSurveyTitle } = useAppState();
  const [tab, setTab] = useState<LibraryStatus>('saved');
  const [search, setSearch] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [editing, setEditing] = useState<LibraryEntry | null>(null);
  const [draft, setDraft] = useState<MatrixRow>(EMPTY_MATRIX);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [includePrivate, setIncludePrivate] = useState(false);
  const [zoteroReceipt, setZoteroReceipt] = useState<{ accountId: string; delivery: ZoteroDelivery } | null>(null);
  const zotero = state.zotero;
  const zoteroResult = zoteroReceipt?.accountId === zotero?.userId ? zoteroReceipt?.delivery : null;
  const showExport = () => { setOnlyMatches(false); setIncludePrivate(false); setExportOpen(true); };
  const closeExport = () => { if (!busy) { setIncludePrivate(false); setOnlyMatches(false); setExportOpen(false); } };

  const counts = useMemo(() => {
    const c: Record<LibraryStatus, number> = { saved: 0, later: 0, survey: 0 };
    for (const e of state.library) c[e.status]++;
    return c;
  }, [state.library]);

  useFocusEffect(useCallback(() => {
    if (!route.params?.openSurveyExport) return;
    setTab('survey');
    setSearch('');
    setOnlyMatches(false);
    setIncludePrivate(false);
    setExportOpen(counts.survey > 0);
    tabs.setParams({ openSurveyExport: false });
  }, [counts.survey, route.params?.openSurveyExport, tabs]));

  const entries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.library
      .filter((e) => e.status === tab)
      .filter((e) => !q || `${e.paper.originalTitle} ${e.paper.headline || ''} ${(e.paper.authors || []).join(' ')} ${e.note || ''}`.toLowerCase().includes(q));
  }, [state.library, tab, search]);

  const exportEntries = useMemo(() => scopedLibraryExport(
    state.library, tab, onlyMatches && search.trim() ? new Set(entries.map((e) => e.paper.id)) : undefined,
  ), [entries, onlyMatches, search, state.library, tab]);

  const deliver = async (batch: LibraryEntry[], previous?: ZoteroDelivery) => {
    if (!zotero || !batch.length || busy) return;
    setBusy('zotero');
    try {
      const newResult = await sendToZotero(zotero, batch);
      const result = previous ? {
        saved: previous.saved + newResult.saved, unchanged: previous.unchanged + newResult.unchanged,
        rejected: newResult.rejected, unknown: [...previous.unknown, ...newResult.unknown],
        notAttempted: previous.notAttempted + newResult.notAttempted,
      } : newResult;
      setZoteroReceipt({ accountId: zotero.userId, delivery: result });
      if (newResult.saved) noteExport();
    } catch (err) {
      toast((err as Error)?.message || 'Zotero is unavailable.');
    } finally { setBusy(null); }
  };

  const openEditor = (e: LibraryEntry) => {
    setEditing(e);
    setDraft({ ...EMPTY_MATRIX, ...(e.matrix || e.paper.matrixRow || {}) });
    setNote(e.note || '');
  };

  const run = async (key: string, fn: () => Promise<void> | void, done: string) => {
    if (exportEntries.length === 0) {
      toast('Nothing to export in this tab.');
      return;
    }
    setBusy(key);
    try {
      await fn();
      noteExport();
      toast(done);
    } catch (err) {
      toast((err as Error)?.message || 'Export failed. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const stamp = new Date().toISOString().slice(0, 10);
  const papers = exportEntries.map((e) => e.paper);
  const surveyTex = () => buildSurveyTex(exportEntries, { title: state.surveyTitle, author: user?.displayName || undefined });
  const tabLabel = TABS.find((t) => t.key === tab)!.label;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.m }}>
        <T v="title" accessibilityRole="header" style={{ flex: 1 }}>
          Library
        </T>
        <Button kind="secondary" icon="download" label="Export" onPress={showExport} />
      </View>
      <Segmented options={TABS.map((t) => ({ key: t.key, label: `${t.label} ${counts[t.key]}` }))} value={tab} onChange={setTab} />
      <View style={{ marginTop: space.l }}>
        <TextField label="Search your library" value={search} onChangeText={setSearch} placeholder="Title, author or note" autoCapitalize="none" />
      </View>

      {tab === 'survey' && (
        <TextField label="Survey title (used for Overleaf)" value={state.surveyTitle} onChangeText={setSurveyTitle} maxLength={120} />
      )}

      {entries.length === 0 ? (
        <EmptyState
          icon={tab === 'survey' ? 'grid' : 'bookmark'}
          title={search ? 'No matches' : tab === 'survey' ? 'Your survey is empty' : `Nothing in ${tabLabel.toLowerCase()} yet`}
          body={
            search
              ? 'Try another word.'
              : tab === 'survey'
                ? 'Tap Survey on a card in Today. Each paper becomes a row in your literature matrix.'
                : 'Tap Save on a card in Today to keep it here.'
          }
        />
      ) : (
        entries.map((e) => (
          <ListRow
            key={e.paper.id}
            title={cleanText(e.paper.headline || e.paper.originalTitle)}
            subtitle={`${formatAuthors(e.paper.authors, e.paper.authorCount)}${e.paper.year ? ` · ${e.paper.year}` : ''}${
              tab === 'survey' ? ` · matrix ${filledCount(e)}/6` : ''
            }${e.note ? ' · has note' : ''}`}
            onPress={() => nav.navigate('Paper', { paperId: e.paper.id, paperSource: 'saved' })}
            right={
              <Pressable onPress={() => openEditor(e)} accessibilityRole="button" accessibilityLabel="Edit notes and matrix" hitSlop={8}>
                <Chip label={tab === 'survey' ? 'Matrix' : 'Note'} icon="edit-2" />
              </Pressable>
            }
          />
        ))
      )}

      <Sheet visible={exportOpen} title={`Export ${tabLabel} (${exportEntries.length})`} onClose={closeExport}>
        <T tone="muted" style={{ marginBottom: space.m }}>
          Exporting {onlyMatches && search.trim() ? 'the matching papers' : 'all papers'} in {tabLabel}. No other library tab is included.
        </T>
        {search.trim() ? (
          <Segmented options={[{ key: 'all', label: 'Entire tab' }, { key: 'matches', label: `Search matches ${entries.length}` }]}
            value={onlyMatches ? 'matches' : 'all'} onChange={(value) => setOnlyMatches(value === 'matches')} />
        ) : null}
        <View style={{ gap: space.s }}>
          <Button kind="secondary" icon="file-text" label="BibTeX (.bib) for LaTeX" loading={busy === 'bib'}
            onPress={() => run('bib', () => shareTextFile(`reopsy-${tab}-${stamp}.bib`, 'application/x-bibtex', toBibTeX(papers)), 'BibTeX exported.')} />
          <Button kind="secondary" icon="file-text" label="RIS for Zotero, Mendeley, EndNote" loading={busy === 'ris'}
            onPress={() => run('ris', () => shareTextFile(`reopsy-${tab}-${stamp}.ris`, 'application/x-research-info-systems', toRIS(exportEntries)), 'RIS exported.')} />
          <Button kind="secondary" icon="grid" label="Literature matrix (.csv) for Sheets/Excel" loading={busy === 'csv'}
            onPress={() => run('csv', () => shareTextFile(`reopsy-matrix-${stamp}.csv`, 'text/csv', toMatrixCSV(exportEntries)), 'Matrix exported.')} />
          <Button kind="secondary" icon="hash" label="Markdown for Notion or Obsidian" loading={busy === 'md'}
            onPress={() => run('md', () => shareTextFile(`reopsy-${tab}-${stamp}.md`, 'text/markdown', toMarkdown(exportEntries, tabLabel)), 'Markdown exported.')} />
          <Button kind="secondary" icon="copy" label="Copy citations" loading={busy === 'copy'}
            onPress={() => run('copy', () => Clipboard.setStringAsync(papers.map(shortCitation).join('\n')).then((copied) => { if (!copied) throw new Error('Clipboard could not copy these citations.'); }), 'Citations copied.')} />
          {tab === 'survey' ? (
            <View style={{ gap: space.s, marginTop: space.s }}>
              <T v="small" tone="muted">Overleaf receives the survey's citations. Your notes, matrix, custom title and display name stay out unless you choose to include them.</T>
              <Segmented options={[{ key: 'citations', label: 'Citations only' }, { key: 'private', label: 'Include private details' }]}
                value={includePrivate ? 'private' : 'citations'} onChange={(value) => setIncludePrivate(value === 'private')} />
              <Button icon="edit-3" label={includePrivate ? 'Send survey and private details to Overleaf' : 'Open citations in Overleaf'} loading={busy === 'overleaf'} disabled={!exportEntries.length || busy !== null}
                onPress={() => run('overleaf', () => openInOverleaf(providerSurveyTex(exportEntries, { includePrivate, title: state.surveyTitle, author: user?.displayName || undefined })), 'Overleaf hand-off opened.')} />
              <Button kind="secondary" icon="download" label="Download full LaTeX (.tex)" loading={busy === 'tex'} disabled={!exportEntries.length || busy !== null}
                onPress={() => run('tex', () => shareTextFile('main.tex', 'application/x-tex', surveyTex()), 'LaTeX hand-off opened.')} />
            </View>
          ) : null}
          {zotero ? (
            <>
              <T v="small" tone="muted">Zotero receives paper metadata only. Library notes and matrix entries are not sent.</T>
              {zoteroResult ? (
                <>
                  <T v="small">{zoteroResult.saved} added · {zoteroResult.unchanged} unchanged · {zoteroResult.rejected.length} rejected{zoteroResult.notAttempted ? ` · ${zoteroResult.notAttempted} not sent` : ''}</T>
                  {zoteroResult.unknown.length ? <T v="small">Zotero didn't confirm {zoteroResult.unknown.length}. Check the destination library before starting another send. These papers will not be retried.</T> : null}
                  {zoteroResult.rejected.length ? <Button kind="secondary" label={`Retry ${zoteroResult.rejected.length} rejected only`} loading={busy === 'zotero'} disabled={busy !== null}
                    onPress={() => deliver(zoteroResult.rejected, zoteroResult)} /> : null}
                  {!zoteroResult.unknown.length ? <Button kind="ghost" label="Clear Zotero receipt" disabled={busy !== null} onPress={() => setZoteroReceipt(null)} /> : null}
                </>
              ) : <Button icon="upload-cloud" label={`Send metadata to Zotero (${zotero.username || 'connected'})`} loading={busy === 'zotero'} disabled={!exportEntries.length || busy !== null} onPress={() => deliver(exportEntries)} />}
            </>
          ) : (
            <Button kind="ghost" icon="link" label="Connect Zotero to send directly" onPress={() => { closeExport(); tabs.navigate('You'); }} />
          )}
        </View>
      </Sheet>

      <Sheet visible={Boolean(editing)} title="Notes and matrix" onClose={() => setEditing(null)}>
        {editing ? (
          <View>
            <T v="small" tone="muted" style={{ marginBottom: space.l }}>
              {cleanText(editing.paper.headline || editing.paper.originalTitle)}
            </T>
            <TextField label="Your note" value={note} onChangeText={setNote} multiline maxLength={1000} />
            {MATRIX_COLUMNS.map((col) => (
              <TextField
                key={col.key}
                label={col.label}
                value={draft[col.key]}
                onChangeText={(v) => setDraft((d) => ({ ...d, [col.key]: v }))}
                maxLength={200}
              />
            ))}
            <Button
              label="Save"
              onPress={() => {
                updateEntry(editing.paper.id, { note: note.trim(), matrix: draft });
                setEditing(null);
                toast('Saved.');
              }}
            />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
