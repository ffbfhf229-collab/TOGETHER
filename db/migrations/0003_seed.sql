-- ════════════════════════════════════════════════════════════════════════════
-- TOGETHER · 0003 · Reference data
--   Interests (also used as categories for posts, clubs, communities, events)
--   and the starting list of moderation terms. Both are managed afterwards in
--   the admin panel.
-- ════════════════════════════════════════════════════════════════════════════

insert into public.interests (id, name, icon, color, sort_order) values
  ('gaming',        'Gaming',        'gamepad-2',     '#7c5cff', 10),
  ('football',      'Football',      'goal',          '#22c55e', 20),
  ('basketball',    'Basketball',    'dribbble',      '#f97316', 30),
  ('music',         'Music',         'music-2',       '#ec4899', 40),
  ('technology',    'Technology',    'cpu',           '#2f7bff', 50),
  ('sports',        'Sports',        'trophy',        '#f59e0b', 60),
  ('art',           'Art',           'palette',       '#fb7185', 70),
  ('travel',        'Travel',        'plane',         '#38bdf8', 80),
  ('fitness',       'Fitness',       'dumbbell',      '#10b981', 90),
  ('running',       'Running',       'footprints',    '#14b8a6', 100),
  ('cycling',       'Cycling',       'bike',          '#84cc16', 110),
  ('tennis',        'Tennis',        'circle-dot',    '#a3e635', 120),
  ('volleyball',    'Volleyball',    'volleyball',    '#facc15', 130),
  ('esports',       'Esports',       'swords',        '#8b5cf6', 140),
  ('photography',   'Photography',   'camera',        '#94a3b8', 150),
  ('movies',        'Movies & Series','clapperboard', '#ef4444', 160),
  ('reading',       'Books',         'book-open',     '#a78bfa', 170),
  ('cooking',       'Cooking',       'chef-hat',      '#fb923c', 180),
  ('dance',         'Dance',         'sparkles',      '#f472b6', 190),
  ('outdoors',      'Hiking & Outdoors','mountain',   '#4ade80', 200),
  ('board-games',   'Board Games',   'dices',         '#c084fc', 210),
  ('anime',         'Anime & Manga', 'tv',            '#f43f5e', 220),
  ('programming',   'Programming',   'code-2',        '#06b6d4', 230),
  ('languages',     'Languages',     'languages',     '#60a5fa', 240),
  ('volunteering',  'Volunteering',  'heart-handshake','#f87171', 250),
  ('science',       'Science',       'flask-conical', '#2dd4bf', 260),
  ('fashion',       'Fashion',       'shirt',         '#e879f9', 270),
  ('business',      'Business',      'briefcase',     '#0ea5e9', 280),
  ('education',     'Study & Learning','graduation-cap','#6366f1', 290),
  ('theater',       'Theater & Film','drama',         '#d946ef', 300)
on conflict (id) do nothing;

-- Terms that are always blocked (child sexual exploitation, solicitation) and
-- terms that let a message through but put it in the moderation queue
-- (grooming patterns, moving minors off-platform, scams).
insert into public.moderation_terms (term, action, category) values
  ('child porn',          'block', 'child_safety'),
  ('kiddie porn',         'block', 'child_safety'),
  ('pthc',                'block', 'child_safety'),
  ('jailbait',            'block', 'child_safety'),
  ('preteen nude',        'block', 'child_safety'),
  ('underage nude',       'block', 'child_safety'),
  ('underage sex',        'block', 'child_safety'),
  ('teen nudes',          'block', 'child_safety'),
  ('cp links',            'block', 'child_safety'),
  ('send nudes',          'flag',  'child_safety'),
  ('our little secret',   'flag',  'child_safety'),
  ('don''t tell your parents', 'flag', 'child_safety'),
  ('dont tell your parents',   'flag', 'child_safety'),
  ('delete this chat',    'flag',  'child_safety'),
  ('add me on snap',      'flag',  'off_platform'),
  ('text me on telegram', 'flag',  'off_platform'),
  ('double your bitcoin', 'block', 'scam'),
  ('crypto giveaway',     'flag',  'scam'),
  ('guaranteed profit',   'flag',  'scam'),
  ('send me your password','block','scam'),
  ('verify your account at','flag','scam')
on conflict do nothing;
