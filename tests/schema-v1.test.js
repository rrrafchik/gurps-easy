import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { initializeDatabase } from '../server/database.js';

const NOW = '2026-01-01T00:00:00.000Z';
const LATER = '2026-01-02T00:00:00.000Z';
let temporaryDirectory;

function openTestDatabase(name = 'schema.sqlite') {
  return initializeDatabase({ databasePath: join(temporaryDirectory, name) });
}

function insertUser(database, username, normalized = username.toLowerCase()) {
  const result = database.prepare(`
    INSERT INTO users (username, username_normalized, password_hash, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(username, normalized, `hash:${username}`, NOW, NOW);
  return Number(result.lastInsertRowid);
}

function insertCampaign(database, masterUserId, name = 'Test campaign') {
  const result = database.prepare(`
    INSERT INTO campaigns (master_user_id, name, description, created_at, updated_at)
    VALUES (?, ?, NULL, ?, ?)
  `).run(masterUserId, name, NOW, NOW);
  return Number(result.lastInsertRowid);
}

function insertMember(database, campaignId, userId) {
  const result = database.prepare(`
    INSERT INTO campaign_members (campaign_id, user_id, joined_at) VALUES (?, ?, ?)
  `).run(campaignId, userId, NOW);
  return Number(result.lastInsertRowid);
}

function insertCharacter(database, {
  campaignId = null,
  ownerUserId = null,
  createdByUserId = null,
  controlledByUserId,
  sourceCharacterId = null,
  name = 'Test character',
  data = {},
  dataVersion = 1
}) {
  const result = database.prepare(`
    INSERT INTO characters (
      campaign_id, library_owner_user_id, created_by_user_id,
      controlled_by_user_id, source_character_id, name, data_json,
      data_version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    campaignId,
    ownerUserId,
    createdByUserId,
    controlledByUserId,
    sourceCharacterId,
    name,
    JSON.stringify(data),
    dataVersion,
    NOW,
    NOW
  );
  return Number(result.lastInsertRowid);
}

function insertAudit(database, {
  characterId = null,
  campaignId = null,
  personalOwnerUserId = null,
  actorUserId = null,
  actionType = 'updated',
  before = null,
  after = null
}) {
  const result = database.prepare(`
    INSERT INTO character_audit_log (
      character_id, campaign_id, personal_owner_user_id, actor_user_id,
      action_type, before_json, after_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    characterId,
    campaignId,
    personalOwnerUserId,
    actorUserId,
    actionType,
    before === null ? null : JSON.stringify(before),
    after === null ? null : JSON.stringify(after),
    NOW
  );
  return Number(result.lastInsertRowid);
}

function foreignKeyViolations(database) {
  return database.prepare('PRAGMA foreign_key_check').all().map((row) => ({ ...row }));
}

function waitForChildMessage(child, timeoutMs = 10_000) {
  return new Promise((resolveMessage, rejectMessage) => {
    const timer = setTimeout(() => {
      cleanup();
      rejectMessage(new Error('Тестовый SQLite-процесс не ответил вовремя.'));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      child.off('message', onMessage);
      child.off('error', onError);
      child.off('exit', onExit);
    };
    const onMessage = (message) => {
      cleanup();
      resolveMessage(message);
    };
    const onError = (error) => {
      cleanup();
      rejectMessage(error);
    };
    const onExit = (code, signal) => {
      cleanup();
      rejectMessage(new Error(`SQLite-процесс завершился неожиданно (code=${code}, signal=${signal}).`));
    };
    child.once('message', onMessage);
    child.once('error', onError);
    child.once('exit', onExit);
  });
}

function createMembershipChild(databasePath) {
  return fork(fileURLToPath(new URL('./helpers/membership-delete-child.js', import.meta.url)), [databasePath], {
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc']
  });
}

function waitForMembershipChildExit(child, timeoutMs = 3_000) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolveExit, rejectExit) => {
    const timer = setTimeout(() => {
      cleanup();
      rejectExit(new Error('SQLite-процесс не завершился вовремя.'));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      child.off('exit', onExit);
      child.off('error', onError);
    };
    const onExit = () => {
      cleanup();
      resolveExit();
    };
    const onError = (error) => {
      cleanup();
      rejectExit(error);
    };
    child.once('exit', onExit);
    child.once('error', onError);
  });
}

async function stopMembershipChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    const stopped = waitForChildMessage(child, 3_000);
    child.send({ type: 'stop' });
    await stopped;
    await waitForMembershipChildExit(child, 3_000);
  } catch (error) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await waitForMembershipChildExit(child, 3_000).catch(() => {});
    }
    throw error;
  }
}

beforeEach(() => {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'gurps-easy-schema-v1-'));
});

afterEach(() => {
  if (temporaryDirectory) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
    temporaryDirectory = undefined;
  }
});

describe('ER-модель GURPS Easy v1.0: миграции', () => {
  it('применяет миграцию 002 к существующей версии 1 и сохраняет app_metadata', () => {
    const databasePath = join(temporaryDirectory, 'upgrade.sqlite');
    const initialSql = readFileSync(new URL('../server/migrations/001_initial.sql', import.meta.url), 'utf8');
    const versionOne = new DatabaseSync(databasePath);
    versionOne.exec(initialSql);
    versionOne.exec('PRAGMA user_version = 1');
    versionOne.prepare('INSERT INTO app_metadata (key, value) VALUES (?, ?)')
      .run('existing-setting', 'preserve');
    versionOne.close();

    const database = initializeDatabase({ databasePath });
    try {
      const tables = database.prepare(`
        SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
        ORDER BY name
      `).all().map((row) => row.name);
      assert.deepEqual(tables, [
        'app_metadata',
        'campaign_invite_codes',
        'campaign_members',
        'campaigns',
        'character_audit_log',
        'characters',
        'master_activations',
        'user_sessions',
        'users'
      ]);
      assert.equal(database.prepare('PRAGMA user_version').get().user_version, 2);
      assert.equal(
        database.prepare('SELECT value FROM app_metadata WHERE key = ?').get('existing-setting').value,
        'preserve'
      );
      assert.deepEqual(foreignKeyViolations(database), []);
    } finally {
      database.close();
    }
  });

  it('повторно открывает актуальную схему без повторного создания таблиц', () => {
    const first = openTestDatabase();
    first.close();

    const second = openTestDatabase();
    try {
      assert.equal(second.prepare('PRAGMA user_version').get().user_version, 2);
      assert.equal(second.prepare(
        "SELECT count(*) AS count FROM sqlite_schema WHERE type='table' AND name='users'"
      ).get().count, 1);
    } finally {
      second.close();
    }
  });

  it('откатывает ошибочную следующую миграцию, сохраняя прежнюю запись и версию', () => {
    const databasePath = join(temporaryDirectory, 'rollback-existing.sqlite');
    const versionOne = new DatabaseSync(databasePath);
    versionOne.exec(readFileSync(new URL('../server/migrations/001_initial.sql', import.meta.url), 'utf8'));
    versionOne.exec('PRAGMA user_version = 1');
    versionOne.prepare('INSERT INTO app_metadata (key, value) VALUES (?, ?)')
      .run('untouched', 'original');
    versionOne.close();

    const migrationsDirectory = join(temporaryDirectory, 'broken-migrations');
    mkdirSync(migrationsDirectory);
    writeFileSync(join(migrationsDirectory, '001_initial.sql'), 'SELECT 1;');
    writeFileSync(join(migrationsDirectory, '002_broken.sql'), `
      CREATE TABLE rollback_marker (id INTEGER PRIMARY KEY);
      CREATE TABL deliberately_broken (id INTEGER);
    `);

    assert.throws(
      () => initializeDatabase({ databasePath, migrationsDirectory }),
      /не удалось выполнить миграцию 002_broken\.sql/iu
    );

    const verification = new DatabaseSync(databasePath, { readOnly: true });
    try {
      assert.equal(verification.prepare('PRAGMA user_version').get().user_version, 1);
      assert.equal(verification.prepare('SELECT value FROM app_metadata WHERE key = ?')
        .get('untouched').value, 'original');
      assert.equal(verification.prepare(
        "SELECT count(*) AS count FROM sqlite_schema WHERE type='table' AND name='rollback_marker'"
      ).get().count, 0);
    } finally {
      verification.close();
    }
  });

  it('создаёт необходимые индексы без повторения внешних ключей', () => {
    const database = openTestDatabase();
    try {
      const expectedIndexes = [
        'idx_master_activations_one_active_per_user',
        'idx_user_sessions_user_id',
        'idx_campaigns_master_user_id',
        'idx_campaign_members_user_id',
        'idx_campaign_invite_codes_campaign_id',
        'idx_campaign_invite_codes_created_by_user_id',
        'idx_characters_campaign_id',
        'idx_characters_library_owner_user_id',
        'idx_characters_created_by_user_id',
        'idx_characters_controlled_by_user_id',
        'idx_characters_source_character_id',
        'idx_character_audit_log_character_created',
        'idx_character_audit_log_campaign_created',
        'idx_character_audit_log_owner_created',
        'idx_character_audit_log_actor_user_id'
      ];
      const actualIndexes = database.prepare(`
        SELECT name FROM sqlite_schema WHERE type = 'index' AND name NOT LIKE 'sqlite_%'
      `).all().map((row) => row.name);
      for (const index of expectedIndexes) assert.ok(actualIndexes.includes(index), index);
      assert.equal(database.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    } finally {
      database.close();
    }
  });
});

describe('ER-модель v1.0: пользователи, сессии и активации', () => {
  it('обеспечивает уникальность нормализованного логина', () => {
    const database = openTestDatabase();
    try {
      insertUser(database, 'Player', 'player');
      assert.throws(() => insertUser(database, 'player', 'player'), /UNIQUE constraint failed/iu);
    } finally {
      database.close();
    }
  });

  it('разрешает несколько сессий пользователя, запрещает повтор токена и удаляет сессии каскадом', () => {
    const database = openTestDatabase();
    try {
      const userId = insertUser(database, 'session-user');
      const addSession = (token) => database.prepare(`
        INSERT INTO user_sessions (user_id, token_hash, created_at, expires_at)
        VALUES (?, ?, ?, ?)
      `).run(userId, token, NOW, LATER);

      addSession('token-hash-1');
      addSession('token-hash-2');
      assert.throws(() => addSession('token-hash-1'), /UNIQUE constraint failed/iu);
      assert.equal(database.prepare('SELECT count(*) AS count FROM user_sessions WHERE user_id = ?')
        .get(userId).count, 2);
      database.prepare('DELETE FROM users WHERE id = ?').run(userId);
      assert.equal(database.prepare('SELECT count(*) AS count FROM user_sessions').get().count, 0);
    } finally {
      database.close();
    }
  });

  it('ограничивает действующие активации, разрешает неиспользованные коды и не допускает повторного погашения', () => {
    const database = openTestDatabase();
    try {
      const userId = insertUser(database, 'master');
      const otherUserId = insertUser(database, 'other-master');
      const addCode = (hash) => database.prepare(`
        INSERT INTO master_activations (code_hash, created_at) VALUES (?, ?)
      `).run(hash, NOW).lastInsertRowid;
      const firstCode = Number(addCode('activation-1'));
      const secondCode = Number(addCode('activation-2'));
      addCode('unused-code-1');
      addCode('unused-code-2');

      database.prepare(`
        UPDATE master_activations SET redeemed_by_user_id = ?, redeemed_at = ? WHERE id = ?
      `).run(userId, LATER, firstCode);
      assert.throws(() => database.prepare(`
        UPDATE master_activations SET redeemed_by_user_id = ?, redeemed_at = ? WHERE id = ?
      `).run(userId, LATER, secondCode), /UNIQUE constraint failed/iu);

      database.prepare('UPDATE master_activations SET revoked_at = ? WHERE id = ?').run(LATER, firstCode);
      database.prepare(`
        UPDATE master_activations SET redeemed_by_user_id = ?, redeemed_at = ? WHERE id = ?
      `).run(userId, LATER, secondCode);
      assert.throws(() => database.prepare(`
        UPDATE master_activations SET redeemed_by_user_id = NULL, redeemed_at = NULL WHERE id = ?
      `).run(secondCode), /cannot be redeemed more than once/iu);

      database.prepare('DELETE FROM users WHERE id = ?').run(userId);
      const preservedActivation = database.prepare(`
        SELECT redeemed_by_user_id, redeemed_at FROM master_activations WHERE id = ?
      `).get(secondCode);
      assert.equal(preservedActivation.redeemed_by_user_id, null);
      assert.equal(preservedActivation.redeemed_at, LATER);
      assert.throws(() => database.prepare(`
        UPDATE master_activations SET redeemed_by_user_id = ?, redeemed_at = ? WHERE id = ?
      `).run(otherUserId, LATER, secondCode), /cannot be redeemed more than once/iu);
      assert.throws(() => database.prepare('UPDATE master_activations SET code_hash = ? WHERE id = ?')
        .run('replacement-hash', secondCode), /hashes are immutable/iu);
      assert.throws(() => database.prepare('DELETE FROM master_activations WHERE id = ?')
        .run(secondCode), /records must be retained/iu);
    } finally {
      database.close();
    }
  });
});

describe('ER-модель v1.0: кампании, участники и приглашения', () => {
  it('создаёт кампании только для существующего мастера и запрещает его членство', () => {
    const database = openTestDatabase();
    try {
      assert.throws(() => insertCampaign(database, 9000), /FOREIGN KEY constraint failed/iu);
      const masterId = insertUser(database, 'gm');
      const campaignId = insertCampaign(database, masterId);
      assert.throws(() => insertMember(database, campaignId, masterId), /cannot also be a campaign member/iu);
    } finally {
      database.close();
    }
  });

  it('запрещает повторное членство и разрешает игроку участвовать в разных кампаниях', () => {
    const database = openTestDatabase();
    try {
      const masterOne = insertUser(database, 'gm-one');
      const masterTwo = insertUser(database, 'gm-two');
      const player = insertUser(database, 'player');
      const campaignOne = insertCampaign(database, masterOne, 'One');
      const campaignTwo = insertCampaign(database, masterTwo, 'Two');
      insertMember(database, campaignOne, player);
      assert.throws(() => insertMember(database, campaignOne, player), /UNIQUE constraint failed/iu);
      insertMember(database, campaignTwo, player);
      assert.equal(database.prepare('SELECT count(*) AS count FROM campaign_members WHERE user_id = ?')
        .get(player).count, 2);
    } finally {
      database.close();
    }
  });

  it('при удалении членства передаёт персонажей мастеру, сохраняя автора', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const player = insertUser(database, 'player');
      const campaign = insertCampaign(database, master);
      insertMember(database, campaign, player);
      const character = insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: player,
        controlledByUserId: player
      });

      database.prepare('DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?')
        .run(campaign, player);
      const result = database.prepare(`
        SELECT controlled_by_user_id, created_by_user_id FROM characters WHERE id = ?
      `).get(character);
      assert.equal(result.controlled_by_user_id, master);
      assert.equal(result.created_by_user_id, player);
      assert.deepEqual(foreignKeyViolations(database), []);
    } finally {
      database.close();
    }
  });

  it('каскадное удаление участника передаёт его персонажей мастеру', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const player = insertUser(database, 'player');
      const campaign = insertCampaign(database, master);
      insertMember(database, campaign, player);
      const character = insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: player,
        controlledByUserId: player
      });

      database.prepare('DELETE FROM users WHERE id = ?').run(player);
      const result = database.prepare(`
        SELECT controlled_by_user_id, created_by_user_id FROM characters WHERE id = ?
      `).get(character);
      assert.equal(result.controlled_by_user_id, master);
      assert.equal(result.created_by_user_id, null);
      assert.equal(database.prepare('SELECT count(*) AS count FROM campaign_members WHERE user_id = ?')
        .get(player).count, 0);
      assert.deepEqual(foreignKeyViolations(database), []);
    } finally {
      database.close();
    }
  });

  it('передаёт мастеру все персонажи участника, сохраняя авторов', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const player = insertUser(database, 'player');
      const author = insertUser(database, 'other-author');
      const campaign = insertCampaign(database, master);
      insertMember(database, campaign, player);
      const ownedByPlayer = insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: player,
        controlledByUserId: player,
        name: 'Player character'
      });
      const authoredByOther = insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: author,
        controlledByUserId: player,
        name: 'Shared character'
      });

      database.prepare('DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?')
        .run(campaign, player);
      const characters = database.prepare(`
        SELECT id, controlled_by_user_id, created_by_user_id
        FROM characters WHERE id IN (?, ?) ORDER BY id
      `).all(ownedByPlayer, authoredByOther);
      assert.deepEqual(characters.map((row) => row.controlled_by_user_id), [master, master]);
      assert.deepEqual(characters.map((row) => row.created_by_user_id), [player, author]);
    } finally {
      database.close();
    }
  });

  it('передаёт персонажей участника мастерам их соответствующих кампаний', () => {
    const database = openTestDatabase();
    try {
      const masterOne = insertUser(database, 'gm-one');
      const masterTwo = insertUser(database, 'gm-two');
      const player = insertUser(database, 'player');
      const campaignOne = insertCampaign(database, masterOne, 'One');
      const campaignTwo = insertCampaign(database, masterTwo, 'Two');
      insertMember(database, campaignOne, player);
      insertMember(database, campaignTwo, player);
      const characterOne = insertCharacter(database, {
        campaignId: campaignOne,
        createdByUserId: player,
        controlledByUserId: player
      });
      const characterTwo = insertCharacter(database, {
        campaignId: campaignTwo,
        createdByUserId: player,
        controlledByUserId: player
      });

      database.prepare('DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?')
        .run(campaignOne, player);
      database.prepare('DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?')
        .run(campaignTwo, player);
      const characters = database.prepare(`
        SELECT id, controlled_by_user_id, created_by_user_id
        FROM characters WHERE id IN (?, ?) ORDER BY id
      `).all(characterOne, characterTwo);
      assert.deepEqual(characters.map((row) => row.controlled_by_user_id), [masterOne, masterTwo]);
      assert.deepEqual(characters.map((row) => row.created_by_user_id), [player, player]);
    } finally {
      database.close();
    }
  });

  it('повторное удаление отсутствующего членства не меняет персонажей', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const player = insertUser(database, 'player');
      const campaign = insertCampaign(database, master);
      insertMember(database, campaign, player);
      const character = insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: player,
        controlledByUserId: player
      });
      const removeMembership = database.prepare(
        'DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?'
      );

      assert.equal(removeMembership.run(campaign, player).changes, 1);
      const afterFirstDelete = database.prepare(`
        SELECT controlled_by_user_id, created_by_user_id FROM characters WHERE id = ?
      `).get(character);
      assert.equal(removeMembership.run(campaign, player).changes, 0);
      assert.deepEqual(database.prepare(`
        SELECT controlled_by_user_id, created_by_user_id FROM characters WHERE id = ?
      `).get(character), afterFirstDelete);
      assert.equal(afterFirstDelete.controlled_by_user_id, master);
      assert.equal(afterFirstDelete.created_by_user_id, player);
    } finally {
      database.close();
    }
  });

  it('сохраняет приглашения раздельно, обнуляет создателя и каскадно удаляет коды кампании', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const codeCreator = insertUser(database, 'invite-creator');
      const campaign = insertCampaign(database, master);
      const addInvite = (hash, expiresAt = null) => database.prepare(`
        INSERT INTO campaign_invite_codes (
          campaign_id, created_by_user_id, code_hash, created_at, expires_at
        ) VALUES (?, ?, ?, ?, ?)
      `).run(campaign, codeCreator, hash, NOW, expiresAt).lastInsertRowid;
      const firstInvite = Number(addInvite('invite-1', LATER));
      const secondInvite = Number(addInvite('invite-2'));
      assert.throws(() => addInvite('invite-1'), /UNIQUE constraint failed/iu);
      database.prepare('UPDATE campaign_invite_codes SET revoked_at = ? WHERE id = ?')
        .run(LATER, firstInvite);
      assert.throws(() => database.prepare('UPDATE campaign_invite_codes SET revoked_at = NULL WHERE id = ?')
        .run(firstInvite), /cannot be restored/iu);
      assert.equal(database.prepare('SELECT revoked_at FROM campaign_invite_codes WHERE id = ?')
        .get(firstInvite).revoked_at, LATER);
      assert.equal(database.prepare('SELECT revoked_at FROM campaign_invite_codes WHERE id = ?')
        .get(secondInvite).revoked_at, null);

      database.prepare('DELETE FROM users WHERE id = ?').run(codeCreator);
      assert.equal(database.prepare('SELECT created_by_user_id FROM campaign_invite_codes WHERE id = ?')
        .get(firstInvite).created_by_user_id, null);
      database.prepare('DELETE FROM campaigns WHERE id = ?').run(campaign);
      assert.equal(database.prepare('SELECT count(*) AS count FROM campaign_invite_codes').get().count, 0);
    } finally {
      database.close();
    }
  });
});

describe('ER-модель v1.0: персонажи', () => {
  it('создаёт личных персонажей только под управлением их владельца', () => {
    const database = openTestDatabase();
    try {
      const owner = insertUser(database, 'owner');
      const other = insertUser(database, 'other');
      const personal = insertCharacter(database, {
        ownerUserId: owner,
        createdByUserId: owner,
        controlledByUserId: owner,
        data: { attributes: { st: 10 } }
      });
      assert.equal(database.prepare('SELECT json_type(data_json) AS type FROM characters WHERE id = ?')
        .get(personal).type, 'object');
      assert.throws(() => insertCharacter(database, {
        ownerUserId: owner,
        controlledByUserId: other
      }), /CHECK constraint failed/iu);
    } finally {
      database.close();
    }
  });

  it('разрешает игроку и мастеру кампании создавать персонажей, но запрещает посторонних', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const player = insertUser(database, 'player');
      const outsider = insertUser(database, 'outsider');
      const campaign = insertCampaign(database, master);
      insertMember(database, campaign, player);

      const playerCharacter = insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: player,
        controlledByUserId: player
      });
      const npc = insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: master,
        controlledByUserId: master,
        name: 'NPC'
      });
      assert.ok(playerCharacter > 0);
      assert.ok(npc > 0);
      assert.throws(() => insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: master,
        controlledByUserId: outsider
      }), /controller must be the campaign master or a member/iu);
    } finally {
      database.close();
    }
  });

  it('запрещает контролёра из другой кампании и сохраняет автора при передаче мастеру', () => {
    const database = openTestDatabase();
    try {
      const masterOne = insertUser(database, 'gm-one');
      const masterTwo = insertUser(database, 'gm-two');
      const player = insertUser(database, 'player');
      const campaignOne = insertCampaign(database, masterOne, 'One');
      const campaignTwo = insertCampaign(database, masterTwo, 'Two');
      insertMember(database, campaignOne, player);
      insertMember(database, campaignTwo, player);
      const character = insertCharacter(database, {
        campaignId: campaignOne,
        createdByUserId: player,
        controlledByUserId: player
      });
      insertAudit(database, {
        characterId: character,
        campaignId: campaignOne,
        actorUserId: player,
        after: { hp: 10 }
      });
      assert.throws(() => database.prepare('UPDATE characters SET controlled_by_user_id = ? WHERE id = ?')
        .run(masterTwo, character), /controller must be the campaign master or a member/iu);
      database.prepare('UPDATE characters SET controlled_by_user_id = ? WHERE id = ?')
        .run(masterOne, character);
      const result = database.prepare(`
        SELECT controlled_by_user_id, created_by_user_id FROM characters WHERE id = ?
      `).get(character);
      assert.equal(result.controlled_by_user_id, masterOne);
      assert.equal(result.created_by_user_id, player);
    } finally {
      database.close();
    }
  });

  it('оставляет копии независимыми и обнуляет source_character_id при удалении оригинала', () => {
    const database = openTestDatabase();
    try {
      const owner = insertUser(database, 'owner');
      const original = insertCharacter(database, {
        ownerUserId: owner,
        controlledByUserId: owner,
        data: { note: 'original' }
      });
      const copyOne = insertCharacter(database, {
        ownerUserId: owner,
        controlledByUserId: owner,
        sourceCharacterId: original,
        name: 'Copy one',
        data: { note: 'copy one' }
      });
      const copyTwo = insertCharacter(database, {
        ownerUserId: owner,
        controlledByUserId: owner,
        sourceCharacterId: original,
        name: 'Copy two',
        data: { note: 'copy two' }
      });
      database.prepare('UPDATE characters SET data_json = ? WHERE id = ?')
        .run(JSON.stringify({ note: 'changed original' }), original);
      assert.equal(JSON.parse(database.prepare('SELECT data_json FROM characters WHERE id = ?')
        .get(copyOne).data_json).note, 'copy one');
      database.prepare('DELETE FROM characters WHERE id = ?').run(original);
      const copies = database.prepare(`
        SELECT id, source_character_id, data_json FROM characters WHERE id IN (?, ?) ORDER BY id
      `).all(copyOne, copyTwo);
      assert.equal(copies.length, 2);
      assert.ok(copies.every((copy) => copy.source_character_id === null));
      assert.deepEqual(copies.map((copy) => JSON.parse(copy.data_json).note), ['copy one', 'copy two']);
    } finally {
      database.close();
    }
  });

  it('отклоняет некорректный JSON, неверную версию и противоречивое размещение', () => {
    const database = openTestDatabase();
    try {
      const user = insertUser(database, 'user');
      const base = {
        ownerUserId: user,
        controlledByUserId: user
      };
      assert.throws(() => database.prepare(`
        INSERT INTO characters (
          library_owner_user_id, controlled_by_user_id, name, data_json,
          data_version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(user, user, 'Invalid JSON', '{bad', 1, NOW, NOW), /CHECK constraint failed/iu);
      assert.throws(() => insertCharacter(database, { ...base, dataVersion: 0 }), /CHECK constraint failed/iu);
      assert.throws(() => insertCharacter(database, {
        campaignId: 999,
        ownerUserId: user,
        controlledByUserId: user
      }), /CHECK constraint failed|FOREIGN KEY constraint failed|controller must be the campaign master or a member/iu);
      assert.throws(() => insertCharacter(database, {
        ownerUserId: null,
        controlledByUserId: user
      }), /CHECK constraint failed/iu);
    } finally {
      database.close();
    }
  });

  it('не допускает управления персонажем после потери членства и переносит его при смене мастера', () => {
    const database = openTestDatabase();
    try {
      const oldMaster = insertUser(database, 'old-gm');
      const newMaster = insertUser(database, 'new-gm');
      const player = insertUser(database, 'player');
      const campaign = insertCampaign(database, oldMaster);
      insertMember(database, campaign, player);
      const character = insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: oldMaster,
        controlledByUserId: oldMaster
      });

      insertMember(database, campaign, newMaster);
      assert.throws(() => database.prepare('UPDATE campaigns SET master_user_id = ? WHERE id = ?')
        .run(newMaster, campaign), /already a campaign member/iu);
      database.prepare('DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?')
        .run(campaign, newMaster);
      database.prepare('UPDATE campaigns SET master_user_id = ? WHERE id = ?')
        .run(newMaster, campaign);
      assert.equal(database.prepare('SELECT controlled_by_user_id FROM characters WHERE id = ?')
        .get(character).controlled_by_user_id, newMaster);
      assert.equal(database.prepare('SELECT created_by_user_id FROM characters WHERE id = ?')
        .get(character).created_by_user_id, oldMaster);
    } finally {
      database.close();
    }
  });

  it('проверяет все варианты UPDATE контролёра и запрещает перенос контекста персонажа', () => {
    const database = openTestDatabase();
    try {
      const masterOne = insertUser(database, 'gm-one');
      const masterTwo = insertUser(database, 'gm-two');
      const player = insertUser(database, 'player');
      const otherCampaignPlayer = insertUser(database, 'other-campaign-player');
      const campaignOne = insertCampaign(database, masterOne, 'One');
      const campaignTwo = insertCampaign(database, masterTwo, 'Two');
      insertMember(database, campaignOne, player);
      insertMember(database, campaignTwo, player);
      insertMember(database, campaignTwo, otherCampaignPlayer);
      const character = insertCharacter(database, {
        campaignId: campaignOne,
        createdByUserId: player,
        controlledByUserId: player
      });
      insertAudit(database, {
        characterId: character,
        campaignId: campaignOne,
        actorUserId: player,
        after: { hp: 10 }
      });
      const readCharacter = () => database.prepare(`
        SELECT campaign_id, library_owner_user_id, controlled_by_user_id, created_by_user_id
        FROM characters WHERE id = ?
      `).get(character);
      const initial = readCharacter();

      assert.throws(() => database.prepare('UPDATE characters SET campaign_id = ? WHERE id = ?')
        .run(campaignTwo, character), /context is immutable/iu);
      assert.deepEqual(readCharacter(), initial);

      assert.throws(() => database.prepare('UPDATE characters SET controlled_by_user_id = ? WHERE id = ?')
        .run(otherCampaignPlayer, character), /controller must be the campaign master or a member/iu);
      assert.deepEqual(readCharacter(), initial);

      assert.throws(() => database.prepare(`
        UPDATE characters SET campaign_id = ?, controlled_by_user_id = ? WHERE id = ?
      `).run(campaignTwo, masterTwo, character), /context is immutable/iu);
      assert.deepEqual(readCharacter(), initial);

      assert.throws(() => database.prepare('UPDATE characters SET campaign_id = ? WHERE id = ?')
        .run(campaignTwo, character), /context is immutable/iu);
      assert.deepEqual(readCharacter(), initial);

      assert.throws(() => database.prepare(`
        UPDATE characters SET campaign_id = ?, controlled_by_user_id = ? WHERE id = ?
      `).run(null, player, character), /context is immutable|CHECK constraint failed/iu);
      assert.deepEqual(readCharacter(), initial);

      const personal = insertCharacter(database, {
        ownerUserId: player,
        createdByUserId: player,
        controlledByUserId: player
      });
      const personalBefore = database.prepare(`
        SELECT campaign_id, library_owner_user_id, controlled_by_user_id, created_by_user_id
        FROM characters WHERE id = ?
      `).get(personal);
      assert.throws(() => database.prepare('UPDATE characters SET campaign_id = ? WHERE id = ?')
        .run(campaignOne, personal), /context is immutable|CHECK constraint failed/iu);
      assert.deepEqual(database.prepare(`
        SELECT campaign_id, library_owner_user_id, controlled_by_user_id, created_by_user_id
        FROM characters WHERE id = ?
      `).get(personal), personalBefore);

      database.prepare('UPDATE characters SET controlled_by_user_id = ? WHERE id = ?')
        .run(masterOne, character);
      assert.equal(readCharacter().controlled_by_user_id, masterOne);
      assert.equal(readCharacter().campaign_id, campaignOne);
      assert.equal(readCharacter().created_by_user_id, player);
    } finally {
      database.close();
    }
  });
});

describe('ER-модель v1.0: аудит', () => {
  it('хранит корректные JSON-снимки и требует ровно один контекст', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const owner = insertUser(database, 'owner');
      const campaign = insertCampaign(database, master);
      const character = insertCharacter(database, {
        campaignId: campaign,
        controlledByUserId: master
      });
      const auditId = insertAudit(database, {
        characterId: character,
        campaignId: campaign,
        actorUserId: master,
        before: { name: 'old' },
        after: { name: 'new' }
      });
      assert.equal(database.prepare('SELECT json_valid(before_json) AS valid FROM character_audit_log WHERE id = ?')
        .get(auditId).valid, 1);

      assert.throws(() => insertAudit(database, { campaignId: campaign }), /must reference an existing character/iu);
      assert.throws(() => insertAudit(database, { actorUserId: owner }), /must reference an existing character/iu);
      assert.throws(() => insertAudit(database, {
        characterId: character,
        campaignId: campaign,
        personalOwnerUserId: owner
      }), /audit context must match/iu);
      assert.throws(() => database.prepare(`
        INSERT INTO character_audit_log (
          character_id, campaign_id, action_type, before_json, created_at
        ) VALUES (?, ?, 'bad-json', '{invalid', ?)
      `).run(character, campaign, NOW), /CHECK constraint failed/iu);
    } finally {
      database.close();
    }
  });

  it('связывает запись аудита только с контекстом указанного персонажа', () => {
    const database = openTestDatabase();
    try {
      const masterOne = insertUser(database, 'gm-one');
      const masterTwo = insertUser(database, 'gm-two');
      const ownerOne = insertUser(database, 'owner-one');
      const ownerTwo = insertUser(database, 'owner-two');
      const campaignOne = insertCampaign(database, masterOne, 'One');
      const campaignTwo = insertCampaign(database, masterTwo, 'Two');
      const campaignCharacter = insertCharacter(database, {
        campaignId: campaignOne,
        controlledByUserId: masterOne
      });
      const anotherCampaignCharacter = insertCharacter(database, {
        campaignId: campaignOne,
        controlledByUserId: masterOne,
        name: 'Another character in the same campaign'
      });
      const personalCharacter = insertCharacter(database, {
        ownerUserId: ownerOne,
        controlledByUserId: ownerOne
      });
      const campaignAudit = insertAudit(database, {
        characterId: campaignCharacter,
        campaignId: campaignOne,
        actorUserId: masterOne
      });
      const personalAudit = insertAudit(database, {
        characterId: personalCharacter,
        personalOwnerUserId: ownerOne,
        actorUserId: ownerOne
      });

      assert.throws(() => insertAudit(database, {
        characterId: campaignCharacter,
        campaignId: campaignTwo
      }), /audit context must match/iu);
      assert.throws(() => insertAudit(database, {
        characterId: campaignCharacter,
        personalOwnerUserId: ownerOne
      }), /audit context must match/iu);
      assert.throws(() => insertAudit(database, {
        characterId: personalCharacter,
        personalOwnerUserId: ownerTwo
      }), /audit context must match/iu);
      assert.throws(() => insertAudit(database, {
        characterId: personalCharacter,
        campaignId: campaignOne
      }), /audit context must match/iu);

      assert.throws(() => database.prepare(`
        UPDATE character_audit_log SET campaign_id = ? WHERE id = ?
      `).run(campaignTwo, campaignAudit), /audit context is immutable/iu);
      assert.throws(() => database.prepare(`
        UPDATE character_audit_log SET character_id = NULL WHERE id = ?
      `).run(campaignAudit), /character links can only be cleared/iu);
      assert.throws(() => database.prepare(`
        UPDATE character_audit_log SET character_id = ? WHERE id = ?
      `).run(anotherCampaignCharacter, campaignAudit), /character links can only be cleared/iu);
      assert.throws(() => database.prepare(`
        UPDATE character_audit_log SET character_id = NULL, campaign_id = ? WHERE id = ?
      `).run(campaignTwo, campaignAudit), /context is immutable|character links can only be cleared/iu);
      assert.throws(() => database.prepare(`
        UPDATE character_audit_log SET personal_owner_user_id = ? WHERE id = ?
      `).run(ownerTwo, personalAudit), /audit context is immutable/iu);
      assert.equal(database.prepare('SELECT character_id FROM character_audit_log WHERE id = ?')
        .get(campaignAudit).character_id, campaignCharacter);
      assert.equal(database.prepare('SELECT campaign_id FROM character_audit_log WHERE id = ?')
        .get(campaignAudit).campaign_id, campaignOne);
      assert.equal(database.prepare('SELECT personal_owner_user_id FROM character_audit_log WHERE id = ?')
        .get(personalAudit).personal_owner_user_id, ownerOne);
    } finally {
      database.close();
    }
  });

  it('откатывает изменение персонажа, если запись соответствующего аудита не проходит проверку', () => {
    const database = openTestDatabase();
    try {
      const masterOne = insertUser(database, 'gm-one');
      const masterTwo = insertUser(database, 'gm-two');
      const campaignOne = insertCampaign(database, masterOne, 'One');
      const campaignTwo = insertCampaign(database, masterTwo, 'Two');
      const character = insertCharacter(database, {
        campaignId: campaignOne,
        controlledByUserId: masterOne,
        data: { hp: 10 }
      });
      let failed = false;

      database.exec('BEGIN IMMEDIATE');
      try {
        database.prepare('UPDATE characters SET data_json = ? WHERE id = ?')
          .run(JSON.stringify({ hp: 7 }), character);
        insertAudit(database, {
          characterId: character,
          campaignId: campaignTwo,
          before: { hp: 10 },
          after: { hp: 7 }
        });
        database.exec('COMMIT');
      } catch (error) {
        failed = true;
        assert.match(error.message, /audit context must match/iu);
        if (database.isTransaction) database.exec('ROLLBACK');
      }

      assert.equal(failed, true);
      assert.deepEqual(JSON.parse(database.prepare('SELECT data_json FROM characters WHERE id = ?')
        .get(character).data_json), { hp: 10 });
      assert.equal(database.prepare('SELECT count(*) AS count FROM character_audit_log').get().count, 0);
      assert.deepEqual(foreignKeyViolations(database), []);
    } finally {
      database.close();
    }
  });

  it('сохраняет аудит после удаления персонажа, удаляет его по контексту и обнуляет автора', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const player = insertUser(database, 'player');
      const actor = insertUser(database, 'actor');
      const campaign = insertCampaign(database, master);
      const campaignCharacter = insertCharacter(database, {
        campaignId: campaign,
        controlledByUserId: master
      });
      const campaignAudit = insertAudit(database, {
        characterId: campaignCharacter,
        campaignId: campaign,
        actorUserId: actor,
        after: { hp: 10 }
      });
      const personalCharacter = insertCharacter(database, {
        ownerUserId: player,
        controlledByUserId: player
      });
      const personalAudit = insertAudit(database, {
        characterId: personalCharacter,
        personalOwnerUserId: player,
        actorUserId: player,
        after: { note: 'private' }
      });

      database.prepare('DELETE FROM characters WHERE id = ?').run(campaignCharacter);
      const preservedAudit = database.prepare(`
        SELECT character_id, campaign_id, personal_owner_user_id, actor_user_id
        FROM character_audit_log WHERE id = ?
      `).get(campaignAudit);
      assert.equal(preservedAudit.character_id, null);
      assert.equal(preservedAudit.campaign_id, campaign);
      assert.equal(preservedAudit.personal_owner_user_id, null);
      assert.equal(preservedAudit.actor_user_id, actor);

      database.prepare('DELETE FROM characters WHERE id = ?').run(personalCharacter);
      const preservedPersonalAudit = database.prepare(`
        SELECT character_id, campaign_id, personal_owner_user_id
        FROM character_audit_log WHERE id = ?
      `).get(personalAudit);
      assert.equal(preservedPersonalAudit.character_id, null);
      assert.equal(preservedPersonalAudit.campaign_id, null);
      assert.equal(preservedPersonalAudit.personal_owner_user_id, player);

      database.prepare('DELETE FROM users WHERE id = ?').run(actor);
      assert.deepEqual({ ...database.prepare(`
        SELECT actor_user_id, campaign_id, personal_owner_user_id
        FROM character_audit_log WHERE id = ?
      `).get(campaignAudit) }, {
        actor_user_id: null,
        campaign_id: campaign,
        personal_owner_user_id: null
      });
      database.prepare('DELETE FROM campaigns WHERE id = ?').run(campaign);
      assert.equal(database.prepare('SELECT count(*) AS count FROM character_audit_log WHERE campaign_id = ?')
        .get(campaign).count, 0);
      assert.equal(database.prepare('SELECT count(*) AS count FROM characters WHERE id = ?')
        .get(personalCharacter).count, 0);
    } finally {
      database.close();
    }
  });

  it('удаляет личный аудит при удалении владельца', () => {
    const database = openTestDatabase();
    try {
      const owner = insertUser(database, 'owner');
      const personalCharacter = insertCharacter(database, {
        ownerUserId: owner,
        controlledByUserId: owner
      });
      insertAudit(database, {
        characterId: personalCharacter,
        personalOwnerUserId: owner,
        actorUserId: owner
      });
      database.prepare('DELETE FROM users WHERE id = ?').run(owner);
      assert.equal(database.prepare('SELECT count(*) AS count FROM characters').get().count, 0);
      assert.equal(database.prepare('SELECT count(*) AS count FROM character_audit_log').get().count, 0);
    } finally {
      database.close();
    }
  });
});

describe('ER-модель v1.0: каскады, конкурентные действия и целостность', () => {
  it('блокирует удаление мастера кампании и сохраняет его личные данные', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      insertCampaign(database, master);
      const personal = insertCharacter(database, {
        ownerUserId: master,
        controlledByUserId: master
      });
      assert.throws(() => database.prepare('DELETE FROM users WHERE id = ?').run(master),
        /FOREIGN KEY constraint failed/iu);
      assert.equal(database.prepare('SELECT count(*) AS count FROM characters WHERE id = ?')
        .get(personal).count, 1);
    } finally {
      database.close();
    }
  });

  it('удаляет аккаунт игрока транзакционно с передачей кампанийных персонажей', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const secondMaster = insertUser(database, 'second-gm');
      const player = insertUser(database, 'player');
      const campaign = insertCampaign(database, master);
      const secondCampaign = insertCampaign(database, secondMaster, 'Second campaign');
      insertMember(database, campaign, player);
      insertMember(database, secondCampaign, player);
      const campaignCharacter = insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: player,
        controlledByUserId: player
      });
      const secondCampaignCharacter = insertCharacter(database, {
        campaignId: secondCampaign,
        createdByUserId: player,
        controlledByUserId: player
      });
      const personalCharacter = insertCharacter(database, {
        ownerUserId: player,
        createdByUserId: player,
        controlledByUserId: player
      });
      database.prepare(`
        INSERT INTO user_sessions (user_id, token_hash, created_at, expires_at)
        VALUES (?, 'delete-session', ?, ?)
      `).run(player, NOW, LATER);
      database.prepare(`
        INSERT INTO master_activations (code_hash, redeemed_by_user_id, created_at, redeemed_at)
        VALUES ('delete-activation', ?, ?, ?)
      `).run(player, NOW, LATER);
      database.prepare(`
        INSERT INTO campaign_invite_codes (campaign_id, created_by_user_id, code_hash, created_at)
        VALUES (?, ?, 'delete-invite', ?)
      `).run(campaign, player, NOW);
      const campaignAuditId = insertAudit(database, {
        characterId: campaignCharacter,
        campaignId: campaign,
        actorUserId: player,
        after: { note: 'shared' }
      });
      insertAudit(database, {
        characterId: personalCharacter,
        personalOwnerUserId: player,
        actorUserId: player,
        after: { note: 'private' }
      });

      database.exec('BEGIN IMMEDIATE');
      try {
        database.prepare('DELETE FROM characters WHERE campaign_id IS NULL AND library_owner_user_id = ?')
          .run(player);
        database.prepare('DELETE FROM character_audit_log WHERE personal_owner_user_id = ?')
          .run(player);
        database.prepare('DELETE FROM campaign_members WHERE user_id = ?').run(player);
        database.prepare('UPDATE characters SET created_by_user_id = NULL WHERE created_by_user_id = ?')
          .run(player);
        database.prepare('DELETE FROM users WHERE id = ?').run(player);
        database.exec('COMMIT');
      } catch (error) {
        if (database.isTransaction) database.exec('ROLLBACK');
        throw error;
      }

      const preservedCharacter = database.prepare(`
        SELECT controlled_by_user_id, created_by_user_id FROM characters WHERE id = ?
      `).get(campaignCharacter);
      assert.equal(preservedCharacter.controlled_by_user_id, master);
      assert.equal(preservedCharacter.created_by_user_id, null);
      const preservedSecondCharacter = database.prepare(`
        SELECT controlled_by_user_id, created_by_user_id FROM characters WHERE id = ?
      `).get(secondCampaignCharacter);
      assert.equal(preservedSecondCharacter.controlled_by_user_id, secondMaster);
      assert.equal(preservedSecondCharacter.created_by_user_id, null);
      const preservedAudit = database.prepare(`
        SELECT character_id, campaign_id, personal_owner_user_id, actor_user_id
        FROM character_audit_log WHERE id = ?
      `).get(campaignAuditId);
      assert.equal(preservedAudit.character_id, campaignCharacter);
      assert.equal(preservedAudit.campaign_id, campaign);
      assert.equal(preservedAudit.personal_owner_user_id, null);
      assert.equal(preservedAudit.actor_user_id, null);
      assert.equal(database.prepare('SELECT count(*) AS count FROM characters WHERE id = ?')
        .get(personalCharacter).count, 0);
      assert.equal(database.prepare('SELECT count(*) AS count FROM user_sessions').get().count, 0);
      assert.equal(database.prepare('SELECT redeemed_by_user_id, redeemed_at FROM master_activations')
        .get().redeemed_by_user_id, null);
      assert.equal(database.prepare('SELECT created_by_user_id FROM campaign_invite_codes')
        .get().created_by_user_id, null);
      assert.deepEqual(foreignKeyViolations(database), []);
    } finally {
      database.close();
    }
  });

  it('удаляет кампанию с её персонажами и аудитом, сохраняя личных персонажей и копии', () => {
    const database = openTestDatabase();
    try {
      const masterOne = insertUser(database, 'gm-one');
      const masterTwo = insertUser(database, 'gm-two');
      const player = insertUser(database, 'player');
      const campaignOne = insertCampaign(database, masterOne, 'One');
      const campaignTwo = insertCampaign(database, masterTwo, 'Two');
      insertMember(database, campaignOne, player);
      insertMember(database, campaignTwo, player);
      const original = insertCharacter(database, {
        campaignId: campaignOne,
        controlledByUserId: player
      });
      const copy = insertCharacter(database, {
        campaignId: campaignTwo,
        controlledByUserId: player,
        sourceCharacterId: original,
        name: 'Independent copy',
        data: { copied: true }
      });
      const personal = insertCharacter(database, {
        ownerUserId: player,
        controlledByUserId: player
      });
      insertAudit(database, { characterId: original, campaignId: campaignOne, actorUserId: masterOne });

      database.prepare('DELETE FROM campaigns WHERE id = ?').run(campaignOne);
      assert.equal(database.prepare('SELECT count(*) AS count FROM characters WHERE campaign_id = ?')
        .get(campaignOne).count, 0);
      assert.equal(database.prepare('SELECT count(*) AS count FROM character_audit_log WHERE campaign_id = ?')
        .get(campaignOne).count, 0);
      const survivingCopy = database.prepare('SELECT source_character_id, data_json FROM characters WHERE id = ?')
        .get(copy);
      assert.equal(survivingCopy.source_character_id, null);
      assert.deepEqual(JSON.parse(survivingCopy.data_json), { copied: true });
      assert.equal(database.prepare('SELECT count(*) AS count FROM characters WHERE id = ?')
        .get(personal).count, 1);
      assert.deepEqual(foreignKeyViolations(database), []);
    } finally {
      database.close();
    }
  });

  it('сериализует два одновременных удаления членства в отдельных SQLite-процессах', async () => {
    const databasePath = join(temporaryDirectory, 'concurrent-delete.sqlite');
    const database = initializeDatabase({ databasePath });
    const master = insertUser(database, 'gm');
    const player = insertUser(database, 'player');
    const campaign = insertCampaign(database, master);
    insertMember(database, campaign, player);
      const character = insertCharacter(database, {
        campaignId: campaign,
        createdByUserId: player,
        controlledByUserId: player
      });
    database.close();

    const first = createMembershipChild(databasePath);
    const second = createMembershipChild(databasePath);
    try {
      assert.deepEqual(await Promise.all([
        waitForChildMessage(first),
        waitForChildMessage(second)
      ]), [{ type: 'armed' }, { type: 'armed' }]);

      const firstDelete = waitForChildMessage(first);
      first.send({ type: 'hold-delete', campaignId: campaign, userId: player });
      assert.deepEqual(await firstDelete, { type: 'held', changes: 1 });

      const secondWaiting = waitForChildMessage(second);
      second.send({ type: 'queued-delete', campaignId: campaign, userId: player });
      assert.deepEqual(await secondWaiting, { type: 'waiting-for-write-lock' });

      const committed = waitForChildMessage(first);
      const secondFinished = waitForChildMessage(second);
      first.send({ type: 'commit' });
      assert.deepEqual(await committed, { type: 'committed' });
      assert.deepEqual(await secondFinished, { type: 'delete-finished', changes: 0 });

      const verification = openTestDatabase('concurrent-delete.sqlite');
      try {
        assert.equal(verification.prepare('SELECT count(*) AS count FROM campaign_members')
          .get().count, 0);
        assert.deepEqual({ ...verification.prepare(`
          SELECT controlled_by_user_id, created_by_user_id FROM characters WHERE id = ?
        `).get(character) }, {
          controlled_by_user_id: master,
          created_by_user_id: player
        });
        assert.deepEqual(foreignKeyViolations(verification), []);
      } finally {
        verification.close();
      }
    } finally {
      await Promise.allSettled([stopMembershipChild(first), stopMembershipChild(second)]);
    }
  });

  it('откатывает изменение членства и передачу персонажа при ошибке транзакции', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const player = insertUser(database, 'player');
      const campaign = insertCampaign(database, master);
      insertMember(database, campaign, player);
      const character = insertCharacter(database, {
        campaignId: campaign,
        controlledByUserId: player
      });

      database.exec('BEGIN IMMEDIATE');
      let failed = false;
      try {
        database.prepare('DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?')
          .run(campaign, player);
        database.exec('INSERT INTO table_that_does_not_exist VALUES (1)');
        database.exec('COMMIT');
      } catch {
        failed = true;
        if (database.isTransaction) database.exec('ROLLBACK');
      }

      assert.equal(failed, true);
      assert.equal(database.prepare('SELECT count(*) AS count FROM campaign_members WHERE campaign_id = ? AND user_id = ?')
        .get(campaign, player).count, 1);
      assert.equal(database.prepare('SELECT controlled_by_user_id FROM characters WHERE id = ?')
        .get(character).controlled_by_user_id, player);
      assert.deepEqual(foreignKeyViolations(database), []);
    } finally {
      database.close();
    }
  });

  it('завершает все проверки внешних ключей и целостности без ошибок', () => {
    const database = openTestDatabase();
    try {
      const master = insertUser(database, 'gm');
      const player = insertUser(database, 'player');
      const campaign = insertCampaign(database, master);
      insertMember(database, campaign, player);
      const character = insertCharacter(database, { campaignId: campaign, controlledByUserId: player });
      insertAudit(database, {
        characterId: character,
        campaignId: campaign,
        actorUserId: master,
        after: { ok: true }
      });

      assert.deepEqual(foreignKeyViolations(database), []);
      assert.equal(database.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    } finally {
      database.close();
    }
  });
});
