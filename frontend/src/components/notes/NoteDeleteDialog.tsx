import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { Palette } from '@/constants/colors';
import { FontFamilies } from '@/constants/fonts';
import { usePopupMotion } from '@/hooks/use-ui-motion';

type Props = {
  open: boolean;
  deleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
};

export function NoteDeleteDialog({ open, deleting, error, onCancel, onConfirm }: Props) {
  const motion = usePopupMotion(open ? true : null);
  const close = () => { if (open && !deleting) onCancel(); };
  if (!motion.content) return null;

  return (
    <Modal transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <Animated.View {...motion.interactionProps} style={[s.overlay, { opacity: motion.opacity }]}>
        <Pressable style={s.backdrop} onPress={close} disabled={deleting} accessible={false} />
        <Animated.View style={[s.card, { transform: [{ scale: motion.scale }] }]}
          accessibilityViewIsModal onAccessibilityEscape={close}>
          <Text style={s.title} accessibilityRole="header">쪽지를 삭제할까요?</Text>
          <Text style={s.description}>{'삭제한 쪽지는 복구할 수 없어요.\n정말 삭제하시겠어요?'}</Text>
          {error && <Text style={s.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>}
          <View style={s.actions}>
            <Pressable onPress={close} disabled={deleting} accessibilityRole="button" accessibilityLabel="쪽지 삭제 취소"
              accessibilityState={{ disabled: deleting }}
              style={({ pressed }) => [s.button, s.cancel, (pressed || deleting) && s.dimmed]}>
              <Text style={[s.buttonText, s.cancelText]}>취소</Text>
            </Pressable>
            <Pressable onPress={() => { if (open && !deleting) onConfirm(); }} disabled={deleting} accessibilityRole="button"
              accessibilityLabel={deleting ? '삭제 중' : '삭제하기'} accessibilityState={{ disabled: deleting, busy: deleting }}
              style={({ pressed }) => [s.button, s.confirm, pressed && s.dimmed]}>
              {deleting ? <LoadingSpinner color="#FFFFFF" accessibilityLabel="삭제 중" />
                : <Text style={[s.buttonText, s.confirmText]}>삭제하기</Text>}
            </Pressable>
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(14, 14, 14, 0.45)' },
  card: { width: '100%', maxWidth: 313, borderRadius: 26, paddingTop: 26, paddingHorizontal: 20, paddingBottom: 20,
    backgroundColor: '#FFFFFF', boxShadow: '0px 12px 32px rgba(0, 0, 0, 0.2)' },
  title: { fontFamily: FontFamilies.notoSansKrBold, color: '#0E0E0E', fontSize: 19, lineHeight: 28, textAlign: 'center', includeFontPadding: false },
  description: { marginTop: 8, fontFamily: FontFamilies.notoSansKrMedium, color: '#5A5A5E', fontSize: 13, lineHeight: 19, textAlign: 'center', includeFontPadding: false },
  error: { marginTop: 12, color: Palette.accent.red, fontFamily: FontFamilies.notoSansKrMedium, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  actions: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: 24 },
  button: { flex: 1, minHeight: 50, borderRadius: 25, paddingHorizontal: 10, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  cancel: { backgroundColor: '#F0F0F0' },
  confirm: { backgroundColor: Palette.accent.red },
  buttonText: { fontFamily: FontFamilies.notoSansKrBold, fontSize: 15, lineHeight: 22, textAlign: 'center', includeFontPadding: false },
  cancelText: { color: '#5A5A5E' },
  confirmText: { color: '#FFFFFF' },
  dimmed: { opacity: 0.65 },
});
