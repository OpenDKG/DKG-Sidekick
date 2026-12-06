-- OpenDKG Thin Bridge Relay D1 Schema (relay.opendkg.org)
-- Zero-knowledge E2EE transport for DKG Sidekick + DKG-Wiki + Axiom/Blackbox rulesets.

CREATE TABLE IF NOT EXISTS findings (
  id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  context_graph_id TEXT NOT NULL,
  indicator TEXT NOT NULL,
  indicator_type TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  summary TEXT NOT NULL,
  source_component TEXT NOT NULL,
  observed_utc TEXT NOT NULL,
  received_utc TEXT NOT NULL,
  dkg_status TEXT NOT NULL DEFAULT 'queued',
  ual TEXT
);

CREATE INDEX IF NOT EXISTS idx_findings_received ON findings(received_utc DESC);

CREATE TABLE IF NOT EXISTS relay_envelopes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_peer_id TEXT NOT NULL,
  from_peer_id TEXT NOT NULL,
  context_graph_id TEXT,
  envelope_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_relay_envelopes_to_id ON relay_envelopes(to_peer_id, id ASC);
CREATE INDEX IF NOT EXISTS idx_relay_envelopes_exp ON relay_envelopes(expires_at);

CREATE TABLE IF NOT EXISTS relay_swm_assets (
  graph_id TEXT NOT NULL,
  asset_name TEXT NOT NULL,
  quads_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (graph_id, asset_name)
);

CREATE INDEX IF NOT EXISTS idx_relay_swm_exp ON relay_swm_assets(expires_at);

CREATE TABLE IF NOT EXISTS relay_graphs (
  graph_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  allowed_peers_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wiki_swm_revisions (
  subgraph TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  content TEXT NOT NULL,
  node_id TEXT,
  workspace_id TEXT,
  dkg_ref TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (subgraph, revision_id)
);

CREATE INDEX IF NOT EXISTS idx_wiki_swm_rev ON wiki_swm_revisions(revision_id);
CREATE INDEX IF NOT EXISTS idx_wiki_swm_exp ON wiki_swm_revisions(expires_at);

CREATE TABLE IF NOT EXISTS wiki_archive_revisions (
  revision_id TEXT PRIMARY KEY,
  subgraph TEXT NOT NULL,
  content TEXT NOT NULL,
  node_id TEXT,
  workspace_id TEXT,
  dkg_ref TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wiki_acks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subgraph TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  peer_id TEXT NOT NULL,
  signature TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE(subgraph, revision_id, peer_id)
);

CREATE INDEX IF NOT EXISTS idx_wiki_acks_lookup ON wiki_acks(subgraph, revision_id);
