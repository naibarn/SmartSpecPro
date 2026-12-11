-- Admin-triggered, short-lived approval-link relay for the legacy Debian Runner.
-- The Runner still creates the one-time device challenge; this table only
-- carries the request and the actual URL back to an authorized tenant admin.
CREATE TABLE public.smartaihub_runner_pairing_relays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id varchar(36) NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  requested_by integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  runner_id varchar(160) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested','claimed','link_ready','approved','failed','expired')),
  verification_uri_complete text,
  pairing_code_hash varchar(64) UNIQUE,
  pairing_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT smartaihub_runner_pairing_relays_expiry_check
    CHECK (expires_at > created_at),
  CONSTRAINT smartaihub_runner_pairing_relays_url_state_check CHECK (
    (status IN ('link_ready','approved')
      AND verification_uri_complete IS NOT NULL
      AND pairing_code_hash IS NOT NULL
      AND pairing_expires_at IS NOT NULL)
    OR status NOT IN ('link_ready','approved')
  )
);

CREATE UNIQUE INDEX smartaihub_runner_pairing_relays_active_unique
  ON public.smartaihub_runner_pairing_relays(tenant_id, runner_id)
  WHERE status IN ('requested','claimed','link_ready');

CREATE INDEX smartaihub_runner_pairing_relays_queue_idx
  ON public.smartaihub_runner_pairing_relays(runner_id, status, created_at);
