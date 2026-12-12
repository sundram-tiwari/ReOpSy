import { StyleSheet, View } from 'react-native';
import { paperAccessLinks } from '../logic/paperAccess';
import { T } from '../ui/kit';
import { radius, space, useTheme } from '../ui/theme';
import type { Paper } from '../types';
import { PaperEvidence, PaperEvidenceLink } from './PaperEvidence';

export function PaperAccess({ paper, onOpen }: {
  paper: Paper;
  onOpen: (url: string) => void;
}) {
  const { c } = useTheme();
  const links = paperAccessLinks(paper);
  return (
    <>
      {links.length ? (
        <View style={[styles.section, { borderColor: c.rule, backgroundColor: c.surface }]}>
          <T v="heading" accessibilityRole="header" style={styles.title}>Read the paper</T>
          {links.map(({ label, url }) => <PaperEvidenceLink key={label} item={{ label, url }} onOpen={onOpen} />)}
        </View>
      ) : null}
      <PaperEvidence paper={paper} onOpen={onOpen} />
    </>
  );
}

const styles = StyleSheet.create({
  section: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.m, marginBottom: space.m },
  title: { paddingHorizontal: space.m, paddingVertical: space.s },
});
