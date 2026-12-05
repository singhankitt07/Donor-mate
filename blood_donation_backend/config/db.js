import pg from "pg";

const { Pool } = pg;

let pool;
let schemaPromise;

export const getPool = () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be set to connect to Neon PostgreSQL.");
  }

  if (!pool) {
    pool = new Pool({
      connectionString,
      ssl: { rejectUnauthorized: true },
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
    pool.on("error", (error) => {
      console.error("Unexpected PostgreSQL pool error:", error.message);
    });
  }

  return pool;
};

export const connectDB = async () => {
  if (!schemaPromise) {
    schemaPromise = getPool()
      .query(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          age INTEGER,
          blood_group TEXT,
          gender TEXT CHECK (gender IS NULL OR gender IN ('Male', 'Female', 'Other')),
          phone TEXT,
          password TEXT NOT NULL,
          terms_condations BOOLEAN,
          profile_picture TEXT DEFAULT 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQIf4R5qPKHPNMyAqV-FjS_OTBB8pfUV29Phg&s',
          medical_report TEXT,
          user_type TEXT NOT NULL CHECK (user_type IN ('Donor', 'Hospital', 'Patient', 'Organization', 'Other')),
          city TEXT NOT NULL,
          address TEXT NOT NULL,
          state TEXT,
          postal_code TEXT,
          country TEXT NOT NULL DEFAULT 'India',
          available BOOLEAN NOT NULL DEFAULT false,
          location_shared BOOLEAN NOT NULL DEFAULT false,
          availability_confirmed_at TIMESTAMPTZ,
          latitude TEXT,
          longitude TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE users ADD COLUMN IF NOT EXISTS state TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS postal_code TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS country TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS available BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS location_shared BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS availability_confirmed_at TIMESTAMPTZ;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS eligibility_confirmed_at TIMESTAMPTZ;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS last_donation_at DATE;
        ALTER TABLE users ALTER COLUMN latitude DROP DEFAULT;
        ALTER TABLE users ALTER COLUMN longitude DROP DEFAULT;
        ALTER TABLE users ALTER COLUMN latitude DROP NOT NULL;
        ALTER TABLE users ALTER COLUMN longitude DROP NOT NULL;

        CREATE TABLE IF NOT EXISTS blood_requests (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          patient_name TEXT NOT NULL,
          phone TEXT NOT NULL,
          unit TEXT NOT NULL,
          date TEXT NOT NULL,
          time TEXT NOT NULL,
          blood_group TEXT NOT NULL,
          location TEXT NOT NULL,
          state TEXT,
          postal_code TEXT,
          note TEXT,
          requested_by TEXT,
          contact_shared BOOLEAN NOT NULL DEFAULT false,
          expires_at TIMESTAMP,
          status TEXT NOT NULL DEFAULT 'open',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS state TEXT;
        ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS postal_code TEXT;
        ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS contact_shared BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP;
        ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
        UPDATE blood_requests
        SET expires_at = (date || ' ' || time)::timestamp
        WHERE expires_at IS NULL
          AND date ~ '^\\d{4}-\\d{2}-\\d{2}$'
          AND time ~ '^(?:[01]\\d|2[0-3]):[0-5]\\d$'
          AND pg_input_is_valid(date || ' ' || time, 'timestamp');
        UPDATE blood_requests
        SET status = 'expired', updated_at = NOW()
        WHERE status = 'open' AND expires_at IS NULL;
        UPDATE blood_requests
        SET status = 'expired', updated_at = NOW()
        WHERE status = 'open'
          AND expires_at <= (NOW() AT TIME ZONE 'Asia/Kolkata');

        CREATE TABLE IF NOT EXISTS blood_request_responses (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          request_id TEXT NOT NULL REFERENCES blood_requests(id) ON DELETE CASCADE,
          donor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'interested'
            CHECK (status IN ('interested', 'accepted', 'declined')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (request_id, donor_id)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS blood_request_one_accepted_response_idx
          ON blood_request_responses (request_id)
          WHERE status = 'accepted';

        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          request_id TEXT REFERENCES blood_requests(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          read_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS safety_reports (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          request_id TEXT NOT NULL REFERENCES blood_requests(id) ON DELETE CASCADE,
          reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          details TEXT NOT NULL CHECK (length(details) BETWEEN 10 AND 1000),
          status TEXT NOT NULL DEFAULT 'open'
            CHECK (status IN ('open', 'reviewed', 'dismissed')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (request_id, reporter_id)
        );

        CREATE TABLE IF NOT EXISTS audit_events (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT,
          details JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS chat_conversations (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          kind TEXT NOT NULL CHECK (kind IN ('community', 'direct', 'group', 'support')),
          name TEXT,
          topic TEXT,
          icon TEXT,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          participant_one_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          participant_two_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          support_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          support_status TEXT NOT NULL DEFAULT 'open'
            CHECK (support_status IN ('open', 'resolved')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CHECK (
            (kind IN ('community', 'group')
              AND participant_one_id IS NULL AND participant_two_id IS NULL
              AND support_user_id IS NULL)
            OR (kind = 'direct' AND participant_one_id IS NOT NULL
                AND participant_two_id IS NOT NULL AND participant_one_id <> participant_two_id
                AND support_user_id IS NULL)
            OR (kind = 'support' AND participant_one_id IS NULL
                AND participant_two_id IS NULL AND support_user_id IS NOT NULL)
          )
        );
        ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS topic TEXT;
        ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS icon TEXT;
        ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS support_user_id TEXT
          REFERENCES users(id) ON DELETE CASCADE;
        ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS support_status TEXT NOT NULL DEFAULT 'open';
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'chat_conversations'::regclass
              AND conname = 'chat_conversations_support_status_check'
          ) THEN
            ALTER TABLE chat_conversations
              ADD CONSTRAINT chat_conversations_support_status_check
              CHECK (support_status IN ('open', 'resolved'));
          END IF;
          IF EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'chat_conversations'::regclass
              AND conname = 'chat_conversations_kind_check'
              AND position('support' IN pg_get_constraintdef(oid)) = 0
          ) THEN
            ALTER TABLE chat_conversations DROP CONSTRAINT chat_conversations_kind_check;
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'chat_conversations'::regclass
              AND conname = 'chat_conversations_kind_check'
          ) THEN
            ALTER TABLE chat_conversations
              ADD CONSTRAINT chat_conversations_kind_check
              CHECK (kind IN ('community', 'direct', 'group', 'support'));
          END IF;
          IF EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'chat_conversations'::regclass
              AND conname = 'chat_conversations_check'
              AND position('support' IN pg_get_constraintdef(oid)) = 0
          ) THEN
            ALTER TABLE chat_conversations DROP CONSTRAINT chat_conversations_check;
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'chat_conversations'::regclass
              AND conname = 'chat_conversations_check'
          ) THEN
            ALTER TABLE chat_conversations
              ADD CONSTRAINT chat_conversations_check
              CHECK (
                (kind IN ('community', 'group')
                  AND participant_one_id IS NULL AND participant_two_id IS NULL
                  AND support_user_id IS NULL)
                OR (kind = 'direct' AND participant_one_id IS NOT NULL
                    AND participant_two_id IS NOT NULL
                    AND participant_one_id <> participant_two_id
                    AND support_user_id IS NULL)
                OR (kind = 'support' AND participant_one_id IS NULL
                    AND participant_two_id IS NULL AND support_user_id IS NOT NULL)
              );
          END IF;
        END
        $$;
        CREATE UNIQUE INDEX IF NOT EXISTS chat_support_user_unique_idx
          ON chat_conversations (support_user_id) WHERE kind = 'support';
        CREATE TABLE IF NOT EXISTS chat_conversation_members (
          conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
          joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (conversation_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS chat_conversation_members_user_idx
          ON chat_conversation_members (user_id, conversation_id);
        INSERT INTO chat_conversations (id, kind, name)
        VALUES ('community', 'community', 'Community')
        ON CONFLICT (id) DO NOTHING;
        UPDATE chat_conversations
        SET topic = CASE id
          WHEN 'community' THEN 'General community'
          WHEN 'community-donors' THEN 'Donor support'
          WHEN 'community-questions' THEN 'Blood donation questions'
          WHEN 'community-wellness' THEN 'Health and wellbeing'
          WHEN 'community-local' THEN 'Local connections'
          ELSE COALESCE(topic, name, 'Community')
        END
        WHERE kind = 'community';
        INSERT INTO chat_conversations (id, kind, name, topic)
        VALUES
          ('community-donors', 'community', 'Donor support', 'Donor support'),
          ('community-questions', 'community', 'Donation Q&A', 'Blood donation questions'),
          ('community-wellness', 'community', 'Wellbeing', 'Health and wellbeing'),
          ('community-local', 'community', 'Local connections', 'Local connections')
        ON CONFLICT (id) DO NOTHING;

        CREATE TABLE IF NOT EXISTS chat_messages (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          body TEXT NOT NULL DEFAULT '',
          parent_message_id TEXT REFERENCES chat_messages(id) ON DELETE SET NULL,
          attachment_key TEXT,
          attachment_type TEXT,
          attachment_mime TEXT,
          attachment_size INTEGER,
          status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          delivery_status TEXT NOT NULL DEFAULT 'sent'
            CHECK (delivery_status IN ('sent', 'delivered', 'read')),
          sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          delivered_at TIMESTAMPTZ,
          read_at TIMESTAMPTZ
        );
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS parent_message_id TEXT
          REFERENCES chat_messages(id) ON DELETE SET NULL;
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_key TEXT;
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_type TEXT;
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_mime TEXT;
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_size INTEGER;
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS delivery_status TEXT NOT NULL DEFAULT 'sent';
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
        ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'chat_messages'::regclass
              AND conname = 'chat_messages_delivery_status_check'
          ) THEN
            ALTER TABLE chat_messages
              ADD CONSTRAINT chat_messages_delivery_status_check
              CHECK (delivery_status IN ('sent', 'delivered', 'read'));
          END IF;
          IF EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'chat_messages'::regclass
              AND conname = 'chat_messages_body_check'
          ) THEN
            ALTER TABLE chat_messages DROP CONSTRAINT chat_messages_body_check;
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'chat_messages'::regclass
              AND conname = 'chat_messages_body_or_attachment_check'
          ) THEN
            ALTER TABLE chat_messages
              ADD CONSTRAINT chat_messages_body_or_attachment_check
              CHECK (
                length(body) BETWEEN 0 AND 2000
                AND (length(body) > 0 OR attachment_key IS NOT NULL)
              );
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'chat_messages'::regclass
              AND conname = 'chat_messages_attachment_metadata_check'
          ) OR EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'chat_messages'::regclass
              AND conname = 'chat_messages_attachment_metadata_check'
              AND pg_get_constraintdef(oid) NOT ILIKE '%video%'
          ) THEN
            ALTER TABLE chat_messages
              DROP CONSTRAINT IF EXISTS chat_messages_attachment_metadata_check;
            ALTER TABLE chat_messages
              ADD CONSTRAINT chat_messages_attachment_metadata_check
              CHECK (
                (attachment_key IS NULL AND attachment_type IS NULL
                  AND attachment_mime IS NULL AND attachment_size IS NULL)
                OR
                (attachment_key IS NOT NULL
                  AND attachment_type IN ('image', 'audio', 'video')
                  AND attachment_mime IS NOT NULL
                  AND attachment_size BETWEEN 1 AND 3145728)
              );
          END IF;
        END $$;

        CREATE TABLE IF NOT EXISTS chat_message_reactions (
          message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          emoji TEXT NOT NULL CHECK (emoji IN ('❤️', '👍', '🙏', '🎉', '😊')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (message_id, user_id, emoji)
        );

        CREATE TABLE IF NOT EXISTS chat_conversation_reads (
          conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (conversation_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS chat_message_reads (
          message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (message_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS chat_message_receipts (
          message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          delivery_status TEXT NOT NULL DEFAULT 'sent'
            CHECK (delivery_status IN ('sent', 'delivered', 'read')),
          sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          delivered_at TIMESTAMPTZ,
          read_at TIMESTAMPTZ,
          PRIMARY KEY (message_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS chat_live_connections (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          conversation_id TEXT REFERENCES chat_conversations(id) ON DELETE CASCADE,
          connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '60 seconds'
        );
        ALTER TABLE chat_live_connections ALTER COLUMN conversation_id DROP NOT NULL;

        CREATE TABLE IF NOT EXISTS chat_profiles (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          avatar_key TEXT,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS chat_statuses (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          body TEXT NOT NULL DEFAULT '',
          media_key TEXT,
          media_type TEXT,
          media_mime TEXT,
          media_size INTEGER,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours',
          CHECK (
            length(body) BETWEEN 0 AND 700
            AND (length(body) > 0 OR media_key IS NOT NULL)
          ),
          CHECK (
            (media_key IS NULL AND media_type IS NULL AND media_mime IS NULL AND media_size IS NULL)
            OR (media_key IS NOT NULL AND media_type IN ('image', 'video')
                AND media_mime IS NOT NULL AND media_size BETWEEN 1 AND 3145728)
          )
        );

        CREATE TABLE IF NOT EXISTS chat_conversation_preferences (
          conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          muted BOOLEAN NOT NULL DEFAULT false,
          PRIMARY KEY (conversation_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS chat_user_preferences (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          show_online BOOLEAN NOT NULL DEFAULT true,
          read_receipts_enabled BOOLEAN NOT NULL DEFAULT true,
          theme TEXT NOT NULL DEFAULT 'rose'
            CHECK (theme IN ('rose', 'ocean', 'meadow', 'lavender', 'sunset')),
          appearance_mode TEXT NOT NULL DEFAULT 'system'
            CHECK (appearance_mode IN ('light', 'dark', 'system')),
          settings JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE chat_user_preferences
          ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'rose'
          CHECK (theme IN ('rose', 'ocean', 'meadow', 'lavender', 'sunset'));
        ALTER TABLE chat_user_preferences
          ADD COLUMN IF NOT EXISTS read_receipts_enabled BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE chat_user_preferences
          ADD COLUMN IF NOT EXISTS appearance_mode TEXT NOT NULL DEFAULT 'system'
          CHECK (appearance_mode IN ('light', 'dark', 'system'));
        ALTER TABLE chat_user_preferences
          ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;

        CREATE TABLE IF NOT EXISTS chat_presence (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          typing_updated_at TIMESTAMPTZ,
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          is_online BOOLEAN NOT NULL DEFAULT false
        );
        ALTER TABLE chat_presence ALTER COLUMN conversation_id DROP NOT NULL;
        ALTER TABLE chat_presence
          ADD COLUMN IF NOT EXISTS is_online BOOLEAN NOT NULL DEFAULT false;

        CREATE TABLE IF NOT EXISTS chat_pinned_messages (
          conversation_id TEXT PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE,
          message_id TEXT NOT NULL UNIQUE REFERENCES chat_messages(id) ON DELETE CASCADE,
          pinned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          pinned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS chat_blocks (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          blocked_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, blocked_user_id),
          CHECK (user_id <> blocked_user_id)
        );

        CREATE TABLE IF NOT EXISTS chat_reports (
          id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
          reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          message_id TEXT REFERENCES chat_messages(id) ON DELETE CASCADE,
          reported_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          details TEXT NOT NULL CHECK (length(details) BETWEEN 10 AND 1000),
          status TEXT NOT NULL DEFAULT 'open'
            CHECK (status IN ('open', 'reviewed', 'dismissed')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CHECK ((message_id IS NULL) <> (reported_user_id IS NULL))
        );

        CREATE UNIQUE INDEX IF NOT EXISTS chat_conversations_direct_pair_idx
          ON chat_conversations (participant_one_id, participant_two_id)
          WHERE kind = 'direct';
        CREATE INDEX IF NOT EXISTS chat_messages_conversation_created_idx
          ON chat_messages (conversation_id, created_at DESC, id DESC)
          WHERE status = 'visible';
        CREATE INDEX IF NOT EXISTS chat_messages_sender_created_idx
          ON chat_messages (sender_id, created_at DESC)
          WHERE status = 'visible';
        CREATE INDEX IF NOT EXISTS chat_message_receipts_user_status_idx
          ON chat_message_receipts (user_id, delivery_status, message_id);
        CREATE INDEX IF NOT EXISTS chat_message_receipts_message_status_idx
          ON chat_message_receipts (message_id, delivery_status);
        CREATE INDEX IF NOT EXISTS chat_live_connections_active_idx
          ON chat_live_connections (user_id, conversation_id, expires_at);
        CREATE INDEX IF NOT EXISTS chat_statuses_user_expires_idx
          ON chat_statuses (user_id, expires_at DESC);
        CREATE INDEX IF NOT EXISTS chat_statuses_expires_idx
          ON chat_statuses (expires_at);
        CREATE INDEX IF NOT EXISTS chat_conversations_participant_one_idx
          ON chat_conversations (participant_one_id, created_at DESC)
          WHERE kind = 'direct';
        CREATE INDEX IF NOT EXISTS chat_conversations_participant_two_idx
          ON chat_conversations (participant_two_id, created_at DESC)
          WHERE kind = 'direct';
        CREATE INDEX IF NOT EXISTS chat_reports_status_created_idx
          ON chat_reports (status, created_at ASC);
        CREATE UNIQUE INDEX IF NOT EXISTS chat_reports_message_reporter_idx
          ON chat_reports (message_id, reporter_id)
          WHERE message_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS chat_reports_user_reporter_idx
          ON chat_reports (reported_user_id, reporter_id)
          WHERE reported_user_id IS NOT NULL;

        CREATE INDEX IF NOT EXISTS users_donor_search_idx
          ON users (state, blood_group)
          WHERE user_type = 'Donor' AND available = true AND location_shared = true AND status = 'active';
        CREATE INDEX IF NOT EXISTS users_donor_group_search_idx
          ON users (blood_group)
          WHERE user_type = 'Donor' AND available = true AND location_shared = true AND status = 'active';
        CREATE INDEX IF NOT EXISTS blood_requests_status_created_idx
          ON blood_requests (status, created_at DESC);
        CREATE INDEX IF NOT EXISTS blood_request_responses_donor_idx
          ON blood_request_responses (donor_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS blood_requests_state_group_idx
          ON blood_requests (state, blood_group, created_at DESC)
          WHERE status = 'open' AND contact_shared = true;
        CREATE INDEX IF NOT EXISTS notifications_user_created_idx
          ON notifications (user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS safety_reports_status_created_idx
          ON safety_reports (status, created_at DESC);
        CREATE INDEX IF NOT EXISTS audit_events_actor_created_idx
          ON audit_events (actor_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS audit_events_action_created_idx
          ON audit_events (action, created_at DESC);
      `)
      .then(() => {
        console.log("PostgreSQL schema is ready.");
      })
      .catch((error) => {
        schemaPromise = undefined;
        throw error;
      });
  }

  await schemaPromise;
  await getPool().query("SELECT 1");
};
