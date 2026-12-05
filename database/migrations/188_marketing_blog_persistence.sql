/*
  Migration: 188_marketing_blog_persistence.sql
  DIN-590 Fase 2A — platform-scoped marketing blog articles, revisions, and action history.

  Notes:
  - publication_status (article) is separate from workflow_status (revision).
  - Approved revisions are immutable via trigger; published slugs are locked after first publish.
  - content_sha256 is SHA-256 hex over canonical JSON (see blog-approvable-content-sha256.ts).
  - Action history uses marketing_blog_action_logs (dual human/credential actors). platform_audit_logs
    remains available for cross-cutting platform admin events without widening its NOT NULL user_id.

  Rollback: rollback/188_marketing_blog_persistence_rollback.sql
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.marketing_blog_integration_credentials', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.marketing_blog_integration_credentials (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_marketing_blog_integration_credentials PRIMARY KEY
            CONSTRAINT DF_marketing_blog_integration_credentials_id DEFAULT NEWID(),
        name NVARCHAR(120) NOT NULL,
        key_prefix NVARCHAR(16) NOT NULL,
        active BIT NOT NULL
            CONSTRAINT DF_marketing_blog_integration_credentials_active DEFAULT 1,
        created_by_user_id UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_marketing_blog_integration_credentials_created_at DEFAULT SYSUTCDATETIME(),
        revoked_at DATETIME2 NULL,
        CONSTRAINT FK_marketing_blog_integration_credentials_created_by
            FOREIGN KEY (created_by_user_id) REFERENCES dbo.users (id)
    );
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.marketing_blog_articles (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_marketing_blog_articles PRIMARY KEY
            CONSTRAINT DF_marketing_blog_articles_id DEFAULT NEWID(),
        slug NVARCHAR(120) NOT NULL,
        publication_status NVARCHAR(30) NOT NULL
            CONSTRAINT DF_marketing_blog_articles_publication_status DEFAULT N'DRAFT',
        published_revision_id UNIQUEIDENTIFIER NULL,
        pending_revision_id UNIQUEIDENTIFIER NULL,
        published_at DATETIME2 NULL,
        unpublished_at DATETIME2 NULL,
        archived_at DATETIME2 NULL,
        slug_locked BIT NOT NULL
            CONSTRAINT DF_marketing_blog_articles_slug_locked DEFAULT 0,
        row_version ROWVERSION NOT NULL,
        created_by_user_id UNIQUEIDENTIFIER NULL,
        created_by_credential_id UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_marketing_blog_articles_created_at DEFAULT SYSUTCDATETIME(),
        updated_at DATETIME2 NOT NULL
            CONSTRAINT DF_marketing_blog_articles_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_marketing_blog_articles_slug UNIQUE (slug),
        CONSTRAINT CK_marketing_blog_articles_publication_status CHECK (
            publication_status IN (N'DRAFT', N'PUBLISHED', N'UNPUBLISHED', N'ARCHIVED')
        ),
        CONSTRAINT CK_marketing_blog_articles_slug_format CHECK (
            slug COLLATE Latin1_General_BIN2 = LOWER(slug) COLLATE Latin1_General_BIN2
            AND slug COLLATE Latin1_General_BIN2 = RTRIM(slug) COLLATE Latin1_General_BIN2
            AND LEN(slug) BETWEEN 1 AND 120
            AND PATINDEX(N'%[^a-z0-9-]%' COLLATE Latin1_General_BIN2, slug COLLATE Latin1_General_BIN2) = 0
            AND slug NOT LIKE N'-%'
            AND slug NOT LIKE N'%-'
            AND slug NOT LIKE N'%--%'
        ),
        CONSTRAINT FK_marketing_blog_articles_created_by_user
            FOREIGN KEY (created_by_user_id) REFERENCES dbo.users (id),
        CONSTRAINT FK_marketing_blog_articles_created_by_credential
            FOREIGN KEY (created_by_credential_id) REFERENCES dbo.marketing_blog_integration_credentials (id),
        CONSTRAINT CK_marketing_blog_articles_created_by_xor CHECK (
            (created_by_user_id IS NOT NULL AND created_by_credential_id IS NULL)
            OR (created_by_user_id IS NULL AND created_by_credential_id IS NOT NULL)
        )
    );
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_article_revisions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.marketing_blog_article_revisions (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_marketing_blog_article_revisions PRIMARY KEY
            CONSTRAINT DF_marketing_blog_article_revisions_id DEFAULT NEWID(),
        article_id UNIQUEIDENTIFIER NOT NULL,
        revision_number INT NOT NULL,
        workflow_status NVARCHAR(30) NOT NULL
            CONSTRAINT DF_marketing_blog_article_revisions_workflow_status DEFAULT N'DRAFT',
        title NVARCHAR(300) NOT NULL,
        summary NVARCHAR(1000) NULL,
        body_markdown NVARCHAR(MAX) NOT NULL,
        hero_image_object_key NVARCHAR(512) NULL,
        hero_image_alt NVARCHAR(300) NULL,
        meta_title NVARCHAR(120) NULL,
        meta_description NVARCHAR(320) NULL,
        content_sha256 CHAR(64) NOT NULL,
        author_user_id UNIQUEIDENTIFIER NULL,
        author_credential_id UNIQUEIDENTIFIER NULL,
        submitted_at DATETIME2 NULL,
        changes_requested_at DATETIME2 NULL,
        changes_requested_by_user_id UNIQUEIDENTIFIER NULL,
        changes_request_note NVARCHAR(2000) NULL,
        approved_at DATETIME2 NULL,
        approved_by_user_id UNIQUEIDENTIFIER NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_marketing_blog_article_revisions_created_at DEFAULT SYSUTCDATETIME(),
        updated_at DATETIME2 NOT NULL
            CONSTRAINT DF_marketing_blog_article_revisions_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_marketing_blog_article_revisions_number UNIQUE (article_id, revision_number),
        CONSTRAINT CK_marketing_blog_article_revisions_workflow_status CHECK (
            workflow_status IN (N'DRAFT', N'PENDING_REVIEW', N'CHANGES_REQUESTED', N'APPROVED')
        ),
        CONSTRAINT CK_marketing_blog_article_revisions_content_sha256 CHECK (
            LEN(content_sha256) = 64
            AND content_sha256 NOT LIKE N'%[^0-9A-Fa-f]%'
        ),
        CONSTRAINT CK_marketing_blog_article_revisions_author_xor CHECK (
            (author_user_id IS NOT NULL AND author_credential_id IS NULL)
            OR (author_user_id IS NULL AND author_credential_id IS NOT NULL)
        ),
        CONSTRAINT CK_marketing_blog_article_revisions_approved_metadata CHECK (
            workflow_status <> N'APPROVED'
            OR (approved_by_user_id IS NOT NULL AND approved_at IS NOT NULL)
        ),
        CONSTRAINT FK_marketing_blog_article_revisions_article
            FOREIGN KEY (article_id) REFERENCES dbo.marketing_blog_articles (id),
        CONSTRAINT FK_marketing_blog_article_revisions_author_user
            FOREIGN KEY (author_user_id) REFERENCES dbo.users (id),
        CONSTRAINT FK_marketing_blog_article_revisions_author_credential
            FOREIGN KEY (author_credential_id) REFERENCES dbo.marketing_blog_integration_credentials (id),
        CONSTRAINT FK_marketing_blog_article_revisions_changes_requested_by
            FOREIGN KEY (changes_requested_by_user_id) REFERENCES dbo.users (id),
        CONSTRAINT FK_marketing_blog_article_revisions_approved_by
            FOREIGN KEY (approved_by_user_id) REFERENCES dbo.users (id)
    );
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_article_revisions', N'U') IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = N'UQ_marketing_blog_article_revisions_article_pair'
          AND object_id = OBJECT_ID(N'dbo.marketing_blog_article_revisions')
   )
BEGIN
    CREATE UNIQUE INDEX UQ_marketing_blog_article_revisions_article_pair
        ON dbo.marketing_blog_article_revisions (article_id, id);
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NOT NULL
   AND EXISTS (
        SELECT 1 FROM sys.foreign_keys
        WHERE name = N'FK_marketing_blog_articles_published_revision'
   )
BEGIN
    ALTER TABLE dbo.marketing_blog_articles
        DROP CONSTRAINT FK_marketing_blog_articles_published_revision;
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NOT NULL
   AND EXISTS (
        SELECT 1 FROM sys.foreign_keys
        WHERE name = N'FK_marketing_blog_articles_pending_revision'
   )
BEGIN
    ALTER TABLE dbo.marketing_blog_articles
        DROP CONSTRAINT FK_marketing_blog_articles_pending_revision;
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NOT NULL
   AND OBJECT_ID(N'dbo.marketing_blog_article_revisions', N'U') IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM sys.foreign_keys
        WHERE name = N'FK_marketing_blog_articles_published_revision_pair'
   )
BEGIN
    ALTER TABLE dbo.marketing_blog_articles
        ADD CONSTRAINT FK_marketing_blog_articles_published_revision_pair
            FOREIGN KEY (id, published_revision_id)
            REFERENCES dbo.marketing_blog_article_revisions (article_id, id);
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NOT NULL
   AND OBJECT_ID(N'dbo.marketing_blog_article_revisions', N'U') IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM sys.foreign_keys
        WHERE name = N'FK_marketing_blog_articles_pending_revision_pair'
   )
BEGIN
    ALTER TABLE dbo.marketing_blog_articles
        ADD CONSTRAINT FK_marketing_blog_articles_pending_revision_pair
            FOREIGN KEY (id, pending_revision_id)
            REFERENCES dbo.marketing_blog_article_revisions (article_id, id);
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_action_logs', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.marketing_blog_action_logs (
        id UNIQUEIDENTIFIER NOT NULL
            CONSTRAINT PK_marketing_blog_action_logs PRIMARY KEY
            CONSTRAINT DF_marketing_blog_action_logs_id DEFAULT NEWID(),
        article_id UNIQUEIDENTIFIER NOT NULL,
        revision_id UNIQUEIDENTIFIER NULL,
        action NVARCHAR(80) NOT NULL,
        result NVARCHAR(40) NOT NULL
            CONSTRAINT DF_marketing_blog_action_logs_result DEFAULT N'SUCCESS',
        actor_user_id UNIQUEIDENTIFIER NULL,
        actor_credential_id UNIQUEIDENTIFIER NULL,
        request_id NVARCHAR(64) NULL,
        detail_json NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL
            CONSTRAINT DF_marketing_blog_action_logs_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT CK_marketing_blog_action_logs_result CHECK (
            result IN (N'SUCCESS', N'DENIED', N'ERROR')
        ),
        CONSTRAINT CK_marketing_blog_action_logs_actor CHECK (
            (actor_user_id IS NOT NULL AND actor_credential_id IS NULL)
            OR (actor_user_id IS NULL AND actor_credential_id IS NOT NULL)
        ),
        CONSTRAINT FK_marketing_blog_action_logs_article
            FOREIGN KEY (article_id) REFERENCES dbo.marketing_blog_articles (id),
        CONSTRAINT FK_marketing_blog_action_logs_article_revision_pair
            FOREIGN KEY (article_id, revision_id)
            REFERENCES dbo.marketing_blog_article_revisions (article_id, id),
        CONSTRAINT FK_marketing_blog_action_logs_actor_user
            FOREIGN KEY (actor_user_id) REFERENCES dbo.users (id),
        CONSTRAINT FK_marketing_blog_action_logs_actor_credential
            FOREIGN KEY (actor_credential_id) REFERENCES dbo.marketing_blog_integration_credentials (id)
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_marketing_blog_articles_publication_status'
      AND object_id = OBJECT_ID(N'dbo.marketing_blog_articles')
)
BEGIN
    CREATE INDEX IX_marketing_blog_articles_publication_status
        ON dbo.marketing_blog_articles (publication_status, published_at DESC)
        INCLUDE (slug, published_revision_id);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_marketing_blog_article_revisions_article'
      AND object_id = OBJECT_ID(N'dbo.marketing_blog_article_revisions')
)
BEGIN
    CREATE INDEX IX_marketing_blog_article_revisions_article
        ON dbo.marketing_blog_article_revisions (article_id, revision_number DESC)
        INCLUDE (workflow_status, content_sha256);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_marketing_blog_action_logs_article_created'
      AND object_id = OBJECT_ID(N'dbo.marketing_blog_action_logs')
)
BEGIN
    CREATE INDEX IX_marketing_blog_action_logs_article_created
        ON dbo.marketing_blog_action_logs (article_id, created_at DESC)
        INCLUDE (action, result, revision_id);
END;
GO

IF OBJECT_ID(N'dbo.TR_marketing_blog_articles_revision_scope', N'TR') IS NOT NULL
BEGIN
    DROP TRIGGER dbo.TR_marketing_blog_articles_revision_scope;
END;
GO

EXEC(N'
CREATE TRIGGER dbo.TR_marketing_blog_articles_revision_scope
ON dbo.marketing_blog_articles
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        WHERE i.pending_revision_id IS NOT NULL
          AND NOT EXISTS (
              SELECT 1
              FROM dbo.marketing_blog_article_revisions r
              WHERE r.id = i.pending_revision_id AND r.article_id = i.id
          )
    )
    BEGIN
        THROW 50188, ''Marketing blog revision pointers must belong to the same article.'', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        WHERE i.published_revision_id IS NOT NULL
          AND NOT EXISTS (
              SELECT 1
              FROM dbo.marketing_blog_article_revisions r
              WHERE r.id = i.published_revision_id
                AND r.article_id = i.id
                AND r.workflow_status = N''APPROVED''
          )
    )
    BEGIN
        THROW 50188, ''Marketing blog published revision must be APPROVED and belong to the article.'', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        WHERE i.publication_status = N''PUBLISHED''
          AND i.published_revision_id IS NULL
    )
    BEGIN
        THROW 50188, ''PUBLISHED articles must reference an approved published revision.'', 1;
    END;
END;
');
GO

IF OBJECT_ID(N'dbo.TR_marketing_blog_articles_slug_format', N'TR') IS NOT NULL
BEGIN
    DROP TRIGGER dbo.TR_marketing_blog_articles_slug_format;
END;
GO

EXEC(N'
CREATE TRIGGER dbo.TR_marketing_blog_articles_slug_format
ON dbo.marketing_blog_articles
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        WHERE LEN(i.slug) < 1
           OR LEN(i.slug) > 120
           OR i.slug COLLATE Latin1_General_BIN2 <> LOWER(i.slug) COLLATE Latin1_General_BIN2
           OR i.slug COLLATE Latin1_General_BIN2 <> RTRIM(i.slug) COLLATE Latin1_General_BIN2
           OR i.slug LIKE N''-%%''
           OR i.slug LIKE N''%%-''
           OR i.slug LIKE N''%%--%%''
           OR PATINDEX(
               N''%%[^a-z0-9-]%%'' COLLATE Latin1_General_BIN2,
               i.slug COLLATE Latin1_General_BIN2
           ) > 0
    )
    BEGIN
        THROW 50188, ''Marketing blog slug format is invalid.'', 1;
    END;
END;
');
GO

IF OBJECT_ID(N'dbo.TR_marketing_blog_articles_slug_lock', N'TR') IS NOT NULL
BEGIN
    DROP TRIGGER dbo.TR_marketing_blog_articles_slug_lock;
END;
GO

EXEC(N'
CREATE TRIGGER dbo.TR_marketing_blog_articles_slug_lock
ON dbo.marketing_blog_articles
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF UPDATE(publication_status)
    BEGIN
        UPDATE a
        SET
            slug_locked = 1,
            updated_at = SYSUTCDATETIME()
        FROM dbo.marketing_blog_articles a
        INNER JOIN inserted i ON i.id = a.id
        WHERE i.publication_status = N''PUBLISHED''
          AND a.slug_locked = 0;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE d.slug_locked = 1 AND i.slug_locked = 0
    )
    BEGIN
        THROW 50188, ''Marketing blog slug lock cannot be removed after publication.'', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        INNER JOIN deleted d ON d.id = i.id
        WHERE d.slug_locked = 1
          AND (
              i.slug COLLATE Latin1_General_BIN2 <> d.slug COLLATE Latin1_General_BIN2
              OR DATALENGTH(i.slug) <> DATALENGTH(d.slug)
          )
    )
    BEGIN
        THROW 50188, ''Marketing blog slug is immutable after publication.'', 1;
    END;
END;
');
GO

IF OBJECT_ID(N'dbo.TR_marketing_blog_action_logs_revision_scope', N'TR') IS NOT NULL
BEGIN
    DROP TRIGGER dbo.TR_marketing_blog_action_logs_revision_scope;
END;
GO

EXEC(N'
CREATE TRIGGER dbo.TR_marketing_blog_action_logs_revision_scope
ON dbo.marketing_blog_action_logs
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        WHERE i.revision_id IS NOT NULL
          AND NOT EXISTS (
              SELECT 1
              FROM dbo.marketing_blog_article_revisions r
              WHERE r.id = i.revision_id AND r.article_id = i.article_id
          )
    )
    BEGIN
        THROW 50188, ''Marketing blog action log revision must belong to the article.'', 1;
    END;
END;
');
GO

IF OBJECT_ID(N'dbo.TR_marketing_blog_article_revisions_immutable_approved_delete', N'TR') IS NOT NULL
BEGIN
    DROP TRIGGER dbo.TR_marketing_blog_article_revisions_immutable_approved_delete;
END;
GO

EXEC(N'
CREATE TRIGGER dbo.TR_marketing_blog_article_revisions_immutable_approved_delete
ON dbo.marketing_blog_article_revisions
AFTER DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (SELECT 1 FROM deleted WHERE workflow_status = N''APPROVED'')
    BEGIN
        THROW 50188, ''Approved marketing blog revisions cannot be deleted.'', 1;
    END;
END;
');
GO

IF OBJECT_ID(N'dbo.TR_marketing_blog_article_revisions_immutable_approved', N'TR') IS NOT NULL
BEGIN
    DROP TRIGGER dbo.TR_marketing_blog_article_revisions_immutable_approved;
END;
GO

IF OBJECT_ID(N'dbo.TR_marketing_blog_article_revisions_update_guard', N'TR') IS NOT NULL
BEGIN
    DROP TRIGGER dbo.TR_marketing_blog_article_revisions_update_guard;
END;
GO

EXEC(N'
CREATE TRIGGER dbo.TR_marketing_blog_article_revisions_update_guard
ON dbo.marketing_blog_article_revisions
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM deleted d
        WHERE NOT EXISTS (SELECT 1 FROM inserted i WHERE i.id = d.id)
    )
    BEGIN
        THROW 50188, ''Marketing blog revision id is immutable.'', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM deleted d
        INNER JOIN inserted i ON i.id = d.id
        WHERE d.article_id <> i.article_id OR d.revision_number <> i.revision_number
    )
    BEGIN
        THROW 50188, ''Marketing blog revision identity and belonging are immutable.'', 1;
    END;

    IF EXISTS (SELECT 1 FROM deleted WHERE workflow_status = N''APPROVED'')
    BEGIN
        IF (
            SELECT COUNT(*) FROM deleted WHERE workflow_status = N''APPROVED''
        ) <> (
            SELECT COUNT(*)
            FROM deleted d
            INNER JOIN inserted i ON i.id = d.id
            WHERE d.workflow_status = N''APPROVED''
        )
        BEGIN
            THROW 50188, ''Approved marketing blog revisions cannot change identity.'', 1;
        END;

        IF EXISTS (
            SELECT 1
            FROM deleted d
            INNER JOIN inserted i ON i.id = d.id
            WHERE d.workflow_status = N''APPROVED''
        )
        BEGIN
            THROW 50188, ''Approved marketing blog revisions are immutable.'', 1;
        END;
    END;
END;
');
GO

IF OBJECT_ID(N'dbo.marketing_blog_action_logs', N'U') IS NOT NULL
   AND OBJECT_ID(N'dbo.marketing_blog_article_revisions', N'U') IS NOT NULL
   AND EXISTS (
        SELECT 1 FROM sys.foreign_keys
        WHERE name = N'FK_marketing_blog_action_logs_revision'
   )
BEGIN
    ALTER TABLE dbo.marketing_blog_action_logs
        DROP CONSTRAINT FK_marketing_blog_action_logs_revision;
END;
GO

IF OBJECT_ID(N'dbo.marketing_blog_action_logs', N'U') IS NOT NULL
   AND OBJECT_ID(N'dbo.marketing_blog_article_revisions', N'U') IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM sys.foreign_keys
        WHERE name = N'FK_marketing_blog_action_logs_article_revision_pair'
   )
   AND COL_LENGTH(N'dbo.marketing_blog_action_logs', N'revision_id') IS NOT NULL
BEGIN
    ALTER TABLE dbo.marketing_blog_action_logs
        ADD CONSTRAINT FK_marketing_blog_action_logs_article_revision_pair
            FOREIGN KEY (article_id, revision_id)
            REFERENCES dbo.marketing_blog_article_revisions (article_id, id);
END;
GO