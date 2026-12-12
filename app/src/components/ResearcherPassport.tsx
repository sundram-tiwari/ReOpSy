import { useEffect, useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Button, Card, ListRow, SectionTitle, Sheet, T, TextField } from '../ui/kit';
import { space } from '../ui/theme';
import { useToast } from '../ui/Toast';
import { shareTextFile } from '../platform/files';
import {
  blankResume, cleanResumeDraft, hasResumeContent, normalizeResumeDoi, parseResumeDraft, RESUME_LIMITS,
  resumeFieldError, resumePlainText, resumeStorageKey, type ResearchResume, type ResumeFields,
} from '../logic/researchResume';

type Panel = 'edit' | 'preview' | 'clear' | 'community' | 'publications';

export async function clearDeviceResearchResume(uid: string): Promise<void> {
  await AsyncStorage.removeItem(resumeStorageKey(uid));
}

export function ResearcherPassport({ uid }: { uid: string | null }) {
  const key = resumeStorageKey(uid);
  const toast = useToast();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [draft, setDraft] = useState<ResearchResume>(blankResume);
  const [stored, setStored] = useState<ResearchResume>(blankResume);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [workTitle, setWorkTitle] = useState('');
  const [workDoi, setWorkDoi] = useState('');
  const [workError, setWorkError] = useState('');
  const [editingDoi, setEditingDoi] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(key).then((raw) => {
      if (!active) return;
      const data = parseResumeDraft(raw);
      setStored(data);
      setDraft(data);
      setReady(true);
    }).catch(() => {
      if (active) setStorageError('Could not read your device draft. It has not been overwritten.');
    });
    return () => { active = false; };
  }, [key]);

  const resetWork = () => {
    setWorkTitle('');
    setWorkDoi('');
    setWorkError('');
    setEditingDoi(null);
  };
  const openDraft = () => {
    setDraft(stored);
    resetWork();
    setPanel('edit');
  };
  const close = () => { if (!busy) setPanel(null); };
  const update = (field: ResumeFields, value: string) => setDraft((data) => ({ ...data, [field]: value }));
  const input = (field: ResumeFields, label: string, placeholder: string, multiline?: boolean) => (
    <TextField label={label} value={draft[field]} onChangeText={(v) => update(field, v)} placeholder={placeholder}
      multiline={multiline} maxLength={RESUME_LIMITS[field]} error={resumeFieldError(field, draft[field])}
      autoCapitalize={['orcid', 'scholar', 'website'].includes(field) ? 'none' : 'sentences'} />
  );
  const pendingWork = Boolean(editingDoi || workDoi.trim() || workTitle.trim());
  const invalidLinks = (['orcid', 'scholar', 'website'] as const).some((f) => !!resumeFieldError(f, draft[f]));
  const canUseDraft = ready && !pendingWork && !invalidLinks;

  const addWork = () => {
    const doi = normalizeResumeDoi(workDoi);
    const title = workTitle.trim();
    if (!title || !doi) {
      setWorkError('Add a title and a DOI such as 10.1234/example.');
      return;
    }
    if (draft.works.some((p) => p.doi === doi && p.doi !== editingDoi)) {
      setWorkError('This DOI is already in your résumé.');
      return;
    }
    if (!editingDoi && draft.works.length >= RESUME_LIMITS.works) return;
    setDraft((data) => ({ ...data, works: editingDoi
      ? data.works.map((p) => p.doi === editingDoi ? { title, doi } : p)
      : [...data.works, { title, doi }] }));
    resetWork();
  };

  const save = async () => {
    if (!canUseDraft || busy) return;
    setBusy(true);
    try {
      const data = cleanResumeDraft(draft);
      if (hasResumeContent(data)) await AsyncStorage.setItem(key, JSON.stringify(data));
      else await AsyncStorage.removeItem(key);
      setStored(data);
      setDraft(data);
      setPanel(null);
      toast('Private résumé draft saved on this device.');
    } catch {
      toast('Could not save this draft on this device.');
    } finally {
      setBusy(false);
    }
  };

  const clearDraft = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      await AsyncStorage.removeItem(key);
      setDraft(blankResume());
      setStored(blankResume());
      setPanel(null);
      toast('The device draft was deleted.');
    } catch {
      toast('Could not delete the device draft.');
    } finally {
      setBusy(false);
    }
  };

  const exportDraft = async () => {
    if (!canUseDraft || !hasResumeContent(cleanResumeDraft(draft)) || busy) return;
    setBusy(true);
    try {
      await shareTextFile('reopsy-research-resume.txt', 'text/plain', resumePlainText(draft));
    } catch {
      toast('Could not export the résumé.');
    } finally {
      setBusy(false);
    }
  };

  const preview = cleanResumeDraft(draft);
  return (
    <>
      <SectionTitle>Research identity</SectionTitle>
      <ListRow icon="file-text" title="Private researcher résumé" subtitle={hasResumeContent(stored) ? 'Edit or export your device draft' : 'Build a résumé separate from your community name'} onPress={openDraft} />
      <ListRow icon="message-circle" title="Community XP" subtitle="Useful contributions, not reading activity" onPress={() => setPanel('community')} />
      <ListRow icon="award" title="Publication Aura" subtitle="Publication evidence, not popularity" onPress={() => setPanel('publications')} />

      <Sheet visible={!!panel} title={panel === 'preview' ? 'Résumé export preview'
        : panel === 'clear' ? 'Delete local résumé?' : panel === 'community' ? 'Community XP'
          : panel === 'publications' ? 'Publication Aura' : 'Private researcher résumé'} onClose={close}>
        {panel === 'edit' && (
          <View style={{ gap: space.s }}>
            <T v="small" tone="muted">
              Nothing here is posted to your community profile or synced to ReOpSy. The draft is stored on this device.
              {uid ? ' Sign in to this account to reopen its draft here.' : ' Anyone using guest mode in this same browser can reopen a guest draft.'}
            </T>
            {!ready
              ? <View accessibilityLiveRegion="polite"><T tone={storageError ? 'bad' : 'muted'}>{storageError || 'Opening device draft…'}</T></View>
              : <>
                {input('name', 'Résumé name', 'Name to use in your résumé')}
                {input('affiliation', 'Affiliation', 'Lab or institution')}
                {input('focus', 'Research focus', 'What you study, in your own words', true)}
                {input('orcid', 'ORCID iD (self-entered)', '0000-0002-1825-0097')}
                {input('scholar', 'Google Scholar profile (optional)', 'https://scholar.google.com/citations?user=…')}
                {input('website', 'Public website (optional)', 'https://…')}
                <SectionTitle>Selected publications</SectionTitle>
                <T v="small" tone="muted">A DOI points to the paper. Adding it here does not verify you as an author.</T>
                {draft.works.map((work, i) => (
                  <Card key={work.doi} style={{ gap: space.xs }}>
                    <T>{work.title}</T>
                    <T v="small" tone="muted" selectable>DOI: {work.doi} · Self-entered</T>
                    <Button kind="ghost" label={`Edit publication ${i + 1}`}
                      onPress={() => { setEditingDoi(work.doi); setWorkTitle(work.title); setWorkDoi(work.doi); setWorkError(''); }}
                      disabled={pendingWork} style={{ alignSelf: 'flex-start', maxWidth: '100%' }} />
                    <Button kind="ghost" label={`Remove publication ${i + 1}`} disabled={pendingWork}
                      onPress={() => setDraft((data) => ({ ...data, works: data.works.filter((p) => p.doi !== work.doi) }))}
                      style={{ alignSelf: 'flex-start', maxWidth: '100%' }} />
                  </Card>
                ))}
                {(editingDoi || draft.works.length < RESUME_LIMITS.works) ? (
                  <>
                    <TextField label="Publication title" value={workTitle} maxLength={RESUME_LIMITS.title} onChangeText={(v) => { setWorkTitle(v); setWorkError(''); }} />
                    <TextField label="Publication DOI" value={workDoi} maxLength={RESUME_LIMITS.doi} onChangeText={(v) => { setWorkDoi(v); setWorkError(''); }}
                      autoCapitalize="none" placeholder="10.1234/example" error={workError} />
                    <Button kind="secondary" label={editingDoi ? 'Update publication' : 'Add publication'} icon={editingDoi ? 'edit-2' : 'plus'} onPress={addWork} disabled={!pendingWork} />
                    {pendingWork ? <Button kind="ghost" label="Discard publication edits" onPress={resetWork} /> : null}
                  </>
                ) : <T v="caption" tone="muted">Maximum {RESUME_LIMITS.works} selected publications.</T>}
                <Button label="Save private draft" onPress={save} loading={busy} disabled={!canUseDraft} />
                <Button kind="secondary" label="Preview for export" onPress={() => setPanel('preview')} disabled={!canUseDraft || !hasResumeContent(preview) || busy} />
                {hasResumeContent(stored) ? <Button kind="ghost" label="Delete device draft" onPress={() => setPanel('clear')} disabled={busy} /> : null}
              </>}
          </View>
        )}
        {panel === 'preview' && (
          <View style={{ gap: space.m }}>
            <T v="small" tone="muted">Only the text below is exported. Check the names and links before sharing. Export does not publish a profile.</T>
            <Card><T selectable>{resumePlainText(preview)}</T></Card>
            <Button label="Export résumé as text" icon="download" onPress={exportDraft} loading={busy} disabled={!hasResumeContent(preview)} />
            <Button kind="secondary" label="Back to edit" onPress={() => setPanel('edit')} disabled={busy} />
          </View>
        )}
        {panel === 'clear' && (
          <View style={{ gap: space.m }}>
            <T>This removes the draft from this browser or device. It won’t change your community profile or a file you already exported.</T>
            <Button kind="danger" label="Delete local résumé" onPress={clearDraft} loading={busy} />
            <Button kind="secondary" label="Keep draft" onPress={() => setPanel('edit')} disabled={busy} />
          </View>
        )}
        {panel === 'community' && (
          <View style={{ gap: space.m }}>
            <T>Good contributions help another researcher: a useful explanation, a supported correction, or a reproducibility note others can follow.</T>
            <Card style={{ gap: space.xs }}>
              <T v="label" tone="muted">How XP will work</T>
              <T>Only qualifying community contributions can earn XP. Private reading, saved papers, self-votes, and follower counts do not count.</T>
            </Card>
            <T v="small" tone="muted">Scoring is not enabled. No XP is being awarded or ranked.</T>
          </View>
        )}
        {panel === 'publications' && (
          <View style={{ gap: space.m }}>
            <T>Publication Aura is for verified evidence of authorship. It is not a citation or journal-prestige score.</T>
            <Card style={{ gap: space.xs }}>
              <T v="label" tone="muted">Evidence needed</T>
              <T>An exact DOI and an authenticated ORCID iD matched to a listed author. Typed IDs and profile links do not qualify.</T>
            </Card>
            <T v="small" tone="muted">Automatic author verification is not enabled. Your résumé entries remain self-entered.</T>
            <Button kind="secondary" label="Open private résumé" onPress={openDraft} />
          </View>
        )}
      </Sheet>
    </>
  );
}
