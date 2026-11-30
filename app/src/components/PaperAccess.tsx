import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { paperAccessLinks } from '../logic/paperAccess';
import { T } from '../ui/kit';
import { radius, space, useTheme } from '../ui/theme';
import type { Paper } from '../types';

export function PaperAccess({ paper, onOpen }: {
  paper: Paper;
  onOpen: (url: string) => void;
}) {
  const { c } = useTheme();
  const links = paperAccessLinks(paper);
  if (!links.length) return null;
  return (
    <View style={[styles.section, { borderColor: c.rule, backgroundColor: c.surface }]}>
      <T v="heading" accessibilityRole="header" style={styles.title}>Read the paper</T>
      {links.map(({ label, url }) => (
        <Pressable
          key={label}
          accessibilityRole="link"
          accessibilityLabel={label}
          accessibilityHint="Opens outside ReOpSy"
          {...(Platform.OS === 'web'
            ? { href: url, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } }
            : { onPress: () => onOpen(url) })}
          style={({ pressed }) => [styles.link, { borderColor: c.rule }, pressed && { opacity: 0.65 }]}
        >
          <T v="small" tone="accent" style={{ flex: 1 }}>{label}</T>
          <Feather name="external-link" size={16} color={c.accent} importantForAccessibility="no" />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.m, marginBottom: space.m },
  title: { paddingHorizontal: space.m, paddingVertical: space.s },
  link: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m, minHeight: 44, borderTopWidth: StyleSheet.hairlineWidth },
});
