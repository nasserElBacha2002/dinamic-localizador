/*
  Rollback: 188_marketing_blog_persistence.sql
  DIN-590 Fase 2A — disposable databases only.
*/

USE dinamic_attendance;
GO

IF OBJECT_ID(N'dbo.marketing_blog_action_logs', N'U') IS NOT NULL
   OR OBJECT_ID(N'dbo.marketing_blog_article_revisions', N'U') IS NOT NULL
   OR OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NOT NULL
   OR OBJECT_ID(N'dbo.marketing_blog_integration_credentials', N'U') IS NOT NULL
BEGIN
    SET XACT_ABORT ON;

    BEGIN TRY
        BEGIN TRANSACTION;

        IF OBJECT_ID(N'dbo.marketing_blog_action_logs', N'U') IS NOT NULL
        BEGIN
            SELECT TOP 0 id FROM dbo.marketing_blog_action_logs WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (SELECT 1 FROM dbo.marketing_blog_action_logs)
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_action_logs contains rows.', 1;
            END;

            DROP TABLE dbo.marketing_blog_action_logs;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_article_revisions_immutable_approved_delete', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_article_revisions_immutable_approved_delete;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_article_revisions_update_guard', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_article_revisions_update_guard;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_article_revisions_immutable_approved', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_article_revisions_immutable_approved;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_action_logs_revision_scope', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_action_logs_revision_scope;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_articles_slug_format', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_articles_slug_format;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_articles_slug_lock', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_articles_slug_lock;
        END;

        IF OBJECT_ID(N'dbo.TR_marketing_blog_articles_revision_scope', N'TR') IS NOT NULL
        BEGIN
            DROP TRIGGER dbo.TR_marketing_blog_articles_revision_scope;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NOT NULL
        BEGIN
            SELECT TOP 0 id FROM dbo.marketing_blog_articles WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (SELECT 1 FROM dbo.marketing_blog_articles)
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_articles contains rows.', 1;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_articles_published_revision_pair'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_articles
                    DROP CONSTRAINT FK_marketing_blog_articles_published_revision_pair;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_articles_pending_revision_pair'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_articles
                    DROP CONSTRAINT FK_marketing_blog_articles_pending_revision_pair;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_articles_published_revision'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_articles
                    DROP CONSTRAINT FK_marketing_blog_articles_published_revision;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_articles_pending_revision'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_articles
                    DROP CONSTRAINT FK_marketing_blog_articles_pending_revision;
            END;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_article_revisions', N'U') IS NOT NULL
        BEGIN
            SELECT TOP 0 id FROM dbo.marketing_blog_article_revisions WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (SELECT 1 FROM dbo.marketing_blog_article_revisions)
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_article_revisions contains rows.', 1;
            END;

            IF EXISTS (
                SELECT 1 FROM sys.foreign_keys
                WHERE name = N'FK_marketing_blog_article_revisions_article'
            )
            BEGIN
                ALTER TABLE dbo.marketing_blog_article_revisions
                    DROP CONSTRAINT FK_marketing_blog_article_revisions_article;
            END;

            DROP TABLE dbo.marketing_blog_article_revisions;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_articles', N'U') IS NOT NULL
        BEGIN
            DROP TABLE dbo.marketing_blog_articles;
        END;

        IF OBJECT_ID(N'dbo.marketing_blog_integration_credentials', N'U') IS NOT NULL
        BEGIN
            SELECT TOP 0 id FROM dbo.marketing_blog_integration_credentials WITH (TABLOCKX, HOLDLOCK);

            IF EXISTS (SELECT 1 FROM dbo.marketing_blog_integration_credentials)
            BEGIN
                THROW 50188, N'Rollback blocked: marketing_blog_integration_credentials contains rows.', 1;
            END;

            DROP TABLE dbo.marketing_blog_integration_credentials;
        END;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO