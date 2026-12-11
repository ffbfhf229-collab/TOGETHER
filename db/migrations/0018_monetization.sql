-- 0018_stripe_promotion_targets.sql
-- Minimal additive change for Stripe PROMOTE support on events/clubs/communities.
-- Keeps existing post-promotion rows/data intact.

BEGIN;

ALTER TABLE public.promotions
  ADD COLUMN IF NOT EXISTS target_type text NOT NULL DEFAULT 'post',
  ADD COLUMN IF NOT EXISTS target_id uuid,
  ADD COLUMN IF NOT EXISTS placement text NOT NULL DEFAULT 'feed',
  ADD COLUMN IF NOT EXISTS label text,
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.promotions
  ALTER COLUMN post_id DROP NOT NULL;

UPDATE public.promotions
   SET target_type = COALESCE(target_type, 'post'),
       target_id = COALESCE(target_id, post_id),
       placement = COALESCE(placement, 'feed')
 WHERE target_id IS NULL OR target_type IS NULL OR placement IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promotions_target_type_check') THEN
    ALTER TABLE public.promotions
      ADD CONSTRAINT promotions_target_type_check CHECK (target_type IN ('post', 'activity', 'club', 'community'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promotions_placement_check') THEN
    ALTER TABLE public.promotions
      ADD CONSTRAINT promotions_placement_check CHECK (placement IN ('feed', 'featured', 'search', 'discover'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promotions_target_shape_check') THEN
    ALTER TABLE public.promotions
      ADD CONSTRAINT promotions_target_shape_check CHECK (
        (target_type = 'post' AND post_id IS NOT NULL AND target_id = post_id)
        OR (target_type <> 'post' AND target_id IS NOT NULL)
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS promotions_target_active_idx
  ON public.promotions (target_type, target_id, status, starts_at DESC, ends_at DESC);
CREATE INDEX IF NOT EXISTS promotions_user_status_created_idx
  ON public.promotions (user_id, status, created_at DESC);

COMMIT;
