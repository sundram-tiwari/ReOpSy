import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { Paper } from '../types';
import { newerRevision, paperNotices, paperReferences, studyEvidence } from '../logic/paperEvidence';
import type { EvidenceLink } from '../logic/paperEvidence';
import { T } from '../ui/kit';
import { radius, space, useTheme } from '../ui/theme';

type OnOpen = (url: string) => void;

export function PaperEvidenceLink({ item, onOpen }: { item: EvidenceLink; onOpen: OnOpen }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={item.label}
      accessibilityHint="Opens outside ReOpSy"
      {...(Platform.OS === 'web'
        ? { href: item.url, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } }
        : { onPress: () => onOpen(item.url) })}
      style={({ pressed }) => [styles.link, { borderColor: c.rule }, pressed && { opacity: 0.65 }]}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="small" tone="accent">{item.label}</T>
        {item.context ? <T v="caption" tone="muted">{item.context}</T> : null}
      </View>
      <Feather name="external-link" color={c.accent} size={16} importantForAccessibility="no" />
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={[styles.section, { borderColor: c.rule, backgroundColor: c.surface }]}>
      <T v="heading" accessibilityRole="header" style={styles.heading}>{title}</T>
      {children}
    </View>
  );
}

function References({ paper, onOpen }: { paper: Paper; onOpen: OnOpen }) {
  const { c } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const refs = paperReferences(paper);
  if (!refs?.items.length) return null;
  return (
    <View style={[styles.section, { borderColor: c.rule, backgroundColor: c.surface }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="References"
        accessibilityState={{ expanded }}
        aria-expanded={expanded}
        onPress={() => setExpanded(value => !value)}
        style={({ pressed }) => [styles.toggle, pressed && { opacity: 0.65 }]}
      >
        <T v="heading" style={{ flex: 1 }}>References</T>
        <T v="caption" tone="muted">{refs.items.length}</T>
        <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={c.muted} importantForAccessibility="no" />
      </Pressable>
      {expanded ? (
        <View>
          <T v="caption" tone="muted" style={styles.heading}>Selected references from this article. Not the full bibliography.</T>
          {refs.items.map(item => <PaperEvidenceLink key={item.url} item={item} onOpen={onOpen} />)}
          <PaperEvidenceLink item={{ label: 'Check the citing article', url: refs.sourceUrl }} onOpen={onOpen} />
        </View>
      ) : null}
    </View>
  );
}

export function PaperEvidence({ paper, onOpen }: { paper: Paper; onOpen: OnOpen }) {
  const notice = paperNotices(paper);
  const version = newerRevision(paper);
  const study = studyEvidence(paper);
  return (
    <>
      {notice.length ? (
        <Section title="Publication notice">
          {notice.map(item => (
            <PaperEvidenceLink key={item.url} item={{ label: item.kind, context: `Publisher notice · ${item.issuedOn}`, url: item.url }} onOpen={onOpen} />
          ))}
        </Section>
      ) : null}
      {version ? <Section title="Version history"><PaperEvidenceLink item={version} onOpen={onOpen} /></Section> : null}
      <References key={`${paper.id}:${paper.url}`} paper={paper} onOpen={onOpen} />
      {study?.evaluation ? <Section title="Evidence check"><PaperEvidenceLink item={study.evaluation} onOpen={onOpen} /></Section> : null}
      {study?.datasets?.length ? (
        <Section title="Data and reproducibility">
          {study.datasets.map(item => <PaperEvidenceLink key={item.url} item={item} onOpen={onOpen} />)}
        </Section>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  section: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.m, marginBottom: space.m },
  heading: { paddingHorizontal: space.m, paddingVertical: space.s },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m, minHeight: 44 },
  link: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m, paddingVertical: space.s, minHeight: 44, borderTopWidth: StyleSheet.hairlineWidth },
});
