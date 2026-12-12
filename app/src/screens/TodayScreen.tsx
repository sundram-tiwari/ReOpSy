import { useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useAppState } from '../state/AppState';
import { deckProgress, todaySummary } from '../logic/triage';
import { dueItems } from '../logic/recall';
import { effectiveStreak } from '../logic/streak';
import { formatDay } from '../logic/date';
import { config, topicLabel } from '../config';
import { privateTopicLabel } from '../logic/privateTopics';
import { sharePaperMessage } from '../logic/paperShare';
import { FeedAnchor, feedIndex } from '../logic/feedPager';
import { NotRelevantReason } from '../types';
import { useNav } from '../navigation/types';
import { DesktopToday, useTodayColumns } from '../components/DesktopToday';
import type { TodayPaper } from '../components/DesktopToday';
import { DailyBriefSheet } from '../components/DailyBriefSheet';
import { FeedPager } from '../components/FeedPager';
import { FeedPaperPreview } from '../components/FeedPaperPreview';
import { PaperAccess } from '../components/PaperAccess';
import { PaperToWatch } from '../components/PaperToWatch';
import { PaperCardView } from '../components/PaperCardView';
import { TriageBar, TriageChoice } from '../components/TriageBar';
import { ReportSummarySheet } from '../components/ReportSheets';
import { Button, Card, Chip, EmptyState, IconButton, ProgressRing, Screen, Sheet, T } from '../ui/kit';
import { space } from '../ui/theme';
import { useToast } from '../ui/Toast';

const REASONS: { key: NotRelevantReason; label: string }[] = [
  { key: 'off_topic', label: 'Off-topic for me' },
  { key: 'low_quality', label: 'Low quality' },
  { key: 'already_know', label: 'Already read it' },
];

export function TodayScreen() {
  const nav = useNav();
  const tabs = useNavigation<any>();
  const toast = useToast();
  const focused = useIsFocused();
  const columns = useTodayColumns();
  const { deck, state, today, feed, liveFeed, privateTopics, followedTopicsForReading, triagePaper, undoLastTriage } = useAppState();
  const [anchor, setAnchor] = useState<(FeedAnchor & { day: string }) | undefined>();
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [detailsFor, setDetailsFor] = useState<string | null>(null);
  const [briefOpen, setBriefOpen] = useState(false);
  const [watchDay, setWatchDay] = useState<string | null>(null);
  const [browseOpen, setBrowseOpen] = useState(false);

  const progress = deckProgress(deck, state.triage, today);
  const watchUnlocked = progress.done >= 5 && progress.total >= 6;
  const watchOpen = watchDay === today && watchUnlocked;
  const unread = useMemo(
    () => deck.map((card, deckIndex) => ({ ...card, deckIndex, paperId: card.paper.id }))
      .filter((card) => state.triage[card.paperId]?.day !== today),
    [deck, state.triage, today],
  );
  const index = feedIndex(unread, anchor?.day === today ? anchor : undefined);
  const current = index >= 0 ? unread[index] : null;
  const paperIds = useMemo(() => unread.map((card) => card.paperId), [unread]);
  const goTo = useCallback((page: number) => {
    const next = unread[page];
    if (next) setAnchor({ day: today, paperId: next.paperId, deckIndex: next.deckIndex });
  }, [today, unread]);
  const streak = effectiveStreak(state.streak, today);
  const recallDue = useMemo(() => dueItems(state.recallQueue, today).length, [state.recallQueue, today]);

  const focusCard = (card: TodayPaper) => setAnchor({ day: today, paperId: card.paperId, deckIndex: card.deckIndex });
  const shareCard = (card: TodayPaper) => {
    const message = sharePaperMessage(card.paper, config.webAppUrl);
    if (Platform.OS === 'web') {
      Clipboard.setStringAsync(message).then((copied) => toast(copied ? 'Citation and link copied.' : 'Could not copy the citation.')).catch(() => toast('Could not copy the citation.'));
    } else {
      Share.share({ message }).catch(() => {});
    }
  };
  const decide = (card: TodayPaper, choice: TriageChoice, reason?: NotRelevantReason) => {
    if (choice === 'not_relevant' && !reason) {
      setReasonFor(card.paperId);
      return;
    }
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
    const action = choice === 'skip' ? 'seen' : choice === 'save' ? 'saved' : choice === 'survey' ? 'survey' : 'not_relevant';
    focusCard(card);
    triagePaper(card.paper, action, reason);
    const msg =
      action === 'saved' ? (state.recallQueue.some((item) => item.paperId === card.paperId)
        ? 'Saved to your library.' : 'Saved. Your recall question is due tomorrow.')
      : action === 'survey' ? 'Added to your survey.'
      : action === 'not_relevant' ? 'Paper hidden.'
      : 'Skipped.';
    toast(msg, { label: 'Undo', onPress: () => {
      focusCard(card);
      undoLastTriage();
    } });
  };

  const header = (
    <View style={styles.header}>
      <View style={{ flex: 1 }}>
        <T v="title" accessibilityRole="header">
          Today
        </T>
        <T v="small" tone="muted">
          {formatDay(today)}
        </T>
      </View>
      {watchUnlocked ? <IconButton icon="star" label="Paper to watch" onPress={() => setWatchDay(today)} /> : null}
      <IconButton icon="file-text" label="Open research brief" onPress={() => setBriefOpen(true)} />
      {streak > 0 ? (
        <Chip label={`${streak}-day streak`} icon="zap" tone="accent" onPress={() => tabs.navigate('You')} />
      ) : null}
      {deck.length > 0 ? (
        <View style={{ marginLeft: space.m }}>
          <ProgressRing done={progress.done} total={progress.total} />
        </View>
      ) : null}
    </View>
  );

  const researchBrief = (<>
    <PaperToWatch visible={watchOpen && watchUnlocked} onClose={() => setWatchDay(null)}
      onSource={(url) => WebBrowser.openBrowserAsync(url).catch(() => toast('Could not open that link.'))} />
    <DailyBriefSheet
      visible={briefOpen}
      today={today}
      topics={feed}
      followed={followedTopicsForReading}
      topicLabelFor={(slug) => privateTopicLabel(slug, privateTopics) ?? topicLabel(slug)}
      isLive={!!liveFeed}
      generatedAt={liveFeed?.generatedAt ?? null}
      onClose={() => setBriefOpen(false)}
      onSource={(url) => WebBrowser.openBrowserAsync(url).catch(() => toast('Could not open that link.'))}
    />
  </>);

  if (deck.length === 0) {
    return (
      <Screen>
        {header}
        {researchBrief}
        <EmptyState
          icon="inbox"
          title="No unread papers for your topics"
          body="Try another topic to widen your deck, or open the research brief to check feed freshness."
          action={<Button label="Choose topics" icon="list" onPress={() => nav.navigate('Topics')} />}
        />
      </Screen>
    );
  }

  if (!current) {
    const s = todaySummary(state.triage, today);
    return (
      <Screen>
        {header}
        {researchBrief}
        <EmptyState icon="check-circle" title="You're caught up" body="That's today's deck. Check the research brief for the latest papers available." />
        <Card>
          <T v="label" tone="muted" style={{ marginBottom: space.s }}>
            Today
          </T>
          <T>
            {s.saved} saved · {s.survey} added to your survey · {s.notRelevant} not for you · {s.seen} skipped
          </T>
        </Card>
        <View style={{ gap: space.m, marginTop: space.l }}>
          {recallDue > 0 ? (
            <Button
              label={`Answer ${recallDue} recall question${recallDue === 1 ? '' : 's'}`}
              icon="repeat"
              onPress={() => nav.navigate('Recall')}
            />
          ) : (
            <T v="small" tone="muted" style={{ textAlign: 'center' }}>
              No recall questions due. Saved papers come back tomorrow as questions.
            </T>
          )}
          <Button kind="secondary" label="See what people you follow recommend" icon="users" onPress={() => tabs.navigate('Circles')} />
          <Button kind="ghost" label="Open your library" icon="book" onPress={() => tabs.navigate('Library')} />
        </View>
      </Screen>
    );
  }

  const reasonCard = unread.find((card) => reasonFor === card.paperId);
  const reportCard = unread.find((card) => reportFor === card.paperId);
  const detailsCard = unread.find((card) => detailsFor === card.paperId);
  const active = focused && !browseOpen && !briefOpen && !reasonCard && !reportCard && !detailsCard;
  return (
    <Screen scroll={false} padded={false}>
      {columns ? (
        <DesktopToday
          header={header}
          cards={unread}
          columns={columns}
          index={index}
          active={active}
          onSelect={goTo}
          onFocusCard={focusCard}
          onDetails={(card) => { focusCard(card); setDetailsFor(card.paperId); }}
          onOpen={(card) => { focusCard(card); void WebBrowser.openBrowserAsync(card.paper.url); }}
          onDiscuss={(card) => { focusCard(card); nav.navigate('Paper', { paperId: card.paperId, paperSource: 'today' }); }}
          onShare={shareCard}
          onReport={(card) => setReportFor(card.paperId)}
          onDecide={decide}
        />
      ) : <View style={styles.feed}>
        <View style={styles.feedHeader}>{header}</View>
        <FeedPager
          index={index}
          paperIds={paperIds}
          active={active}
          onChange={goTo}
          render={(page, height, isCurrent) => {
            const card = unread[page];
            return (
              <FeedPaperPreview
                paper={card.paper}
                serendipity={card.serendipity}
                height={height}
                isCurrent={isCurrent}
                onDetails={() => setDetailsFor(card.paperId)}
                onOpen={() => WebBrowser.openBrowserAsync(card.paper.url)}
                onDiscuss={() => nav.navigate('Paper', { paperId: card.paperId, paperSource: 'today' })}
                onShare={() => shareCard(card)}
                onReport={() => setReportFor(card.paperId)}
              />
            );
          }}
        />
        <Pressable
          style={({ pressed }) => [styles.pagePosition, pressed && { opacity: 0.65 }]}
          accessibilityRole="button"
          accessibilityLabel={`Browse papers. Unread paper ${index + 1} of ${unread.length}`}
          accessibilityHint="Opens previous and next controls"
          accessibilityState={{ expanded: browseOpen }}
          onPress={() => setBrowseOpen(true)}
        >
          <T v="caption" tone="muted" numberOfLines={1}>{`${index + 1} / ${unread.length} · Browse`}</T>
        </Pressable>
        <TriageBar onChoose={(choice) => decide(current, choice)} />
      </View>}

      {researchBrief}
      <Sheet visible={browseOpen && !columns} title="Browse papers" onClose={() => setBrowseOpen(false)}>
        <T tone="muted" style={{ marginBottom: space.m }}>{`Unread paper ${index + 1} of ${unread.length}`}</T>
        <View style={{ gap: space.s }}>
          <Button kind="secondary" label="Previous paper" disabled={index === 0}
            onPress={() => { goTo(index - 1); setBrowseOpen(false); }} />
          <Button kind="secondary" label="Next paper" disabled={index >= unread.length - 1}
            onPress={() => { goTo(index + 1); setBrowseOpen(false); }} />
        </View>
      </Sheet>
      <Sheet visible={!!reasonCard} title="Why is this not for you?" onClose={() => setReasonFor(null)}>
        <T tone="muted" style={{ marginBottom: space.m }}>
          Only this paper will be hidden. Your reason stays private and syncs if you sign in.
        </T>
        <View style={{ gap: space.s }}>
          {REASONS.map((r) => (
            <Button
              key={r.key}
              kind="secondary"
              label={r.label}
              onPress={() => {
                setReasonFor(null);
                if (reasonCard) decide(reasonCard, 'not_relevant', r.key);
              }}
            />
          ))}
        </View>
      </Sheet>
      <Sheet visible={!!detailsCard} title="Paper details" onClose={() => setDetailsFor(null)}>
        {detailsCard ? (
          <>
            <PaperAccess
              paper={detailsCard.paper}
              onOpen={(url) => { void WebBrowser.openBrowserAsync(url).catch(() => toast('Could not open that link.')); }}
            />
            <PaperCardView paper={detailsCard.paper} serendipity={detailsCard.serendipity} />
          </>
        ) : null}
      </Sheet>
      {reportCard ? <ReportSummarySheet paperId={reportCard.paperId} visible onClose={() => setReportFor(null)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.m },
  feed: { flex: 1, minHeight: 0, width: '100%', maxWidth: 500, alignSelf: 'center', overflow: 'hidden' },
  feedHeader: { paddingHorizontal: space.l },
  pagePosition: { minHeight: 34, minWidth: 120, alignSelf: 'center', flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
});
