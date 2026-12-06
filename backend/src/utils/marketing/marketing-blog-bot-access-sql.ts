/** SQL predicate for articles visible to a bot integration identity (list/count/detail). */
export const marketingBlogBotArticleAccessSql = `
  (
    a.created_by_integration_identity_id = @integrationIdentityId
    AND (
      a.pending_revision_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM dbo.marketing_blog_article_revisions AS pending_r
        INNER JOIN dbo.marketing_blog_integration_credentials AS pending_c
          ON pending_c.id = pending_r.author_credential_id
        WHERE pending_r.id = a.pending_revision_id
          AND pending_c.integration_identity_id = @integrationIdentityId
      )
    )
  )
  OR (
    (
      a.created_by_integration_identity_id IS NULL
      OR a.created_by_integration_identity_id <> @integrationIdentityId
    )
    AND a.pending_revision_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM dbo.marketing_blog_article_revisions AS pending_r
      INNER JOIN dbo.marketing_blog_integration_credentials AS pending_c
        ON pending_c.id = pending_r.author_credential_id
      WHERE pending_r.id = a.pending_revision_id
        AND pending_c.integration_identity_id = @integrationIdentityId
    )
  )
`;