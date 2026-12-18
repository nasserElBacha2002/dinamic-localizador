/*
  Migration: 197_billing_commercial_promotions.sql
  DIN-642 Fase 1 — Commercial promotion engine and company adhesions.

  Additive. No promotion seeds and no changes to subscriptions, trials, or obligations.
  Rollback: rollback/197_billing_commercial_promotions_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.billing_plans', N'U') IS NULL
   OR OBJECT_ID(N'dbo.companies', N'U') IS NULL
   OR OBJECT_ID(N'dbo.users', N'U') IS NULL
BEGIN
    THROW 50197, 'Precondition failed: billing_plans, companies, or users missing before 197.', 1;
END;
GO

IF OBJECT_ID(N'dbo.billing_commercial_promotions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_commercial_promotions (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_commercial_promotions PRIMARY KEY
            CONSTRAINT DF_bcp_id DEFAULT NEWID(),
        promotion_code NVARCHAR(64) NOT NULL,
        display_name NVARCHAR(160) NOT NULL,
        description NVARCHAR(1000) NULL,
        status NVARCHAR(20) NOT NULL,
        adhesion_opens_at DATETIME2 NULL,
        adhesion_closes_at DATETIME2 NULL,
        billing_plan_id UNIQUEIDENTIFIER NOT NULL,
        reference_currency CHAR(3) NOT NULL,
        reference_monthly_amount DECIMAL(18, 6) NOT NULL,
        terms_version NVARCHAR(40) NOT NULL,
        created_by_user_id UNIQUEIDENTIFIER NOT NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_bcp_created_at DEFAULT SYSUTCDATETIME(),
        updated_at DATETIME2 NOT NULL
            CONSTRAINT DF_bcp_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_bcp_promotion_code UNIQUE (promotion_code),
        CONSTRAINT FK_bcp_plan FOREIGN KEY (billing_plan_id) REFERENCES dbo.billing_plans (id),
        CONSTRAINT FK_bcp_created_by FOREIGN KEY (created_by_user_id) REFERENCES dbo.users (id),
        CONSTRAINT CK_bcp_status CHECK (
            status IN (N'DRAFT', N'ACTIVE', N'PAUSED', N'EXPIRED', N'ARCHIVED')
        ),
        CONSTRAINT CK_bcp_code CHECK (
            LEN(promotion_code) BETWEEN 1 AND 64
            AND promotion_code = UPPER(promotion_code)
            AND promotion_code NOT LIKE N'%[^A-Z0-9_]%'
        ),
        CONSTRAINT CK_bcp_currency CHECK (reference_currency LIKE '[A-Z][A-Z][A-Z]'),
        CONSTRAINT CK_bcp_amount_non_negative CHECK (reference_monthly_amount >= 0),
        CONSTRAINT CK_bcp_terms CHECK (LEN(terms_version) BETWEEN 1 AND 40),
        CONSTRAINT CK_bcp_name CHECK (LEN(display_name) BETWEEN 1 AND 160),
        CONSTRAINT CK_bcp_window CHECK (
            adhesion_closes_at IS NULL
            OR adhesion_opens_at IS NULL
            OR adhesion_closes_at > adhesion_opens_at
        )
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bcp_active_window'
      AND object_id = OBJECT_ID(N'dbo.billing_commercial_promotions')
)
BEGIN
    CREATE INDEX IX_bcp_active_window
        ON dbo.billing_commercial_promotions (status, adhesion_opens_at, adhesion_closes_at);
END;
GO

IF OBJECT_ID(N'dbo.billing_commercial_promotion_stages', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_commercial_promotion_stages (
        promotion_id UNIQUEIDENTIFIER NOT NULL,
        stage_order INT NOT NULL,
        stage_kind NVARCHAR(40) NOT NULL,
        period_count INT NOT NULL,
        contractual_commitment BIT NOT NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_bcps_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_billing_commercial_promotion_stages PRIMARY KEY (promotion_id, stage_order),
        CONSTRAINT FK_bcps_promotion
            FOREIGN KEY (promotion_id) REFERENCES dbo.billing_commercial_promotions (id),
        CONSTRAINT CK_bcps_stage_order CHECK (stage_order >= 1),
        CONSTRAINT CK_bcps_period_count CHECK (period_count >= 1 AND period_count <= 600),
        CONSTRAINT CK_bcps_kind CHECK (
            stage_kind IN (N'TRIAL_NO_COMMITMENT', N'BONIFIED', N'PAID_COMMITMENT')
        ),
        CONSTRAINT CK_bcps_commitment CHECK (
            (stage_kind = N'TRIAL_NO_COMMITMENT' AND contractual_commitment = 0)
            OR (stage_kind = N'BONIFIED')
            OR (stage_kind = N'PAID_COMMITMENT' AND contractual_commitment = 1)
        )
    );
END;
GO

IF OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_commercial_promotion_adhesions (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_commercial_promotion_adhesions PRIMARY KEY
            CONSTRAINT DF_bcpa_id DEFAULT NEWID(),
        company_id UNIQUEIDENTIFIER NOT NULL,
        promotion_id UNIQUEIDENTIFIER NOT NULL,
        terms_version NVARCHAR(40) NOT NULL,
        conditions_snapshot NVARCHAR(MAX) NOT NULL,
        conditions_digest CHAR(64) NOT NULL,
        status NVARCHAR(30) NOT NULL,
        acceptance_resume_status NVARCHAR(30) NULL,
        effective_start_on DATE NOT NULL,
        registered_at DATETIME2 NOT NULL,
        commitment_ends_on DATE NULL,
        paid_period_starts_on DATE NULL,
        calendar_ends_on DATE NOT NULL,
        idempotency_key NVARCHAR(128) NOT NULL,
        created_by_user_id UNIQUEIDENTIFIER NOT NULL,
        cancelled_at DATETIME2 NULL,
        cancelled_by_user_id UNIQUEIDENTIFIER NULL,
        cancellation_reason NVARCHAR(400) NULL,
        cancellation_idempotency_key NVARCHAR(128) NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_bcpa_created_at DEFAULT SYSUTCDATETIME(),
        updated_at DATETIME2 NOT NULL
            CONSTRAINT DF_bcpa_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_bcpa_company FOREIGN KEY (company_id) REFERENCES dbo.companies (id),
        CONSTRAINT FK_bcpa_promotion
            FOREIGN KEY (promotion_id) REFERENCES dbo.billing_commercial_promotions (id),
        CONSTRAINT FK_bcpa_created_by FOREIGN KEY (created_by_user_id) REFERENCES dbo.users (id),
        CONSTRAINT FK_bcpa_cancelled_by FOREIGN KEY (cancelled_by_user_id) REFERENCES dbo.users (id),
        CONSTRAINT UQ_bcpa_company_idempotency UNIQUE (company_id, idempotency_key),
        CONSTRAINT UQ_bcpa_company_promotion UNIQUE (company_id, promotion_id),
        CONSTRAINT CK_bcpa_status CHECK (
            status IN (
                N'PENDING',
                N'TRIAL',
                N'AWAITING_ACCEPTANCE',
                N'BONIFIED',
                N'PAID_COMMITMENT',
                N'COMPLETED',
                N'CANCELLED'
            )
        ),
        CONSTRAINT CK_bcpa_resume_shape CHECK (
            (
                status = N'AWAITING_ACCEPTANCE'
                AND acceptance_resume_status IN (N'PENDING', N'TRIAL', N'BONIFIED', N'PAID_COMMITMENT')
            )
            OR (
                status <> N'AWAITING_ACCEPTANCE'
                AND acceptance_resume_status IS NULL
            )
        ),
        CONSTRAINT CK_bcpa_cancel_shape CHECK (
            (
                status = N'CANCELLED'
                AND cancelled_at IS NOT NULL
                AND cancelled_by_user_id IS NOT NULL
                AND cancellation_reason IS NOT NULL
                AND LEN(cancellation_reason) BETWEEN 1 AND 400
                AND cancellation_idempotency_key IS NOT NULL
                AND LEN(cancellation_idempotency_key) BETWEEN 8 AND 128
            )
            OR (
                status <> N'CANCELLED'
                AND cancelled_at IS NULL
                AND cancelled_by_user_id IS NULL
                AND cancellation_reason IS NULL
                AND cancellation_idempotency_key IS NULL
            )
        ),
        CONSTRAINT CK_bcpa_digest CHECK (
            LEN(conditions_digest) = 64
            AND conditions_digest NOT LIKE N'%[^0-9a-f]%'
        ),
        CONSTRAINT CK_bcpa_snapshot_json CHECK (ISJSON(conditions_snapshot) = 1),
        CONSTRAINT CK_bcpa_terms CHECK (LEN(terms_version) BETWEEN 1 AND 40),
        CONSTRAINT CK_bcpa_calendar CHECK (calendar_ends_on > effective_start_on),
        CONSTRAINT CK_bcpa_commitment_end CHECK (
            commitment_ends_on IS NULL OR commitment_ends_on > effective_start_on
        ),
        CONSTRAINT CK_bcpa_paid_start CHECK (
            paid_period_starts_on IS NULL
            OR (
                paid_period_starts_on >= effective_start_on
                AND paid_period_starts_on < calendar_ends_on
            )
        )
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_bcpa_company_id'
      AND object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions')
)
BEGIN
    CREATE UNIQUE INDEX UQ_bcpa_company_id
        ON dbo.billing_commercial_promotion_adhesions (company_id, id);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_bcpa_company_cancellation_key'
      AND object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesions')
)
BEGIN
    CREATE UNIQUE INDEX UQ_bcpa_company_cancellation_key
        ON dbo.billing_commercial_promotion_adhesions (company_id, cancellation_idempotency_key)
        WHERE cancellation_idempotency_key IS NOT NULL;
END;
GO

IF OBJECT_ID(N'dbo.billing_commercial_promotion_adhesion_stages', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_commercial_promotion_adhesion_stages (
        company_id UNIQUEIDENTIFIER NOT NULL,
        adhesion_id UNIQUEIDENTIFIER NOT NULL,
        stage_order INT NOT NULL,
        stage_kind NVARCHAR(40) NOT NULL,
        period_count INT NOT NULL,
        contractual_commitment BIT NOT NULL,
        starts_on DATE NOT NULL,
        ends_on DATE NOT NULL,
        CONSTRAINT PK_billing_commercial_promotion_adhesion_stages
            PRIMARY KEY (adhesion_id, stage_order),
        CONSTRAINT FK_bcpas_adhesion_company
            FOREIGN KEY (company_id, adhesion_id)
            REFERENCES dbo.billing_commercial_promotion_adhesions (company_id, id),
        CONSTRAINT CK_bcpas_stage_order CHECK (stage_order >= 1),
        CONSTRAINT CK_bcpas_period_count CHECK (period_count >= 1 AND period_count <= 600),
        CONSTRAINT CK_bcpas_kind CHECK (
            stage_kind IN (N'TRIAL_NO_COMMITMENT', N'BONIFIED', N'PAID_COMMITMENT')
        ),
        CONSTRAINT CK_bcpas_commitment CHECK (
            (stage_kind = N'TRIAL_NO_COMMITMENT' AND contractual_commitment = 0)
            OR (stage_kind = N'BONIFIED')
            OR (stage_kind = N'PAID_COMMITMENT' AND contractual_commitment = 1)
        ),
        CONSTRAINT CK_bcpas_range CHECK (ends_on > starts_on)
    );
END;
GO

IF OBJECT_ID(N'dbo.billing_commercial_promotion_acceptances', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_commercial_promotion_acceptances (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_commercial_promotion_acceptances PRIMARY KEY
            CONSTRAINT DF_bcpx_id DEFAULT NEWID(),
        company_id UNIQUEIDENTIFIER NOT NULL,
        adhesion_id UNIQUEIDENTIFIER NOT NULL,
        accepted_by_user_id UNIQUEIDENTIFIER NOT NULL,
        accepted_at DATETIME2 NOT NULL,
        terms_version NVARCHAR(40) NOT NULL,
        conditions_snapshot NVARCHAR(MAX) NOT NULL,
        conditions_digest CHAR(64) NOT NULL,
        idempotency_key NVARCHAR(128) NOT NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_bcpx_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_bcpx_adhesion_company
            FOREIGN KEY (company_id, adhesion_id)
            REFERENCES dbo.billing_commercial_promotion_adhesions (company_id, id),
        CONSTRAINT FK_bcpx_accepted_by FOREIGN KEY (accepted_by_user_id) REFERENCES dbo.users (id),
        CONSTRAINT UQ_bcpx_adhesion UNIQUE (adhesion_id),
        CONSTRAINT UQ_bcpx_company_idempotency UNIQUE (company_id, idempotency_key),
        CONSTRAINT CK_bcpx_digest CHECK (
            LEN(conditions_digest) = 64
            AND conditions_digest NOT LIKE N'%[^0-9a-f]%'
        ),
        CONSTRAINT CK_bcpx_snapshot_json CHECK (ISJSON(conditions_snapshot) = 1),
        CONSTRAINT CK_bcpx_terms CHECK (LEN(terms_version) BETWEEN 1 AND 40)
    );
END;
GO

IF OBJECT_ID(N'dbo.billing_commercial_promotion_events', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_commercial_promotion_events (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_commercial_promotion_events PRIMARY KEY
            CONSTRAINT DF_bcpe_id DEFAULT NEWID(),
        promotion_id UNIQUEIDENTIFIER NOT NULL,
        event_type NVARCHAR(40) NOT NULL,
        from_status NVARCHAR(20) NULL,
        to_status NVARCHAR(20) NULL,
        actor_user_id UNIQUEIDENTIFIER NOT NULL,
        occurred_at DATETIME2 NOT NULL,
        payload_json NVARCHAR(MAX) NULL,
        CONSTRAINT FK_bcpe_promotion
            FOREIGN KEY (promotion_id) REFERENCES dbo.billing_commercial_promotions (id),
        CONSTRAINT FK_bcpe_actor FOREIGN KEY (actor_user_id) REFERENCES dbo.users (id),
        CONSTRAINT CK_bcpe_event_type CHECK (
            event_type IN (
                N'CREATED',
                N'DRAFT_UPDATED',
                N'PUBLISHED',
                N'PAUSED',
                N'RESUMED',
                N'EXPIRED',
                N'ARCHIVED'
            )
        ),
        CONSTRAINT CK_bcpe_payload CHECK (payload_json IS NULL OR ISJSON(payload_json) = 1)
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bcpe_promotion_time'
      AND object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_events')
)
BEGIN
    CREATE INDEX IX_bcpe_promotion_time
        ON dbo.billing_commercial_promotion_events (promotion_id, occurred_at, id);
END;
GO

IF OBJECT_ID(N'dbo.billing_commercial_promotion_adhesion_events', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.billing_commercial_promotion_adhesion_events (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_billing_commercial_promotion_adhesion_events PRIMARY KEY
            CONSTRAINT DF_bcpae_id DEFAULT NEWID(),
        company_id UNIQUEIDENTIFIER NOT NULL,
        adhesion_id UNIQUEIDENTIFIER NOT NULL,
        event_type NVARCHAR(40) NOT NULL,
        from_status NVARCHAR(30) NULL,
        to_status NVARCHAR(30) NULL,
        actor_user_id UNIQUEIDENTIFIER NOT NULL,
        occurred_at DATETIME2 NOT NULL,
        idempotency_key NVARCHAR(128) NULL,
        payload_json NVARCHAR(MAX) NULL,
        CONSTRAINT FK_bcpae_adhesion_company
            FOREIGN KEY (company_id, adhesion_id)
            REFERENCES dbo.billing_commercial_promotion_adhesions (company_id, id),
        CONSTRAINT FK_bcpae_actor FOREIGN KEY (actor_user_id) REFERENCES dbo.users (id),
        CONSTRAINT CK_bcpae_event_type CHECK (
            event_type IN (N'CREATED', N'STATUS_CHANGED', N'ACCEPTANCE_RECORDED', N'CANCELLED')
        ),
        CONSTRAINT CK_bcpae_payload CHECK (payload_json IS NULL OR ISJSON(payload_json) = 1)
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_bcpae_company_adhesion_time'
      AND object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesion_events')
)
BEGIN
    CREATE INDEX IX_bcpae_company_adhesion_time
        ON dbo.billing_commercial_promotion_adhesion_events (company_id, adhesion_id, occurred_at, id);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'UQ_bcpae_company_idempotency'
      AND object_id = OBJECT_ID(N'dbo.billing_commercial_promotion_adhesion_events')
)
BEGIN
    CREATE UNIQUE INDEX UQ_bcpae_company_idempotency
        ON dbo.billing_commercial_promotion_adhesion_events (company_id, idempotency_key)
        WHERE idempotency_key IS NOT NULL;
END;
GO

CREATE OR ALTER FUNCTION dbo.fn_billing_promotion_adhesion_first_status (
    @company_id UNIQUEIDENTIFIER,
    @adhesion_id UNIQUEIDENTIFIER
)
RETURNS NVARCHAR(30)
AS
BEGIN
    DECLARE @status NVARCHAR(30);
    SELECT TOP 1 @status = CASE stage_kind
        WHEN N'TRIAL_NO_COMMITMENT' THEN N'TRIAL'
        WHEN N'BONIFIED' THEN N'BONIFIED'
        WHEN N'PAID_COMMITMENT' THEN N'PAID_COMMITMENT'
        ELSE NULL
    END
    FROM dbo.billing_commercial_promotion_adhesion_stages
    WHERE company_id = @company_id
      AND adhesion_id = @adhesion_id
    ORDER BY stage_order;
    RETURN @status;
END;
GO

CREATE OR ALTER FUNCTION dbo.fn_billing_promotion_adhesion_last_status (
    @company_id UNIQUEIDENTIFIER,
    @adhesion_id UNIQUEIDENTIFIER
)
RETURNS NVARCHAR(30)
AS
BEGIN
    DECLARE @status NVARCHAR(30);
    SELECT TOP 1 @status = CASE stage_kind
        WHEN N'TRIAL_NO_COMMITMENT' THEN N'TRIAL'
        WHEN N'BONIFIED' THEN N'BONIFIED'
        WHEN N'PAID_COMMITMENT' THEN N'PAID_COMMITMENT'
        ELSE NULL
    END
    FROM dbo.billing_commercial_promotion_adhesion_stages
    WHERE company_id = @company_id
      AND adhesion_id = @adhesion_id
    ORDER BY stage_order DESC;
    RETURN @status;
END;
GO

CREATE OR ALTER FUNCTION dbo.fn_billing_promotion_adhesion_next_status (
    @company_id UNIQUEIDENTIFIER,
    @adhesion_id UNIQUEIDENTIFIER,
    @current_status NVARCHAR(30)
)
RETURNS NVARCHAR(30)
AS
BEGIN
    DECLARE @next NVARCHAR(30);

    ;WITH ordered AS (
        SELECT
            stage_order,
            CASE stage_kind
                WHEN N'TRIAL_NO_COMMITMENT' THEN N'TRIAL'
                WHEN N'BONIFIED' THEN N'BONIFIED'
                WHEN N'PAID_COMMITMENT' THEN N'PAID_COMMITMENT'
                ELSE NULL
            END AS commercial_status
        FROM dbo.billing_commercial_promotion_adhesion_stages
        WHERE company_id = @company_id
          AND adhesion_id = @adhesion_id
    ),
    flagged AS (
        SELECT
            stage_order,
            commercial_status,
            LAG(commercial_status) OVER (ORDER BY stage_order) AS previous_status
        FROM ordered
    ),
    seq AS (
        SELECT
            commercial_status,
            ROW_NUMBER() OVER (ORDER BY stage_order) AS seq_no
        FROM flagged
        WHERE commercial_status IS NOT NULL
          AND (previous_status IS NULL OR previous_status <> commercial_status)
    )
    SELECT TOP 1 @next = nxt.commercial_status
    FROM seq cur
    INNER JOIN seq nxt ON nxt.seq_no = cur.seq_no + 1
    WHERE cur.commercial_status = @current_status
    ORDER BY cur.seq_no;

    RETURN @next;
END;
GO

CREATE OR ALTER TRIGGER dbo.TR_bcp_guard
ON dbo.billing_commercial_promotions
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        WHERE NOT EXISTS (SELECT 1 FROM deleted d WHERE d.id = i.id)
          AND i.status <> N'DRAFT'
    )
    BEGIN
        THROW 50197, 'New commercial promotions must be created as DRAFT.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE i.promotion_code <> d.promotion_code
    )
    BEGIN
        THROW 50197, 'Commercial promotion code is immutable.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE (
            i.billing_plan_id <> d.billing_plan_id
            OR i.reference_currency <> d.reference_currency
            OR i.reference_monthly_amount <> d.reference_monthly_amount
            OR i.terms_version <> d.terms_version
        )
        AND (
            d.status <> N'DRAFT'
            OR EXISTS (
                SELECT 1
                FROM dbo.billing_commercial_promotion_adhesions a
                WHERE a.promotion_id = d.id
            )
        )
    )
    BEGIN
        THROW 50197, 'Promotion economic conditions are immutable after publish or adhesion.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE i.status <> d.status
          AND NOT (
              (d.status = N'DRAFT' AND i.status IN (N'ACTIVE', N'ARCHIVED'))
              OR (d.status = N'ACTIVE' AND i.status IN (N'PAUSED', N'EXPIRED'))
              OR (d.status = N'PAUSED' AND i.status IN (N'ACTIVE', N'EXPIRED', N'ARCHIVED'))
              OR (d.status = N'EXPIRED' AND i.status = N'ARCHIVED')
          )
    )
    BEGIN
        THROW 50197, 'Invalid commercial promotion status transition.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE i.status = N'ACTIVE'
          AND d.status <> N'ACTIVE'
          AND NOT EXISTS (
              SELECT 1
              FROM dbo.billing_commercial_promotion_stages s
              WHERE s.promotion_id = i.id
          )
    )
    BEGIN
        THROW 50197, 'Cannot activate a commercial promotion without stages.', 1;
    END;
END;
GO

CREATE OR ALTER TRIGGER dbo.TR_bcps_frozen
ON dbo.billing_commercial_promotion_stages
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM (
            SELECT promotion_id FROM inserted
            UNION
            SELECT promotion_id FROM deleted
        ) touched
        INNER JOIN dbo.billing_commercial_promotions p ON p.id = touched.promotion_id
        WHERE p.status <> N'DRAFT'
           OR EXISTS (
               SELECT 1
               FROM dbo.billing_commercial_promotion_adhesions a
               WHERE a.promotion_id = p.id
           )
    )
    BEGIN
        THROW 50197, 'Promotion stages are frozen after publish or adhesion.', 1;
    END;
END;
GO

CREATE OR ALTER TRIGGER dbo.TR_bcpa_insert_guard
ON dbo.billing_commercial_promotion_adhesions
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM inserted
        WHERE status <> N'PENDING'
           OR acceptance_resume_status IS NOT NULL
           OR cancelled_at IS NOT NULL
    )
    BEGIN
        THROW 50197, 'New promotion adhesions must start as PENDING.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN dbo.billing_commercial_promotions p ON p.id = i.promotion_id
        WHERE p.status <> N'ACTIVE'
    )
    BEGIN
        THROW 50197, 'Promotion adhesions require an ACTIVE promotion.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN dbo.billing_commercial_promotions p ON p.id = i.promotion_id
        INNER JOIN dbo.billing_plans bp ON bp.id = p.billing_plan_id
        WHERE bp.is_active <> 1
    )
    BEGIN
        THROW 50197, 'New promotion adhesions require an active commercial plan.', 1;
    END;
END;
GO

CREATE OR ALTER TRIGGER dbo.TR_bcpa_update_guard
ON dbo.billing_commercial_promotion_adhesions
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE i.company_id <> d.company_id
           OR i.promotion_id <> d.promotion_id
           OR i.terms_version <> d.terms_version
           OR i.conditions_snapshot <> d.conditions_snapshot
           OR i.conditions_digest <> d.conditions_digest
           OR i.effective_start_on <> d.effective_start_on
           OR i.registered_at <> d.registered_at
           OR i.idempotency_key <> d.idempotency_key
           OR i.created_by_user_id <> d.created_by_user_id
           OR i.created_at <> d.created_at
           OR i.calendar_ends_on <> d.calendar_ends_on
           OR i.commitment_ends_on <> d.commitment_ends_on
           OR (i.commitment_ends_on IS NULL AND d.commitment_ends_on IS NOT NULL)
           OR (i.commitment_ends_on IS NOT NULL AND d.commitment_ends_on IS NULL)
           OR i.paid_period_starts_on <> d.paid_period_starts_on
           OR (i.paid_period_starts_on IS NULL AND d.paid_period_starts_on IS NOT NULL)
           OR (i.paid_period_starts_on IS NOT NULL AND d.paid_period_starts_on IS NULL)
    )
    BEGIN
        THROW 50197, 'Promotion adhesion contractual snapshot is immutable.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE d.cancelled_at IS NOT NULL
          AND (
              i.status <> d.status
              OR i.cancelled_at <> d.cancelled_at
              OR i.cancelled_by_user_id <> d.cancelled_by_user_id
              OR i.cancellation_reason <> d.cancellation_reason
              OR i.cancellation_idempotency_key <> d.cancellation_idempotency_key
              OR ISNULL(i.acceptance_resume_status, N'') <> ISNULL(d.acceptance_resume_status, N'')
          )
    )
    BEGIN
        THROW 50197, 'Cancelled promotion adhesions are immutable.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE i.status = d.status
          AND ISNULL(i.acceptance_resume_status, N'') <> ISNULL(d.acceptance_resume_status, N'')
    )
    BEGIN
        THROW 50197, 'Acceptance resume status cannot change without a status transition.', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE i.status <> d.status
          AND NOT (
              (
                  i.status = N'CANCELLED'
                  AND d.status IN (N'PENDING', N'TRIAL', N'AWAITING_ACCEPTANCE', N'BONIFIED', N'PAID_COMMITMENT')
                  AND i.acceptance_resume_status IS NULL
              )
              OR (
                  i.status = N'AWAITING_ACCEPTANCE'
                  AND d.status IN (N'PENDING', N'TRIAL', N'BONIFIED', N'PAID_COMMITMENT')
                  AND i.acceptance_resume_status = d.status
              )
              OR (
                  d.status = N'AWAITING_ACCEPTANCE'
                  AND i.status <> N'CANCELLED'
                  AND i.acceptance_resume_status IS NULL
                  AND EXISTS (
                      SELECT 1
                      FROM dbo.billing_commercial_promotion_acceptances acc
                      WHERE acc.company_id = i.company_id
                        AND acc.adhesion_id = i.id
                        AND acc.terms_version = i.terms_version
                        AND RTRIM(acc.conditions_digest) = RTRIM(i.conditions_digest)
                  )
                  AND (
                      (
                          d.acceptance_resume_status = N'PENDING'
                          AND dbo.fn_billing_promotion_adhesion_first_status(i.company_id, i.id) IS NOT NULL
                          AND i.status = dbo.fn_billing_promotion_adhesion_first_status(i.company_id, i.id)
                      )
                      OR (
                          d.acceptance_resume_status IN (N'TRIAL', N'BONIFIED', N'PAID_COMMITMENT')
                          AND i.status = d.acceptance_resume_status
                      )
                  )
              )
              OR (
                  d.status = N'PENDING'
                  AND i.acceptance_resume_status IS NULL
                  AND dbo.fn_billing_promotion_adhesion_first_status(i.company_id, i.id) IS NOT NULL
                  AND i.status = dbo.fn_billing_promotion_adhesion_first_status(i.company_id, i.id)
              )
              OR (
                  i.status = N'COMPLETED'
                  AND i.acceptance_resume_status IS NULL
                  AND dbo.fn_billing_promotion_adhesion_last_status(i.company_id, i.id) IS NOT NULL
                  AND d.status = dbo.fn_billing_promotion_adhesion_last_status(i.company_id, i.id)
                  AND d.status IN (N'TRIAL', N'BONIFIED', N'PAID_COMMITMENT')
              )
              OR (
                  d.status IN (N'TRIAL', N'BONIFIED', N'PAID_COMMITMENT')
                  AND i.acceptance_resume_status IS NULL
                  AND dbo.fn_billing_promotion_adhesion_next_status(i.company_id, i.id, d.status) IS NOT NULL
                  AND i.status = dbo.fn_billing_promotion_adhesion_next_status(i.company_id, i.id, d.status)
              )
          )
    )
    BEGIN
        THROW 50197, 'Invalid promotion adhesion status transition.', 1;
    END;
END;
GO

CREATE OR ALTER TRIGGER dbo.TR_bcpas_immutable
ON dbo.billing_commercial_promotion_adhesion_stages
AFTER UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (SELECT 1 FROM deleted)
    BEGIN
        THROW 50197, 'Promotion adhesion calendar snapshots cannot be modified or removed.', 1;
    END;
END;
GO

CREATE OR ALTER TRIGGER dbo.TR_bcpx_immutable
ON dbo.billing_commercial_promotion_acceptances
AFTER UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (SELECT 1 FROM deleted)
    BEGIN
        THROW 50197, 'Promotion contractual acceptances cannot be modified or removed.', 1;
    END;
END;
GO

CREATE OR ALTER TRIGGER dbo.TR_bcpe_immutable
ON dbo.billing_commercial_promotion_events
AFTER UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (SELECT 1 FROM deleted)
    BEGIN
        THROW 50197, 'Promotion events cannot be modified or removed.', 1;
    END;
END;
GO

CREATE OR ALTER TRIGGER dbo.TR_bcpae_immutable
ON dbo.billing_commercial_promotion_adhesion_events
AFTER UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (SELECT 1 FROM deleted)
    BEGIN
        THROW 50197, 'Promotion adhesion events cannot be modified or removed.', 1;
    END;
END;
GO
