-- Kit Tracker database schema and seed data.
-- Runs only on first start, when the Postgres data volume is empty.

BEGIN;

-- productions
CREATE TABLE productions (
    id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        VARCHAR(100) NOT NULL UNIQUE,
    start_date  DATE,
    end_date    DATE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),

    CONSTRAINT productions_dates_valid
        CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

-- crew
CREATE TABLE crew (
    id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name   VARCHAR(100) NOT NULL,
    role        VARCHAR(50),
    email       VARCHAR(255) UNIQUE,
    active      BOOLEAN      NOT NULL DEFAULT true,   -- set false instead of deleting
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- kit
CREATE TABLE kit (
    id             INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    asset_tag      VARCHAR(20)  NOT NULL UNIQUE,      -- internal label, e.g. KT-0001
    serial_number  VARCHAR(100) UNIQUE,               -- manufacturer serial, optional
    name           VARCHAR(100) NOT NULL,
    category       VARCHAR(30)  NOT NULL,
    status         VARCHAR(20)  NOT NULL DEFAULT 'available',
    notes          TEXT,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),   -- set by the app on update

    CONSTRAINT kit_category_valid
        CHECK (category IN ('camera', 'audio', 'lighting', 'computing', 'comms', 'other')),
    CONSTRAINT kit_status_valid
        CHECK (status IN ('available', 'checked_out', 'in_repair', 'retired'))
);

-- checkouts
CREATE TABLE checkouts (
    id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kit_id          INT NOT NULL REFERENCES kit(id)         ON DELETE RESTRICT,
    crew_id         INT NOT NULL REFERENCES crew(id)        ON DELETE RESTRICT,
    production_id   INT NOT NULL REFERENCES productions(id) ON DELETE RESTRICT,
    checked_out_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    due_back        DATE,
    returned_at     TIMESTAMPTZ,                      -- NULL while checked out
    return_notes    TEXT,

    CONSTRAINT checkouts_return_after_checkout
        CHECK (returned_at IS NULL OR returned_at >= checked_out_at)
);

-- users: accounts that can sign in; passwords are stored only as Argon2 hashes
CREATE TABLE users (
    id             INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name      VARCHAR(100) NOT NULL,
    email          VARCHAR(255) NOT NULL UNIQUE,      -- stored in lower case by the API
    password_hash  TEXT         NOT NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- sessions: one row per signed-in browser; only a SHA-256 of the token is kept
CREATE TABLE sessions (
    token_hash  BYTEA       PRIMARY KEY,
    user_id     INT         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL
);

-- indexes
CREATE INDEX sessions_user_id_idx    ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE UNIQUE INDEX checkouts_one_open_per_kit
    ON checkouts (kit_id)
    WHERE returned_at IS NULL;

-- Postgres does not index foreign keys automatically
CREATE INDEX checkouts_kit_id_idx        ON checkouts (kit_id);
CREATE INDEX checkouts_crew_id_idx       ON checkouts (crew_id);
CREATE INDEX checkouts_production_id_idx ON checkouts (production_id);

-- seed data: dates are relative to the day the database is created
INSERT INTO crew (full_name, role, email) VALUES
    ('Tom Okafor',   'Camera Operator',    'tom.okafor@example.com'),
    ('Priya Shah',   'Sound Recordist',    'priya.shah@example.com'),
    ('Sam Reyes',    'Sound Assistant',    'sam.reyes@example.com'),
    ('Lena Fischer', 'Lighting Director',  'lena.fischer@example.com'),
    ('Marcus Bell',  'Production Manager', 'marcus.bell@example.com'),
    ('Aisha Khan',   'Edit Assistant',     'aisha.khan@example.com');

INSERT INTO productions (name, start_date, end_date) VALUES
    ('Daytime Live',          current_date - 100, NULL),
    ('Weekend Cookalong',     current_date - 70,  current_date + 6),
    ('Studio Kitchen',        current_date - 20,  current_date + 40),
    ('Summer Garden Special', current_date - 160, current_date - 110);

INSERT INTO kit (asset_tag, serial_number, name, category, status) VALUES
    ('KT-0001', 'FX6-1029384',  'Sony FX6 Camera',                  'camera',    'available'),
    ('KT-0002', 'FX6-1029391',  'Sony FX6 Camera',                  'camera',    'available'),
    ('KT-0003', 'SEN-77812',    'Sennheiser EW-DX Radio Mic',       'audio',     'available'),
    ('KT-0004', 'APT-300D-114', 'Aputure 300d Light',               'lighting',  'in_repair'),
    ('KT-0005', 'MBP-C02XK1',   'MacBook Pro 14"',                  'computing', 'available'),
    ('KT-0006', 'CN-E-70200',   'Canon CN-E 70-200mm Lens',         'camera',    'available'),
    ('KT-0007', 'BMD-P6K-552',  'Blackmagic Pocket 6K Camera',      'camera',    'available'),
    ('KT-0008', 'SEN-77813',    'Sennheiser EW-DX Radio Mic',       'audio',     'available'),
    ('KT-0009', 'ZF8N-20991',   'Zoom F8n Pro Recorder',            'audio',     'available'),
    ('KT-0010', 'RDE-NTG5-31',  'Rode NTG5 Shotgun Mic',            'audio',     'available'),
    ('KT-0011', 'BOOM-K-07',    'K-Tek Boom Pole',                  'audio',     'available'),
    ('KT-0012', 'AMA-200X-48',  'Aputure Amaran 200x',              'lighting',  'available'),
    ('KT-0013', 'AMA-200X-49',  'Aputure Amaran 200x',              'lighting',  'available'),
    ('KT-0014', 'LP-TUBE-6',    'Litepanels Astra 6X Panel',        'lighting',  'available'),
    ('KT-0015', 'MAN-C-STD-2',  'Manfrotto C-Stand Kit',            'lighting',  'available'),
    ('KT-0016', 'MBP-C02XK2',   'MacBook Pro 14"',                  'computing', 'available'),
    ('KT-0017', 'IPD-PRO-773',  'iPad Pro 12.9" (Script)',          'computing', 'available'),
    ('KT-0018', 'CC-FS-4402',   'Clear-Com FreeSpeak II Beltpack',  'comms',     'available'),
    ('KT-0019', 'CC-FS-4403',   'Clear-Com FreeSpeak II Beltpack',  'comms',     'available'),
    ('KT-0020', 'MOT-DP-118',   'Motorola DP4400e Radio',           'comms',     'available'),
    ('KT-0021', 'MOT-DP-119',   'Motorola DP4400e Radio',           'comms',     'available'),
    ('KT-0022', 'SAC-FL-90',    'Sachtler Flowtech 75 Tripod',      'camera',    'available'),
    ('KT-0023', 'ATM-NIN-5',    'Atomos Ninja V Monitor',           'camera',    'available'),
    ('KT-0024', 'TER-BOLT-6',   'Teradek Bolt 6 Transmitter',       'camera',    'in_repair'),
    ('KT-0025', 'SND-MX-302',   'Sound Devices MixPre-6 II',        'audio',     'available'),
    ('KT-0026', 'SSD-T7-2TB-1', 'Samsung T7 2TB SSD',               'computing', 'available'),
    ('KT-0027', 'VMT-BAT-150',  'V-Mount Battery Kit',              'other',     'available'),
    ('KT-0028', 'PEL-1650-03',  'Peli 1650 Flight Case',            'other',     'available'),
    ('KT-0029', 'CAN-C100-88',  'Canon C100 Camera',                'camera',    'retired');

-- IDs are looked up by unique values rather than hard-coded
INSERT INTO checkouts (kit_id, crew_id, production_id, checked_out_at, due_back, returned_at)
SELECT k.id, c.id, p.id, now() - v.out_days * interval '1 day', current_date + v.due_in,
       CASE WHEN v.back_days IS NULL THEN NULL ELSE now() - v.back_days * interval '1 day' END
FROM (VALUES
    -- open, two of them overdue
    ('KT-0003', 'priya.shah@example.com',   'Daytime Live',      30, -13, NULL),
    ('KT-0026', 'aisha.khan@example.com',   'Weekend Cookalong', 12,  -2, NULL),
    ('KT-0001', 'tom.okafor@example.com',   'Weekend Cookalong',  4,   4, NULL),
    ('KT-0012', 'lena.fischer@example.com', 'Studio Kitchen',     2,   6, NULL),
    ('KT-0006', 'tom.okafor@example.com',   'Weekend Cookalong',  4,   4, NULL),
    ('KT-0018', 'marcus.bell@example.com',  'Studio Kitchen',     6,  10, NULL),
    ('KT-0010', 'sam.reyes@example.com',    'Daytime Live',       3,   2, NULL),
    ('KT-0020', 'marcus.bell@example.com',  'Studio Kitchen',     6,  10, NULL),
    ('KT-0017', 'aisha.khan@example.com',   'Daytime Live',       1,   7, NULL),
    -- returned
    ('KT-0009', 'sam.reyes@example.com',    'Daytime Live',       8,  -1,    1),
    ('KT-0005', 'lena.fischer@example.com', 'Studio Kitchen',    10,  -4,    5),
    ('KT-0002', 'tom.okafor@example.com',   'Daytime Live',      15,  -8,    7),
    ('KT-0014', 'lena.fischer@example.com', 'Weekend Cookalong', 20, -12,   11),
    ('KT-0025', 'priya.shah@example.com',   'Summer Garden Special', 150, -125, 124)
) AS v(asset_tag, email, production, out_days, due_in, back_days)
JOIN kit k          ON k.asset_tag = v.asset_tag
JOIN crew c         ON c.email = v.email
JOIN productions p  ON p.name = v.production;

UPDATE kit SET status = 'checked_out', updated_at = now()
WHERE id IN (SELECT kit_id FROM checkouts WHERE returned_at IS NULL);

COMMIT;
