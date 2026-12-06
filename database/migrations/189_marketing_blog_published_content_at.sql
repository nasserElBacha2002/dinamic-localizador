/*
  Migration: 189_marketing_blog_published_content_at.sql
  DIN-590 Fase 2C — distinguish first publication time from latest published content swap.

  Rollback: rollback/189_marketing_blog_published_content_at_rollback.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.marketing_blog_articles', N'published_content_at') IS NULL
BEGIN
    ALTER TABLE dbo.marketing_blog_articles
        ADD published_content_at DATETIME2 NULL;
END;
GO

UPDATE dbo.marketing_blog_articles
SET published_content_at = published_at
WHERE publication_status = N'PUBLISHED'
  AND published_at IS NOT NULL
  AND published_content_at IS NULL;
GO