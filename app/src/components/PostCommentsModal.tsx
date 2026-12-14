import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAppAlert } from '../context/AlertContext';
import { useAppTheme } from '../context/ThemeContext';
import { friendsApi } from '../services/api';
import { COLORS, FONTS, RADIUS, SHADOWS, SPACING } from '../theme/tokens';
import { FeedCommentItem, FriendFeedPost } from '../types/api';
import { ProfileIcon } from './ProfileIcon';

const MAX_COMMENT_LENGTH = 280;

function formatRelative(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min}m`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `hace ${hours}h`;
  return `hace ${Math.floor(hours / 24)}d`;
}

interface PostCommentsModalProps {
  post: FriendFeedPost | null;
  onClose: () => void;
  onCommentsCountChange: (userBeerId: string, nextCount: number) => void;
}

export function PostCommentsModal({
  post,
  onClose,
  onCommentsCountChange,
}: PostCommentsModalProps) {
  const theme = useAppTheme();
  const { showAlert, showConfirm } = useAppAlert();

  const [comments, setComments] = useState<FeedCommentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const postId = post?.userBeerId ?? null;

  useEffect(() => {
    if (!postId) {
      setComments([]);
      setDraft('');
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setComments([]);
    (async () => {
      try {
        const res = await friendsApi.getFeedComments(postId);
        if (!active) return;
        setComments(res.comments || []);
        onCommentsCountChange(postId, res.totalCount ?? res.comments.length);
      } catch (err) {
        if (!active) return;
        showAlert(
          'Error',
          err instanceof Error ? err.message : 'No se pudieron cargar los comentarios.'
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [postId, onCommentsCountChange, showAlert]);

  const handleSubmit = async () => {
    if (!postId || submitting) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      const res = await friendsApi.addFeedComment(postId, trimmed);
      setComments((prev) => [...prev, res.comment]);
      setDraft('');
      onCommentsCountChange(postId, res.commentsCount);
    } catch (err) {
      showAlert(
        'No se pudo comentar',
        err instanceof Error ? err.message : 'Error al enviar el comentario.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (comment: FeedCommentItem) => {
    if (!postId || deletingId) return;
    showConfirm(
      'Borrar comentario',
      '¿Seguro que quieres eliminar este comentario?',
      async () => {
        setDeletingId(comment.id);
        try {
          const res = await friendsApi.deleteFeedComment(postId, comment.id);
          setComments((prev) => prev.filter((c) => c.id !== comment.id));
          onCommentsCountChange(postId, res.commentsCount);
        } catch (err) {
          showAlert(
            'Error',
            err instanceof Error ? err.message : 'No se pudo borrar el comentario.'
          );
        } finally {
          setDeletingId(null);
        }
      },
      { confirmText: 'Borrar', destructive: true }
    );
  };

  const trimmedLen = draft.trim().length;

  return (
    <Modal
      visible={Boolean(post)}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        {post ? (
          <View style={[styles.card, { borderColor: theme.border }, SHADOWS.card]}>
            <View style={styles.header}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.brandLabel, { color: theme.bright }]} numberOfLines={1}>
                  {post.brand.name} · {post.user.username}
                </Text>
                <Text style={styles.title} numberOfLines={1}>
                  Comentarios ({loading ? post.commentsCount : comments.length})
                </Text>
              </View>
              <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
                <Ionicons name="close" size={20} color={COLORS.text} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.listScroll}
              contentContainerStyle={styles.listContent}
              keyboardShouldPersistTaps="handled"
            >
              {loading ? (
                <View style={styles.centerBox}>
                  <ActivityIndicator size="small" color={theme.bright} />
                </View>
              ) : comments.length === 0 ? (
                <View style={styles.centerBox}>
                  <Ionicons name="chatbubble-outline" size={28} color={COLORS.textMuted} />
                  <Text style={styles.emptyText}>
                    Aún no hay comentarios. ¡Sé el primero en opinar!
                  </Text>
                </View>
              ) : (
                comments.map((comment) => (
                  <View key={comment.id} style={styles.commentRow}>
                    <ProfileIcon
                      imageUrl={comment.user.equippedIcon?.imageUrl}
                      size={34}
                      frameCode={comment.user.equippedFrame?.code}
                      frameMetadata={comment.user.equippedFrame?.metadata}
                    />
                    <View style={styles.commentBodyWrap}>
                      <View style={styles.commentMetaRow}>
                        <Text style={styles.commentAuthor} numberOfLines={1}>
                          {comment.user.username}
                        </Text>
                        <Text style={styles.commentTime}>
                          {formatRelative(comment.createdAt)}
                        </Text>
                      </View>
                      <Text style={styles.commentText}>{comment.body}</Text>
                    </View>
                    {comment.canDelete ? (
                      <Pressable
                        onPress={() => handleDelete(comment)}
                        disabled={deletingId === comment.id}
                        hitSlop={8}
                        style={styles.deleteBtn}
                        accessibilityLabel="Borrar comentario"
                      >
                        {deletingId === comment.id ? (
                          <ActivityIndicator size="small" color={COLORS.danger} />
                        ) : (
                          <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
                        )}
                      </Pressable>
                    ) : null}
                  </View>
                ))
              )}
            </ScrollView>

            <View style={styles.composerWrap}>
              <View style={styles.inputRow}>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  placeholder="Escribe un comentario..."
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={MAX_COMMENT_LENGTH}
                  multiline
                  style={styles.input}
                />
                <Pressable
                  onPress={() => void handleSubmit()}
                  disabled={submitting || trimmedLen === 0}
                  style={[
                    styles.sendBtn,
                    {
                      backgroundColor:
                        trimmedLen > 0 && !submitting ? theme.primary : COLORS.elevated,
                      borderColor: trimmedLen > 0 ? theme.bright : COLORS.border,
                    },
                  ]}
                  accessibilityLabel="Enviar comentario"
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color={COLORS.bg} />
                  ) : (
                    <Ionicons
                      name="send"
                      size={16}
                      color={trimmedLen > 0 ? COLORS.bg : COLORS.textMuted}
                    />
                  )}
                </Pressable>
              </View>
              <Text style={styles.counterText}>
                {draft.length}/{MAX_COMMENT_LENGTH}
              </Text>
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.md,
  },
  card: {
    width: '100%',
    maxWidth: 500,
    maxHeight: '82%',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 4,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  brandLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  title: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 16.5,
    fontWeight: '800',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listScroll: {
    maxHeight: 340,
  },
  listContent: {
    padding: SPACING.md,
    gap: SPACING.sm + 2,
  },
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xl,
    gap: SPACING.sm,
  },
  emptyText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm + 2,
    backgroundColor: 'rgba(12, 9, 8, 0.55)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACING.sm + 2,
  },
  commentBodyWrap: {
    flex: 1,
    gap: 2,
  },
  commentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  commentAuthor: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  commentTime: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  commentText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  deleteBtn: {
    padding: 4,
    marginTop: 2,
  },
  composerWrap: {
    padding: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 4,
    backgroundColor: 'rgba(12, 9, 8, 0.55)',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: SPACING.sm,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 96,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: COLORS.text,
    fontSize: 13.5,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterText: {
    color: COLORS.textMuted,
    fontSize: 10.5,
    textAlign: 'right',
  },
});
