import { useMemo, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useNav } from '../navigation/types';
import { useAuth } from '../hooks/useAuth';
import { useAppState } from '../state/AppState';
import { config } from '../config';
import { cleanText } from '../logic/cardView';
import { normalizePrivateTopicLabel, PRIVATE_TOPIC_MAX_LENGTH, privateTopicMatches, validatePrivateTopicLabel } from '../logic/privateTopics';
import { Button, Card, IconButton, ListRow, Screen, SectionTitle, Sheet, T, TextField } from '../ui/kit';
import { space, useTheme } from '../ui/theme';

type Preview = { kind: 'search'; label: string } | { kind: 'saved'; id: string } | { kind: 'preset'; slug: string };

const countText = (n: number) => `${n} ${n === 1 ? 'match' : 'matches'} in this catalog`;

/** Reset query drafts and pending UI on an auth transition, even in a kept-alive tab. */
export function TopicsList() {
  const { user, loading } = useAuth();
  return <ScopedTopicsList key={user ? `user:${user.uid}` : loading ? 'loading' : 'guest'} />;
}

function ScopedTopicsList() {
  const nav = useNav();
  const { c } = useTheme();
  const {
    state, feed, liveFeed, toggleTopic, privateTopics, privateTopicsReady, addPrivateTopic,
    togglePrivateTopic, removePrivateTopic, discoveryEnabled, setDiscoveryEnabled,
  } = useAppState();
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const preset = preview?.kind === 'preset' ? config.topics.find((t) => t.slug === preview.slug) : null;
  const saved = preview?.kind === 'saved' ? privateTopics.find((t) => t.id === preview.id) : null;
  const lookupLabel = preview?.kind === 'search' ? preview.label : saved?.label;
  const lookup = useMemo(() => lookupLabel ? privateTopicMatches(feed, lookupLabel) : [], [lookupLabel, feed]);
  const counts = useMemo(() => Object.fromEntries(privateTopics.map((t) => [t.id, privateTopicMatches(feed, t.label).length])),
    [privateTopics, feed]);
  const papers = (preset ? feed[preset.slug] || [] : lookup).slice(0, 5);

  const close = () => { setError(null); setPreview(null); };
  const action = async (change: () => Promise<void>, after?: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await change();
      after?.();
    } catch (e) {
      const message = e instanceof Error && /^(Enter a research term|Use up to|You can keep)/.test(e.message) ? e.message : 'Could not save topic settings on this device. Try again.';
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <SectionTitle>Private topics</SectionTitle>
      <Card style={styles.intro}>
        <T tone="muted">Find papers in ReOpSy’s public catalog. Your search and saved topics stay on this device and are never added to your public profile.</T>
        <TextField label="Research topic" value={query}
          onChangeText={(value) => { setQuery(value); setError(null); }}
          placeholder="e.g. Urban heat islands" autoCapitalize="none" maxLength={PRIVATE_TOPIC_MAX_LENGTH}
          error={!preview ? error : null} />
        <Button label="Preview matches" icon="search" disabled={!privateTopicsReady || !query.trim()} onPress={() => {
          const problem = validatePrivateTopicLabel(query);
          setError(problem);
          if (!problem) setPreview({ kind: 'search', label: normalizePrivateTopicLabel(query) });
        }} />
      </Card>

      {privateTopics.map((t) => (
        <ListRow
          key={t.id}
          title={t.label}
          icon={t.active ? 'bookmark' : 'pause-circle'}
          subtitle={`${t.active ? 'Following' : 'Paused'} · ${countText(counts[t.id] ?? 0)}`}
          onPress={() => { setError(null); setPreview({ kind: 'saved', id: t.id }); }}
        />
      ))}

      <SectionTitle>Discovery</SectionTitle>
      <ListRow
        title="Include outside-topic papers"
        subtitle="When there is room, Today can show one clearly labeled extra. It is not counted as a topic match."
        right={<Switch value={discoveryEnabled} accessibilityLabel="Include outside-topic papers" disabled={!privateTopicsReady || busy}
          trackColor={{ true: c.accent, false: c.rule }}
          onValueChange={(value) => { void action(() => setDiscoveryEnabled(value)); }} />}
      />

      <SectionTitle>Preset topics</SectionTitle>
      {config.topics.map((t) => {
        const on = state.followedTopics.includes(t.slug);
        const n = (feed[t.slug] || []).length;
        return (
          <ListRow
            key={t.slug}
            title={t.label}
            subtitle={`${t.blurb} · ${n} paper${n === 1 ? '' : 's'} now`}
            onPress={() => { setError(null); setPreview({ kind: 'preset', slug: t.slug }); }}
            right={on ? <T v="caption" tone="muted">Following</T> : null}
          />
        );
      })}

      <Sheet visible={Boolean(preset || lookupLabel)} title={preset?.label || lookupLabel || 'Topic'} onClose={close}>
        <View style={styles.sheet}>
          <T v="small" tone="muted">{preset ? 'A sample of what this topic sends you.' : countText(lookup.length)}</T>
          {!preset && !liveFeed ? <T v="caption" tone="muted">Sample catalog · not a live database search</T> : null}
          {papers.length === 0 ? (
            <T tone="muted">{preset
              ? 'No papers pass the quality check for this topic right now.'
              : 'No matching papers in this catalog yet. You can still follow this topic for future updates.'}</T>
          ) : (
            <Card style={styles.paperList}>
              {papers.map((p) => (
                <ListRow key={p.id} title={cleanText(p.headline || p.originalTitle)}
                  subtitle={[p.year, p.venue].filter(Boolean).join(' · ')}
                  onPress={() => { close(); nav.navigate('Paper', { paperId: p.id }); }} />
              ))}
            </Card>
          )}
          {lookup.length > papers.length ? <T v="caption" tone="muted">Showing the first {papers.length} matches.</T> : null}
          {error ? <View accessibilityLiveRegion="polite"><T tone="bad">{error}</T></View> : null}
          {preset ? (
            <Button
              label={state.followedTopics.includes(preset.slug) ? 'Unfollow' : 'Follow this topic'}
              kind={state.followedTopics.includes(preset.slug) ? 'secondary' : 'primary'}
              onPress={() => toggleTopic(preset.slug)}
            />
          ) : saved ? (
            <>
              <Button label={saved.active ? 'Pause topic' : 'Resume topic'} kind="secondary" loading={busy}
                onPress={() => { void action(() => togglePrivateTopic(saved.id)); }} />
              <Button label="Remove private topic" kind="danger" disabled={busy}
                onPress={() => { void action(() => removePrivateTopic(saved.id), close); }} />
            </>
          ) : preview?.kind === 'search' ? (
            <Button label="Follow private topic" icon="bookmark" loading={busy}
              onPress={() => { void action(() => addPrivateTopic(preview.label), () => { setQuery(''); close(); }); }} />
          ) : null}
        </View>
      </Sheet>
    </View>
  );
}

export function TopicsScreen() {
  const nav = useNav();
  return (
    <Screen title="Topics" left={<IconButton icon="arrow-left" label="Back" onPress={() => nav.goBack()} />}>
      <TopicsList />
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: { gap: space.s },
  sheet: { gap: space.m },
  paperList: { paddingVertical: 0 },
});
