import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { colors, Button, Busy, ErrorText, Photo, styles, Txt, useText } from '../components/ui';
import type { Page } from '../core/types';
import { useApp } from '../session-context';

type RequestMedia = { id: number; url: string; file_type: string };
type RequestAuthor = { id: number; name: string; profile_photo_url?: string | null };
type ProductRequest = {
  id: number;
  caption: string;
  user: RequestAuthor;
  media: RequestMedia[];
  likes_count: number;
  comments_count: number;
  liked_by_me: boolean;
  is_mine: boolean;
  created_at: string | null;
};
type RequestComment = {
  id: number;
  post_id: number;
  comment: string;
  user: RequestAuthor;
  is_mine: boolean;
  created_at: string | null;
};
type LikeReply = { data: { liked: boolean; likes_count: number } };
type OnePostReply = { data: ProductRequest };
type OneCommentReply = { data: RequestComment };

function dateLabel(value: string | null, locale: 'ar' | 'en'): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale === 'ar' ? 'ar-AE' : 'en-AE', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
}

function mimeForAsset(asset: ImagePicker.ImagePickerAsset): { name: string; type: string } | null {
  const ext = (asset.fileName?.split('.').pop() || asset.uri.split('?')[0].split('.').pop() || 'jpg').toLowerCase();
  const type = asset.mimeType || (ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ['jpg', 'jpeg'].includes(ext) ? 'image/jpeg' : '');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) return null;
  const safeExt = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  return { name: `request-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`, type };
}

export default function ProductRequestsScreen() {
  const { api, locale, session, checked } = useApp();
  const router = useRouter();
  const t = useText();
  const params = useLocalSearchParams<{ q?: string }>();
  const arabic = locale === 'ar';
  const initialQuery = typeof params.q === 'string' ? params.q.trim() : '';
  const [caption, setCaption] = useState(initialQuery);
  const [images, setImages] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [posts, setPosts] = useState<ProductRequest[]>([]);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [moreLoading, setMoreLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [formError, setFormError] = useState('');
  const [busyLike, setBusyLike] = useState<number | null>(null);
  const [busyDelete, setBusyDelete] = useState<number | null>(null);
  const [openComments, setOpenComments] = useState<number | null>(null);
  const [comments, setComments] = useState<Record<number, RequestComment[]>>({});
  const [commentsLoading, setCommentsLoading] = useState<number | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<number, string>>({});
  const [commentSending, setCommentSending] = useState<number | null>(null);

  const sessionToken = session?.token;
  const load = useCallback(async (targetPage = 1, append = false) => {
    if (!sessionToken) return;
    try {
      const result = await api.request<Page<ProductRequest>>(
        `/posts?per_page=10&page=${targetPage}`,
        sessionToken,
        locale,
      );
      setError(null);
      setPosts((current) => append ? [...current, ...result.data] : result.data);
      setPage(result.meta.current_page);
      setLastPage(result.meta.last_page);
    } catch (caught) {
      setError(caught);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setMoreLoading(false);
    }
  }, [api, locale, sessionToken]);

  useEffect(() => {
    if (!sessionToken || !checked) return;

    let active = true;
    const controller = new AbortController();

    void api
      .request<Page<ProductRequest>>(
        '/posts?per_page=10&page=1',
        sessionToken,
        locale,
        { signal: controller.signal },
      )
      .then((result) => {
        if (!active) return;
        setError(null);
        setPosts(result.data);
        setPage(result.meta.current_page);
        setLastPage(result.meta.last_page);
      })
      .catch((caught) => {
        if (active) setError(caught);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [api, locale, sessionToken, checked]);

  async function pickImages() {
    setFormError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: Math.max(1, 5 - images.length),
        quality: 0.8,
      });
      if (!result.canceled) {
        const next = [...images, ...result.assets].slice(0, 5);
        const oversized = next.find((asset) => (asset.fileSize ?? 0) > 5 * 1024 * 1024);
        if (oversized) {
          setFormError(t('حجم الصورة الواحدة يجب ألا يتجاوز 5 ميجابايت.', 'Each image must be 5 MB or smaller.'));
          return;
        }
        const unsupported = next.find((asset) => !mimeForAsset(asset));
        if (unsupported) {
          setFormError(t('استخدم صور JPG أو PNG أو WebP.', 'Please choose JPG, PNG, or WebP images.'));
          return;
        }
        setImages(next);
      }
    } catch {
      setFormError(t('تعذّر فتح معرض الصور. تحقق من أذونات الصور.', 'Could not open the photo library. Check photo permissions.'));
    }
  }

  async function submitRequest() {
    if (!session?.token) {
      router.navigate('/account');
      return;
    }
    const text = caption.trim();
    if (text.length < 5) {
      setFormError(t('اكتب وصفاً لا يقل عن 5 أحرف.', 'Write a description with at least 5 characters.'));
      return;
    }
    if (images.length > 5 || images.some((asset) => (asset.fileSize ?? 0) > 5 * 1024 * 1024 || !mimeForAsset(asset))) {
      setFormError(t('تحقق من الصور: حتى 5 صور، بصيغة JPG أو PNG أو WebP وبحجم لا يتجاوز 5 ميجابايت للصورة.', 'Use up to 5 JPG, PNG, or WebP images, no larger than 5 MB each.'));
      return;
    }

    setSending(true);
    setFormError('');
    setError(null);
    try {
      const form = new FormData();
      form.append('caption', text);
      images.forEach((asset) => {
        const info = mimeForAsset(asset)!;
        form.append('images[]', {
          uri: asset.uri,
          name: info.name,
          type: info.type,
        } as unknown as Blob);
      });
      const result = await api.request<OnePostReply>('/posts', session.token, locale, {
        method: 'POST',
        body: form,
      });
      setPosts((current) => [result.data, ...current]);
      setCaption('');
      setImages([]);
    } catch (caught) {
      setError(caught);
    } finally {
      setSending(false);
    }
  }

  async function toggleLike(post: ProductRequest) {
    if (!session?.token || busyLike !== null) return;
    setBusyLike(post.id);
    try {
      const result = await api.request<LikeReply>(`/posts/${post.id}/like`, session.token, locale, { method: 'POST' });
      setPosts((current) => current.map((item) => item.id === post.id
        ? { ...item, liked_by_me: result.data.liked, likes_count: result.data.likes_count }
        : item));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusyLike(null);
    }
  }

  async function toggleComments(post: ProductRequest) {
    if (!session?.token) return;
    if (openComments === post.id) {
      setOpenComments(null);
      return;
    }
    setOpenComments(post.id);
    if (comments[post.id]) return;
    setCommentsLoading(post.id);
    try {
      const result = await api.request<Page<RequestComment>>(
        `/posts/${post.id}/comments?per_page=20`, session.token, locale,
      );
      setComments((current) => ({ ...current, [post.id]: result.data }));
    } catch (caught) {
      setError(caught);
    } finally {
      setCommentsLoading(null);
    }
  }

  async function sendComment(post: ProductRequest) {
    if (!session?.token || commentSending !== null) return;
    const comment = (commentDrafts[post.id] || '').trim();
    if (!comment) return;
    setCommentSending(post.id);
    try {
      const result = await api.request<OneCommentReply>(`/posts/${post.id}/comments`, session.token, locale, {
        method: 'POST', body: { comment },
      });
      setComments((current) => ({ ...current, [post.id]: [result.data, ...(current[post.id] || [])] }));
      setCommentDrafts((current) => ({ ...current, [post.id]: '' }));
      setPosts((current) => current.map((item) => item.id === post.id
        ? { ...item, comments_count: item.comments_count + 1 }
        : item));
    } catch (caught) {
      setError(caught);
    } finally {
      setCommentSending(null);
    }
  }

  async function deleteComment(post: ProductRequest, comment: RequestComment) {
    if (!session?.token) return;
    try {
      await api.request(`/comments/${comment.id}`, session.token, locale, { method: 'DELETE' });
      setComments((current) => ({
        ...current,
        [post.id]: (current[post.id] || []).filter((item) => item.id !== comment.id),
      }));
      setPosts((current) => current.map((item) => item.id === post.id
        ? { ...item, comments_count: Math.max(0, item.comments_count - 1) }
        : item));
    } catch (caught) {
      setError(caught);
    }
  }

  async function deletePost(post: ProductRequest) {
    if (!session?.token || busyDelete !== null) return;
    setBusyDelete(post.id);
    try {
      await api.request(`/posts/${post.id}`, session.token, locale, { method: 'DELETE' });
      setPosts((current) => current.filter((item) => item.id !== post.id));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusyDelete(null);
    }
  }

  if (!session) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.paper }}>
        <ScrollView contentContainerStyle={[styles.page, { paddingTop: 36 }]}>
          <View style={[styles.hero, { gap: 12 }]}>
            <Text style={{ fontSize: 30 }}>🛍️</Text>
            <Txt title>{t('طلبات المنتجات', 'Product requests')}</Txt>
            <Txt>{t('سجّل الدخول لتطلب المنتج الذي تبحث عنه، وتابع اقتراحات المتاجر والمجتمع.', 'Sign in to request products you need and follow suggestions from stores and the community.')}</Txt>
            <Button label={t('تسجيل الدخول', 'Sign in')} onPress={() => router.navigate('/account')} />
          </View>
        </ScrollView>
      </View>
    );
  }

  if (!checked) return <View style={{ flex: 1, backgroundColor: colors.paper, justifyContent: 'center' }}><Busy /></View>;

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper }}>
      <FlatList
        data={posts}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[styles.page, { paddingBottom: 44 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.primary} onRefresh={() => { setRefreshing(true); void load(1, false); }} />}
        ListHeaderComponent={
          <View style={{ gap: 14 }}>
            <View style={[styles.hero, { gap: 9 }]}>
              <Text style={{ fontSize: 11, fontWeight: '900', letterSpacing: 1, color: colors.primary }}>
                {t('مجتمع مُروّج', 'MURWAJ COMMUNITY')}
              </Text>
              <Txt title>{t('اطلب ما تبحث عنه', 'Ask for what you need')}</Txt>
              <Txt muted>{t('لم تجد المنتج في المتجر؟ انشر طلبك ودع المتاجر تساعدك في العثور عليه.', 'Could not find the item in the catalog? Post a request and let stores help you find it.')}</Txt>
            </View>
            <View style={[styles.card, { gap: 12 }]}>
              <Txt title>{t('ما المنتج الذي تبحث عنه؟', 'What are you looking for?')}</Txt>
              <TextInput
                accessibilityLabel={t('وصف طلب المنتج', 'Product request description')}
                value={caption}
                onChangeText={(value) => { setCaption(value); setFormError(''); }}
                placeholder={t('مثال: أبحث عن كاميرا Sony A7 IV بحالة ممتازة...', 'Example: Looking for a Sony A7 IV camera in excellent condition...')}
                placeholderTextColor={colors.muted}
                multiline
                maxLength={2000}
                textAlignVertical="top"
                style={{ minHeight: 112, borderWidth: 1, borderColor: colors.line, borderRadius: 15, padding: 14, color: colors.ink, textAlign: arabic ? 'right' : 'left', writingDirection: arabic ? 'rtl' : 'ltr', fontSize: 15, lineHeight: 24, backgroundColor: colors.white }}
              />
              {!!images.length && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 9, flexDirection: arabic ? 'row-reverse' : 'row' }}>
                  {images.map((asset) => (
                    <View key={asset.uri} style={{ width: 86, height: 86, borderRadius: 13, overflow: 'hidden' }}>
                      <Image source={{ uri: asset.uri }} style={{ width: '100%', height: '100%' }} />
                      <Pressable onPress={() => setImages((current) => current.filter((item) => item.uri !== asset.uri))} style={{ position: 'absolute', top: 5, right: 5, backgroundColor: '#111B', borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3 }}>
                        <Text style={{ color: '#fff', fontWeight: '800' }}>×</Text>
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
              )}
              {!!formError && <Text accessibilityRole="alert" style={{ color: colors.red, fontSize: 13 }}>{formError}</Text>}
              <View style={{ flexDirection: arabic ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <Button secondary disabled={images.length >= 5 || sending} label={t(`إضافة صور ${images.length}/5`, `Add photos ${images.length}/5`)} onPress={() => void pickImages()} />
                <View style={{ flex: 1 }}>
                  <Button disabled={sending || caption.trim().length < 5} label={sending ? t('جارٍ النشر...', 'Posting...') : t('انشر طلبك', 'Post request')} onPress={() => void submitRequest()} />
                </View>
              </View>
            </View>
            <View style={{ flexDirection: arabic ? 'row-reverse' : 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Txt title>{t('طلبات المجتمع', 'Community requests')}</Txt>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{posts.length}</Text>
            </View>
            <ErrorText error={error} />
            {loading && posts.length === 0 ? <Busy /> : null}
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.card, { marginBottom: 3, gap: 13 }]}>
            <View style={{ flexDirection: arabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
              {item.user.profile_photo_url && /^https?:\/\//.test(item.user.profile_photo_url) ? (
                <Image source={{ uri: item.user.profile_photo_url }} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.paper }} />
              ) : (
                <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: colors.primary, fontWeight: '900', fontSize: 17 }}>{(item.user.name || 'M').slice(0, 1).toUpperCase()}</Text>
                </View>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: colors.ink, fontWeight: '800', textAlign: arabic ? 'right' : 'left' }}>{item.user.name}</Text>
                <Text style={{ color: colors.muted, fontSize: 11, textAlign: arabic ? 'right' : 'left' }}>{dateLabel(item.created_at, locale)}</Text>
              </View>
              {item.is_mine && <Pressable accessibilityRole="button" accessibilityLabel={t('حذف الطلب', 'Delete request')} disabled={busyDelete === item.id} onPress={() => void deletePost(item)}><Text style={{ color: colors.red, fontWeight: '700', fontSize: 12 }}>{t('حذف', 'Delete')}</Text></Pressable>}
            </View>
            <Text selectable style={{ color: colors.ink, fontSize: 15, lineHeight: 25, textAlign: arabic ? 'right' : 'left', writingDirection: arabic ? 'rtl' : 'ltr' }}>{item.caption}</Text>
            {!!item.media.length && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 9, flexDirection: arabic ? 'row-reverse' : 'row' }}>
                {item.media.map((media) => <View key={media.id} style={{ width: 190 }}><Photo uri={media.url} /></View>)}
              </ScrollView>
            )}
            <View style={{ flexDirection: arabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 20, borderTopWidth: 1, borderColor: colors.line, paddingTop: 11 }}>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: item.liked_by_me, disabled: busyLike === item.id }} disabled={busyLike === item.id} onPress={() => void toggleLike(item)} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                <Text style={{ color: item.liked_by_me ? colors.red : colors.muted, fontSize: 17 }}>{item.liked_by_me ? '♥' : '♡'}</Text>
                <Text style={{ color: colors.ink, fontSize: 12, fontWeight: '700' }}>{item.likes_count}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => void toggleComments(item)} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                <Text style={{ color: colors.primary, fontSize: 16 }}>▤</Text>
                <Text style={{ color: colors.ink, fontSize: 12, fontWeight: '700' }}>{item.comments_count} {t('تعليق', 'comments')}</Text>
              </Pressable>
            </View>
            {openComments === item.id && (
              <View style={{ gap: 10, paddingTop: 3 }}>
                {commentsLoading === item.id && <Busy />}
                {(comments[item.id] || []).map((comment) => (
                  <View key={comment.id} style={{ flexDirection: arabic ? 'row-reverse' : 'row', alignItems: 'flex-start', gap: 8 }}>
                    <View style={{ flex: 1, borderRadius: 13, backgroundColor: colors.paper, padding: 10, gap: 3 }}>
                      <Text style={{ fontSize: 12, color: colors.ink, fontWeight: '800', textAlign: arabic ? 'right' : 'left' }}>{comment.user.name}</Text>
                      <Text style={{ fontSize: 13, color: colors.ink, lineHeight: 20, textAlign: arabic ? 'right' : 'left', writingDirection: arabic ? 'rtl' : 'ltr' }}>{comment.comment}</Text>
                    </View>
                    {comment.is_mine && <Pressable accessibilityRole="button" onPress={() => void deleteComment(item, comment)}><Text style={{ color: colors.red, fontSize: 11 }}>{t('حذف', 'Delete')}</Text></Pressable>}
                  </View>
                ))}
                <View style={{ flexDirection: arabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput
                    accessibilityLabel={t('اكتب تعليقاً', 'Write a comment')}
                    value={commentDrafts[item.id] || ''}
                    onChangeText={(value) => setCommentDrafts((current) => ({ ...current, [item.id]: value }))}
                    placeholder={t('اكتب تعليقاً مفيداً...', 'Write a helpful comment...')}
                    placeholderTextColor={colors.muted}
                    maxLength={1000}
                    style={{ flex: 1, minWidth: 0, borderWidth: 1, borderColor: colors.line, borderRadius: 13, backgroundColor: colors.white, paddingHorizontal: 12, paddingVertical: 10, color: colors.ink, textAlign: arabic ? 'right' : 'left' }}
                  />
                  <Pressable accessibilityRole="button" disabled={commentSending === item.id || !(commentDrafts[item.id] || '').trim()} onPress={() => void sendComment(item)} style={{ borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: colors.primary, opacity: commentSending === item.id ? 0.5 : 1 }}>
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{t('إرسال', 'Send')}</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        )}
        ListEmptyComponent={!loading ? (
          <View style={[styles.card, { alignItems: 'center', paddingVertical: 26 }]}>
            <Text style={{ fontSize: 32 }}>🔎</Text>
            <Txt title>{t('كن أول من ينشر طلباً', 'Be the first to post a request')}</Txt>
            <Txt muted>{t('صف المنتج الذي تبحث عنه، وربما يساعدك أحد المتاجر في العثور عليه.', 'Describe the product you need and a store may help you find it.')}</Txt>
          </View>
        ) : undefined}
        ListFooterComponent={page < lastPage ? (
          <Button secondary disabled={moreLoading} label={moreLoading ? t('جارٍ التحميل...', 'Loading...') : t('عرض طلبات أخرى', 'Load more requests')} onPress={() => { setMoreLoading(true); void load(page + 1, true); }} />
        ) : <View style={{ height: 8 }} />}
      />
    </View>
  );
}
