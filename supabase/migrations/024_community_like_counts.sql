-- Community likes_count kept in sync by triggers (clients have no UPDATE permission on posts/comments,
-- so the old client-side "likes_count + 1" updates silently did nothing).

CREATE OR REPLACE FUNCTION public.sync_post_likes_count() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pid uuid := coalesce(NEW.post_id, OLD.post_id);
BEGIN
  UPDATE community_posts SET likes_count = (SELECT count(*) FROM community_likes WHERE post_id = pid) WHERE id = pid;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS community_likes_count_sync ON community_likes;
CREATE TRIGGER community_likes_count_sync AFTER INSERT OR DELETE ON community_likes
  FOR EACH ROW EXECUTE FUNCTION public.sync_post_likes_count();

CREATE OR REPLACE FUNCTION public.sync_comment_likes_count() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid uuid := coalesce(NEW.comment_id, OLD.comment_id);
BEGIN
  UPDATE community_comments SET likes_count = (SELECT count(*) FROM community_comment_likes WHERE comment_id = cid) WHERE id = cid;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS community_comment_likes_count_sync ON community_comment_likes;
CREATE TRIGGER community_comment_likes_count_sync AFTER INSERT OR DELETE ON community_comment_likes
  FOR EACH ROW EXECUTE FUNCTION public.sync_comment_likes_count();

-- One-time recompute
UPDATE community_posts p SET likes_count = (SELECT count(*) FROM community_likes l WHERE l.post_id = p.id);
UPDATE community_comments c SET likes_count = (SELECT count(*) FROM community_comment_likes l WHERE l.comment_id = c.id);
