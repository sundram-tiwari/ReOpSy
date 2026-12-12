import { View } from 'react-native';
import { Button, Sheet, T } from '../ui/kit';
import { space } from '../ui/theme';

const source = 'https://arxiv.org/abs/2608.19745v1';

export function PaperToWatch({ visible, onClose, onSource }: {
  visible: boolean; onClose: () => void; onSource: (url: string) => void;
}) {
  return (
    <Sheet visible={visible} title="Paper to watch" onClose={onClose}>
      <View style={{ gap: space.m }}>
        <T v="caption" tone="muted">From the reading room · arXiv preprint · August 2026</T>
        <T v="heading">Can two ways of distributing quantum keys share one link?</T>
        <T v="label">What the authors report</T>
        <T>Two independent systems operated on the same fiber and on a 620 m outdoor link in daylight.</T>
        <T v="label">What remains open</T>
        <T>The reported demonstration does not establish how the setup would perform on a larger, routinely operated network.</T>
        <T v="label">Why it might matter</T>
        <T>If it scales, networks could serve links with different needs without duplicating as much infrastructure.</T>
        <Button label="Open original preprint" kind="secondary" icon="external-link" onPress={() => onSource(source)} />
        <Button label="Back to reading" kind="ghost" onPress={onClose} />
      </View>
    </Sheet>
  );
}
