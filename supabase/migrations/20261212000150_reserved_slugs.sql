-- Reserved workspace slugs enforced in the database, so a direct call to create_workspace() can't take them.
-- Mirrors RESERVED_SLUGS in lib/workspaces/slug.ts (tests/unit/slug.test.ts keeps them equal).
alter table public.workspaces add constraint workspaces_slug_not_reserved check (
  slug <> all (array[
    'accessibility', 'admin', 'api', 'app', 'auth', 'changelog', 'cookies', 'help', 'login', 'mergeletter',
    'privacy', 'refunds', 'reset', 'settings', 'signup', 'status', 'terms', 'www'
  ]::text[])
);
