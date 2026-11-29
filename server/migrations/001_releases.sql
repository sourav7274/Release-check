CREATE TABLE IF NOT EXISTS releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL CHECK (length(btrim(name)) > 0),
  release_date TIMESTAMPTZ NOT NULL,
  additional_info TEXT CHECK (length(additional_info) <= 10000),
  step_state JSONB NOT NULL DEFAULT '{"github_prs_merged":false,"changelog_updated":false,"all_tests_passing":false,"release_created":false,"deployed_in_demo":false,"tested_in_demo":false,"deployed_in_production":false}',
  status TEXT GENERATED ALWAYS AS (
    CASE
      WHEN step_state = '{"github_prs_merged":false,"changelog_updated":false,"all_tests_passing":false,"release_created":false,"deployed_in_demo":false,"tested_in_demo":false,"deployed_in_production":false}'::jsonb THEN 'planned'
      WHEN step_state = '{"github_prs_merged":true,"changelog_updated":true,"all_tests_passing":true,"release_created":true,"deployed_in_demo":true,"tested_in_demo":true,"deployed_in_production":true}'::jsonb THEN 'done'
      ELSE 'ongoing'
    END
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT valid_step_state CHECK (
    jsonb_typeof(step_state) = 'object'
    AND step_state ?& ARRAY['github_prs_merged','changelog_updated','all_tests_passing','release_created','deployed_in_demo','tested_in_demo','deployed_in_production']
    AND step_state - ARRAY['github_prs_merged','changelog_updated','all_tests_passing','release_created','deployed_in_demo','tested_in_demo','deployed_in_production'] = '{}'::jsonb
    AND jsonb_typeof(step_state->'github_prs_merged') = 'boolean'
    AND jsonb_typeof(step_state->'changelog_updated') = 'boolean'
    AND jsonb_typeof(step_state->'all_tests_passing') = 'boolean'
    AND jsonb_typeof(step_state->'release_created') = 'boolean'
    AND jsonb_typeof(step_state->'deployed_in_demo') = 'boolean'
    AND jsonb_typeof(step_state->'tested_in_demo') = 'boolean'
    AND jsonb_typeof(step_state->'deployed_in_production') = 'boolean'
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS releases_active_name_unique ON releases (lower(btrim(name))) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS releases_active_order ON releases ((CASE status WHEN 'ongoing' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END), release_date, id) WHERE deleted_at IS NULL;
