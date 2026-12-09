CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL CHECK (length(trim(username)) > 0),
  username_normalized TEXT NOT NULL UNIQUE CHECK (length(username_normalized) > 0),
  password_hash TEXT NOT NULL CHECK (length(password_hash) > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE master_activations (
  id INTEGER PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  redeemed_by_user_id INTEGER,
  created_at TEXT NOT NULL,
  redeemed_at TEXT,
  revoked_at TEXT,
  CHECK (redeemed_by_user_id IS NULL OR redeemed_at IS NOT NULL),
  CHECK (redeemed_at IS NULL OR redeemed_at >= created_at),
  CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  CHECK (revoked_at IS NULL OR redeemed_at IS NULL OR revoked_at >= redeemed_at),
  FOREIGN KEY (redeemed_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX idx_master_activations_one_active_per_user
  ON master_activations(redeemed_by_user_id)
  WHERE redeemed_by_user_id IS NOT NULL
    AND redeemed_at IS NOT NULL
    AND revoked_at IS NULL;
CREATE INDEX idx_master_activations_redeemed_by_user_id
  ON master_activations(redeemed_by_user_id);

CREATE TRIGGER master_activations_prevent_reuse
BEFORE UPDATE OF redeemed_by_user_id, redeemed_at ON master_activations
WHEN OLD.redeemed_at IS NOT NULL
  AND (
    NEW.redeemed_at IS NULL
    OR NEW.redeemed_at IS NOT OLD.redeemed_at
    OR (NEW.redeemed_by_user_id IS NOT OLD.redeemed_by_user_id
        AND NEW.redeemed_by_user_id IS NOT NULL)
  )
BEGIN
  SELECT RAISE(ABORT, 'master activation codes cannot be redeemed more than once');
END;

CREATE TRIGGER master_activations_prevent_unrevocation
BEFORE UPDATE OF revoked_at ON master_activations
WHEN OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL
BEGIN
  SELECT RAISE(ABORT, 'revoked master activations cannot be restored');
END;

CREATE TRIGGER master_activations_prevent_hash_change_after_redemption
BEFORE UPDATE OF code_hash ON master_activations
WHEN OLD.redeemed_at IS NOT NULL AND NEW.code_hash IS NOT OLD.code_hash
BEGIN
  SELECT RAISE(ABORT, 'redeemed activation code hashes are immutable');
END;

CREATE TRIGGER master_activations_prevent_delete
BEFORE DELETE ON master_activations
BEGIN
  SELECT RAISE(ABORT, 'master activation records must be retained');
END;

CREATE TABLE user_sessions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  CHECK (expires_at > created_at),
  CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX idx_user_sessions_user_id ON user_sessions(user_id);

CREATE TABLE campaigns (
  id INTEGER PRIMARY KEY,
  master_user_id INTEGER NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (master_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX idx_campaigns_master_user_id ON campaigns(master_user_id);

CREATE TABLE campaign_members (
  id INTEGER PRIMARY KEY,
  campaign_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  joined_at TEXT NOT NULL,
  UNIQUE (campaign_id, user_id),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX idx_campaign_members_user_id ON campaign_members(user_id);

CREATE TRIGGER campaign_members_prevent_master_insert
BEFORE INSERT ON campaign_members
WHEN EXISTS (
  SELECT 1 FROM campaigns
  WHERE id = NEW.campaign_id AND master_user_id = NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'a campaign master cannot also be a campaign member');
END;

CREATE TRIGGER campaign_members_prevent_master_update
BEFORE UPDATE OF campaign_id, user_id ON campaign_members
WHEN EXISTS (
  SELECT 1 FROM campaigns
  WHERE id = NEW.campaign_id AND master_user_id = NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'a campaign master cannot also be a campaign member');
END;

CREATE TRIGGER campaign_members_transfer_characters_after_delete
AFTER DELETE ON campaign_members
WHEN EXISTS (SELECT 1 FROM campaigns WHERE id = OLD.campaign_id)
BEGIN
  UPDATE characters
  SET controlled_by_user_id = (
    SELECT master_user_id FROM campaigns WHERE id = OLD.campaign_id
  )
  WHERE campaign_id = OLD.campaign_id
    AND controlled_by_user_id = OLD.user_id;
END;

CREATE TRIGGER campaigns_prevent_master_from_being_member
BEFORE UPDATE OF master_user_id ON campaigns
WHEN NEW.master_user_id IS NOT OLD.master_user_id
  AND EXISTS (
    SELECT 1 FROM campaign_members
    WHERE campaign_id = OLD.id AND user_id = NEW.master_user_id
  )
BEGIN
  SELECT RAISE(ABORT, 'the new campaign master is already a campaign member');
END;

CREATE TRIGGER campaigns_transfer_master_characters
AFTER UPDATE OF master_user_id ON campaigns
WHEN NEW.master_user_id IS NOT OLD.master_user_id
BEGIN
  UPDATE characters
  SET controlled_by_user_id = NEW.master_user_id
  WHERE campaign_id = NEW.id
    AND controlled_by_user_id = OLD.master_user_id;
END;

CREATE TABLE campaign_invite_codes (
  id INTEGER PRIMARY KEY,
  campaign_id INTEGER NOT NULL,
  created_by_user_id INTEGER,
  code_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT,
  CHECK (expires_at IS NULL OR expires_at > created_at),
  CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX idx_campaign_invite_codes_campaign_id
  ON campaign_invite_codes(campaign_id);
CREATE INDEX idx_campaign_invite_codes_created_by_user_id
  ON campaign_invite_codes(created_by_user_id);

CREATE TRIGGER campaign_invite_codes_prevent_unrevocation
BEFORE UPDATE OF revoked_at ON campaign_invite_codes
WHEN OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL
BEGIN
  SELECT RAISE(ABORT, 'revoked campaign invite codes cannot be restored');
END;

CREATE TABLE characters (
  id INTEGER PRIMARY KEY,
  campaign_id INTEGER,
  library_owner_user_id INTEGER,
  created_by_user_id INTEGER,
  controlled_by_user_id INTEGER NOT NULL,
  source_character_id INTEGER,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  data_json TEXT NOT NULL
    CHECK (json_valid(data_json) AND json_type(data_json) = 'object'),
  data_version INTEGER NOT NULL CHECK (data_version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (campaign_id IS NULL
      AND library_owner_user_id IS NOT NULL
      AND controlled_by_user_id = library_owner_user_id)
    OR
    (campaign_id IS NOT NULL AND library_owner_user_id IS NULL)
  ),
  CHECK (source_character_id IS NULL OR source_character_id <> id),
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE,
  FOREIGN KEY (library_owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (controlled_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (source_character_id) REFERENCES characters(id) ON DELETE SET NULL
);
CREATE INDEX idx_characters_campaign_id ON characters(campaign_id);
CREATE INDEX idx_characters_library_owner_user_id ON characters(library_owner_user_id);
CREATE INDEX idx_characters_created_by_user_id ON characters(created_by_user_id);
CREATE INDEX idx_characters_controlled_by_user_id ON characters(controlled_by_user_id);
CREATE INDEX idx_characters_source_character_id ON characters(source_character_id);

CREATE TRIGGER characters_validate_controller_insert
BEFORE INSERT ON characters
WHEN NEW.campaign_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM campaigns c
    WHERE c.id = NEW.campaign_id
      AND (
        c.master_user_id = NEW.controlled_by_user_id
        OR EXISTS (
          SELECT 1 FROM campaign_members m
          WHERE m.campaign_id = NEW.campaign_id
            AND m.user_id = NEW.controlled_by_user_id
        )
      )
  )
BEGIN
  SELECT RAISE(ABORT, 'character controller must be the campaign master or a member');
END;

CREATE TRIGGER characters_validate_controller_update
BEFORE UPDATE OF campaign_id, library_owner_user_id, controlled_by_user_id ON characters
WHEN NEW.campaign_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM campaigns c
    WHERE c.id = NEW.campaign_id
      AND (
        c.master_user_id = NEW.controlled_by_user_id
        OR EXISTS (
          SELECT 1 FROM campaign_members m
          WHERE m.campaign_id = NEW.campaign_id
            AND m.user_id = NEW.controlled_by_user_id
        )
      )
  )
BEGIN
  SELECT RAISE(ABORT, 'character controller must be the campaign master or a member');
END;

CREATE TRIGGER characters_prevent_context_change
BEFORE UPDATE OF campaign_id, library_owner_user_id ON characters
WHEN NEW.campaign_id IS NOT OLD.campaign_id
  OR NEW.library_owner_user_id IS NOT OLD.library_owner_user_id
BEGIN
  SELECT RAISE(ABORT, 'character context is immutable; create an independent copy instead');
END;

CREATE TRIGGER users_delete_personal_characters
BEFORE DELETE ON users
BEGIN
  DELETE FROM campaign_members WHERE user_id = OLD.id;
  DELETE FROM characters
  WHERE campaign_id IS NULL AND library_owner_user_id = OLD.id;
END;

CREATE TABLE character_audit_log (
  id INTEGER PRIMARY KEY,
  character_id INTEGER,
  campaign_id INTEGER,
  personal_owner_user_id INTEGER,
  actor_user_id INTEGER,
  action_type TEXT NOT NULL CHECK (length(trim(action_type)) > 0),
  before_json TEXT CHECK (before_json IS NULL OR json_valid(before_json)),
  after_json TEXT CHECK (after_json IS NULL OR json_valid(after_json)),
  created_at TEXT NOT NULL,
  CHECK (
    (campaign_id IS NOT NULL AND personal_owner_user_id IS NULL)
    OR (campaign_id IS NULL AND personal_owner_user_id IS NOT NULL)
  ),
  FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE SET NULL,
  FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE,
  FOREIGN KEY (personal_owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX idx_character_audit_log_character_created
  ON character_audit_log(character_id, created_at);
CREATE INDEX idx_character_audit_log_campaign_created
  ON character_audit_log(campaign_id, created_at);
CREATE INDEX idx_character_audit_log_owner_created
  ON character_audit_log(personal_owner_user_id, created_at);
CREATE INDEX idx_character_audit_log_actor_user_id
  ON character_audit_log(actor_user_id);

CREATE TRIGGER character_audit_log_require_character_on_insert
BEFORE INSERT ON character_audit_log
WHEN NEW.character_id IS NULL
BEGIN
  SELECT RAISE(ABORT, 'new audit records must reference an existing character');
END;

CREATE TRIGGER character_audit_log_protect_character_link_update
BEFORE UPDATE OF character_id ON character_audit_log
WHEN NEW.character_id IS NOT OLD.character_id
  AND (
    NEW.character_id IS NOT NULL
    OR EXISTS (SELECT 1 FROM characters WHERE id = OLD.character_id)
  )
BEGIN
  SELECT RAISE(ABORT, 'audit character links can only be cleared when the character is deleted');
END;

CREATE TRIGGER character_audit_log_validate_context_insert
BEFORE INSERT ON character_audit_log
WHEN NEW.character_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM characters c
    WHERE c.id = NEW.character_id
      AND (
        (c.campaign_id IS NOT NULL
          AND NEW.campaign_id = c.campaign_id
          AND NEW.personal_owner_user_id IS NULL)
        OR
        (c.campaign_id IS NULL
          AND NEW.campaign_id IS NULL
          AND NEW.personal_owner_user_id = c.library_owner_user_id)
      )
  )
BEGIN
  SELECT RAISE(ABORT, 'audit context must match the character context');
END;

CREATE TRIGGER character_audit_log_validate_context_update
BEFORE UPDATE OF character_id, campaign_id, personal_owner_user_id ON character_audit_log
WHEN NEW.character_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM characters c
    WHERE c.id = NEW.character_id
      AND (
        (c.campaign_id IS NOT NULL
          AND NEW.campaign_id = c.campaign_id
          AND NEW.personal_owner_user_id IS NULL)
        OR
        (c.campaign_id IS NULL
          AND NEW.campaign_id IS NULL
          AND NEW.personal_owner_user_id = c.library_owner_user_id)
      )
  )
BEGIN
  SELECT RAISE(ABORT, 'audit context must match the character context');
END;

CREATE TRIGGER character_audit_log_prevent_context_change
BEFORE UPDATE OF campaign_id, personal_owner_user_id ON character_audit_log
WHEN NEW.campaign_id IS NOT OLD.campaign_id
  OR NEW.personal_owner_user_id IS NOT OLD.personal_owner_user_id
BEGIN
  SELECT RAISE(ABORT, 'audit context is immutable');
END;
