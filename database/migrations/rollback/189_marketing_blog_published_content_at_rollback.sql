/*
  Rollback: 189_marketing_blog_published_content_at.sql
*/

USE dinamic_attendance;
GO

IF COL_LENGTH(N'dbo.marketing_blog_articles', N'published_content_at') IS NOT NULL
BEGIN
    ALTER TABLE dbo.marketing_blog_articles
        DROP COLUMN published_content_at;
END;
GO